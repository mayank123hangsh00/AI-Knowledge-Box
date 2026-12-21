import { UpstreamError } from '../lib/errors.js';
import type { EmbeddingProvider } from './types.js';

type FeatureExtractor = (
  inputs: string | string[],
  options?: { pooling?: 'mean' | 'cls' | 'none'; normalize?: boolean },
) => Promise<{ tolist(): unknown }>;

export interface LocalEmbeddingOptions {
  model: string;
  /** Optional custom loader for unit testing without downloading ONNX weights. */
  loadExtractor?: (model: string) => Promise<FeatureExtractor>;
}

const DEFAULT_BATCH_SIZE = 32;

async function defaultLoadExtractor(model: string): Promise<FeatureExtractor> {
  const { pipeline } = await import('@huggingface/transformers');
  const extractor = await pipeline('feature-extraction', model, {
    dtype: 'q8',
  });
  return extractor as unknown as FeatureExtractor;
}

function normalizeBatchOutput(raw: unknown, expectedCount: number): number[][] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new UpstreamError('LOCAL_EMBED_INVALID_OUTPUT', 'Local embedding model returned empty output.');
  }

  // Single-string calls can occasionally return number[] instead of number[][].
  const rows: unknown[] = typeof raw[0] === 'number' ? [raw] : raw;
  if (rows.length !== expectedCount) {
    throw new UpstreamError(
      'LOCAL_EMBED_INVALID_OUTPUT',
      `Expected ${expectedCount} local embeddings, received ${rows.length}.`,
    );
  }

  return rows.map((row) => {
    if (!Array.isArray(row) || row.length === 0 || !row.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      throw new UpstreamError('LOCAL_EMBED_INVALID_OUTPUT', 'Local embedding model returned a malformed vector.');
    }
    return row;
  });
}

/**
 * In-process CPU embedding provider backed by @huggingface/transformers (ONNX Runtime).
 * Lazy-loads the model on first use and caches the in-flight promise so concurrent
 * requests share a single initialization without requiring any external API key.
 */
export class LocalEmbeddingProvider implements EmbeddingProvider {
  public readonly model: string;
  private readonly loadExtractor: (model: string) => Promise<FeatureExtractor>;
  private extractorPromise: Promise<FeatureExtractor> | null = null;

  constructor(options: LocalEmbeddingOptions) {
    this.model = options.model;
    this.loadExtractor = options.loadExtractor ?? defaultLoadExtractor;
  }

  private getExtractor(): Promise<FeatureExtractor> {
    if (!this.extractorPromise) {
      this.extractorPromise = this.loadExtractor(this.model).catch((error) => {
        // Clear cached rejection so a transient download/load error can be retried.
        this.extractorPromise = null;
        throw error;
      });
    }
    return this.extractorPromise;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }

    let extractor: FeatureExtractor;
    try {
      extractor = await this.getExtractor();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load local embedding model.';
      throw new UpstreamError(
        'LOCAL_EMBED_INIT_FAILED',
        `Could not initialize local embedding model "${this.model}": ${message}`,
        undefined,
        error,
      );
    }

    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += DEFAULT_BATCH_SIZE) {
      const batch = texts.slice(i, i + DEFAULT_BATCH_SIZE);
      try {
        const output = await extractor(batch, { pooling: 'mean', normalize: true });
        vectors.push(...normalizeBatchOutput(output.tolist(), batch.length));
      } catch (error) {
        if (error instanceof UpstreamError) throw error;
        const message = error instanceof Error ? error.message : 'Local embedding inference failed.';
        throw new UpstreamError(
          'LOCAL_EMBED_FAILED',
          `Local embedding inference failed for model "${this.model}": ${message}`,
          undefined,
          error,
        );
      }
    }

    return vectors;
  }
}
