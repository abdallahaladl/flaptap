import { LensDepth, LensLine, LineRef, MsRange } from './lens.types';

/** Letters and digits only, so punctuation, apostrophes and hyphens never break a match. */
export function compactText(value: string): string {
  return String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

export function toTermKey(quote: string): string {
  return String(quote || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'+#.]+/gu, ' ')
    .replace(/(^|\s)['.]+|['.]+(?=\s|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface GroundedSpan extends MsRange {
  quote: string;
}

/**
 * Locates a verbatim quote inside a line and returns its exact word-boundary timing.
 * Returns null when the quote does not start and end on word boundaries of the line.
 */
export function groundQuote(line: LensLine, quote: string, occurrence = 1): GroundedSpan | null {
  const target = compactText(quote);
  if (!target) return null;

  const words = line.words.map((w) => compactText(w.word));
  let last: GroundedSpan | null = null;
  let seen = 0;

  for (let from = 0; from < words.length; from++) {
    if (!words[from]) continue;
    let joined = '';
    for (let to = from; to < words.length && joined.length < target.length; to++) {
      joined += words[to];
      if (joined !== target) continue;
      last = {
        startMs: line.words[from].startMs,
        endMs: line.words[to].endMs,
        quote: line.words.slice(from, to + 1).map((w) => w.word).join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%+#']+$/gu, ''),
      };
      seen += 1;
      if (seen >= Math.max(1, occurrence)) return last;
    }
  }
  return last;
}

export function mergeRanges(ranges: MsRange[], gapMs = 0): MsRange[] {
  const sorted = ranges
    .filter((r) => r.endMs > r.startMs)
    .map((r) => ({ startMs: r.startMs, endMs: r.endMs }))
    .sort((a, b) => a.startMs - b.startMs);
  const merged: MsRange[] = [];
  for (const range of sorted) {
    const tail = merged[merged.length - 1];
    if (tail && range.startMs <= tail.endMs + gapMs) {
      tail.endMs = Math.max(tail.endMs, range.endMs);
    } else {
      merged.push(range);
    }
  }
  return merged;
}

export function isLineCovered(line: MsRange, coverage: MsRange[]): boolean {
  const mid = (line.startMs + line.endMs) / 2;
  return coverage.some((c) => mid >= c.startMs && mid < c.endMs);
}

export type LineChunk = MsRange & LineRef;

export interface ChunkLimits {
  maxMs: number;
  maxWords: number;
  minTailMs: number;
}

/**
 * Request size is a trade between recall and quota. Measured on a dense five-minute range:
 * one long request kept about 95% of technical terms and 75% of fillers that short ones found,
 * for a third of the requests. Provider plans are capped by request volume, so long is the default.
 */
export const CHUNK_LIMITS: Record<LensDepth, ChunkLimits> = {
  standard: { maxMs: 300_000, maxWords: 1_100, minTailMs: 60_000 },
  thorough: { maxMs: 100_000, maxWords: 360, minTailMs: 25_000 },
};

/** Splits the still-pending lines into short, contiguous, sentence-aligned chunks. */
export function chunkPendingLines(
  lines: LensLine[],
  isPending: (line: LensLine, index: number) => boolean,
  limits: ChunkLimits,
): LineChunk[] {
  const boundary = (index: number) => lines[index + 1]?.startMs ?? lines[index].endMs;
  const chunks: LineChunk[] = [];
  let current: LineChunk | null = null;
  let words = 0;

  lines.forEach((line, index) => {
    if (!isPending(line, index)) {
      current = null;
      return;
    }
    const lineWords = line.words.length;
    const tooLong =
      current && (line.endMs - current.startMs > limits.maxMs || words + lineWords > limits.maxWords);
    if (!current || tooLong) {
      current = { from: index, to: index, startMs: line.startMs, endMs: boundary(index) };
      words = 0;
      chunks.push(current);
    }
    current.to = index;
    current.endMs = Math.max(boundary(index), line.endMs);
    words += lineWords;
  });

  // A short leftover reads better, and costs one request less, inside the chunk before it.
  const tail = chunks[chunks.length - 1];
  const beforeTail = chunks[chunks.length - 2];
  if (tail && beforeTail && beforeTail.to + 1 === tail.from && tail.endMs - tail.startMs < limits.minTailMs) {
    beforeTail.to = tail.to;
    beforeTail.endMs = tail.endMs;
    chunks.pop();
  }
  return chunks;
}

/** Keeps the longest finding when several from the same lens overlap in time. */
export function dropOverlaps<T extends MsRange>(items: T[], existing: MsRange[] = []): T[] {
  const kept: MsRange[] = [...existing];
  const result: T[] = [];
  const byLength = [...items].sort((a, b) => b.endMs - b.startMs - (a.endMs - a.startMs) || a.startMs - b.startMs);
  for (const item of byLength) {
    if (kept.some((k) => item.startMs < k.endMs && item.endMs > k.startMs)) continue;
    kept.push(item);
    result.push(item);
  }
  return result.sort((a, b) => a.startMs - b.startMs);
}
