import { describe, expect, it, vi } from 'vitest';
import { extractTextFromHtml, fetchAndExtractUrl, isBlockedIpAddress } from './urlFetcher.js';

const PUBLIC_DNS = async () => [{ address: '93.184.216.34', family: 4 }];
const PRIVATE_DNS = async () => [{ address: '10.0.0.5', family: 4 }];

describe('isBlockedIpAddress', () => {
  it('blocks private, loopback, metadata, CGNAT, and mapped IPv6 addresses', () => {
    const blocked = [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.0.1',
      '192.168.1.25',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      '::',
      'fc00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
    ];
    for (const ip of blocked) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be blocked`).toBe(true);
    }
  });

  it('allows public IPv4 and IPv6 addresses', () => {
    expect(isBlockedIpAddress('93.184.216.34')).toBe(false);
    expect(isBlockedIpAddress('1.1.1.1')).toBe(false);
    expect(isBlockedIpAddress('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });
});

describe('extractTextFromHtml', () => {
  it('strips chrome/scripts and prefers article content when substantial', () => {
    const longArticle =
      'Vector search retrieves semantically similar excerpts from saved notes and articles. '.repeat(5);
    const html = `
      <html>
        <head>
          <title>Fallback Title</title>
          <meta property="og:title" content="RAG Guide" />
          <style>.hidden { display: none; }</style>
        </head>
        <body>
          <nav>Top Navigation Menu</nav>
          <article>
            <h1>RAG Guide</h1>
            <p>${longArticle}</p>
          </article>
          <footer>Copyright Notice</footer>
          <script>window.__SECRET = 1;</script>
        </body>
      </html>
    `;

    const result = extractTextFromHtml(html, new URL('https://example.com/rag'));
    expect(result.title).toBe('RAG Guide');
    expect(result.content).toContain('Vector search retrieves');
    expect(result.content).not.toContain('Top Navigation Menu');
    expect(result.content).not.toContain('Copyright Notice');
    expect(result.content).not.toContain('__SECRET');
  });
});

describe('fetchAndExtractUrl', () => {
  it('fetches and extracts clean HTML text', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        '<html><head><title>Example Doc</title></head><body><p>Hello world, this is readable article text.</p></body></html>',
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } },
      ),
    );

    const doc = await fetchAndExtractUrl('https://example.com/doc', {
      timeoutMs: 2000,
      maxBytes: 1024 * 64,
      maxRedirects: 3,
      dnsLookup: PUBLIC_DNS,
      fetchImpl,
    });

    expect(doc.title).toBe('Example Doc');
    expect(doc.finalUrl).toBe('https://example.com/doc');
    expect(doc.content).toContain('readable article text');
  });

  it('blocks non-http schemes, localhost, and DNS pointing to private networks', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const opts = { timeoutMs: 2000, maxBytes: 1024, maxRedirects: 2, dnsLookup: PUBLIC_DNS, fetchImpl };

    await expect(fetchAndExtractUrl('file:///etc/passwd', opts)).rejects.toMatchObject({ statusCode: 400 });
    await expect(fetchAndExtractUrl('http://localhost:3001/health', opts)).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      fetchAndExtractUrl('https://internal.example.com', { ...opts, dnsLookup: PRIVATE_DNS }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('re-validates redirect targets and blocks redirects to private IPs', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } }),
    );

    await expect(
      fetchAndExtractUrl('https://example.com/redir', {
        timeoutMs: 2000,
        maxBytes: 4096,
        maxRedirects: 3,
        dnsLookup: PUBLIC_DNS,
        fetchImpl,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects unsupported content types and empty JS-only HTML shells', async () => {
    const pdfFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } }));
    await expect(
      fetchAndExtractUrl('https://example.com/file.pdf', {
        timeoutMs: 2000,
        maxBytes: 4096,
        maxRedirects: 2,
        dnsLookup: PUBLIC_DNS,
        fetchImpl: pdfFetch,
      }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'UNSUPPORTED_CONTENT_TYPE' });

    const spaFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response('<html><body><div id="root"></div><script src="app.js"></script></body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      );
    await expect(
      fetchAndExtractUrl('https://example.com/spa', {
        timeoutMs: 2000,
        maxBytes: 4096,
        maxRedirects: 2,
        dnsLookup: PUBLIC_DNS,
        fetchImpl: spaFetch,
      }),
    ).rejects.toMatchObject({ statusCode: 422, code: 'EMPTY_EXTRACTED_CONTENT' });
  });

  it('rejects oversized responses even without a Content-Length header', async () => {
    const bigText = 'a'.repeat(4096);
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(bigText, { status: 200, headers: { 'content-type': 'text/plain' } }),
    );

    await expect(
      fetchAndExtractUrl('https://example.com/big.txt', {
        timeoutMs: 2000,
        maxBytes: 1024,
        maxRedirects: 2,
        dnsLookup: PUBLIC_DNS,
        fetchImpl,
      }),
    ).rejects.toMatchObject({ statusCode: 413, code: 'PAYLOAD_TOO_LARGE' });
  });

  it('maps upstream HTTP errors to 502', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } }));

    await expect(
      fetchAndExtractUrl('https://example.com/missing', {
        timeoutMs: 2000,
        maxBytes: 4096,
        maxRedirects: 2,
        dnsLookup: PUBLIC_DNS,
        fetchImpl,
      }),
    ).rejects.toMatchObject({ statusCode: 502, code: 'URL_UPSTREAM_STATUS' });
  });
});
