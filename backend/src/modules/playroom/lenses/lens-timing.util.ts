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

/** The most words one request reads. Longer parts start to miss things, whatever the model. */
export const MAX_PART_WORDS: Record<LensDepth, number> = { standard: 1_100, thorough: 360 };

/** Cuts the still-pending lines into `count` contiguous parts of about the same length, plus one cut per gap. */
export function splitPendingLines(
  lines: LensLine[],
  isPending: (line: LensLine, index: number) => boolean,
  count: number,
): LineChunk[] {
  const total = lines.reduce((sum, line, i) => sum + (isPending(line, i) ? line.words.length : 0), 0);
  const parts: LineChunk[] = [];
  let share = -1;
  let passed = 0;
  let open = false;
  lines.forEach((line, index) => {
    if (!isPending(line, index)) {
      open = false;
      return;
    }
    const at = Math.min(count - 1, Math.floor(((passed + line.words.length / 2) / Math.max(1, total)) * count));
    passed += line.words.length;
    if (open && at === share) parts[parts.length - 1] = lineRange(lines, parts[parts.length - 1].from, index);
    else parts.push(lineRange(lines, index, index));
    open = true;
    share = at;
  });
  return parts;
}

/** Lines `from` to `to`, and the time they cover up to the start of the next line. */
export function lineRange(lines: LensLine[], from: number, to: number): LineChunk {
  return { from, to, startMs: lines[from].startMs, endMs: Math.max(lines[to + 1]?.startMs ?? 0, lines[to].endMs) };
}
