import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JsonItemStream } from '../../../core/ai/json-item-stream';
import { isHopeless, partsFor, runBatches } from '../../../core/ai/request-planner';
import { WordDefinitionResponse, WordLookupService } from '../../../core/ai/word-lookup.service';
import { DEFAULT_LANGUAGE } from '../../../core/ai/languages';
import {
  AiCoachAnalysis,
  ConnectedSpeechEntry,
  ExpressionEntry,
  GrammarPatternEntry,
  HistoryItem,
  HistoryRepository,
  SentenceItem,
  VocabularyCoachEntry,
} from '../../../core/database/history.repository';
import {
  applyDynamicHighlights,
  escapeTranscriptHtml,
  HighlightAnnotation,
} from '../../../core/linguistics/highlights';
import {
  dedupeNestedItems,
  normalizePhraseText,
  phrasesOverlap,
} from '../../../core/linguistics/phrase-dedupe.util';
import { AntigravityService } from '../../antigravity/antigravity.service';

export { WordDefinitionResponse };

const ANALYSIS_VERSION = 3;
/** What the study items of one transcript word cost in the answer, measured on real lessons. */
const COACH_TOKENS_PER_WORD = 9;
const COACH_MAX_TOKENS = 24000;
const COACH_TIMEOUT_MS = 180000;
const MAX_FOCUS_TIPS = 4;
const VALID_CEFR = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
const EXPRESSION_CATEGORIES = new Set([
  'idiom',
  'phrasal_verb',
  'collocation',
  'discourse_marker',
  'slang',
  'conversational_expression',
  'pattern',
  'pragmatics',
]);
const GRAMMAR_CATEGORIES = new Set([
  'grammar_structure',
  'sentence_pattern',
  'clause_frame',
  'tense_aspect',
  'modal_nuance',
]);
const COACH_EXPRESSION_PRIORITY: Record<string, number> = {
  idiom: 100,
  phrasal_verb: 96,
  collocation: 92,
  conversational_expression: 88,
  slang: 86,
  pragmatics: 84,
  discourse_marker: 80,
  pattern: 74,
};

export interface CoachAnalysisOptions {
  userId?: string | null;
  keyId?: string;
  model?: string;
  variant?: string;
}

@Injectable()
export class MediaHubAnalysisService {
  private readonly logger = new Logger(MediaHubAnalysisService.name);
  private readonly inFlight = new Map<string, Promise<AiCoachAnalysis>>();

  constructor(
    private readonly ai: AntigravityService,
    private readonly historyRepo: HistoryRepository,
    private readonly wordLookup: WordLookupService,
  ) {}

  async analyze(
    historyId: string,
    force = false,
    options: CoachAnalysisOptions = {},
  ): Promise<{
    success: boolean;
    historyId: string;
    fromCache: boolean;
    analysis: AiCoachAnalysis;
    sentences?: SentenceItem[];
  }> {
    if (!historyId) {
      throw new BadRequestException('historyId is required.');
    }

    const item = this.historyRepo.findById(historyId);
    if (!item) {
      throw new NotFoundException(`Lesson "${historyId}" not found.`);
    }

    const hasCachedItems = Boolean(
      item.aiAnalysis &&
        (item.aiAnalysis.connectedSpeech?.length > 0 ||
          item.aiAnalysis.expressions?.length > 0 ||
          item.aiAnalysis.vocabulary?.length > 0 ||
          (item.aiAnalysis.grammarPatterns?.length || 0) > 0),
    );

    if (!force && hasCachedItems && Number(item.aiAnalysis?.version || 0) >= 2) {
      return {
        success: true,
        historyId,
        fromCache: true,
        analysis: item.aiAnalysis!,
        sentences: item.sentences,
      };
    }

    const flightKey = `${historyId}:${options.model || 'default'}:${options.variant || ''}`;
    let running = this.inFlight.get(flightKey);
    if (!running) {
      running = this.generateAndPersistAnalysis(item, options).finally(() => {
        this.inFlight.delete(flightKey);
      });
      this.inFlight.set(flightKey, running);
    }

    const analysis = await running;
    const refreshed = this.historyRepo.findById(historyId);
    return {
      success: true,
      historyId,
      fromCache: false,
      analysis,
      sentences: refreshed?.sentences || item.sentences,
    };
  }

