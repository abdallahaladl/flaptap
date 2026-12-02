import { Injectable, Logger } from '@nestjs/common';
import { AiClient } from '../../../core/ai/ai.client';
import { getLanguage } from '../../../core/ai/languages';
import { parseModelJsonObject } from '../../../core/ai/parse-json.util';
import {
  applyStudioAiDefaults,
  STUDIO_AI_GLOSS_VARIANT,
} from '../../../core/ai/studio-ai-defaults';
import {
  AiCoachAnalysis,
  CoachGlossBundle,
  HistoryItem,
  HistoryRepository,
  SentenceItem,
} from '../../../core/database/history.repository';
import { AiProvidersService } from '../../ai-providers/ai-providers.service';

const GLOSS_ENGINE_VERSION = 4;
const GLOSS_BATCH_SIZE = 40;
const CONTEXT_SENTENCE_MAX_CHARS = 200;

export interface CoachGlossOptions {
  userId?: string | null;
  language?: string;
  dialect?: string;
  keyId?: string;
  model?: string;
  variant?: string;
}

export interface CoachGlossResponse {
  success: boolean;
  historyId: string;
  language: string;
  languageName: string;
  rtl: boolean;
  glosses: Record<string, string>;
  fromCache: boolean;
  aiModel?: string;
}

interface CoachGlossSourceEntry {
  key: string;
  kind: 'connected' | 'expression' | 'vocabulary' | 'grammar';
  phrase: string;
  explanation: string;
  context: string;
}

/**
 * Model-authored semantic glosses for every Coach item in the learner's chosen
 * language. Glosses are authored once from the exact analysis + source sentence,
 * then cached per language inside the lesson payload.
 */
@Injectable()
export class MediaHubCoachGlossService {
  private readonly logger = new Logger(MediaHubCoachGlossService.name);
  private readonly inFlight = new Map<string, Promise<CoachGlossResponse>>();

  constructor(
    private readonly ai: AiClient,
    private readonly aiProviders: AiProvidersService,
    private readonly historyRepo: HistoryRepository,
  ) {}

  async gloss(
    historyId: string,
    force = false,
    options: CoachGlossOptions = {},
  ): Promise<CoachGlossResponse> {
    const language = getLanguage(options.language || 'ar', options.dialect);
    const flightKey = `${historyId}:${language.tag}:${force ? 'force' : 'std'}`;
    const running = this.inFlight.get(flightKey);
    if (running) return running;

    const promise = this.glossInternal(historyId, force, language, options).finally(() =>
      this.inFlight.delete(flightKey),
    );
    this.inFlight.set(flightKey, promise);
    return promise;
  }

  private async glossInternal(
    historyId: string,
    force: boolean,
    language: ReturnType<typeof getLanguage>,
    options: CoachGlossOptions,
  ): Promise<CoachGlossResponse> {
    const item = this.historyRepo.findById(historyId);
    if (!item) {
      throw new Error(`Practice session with ID "${historyId}" not found`);
    }

    const analysis = item.aiAnalysis;
    const sources = this.buildSources(analysis, item.sentences);
    if (sources.length === 0 || language.code === 'en') {
      return this.respond(historyId, {}, true, analysis, language);
    }

    const stamp = this.analysisStamp(analysis);
    const cached = force ? null : this.readCache(item, stamp, sources, language.tag);

    if (cached && Object.keys(cached.entries).length === sources.length) {
      return this.respond(historyId, cached.entries, true, analysis, language);
    }

    const known: Record<string, string> = cached ? { ...cached.entries } : {};
    const missing = sources.filter((entry) => !known[entry.key]);
    if (missing.length === 0) {
      return this.respond(historyId, known, true, analysis, language);
    }

    const startedAt = Date.now();
    const generated = await this.generate(item, missing, language, options);

    if (Object.keys(generated).length === 0) {
      if (Object.keys(known).length === 0) {
        throw new Error('Semantic translations are temporarily unavailable. Please try again.');
      }
      return this.respond(historyId, known, true, analysis, language);
    }

    Object.assign(known, generated);
    this.persist(item, stamp, known, language, options);

    this.logger.log(
      `${language.name} coach glosses ready (${Object.keys(generated).length} new, ${Object.keys(known).length} total) ` +
        `for ${historyId} in ${Date.now() - startedAt}ms`,
    );

    return this.respond(historyId, known, false, analysis, language);
  }

