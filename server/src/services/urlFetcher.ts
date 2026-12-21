import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import * as cheerio from 'cheerio';
import {
  PayloadTooLargeError,
  UnprocessableError,
  UpstreamError,
  UpstreamTimeoutError,
  ValidationError,
} from '../lib/errors.js';
import { normalizeText } from './chunker.js';

export interface ResolvedAddress {
  address: string;
  family: number;
}

export interface UrlFetchOptions {
  timeoutMs: number;
  maxBytes: number;
  maxRedirects: number;
  dnsLookup?: (hostname: string) => Promise<ResolvedAddress[]>;
  fetchImpl?: typeof fetch;
}

export interface FetchedDocument {
  finalUrl: string;
  title: string;
  content: string;
  contentType: string;
}

const ALLOWED_SCHEMES = new Set(['http:', 'https:']);
const ALLOWED_MIME_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'text/plain',
  'text/markdown',
]);
const MIN_EXTRACTED_CHARS = 20;
const MAIN_CONTENT_THRESHOLD = 200;
const TITLE_MAX_CHARS = 200;

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums as [number, number, number, number];
}

function isBlockedIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return true;
  const [a, b] = octets;

  return (
    a === 0 || // 0.0.0.0/8 unspecified
    a === 10 || // 10.0.0.0/8 RFC1918
    a === 127 || // 127.0.0.0/8 loopback
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT
    (a === 169 && b === 254) || // 169.254.0.0/16 link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 RFC1918
    (a === 192 && b === 168) || // 192.168.0.0/16 RFC1918
    a >= 224 // multicast & reserved
  );
}

function parseMappedIpv4(normalizedIpv6: string): string | null {
  // Dotted form: ::ffff:127.0.0.1
  const dotted = normalizedIpv6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted?.[1]) {
    return dotted[1];
  }
  // Hex form: ::ffff:7f00:1 or ::ffff:7f00:0001
  const hex = normalizedIpv6.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex?.[1] && hex[2]) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

export function isBlockedIpAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    return isBlockedIpv4(address);
  }
  if (family === 6) {
    const lower = address.toLowerCase();
    const mapped = parseMappedIpv4(lower);
    if (mapped) {
      return isBlockedIpv4(mapped);
    }
    if (lower === '::' || lower === '::1') return true;
    const firstHextet = lower.split(':')[0] ?? '';
    if (firstHextet) {
      const value = parseInt(firstHextet, 16);
      // fc00::/7 (unique local), fe80::/10 (link-local), ff00::/8 (multicast)
      if ((value & 0xfe00) === 0xfc00) return true;
      if ((value & 0xffc0) === 0xfe80) return true;
      if ((value & 0xff00) === 0xff00) return true;
    }
    return false;
  }
  return true;
}

async function defaultDnsLookup(hostname: string): Promise<ResolvedAddress[]> {
  return lookup(hostname, { all: true, verbatim: true });
}

async function assertSafeUrl(
  rawUrl: string,
  dnsLookup: (hostname: string) => Promise<ResolvedAddress[]>,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ValidationError('Invalid URL format.');
  }

  if (!ALLOWED_SCHEMES.has(parsed.protocol)) {
    throw new ValidationError('Only http:// and https:// URLs are supported.');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new ValidationError('URL must include a hostname.');
  }

  if (hostname.toLowerCase() === 'localhost' || hostname.toLowerCase().endsWith('.local')) {
    throw new ValidationError('Fetching local or private network URLs is not allowed.');
  }

  if (isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      throw new ValidationError('Fetching local or private network URLs is not allowed.');
    }
    return parsed;
  }

  let resolved: ResolvedAddress[];
  try {
    resolved = await dnsLookup(hostname);
  } catch (error) {
    throw new UpstreamError(
      'URL_DNS_FAILED',
      `Could not resolve host "${hostname}".`,
      undefined,
      error,
    );
  }

  if (resolved.length === 0) {
    throw new UpstreamError('URL_DNS_FAILED', `Host "${hostname}" resolved to no IP addresses.`);
  }

  for (const record of resolved) {
    if (isBlockedIpAddress(record.address)) {
      throw new ValidationError('Fetching local or private network URLs is not allowed.');
    }
  }

  return parsed;
}

async function readBodyWithLimit(response: Response, maxBytes: number): Promise<string> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new PayloadTooLargeError(
        `Fetched page exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      );
    }
  }

  if (!response.body) {
    return '';
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new PayloadTooLargeError(
          `Fetched page exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes).toString('utf8');
}

function fallbackTitleFromUrl(url: URL): string {
  const path = url.pathname === '/' ? '' : url.pathname;
  return `${url.hostname}${path}`.slice(0, TITLE_MAX_CHARS);
}

