import { describe, expect, it } from 'vitest';
import type { StoredChunkWithMeta } from '../db/repository.js';
import { retrieveTopChunks } from './retrieval.js';

function makeChunk(overrides: Partial<StoredChunkWithMeta> & { id: string; vec: number[] }): StoredChunkWithMeta {
  return {
    id: overrides.id,
    itemId: overrides.itemId ?? 'item-1',
    chunkIndex: overrides.chunkIndex ?? 0,
    content: overrides.content ?? `content-${overrides.id}`,
    startOffset: 0,
    endOffset: 10,
    embeddingModel: overrides.embeddingModel ?? 'test-embed',
    embeddingDim: overrides.embeddingDim ?? overrides.vec.length,
    embedding: Float32Array.from(overrides.vec),
    itemTitle: 'Title',
    sourceType: 'note',
    sourceUrl: null,
    itemCreatedAt: '2026-12-22T00:00:00.000Z',
  };
}

describe('retrieveTopChunks', () => {
  it('orders results by descending similarity, applies minSimilarity and topK', () => {
    const chunks = [
      makeChunk({ id: 'orthogonal', vec: [0, 1] }),
      makeChunk({ id: 'best', vec: [1, 0] }),
      makeChunk({ id: 'good', vec: [0.8, 0.6] }),
      makeChunk({ id: 'low', vec: [0.1, 0.99] }),
    ];

    const result = retrieveTopChunks(chunks, {
      queryVector: [1, 0],
      embeddingModel: 'test-embed',
      topK: 2,
      minSimilarity: 0.5,
    });

    expect(result.matches.map((m) => m.chunk.id)).toEqual(['best', 'good']);
    expect(result.totalChunksSearched).toBe(4);
    expect(result.skippedIncompatibleChunks).toBe(0);
  });

  it('skips chunks with mismatched model or dimension', () => {
    const chunks = [
      makeChunk({ id: 'ok', vec: [1, 0] }),
      makeChunk({ id: 'other-model', vec: [1, 0], embeddingModel: 'legacy-model' }),
      makeChunk({ id: 'other-dim', vec: [1, 0, 0] }),
    ];

    const result = retrieveTopChunks(chunks, {
      queryVector: [1, 0],
      embeddingModel: 'test-embed',
      topK: 5,
      minSimilarity: 0,
    });

    expect(result.matches.map((m) => m.chunk.id)).toEqual(['ok']);
    expect(result.totalChunksSearched).toBe(1);
    expect(result.skippedIncompatibleChunks).toBe(2);
  });
});
