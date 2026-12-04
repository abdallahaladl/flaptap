import { Injectable, Logger, Optional } from '@nestjs/common';
import { AiClient } from '../../core/ai/ai.client';
import { getLanguage, ResolvedLanguage } from '../../core/ai/languages';
import { parseModelJsonObject } from '../../core/ai/parse-json.util';
import { buildSentenceTranslationGuidance } from '../../core/ai/translation-rules.util';
import { AiProvidersService } from '../ai-providers/ai-providers.service';
import { TranscriptCue, TranscriptResult, TranscriptService, TimedWord } from '../tracks/media-hub/transcript.service';
import { ChannelsRepository } from './channels.repository';
import {
  ChannelReviewAiOptions,
  ChannelReviewExample,
  ChannelReviewItemKind,
  ChannelReviewSeed,
  ChannelReviewSummary,
} from './channels.types';

const ALLOWED_KINDS: ChannelReviewItemKind[] = [
  'idiom',
  'phrasal_verb',
  'expression',
  'slang',
  'word',
  'sentence',
];

const GARBAGE_PATTERNS = [
  /\b\d+(?:[.,]\d+)?\s*[kKmMbB]?\s*views?\b/i,
  /\byoutube\s*short\b/i,
  /^#[\p{L}\p{N}_-]+/u,
  /#learn_english/i,
  /^(?:title|description)\s+line\s+from\s+this\s+short/i,
];

interface ReviewJob {
  userId: string;
  channelId: string;
  videoId: string;
  force: boolean;
  keyId?: string;
  model?: string;
  variant?: string;
  targetLanguage?: string;
}

export interface RawAiReviewSeed extends ChannelReviewSeed {
  cueStart?: number | null;
  cueEnd?: number | null;
  anchors?: string[];
}

export interface ResolvedReviewItemResult {
  items: ChannelReviewSeed[];
  usedVisualFallback: boolean;
}

export interface UncoveredSpeechBlock {
  startCue: number;
  endCue: number;
  startSec: number;
  endSec: number;
  cueCount: number;
  textSample: string;
}

const WORD_RX = /[a-z0-9']+/g;

const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'to',
  'of',
  'in',
  'on',
  'at',
  'for',
  'it',
  'is',
  'are',
  'am',
  'be',
  'you',
  'your',
  'my',
  'i',
  'we',
  'they',
  'he',
  'she',
  'this',
  'that',
  'just',
  'so',
  'really',
  'very',
  'all',
  'right',
  'but',
  'and',
  'or',
  'not',
  'do',
  'does',
  'did',
  'have',
  'has',
  'had',
  'will',
  'would',
  'can',
  'could',
  'me',
  'him',
  'her',
  'them',
  'us',
  'up',
]);

const IRREGULAR_STEMS: Record<string, string> = {
  went: 'go',
  going: 'go',
  gone: 'go',
  goes: 'go',
  kept: 'keep',
  keeping: 'keep',
  keeps: 'keep',
  bit: 'bite',
  bitten: 'bite',
  biting: 'bite',
  bites: 'bite',
  zipped: 'zip',
  zipping: 'zip',
  zips: 'zip',
  got: 'get',
  gotten: 'get',
  getting: 'get',
  gets: 'get',
  took: 'take',
  taken: 'take',
  taking: 'take',
  takes: 'take',
  made: 'make',
  making: 'make',
  makes: 'make',
  came: 'come',
  coming: 'come',
  comes: 'come',
  saw: 'see',
  seen: 'see',
  seeing: 'see',
  sees: 'see',
  said: 'say',
  saying: 'say',
  says: 'say',
  gave: 'give',
  given: 'give',
  giving: 'give',
  gives: 'give',
  found: 'find',
  finding: 'find',
  finds: 'find',
  thought: 'think',
  thinking: 'think',
  thinks: 'think',
  told: 'tell',
  telling: 'tell',
  tells: 'tell',
  ran: 'run',
  running: 'run',
  runs: 'run',
  sat: 'sit',
  sitting: 'sit',
  sits: 'sit',
  stood: 'stand',
  standing: 'stand',
  stands: 'stand',
  lost: 'lose',
  losing: 'lose',
  loses: 'lose',
  paid: 'pay',
  paying: 'pay',
  pays: 'pay',
  met: 'meet',
  meeting: 'meet',
  meets: 'meet',
  felt: 'feel',
  feeling: 'feel',
  feels: 'feel',
  left: 'leave',
  leaving: 'leave',
  leaves: 'leave',
  brought: 'bring',
  bringing: 'bring',
  brings: 'bring',
  held: 'hold',
  holding: 'hold',
  holds: 'hold',
  wrote: 'write',
  written: 'write',
  writing: 'write',
  writes: 'write',
  spoke: 'speak',
  spoken: 'speak',
  speaking: 'speak',
  speaks: 'speak',
  broke: 'break',
  broken: 'break',
  breaking: 'break',
  breaks: 'break',
  caught: 'catch',
  catching: 'catch',
  catches: 'catch',
  threw: 'throw',
  thrown: 'throw',
  throwing: 'throw',
  throws: 'throw',
  drew: 'draw',
  drawn: 'draw',
  drawing: 'draw',
  draws: 'draw',
  fell: 'fall',
  fallen: 'fall',
  falling: 'fall',
  falls: 'fall',
  starving: 'starve',
  starved: 'starve',
  starves: 'starve',
};

