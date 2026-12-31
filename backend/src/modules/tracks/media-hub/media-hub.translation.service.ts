import { Injectable, Logger } from '@nestjs/common';
import { DEFAULT_LANGUAGE, getLanguage, ResolvedLanguage } from '../../../core/ai/languages';
import { buildSubtitleTranslationSystemPrompt } from '../../../core/ai/translation-rules.util';
import { HistoryRepository, HistoryItem } from '../../../core/database/history.repository';
import { isHopeless, itemsPerRequest, runBatches, splitEvery } from '../../../core/ai/request-planner';
import { AntigravityService } from '../../antigravity/antigravity.service';
import { normalizeTranslationKey } from './utils/pacing-regroup.util';

const BATCH_SIZE = 35;
const OUTPUT_TOKENS_PER_SENTENCE = 165;

export interface TranslationResponse {
  success: boolean;
  historyId: string;
  language: string;
  languageCode: string;
  dialect: string;
  dialectName: string;
  languageName: string;
  rtl: boolean;
  translations: Record<number, string>;
  translatedCount: number;
  totalSentences: number;
  fromCache: boolean;
  aiModel?: string;
}

/**
 * Language translation, with no dialect variants.
 *
 * The prompt is deliberately about accuracy and natural target-language
 * phrasing, and it explicitly protects names and untranslatable technical
 * terms so they stay in their original English script instead of being
 * mangled into a forced equivalent.
 */
@Injectable()
export class MediaHubTranslationService {
  private readonly logger = new Logger(MediaHubTranslationService.name);
  private readonly inFlight = new Map<string, Promise<TranslationResponse>>();

  constructor(
    private readonly ai: AntigravityService,
    private readonly historyRepo: HistoryRepository,
  ) {}

  /**
   * Deduplicate concurrent requests for the same session + language + scope.
   * Already-translated sentences are served from SQLite/video cache without
   * ever re-requesting AI model quota.
   */
  async translate(
    historyId: string,
    requestedLanguage?: string,
    force = false,
    sentenceIndices?: number[],
    requestedDialect?: string,
  ): Promise<TranslationResponse> {
    const language = getLanguage(requestedLanguage || DEFAULT_LANGUAGE, requestedDialect);
    const cleanIndices = Array.isArray(sentenceIndices)
      ? Array.from(new Set(sentenceIndices.map(Number).filter((n) => Number.isFinite(n) && n > 0))).sort((a, b) => a - b)
      : [];
    const scopeKey = cleanIndices.length > 0 ? cleanIndices.join(',') : 'all';
    const allKey = `${historyId}:${language.tag}:${force ? 'force' : 'std'}:all`;
    const key = `${historyId}:${language.tag}:${force ? 'force' : 'std'}:${scopeKey}`;

    const runningAll = this.inFlight.get(allKey);
    if (runningAll) return runningAll;

    const running = this.inFlight.get(key);
    if (running) return running;

    const promise = this.translateInternal(
      historyId,
      language.tag,
      force,
      cleanIndices.length > 0 ? cleanIndices : undefined,
      language.dialect,
    ).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }

  private async translateInternal(
    historyId: string,
    requestedLanguage?: string,
    force = false,
    sentenceIndices?: number[],
    requestedDialect?: string,
  ): Promise<TranslationResponse> {
    const item = this.historyRepo.findById(historyId);
    if (!item) {
      throw new Error(`Practice session with ID "${historyId}" not found`);
    }

    const language = getLanguage(requestedLanguage || DEFAULT_LANGUAGE, requestedDialect);
    const languageCode = language.tag;

    const allSentences = (item.sentences || [])
      .map((sentence) => ({ index: Number(sentence.index), text: sentence.text }))
      .filter((sentence) => Number.isFinite(sentence.index) && sentence.text?.trim());

    if (allSentences.length === 0) {
      return {
        success: true,
        historyId,
        language: languageCode,
        languageCode: language.code,
        dialect: language.dialect,
        dialectName: language.dialectName,
        languageName: language.displayLabel,
        rtl: Boolean(language.rtl),
        translations: {},
        translatedCount: 0,
        totalSentences: 0,
        fromCache: true,
        aiModel: item.translationModels?.[languageCode] || '',
      };
    }

    const requestedSet =
      Array.isArray(sentenceIndices) && sentenceIndices.length > 0
        ? new Set(sentenceIndices.map(Number))
        : null;
    const targetSentences = requestedSet
      ? allSentences.filter((s) => requestedSet.has(s.index))
      : allSentences;

    const cached: Record<number, string> = force
      ? {}
      : this.readPartialCache(item, languageCode);

    // English -> English is an identity target; no model call is needed.
    if (language.code === 'en') {
      for (const sentence of targetSentences) {
        cached[sentence.index] = this.toDisplayHtml(sentence.text, false);
      }
      this.persistCache(item, languageCode, cached);
      return {
        success: true,
        historyId,
        language: languageCode,
        languageCode: language.code,
        dialect: language.dialect,
        dialectName: language.dialectName,
        languageName: language.displayLabel,
        rtl: false,
        translations: cached,
        translatedCount: Object.keys(cached).length,
        totalSentences: allSentences.length,
        fromCache: false,
        aiModel: item.translationModels?.[languageCode] || '',
      };
    }

    const missingSentences = targetSentences.filter((s) => !cached[s.index]);
    if (missingSentences.length === 0) {
      this.persistCache(item, languageCode, cached);
      this.logger.log(
        `Translation cache hit (${Object.keys(cached).length}/${allSentences.length} sentences): ${languageCode} / ${historyId}`,
      );
      return {
        success: true,
        historyId,
        language: languageCode,
        languageCode: language.code,
        dialect: language.dialect,
        dialectName: language.dialectName,
        languageName: language.displayLabel,
        rtl: Boolean(language.rtl),
        translations: cached,
        translatedCount: Object.keys(cached).length,
        totalSentences: allSentences.length,
        fromCache: true,
        aiModel: item.translationModels?.[languageCode] || '',
      };
    }

    const startedAt = Date.now();
    await this.translateBatches(item, missingSentences, language, languageCode, cached);
    this.persistCache(item, languageCode, cached);

    this.logger.log(
      `Translated ${missingSentences.length} new sentence(s) (${Object.keys(cached).length}/${allSentences.length} total) ` +
        `into ${languageCode} in ${Date.now() - startedAt}ms`,
    );

    return {
      success: true,
      historyId,
      language: languageCode,
      languageCode: language.code,
      dialect: language.dialect,
      dialectName: language.dialectName,
      languageName: language.displayLabel,
      rtl: Boolean(language.rtl),
      translations: cached,
      translatedCount: Object.keys(cached).length,
      totalSentences: allSentences.length,
      fromCache: false,
      aiModel: item.translationModels?.[languageCode] || '',
    };
  }

  private async translateBatches(
    item: HistoryItem,
    sentences: Array<{ index: number; text: string }>,
    language: ResolvedLanguage,
    languageCode: string,
    accumulatedCache: Record<number, string>,
  ): Promise<Record<number, string>> {
    const newlyTranslated: Record<number, string> = {};
    const limits = this.ai.workLimits(undefined, 'media-hub:translate');
    const perRequest = itemsPerRequest(BATCH_SIZE, OUTPUT_TOKENS_PER_SENTENCE, limits);
    const translate = async (batch: typeof sentences) => {
      const { translations, model } = await this.translateBatch(item, batch, language);
      if (Object.keys(translations).length === 0) return;
      Object.assign(newlyTranslated, translations);
      Object.assign(accumulatedCache, translations);
      item.translationModels = { ...item.translationModels, [languageCode]: model };
      this.persistCache(item, languageCode, accumulatedCache);
    };

    const { firstError } = await runBatches(splitEvery(sentences, perRequest), { parallel: limits.parallel }, translate);
    if (firstError) this.logger.warn(`Translation batch failed: ${firstError?.message || firstError}`);

    const missing = sentences.filter((sentence) => !newlyTranslated[sentence.index]);
    if (missing.length > 0 && missing.length <= perRequest && !isHopeless(firstError)) {
      await translate(missing).catch((error: any) => this.logger.warn(`Translation retry failed: ${error.message}`));
    }

    if (Object.keys(newlyTranslated).length === 0 && Object.keys(accumulatedCache).length === 0) {
      if (isHopeless(firstError)) throw firstError;
      throw new Error('Translation is temporarily unavailable. Please try again.');
    }

    return accumulatedCache;
  }