export function extractTextFromHtml(html: string, sourceUrl: URL): { title: string; content: string } {
  const $ = cheerio.load(html);

  const rawTitle =
    $('meta[property="og:title"]').attr('content') ||
    $('title').first().text() ||
    $('h1').first().text() ||
    fallbackTitleFromUrl(sourceUrl);
  const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX_CHARS) || fallbackTitleFromUrl(sourceUrl);

  // Strip non-content boilerplate and hidden chrome before extracting text.
  $('script, style, noscript, svg, iframe, nav, footer, header, aside, form, [aria-hidden="true"]').remove();

  // Add newlines around block elements so words from adjacent paragraphs don't glue together.
  $('br').replaceWith('\n');
  $('p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, section, article').each((_, el) => {
    $(el).append('\n\n');
  });

  const articleText = normalizeText($('article').text());
  const mainText = normalizeText($('main').text());
  const bodyText = normalizeText($('body').text() || $.root().text());

  const content =
    articleText.length >= MAIN_CONTENT_THRESHOLD
      ? articleText
      : mainText.length >= MAIN_CONTENT_THRESHOLD
        ? mainText
        : bodyText;

  return { title, content };
}

function parseContentType(header: string | null): string {
  if (!header) return 'text/plain';
  return header.split(';')[0]?.trim().toLowerCase() ?? 'text/plain';
}

export async function fetchAndExtractUrl(
  inputUrl: string,
  options: UrlFetchOptions,
): Promise<FetchedDocument> {
  const dnsLookup = options.dnsLookup ?? defaultDnsLookup;
  const fetchImpl = options.fetchImpl ?? fetch;

  let currentUrl = await assertSafeUrl(inputUrl, dnsLookup);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs);

  try {
    for (let redirectCount = 0; redirectCount <= options.maxRedirects; redirectCount++) {
      let response: Response;
      try {
        response = await fetchImpl(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'AI-Knowledge-Inbox/1.0 (+server-side-ingest)',
            Accept: 'text/html,application/xhtml+xml,text/plain,text/markdown;q=0.9,*/*;q=0.1',
          },
        });
      } catch (error) {
        if (controller.signal.aborted) {
          throw new UpstreamTimeoutError(
            'URL_FETCH_TIMEOUT',
            `Fetching URL timed out after ${options.timeoutMs / 1000}s.`,
            { url: currentUrl.toString() },
            error,
          );
        }
        const message = error instanceof Error ? error.message : 'Network error';
        throw new UpstreamError(
          'URL_FETCH_FAILED',
          `Failed to fetch URL: ${message}`,
          { url: currentUrl.toString() },
          error,
        );
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new UpstreamError('URL_REDIRECT_INVALID', 'Remote server sent redirect without Location header.');
        }
        if (redirectCount === options.maxRedirects) {
          throw new UnprocessableError('URL_TOO_MANY_REDIRECTS', 'URL exceeded maximum redirect count.');
        }
        const nextUrl = new URL(location, currentUrl);
        currentUrl = await assertSafeUrl(nextUrl.toString(), dnsLookup);
        continue;
      }

      if (!response.ok) {
        throw new UpstreamError(
          'URL_UPSTREAM_STATUS',
          `Remote server returned HTTP ${response.status} while fetching URL.`,
          { upstreamStatus: response.status, url: currentUrl.toString() },
        );
      }

      const contentType = parseContentType(response.headers.get('content-type'));
      if (!ALLOWED_MIME_TYPES.has(contentType)) {
        throw new UnprocessableError(
          'UNSUPPORTED_CONTENT_TYPE',
          `Unsupported content type "${contentType}". Only HTML, plain text, and Markdown pages are supported.`,
          { contentType },
        );
      }

      let rawBody: string;
      try {
        rawBody = await readBodyWithLimit(response, options.maxBytes);
      } catch (error) {
        if (controller.signal.aborted) {
          throw new UpstreamTimeoutError(
            'URL_FETCH_TIMEOUT',
            `Reading URL response timed out after ${options.timeoutMs / 1000}s.`,
            { url: currentUrl.toString() },
            error,
          );
        }
        throw error;
      }

      const extracted =
        contentType === 'text/html' || contentType === 'application/xhtml+xml'
          ? extractTextFromHtml(rawBody, currentUrl)
          : { title: fallbackTitleFromUrl(currentUrl), content: normalizeText(rawBody) };

      if (extracted.content.length < MIN_EXTRACTED_CHARS) {
        throw new UnprocessableError(
          'EMPTY_EXTRACTED_CONTENT',
          'Could not extract enough readable text from this URL (it may require JavaScript rendering).',
          { extractedChars: extracted.content.length },
        );
      }

      return {
        finalUrl: currentUrl.toString(),
        title: extracted.title,
        content: extracted.content,
        contentType,
      };
    }

    throw new UnprocessableError('URL_TOO_MANY_REDIRECTS', 'URL exceeded maximum redirect count.');
  } finally {
    clearTimeout(timeoutId);
  }
}