const CONTRACTION_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b(i)'m\b/gi, '$1 am'],
  [/\b(you|we|they)'re\b/gi, '$1 are'],
  [/\b(he|she|it|that|there|here|what|who)'s\b/gi, '$1 is'],
  [/\b(can)'t\b/gi, 'can not'],
  [/\b(won)'t\b/gi, 'will not'],
  [/\b(shan)'t\b/gi, 'shall not'],
  [/\b([a-z]+)n't\b/gi, '$1 not'],
  [/\b([a-z]+)'ve\b/gi, '$1 have'],
  [/\b([a-z]+)'ll\b/gi, '$1 will'],
  [/\b([a-z]+)'d\b/gi, '$1 would'],
];

const SCRIPT_REGEX_BY_CODE: Record<string, RegExp> = {
  ar: /[\u0600-\u06FF]/,
  fa: /[\u0600-\u06FF]/,
  ur: /[\u0600-\u06FF]/,
  ps: /[\u0600-\u06FF]/,
  sd: /[\u0600-\u06FF]/,
  ug: /[\u0600-\u06FF]/,
  ckb: /[\u0600-\u06FF]/,
  ks: /[\u0600-\u06FF]/,
  bal: /[\u0600-\u06FF]/,
  he: /[\u0590-\u05FF]/,
  yi: /[\u0590-\u05FF]/,
  ru: /[\u0400-\u04FF]/,
  uk: /[\u0400-\u04FF]/,
  be: /[\u0400-\u04FF]/,
  bg: /[\u0400-\u04FF]/,
  sr: /[\u0400-\u04FF]/,
  mk: /[\u0400-\u04FF]/,
  kk: /[\u0400-\u04FF]/,
  ky: /[\u0400-\u04FF]/,
  tg: /[\u0400-\u04FF]/,
  mn: /[\u0400-\u04FF]/,
  tt: /[\u0400-\u04FF]/,
  ba: /[\u0400-\u04FF]/,
  rue: /[\u0400-\u04FF]/,
  el: /[\u0370-\u03FF]/,
  hi: /[\u0900-\u097F]/,
  mr: /[\u0900-\u097F]/,
  ne: /[\u0900-\u097F]/,
  sa: /[\u0900-\u097F]/,
  mai: /[\u0900-\u097F]/,
  bn: /[\u0980-\u09FF]/,
  as: /[\u0980-\u09FF]/,
  pa: /[\u0A00-\u0A7F]/,
  gu: /[\u0A80-\u0AFF]/,
  ta: /[\u0B80-\u0BFF]/,
  te: /[\u0C00-\u0C7F]/,
  kn: /[\u0C80-\u0CFF]/,
  ml: /[\u0D00-\u0D7F]/,
  th: /[\u0E00-\u0E7F]/,
  lo: /[\u0E80-\u0EFF]/,
  zh: /[\u4E00-\u9FFF]/,
  yue: /[\u4E00-\u9FFF]/,
  ja: /[\u3040-\u30FF\u4E00-\u9FFF]/,
  ko: /[\uAC00-\uD7AF\u1100-\u11FF]/,
  hy: /[\u0530-\u058F]/,
  ka: /[\u10A0-\u10FF]/,
  am: /[\u1200-\u137F]/,
  ti: /[\u1200-\u137F]/,
};

function normalizeToken(value: string): string {
  let text = String(value || '')
    .toLowerCase()
    .replace(/>>+/g, ' ')
    .replace(/[’‘`]/g, "'");
  for (const [rx, rep] of CONTRACTION_REPLACEMENTS) {
    text = text.replace(rx, rep);
  }
  return text.replace(/\s+/g, ' ').trim();
}

function tokenize(value: string): string[] {
  const matches = normalizeToken(value).match(WORD_RX);
  return matches ? matches.map((t) => t.replace(/^'+|'+$/g, '')).filter(Boolean) : [];
}

export function normalizeAndStemToken(token: string): string {
  const clean = String(token || '')
    .toLowerCase()
    .replace(/^'+|'+$/g, '')
    .trim();
  if (!clean) return '';
  if (IRREGULAR_STEMS[clean]) return IRREGULAR_STEMS[clean];
  if (clean.length > 5 && clean.endsWith('ing')) {
    let base = clean.slice(0, -3);
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {
      base = base.slice(0, -1);
    }
    return IRREGULAR_STEMS[base] || base;
  }
  if (clean.length > 4 && clean.endsWith('ied')) {
    return `${clean.slice(0, -3)}y`;
  }
  if (clean.length > 4 && clean.endsWith('ed')) {
    let base = clean.slice(0, -2);
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2]) {
      base = base.slice(0, -1);
    }
    return IRREGULAR_STEMS[base] || base;
  }
  if (clean.length > 4 && clean.endsWith('ies')) {
    return `${clean.slice(0, -3)}y`;
  }
  if (clean.length > 4 && (clean.endsWith('ches') || clean.endsWith('shes') || clean.endsWith('xes') || clean.endsWith('zes') || clean.endsWith('ses'))) {
    return clean.slice(0, -2);
  }
  if (clean.length > 3 && clean.endsWith('s') && !clean.endsWith('ss') && !clean.endsWith('us') && !clean.endsWith('is')) {
    return clean.slice(0, -1);
  }
  return clean;
}

function stemTokens(value: string): string[] {
  return tokenize(value)
    .map(normalizeAndStemToken)
    .filter(Boolean);
}

function contentStemTokens(stems: string[]): string[] {
  const filtered = stems.filter((s) => !STOPWORDS.has(s));
  return filtered.length > 0 ? filtered : stems;
}

function roundSec(value: number): number {
  return Math.round(Math.max(0, value) * 1000) / 1000;
}

export function normalizeReviewTextKey(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[.!?,"“”]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isValidReviewSeed(seed: { text?: string; meaning?: string }): boolean {
  const text = String(seed?.text || '').trim();
  if (text.length < 2 || text.length > 180) return false;
  if (!/[A-Za-z]{2,}/.test(text)) return false;
  for (const rx of GARBAGE_PATTERNS) {
    if (rx.test(text)) return false;
  }
  const meaning = String(seed?.meaning || '').trim();
  if (meaning && /^(?:title|description)\s+line\s+from\s+this\s+short/i.test(meaning)) {
    return false;
  }
  return true;
}

interface CueMatchScore {
  matched: boolean;
  score: number;
  matchedByText: boolean;
}

function scorePhraseAgainstCue(
  phraseStems: string[],
  phraseContent: string[],
  rawPhraseNorm: string,
  cueStems: string[],
  cueNorm: string,
): number {
  if (phraseStems.length === 0 || cueStems.length === 0) return 0;

  if (rawPhraseNorm.length >= 3 && cueNorm.includes(rawPhraseNorm)) {
    return 1.0;
  }

  // Exact contiguous stemmed sequence
  if (phraseStems.length <= cueStems.length) {
    for (let i = 0; i + phraseStems.length <= cueStems.length; i++) {
      let allMatch = true;
      for (let j = 0; j < phraseStems.length; j++) {
        if (cueStems[i + j] !== phraseStems[j]) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) return 0.96;
    }
  }

  const cueSet = new Set(cueStems);
  let totalHits = 0;
  for (const t of phraseStems) {
    if (cueSet.has(t)) totalHits += 1;
  }
  let contentHits = 0;
  for (const c of phraseContent) {
    if (cueSet.has(c)) contentHits += 1;
  }

  const requiredContent =
    phraseContent.length <= 1
      ? phraseContent.length
      : Math.max(2, Math.ceil(phraseContent.length * 0.65));
  if (contentHits < requiredContent) return 0;

  const contentRatio = contentHits / Math.max(1, phraseContent.length);
  const totalRatio = totalHits / Math.max(1, phraseStems.length);

  if (contentHits === phraseContent.length && totalRatio >= 0.5) {
    return 0.78 + 0.14 * totalRatio;
  }
  if (contentRatio >= 0.65 && totalRatio >= 0.5) {
    return 0.62 + 0.2 * contentRatio;
  }
  return 0;
}

function scoreItemAgainstCue(
  item: { text: string; anchors?: string[]; contextSentence?: string },
  cueText: string,
): CueMatchScore {
  const cueNorm = normalizeToken(cueText);
  const cueStems = stemTokens(cueText);
  if (!cueStems.length) return { matched: false, score: 0, matchedByText: false };

  const textNorm = normalizeToken(item.text);
  const textStems = stemTokens(item.text);
  const textContent = contentStemTokens(textStems);
  const textScore = scorePhraseAgainstCue(textStems, textContent, textNorm, cueStems, cueNorm);

  let anchorScore = 0;
  const anchorCandidates = [
    ...(Array.isArray(item.anchors) ? item.anchors : []),
    item.contextSentence || '',
  ]
    .map((s) => String(s || '').trim())
    .filter(Boolean);

  const cueSet = new Set(cueStems);
  const sharesTextContent = textContent.some((c) => cueSet.has(c));

  for (const anch of anchorCandidates) {
    const anchNorm = normalizeToken(anch);
    const anchStems = stemTokens(anch);
    const anchContent = contentStemTokens(anchStems);
    if (anchStems.length === 0) continue;
    const s = scorePhraseAgainstCue(anchStems, anchContent, anchNorm, cueStems, cueNorm);
    if (s >= 0.78 && (sharesTextContent || s >= 0.94)) {
      anchorScore = Math.max(anchorScore, s * 0.92);
    }
  }

  const best = Math.max(textScore, anchorScore);
  return {
    matched: best > 0,
    score: best,
    matchedByText: textScore > 0,
  };
}

interface CleanTimedWord {
  stem: string;
  start_sec: number;
  end_sec: number;
  cue_index?: number;
}

function buildCleanTimedWords(
  tokens: Array<{ word: string; clean?: string; start_sec: number; end_sec: number; cue_index?: number }>,
): CleanTimedWord[] {
  if (!Array.isArray(tokens)) return [];
  const out: CleanTimedWord[] = [];
  for (const t of tokens) {
    const raw = String(t?.clean || t?.word || '').trim();
    if (!raw || /^>+$/.test(raw)) continue;
    const tok = tokenize(raw)[0] || '';
    const stem = normalizeAndStemToken(tok);
    if (!stem) continue;
    out.push({
      stem,
      start_sec: Number(t.start_sec) || 0,
      end_sec: Number(t.end_sec) || 0,
      cue_index: typeof t.cue_index === 'number' ? t.cue_index : undefined,
    });
  }
  return out;
}

function getCueWordSpan(
  cueIdxStart: number,
  cueIdxEnd: number,
  cues: Array<{ start_sec: number; end_sec: number }>,
  wordTokens: CleanTimedWord[],
): {
  startSec: number;
  endSec: number;
  firstWordStart: number | null;
  lastWordEnd: number | null;
  nextWordStart: number | null;
} {
  const cueStart = Number(cues[cueIdxStart]?.start_sec) || 0;
  const cueEnd = Number(cues[cueIdxEnd]?.end_sec) || cueStart;

  if (!wordTokens.length) {
    return {
      startSec: roundSec(cueStart),
      endSec: roundSec(Math.max(cueStart, cueEnd)),
      firstWordStart: null,
      lastWordEnd: null,
      nextWordStart: null,
    };
  }

  const hasCueIndices = wordTokens.some((w) => typeof w.cue_index === 'number');
  const insideWords: CleanTimedWord[] = [];
  let nextWordAfter: CleanTimedWord | null = null;

  for (const w of wordTokens) {
    const inRange = hasCueIndices && typeof w.cue_index === 'number'
      ? w.cue_index >= cueIdxStart && w.cue_index <= cueIdxEnd
      : w.start_sec >= cueStart - 0.02 && w.start_sec < cueEnd - 0.02;

    if (inRange) {
      insideWords.push(w);
    } else if (
      hasCueIndices && typeof w.cue_index === 'number'
        ? w.cue_index > cueIdxEnd
        : w.start_sec >= cueEnd - 0.02
    ) {
      if (!nextWordAfter) nextWordAfter = w;
    }
  }

  if (insideWords.length === 0) {
    return {
      startSec: roundSec(cueStart),
      endSec: roundSec(Math.max(cueStart, cueEnd)),
      firstWordStart: null,
      lastWordEnd: null,
      nextWordStart: nextWordAfter ? nextWordAfter.start_sec : null,
    };
  }

  const firstStart = insideWords[0].start_sec;
  const lastEnd = insideWords[insideWords.length - 1].end_sec;
  const nextStart = nextWordAfter ? nextWordAfter.start_sec : null;

  let resolvedEnd = lastEnd;
  if (nextStart !== null && nextStart > lastEnd) {
    const pause = nextStart - lastEnd;
    if (pause > 0.06) {
      resolvedEnd = Math.min(lastEnd + 0.25, nextStart - 0.05);
    } else {
      resolvedEnd = Math.max(firstStart, Math.min(lastEnd, nextStart - 0.05));
    }
  } else if (nextStart !== null && nextStart <= lastEnd) {
    resolvedEnd = Math.max(firstStart, nextStart - 0.05);
  }

  return {
    startSec: roundSec(firstStart),
    endSec: roundSec(Math.max(firstStart, resolvedEnd)),
    firstWordStart: firstStart,
    lastWordEnd: lastEnd,
    nextWordStart: nextStart,
  };
}

/**
 * Locates an AI-quoted phrase or idiom inside the transcript's cues/timed_words.
 * Spans contiguous montage clips across the full demonstration without arbitrary
 * duration truncation, while maintaining 50ms clearance before the next non-matching onset.
 */
export function locateQuoteInTranscript(
  quote: string,
  tokens: Array<{ word: string; clean?: string; start_sec: number; end_sec: number; cue_index?: number }>,
  fallbackCues: Array<{ start_sec: number; end_sec: number; text: string }> = [],
): { startSec: number; endSec: number } {
  const quoteStems = stemTokens(quote);
  if (quoteStems.length === 0) return { startSec: 0, endSec: 0 };

  const wordTokens = buildCleanTimedWords(tokens);

  if (Array.isArray(fallbackCues) && fallbackCues.length > 0) {
    const matchingCueIdxs: number[] = [];
    for (let idx = 0; idx < fallbackCues.length; idx++) {
      const res = scoreItemAgainstCue({ text: quote }, fallbackCues[idx].text);
      if (res.matched) {
        matchingCueIdxs.push(idx);
      }
    }

    if (matchingCueIdxs.length > 0) {
      const firstIdx = matchingCueIdxs[0];
      let lastIdx = firstIdx;
      for (let i = 1; i < matchingCueIdxs.length; i++) {
        const nextIdx = matchingCueIdxs[i];
        if (nextIdx - lastIdx <= 3) {
          lastIdx = nextIdx;
        } else {
          break;
        }
      }

      const span = getCueWordSpan(firstIdx, lastIdx, fallbackCues, wordTokens);
      return { startSec: span.startSec, endSec: span.endSec };
    }
  }

  if (wordTokens.length === 0) return { startSec: 0, endSec: 0 };

  // 1) Exact contiguous stemmed word sequence
  for (let i = 0; i + quoteStems.length <= wordTokens.length; i++) {
    let ok = true;
    for (let j = 0; j < quoteStems.length; j++) {
      if (wordTokens[i + j].stem !== quoteStems[j]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      const start = wordTokens[i].start_sec;
      const lastEnd = wordTokens[i + quoteStems.length - 1].end_sec;
      const nextWord = wordTokens[i + quoteStems.length];
      const end = nextWord ? Math.min(lastEnd + 0.25, Math.max(lastEnd, nextWord.start_sec - 0.05)) : lastEnd + 0.25;
      return { startSec: roundSec(start), endSec: roundSec(Math.max(start, end)) };
    }
  }

  // 2) Sliding window with tolerant content overlap
  const content = contentStemTokens(quoteStems);
  const reqContent = content.length <= 1 ? content.length : Math.max(2, Math.ceil(content.length * 0.65));
  let best: { score: number; start: number; end: number } | null = null;
  const winLen = Math.max(quoteStems.length, 2);
  for (let i = 0; i < wordTokens.length; i++) {
    const winSet = new Set(wordTokens.slice(i, i + winLen + 1).map((w) => w.stem));
    let cHits = 0;
    for (const c of content) {
      if (winSet.has(c)) cHits += 1;
    }
    if (cHits >= reqContent) {
      const endIdx = Math.min(wordTokens.length - 1, i + quoteStems.length - 1);
      const nextWord = wordTokens[endIdx + 1];
      const lastEnd = wordTokens[endIdx].end_sec;
      const end = nextWord ? Math.min(lastEnd + 0.25, Math.max(lastEnd, nextWord.start_sec - 0.05)) : lastEnd + 0.25;
      if (!best || cHits > best.score) {
        best = { score: cHits, start: wordTokens[i].start_sec, end };
      }
    }
  }
  if (best) return { startSec: roundSec(best.start), endSec: roundSec(Math.max(best.start, best.end)) };

  return { startSec: 0, endSec: 0 };
}

export function formatIndexedTranscriptForAi(transcript: TranscriptResult | null): string {
  if (!transcript) return '';
  if (Array.isArray(transcript.cues) && transcript.cues.length > 0) {
    return transcript.cues
      .map((c, idx) => {
        const clean = String(c.text || '')
          .replace(/>>+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (!clean) return '';
        const s = (Number(c.start_sec) || 0).toFixed(3);
        const e = (Number(c.end_sec) || 0).toFixed(3);
        return `#${idx} [${s}-${e}] ${clean}`;
      })
      .filter(Boolean)
      .join('\n')
      .slice(0, 24000);
  }
  return String(transcript.full_raw_transcript || '')
    .replace(/>>+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24000);
}

/**
 * Checks whether any grounded item has missing or untranslated fields relative to the
 * user's target language & dialect (e.g. English leaked into Arabic translation/examples).
 */
export function needsLanguageRepair(
  items: ChannelReviewSeed[],
  targetLanguageTag: string,
): boolean {
  const lang = getLanguage(targetLanguageTag || 'ar-eg');
  if (lang.code === 'en') return false;
  const scriptRx = SCRIPT_REGEX_BY_CODE[lang.code] || null;

  for (const item of items) {
    const tr = String(item.translation || '').trim();
    if (!tr || normalizeReviewTextKey(tr) === normalizeReviewTextKey(item.text)) {
      return true;
    }
    if (scriptRx && !scriptRx.test(tr)) {
      return true;
    }
    const meaning = String(item.meaning || '').trim();
    if (meaning && scriptRx && !scriptRx.test(meaning)) {
      return true;
    }
    const focus = String(item.focusTip || '').trim();
    if (focus && scriptRx && !scriptRx.test(focus)) {
      return true;
    }
    if (Array.isArray(item.examples)) {
      for (const ex of item.examples) {
        if (!ex.en) continue;
        const exTr = String(ex.tr || '').trim();
        if (!exTr || normalizeReviewTextKey(exTr) === normalizeReviewTextKey(ex.en)) {
          return true;
        }
        if (scriptRx && !scriptRx.test(exTr)) {
          return true;
        }
      }
    }
  }
  return false;
}

function areVariantPhrases(a: string, b: string): boolean {
  const ka = normalizeReviewTextKey(a);
  const kb = normalizeReviewTextKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;

  const sa = stemTokens(a);
  const sb = stemTokens(b);
  if (!sa.length || !sb.length) return false;
  if (sa.join(' ') === sb.join(' ')) return true;

  const ca = contentStemTokens(sa);
  const cb = contentStemTokens(sb);
  const setA = new Set(ca);
  const setB = new Set(cb);
  const [smaller, largerSet] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  if (smaller.size === 0) return false;
  let shared = 0;
  for (const tok of smaller) {
    if (largerSet.has(tok)) shared += 1;
  }
  const unionSize = new Set([...setA, ...setB]).size;
  return shared === smaller.size && shared / Math.max(1, unionSize) >= 0.65;
}

function cleanItemExamples(text: string, rawExamples: ChannelReviewExample[] | undefined): ChannelReviewExample[] {
  if (!Array.isArray(rawExamples)) return [];
  const seen = new Set<string>();
  const textKey = normalizeReviewTextKey(text);
  const rich: ChannelReviewExample[] = [];
  const exactOnly: ChannelReviewExample[] = [];

  for (const ex of rawExamples) {
    const en = String(ex?.en || '').trim();
    if (!en) continue;
    const key = normalizeReviewTextKey(en);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const cleaned = { en, tr: String(ex?.tr || '').trim() };
    if (key === textKey) exactOnly.push(cleaned);
    else rich.push(cleaned);
  }

  return (rich.length > 0 ? rich : exactOnly).slice(0, 3);
}

interface GroundedCandidate {
  seed: RawAiReviewSeed;
  cueStart: number;
  cueEnd: number;
  startSec: number;
  endSec: number;
  cueGrounded: boolean;
}

function findBestCueClusterForCandidate(
  seed: RawAiReviewSeed,
  cues: TranscriptCue[],
): { startIdx: number; endIdx: number; grounded: boolean } {
  if (!cues.length) return { startIdx: -1, endIdx: -1, grounded: false };

  const scores = cues.map((c) => scoreItemAgainstCue(seed, c.text));
  const aiStart = typeof seed.cueStart === 'number' && Number.isFinite(seed.cueStart)
    ? Math.max(0, Math.min(cues.length - 1, Math.floor(seed.cueStart)))
    : -1;
  const aiEnd = typeof seed.cueEnd === 'number' && Number.isFinite(seed.cueEnd)
    ? Math.max(aiStart, Math.min(cues.length - 1, Math.floor(seed.cueEnd)))
    : -1;

  // Validate AI-supplied cue range if any cue inside genuinely matches
  if (aiStart >= 0 && aiEnd >= aiStart) {
    let hasMatchInside = false;
    for (let i = aiStart; i <= aiEnd; i++) {
      if (scores[i].matched) {
        hasMatchInside = true;
        break;
      }
    }
    if (hasMatchInside) {
      let s = aiStart;
      let e = aiEnd;
      while (s > 0 && scores[s - 1].matched) s -= 1;
      while (e + 1 < cues.length && scores[e + 1].matched) e += 1;
      // Trim non-matching outer boundary cues
      while (s < e && !scores[s].matched) s += 1;
      while (e > s && !scores[e].matched) e -= 1;
      return { startIdx: s, endIdx: e, grounded: true };
    }
  }

  // Fallback: discover strongest contiguous cluster across all cues (bridging up to 2 ASR-garbled cues)
  const clusters: Array<{ startIdx: number; endIdx: number; totalScore: number; hits: number }> = [];
  let cur: { startIdx: number; endIdx: number; totalScore: number; hits: number } | null = null;

  for (let i = 0; i < cues.length; i++) {
    if (!scores[i].matched) continue;
    if (!cur) {
      cur = { startIdx: i, endIdx: i, totalScore: scores[i].score, hits: 1 };
    } else if (i - cur.endIdx <= 3) {
      cur.endIdx = i;
      cur.totalScore += scores[i].score;
      cur.hits += 1;
    } else {
      clusters.push(cur);
      cur = { startIdx: i, endIdx: i, totalScore: scores[i].score, hits: 1 };
    }
  }
  if (cur) clusters.push(cur);

  if (clusters.length === 0) return { startIdx: -1, endIdx: -1, grounded: false };

  clusters.sort((a, b) => b.totalScore - a.totalScore || b.hits - a.hits || a.startIdx - b.startIdx);
  return { startIdx: clusters[0].startIdx, endIdx: clusters[0].endIdx, grounded: true };
}

function isAsrGarbledBlock(slice: TranscriptCue[]): boolean {
  if (!Array.isArray(slice) || slice.length < 2) return false;
  let nonAlphaCount = 0;
  const shortCounts = new Map<string, number>();

  for (const cue of slice) {
    const clean = String(cue?.text || '')
      .replace(/>>+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    if (!clean) continue;
    if (!/[a-z]{2,}/.test(clean)) {
      nonAlphaCount += 1;
    }
    const toks = tokenize(clean);
    if (toks.length > 0 && toks.length <= 2) {
      const key = toks.join(' ');
      shortCounts.set(key, (shortCounts.get(key) || 0) + 1);
    }
  }

  if (nonAlphaCount >= 2) return true;
  for (const count of shortCounts.values()) {
    if (count >= 2) return true;
  }
  return false;
}

/**
 * Finds contiguous speech blocks in the transcript that are not yet covered by any
 * extracted review item (e.g. an opening segment misheard by YouTube ASR).
 */
export function findUncoveredSpeechBlocks(
  cues: TranscriptCue[],
  items: ChannelReviewSeed[],
): UncoveredSpeechBlock[] {
  if (!Array.isArray(cues) || cues.length === 0) return [];
  const blocks: UncoveredSpeechBlock[] = [];
  let cur: UncoveredSpeechBlock | null = null;

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const clean = String(cue?.text || '')
      .replace(/>>+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const s = Number(cue?.start_sec) || 0;
    const e = Number(cue?.end_sec) || s;
    const mid = (s + e) / 2;

    const covered =
      !clean ||
      items.some(
        (it) => mid >= (Number(it.startSec) || 0) - 0.15 && mid <= (Number(it.endSec) || 0) + 0.15,
      );

    if (covered) {
      if (cur) {
        blocks.push(cur);
        cur = null;
      }
      continue;
    }

    if (!cur) {
      cur = {
        startCue: i,
        endCue: i,
        startSec: roundSec(s),
        endSec: roundSec(e),
        cueCount: 1,
        textSample: clean,
      };
    } else {
      cur.endCue = i;
      cur.endSec = roundSec(Math.max(cur.endSec, e));
      cur.cueCount += 1;
      if (cur.textSample.length < 180) {
        cur.textSample = `${cur.textSample} | ${clean}`.slice(0, 180);
      }
    }
  }
  if (cur) blocks.push(cur);

  return blocks.filter((b) => b.cueCount >= 3 && b.endSec - b.startSec >= 3.5);
}

/**
 * Deterministic grounding, variant deduplication, non-overlapping cue partitioning,
 * and millisecond word-level timestamp refinement across all items extracted for one video.
 */
export function resolveIdiomSegments(
  rawSeeds: RawAiReviewSeed[],
  transcript: TranscriptResult | null,
  options: {
    durationSeconds?: number;
    maxItems?: number;
    usedYoutubeVideo?: boolean;
  } = {},
): ResolvedReviewItemResult {
  const cues = Array.isArray(transcript?.cues) ? transcript!.cues : [];
  const timedWords = Array.isArray(transcript?.timed_words) ? transcript!.timed_words : [];
  const wordTokens = buildCleanTimedWords(timedWords);
  const duration = Number(options.durationSeconds) || Number(transcript?.duration_seconds) || 0;
  const maxItems = options.maxItems || (duration > 120 ? 24 : 10);

  const validRaw = rawSeeds.filter((s) => isValidReviewSeed(s));
  if (validRaw.length === 0) {
    return { items: [], usedVisualFallback: false };
  }

  const hasTranscript = cues.length > 0 || wordTokens.length > 0;
  const candidates: GroundedCandidate[] = [];
  const deferred: RawAiReviewSeed[] = [];
  const claimedCues = new Set<number>();

  // Pass 1: Strict text/anchor transcript grounding
  for (const seed of validRaw) {
    const text = String(seed.text || '').trim();
    const kind = ALLOWED_KINDS.includes(seed.kind) ? seed.kind : 'expression';
    const cleanedExamples = cleanItemExamples(text, seed.examples);
    const normalizedSeed: RawAiReviewSeed = {
      ...seed,
      kind,
      text,
      examples: cleanedExamples,
    };

    if (cues.length > 0) {
      const cluster = findBestCueClusterForCandidate(normalizedSeed, cues);
      if (cluster.grounded) {
        for (let ci = cluster.startIdx; ci <= cluster.endIdx; ci++) {
          claimedCues.add(ci);
        }
        candidates.push({
          seed: normalizedSeed,
          cueStart: cluster.startIdx,
          cueEnd: cluster.endIdx,
          startSec: Number(cues[cluster.startIdx]?.start_sec) || 0,
          endSec: Number(cues[cluster.endIdx]?.end_sec) || 0,
          cueGrounded: true,
        });
        continue;
      }
    }

    if (wordTokens.length > 0) {
      const loc = locateQuoteInTranscript(text, timedWords, []);
      if (loc.endSec > loc.startSec) {
        candidates.push({
          seed: normalizedSeed,
          cueStart: -1,
          cueEnd: -1,
          startSec: loc.startSec,
          endSec: loc.endSec,
          cueGrounded: true,
        });
        continue;
      }
    }

    if (!hasTranscript && options.usedYoutubeVideo) {
      const s = roundSec(Math.max(0, Number(seed.startSec) || 0));
      const e = roundSec(Math.max(s, Number(seed.endSec) || s));
      candidates.push({
        seed: normalizedSeed,
        cueStart: -1,
        cueEnd: -1,
        startSec: s,
        endSec: duration > 0 ? Math.min(e, duration) : e,
        cueGrounded: false,
      });
      continue;
    }

    if (cues.length > 0) {
      deferred.push(normalizedSeed);
    }
  }

  // Pass 2: Unclaimed-cue recovery for multimodal video-grounded or ASR-garbled blocks
  if (cues.length > 0 && deferred.length > 0) {
    for (const seed of deferred) {
      let rawStart = -1;
      let rawEnd = -1;

      if (typeof seed.cueStart === 'number' && Number.isFinite(seed.cueStart)) {
        rawStart = Math.max(0, Math.min(cues.length - 1, Math.floor(seed.cueStart)));
        rawEnd =
          typeof seed.cueEnd === 'number' && Number.isFinite(seed.cueEnd)
            ? Math.max(rawStart, Math.min(cues.length - 1, Math.floor(seed.cueEnd)))
            : rawStart;
      } else if (options.usedYoutubeVideo && Number(seed.endSec) > Number(seed.startSec)) {
        const sSec = Number(seed.startSec) || 0;
        const eSec = Number(seed.endSec) || sSec;
        const matchedIdxs: number[] = [];
        for (let i = 0; i < cues.length; i++) {
          const cs = Number(cues[i].start_sec) || 0;
          const ce = Number(cues[i].end_sec) || cs;
          const mid = (cs + ce) / 2;
          if (mid >= sSec - 0.1 && mid <= eSec + 0.1) {
            matchedIdxs.push(i);
          }
        }
        if (matchedIdxs.length > 0) {
          rawStart = matchedIdxs[0];
          rawEnd = matchedIdxs[matchedIdxs.length - 1];
        }
      }

      if (rawStart < 0 || rawEnd < rawStart) continue;

      const totalSpan = rawEnd - rawStart + 1;
      let unclaimedCount = 0;
      for (let i = rawStart; i <= rawEnd; i++) {
        if (!claimedCues.has(i)) unclaimedCount += 1;
      }
      if (unclaimedCount === 0 || unclaimedCount / totalSpan < 0.6) continue;

      let s = rawStart;
      let e = rawEnd;
      while (s <= e && claimedCues.has(s)) s += 1;
      while (e >= s && claimedCues.has(e)) e -= 1;
      if (s > e) continue;

      const slice = cues.slice(s, e + 1);
      if (!options.usedYoutubeVideo && !isAsrGarbledBlock(slice)) continue;

      for (let ci = s; ci <= e; ci++) claimedCues.add(ci);
      candidates.push({
        seed,
        cueStart: s,
        cueEnd: e,
        startSec: Number(cues[s]?.start_sec) || 0,
        endSec: Number(cues[e]?.end_sec) || 0,
        cueGrounded: true,
      });
    }
  }

  // Visual-only fallback for rare silent on-screen-text Shorts where transcript has unrelated background speech
  if (candidates.length === 0 && hasTranscript && options.usedYoutubeVideo) {
    const visualCandidates = validRaw
      .filter((s) => Number(s.endSec) > Number(s.startSec))
      .slice(0, maxItems)
      .map((s) => ({
        ...s,
        kind: ALLOWED_KINDS.includes(s.kind) ? s.kind : 'expression',
        text: String(s.text || '').trim(),
        examples: cleanItemExamples(String(s.text || '').trim(), s.examples),
        startSec: roundSec(Number(s.startSec) || 0),
        endSec: roundSec(
          duration > 0 ? Math.min(Number(s.endSec) || 0, duration) : Number(s.endSec) || 0,
        ),
      }));
    if (visualCandidates.length > 0) {
      return { items: visualCandidates, usedVisualFallback: true };
    }
  }

  // Deduplicate exact and inflected/variant phrases (especially overlapping ones)
  const deduped: GroundedCandidate[] = [];
  for (const cand of candidates) {
    const existingIdx = deduped.findIndex((prev) => {
      const sameKey = normalizeReviewTextKey(prev.seed.text) === normalizeReviewTextKey(cand.seed.text);
      if (sameKey) return true;
      const cueOverlap =
        prev.cueStart >= 0 &&
        cand.cueStart >= 0 &&
        Math.max(prev.cueStart, cand.cueStart) <= Math.min(prev.cueEnd, cand.cueEnd) + 1;
      const timeOverlap =
        Math.max(prev.startSec, cand.startSec) <= Math.min(prev.endSec, cand.endSec) + 0.5;
      if ((cueOverlap || timeOverlap) && areVariantPhrases(prev.seed.text, cand.seed.text)) {
        return true;
      }
      return false;
    });

    if (existingIdx < 0) {
      deduped.push(cand);
    } else {
      const prev = deduped[existingIdx];
      // Merge cue span & keep the cleaner / richer entry
      if (cand.cueStart >= 0 && prev.cueStart >= 0) {
        prev.cueStart = Math.min(prev.cueStart, cand.cueStart);
        prev.cueEnd = Math.max(prev.cueEnd, cand.cueEnd);
      }
      prev.startSec = Math.min(prev.startSec, cand.startSec);
      prev.endSec = Math.max(prev.endSec, cand.endSec);
      if ((cand.seed.examples?.length || 0) > (prev.seed.examples?.length || 0)) {
        prev.seed.examples = cand.seed.examples;
      }
      if (!prev.seed.translation && cand.seed.translation) prev.seed.translation = cand.seed.translation;
      if (!prev.seed.meaning && cand.seed.meaning) prev.seed.meaning = cand.seed.meaning;
      if (!prev.seed.ipa && cand.seed.ipa) prev.seed.ipa = cand.seed.ipa;
    }
  }

  // Sort chronologically by appearance in the video
  deduped.sort((a, b) => {
    if (a.cueStart >= 0 && b.cueStart >= 0 && a.cueStart !== b.cueStart) {
      return a.cueStart - b.cueStart;
    }
    return a.startSec - b.startSec;
  });

  // Partition overlapping cue boundaries so adjacent idioms never bleed into each other
  if (cues.length > 0) {
    for (let i = 0; i < deduped.length - 1; i++) {
      const cur = deduped[i];
      const next = deduped[i + 1];
      if (cur.cueStart < 0 || next.cueStart < 0) continue;

      while (cur.cueEnd >= next.cueStart && cur.cueEnd > cur.cueStart) {
        const boundaryText = cues[cur.cueEnd]?.text || '';
        const sCur = scoreItemAgainstCue(cur.seed, boundaryText).score;
        const sNext = scoreItemAgainstCue(next.seed, boundaryText).score;
        if (sNext >= sCur && next.cueStart < next.cueEnd) {
          cur.cueEnd -= 1;
        } else if (sCur > sNext && next.cueStart < next.cueEnd) {
          next.cueStart += 1;
        } else {
          cur.cueEnd -= 1;
        }
      }

      if (cur.cueEnd === next.cueStart && next.cueStart < next.cueEnd) {
        const boundaryText = cues[cur.cueEnd]?.text || '';
        const sCur = scoreItemAgainstCue(cur.seed, boundaryText).score;
        const sNext = scoreItemAgainstCue(next.seed, boundaryText).score;
        if (sNext > sCur && cur.cueEnd > cur.cueStart) {
          cur.cueEnd -= 1;
        } else {
          next.cueStart += 1;
        }
      }
    }
  }

  // Compute exact millisecond word-level bounds for each item
  const resolvedItems: ChannelReviewSeed[] = [];
  for (let i = 0; i < deduped.length; i++) {
    const cur = deduped[i];
    let startSec = cur.startSec;
    let endSec = cur.endSec;

    if (cues.length > 0 && cur.cueStart >= 0 && cur.cueEnd >= cur.cueStart) {
      const span = getCueWordSpan(cur.cueStart, cur.cueEnd, cues, wordTokens);
      startSec = span.startSec;
      endSec = span.endSec;
    }

    if (duration > 0 && endSec > duration + 0.6) {
      endSec = roundSec(duration);
    }

    if (resolvedItems.length > 0) {
      const prev = resolvedItems[resolvedItems.length - 1];
      const prevEnd = prev.endSec || 0;
      if (startSec < prevEnd + 0.05) {
        // Clamp previous end back if it bled into current onset while keeping >= 50ms gap
        if (prevEnd > startSec - 0.05 && startSec - 0.05 > (prev.startSec || 0)) {
          prev.endSec = roundSec(startSec - 0.05);
        } else {
          startSec = roundSec(prevEnd + 0.05);
        }
      }
    }

    resolvedItems.push({
      ...cur.seed,
      startSec: roundSec(startSec),
      endSec: roundSec(Math.max(startSec, endSec)),
    });
  }

  return {
    items: resolvedItems.slice(0, maxItems),
    usedVisualFallback: false,
  };
}

@Injectable()
export class ChannelsReviewService {
  private readonly logger = new Logger(ChannelsReviewService.name);
  private readonly queue: ReviewJob[] = [];
  private readonly queuedKeys = new Set<string>();
  private draining = false;

  constructor(
    private readonly repo: ChannelsRepository,
    private readonly aiProviders: AiProvidersService,
    private readonly aiClient: AiClient,
    @Optional()
    private readonly transcript: TranscriptService | null = null,
  ) {}

  public getSummary(userId: string): ChannelReviewSummary {
    return this.repo.getReviewSummary(userId);
  }

  public list(userId: string, query: Record<string, any>) {
    return this.repo.listReview(userId, query);
  }

  public getVideoReview(userId: string, channelId: string, videoId: string) {
    return this.repo.getVideoReviewItems(userId, channelId, videoId);
  }

  /** Queues one completed Short (or explicit manual extraction) for AI idiom extraction. */
  public queueVideoReview(
    userId: string,
    channelId: string,
    videoId: string,
    force = false,
    aiOpts?: ChannelReviewAiOptions,
  ): boolean {
    const video = this.repo.getVideoById(userId, channelId, videoId);
    if (!video) return false;
    if (!force && video.status !== 'done') return false;
    if (!force && video.reviewStatus === 'ready') {
      const existing = this.repo.getVideoReviewItems(userId, channelId, videoId);
      if (existing && existing.items.length > 0) return false;
    }

    const key = `${userId}:${videoId}`;
    if (this.queuedKeys.has(key)) return false;

    this.queuedKeys.add(key);
    this.repo.markVideoReviewStatus(userId, channelId, videoId, 'pending');
    this.queue.push({
      userId,
      channelId,
      videoId,
      force,
      keyId: aiOpts?.keyId,
      model: aiOpts?.model,
      variant: aiOpts?.variant,
      targetLanguage: aiOpts?.targetLanguage,
    });
    void this.drain();
    return true;
  }

  /** Back-fills the Idiom Library for completed Shorts without valid AI items. */
  public queuePendingForUser(
    userId: string,
    channelId = '',
    aiOpts?: ChannelReviewAiOptions,
  ): number {
    const pending = this.repo.listDoneVideosPendingReview(userId, channelId);
    let queued = 0;
    for (const item of pending) {
      if (this.queueVideoReview(userId, item.channelId, item.videoId, true, aiOpts)) queued += 1;
    }
    return queued;
  }

  public getQueueDepth(): number {
    return this.queue.length + (this.draining ? 1 : 0);
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift()!;
        try {
          await this.processJob(job);
        } catch (err: any) {
          this.logger.warn(`Review extraction failed for ${job.videoId}: ${err?.message || err}`);
          this.repo.markVideoReviewStatus(
            job.userId,
            job.channelId,
            job.videoId,
            'failed',
            String(err?.message || 'Idiom extraction failed.'),
          );
        } finally {
          this.queuedKeys.delete(`${job.userId}:${job.videoId}`);
        }
      }
    } finally {
      this.draining = false;
    }
  }

  private async processJob(job: ReviewJob): Promise<void> {
    const { userId, channelId, videoId } = job;
    const video = this.repo.getVideoById(userId, channelId, videoId);
    const channel = this.repo.getChannelReviewContext(userId, channelId);
    if (!video || !channel) {
      this.repo.markVideoReviewStatus(userId, channelId, videoId, 'failed', 'Source missing.');
      return;
    }

    this.repo.markVideoReviewStatus(userId, channelId, videoId, 'running');

    let transcript: TranscriptResult | null = null;
    if (this.transcript) {
      try {
        transcript = await this.transcript.extract(video.sourceUrl);
      } catch (err: any) {
        this.logger.debug(`Transcript unavailable for ${video.videoId}: ${err?.message || err}`);
        transcript = null;
      }
    }

    const transcriptText = formatIndexedTranscriptForAi(transcript);
    const geminiKeyId = this.aiProviders.findGeminiKeyId(userId) || undefined;
    const effectiveKeyId = job.keyId || (!transcriptText ? geminiKeyId : undefined);
    const availableKeys = this.aiProviders.listAvailableKeys(userId);
    const activeKeyProfile = effectiveKeyId
      ? availableKeys.find((k) => k.id === effectiveKeyId)
      : availableKeys.find((k) => k.isDefault) || availableKeys[0];

    if (!transcriptText && !geminiKeyId) {
      this.repo.markVideoReviewStatus(
        userId,
        channelId,
        videoId,
        'failed',
        'No English captions found for this video. Connect a Gemini API key in AI Models to analyze video directly, or add idioms manually.',
      );
      return;
    }

    const effectiveLangTag =
      String(job.targetLanguage || '').trim() ||
      this.repo.getUserNativeLanguage(userId) ||
      channel.targetLanguage ||
      'ar-eg';
    const lang = getLanguage(effectiveLangTag);
    const duration = Number(transcript?.duration_seconds) || video.durationSeconds || 0;
    const canAttachYoutubeVideo =
      Boolean(activeKeyProfile?.protocol === 'gemini') &&
      (!transcriptText || (duration > 0 && duration <= 180));

    const extraction = await this.extractWithAi({
      userId,
      lang,
      channelTitle: channel.title,
      videoTitle: video.title,
      videoSourceUrl: video.sourceUrl,
      transcriptText,
      durationSeconds: duration,
      existingWords: video.items.filter((i) => i.kind === 'word').map((i) => i.term),
      keyId: effectiveKeyId,
      model: job.model,
      variant: job.variant,
      useYoutubeVideo: !transcriptText ? Boolean(geminiKeyId) : canAttachYoutubeVideo,
    });

    let resolved = resolveIdiomSegments(extraction.seeds, transcript, {
      durationSeconds: duration,
      maxItems: duration > 120 ? 24 : 10,
      usedYoutubeVideo: extraction.usedYoutubeVideo,
    });

    if (transcript?.cues?.length) {
      const uncoveredBlocks = findUncoveredSpeechBlocks(transcript.cues, resolved.items);
      if (uncoveredBlocks.length > 0) {
        try {
          const recovery = await this.recoverMissingSegmentsWithAi({
            userId,
            lang,
            channelTitle: channel.title,
            videoTitle: video.title,
            videoSourceUrl: video.sourceUrl,
            transcript,
            uncoveredBlocks,
            existingItems: resolved.items,
            keyId: effectiveKeyId,
            geminiKeyId,
            model: job.model,
            variant: job.variant,
            alreadyUsedYoutubeVideo: extraction.usedYoutubeVideo,
          });
          if (recovery.seeds.length > 0) {
            resolved = resolveIdiomSegments(
              [...extraction.seeds, ...recovery.seeds],
              transcript,
              {
                durationSeconds: duration,
                maxItems: duration > 120 ? 24 : 10,
                usedYoutubeVideo: extraction.usedYoutubeVideo || recovery.usedYoutubeVideo,
              },
            );
          }
        } catch (err: any) {
          this.logger.warn(
            `Gap recovery skipped for ${video.videoId}: ${err?.message || err}`,
          );
        }
      }
    }

    let finalSeeds = resolved.items;
    if (finalSeeds.length === 0) {
      this.repo.markVideoReviewStatus(
        userId,
        channelId,
        videoId,
        'failed',
        'No English idioms or spoken expressions were found in this video.',
      );
      return;
    }

    if (needsLanguageRepair(finalSeeds, lang.tag)) {
      finalSeeds = await this.repairTranslations({
        userId,
        lang,
        items: finalSeeds,
        keyId: effectiveKeyId,
        model: job.model,
        variant: job.variant,
      });
    }

    this.repo.replaceVideoReviewItems(userId, channelId, videoId, finalSeeds);
  }

  private async runAiJsonCall(params: {
    userId: string;
    keyId?: string;
    model?: string;
    variant?: string;
    youtubeUrl?: string;
    systemPrompt: string;
    userPrompt: string;
    temperature?: number;
    maxTokens?: number;
    label: string;
  }): Promise<{ raw: string; usedYoutubeVideo: boolean }> {
    let raw = '';
    let usedYoutubeVideo = false;
    let providerErr: Error | null = null;

    if (params.keyId || this.aiProviders.hasAnyConfiguredKey(params.userId)) {
      const keys = this.aiProviders.listAvailableKeys(params.userId);
      const keyProtocolById = new Map(keys.map((k) => [k.id, k.protocol]));
      const otherKeyIds = keys.map((k) => k.id).filter((id) => id !== params.keyId);
      const attempts: Array<string | undefined> = params.keyId
        ? [params.keyId, ...otherKeyIds]
        : [undefined, ...otherKeyIds];

      const tried = new Set<string>();
      for (const keyId of attempts) {
        const marker = keyId || '__default__';
        if (tried.has(marker)) continue;
        tried.add(marker);

        const protocol = keyId ? keyProtocolById.get(keyId) : keys.find((k) => k.isDefault)?.protocol || keys[0]?.protocol;
        const attachVideo = Boolean(params.youtubeUrl && protocol === 'gemini');

        if (params.youtubeUrl && !attachVideo && !params.userPrompt.includes('Indexed Timed English Transcript')) {
          continue;
        }

        try {
          const res = await this.aiProviders.executeChat(params.userId, {
            keyId,
            model: keyId === params.keyId ? params.model : undefined,
            variant: keyId === params.keyId ? params.variant : undefined,
            youtubeUrl: attachVideo ? params.youtubeUrl : undefined,
            systemPrompt: params.systemPrompt,
            userPrompt: params.userPrompt,
            temperature: params.temperature ?? 0.2,
            maxTokens: params.maxTokens ?? 3200,
            json: true,
          });
          raw = res.content;
          usedYoutubeVideo = attachVideo;
          break;
        } catch (err: any) {
          providerErr = err;
          // If Gemini multimodal video fetch failed when we also have a transcript, immediately retry text-only
          if (attachVideo && params.userPrompt.includes('Indexed Timed English Transcript')) {
            try {
              const retryRes = await this.aiProviders.executeChat(params.userId, {
                keyId,
                model: keyId === params.keyId ? params.model : undefined,
                variant: keyId === params.keyId ? params.variant : undefined,
                youtubeUrl: undefined,
                systemPrompt: params.systemPrompt,
                userPrompt: params.userPrompt,
                temperature: params.temperature ?? 0.2,
                maxTokens: params.maxTokens ?? 3200,
                json: true,
              });
              raw = retryRes.content;
              usedYoutubeVideo = false;
              break;
            } catch (textErr: any) {
              providerErr = textErr;
            }
          }
          this.logger.warn(
            `AI call (${params.label}) via ${keyId || 'default key'} failed: ${providerErr?.message || err}`,
          );
        }
      }
    }

    if (!raw && this.aiClient.isConfigured()) {
      raw = await this.aiClient.chat(params.systemPrompt, params.userPrompt, {
        json: true,
        temperature: params.temperature ?? 0.2,
        maxTokens: params.maxTokens ?? 3200,
      });
      usedYoutubeVideo = false;
    } else if (!raw) {
      throw providerErr || new Error('No AI key configured.');
    }

    return { raw, usedYoutubeVideo };
  }

  private async extractWithAi(params: {
    userId: string;
    lang: ResolvedLanguage;
    channelTitle: string;
    videoTitle: string;
    videoSourceUrl: string;
    transcriptText: string;
    durationSeconds: number;
    existingWords: string[];
    keyId?: string;
    model?: string;
    variant?: string;
    useYoutubeVideo?: boolean;
  }): Promise<{ seeds: RawAiReviewSeed[]; usedYoutubeVideo: boolean }> {
    const { lang } = params;
    const isEnglishTarget = lang.code === 'en';
    const maxItems = params.durationSeconds > 120 ? 20 : 8;

    const translationContract = isEnglishTarget
      ? [
          `- Target explanation language: ${lang.displayLabel} (${lang.promptStyle}).`,
          '- "translation": Leave empty "" (or a brief 3-word plain English gloss).',
          '- "meaning", "usage", "focus": Write in natural idiomatic English.',
          '- "examples": 2 distinct everyday spoken American English sentences using the target item; leave "tr" as "".',
        ].join('\n')
      : [
          `- TARGET TRANSLATION LANGUAGE & DIALECT: ${lang.displayLabel}.`,
          `- DIALECT VOICE & STYLE: ${lang.promptStyle}.`,
          `- "translation": Natural, idiomatic equivalent of the expression itself in ${lang.displayLabel} using the target dialect voice — NEVER leave this in English or copy "text" verbatim.`,
          `- "meaning": 1 crisp sentence explaining the nuance and tone in ${lang.displayLabel} (${lang.promptStyle}).`,
          `- "usage": 1 short practical sentence on when native speakers say it, written in ${lang.displayLabel} (${lang.promptStyle}).`,
          `- "focus": 1 concrete American pronunciation / connected-speech coaching tip written in ${lang.displayLabel} (${lang.promptStyle}), keeping IPA / English sound examples in Latin script.`,
          buildSentenceTranslationGuidance(lang, ['tr']),
        ].join('\n');

    const systemPrompt = [
      'You are an elite American English linguist & spoken-expression coach.',
      'The user studies English learning videos (short-form compilation clips, YouTube Shorts, audio-only lessons, and longer spoken videos).',
      'Some videos show a summary list of taught idioms/phrases/words on screen (often near the end or between clips), while others teach purely through spoken audio and movie/TV examples.',
      'CRITICAL GROUNDING RULES:',
      '1. Extract ONLY the distinct English idioms, phrasal verbs, expressions, slang, or high-value vocabulary genuinely taught or featured in THIS specific video.',
      '2. NEVER invent, guess, or import phrases from outside this video, and NEVER extract view counts, hashtags, channel names, or non-English titles.',
      '3. ZERO DUPLICATION & SMART CONSOLIDATION: A single video often repeats 3–6 different spoken examples or movie clips for the SAME core idiom, phrasal verb, or word (e.g., an inflected verb or slight phrasing variation around one core expression). Group ALL clips/examples for one taught target into ONE canonical entry — NEVER emit separate items for repeated clips, inflections, or filler lines.',
      '4. COMPLETE TIMELINE COVERAGE & ASR PHONETIC REPAIR: Cover the ENTIRE video from cue #0 to the final cue — never skip an opening, middle, or closing section. Note that YouTube auto-captions occasionally mishear a repeated short spoken phrase as digits or phonetically similar nonsense across 3–6 consecutive cues; when that occurs (or when visible in the attached video), reconstruct the real taught English expression in "text", set "cueStart"/"cueEnd" to that exact block, and include the verbatim cue text in "anchors".',
      '5. Adapt naturally to video length: if the video teaches 1 item, return 1; if 4 items, return 4; if a long video teaches more, return all distinct core items (up to ' + maxItems + ').',
      '6. For every item, identify the exact contiguous transcript cue index range ("cueStart" to "cueEnd", 0-based from #N) and exact decimal timestamps ("startSec", "endSec") covering ALL clips/examples that demonstrate THAT item (and NOT neighboring items). Also include 1–3 verbatim "anchors" from those cues.',
      translationContract,
      'Return STRICT JSON ONLY with shape:',
      '{"items":[{"kind":"idiom|phrasal_verb|expression|slang|word","text":"<Expression A>","ipa":"/.../","translation":"...","meaning":"...","register":"casual|everyday|slang|formal","usage":"...","focus":"...","cueStart":0,"cueEnd":5,"startSec":0.0,"endSec":7.4,"anchors":["verbatim excerpt 1"],"examples":[{"en":"Distinct natural spoken American example 1","tr":"..."},{"en":"Distinct natural spoken American example 2","tr":"..."}]}]}',
      'Additional rules:',
      '- "text": Clean canonical English idiom/phrasal verb/expression/word (English only).',
      '- "ipa": General American IPA (flap-T /ɾ/, glottal stop /ʔ/, schwa /ə/, primary stress ˈ).',
      '- "examples": 2 distinct, natural everyday spoken American English sentences using the expression (not identical repetitions of the bare phrase).',
    ].join('\n');

    const userPrompt = [
      `Channel: ${params.channelTitle}`,
      `Video Title (ignore hashtags/generic labels): ${params.videoTitle}`,
      params.durationSeconds ? `Duration: ${params.durationSeconds}s` : '',
      params.existingWords.length ? `Already noted words: ${params.existingWords.join(', ')}` : '',
      params.transcriptText
        ? `Indexed Timed English Transcript from this video (#cueIndex [startSec-endSec] text):\n${params.transcriptText}`
        : 'Analyze the attached video directly (spoken audio + any on-screen English/translated text cards) and extract every taught English idiom, expression, or vocabulary item with accurate startSec and endSec.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const { raw, usedYoutubeVideo } = await this.runAiJsonCall({
      userId: params.userId,
      keyId: params.keyId,
      model: params.model,
      variant: params.variant,
      youtubeUrl: params.useYoutubeVideo ? params.videoSourceUrl : undefined,
      systemPrompt,
      userPrompt,
      temperature: 0.2,
      maxTokens: 3200,
      label: 'extract',
    });

    const seeds = this.parseRawSeedList(raw);
    return { seeds, usedYoutubeVideo };
  }

  private parseRawSeedList(raw: string): RawAiReviewSeed[] {
    const parsed = parseModelJsonObject(raw);
    const list = Array.isArray(parsed?.items) ? parsed.items : [];

    return list
      .map((item: any) => {
        const kind = String(item?.kind || '').trim().toLowerCase() as ChannelReviewItemKind;
        const text = String(item?.text || '').trim();
        const anchors = Array.isArray(item?.anchors)
          ? item.anchors.map((a: any) => String(a || '').trim()).filter(Boolean)
          : [];
        const movieQuote = String(item?.movieQuote || item?.context || anchors[0] || '').trim();
        const rawExamples = Array.isArray(item?.examples) ? item.examples : [];
        const examples: ChannelReviewExample[] = rawExamples
          .map((ex: any) => ({
            en: String(ex?.en || ex?.sentence || '').trim(),
            tr: String(ex?.tr || ex?.translation || '').trim(),
          }))
          .filter((ex: ChannelReviewExample) => ex.en.length > 0)
          .slice(0, 3);

        const cueStart =
          item?.cueStart !== undefined && item?.cueStart !== null && Number.isFinite(Number(item.cueStart))
            ? Number(item.cueStart)
            : null;
        const cueEnd =
          item?.cueEnd !== undefined && item?.cueEnd !== null && Number.isFinite(Number(item.cueEnd))
            ? Number(item.cueEnd)
            : null;

        return {
          kind: ALLOWED_KINDS.includes(kind) ? kind : 'expression',
          text,
          ipa: String(item?.ipa || '').trim(),
          meaning: String(item?.meaning || '').trim(),
          translation: String(item?.translation || '').trim(),
          usageNote: String(item?.usage || '').trim(),
          focusTip: String(item?.focus || '').trim(),
          contextSentence: movieQuote,
          anchors,
          cueStart,
          cueEnd,
          startSec: Number.isFinite(Number(item?.startSec)) ? Number(item.startSec) : undefined,
          endSec: Number.isFinite(Number(item?.endSec)) ? Number(item.endSec) : undefined,
          examples,
          register: String(item?.register || 'everyday').trim().toLowerCase(),
          source: 'ai',
        } as RawAiReviewSeed;
      })
      .filter((item: RawAiReviewSeed) => isValidReviewSeed(item));
  }

  private async recoverMissingSegmentsWithAi(params: {
    userId: string;
    lang: ResolvedLanguage;
    channelTitle: string;
    videoTitle: string;
    videoSourceUrl: string;
    transcript: TranscriptResult;
    uncoveredBlocks: UncoveredSpeechBlock[];
    existingItems: ChannelReviewSeed[];
    keyId?: string;
    geminiKeyId?: string;
    model?: string;
    variant?: string;
    alreadyUsedYoutubeVideo: boolean;
  }): Promise<{ seeds: RawAiReviewSeed[]; usedYoutubeVideo: boolean }> {
    const { lang, transcript, uncoveredBlocks, existingItems } = params;
    const isEnglishTarget = lang.code === 'en';
    const cues = transcript.cues || [];

    const blockLines = uncoveredBlocks
      .map((b) => {
        const lines = cues
          .slice(b.startCue, b.endCue + 1)
          .map((c, offset) => {
            const clean = String(c.text || '').replace(/>>+/g, ' ').replace(/\s+/g, ' ').trim();
            return `#${b.startCue + offset} [${(Number(c.start_sec) || 0).toFixed(3)}-${(Number(c.end_sec) || 0).toFixed(3)}] ${clean}`;
          })
          .join('\n');
        return `Missing Window (${b.startSec.toFixed(3)}s–${b.endSec.toFixed(3)}s, cues #${b.startCue}..#${b.endCue}):\n${lines}`;
      })
      .join('\n\n');

    const translationContract = isEnglishTarget
      ? '- Write "meaning", "usage", "focus" in English; leave "translation" and "examples[].tr" empty "".'
      : `- Write "translation", "meaning", "usage", "focus", and "examples[].tr" strictly in ${lang.displayLabel} (${lang.promptStyle}). ${buildSentenceTranslationGuidance(lang, ['tr'])}`;

    const systemPrompt = [
      'You are an elite American English linguist & spoken-expression coach.',
      'An earlier extraction pass missed one or more sections of this video because YouTube auto-captions misheard a spoken expression (e.g. transcribing repeated spoken English as numbers or garbled words) or omitted it.',
      'Extract ONLY the distinct English idiom/phrasal verb/expression/vocabulary item taught in the missing window(s) listed below.',
      'Do NOT repeat any of the already-extracted items.',
      'Return the exact cueStart/cueEnd (#N) and decimal startSec/endSec for the recovered item.',
      translationContract,
      'Return STRICT JSON ONLY with shape: {"items":[{"kind":"idiom|phrasal_verb|expression|slang|word","text":"<Missing Expression>","ipa":"/.../","translation":"...","meaning":"...","register":"casual|everyday|slang|formal","usage":"...","focus":"...","cueStart":0,"cueEnd":4,"startSec":0.1,"endSec":8.8,"anchors":["verbatim excerpt"],"examples":[{"en":"...","tr":"..."},{"en":"...","tr":"..."}]}]}',
    ].join('\n');

    const userPrompt = [
      `Channel: ${params.channelTitle}`,
      `Video Title: ${params.videoTitle}`,
      `Already extracted (DO NOT repeat): ${existingItems.map((i) => i.text).join(', ')}`,
      `Full Indexed Timed English Transcript:\n${formatIndexedTranscriptForAi(transcript)}`,
      `Uncovered Segment(s) Requiring Recovery:\n${blockLines}`,
    ].join('\n\n');

    const preferGeminiVideo = Boolean(params.geminiKeyId);
    const useKeyId = !params.alreadyUsedYoutubeVideo && params.geminiKeyId ? params.geminiKeyId : params.keyId;

    const { raw, usedYoutubeVideo } = await this.runAiJsonCall({
      userId: params.userId,
      keyId: useKeyId,
      model: useKeyId === params.keyId ? params.model : undefined,
      variant: useKeyId === params.keyId ? params.variant : undefined,
      youtubeUrl: preferGeminiVideo ? params.videoSourceUrl : undefined,
      systemPrompt,
      userPrompt,
      temperature: 0.2,
      maxTokens: 2000,
      label: 'gap-recovery',
    });

    return { seeds: this.parseRawSeedList(raw), usedYoutubeVideo };
  }

  private async repairTranslations(params: {
    userId: string;
    lang: ResolvedLanguage;
    items: ChannelReviewSeed[];
    keyId?: string;
    model?: string;
    variant?: string;
  }): Promise<ChannelReviewSeed[]> {
    const { lang, items } = params;
    if (lang.code === 'en' || items.length === 0) return items;

    try {
      const systemPrompt = [
        `You are an elite native translator working into ${lang.displayLabel}.`,
        `TARGET DIALECT & STYLE: ${lang.promptStyle}.`,
        'Translate and localize every item’s "translation", "meaning", "usage", "focus", and "examples" ("tr") strictly into the target language and dialect.',
        'NEVER leave translations in English or copy English text verbatim. Keep IPA and English sound examples in Latin script inside "focus".',
        buildSentenceTranslationGuidance(lang, ['tr']),
        'Return STRICT JSON ONLY: {"items":[{"index":0,"translation":"...","meaning":"...","usage":"...","focus":"...","examples":[{"en":"...","tr":"..."}]}]}',
      ].join('\n');

      const compactInput = items.map((item, idx) => ({
        index: idx,
        text: item.text,
        translation: item.translation || '',
        meaning: item.meaning || '',
        usage: item.usageNote || '',
        focus: item.focusTip || '',
        examples: (item.examples || []).map((ex) => ({ en: ex.en, tr: ex.tr || '' })),
      }));

      const { raw } = await this.runAiJsonCall({
        userId: params.userId,
        keyId: params.keyId,
        model: params.model,
        variant: params.variant,
        systemPrompt,
        userPrompt: JSON.stringify({ items: compactInput }),
        temperature: 0.2,
        maxTokens: 2400,
        label: 'translation-repair',
      });

      const parsed = parseModelJsonObject(raw);
      const repairedList = Array.isArray(parsed?.items) ? parsed.items : [];
      const byIndex = new Map<number, any>();
      for (const entry of repairedList) {
        if (typeof entry?.index === 'number') byIndex.set(entry.index, entry);
      }

      return items.map((item, idx) => {
        const rep = byIndex.get(idx);
        if (!rep) return item;
        const repExamples = Array.isArray(rep.examples) ? rep.examples : [];
        const mergedExamples: ChannelReviewExample[] = (item.examples || []).map((ex, eIdx) => {
          const matched = repExamples[eIdx];
          const nextTr = String(matched?.tr || '').trim();
          return {
            en: ex.en,
            tr: nextTr || ex.tr || '',
          };
        });
        return {
          ...item,
          translation: String(rep.translation || '').trim() || item.translation,
          meaning: String(rep.meaning || '').trim() || item.meaning,
          usageNote: String(rep.usage || '').trim() || item.usageNote,
          focusTip: String(rep.focus || '').trim() || item.focusTip,
          examples: mergedExamples,
        };
      });
    } catch (err: any) {
      this.logger.warn(`Translation repair skipped: ${err?.message || err}`);
      return items;
    }
  }
}
