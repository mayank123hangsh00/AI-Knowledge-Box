import { describe, expect, it, vi } from 'vitest';
import { LocalEmbeddingProvider } from './localEmbeddings.js';

describe('LocalEmbeddingProvider', () => {
  it('returns empty array without initializing model when input is empty', async () => {
    const loadExtractor = vi.fn();
    const provider = new LocalEmbeddingProvider({ model: 'test-model', loadExtractor });

    const vectors = await provider.embed([]);
    expect(vectors).toEqual([]);
    expect(loadExtractor).not.toHaveBeenCalled();
  });

  it('lazy-loads the extractor once and reuses it across concurrent/subsequent calls', async () => {
    const extractor = vi.fn(async (inputs: string | string[]) => {
      const list = Array.isArray(inputs) ? inputs : [inputs];
      return { tolist: () => list.map((_, idx) => [idx + 0.1, 0.9]) };
    });
    const loadExtractor = vi.fn(async () => extractor);
    const provider = new LocalEmbeddingProvider({ model: 'test-model', loadExtractor });

    const [first, second] = await Promise.all([
      provider.embed(['hello']),
      provider.embed(['world', 'rag']),
    ]);

    expect(loadExtractor).toHaveBeenCalledTimes(1);
    expect(first).toEqual([[0.1, 0.9]]);
    expect(second).toEqual([
      [0.1, 0.9],
      [1.1, 0.9],
    ]);
  });

  it('clears cached promise on init failure so a subsequent call can retry', async () => {
    const extractor = vi.fn(async () => ({ tolist: () => [[1, 0]] }));
    const loadExtractor = vi
      .fn()
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce(extractor);

    const provider = new LocalEmbeddingProvider({ model: 'test-model', loadExtractor });

    await expect(provider.embed(['hello'])).rejects.toMatchObject({
      statusCode: 502,
      code: 'LOCAL_EMBED_INIT_FAILED',
    });

    const vectors = await provider.embed(['hello']);
    expect(vectors).toEqual([[1, 0]]);
    expect(loadExtractor).toHaveBeenCalledTimes(2);
  });

  it('normalizes 1D output for single-string calls', async () => {
    const extractor = vi.fn(async () => ({ tolist: () => [0.25, 0.75] }));
    const provider = new LocalEmbeddingProvider({
      model: 'test-model',
      loadExtractor: async () => extractor,
    });

    const vectors = await provider.embed(['single']);
    expect(vectors).toEqual([[0.25, 0.75]]);
  });
});