  private respond(
    historyId: string,
    glosses: Record<string, string>,
    fromCache: boolean,
    analysis: AiCoachAnalysis | undefined,
    language: ReturnType<typeof getLanguage>,
  ): CoachGlossResponse {
    return {
      success: true,
      historyId,
      language: language.tag,
      languageName: language.displayLabel,
      rtl: Boolean(language.rtl),
      glosses,
      fromCache,
      aiModel: analysis?.aiModel || this.ai.modelName,
    };
  }

  private analysisStamp(analysis?: AiCoachAnalysis): string {
    if (!analysis) return '';
    return [
      analysis.analyzedAt || '',
      analysis.aiModel || '',
      analysis.connectedSpeech?.length || 0,
      analysis.expressions?.length || 0,
      analysis.vocabulary?.length || 0,
      analysis.grammarPatterns?.length || 0,
    ].join('|');
  }

  private buildSources(
    analysis?: AiCoachAnalysis,
    sentences?: SentenceItem[],
  ): CoachGlossSourceEntry[] {
    if (!analysis) return [];
    const out: CoachGlossSourceEntry[] = [];
    const sentenceText = (index?: number): string => {
      const match = (sentences || []).find((s) => Number(s.index) === Number(index));
      const text = String(match?.text || '').replace(/\s+/g, ' ').trim();
      return text.length > CONTEXT_SENTENCE_MAX_CHARS
        ? `${text.slice(0, CONTEXT_SENTENCE_MAX_CHARS)}…`
        : text;
    };

    (analysis.connectedSpeech || []).forEach((entry, index) => {
      out.push({
        key: `connected:${index}`,
        kind: 'connected',
        phrase: entry.exactPhrase,
        explanation: [entry.phenomenon, entry.mechanics].filter(Boolean).join(' — '),
        context: sentenceText(entry.sentenceIndex),
      });
    });

    (analysis.expressions || []).forEach((entry, index) => {
      out.push({
        key: `expression:${index}`,
        kind: 'expression',
        phrase: entry.phrase,
        explanation: [entry.category, entry.meaning, entry.usageNote].filter(Boolean).join(' — '),
        context: sentenceText(entry.sentenceIndex),
      });
    });

    (analysis.vocabulary || []).forEach((entry, index) => {
      out.push({
        key: `vocabulary:${index}`,
        kind: 'vocabulary',
        phrase: entry.term,
        explanation: [entry.definition, entry.partOfSpeech].filter(Boolean).join(' — '),
        context: sentenceText(entry.sentenceIndex),
      });
    });

    (analysis.grammarPatterns || []).forEach((entry, index) => {
      out.push({
        key: `grammar:${index}`,
        kind: 'grammar',
        phrase: entry.phrase,
        explanation: [entry.patternFrame, entry.explanation].filter(Boolean).join(' — '),
        context: sentenceText(entry.sentenceIndex),
      });
    });

    return out;
  }

  private readCache(
    item: HistoryItem,
    stamp: string,
    sources: CoachGlossSourceEntry[],
    languageTag: string,
  ): CoachGlossBundle | null {
    const bundle = item.coachGlosses?.[languageTag];
    if (!bundle || bundle.analysisStamp !== stamp) return null;
    if (bundle.engineVersion !== GLOSS_ENGINE_VERSION) return null;

    const allowed = new Set(sources.map((entry) => entry.key));
    const entries: Record<string, string> = {};
    for (const [key, value] of Object.entries(bundle.entries || {})) {
      if (!allowed.has(key)) continue;
      if (typeof value === 'string' && value.trim()) {
        entries[key] = value.trim();
      }
    }
    return { ...bundle, entries };
  }

  private persist(
    item: HistoryItem,
    stamp: string,
    entries: Record<string, string>,
    language: ReturnType<typeof getLanguage>,
    options: CoachGlossOptions,
  ): void {
    if (!this.historyRepo.findById(item.id)) return;
    const bundle: CoachGlossBundle = {
      language: language.tag,
      engineVersion: GLOSS_ENGINE_VERSION,
      analysisStamp: stamp,
      aiModel: options.model || this.ai.modelName,
      updatedAt: new Date().toISOString(),
      entries,
    };

    const coachGlosses = { ...(item.coachGlosses || {}), [language.tag]: bundle };
    this.historyRepo.update(item.id, { coachGlosses });
  }

