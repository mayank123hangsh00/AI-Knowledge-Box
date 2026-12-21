import { describe, expect, it } from 'vitest';
import { cosineSimilarity, decodeEmbedding, encodeEmbedding } from './vector.js';

describe('vector utilities', () => {
  it('round-trips vectors through Float32 BLOB encoding including unaligned slices', () => {
    const original = [0.25, -0.5, 0.75, 1.0];
    const encoded = encodeEmbedding(original);
    expect(encoded.byteLength).toBe(original.length * 4);

    const decoded = decodeEmbedding(encoded);
    expect(Array.from(decoded)).toEqual(original);

    // Force an unaligned Uint8Array view (byteOffset = 1)
    const padded = new Uint8Array(encoded.byteLength + 1);
    padded.set(encoded, 1);
    const unalignedView = padded.subarray(1);
    expect(unalignedView.byteOffset % 4).toBe(1);
    expect(Array.from(decodeEmbedding(unalignedView))).toEqual(original);
  });

  it('rejects BLOBs whose byte length is not a multiple of 4', () => {
    expect(() => decodeEmbedding(new Uint8Array([1, 2, 3]))).toThrow(/multiple of 4/);
  });

  it('computes cosine similarity edge cases accurately', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 6);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1, 6);
    expect(cosineSimilarity([0, 0], [1, 2])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
    expect(() => cosineSimilarity([1, 2], [1])).toThrow(/mismatch/);
  });
});
