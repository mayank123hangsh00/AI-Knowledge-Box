import { createHash, randomUUID } from 'node:crypto';
import type { AppConfig } from '../config.js';
import type { ItemSummary, KnowledgeRepository, NewChunkRecord } from '../db/repository.js';
import { UnprocessableError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import type { IngestRequest } from '../lib/schemas.js';
import type { EmbeddingProvider } from '../providers/types.js';
import { chunkText, normalizeText } from './chunker.js';
import { fetchAndExtractUrl, type UrlFetchOptions } from './urlFetcher.js';

export interface IngestionDeps {
  repository: KnowledgeRepository;
  embeddingProvider: EmbeddingProvider;
  config: Pick<
    AppConfig,
    | 'CHUNK_MAX_CHARS'
    | 'CHUNK_OVERLAP_CHARS'
    | 'URL_FETCH_TIMEOUT_MS'
    | 'URL_FETCH_MAX_BYTES'
    | 'URL_FETCH_MAX_REDIRECTS'
  >;
  urlFetchOptions?: Partial<UrlFetchOptions>;
}

const AUTO_TITLE_MAX_CHARS = 80;

function deriveNoteTitle(content: string): string {
  const firstLine = content.split('\n').find((line) => line.trim().length > 0)?.trim() ?? 'Untitled note';
  const collapsed = firstLine.replace(/\s+/g, ' ');
  if (collapsed.length <= AUTO_TITLE_MAX_CHARS) {
    return collapsed;
  }
  return `${collapsed.slice(0, AUTO_TITLE_MAX_CHARS - 1).trimEnd()}…`;
}

export class IngestionService {
  constructor(private readonly deps: IngestionDeps) {}

  async ingest(input: IngestRequest, logger: Logger): Promise<ItemSummary> {
    const startTotal = performance.now();
    let fetchMs = 0;

    let rawContent: string;
    let sourceUrl: string | null = null;
    let title: string;

    if (input.type === 'note') {
      rawContent = normalizeText(input.content);
      title = input.title && input.title.length > 0 ? input.title : deriveNoteTitle(rawContent);
    } else {
      const fetchStart = performance.now();
      const fetched = await fetchAndExtractUrl(input.url, {
        timeoutMs: this.deps.config.URL_FETCH_TIMEOUT_MS,
        maxBytes: this.deps.config.URL_FETCH_MAX_BYTES,
        maxRedirects: this.deps.config.URL_FETCH_MAX_REDIRECTS,
        ...this.deps.urlFetchOptions,
      });
      fetchMs = Math.round(performance.now() - fetchStart);
      rawContent = fetched.content;
      sourceUrl = fetched.finalUrl;
      title = input.title && input.title.length > 0 ? input.title : fetched.title;
    }

    if (!rawContent) {
      throw new UnprocessableError('EMPTY_CONTENT', 'No readable text content was found to save.');
    }

    const chunkStart = performance.now();
    const chunks = chunkText(rawContent, {
      maxChars: this.deps.config.CHUNK_MAX_CHARS,
      overlapChars: this.deps.config.CHUNK_OVERLAP_CHARS,
    });
    const chunkMs = Math.round(performance.now() - chunkStart);

    if (chunks.length === 0) {
      throw new UnprocessableError('EMPTY_CONTENT', 'Content could not be split into indexable chunks.');
    }

    const embedStart = performance.now();
    const embeddings = await this.deps.embeddingProvider.embed(chunks.map((chunk) => chunk.content));
    const embedMs = Math.round(performance.now() - embedStart);

    const now = new Date().toISOString();
    const itemId = randomUUID();
    const contentHash = createHash('sha256').update(rawContent).digest('hex');

    const chunkRecords: NewChunkRecord[] = chunks.map((chunk, index) => {
      const embedding = embeddings[index];
      if (!embedding) {
        throw new Error(`Missing embedding at index ${index}.`);
      }
      return {
        id: randomUUID(),
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        startOffset: chunk.startOffset,
        endOffset: chunk.endOffset,
        embeddingModel: this.deps.embeddingProvider.model,
        embedding,
        createdAt: now,
      };
    });

    // Save item + all chunks atomically only after fetch, chunk, and embedding succeed.
    const dbStart = performance.now();
    const saved = this.deps.repository.saveItemWithChunks(
      {
        id: itemId,
        sourceType: input.type,
        title,
        sourceUrl,
        rawContent,
        contentHash,
        charCount: rawContent.length,
        createdAt: now,
      },
      chunkRecords,
    );
    const dbMs = Math.round(performance.now() - dbStart);
    const totalMs = Math.round(performance.now() - startTotal);

    logger.info(
      {
        itemId: saved.id,
        sourceType: saved.sourceType,
        charCount: saved.charCount,
        chunkCount: saved.chunkCount,
        embeddingModel: this.deps.embeddingProvider.model,
        latencyMs: { fetch: fetchMs, chunk: chunkMs, embed: embedMs, db: dbMs, total: totalMs },
      },
      'ingested item',
    );

    return saved;
  }
}