  /** Even parts of the transcript, cut between sentences. */
  private buildBatches(sentences: SentenceItem[], parts: number): SentenceItem[][] {
    const wordsIn = (sentence: SentenceItem) => String(sentence.text || '').split(/\s+/).filter(Boolean).length;
    const share = sentences.reduce((sum, sentence) => sum + wordsIn(sentence), 0) / parts;
    const batches: SentenceItem[][] = [[]];
    let words = 0;
    for (const sentence of sentences) {
      if (words >= share * batches.length && batches.length < parts) batches.push([]);
      batches[batches.length - 1].push(sentence);
      words += wordsIn(sentence);
    }
    return batches.filter((batch) => batch.length > 0);
  }

  private buildCoachSystemPrompt(): string {
    return [
      'You write the study guide of an American English transcript for a learner who wants to understand and speak like a native. Lines are numbered.',
      '',
      'WHAT TO TAKE: everything worth studying, from A1 to C2, as one list in transcript order. Skip what teaches nothing.',
      'Kinds "k":',
      '- expressions: idiom, phrasal_verb, collocation, discourse_marker, slang, conversational_expression, pragmatics, pattern',
      '- grammar: grammar_structure, sentence_pattern, clause_frame, tense_aspect, modal_nuance',
      '- word: a valuable single word or tight compound',
      '- sound: a stretch whose only lesson is how it is pronounced: reduction, linking, flap T, glottal stop, elision, assimilation, contrastive stress',
      'Each stretch of words is listed once, under the kind that teaches most. Nothing that lies inside another item is listed again. An expression that also sounds reduced stays an expression and gets "s".',
      '',
      'FIELDS (leave out any that does not apply)',
      '- "i": line number. "q": the exact words, copied from that line.',
      '- "c": A1 to C2. "m": the meaning here, or how the structure works, or for a sound what the mouth does; 16 words at most.',
      '- "p": General American IPA between slashes, with primary stress. "s": how it sounds, respelled, when reduced. "f": a reusable frame with [X] and [Y].',
      '- "r": casual, neutral, professional, slang or spoken. "n": when and with whom, or partner words, 14 words at most. "v": the stiff textbook way against the native one.',
      '- "e": one natural new American sentence with it. Not for a sound.',
      '- "w": part of speech, for a word. "h": name of the sound change, and "t": the phrase with the stressed syllables in CAPITALS, for a sound.',
      '',
      'OUTPUT: minified JSON and nothing else. {"overview":{"summary":"1 or 2 sentences","speakerStyle":"3 to 6 words","cefrLevel":"B2","focusTips":["3 short tips"]},"items":[{"i":1,"q":"…","k":"…","c":"…","m":"…","p":"…","s":"…","f":"…","r":"…","n":"…","v":"…","e":"…","w":"…","h":"…","t":"…"}]}',
    ].join('\n');
  }

  private buildCoachUserPrompt(item: HistoryItem, batch: SentenceItem[], first: boolean): string {
    return [
      `TITLE: ${item.title || 'Spoken English Lesson'}${item.creator ? ` · ${item.creator}` : ''}`,
      first ? '' : 'This is a later part of the transcript: leave out "overview".',
      'LINES:',
      ...batch.map((sentence) => `${sentence.index} ${sentence.text}`),
    ]
      .filter(Boolean)
      .join('\n');
  }

