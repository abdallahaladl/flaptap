/**
 * Deterministic nested-phrase suppression shared by Coach and Lexicon.
 *
 * The product rule is stricter than exact-match deduplication: once a word or
 * phrase appears inside an accepted multi-word item, it must not appear again
 * as a standalone item. These helpers compare normalized token runs so
 * "kept notes", "notes", and "note" collapse without relying on another model
 * call.
 */

const IRREGULAR_LEMMAS: Record<string, string> = {
  kept: 'keep',
  made: 'make',
  went: 'go',
  gone: 'go',
  said: 'say',
  told: 'tell',
  thought: 'think',
  bought: 'buy',
  brought: 'bring',
  caught: 'catch',
  taught: 'teach',
  took: 'take',
  taken: 'take',
  got: 'get',
  gotten: 'get',
  did: 'do',
  done: 'do',
  was: 'be',
  were: 'be',
  been: 'be',
  had: 'have',
  has: 'have',
  gave: 'give',
  given: 'give',
  found: 'find',
  left: 'leave',
  felt: 'feel',
  became: 'become',
  came: 'come',
  saw: 'see',
  seen: 'see',
};

export function normalizePhraseText(value: string): string {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stemPhraseToken(token: string): string {
  const word = String(token || '').trim();
  if (!word || word.length < 3) return word;
  if (IRREGULAR_LEMMAS[word]) return IRREGULAR_LEMMAS[word];
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 4) {
    const base = word.slice(0, -3);
    return base.endsWith(base.slice(-1)) ? base.slice(0, -1) : base;
  }
  if (word.endsWith('ed') && word.length > 4) {
    const base = word.slice(0, -2);
    return base.endsWith(base.slice(-1)) ? base.slice(0, -1) : base;
  }
  if (word.endsWith('es') && word.length > 3) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

export function phraseTokens(value: string): string[] {
  const normalized = normalizePhraseText(value);
  if (!normalized) return [];
  return normalized.split(' ').map(stemPhraseToken).filter(Boolean);
}

/**
 * True when `needle` is a contiguous run inside `haystack`.
 * Equality counts as containment so callers can use one predicate.
 */
export function isContiguousTokenRun(needle: string[], haystack: string[]): boolean {
  if (needle.length === 0 || haystack.length === 0) return false;
  if (needle.length > haystack.length) return false;
  for (let start = 0; start <= haystack.length - needle.length; start++) {
    let match = true;
    for (let offset = 0; offset < needle.length; offset++) {
      if (haystack[start + offset] !== needle[offset]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

export function phrasesOverlap(first: string, second: string): boolean {
  const a = phraseTokens(first);
  const b = phraseTokens(second);
  if (a.length === 0 || b.length === 0) return false;
  return isContiguousTokenRun(a, b) || isContiguousTokenRun(b, a);
}

export interface NestedDedupeOptions<T> {
  /** Human-readable surface used for comparison. */
  textOf: (item: T) => string;
  /** Higher wins when two candidates overlap. */
  priorityOf?: (item: T) => number;
}

/**
 * Keeps one representative for every overlapping phrase cluster.
 *
 * Candidates are ranked by priority (higher first), then phrase length
 * (longer first), then original order. A candidate is dropped when it overlaps
 * any already-accepted candidate. The returned array preserves the original
 * order so appearance-based UI stays stable.
 */
export function dedupeNestedItems<T>(items: T[], options: NestedDedupeOptions<T>): T[] {
  const ranked = items
    .map((item, originalIndex) => {
      const text = String(options.textOf(item) || '');
      return {
        item,
        originalIndex,
        tokens: phraseTokens(text),
        priority: Number(options.priorityOf?.(item) || 0),
        text,
      };
    })
    .filter((entry) => entry.tokens.length > 0)
    .sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (b.tokens.length !== a.tokens.length) return b.tokens.length - a.tokens.length;
      return a.originalIndex - b.originalIndex;
    });

  const accepted: typeof ranked = [];
  for (const candidate of ranked) {
    const overlaps = accepted.some(
      (current) =>
        isContiguousTokenRun(candidate.tokens, current.tokens) ||
        isContiguousTokenRun(current.tokens, candidate.tokens),
    );
    if (!overlaps) accepted.push(candidate);
  }

  const keep = new Set(accepted.map((entry) => entry.originalIndex));
  return items.filter((_, index) => keep.has(index));
}

/** Category priority for Lexicon extraction. Higher = more specific/valuable. */
export const EXTRACTION_CATEGORY_PRIORITY: Record<string, number> = {
  idiom: 100,
  phrasal_verb: 96,
  collocation: 92,
  conversational_expression: 88,
  slang: 84,
  discourse_marker: 80,
  pattern: 74,
  grammar_structure: 70,
  metaphor_figurative: 66,
  pragmatics_context: 62,
  native_response: 58,
  cultural_reference: 54,
  vocabulary: 50,
  contraction_reduction: 44,
  filler: 38,
  interjection: 34,
  pronunciation_phonetics: 28,
  connected_speech: 24,
  word_sentence_stress: 20,
  linking_sound_changes: 16,
  key_sentence: 8,
};