  private async generate(
    item: HistoryItem,
    entries: CoachGlossSourceEntry[],
    language: ReturnType<typeof getLanguage>,
    options: CoachGlossOptions,
  ): Promise<Record<string, string>> {
    const systemPrompt = [
      `You are an elite bilingual lexicographer and spoken-English teacher.`,
      `Write the ${language.displayLabel} MEANING of each study item below.`,
      'RULES:',
      '1. SENSE, NOT WORDS: give the meaning the speaker actually intends in the supplied sentence. For idioms, phrasal verbs and slang, give the native idiomatic equivalent — never a literal word-by-word transfer.',
      '2. SELF-CONTAINED: 3-12 natural words in the target language, complete on its own. Keep the object/preposition/nuance from the sentence when the bare phrase would dangle.',
      '3. KEEP THE NUANCE: if the direct word is thinner than the intended meaning, carry the extra nuance in a short phrase.',
      '4. CONTEXT: use the sentence to select the right sense and register. For a pronunciation/connected-speech item, give the phrase meaning and, only if useful, a 2-4 word note on how it sounds.',
      '5. Target-language script only, no English sentence, no transliteration, no numbering, no surrounding quotes, no notes.',
      '6. Keep proper nouns, brands, and tech terms (AI, API, LLM, GPU) in Latin script exactly as written.',
      `7. Output ONLY compact single-line JSON: {"glosses":{"<key>":"<${language.name} meaning>"}}`,
    ].join('\n');

    const contextLines = [
      `Title: ${item.title || 'Spoken English Lesson'} | Speaker: ${item.creator || 'Speaker'} | Target: ${language.displayLabel}`,
    ];
    if (item.aiAnalysis?.overview?.summary) {
      contextLines.push(`Topic: ${item.aiAnalysis.overview.summary}`);
    }

    const collected: Record<string, string> = {};
    for (let i = 0; i < entries.length; i += GLOSS_BATCH_SIZE) {
      const batch = entries.slice(i, i + GLOSS_BATCH_SIZE);
      const lines = batch
        .flatMap((entry) => [
          `- key=${entry.key} | ${entry.kind} | "${entry.phrase}" | lesson meaning: ${entry.explanation}`,
          entry.context ? `  lesson sentence: "${entry.context}"` : '',
        ])
        .filter(Boolean);

      const userPrompt = [
        ...contextLines,
        '',
        'Items from the video (return one meaning for every key):',
        ...lines,
        '',
        'Return compact JSON only: {"glosses":{"<key>":"<meaning>"}}',
      ].join('\n');

      try {
        const target = applyStudioAiDefaults(
          {
            keyId: options.keyId,
            model: options.model,
            variant: options.variant,
          },
          { variant: STUDIO_AI_GLOSS_VARIANT },
        );

        let data: { glosses?: Record<string, unknown> } | Record<string, unknown>;
        try {
          const response = await this.aiProviders.executeChat(options.userId, {
            keyId: target.keyId,
            model: target.model,
            variant: target.variant,
            systemPrompt,
            userPrompt,
            temperature: 0.15,
            maxTokens: 3000,
            timeoutMs: 30000,
            json: true,
            allowIntraKeyFailover: true,
          });
          data = parseModelJsonObject(
            response.content,
            'The translation model returned invalid JSON.',
          );
        } catch (providerError: any) {
          if (!this.ai.isConfigured()) throw providerError;
          data = await this.ai.chatJson<{ glosses?: Record<string, unknown> }>(
            systemPrompt,
            userPrompt,
            {
              temperature: 0.15,
              maxTokens: 3000,
              timeoutMs: 30000,
              json: true,
              reasoningEffort: 'low',
            },
          );
        }

        const dictionary =
          data && typeof data === 'object' && (data as any).glosses && typeof (data as any).glosses === 'object'
            ? ((data as any).glosses as Record<string, unknown>)
            : (data as Record<string, unknown>);

        for (const entry of batch) {
          const gloss = this.cleanGloss((dictionary as any)?.[entry.key]);
          if (gloss) collected[entry.key] = gloss;
        }
      } catch (error: any) {
        this.logger.warn(
          `Coach gloss batch failed for ${item.id}: ${error?.message || error}`,
        );
      }
    }

    return collected;
  }

  private cleanGloss(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const text = raw
      .replace(/<\/?bdi[^>]*>/gi, '')
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/i, '')
      .replace(/^["'“”]+|["'“”]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!text || text.length < 2) return '';
    return text;
  }
}
