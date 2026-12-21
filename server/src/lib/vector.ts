/**
 * Encodes a numeric embedding vector into a compact IEEE-754 little-endian Float32 Buffer
 * suitable for SQLite BLOB storage (4 bytes per dimension).
 */
export function encodeEmbedding(vector: readonly number[]): Buffer {
  const float32 = Float32Array.from(vector);
  return Buffer.from(float32.buffer, float32.byteOffset, float32.byteLength);
}

/**
 * Decodes a SQLite BLOB (Uint8Array / Buffer) into a Float32Array view.
 * Copies only when the underlying buffer offset is not 4-byte aligned.
 */
export function decodeEmbedding(blob: Uint8Array): Float32Array {
  if (blob.byteLength % 4 !== 0) {
    throw new Error(`Invalid embedding BLOB byte length: ${blob.byteLength} (must be multiple of 4).`);
  }
  if (blob.byteOffset % 4 === 0) {
    return new Float32Array(blob.buffer, blob.byteOffset, blob.byteLength / 4);
  }
  const copy = new Uint8Array(blob.byteLength);
  copy.set(blob);
  return new Float32Array(copy.buffer);
}

/**
 * Computes cosine similarity between two equal-length vectors in [-1, 1].
 * Returns 0 if either vector has zero magnitude.
 */
export function cosineSimilarity(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
): number {
  if (a.length !== b.length) {
    throw new Error(`Vector dimension mismatch: ${a.length} vs ${b.length}.`);
  }
  if (a.length === 0) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  if (denominator === 0) {
    return 0;
  }
  return dot / denominator;
}
