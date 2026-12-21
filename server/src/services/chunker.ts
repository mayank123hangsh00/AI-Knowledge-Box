export interface ChunkOptions {
  maxChars: number;
  overlapChars: number;
}

export interface TextChunk {
  chunkIndex: number;
  content: string;
  startOffset: number;
  endOffset: number;
}

interface TextSpan {
  text: string;
  start: number;
  end: number;
}

/**
 * Normalizes line endings, trims trailing spaces per line, and collapses 3+ blank lines
 * while preserving intentional paragraph breaks (\n\n).
 */
export function normalizeText(input: string): string {
  return input
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitParagraphSpans(text: string): TextSpan[] {
  const spans: TextSpan[] = [];
  const regex = /\n{2,}/g;
  let cursor = 0;

  while (true) {
    const match = regex.exec(text);
    const end = match ? match.index : text.length;
    const rawSlice = text.slice(cursor, end);
    const trimmed = rawSlice.trim();
    if (trimmed.length > 0) {
      const leadingWs = rawSlice.indexOf(trimmed);
      const start = cursor + leadingWs;
      spans.push({ text: trimmed, start, end: start + trimmed.length });
    }
    if (!match) break;
    cursor = match.index + match[0].length;
  }

  return spans;
}

function splitSentenceSpans(span: TextSpan): TextSpan[] {
  const results: TextSpan[] = [];
  const boundary = /(?<=[.!?])\s+/g;
  let cursor = 0;

  while (true) {
    const match = boundary.exec(span.text);
    const end = match ? match.index : span.text.length;
    const slice = span.text.slice(cursor, end).trim();
    if (slice.length > 0) {
      const localOffset = span.text.indexOf(slice, cursor);
      results.push({
        text: slice,
        start: span.start + localOffset,
        end: span.start + localOffset + slice.length,
      });
    }
    if (!match) break;
    cursor = match.index + match[0].length;
  }

  return results;
}

function splitWordSpans(span: TextSpan, maxChars: number): TextSpan[] {
  const results: TextSpan[] = [];
  let cursor = span.start;

  while (cursor < span.end) {
    const remaining = span.end - cursor;
    if (remaining <= maxChars) {
      const text = span.text.slice(cursor - span.start).trim();
      if (text.length > 0) {
        const localStart = span.text.indexOf(text, cursor - span.start);
        results.push({
          text,
          start: span.start + localStart,
          end: span.start + localStart + text.length,
        });
      }
      break;
    }

    const windowEnd = cursor + maxChars;
    const windowText = span.text.slice(cursor - span.start, windowEnd - span.start);
    const lastSpace = windowText.lastIndexOf(' ');
    const splitAt = lastSpace > Math.floor(maxChars * 0.3) ? cursor + lastSpace : windowEnd;

    const piece = span.text.slice(cursor - span.start, splitAt - span.start).trim();
    if (piece.length > 0) {
      const localStart = span.text.indexOf(piece, cursor - span.start);
      results.push({
        text: piece,
        start: span.start + localStart,
        end: span.start + localStart + piece.length,
      });
    }

    cursor = splitAt;
    while (cursor < span.end && span.text[cursor - span.start] === ' ') {
      cursor++;
    }
  }

  return results;
}

function toAtomicUnits(normalized: string, maxChars: number): TextSpan[] {
  const paragraphs = splitParagraphSpans(normalized);
  const units: TextSpan[] = [];

  for (const para of paragraphs) {
    if (para.text.length <= maxChars) {
      units.push(para);
      continue;
    }

    const sentences = splitSentenceSpans(para);
    for (const sentence of sentences) {
      if (sentence.text.length <= maxChars) {
        units.push(sentence);
      } else {
        units.push(...splitWordSpans(sentence, maxChars));
      }
    }
  }

  return units;
}

/**
 * Paragraph- and sentence-aware sliding-window chunker with bounded sentence overlap.
 * Guarantees deterministic offsets into the normalized text and avoids mid-word splits.
 */
export function chunkText(rawInput: string, options: ChunkOptions): TextChunk[] {
  const { maxChars, overlapChars } = options;
  if (maxChars <= 0) {
    throw new Error('Chunk maxChars must be positive.');
  }
  if (overlapChars < 0 || overlapChars >= maxChars) {
    throw new Error('Chunk overlapChars must be >= 0 and less than maxChars.');
  }

  const normalized = normalizeText(rawInput);
  if (!normalized) {
    return [];
  }

  if (normalized.length <= maxChars) {
    return [
      {
        chunkIndex: 0,
        content: normalized,
        startOffset: 0,
        endOffset: normalized.length,
      },
    ];
  }

  const units = toAtomicUnits(normalized, maxChars);
  const chunks: TextChunk[] = [];
  let startIdx = 0;

  while (startIdx < units.length) {
    let endIdx = startIdx;
    const first = units[startIdx];
    if (!first) break;

    let currentStart = first.start;
    let currentEnd = first.end;

    while (endIdx + 1 < units.length) {
      const next = units[endIdx + 1];
      if (!next) break;
      const combinedLength = next.end - currentStart;
      if (combinedLength > maxChars) {
        break;
      }
      currentEnd = next.end;
      endIdx++;
    }

    chunks.push({
      chunkIndex: chunks.length,
      content: normalized.slice(currentStart, currentEnd).trim(),
      startOffset: currentStart,
      endOffset: currentEnd,
    });

    if (endIdx >= units.length - 1) {
      break;
    }

    // Walk backward from endIdx to retain complete trailing unit(s) within overlapChars
    let nextStartIdx = endIdx + 1;
    if (overlapChars > 0) {
      let candidate = endIdx;
      while (candidate > startIdx) {
        const span = units[candidate];
        if (!span) break;
        const overlapLen = currentEnd - span.start;
        if (overlapLen <= overlapChars) {
          nextStartIdx = candidate;
          candidate--;
        } else {
          break;
        }
      }
    }

    // Always advance at least one unit to guarantee termination.
    startIdx = nextStartIdx <= startIdx ? endIdx + 1 : nextStartIdx;
  }

  return chunks;
}