  /** Turns the one short list of the answer into the four lists a lesson stores. */
  private readCoachAnswer(content: string): any {
    const lists: any = { overview: null, connectedSpeech: [], expressions: [], grammarPatterns: [], vocabulary: [] };
    const items = new JsonItemStream().push(content);
    for (const it of items) {
      if (!it?.q) continue;
      const kind = String(it.k || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
      const shared = { sentenceIndex: Number(it.i), cefr: it.c, ipa: it.p, spokenForm: it.s, patternFrame: it.f, nativeContrast: it.v, usageNote: it.n, example: it.e };
      if (kind === 'sound') {
        lists.connectedSpeech.push({ exactPhrase: it.q, sentenceIndex: shared.sentenceIndex, spokenForm: it.s, spokenIpa: it.p, phenomenon: it.h, mechanics: it.m, stressPattern: it.t });
      } else if (kind === 'word') {
        lists.vocabulary.push({ ...shared, term: it.q, partOfSpeech: it.w, definition: it.m });
      } else if (GRAMMAR_CATEGORIES.has(kind)) {
        lists.grammarPatterns.push({ ...shared, phrase: it.q, category: kind, explanation: it.m });
      } else {
        lists.expressions.push({ ...shared, phrase: it.q, category: kind, meaning: it.m, register: it.r });
      }
    }
    const overview = /"overview"\s*:\s*(\{[^{}]*\})/.exec(content);
    if (overview) {
      try {
        lists.overview = JSON.parse(overview[1]);
      } catch {
        // The lists are what matters; a damaged overview falls back to the default text.
      }
    }
    if (!items.length) throw new ServiceUnavailableException('The coach model returned no study items. Please retry.');
    return lists;
  }

  private async generateAndPersistAnalysis(
    item: HistoryItem,
    options: CoachAnalysisOptions,
  ): Promise<AiCoachAnalysis> {
    const allSentences = item.sentences || [];
    if (allSentences.length === 0) {
      throw new BadRequestException('This lesson has no transcript sentences to analyze.');
    }

    const systemPrompt = this.buildCoachSystemPrompt();
    const limits = this.ai.workLimits(options.userId, 'media-hub:coach');
    const words = allSentences.reduce((sum, sentence) => sum + String(sentence.text || '').split(/\s+/).length, 0);
    const batches = this.buildBatches(allSentences, partsFor(words * COACH_TOKENS_PER_WORD, limits));
    const combined: any = {
      overview: null,
      connectedSpeech: [],
      expressions: [],
      vocabulary: [],
      grammarPatterns: [],
    };
    const models = new Set<string>();
    const efforts = new Set<string>();

    // Parts run side by side. What two of them both found is joined by the grounding below.
    const { results, firstError } = await runBatches(
      batches,
      { parallel: limits.parallel },
      async (batch, index) => {
        try {
          const response = await this.ai.executeChat(options.userId, {
            systemPrompt,
            userPrompt: this.buildCoachUserPrompt(item, batch, index === 0),
            temperature: 0.2,
            maxTokens: COACH_MAX_TOKENS,
            timeoutMs: COACH_TIMEOUT_MS,
            json: true,
            textOnly: true,
            feature: 'media-hub:coach',
          });
          const parsed = this.readCoachAnswer(response.content);
          models.add(response.modelUsed);
          if (response.effortUsed) efforts.add(response.effortUsed);
          return parsed;
        } catch (error: any) {
          this.logger.warn(`Coach part ${index + 1}/${batches.length} failed for "${item.title}": ${error?.message || 'unknown error'}`);
          throw error;
        }
      },
    );

    // Joined in transcript order, whichever part finished first.
    for (const parsed of results) {
      if (!parsed) continue;
      if (!combined.overview && parsed.overview) combined.overview = parsed.overview;
      for (const key of ['connectedSpeech', 'expressions', 'vocabulary', 'grammarPatterns'] as const) {
        if (Array.isArray(parsed[key])) combined[key].push(...parsed[key]);
      }
    }

    if (results.every((parsed) => !parsed)) {
      // The engine's own reason, such as an empty balance, says what to do. A generic sentence does not.
      if (isHopeless(firstError)) throw firstError;
      throw new ServiceUnavailableException('AI Coach analysis is temporarily unavailable.');
    }

    const analysis = this.groundAndValidateAnalysis(combined, allSentences, {
      aiModel: [...models].join(', '),
      aiEffort: [...efforts].join(', '),
    });

    if (
      analysis.connectedSpeech.length === 0 &&
      analysis.expressions.length === 0 &&
      analysis.vocabulary.length === 0 &&
      (analysis.grammarPatterns?.length || 0) === 0
    ) {
      throw new ServiceUnavailableException(
        'The coach model returned no grounded items. Please retry.',
      );
    }

    const annotations: HighlightAnnotation[] = [
      ...analysis.connectedSpeech.map((c) => ({
        phrase: c.exactPhrase,
        category: 'connected' as const,
      })),
      ...analysis.expressions.map((e) => ({
        phrase: e.phrase,
        category: 'expression' as const,
      })),
      ...(analysis.grammarPatterns || []).map((g) => ({
        phrase: g.phrase,
        category: 'grammar' as const,
      })),
      ...analysis.vocabulary.map((v) => ({
        phrase: v.term,
        category: 'vocab' as const,
      })),
    ];

    const updatedSentences = allSentences.map((s) => ({
      ...s,
      highlightedHtml: applyDynamicHighlights(s.text, annotations),
    }));

    const sentenceByIdx = new Map<number, SentenceItem>(
      updatedSentences.map((s) => [s.index, s]),
    );

    const updatedChunks = (item.chunks || []).map((chunk) => {
      if (Array.isArray(chunk.sentenceIndices) && chunk.sentenceIndices.length > 0) {
        const html = chunk.sentenceIndices
          .map((idx) => sentenceByIdx.get(idx)?.highlightedHtml || '')
          .filter(Boolean)
          .join(' ');
        return {
          ...chunk,
          highlightedHtml: html || applyDynamicHighlights(chunk.text, annotations),
        };
      }
      return {
        ...chunk,
        highlightedHtml: applyDynamicHighlights(chunk.text, annotations),
      };
    });

    const noteMarkdown = this.historyRepo.buildCleanMarkdown(
      item.title,
      item.creator,
      item.sourceUrl,
      updatedChunks,
      analysis,
      item.studyNotes,
    );

    if (!this.historyRepo.findById(item.id)) {
      return analysis;
    }

    this.historyRepo.update(item.id, {
      aiAnalysis: analysis,
      analysisStatus: 'ready',
      cefrLevel: analysis.overview.cefrLevel,
      sentences: updatedSentences,
      chunks: updatedChunks,
      noteMarkdown,
    });

    this.logger.log(
      `AI Coach ready for "${item.title}" with ${analysis.connectedSpeech.length} connected, ` +
        `${analysis.expressions.length} expressions, ${analysis.vocabulary.length} vocabulary`,
    );

    return analysis;
  }

  /**
   * Pure local, zero-AI re-grounding after deterministic sentence pacing changes.
   * Keeps entry order and array indices intact so glosses and completion progress
   * remain valid while refreshing timings and deduplication.
   */
  public regroundExistingAnalysisForSentences(item: HistoryItem): void {
    if (!item?.aiAnalysis || !Array.isArray(item.sentences) || item.sentences.length === 0) {
      return;
    }

    const sentences = item.sentences;
    const prev = item.aiAnalysis;
    const grounded = this.groundAndValidateAnalysis(prev, sentences, {
      preserveUngrounded: true,
      analyzedAt: prev.analyzedAt,
      aiModel: prev.aiModel,
      aiEffort: prev.aiEffort,
    });

    const annotations: HighlightAnnotation[] = [
      ...grounded.connectedSpeech.map((c) => ({
        phrase: c.exactPhrase,
        category: 'connected' as const,
      })),
      ...grounded.expressions.map((e) => ({
        phrase: e.phrase,
        category: 'expression' as const,
      })),
      ...(grounded.grammarPatterns || []).map((g) => ({
        phrase: g.phrase,
        category: 'grammar' as const,
      })),
      ...grounded.vocabulary.map((v) => ({
        phrase: v.term,
        category: 'vocab' as const,
      })),
    ];

    const updatedSentences = sentences.map((s) => ({
      ...s,
      highlightedHtml: annotations.length
        ? applyDynamicHighlights(s.text, annotations)
        : escapeTranscriptHtml(s.text),
    }));

    const sentenceByIdx = new Map<number, SentenceItem>(
      updatedSentences.map((s) => [s.index, s]),
    );

    const updatedChunks = (item.chunks || []).map((chunk) => {
      if (Array.isArray(chunk.sentenceIndices) && chunk.sentenceIndices.length > 0) {
        const html = chunk.sentenceIndices
          .map((idx) => sentenceByIdx.get(idx)?.highlightedHtml || '')
          .filter(Boolean)
          .join(' ');
        return {
          ...chunk,
          highlightedHtml:
            html ||
            (annotations.length
              ? applyDynamicHighlights(chunk.text, annotations)
              : escapeTranscriptHtml(chunk.text)),
        };
      }
      return {
        ...chunk,
        highlightedHtml: annotations.length
          ? applyDynamicHighlights(chunk.text, annotations)
          : escapeTranscriptHtml(chunk.text),
      };
    });

    item.aiAnalysis = grounded;
    item.sentences = updatedSentences;
    item.chunks = updatedChunks;
    if (item.stats) {
      item.stats.connectedCount = grounded.connectedSpeech.length;
      item.stats.expressionsCount = grounded.expressions.length;
      item.stats.vocabularyCount = grounded.vocabulary.length;
    }
  }

  /**
   * Grounds every phrase against the real transcript, computes tight word-level
   * millisecond timings, and removes every nested duplicate across categories.
   */
  private groundAndValidateAnalysis(
    raw: any,
    sentences: SentenceItem[],
    options: {
      preserveUngrounded?: boolean;
      analyzedAt?: string;
      aiModel?: string;
      aiEffort?: string;
    } = {},
  ): AiCoachAnalysis {
    const rawCefr = String(raw?.overview?.cefrLevel || 'B2').toUpperCase();
    const cefrLevel = (VALID_CEFR.has(rawCefr) ? rawCefr : 'B2') as AiCoachAnalysis['overview']['cefrLevel'];
    const maxSentenceIdx = sentences.length > 0 ? sentences[sentences.length - 1].index : 1;
    const preserve = Boolean(options.preserveUngrounded);

    const findGroundedSentence = (
      phrase: string,
      hintedIndex?: number,
    ): { index: number; exact: string; sentence: SentenceItem } | null => {
      const clean = (phrase || '').replace(/\s+/g, ' ').trim();
      if (!clean || clean.length < 2) return null;
      const lower = clean.toLowerCase();

      if (hintedIndex && Number.isFinite(Number(hintedIndex))) {
        const target = sentences.find((s) => s.index === Number(hintedIndex));
        if (target) {
          const pos = target.text.toLowerCase().indexOf(lower);
          if (pos >= 0) {
            return {
              index: target.index,
              exact: target.text.slice(pos, pos + clean.length),
              sentence: target,
            };
          }
        }
      }

      for (const s of sentences) {
        const pos = s.text.toLowerCase().indexOf(lower);
        if (pos >= 0) {
          return {
            index: s.index,
            exact: s.text.slice(pos, pos + clean.length),
            sentence: s,
          };
        }
      }

      const tokens = clean
        .split(/\s+/)
        .map((t) => t.replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, ''))
        .filter(Boolean);
      if (tokens.length > 0) {
        const pattern = tokens
          .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('[\\s,;:—–-]+');
        const rx = new RegExp(`\\b(${pattern})\\b`, 'iu');
        for (const s of sentences) {
          const m = rx.exec(s.text);
          if (m) {
            return { index: s.index, exact: m[1], sentence: s };
          }
        }
        if (preserve && sentences.length > 1) {
          for (let i = 0; i < sentences.length - 1; i++) {
            const pairText = `${sentences[i].text} ${sentences[i + 1].text}`;
            const m = rx.exec(pairText);
            if (m) {
              return { index: sentences[i].index, exact: clean, sentence: sentences[i] };
            }
          }
        }
      }

      return null;
    };

    const clampIndex = (rawIdx?: number): number => {
      const num = Math.floor(Number(rawIdx) || 1);
      return Math.max(1, Math.min(maxSentenceIdx, num));
    };

    const timingFor = (
      sentence: SentenceItem,
      phrase: string,
    ): { phraseStartSec?: number; phraseEndSec?: number } => {
      const words = sentence.words || [];
      if (words.length === 0) return {};
      const splitPieces = (val: string) =>
        normalizePhraseText(val)
          .replace(/-/g, ' ')
          .split(' ')
          .filter(Boolean);
      const needle = splitPieces(phrase);
      if (needle.length === 0) return {};

      // Expand words while tracking each token's exact word-level startSec / endSec
      const cleanWords = words.flatMap((word) => {
        const startSec = Number(word.startMs) / 1000;
        const endSec = Number(word.endMs) / 1000;
        return splitPieces(word.clean || word.word || '').map((part) => ({
          clean: part,
          startSec,
          endSec,
        }));
      });
      if (cleanWords.every((word) => !word.clean)) return {};

      // 1. Sub-token matching (handles contractions like "they've" -> ["they","ve"] and hyphenated words)
      const joinedClean = cleanWords.map((w) => w.clean);
      const flatNeedle = needle.join('');
      for (let start = 0; start < cleanWords.length; start++) {
        // Exact token window match
        if (start <= cleanWords.length - needle.length) {
          let matches = true;
          for (let offset = 0; offset < needle.length; offset++) {
            const wordToken = joinedClean[start + offset];
            const needleToken = needle[offset];
            if (
              wordToken !== needleToken &&
              !wordToken.startsWith(needleToken) &&
              !needleToken.startsWith(wordToken)
            ) {
              matches = false;
              break;
            }
          }
          if (matches) {
            const first = cleanWords[start];
            const last = cleanWords[start + needle.length - 1];
            const startSec = Math.max(
              Number(sentence.startSec) || 0,
              Math.round((first.startSec - 0.045) * 1000) / 1000,
            );
            const endSec = Math.min(
              Number(sentence.endSec) || last.endSec + 0.2,
              Math.max(startSec + 0.14, Math.round((last.endSec + 0.095) * 1000) / 1000),
            );
            return {
              phraseStartSec: Math.round(startSec * 1000) / 1000,
              phraseEndSec: Math.round(endSec * 1000) / 1000,
            };
          }
        }

        // Apostrophe-collapsed match (e.g., "they've" vs "they" + "ve")
        let acc = '';
        for (let end = start; end < Math.min(cleanWords.length, start + needle.length + 3); end++) {
          acc += joinedClean[end];
          if (acc === flatNeedle) {
            const first = cleanWords[start];
            const last = cleanWords[end];
            const startSec = Math.max(
              Number(sentence.startSec) || 0,
              Math.round((first.startSec - 0.045) * 1000) / 1000,
            );
            const endSec = Math.min(
              Number(sentence.endSec) || last.endSec + 0.2,
              Math.max(startSec + 0.14, Math.round((last.endSec + 0.095) * 1000) / 1000),
            );
            return {
              phraseStartSec: Math.round(startSec * 1000) / 1000,
              phraseEndSec: Math.round(endSec * 1000) / 1000,
            };
          }
          if (!flatNeedle.startsWith(acc)) break;
        }
      }

      // 2. Character-offset proportional fallback against timed words when tokenization diverges
      const lowerText = String(sentence.text || '').toLowerCase();
      const lowerPhrase = String(phrase || '').trim().toLowerCase();
      const charPos = lowerPhrase ? lowerText.indexOf(lowerPhrase) : -1;
      if (charPos >= 0 && lowerText.length > 0) {
        const sStart = Number(sentence.startSec) || 0;
        const sEnd = Math.max(sStart + 0.2, Number(sentence.endSec) || sStart + 1);
        const dur = sEnd - sStart;
        const startRatio = charPos / lowerText.length;
        const endRatio = Math.min(1, (charPos + lowerPhrase.length) / lowerText.length);
        const startSec = Math.max(sStart, Math.round((sStart + dur * startRatio - 0.04) * 1000) / 1000);
        const endSec = Math.min(sEnd, Math.max(startSec + 0.16, Math.round((sStart + dur * endRatio + 0.08) * 1000) / 1000));
        return { phraseStartSec: startSec, phraseEndSec: endSec };
      }

      return {};
    };

    const normalizeExpressionCategory = (value: unknown): string => {
      const raw = String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
      if (EXPRESSION_CATEGORIES.has(raw)) return raw;
      if (raw.includes('phrasal')) return 'phrasal_verb';
      if (raw.includes('collocat')) return 'collocation';
      if (raw.includes('discourse') || raw.includes('marker')) return 'discourse_marker';
      if (raw.includes('slang')) return 'slang';
      if (raw.includes('idiom')) return 'idiom';
      return 'conversational_expression';
    };

    const normalizeCefr = (value: unknown): string | undefined => {
      const raw = String(value || '').trim().toUpperCase();
      return VALID_CEFR.has(raw) ? raw : undefined;
    };

    const expressionCandidates: ExpressionEntry[] = [];
    for (const entry of Array.isArray(raw?.expressions) ? raw.expressions : []) {
      const rawPhrase = String(entry?.phrase || entry?.term || '').trim();
      const grounded = findGroundedSentence(rawPhrase, entry?.sentenceIndex);
      if (!grounded && !preserve) continue;
      const exact = grounded ? grounded.exact : rawPhrase;
      if (!exact) continue;
      expressionCandidates.push({
        phrase: exact,
        category: normalizeExpressionCategory(entry?.category || entry?.type),
        cefr: normalizeCefr(entry?.cefr),
        meaning: String(entry?.meaning || '').trim(),
        register: String(entry?.register || 'Conversational').trim(),
        ipa: String(entry?.ipa || '').trim(),
        spokenForm: String(entry?.spokenForm || '').trim() || undefined,
        patternFrame: String(entry?.patternFrame || '').trim() || undefined,
        nativeContrast: String(entry?.nativeContrast || '').trim() || undefined,
        usageNote: String(entry?.usageNote || '').trim(),
        example: String(entry?.example || '').trim() || undefined,
        sentenceIndex: grounded ? grounded.index : clampIndex(entry?.sentenceIndex),
        ...(grounded ? timingFor(grounded.sentence, exact) : {}),
      });
    }

    const expressions = dedupeNestedItems(expressionCandidates, {
      textOf: (entry) => entry.phrase,
      priorityOf: (entry) => COACH_EXPRESSION_PRIORITY[entry.category || ''] || 60,
    });

    const grammarCandidates: GrammarPatternEntry[] = [];
    for (const entry of Array.isArray(raw?.grammarPatterns) ? raw.grammarPatterns : []) {
      const rawPhrase = String(entry?.phrase || '').trim();
      const grounded = findGroundedSentence(rawPhrase, entry?.sentenceIndex);
      if (!grounded && !preserve) continue;
      const exact = grounded ? grounded.exact : rawPhrase;
      if (!exact) continue;
      if (expressions.some((expression) => phrasesOverlap(exact, expression.phrase))) continue;
      const rawCat = String(entry?.category || 'grammar_structure').trim().toLowerCase().replace(/[\s-]+/g, '_');
      grammarCandidates.push({
        phrase: exact,
        patternFrame: String(entry?.patternFrame || exact).trim(),
        category: GRAMMAR_CATEGORIES.has(rawCat) ? rawCat : 'grammar_structure',
        cefr: normalizeCefr(entry?.cefr),
        explanation: String(entry?.explanation || entry?.meaning || '').trim(),
        nativeContrast: String(entry?.nativeContrast || '').trim() || undefined,
        example: String(entry?.example || '').trim() || undefined,
        ipa: String(entry?.ipa || '').trim() || undefined,
        spokenNote: String(entry?.spokenNote || '').trim() || undefined,
        sentenceIndex: grounded ? grounded.index : clampIndex(entry?.sentenceIndex),
        ...(grounded ? timingFor(grounded.sentence, exact) : {}),
      });
    }

    const grammarPatterns = dedupeNestedItems(grammarCandidates, {
      textOf: (entry) => entry.phrase,
    });

    const vocabularyCandidates: VocabularyCoachEntry[] = [];
    for (const entry of Array.isArray(raw?.vocabulary) ? raw.vocabulary : []) {
      const rawTerm = String(entry?.term || '').trim();
      const grounded = findGroundedSentence(rawTerm, entry?.sentenceIndex);
      if (!grounded && !preserve) continue;
      const exact = grounded ? grounded.exact : rawTerm;
      if (!exact) continue;
      if (expressions.some((expression) => phrasesOverlap(exact, expression.phrase))) continue;
      if (grammarPatterns.some((pattern) => phrasesOverlap(exact, pattern.phrase))) continue;
      vocabularyCandidates.push({
        term: exact,
        cefr: normalizeCefr(entry?.cefr),
        ipa: String(entry?.ipa || '').trim(),
        partOfSpeech: String(entry?.partOfSpeech || 'word').trim(),
        definition: String(entry?.definition || entry?.meaning || '').trim(),
        example: String(entry?.example || '').trim() || undefined,
        usageNote: String(entry?.usageNote || '').trim() || undefined,
        nativeContrast: String(entry?.nativeContrast || '').trim() || undefined,
        spokenForm: String(entry?.spokenForm || '').trim() || undefined,
        sentenceIndex: grounded ? grounded.index : clampIndex(entry?.sentenceIndex),
        ...(grounded ? timingFor(grounded.sentence, exact) : {}),
      });
    }

    const vocabulary = dedupeNestedItems(vocabularyCandidates, {
      textOf: (entry) => entry.term,
    });

    const connectedCandidates: ConnectedSpeechEntry[] = [];
    for (const entry of Array.isArray(raw?.connectedSpeech) ? raw.connectedSpeech : []) {
      const rawPhrase = String(entry?.exactPhrase || entry?.written || '').trim();
      const grounded = findGroundedSentence(rawPhrase, entry?.sentenceIndex);
      if (!grounded && !preserve) continue;
      const exact = grounded ? grounded.exact : rawPhrase;
      if (!exact) continue;
      const timing = grounded ? timingFor(grounded.sentence, exact) : {};
      connectedCandidates.push({
        exactPhrase: exact,
        spokenForm: String(entry?.spokenForm || '').trim() || undefined,
        spokenIpa: String(entry?.spokenIpa || entry?.spoken || '').trim(),
        phenomenon: String(entry?.phenomenon || 'Connected Speech').trim(),
        mechanics: String(entry?.mechanics || entry?.spokenNote || '').trim(),
        stressPattern: String(entry?.stressPattern || '').trim() || undefined,
        sentenceIndex: grounded ? grounded.index : clampIndex(entry?.sentenceIndex),
        ...timing,
      });
    }

    // Merge connected-speech detail into an existing expression/vocabulary/grammar item
    // instead of rendering the same words twice.
    const connectedSpeech = dedupeNestedItems(
      connectedCandidates.filter((candidate) => {
        const target =
          expressions.find((expression) => phrasesOverlap(candidate.exactPhrase, expression.phrase)) ||
          grammarPatterns.find((pattern) => phrasesOverlap(candidate.exactPhrase, pattern.phrase)) ||
          vocabulary.find((entry) => phrasesOverlap(candidate.exactPhrase, entry.term));
        if (!target) return true;
        if (!target.ipa) target.ipa = candidate.spokenIpa;
        if (!target.spokenNote) {
          target.spokenNote = [candidate.phenomenon, candidate.mechanics]
            .filter(Boolean)
            .join(' · ');
        }
        if (target.phraseStartSec === undefined && candidate.phraseStartSec !== undefined) {
          target.phraseStartSec = candidate.phraseStartSec;
          target.phraseEndSec = candidate.phraseEndSec;
        }
        return false;
      }),
      { textOf: (entry) => entry.exactPhrase },
    );

    const tips = Array.isArray(raw?.overview?.focusTips)
      ? raw.overview.focusTips
          .map((tip: any) => String(tip || '').trim())
          .filter(Boolean)
          .slice(0, MAX_FOCUS_TIPS)
      : [];

    return {
      version: ANALYSIS_VERSION,
      analyzedAt: options.analyzedAt || new Date().toISOString(),
      aiModel: options.aiModel || this.ai.modelName,
      ...(options.aiEffort ? { aiEffort: options.aiEffort } : {}),
      overview: {
        summary:
          String(raw?.overview?.summary || '').trim() ||
          'Authentic spoken English analyzed for rhythm, linking, and contextual expression.',
        speakerStyle: String(raw?.overview?.speakerStyle || '').trim() || 'Natural American Cadence',
        cefrLevel,
        focusTips:
          tips.length > 0
            ? tips
            : [
                'Link final consonants smoothly into following vowel-initial words.',
                'Compress unstressed function words so stress lands on key content words.',
              ],
      },
      connectedSpeech,
      expressions,
      vocabulary,
      grammarPatterns,
    };
  }

