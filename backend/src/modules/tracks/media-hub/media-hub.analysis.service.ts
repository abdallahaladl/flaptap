import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AiClient } from '../../../core/ai/ai.client';
import { parseModelJsonObject } from '../../../core/ai/parse-json.util';
import { applyStudioAiDefaults } from '../../../core/ai/studio-ai-defaults';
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
import { AiProvidersService } from '../../ai-providers/ai-providers.service';

export { WordDefinitionResponse };

const ANALYSIS_VERSION = 3;
const COACH_BATCH_SIZE = 90;
const COACH_BATCH_WORD_CAP = 2200;
const COACH_MAX_TOKENS = 16000;
const COACH_RETRY_MAX_TOKENS = 24000;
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
    private readonly ai: AiClient,
    private readonly aiProviders: AiProvidersService,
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

  private buildBatches(sentences: SentenceItem[]): SentenceItem[][] {
    if (sentences.length === 0) return [];
    const batches: SentenceItem[][] = [];
    let current: SentenceItem[] = [];
    let currentWords = 0;
    for (const sent of sentences) {
      const words = String(sent.text || '').trim().split(/\s+/).filter(Boolean).length;
      if (
        current.length > 0 &&
        (current.length >= COACH_BATCH_SIZE || currentWords + words > COACH_BATCH_WORD_CAP)
      ) {
        batches.push(current);
        current = [];
        currentWords = 0;
      }
      current.push(sent);
      currentWords += words;
    }
    if (current.length > 0) batches.push(current);
    return batches;
  }

  private buildCoachSystemPrompt(): string {
    return [
      'You are an elite American English curriculum architect and General American prosody analyst.',
      'Transform the transcript into a comprehensive, subscription-grade English Study Guide for advanced fluency.',
      '',
      'GROUNDING (STRICT)',
      '- Every "exactPhrase", "phrase", and "term" MUST appear verbatim (exact contiguous words) inside the referenced [sentenceIndex].',
      '- "sentenceIndex" MUST be the exact numeric [index] of that sentence.',
      '',
      'EXHAUSTIVE COVERAGE (NO SAMPLING)',
      '- Cover every valuable learning item from A1 to C2 across all 4 arrays without padding or dropping gems:',
      '  1. expressions: Idioms, phrasal verbs, natural collocations, slang, conversational openers/hedges, discourse markers, pragmatics/subtext, and native reactions. Include "patternFrame" when reusable (e.g., "keep notes on [someone/something]"), "spokenForm" if reduced, and "nativeContrast" (stiff/textbook phrasing vs natural American phrasing).',
      '  2. grammarPatterns: Reusable spoken American grammar structures, clause frames, modal/aspect nuances, clefts, and high-utility sentence templates (with "patternFrame" using [X]/[Y] slots, "explanation", and "nativeContrast").',
      '  3. vocabulary: High-value single words or tight compound terms with exact contextual sense, IPA, usageNote, and natural fresh example.',
      '  4. connectedSpeech: Real spoken American reductions, C-V linking, flap-T /ɾ/, glottal stops, elision, assimilation, and contrastive stress. Include "spokenForm" (e.g., "back in the day -> back-in-thə-day"), "spokenIpa", "stressPattern", and concise articulatory "mechanics".',
      '',
      'NO DUPLICATION ACROSS ARRAYS',
      '- Emit each verbatim span ONCE in its highest-value category. Never emit a nested single word if already covered by an expression or grammarPattern.',
      '- If an expression also has notable connected speech, keep it once in expressions and put its IPA + spokenForm there.',
      '',
      'CONCISE HIGH-DENSITY FIELDS',
      '- IPA: General American /slashes/ with primary stress ˈ.',
      '- Keep explanations crisp and immediately actionable (<=18 words per note).',
      '- "example": one natural, vivid modern American English sentence.',
      '',
      'OUTPUT: one compact single-line JSON object only, no markdown fences, no commentary:',
      '{"overview":{"summary":"1-2 sentences","speakerStyle":"3-6 words","cefrLevel":"A1|A2|B1|B2|C1|C2","focusTips":["tip 1","tip 2","tip 3"]},"connectedSpeech":[{"exactPhrase":"verbatim","spokenForm":"natural sound","spokenIpa":"/IPA/","phenomenon":"mechanism","mechanics":"articulation <=14w","stressPattern":"CAP stress","sentenceIndex":1}],"expressions":[{"phrase":"verbatim","category":"idiom|phrasal_verb|collocation|discourse_marker|slang|conversational_expression|pragmatics|pattern","cefr":"B2","meaning":"contextual sense","register":"casual|neutral|professional|slang|spoken","ipa":"/IPA/","spokenForm":"optional","patternFrame":"optional [X] frame","nativeContrast":"textbook vs native","usageNote":"when/tone <=16w","example":"fresh US sentence","sentenceIndex":1}],"grammarPatterns":[{"phrase":"verbatim","patternFrame":"reusable [X] template","category":"grammar_structure|sentence_pattern|clause_frame|tense_aspect|modal_nuance","cefr":"B2","explanation":"how it works <=16w","nativeContrast":"stiff vs native","ipa":"/IPA/","example":"fresh US sentence","sentenceIndex":1}],"vocabulary":[{"term":"verbatim","cefr":"B2","ipa":"/IPA/","partOfSpeech":"noun|verb|adjective|adverb|phrase","definition":"contextual sense","usageNote":"nuance/partner words","example":"fresh US sentence","sentenceIndex":1}]}',
    ].join('\n');
  }

  private buildCoachUserPrompt(
    item: HistoryItem,
    batch: SentenceItem[],
    alreadyCovered: string[],
  ): string {
    const numberedLines = batch.map((sentence) => `[${sentence.index}] ${sentence.text}`).join('\n');
    return [
      `Title: ${item.title || 'Spoken English Lesson'} | Speaker: ${item.creator || 'Speaker'} | Pace: ${item.pacingWpm || 150} WPM`,
      alreadyCovered.length > 0
        ? `Already covered (do not repeat or emit nested fragments): ${alreadyCovered.slice(-140).join(' | ')}`
        : '',
      '',
      'Verbatim sentences:',
      numberedLines,
      '',
      'Extract the complete Study Guide now. Compact single-line JSON only.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private async requestCoachRaw(
    systemPrompt: string,
    userPrompt: string,
    options: CoachAnalysisOptions,
    maxTokens: number,
  ): Promise<{ content: string; modelUsed: string }> {
    const target = applyStudioAiDefaults({
      keyId: options.keyId,
      model: options.model,
      variant: options.variant,
    });

    try {
      const response = await this.aiProviders.executeChat(options.userId, {
        keyId: target.keyId,
        model: target.model,
        variant: target.variant,
        systemPrompt,
        userPrompt,
        temperature: 0.2,
        maxTokens,
        timeoutMs: COACH_TIMEOUT_MS,
        json: true,
        allowIntraKeyFailover: true,
        allowPartialOnTimeout: true,
      });
      return {
        content: response.content,
        modelUsed: `${response.modelUsed}/${response.variantUsed}`,
      };
    } catch (error: any) {
      if (!this.ai.isConfigured()) {
        throw new ServiceUnavailableException(
          error?.message || 'AI Coach analysis is temporarily unavailable.',
        );
      }
      const parsed = await this.ai.chatJson<any>(systemPrompt, userPrompt, {
        temperature: 0.2,
        maxTokens,
        timeoutMs: COACH_TIMEOUT_MS,
        json: true,
        model: target.model,
        reasoningEffort: 'high',
      });
      return { content: JSON.stringify(parsed), modelUsed: this.ai.modelName };
    }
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
    const batches = this.buildBatches(allSentences);
    const combined: any = {
      overview: null,
      connectedSpeech: [],
      expressions: [],
      vocabulary: [],
      grammarPatterns: [],
    };
    const covered: string[] = [];
    let modelUsed = '';
    let completedBatches = 0;

    for (const batch of batches) {
      const userPrompt = this.buildCoachUserPrompt(item, batch, covered);
      try {
        let response = await this.requestCoachRaw(systemPrompt, userPrompt, options, COACH_MAX_TOKENS);
        let parsed: any;
        try {
          parsed = parseModelJsonObject(
            response.content,
            'The coach model returned incomplete JSON. Please retry.',
          );
        } catch (parseError) {
          this.logger.warn(
            `Coach JSON parse failed for "${item.title}" (batch ${completedBatches + 1}/${batches.length}); retrying with a larger budget.`,
          );
          response = await this.requestCoachRaw(
            systemPrompt,
            userPrompt,
            options,
            COACH_RETRY_MAX_TOKENS,
          );
          parsed = parseModelJsonObject(
            response.content,
            'The coach model returned incomplete JSON. Please retry.',
          );
        }

        if (!combined.overview && parsed?.overview) combined.overview = parsed.overview;
        for (const key of ['connectedSpeech', 'expressions', 'vocabulary', 'grammarPatterns'] as const) {
          if (Array.isArray(parsed?.[key])) combined[key].push(...parsed[key]);
        }
        for (const entry of Array.isArray(parsed?.connectedSpeech) ? parsed.connectedSpeech : []) {
          const text = String(entry?.exactPhrase || '').trim();
          if (text) covered.push(text);
        }
        for (const entry of Array.isArray(parsed?.expressions) ? parsed.expressions : []) {
          const text = String(entry?.phrase || entry?.term || '').trim();
          if (text) covered.push(text);
        }
        for (const entry of Array.isArray(parsed?.grammarPatterns) ? parsed.grammarPatterns : []) {
          const text = String(entry?.phrase || '').trim();
          if (text) covered.push(text);
        }
        for (const entry of Array.isArray(parsed?.vocabulary) ? parsed.vocabulary : []) {
          const text = String(entry?.term || '').trim();
          if (text) covered.push(text);
        }
        modelUsed = response.modelUsed;
        completedBatches++;
      } catch (error: any) {
        this.logger.warn(
          `Coach batch ${completedBatches + 1}/${batches.length} failed for "${item.title}": ${error?.message || 'unknown error'}`,
        );
      }
    }

    if (completedBatches === 0) {
      throw new ServiceUnavailableException('AI Coach analysis is temporarily unavailable.');
    }

    const analysis = this.groundAndValidateAnalysis(combined, allSentences, {
      aiModel: modelUsed,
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