  private async translateBatch(
    item: HistoryItem,
    batch: Array<{ index: number; text: string }>,
    language: ResolvedLanguage,
  ): Promise<{ translations: Record<number, string>; model: string }> {
    const source: Record<string, string> = {};
    for (const sentence of batch) {
      source[String(sentence.index)] = sentence.text;
    }

    const systemPrompt = buildSubtitleTranslationSystemPrompt(language);

    const contextLines: string[] = [
      `Title: ${item.title || 'Untitled'} | Creator: ${item.creator || 'Unknown'} | Target: ${language.displayLabel}`,
    ];

    if (item.aiAnalysis?.overview?.summary) {
      contextLines.push(`Topic: ${item.aiAnalysis.overview.summary}`);
    }

    const allSentences = (item.sentences || [])
      .map((s) => ({ index: Number(s.index), text: s.text }))
      .filter((s) => Number.isFinite(s.index) && s.text?.trim());

    const dialogueContext = this.buildSurroundingDialogueContext(allSentences, batch);
    if (dialogueContext) {
      contextLines.push('', dialogueContext);
    }

    contextLines.push(
      '',
      'Target Sentences (preserve exact numeric keys):',
      JSON.stringify(source),
    );

    const context = contextLines.join('\n');

    const { data, modelUsed } = await this.ai.chatJsonWithMeta<Record<string, any>>(systemPrompt, context, {
      temperature: 0.15,
      maxTokens: 500 + batch.length * OUTPUT_TOKENS_PER_SENTENCE,
      timeoutMs: 36000,
      json: true,
      feature: 'media-hub:translate',
    });

    const dictionary =
      data && typeof data === 'object' && data.translations && typeof data.translations === 'object'
        ? data.translations
        : data;

    const out: Record<number, string> = {};
    if (!dictionary || typeof dictionary !== 'object') return { translations: out, model: modelUsed };

    for (const sentence of batch) {
      const raw = (dictionary as any)[String(sentence.index)] ?? (dictionary as any)[sentence.index];
      if (typeof raw !== 'string') continue;
      const cleaned = this.cleanTranslation(raw, Boolean(language.rtl));
      if (cleaned) out[sentence.index] = cleaned;
    }

    return { translations: out, model: modelUsed };
  }

  /**
   * Provide surrounding dialogue lines from the video/dialogue transcript
   * to resolve pronoun antecedents, situational context, tone, and flow.
   */
  private buildSurroundingDialogueContext(
    allSentences: Array<{ index: number; text: string }>,
    batch: Array<{ index: number; text: string }>,
  ): string {
    if (!allSentences || allSentences.length === 0) return '';

    const sentenceMap = new Map<number, string>();
    for (const s of allSentences) {
      if (s && Number.isFinite(s.index) && s.text?.trim()) {
        sentenceMap.set(s.index, s.text.trim());
      }
    }

    const batchIndices = new Set(batch.map((b) => b.index));
    const contextIndices = new Set<number>();

    // For every sentence in the batch, gather up to 3 preceding and 2 following sentences
    // that are NOT in the batch itself to provide local dialogue continuity.
    for (const item of batch) {
      const idx = item.index;
      for (let p = Math.max(1, idx - 3); p < idx; p++) {
        if (!batchIndices.has(p) && sentenceMap.has(p)) {
          contextIndices.add(p);
        }
      }
      for (let f = idx + 1; f <= idx + 2; f++) {
        if (!batchIndices.has(f) && sentenceMap.has(f)) {
          contextIndices.add(f);
        }
      }
    }

    if (contextIndices.size === 0) return '';

    const sortedContext = Array.from(contextIndices).sort((a, b) => a - b);
    const lines = sortedContext.map(
      (idx) => `- Line #${idx}: "${sentenceMap.get(idx)}"`,
    );

    return [
      '### Surrounding Dialogue Flow & Narrative Context',
      'The following lines from the video/dialogue are provided strictly for conversational context, pronoun/subject resolution, emotional tone, and narrative flow.',
      'DO NOT translate these context lines, and do NOT include their keys in the JSON output:',
      ...lines,
    ].join('\n');
  }

