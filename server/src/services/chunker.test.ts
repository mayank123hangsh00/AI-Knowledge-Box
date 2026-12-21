import { describe, expect, it } from 'vitest';
import { chunkText, normalizeText } from './chunker.js';

describe('chunker', () => {
  it('returns an empty array for empty or whitespace-only input', () => {
    expect(chunkText('', { maxChars: 200, overlapChars: 40 })).toEqual([]);
    expect(chunkText('   \n\n\t  ', { maxChars: 200, overlapChars: 40 })).toEqual([]);
  });

  it('keeps short input as a single chunk with accurate offsets', () => {
    const input = '  First line.\r\n\r\n\r\nSecond line.  ';
    const normalized = normalizeText(input);
    const chunks = chunkText(input, { maxChars: 200, overlapChars: 40 });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toEqual({
      chunkIndex: 0,
      content: normalized,
      startOffset: 0,
      endOffset: normalized.length,
    });
  });

  it('merges consecutive paragraphs and carries sentence/paragraph overlap', () => {
    const p1 = 'Paragraph one introduces semantic search and dense vectors.';
    const p2 = 'Paragraph two explains why overlap preserves context across boundaries.';
    const p3 = 'Paragraph three covers cosine similarity ranking in SQLite.';
    const text = `${p1}\n\n${p2}\n\n${p3}`;

    const chunks = chunkText(text, { maxChars: 140, overlapChars: 80 });
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]?.content).toContain(p1);
    expect(chunks[0]?.content).toContain(p2);
    // Paragraph two should overlap into chunk 2 because its length (72) <= overlapChars (80).
    expect(chunks[1]?.content).toContain(p2);
    expect(chunks[1]?.content).toContain(p3);

    for (const chunk of chunks) {
      expect(text.slice(chunk.startOffset, chunk.endOffset)).toBe(chunk.content);
    }
  });

  it('splits oversized paragraphs on sentence boundaries', () => {
    const text =
      'Alpha sentence ends here. Beta sentence continues the thought. Gamma sentence finishes cleanly. Delta sentence wraps up everything.';
    const chunks = chunkText(text, { maxChars: 70, overlapChars: 0 });

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(70);
      expect(chunk.content.endsWith('.')).toBe(true);
    }
  });

  it('splits oversized single sentences on word boundaries without crashing', () => {
    const words = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
    const chunks = chunkText(words, { maxChars: 50, overlapChars: 10 });

    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(50);
      expect(words.slice(chunk.startOffset, chunk.endOffset)).toBe(chunk.content);
    }
  });

  it('rejects invalid chunk configuration', () => {
    expect(() => chunkText('hello', { maxChars: 0, overlapChars: 0 })).toThrow();
    expect(() => chunkText('hello', { maxChars: 100, overlapChars: 100 })).toThrow();
  });
});