  /**
   * Instant contextual AI word/phrase lookup when clicking any word in the Studio.
   */
  async defineWordInContext(
    historyId: string,
    word: string,
    sentenceIndex?: number,
    targetLanguageCode?: string,
    lookupScope?: 'word' | 'phrase' | 'sentence',
  ): Promise<WordDefinitionResponse> {
    const cleanWord = (word || '')
      .replace(/^[^\p{L}\p{N}'-]+|[^\p{L}\p{N}'-]+$/gu, '')
      .trim();
    if (!cleanWord) {
      throw new BadRequestException('A valid word is required.');
    }

    const item = this.historyRepo.findById(historyId);
    if (!item) {
      throw new NotFoundException(`Lesson "${historyId}" not found.`);
    }

    const sentences = item.sentences || [];
    const targetSentence =
      sentences.find((s) => s.index === Number(sentenceIndex)) ||
      sentences.find((s) => s.text.toLowerCase().includes(cleanWord.toLowerCase())) ||
      sentences[0];

    return this.wordLookup.defineWordInContext({
      word: cleanWord,
      contextSentence: targetSentence?.text || cleanWord,
      title: item.title,
      targetLanguageCode: targetLanguageCode || DEFAULT_LANGUAGE,
      sentenceIndex: targetSentence?.index || 1,
      timestampSec: targetSentence?.startSec || 0,
      scope: lookupScope,
    });
  }
}