  /**
   * Model output is untrusted text. Escape it, then (for RTL targets) isolate
   * preserved Latin runs so punctuation and mixed-direction text render
   * correctly without corrupting the sentence.
   */
  private cleanTranslation(raw: string, rtl: boolean): string {
    let text = raw
      .replace(/<\/?bdi[^>]*>/gi, '')
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/i, '')
      .trim();

    if (!text) return '';
    return this.toDisplayHtml(text, rtl);
  }

  private toDisplayHtml(text: string, rtl: boolean): string {
    if (!rtl) {
      return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }

    // Wrap only Latin runs that actually contain a letter. Numbers alone are
    // direction-neutral and should not become loanword badges.
    const latinRun = /\b[A-Za-z](?:[A-Za-z0-9._'\/-]*[A-Za-z0-9])?(?:[ \t]+[A-Za-z0-9](?:[A-Za-z0-9._'\/-]*[A-Za-z0-9])?)*/g;
    const parts: string[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    const escape = (value: string) => value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    while ((match = latinRun.exec(text)) !== null) {
      parts.push(escape(text.slice(lastIndex, match.index)));
      parts.push(`<bdi class="tech-loanword" dir="ltr">${escape(match[0])}</bdi>`);
      lastIndex = match.index + match[0].length;
    }
    parts.push(escape(text.slice(lastIndex)));
    return parts.join('');
  }

  private readPartialCache(
    item: HistoryItem,
    languageCode: string,
  ): Record<number, string> {
    const normalized: Record<number, string> = {};

    const absorb = (map?: Record<string | number, any> | null) => {
      if (!map || typeof map !== 'object') return;
      for (const [key, value] of Object.entries(map)) {
        const index = Number(key);
        if (Number.isFinite(index) && typeof value === 'string' && value.trim()) {
          normalized[index] = value;
        }
      }
    };

    if (item.translationEngineVersion === 6 || item.translationEngineVersion === 5 || item.translationEngineVersion === 4 || !item.translationEngineVersion) {
      absorb(item.translationsCache?.[languageCode]);
    }

    if (Array.isArray(item.sentences)) {
      const byTextLang = item.translationsByText?.[languageCode];
      for (const s of item.sentences) {
        const idx = Number(s.index);
        if (!Number.isFinite(idx) || normalized[idx]) continue;
        const val = s.translations?.[languageCode];
        if (typeof val === 'string' && val.trim()) {
          normalized[idx] = val;
          continue;
        }
        if (byTextLang && s.text) {
          const textHit = byTextLang[normalizeTranslationKey(s.text)];
          if (typeof textHit === 'string' && textHit.trim()) {
            normalized[idx] = textHit;
          }
        }
      }
    }

    return normalized;
  }

  private persistCache(item: HistoryItem, languageCode: string, translations: Record<number, string>): void {
    if (!item.translationsCache) item.translationsCache = {};
    item.translationsCache[languageCode] = {
      ...(item.translationsCache[languageCode] || {}),
      ...translations,
    };
    if (!item.translationsByText) item.translationsByText = {};
    if (!item.translationsByText[languageCode]) item.translationsByText[languageCode] = {};
    item.translationEngineVersion = 6;

    if (item.sentences) {
      for (const sentence of item.sentences) {
        const translated = item.translationsCache[languageCode][Number(sentence.index)];
        if (!translated) continue;
        if (!sentence.translations) sentence.translations = {};
        sentence.translations[languageCode] = translated;
        const normKey = normalizeTranslationKey(sentence.text);
        if (normKey) {
          item.translationsByText[languageCode][normKey] = translated;
        }
      }
    }

    if (!this.historyRepo.findById(item.id)) {
      return;
    }

    this.historyRepo.update(item.id, {
      translationsCache: item.translationsCache,
      translationsByText: item.translationsByText,
      translationModels: item.translationModels,
      sentences: item.sentences,
      translationEngineVersion: 6,
    });
  }
}
