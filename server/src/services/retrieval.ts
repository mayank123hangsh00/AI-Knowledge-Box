import type { StoredChunkWithMeta } from '../db/repository.js';
import { cosineSimilarity } from '../lib/vector.js';

export interface ScoredChunk {
  chunk: StoredChunkWithMeta;
  score: number;
}

export interface RetrievalOptions {
  queryVector: readonly number[];
  embeddingModel: string;
  topK: number;
  minSimilarity: number;
}

export interface RetrievalResult {
  matches: ScoredChunk[];
  totalChunksSearched: number;
  skippedIncompatibleChunks: number;
}

/**
 * Ranks stored chunks by cosine similarity against the query embedding.
 * Filters out chunks embedded with a different model or vector dimension so
 * similarity scores are never silently computed across incompatible vector spaces.
 */
export function retrieveTopChunks(
  chunks: readonly StoredChunkWithMeta[],
  options: RetrievalOptions,
): RetrievalResult {
  const scored: ScoredChunk[] = [];
  let skippedIncompatibleChunks = 0;

  for (const chunk of chunks) {
    if (
      chunk.embeddingModel !== options.embeddingModel ||
      chunk.embeddingDim !== options.queryVector.length
    ) {
      skippedIncompatibleChunks++;
      continue;
    }

    const score = cosineSimilarity(options.queryVector, chunk.embedding);
    if (score >= options.minSimilarity) {
      scored.push({ chunk, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  return {
    matches: scored.slice(0, options.topK),
    totalChunksSearched: chunks.length - skippedIncompatibleChunks,
    skippedIncompatibleChunks,
  };
}
