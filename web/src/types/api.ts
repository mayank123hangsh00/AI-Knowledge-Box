export type SourceType = 'note' | 'url';

export interface ItemSummary {
  id: string;
  sourceType: SourceType;
  title: string;
  sourceUrl: string | null;
  preview: string;
  charCount: number;
  chunkCount: number;
  createdAt: string;
}

export interface ItemDetail extends ItemSummary {
  rawContent: string;
  contentHash: string;
}

export interface ListItemsResponse {
  items: ItemSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface IngestResponse {
  item: ItemSummary;
}

export interface RagSource {
  citation: number;
  chunkId: string;
  itemId: string;
  title: string;
  sourceType: SourceType;
  sourceUrl: string | null;
  snippet: string;
  score: number;
  chunkIndex: number;
  createdAt: string;
}

export interface QueryResponse {
  answer: string;
  sources: RagSource[];
  meta: {
    model: string;
    embeddingModel: string;
    retrievedChunks: number;
    totalChunksSearched: number;
    skippedIncompatibleChunks: number;
    latencyMs: {
      embed: number;
      retrieve: number;
      generate: number;
      total: number;
    };
  };
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  db: 'ok' | 'error';
  aiConfigured: boolean;
  llmConfigured?: boolean;
  embeddingConfigured?: boolean;
  llmProvider?: string;
  itemCount?: number;
  chunkCount?: number;
  embeddingModel: string;
  llmModel: string;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export type IngestPayload =
  | { type: 'note'; content: string; title?: string }
  | { type: 'url'; url: string; title?: string };
