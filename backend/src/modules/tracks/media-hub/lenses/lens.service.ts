import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'crypto';
import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import { getLanguage, ResolvedLanguage } from '../../../../core/ai/languages';
import { parseModelJsonObject } from '../../../../core/ai/parse-json.util';
import { normalizeCefrTag } from '../../../../core/ai/translation-rules.util';
import { HistoryItem, HistoryRepository, SentenceItem } from '../../../../core/database/history.repository';
import { AntigravityService } from '../../../antigravity/antigravity.service';
import { TranscriptSentence } from '../media-hub.types';
import { BUILTIN_LENSES, LENS_COLORS, currentColor, isFirstPalette } from './lens.catalog';
import { buildCardsPrompt, buildCompilePrompt, buildDetectPrompt, CardRequestTerm, PromptPair } from './lens.prompt';
import { LensRepository, StoredLens } from './lens.repository';
import { isHopeless, itemsPerRequest, splitEvery } from '../../../../core/ai/request-planner';
import { LensTaskPool, LensTaskPriority } from './lens-task-pool';
import { CHUNK_LIMITS, chunkPendingLines, dropOverlaps, groundQuote, isLineCovered, LineChunk, mergeRanges, toTermKey } from './lens-timing.util';
import {
  LensCard,
  LensDefinition,
  LensDepth,
  LensDraft,
  LensFinding,
  LensGranularity,
  LensLessonState,
  LensLine,
  LensRegister,
  LensRunEvent,
  LensRunRecord,
  LensSpec,
  MsRange,
} from './lens.types';

const MAX_PARALLEL_REQUESTS = 10;
const CARDS_PER_REQUEST = 20;
const OUTPUT_TOKENS_PER_CARD = 220;
const REQUEST_TIMEOUT_MS = 180_000;
const CHUNK_ATTEMPTS = 2;
const MAX_CUSTOM_LENSES = 60;

const GRANULARITIES: LensGranularity[] = ['word', 'phrase', 'opening', 'clause', 'sentence'];
const REGISTERS: LensRegister[] = ['slang', 'casual', 'neutral', 'professional', 'academic'];
const FATAL_AI_ERROR = /quota|sign in|authentication|not found/i;

interface LessonContext {
  userId: string;
  lessonId: string;
  title: string;
  lines: LensLine[];
  /** Fingerprint of the source transcript the timings belong to. */
  stamp: string;
}

interface ActiveRun {
  userId: string;
  record: LensRunRecord;
  depth: LensDepth;
  startedAt: number;
  abort: AbortController;
  events: EventEmitter;
}

export interface StartRunInput {
  lensIds: string[];
  startMs: number;
  endMs: number;
  language?: string;
  depth?: LensDepth;
}

@Injectable()
export class LensService {
  private readonly logger = new Logger(LensService.name);
  private readonly pool = new LensTaskPool(MAX_PARALLEL_REQUESTS);
  private readonly runs = new Map<string, ActiveRun>();
  /** Lines and cards already being requested, so parallel runs never pay for the same work twice. */
  private readonly reservedLines = new Set<string>();
  private readonly pendingCards = new Map<string, Promise<void>>();

  constructor(
    private readonly ai: AntigravityService,
    private readonly history: HistoryRepository,
    private readonly repo: LensRepository,
  ) {
    this.repo.markInterruptedRuns();
  }

  /* ---- Lens library ---- */

  listLenses(userId: string): LensDefinition[] {
    const stored = this.repo.listLenses(userId);
    const edits = new Map(stored.filter((s) => s.builtinId).map((s) => [s.builtinId, s]));
    const builtins = BUILTIN_LENSES.map((base) => {
      const edit = edits.get(base.id);
      if (!edit) return base;
      const { name, description, color, idea, spec } = edit;
      return {
        ...base, name, description, idea, spec,
        color: isFirstPalette(color) ? base.color : color,
        customized: true,
        revision: edit.specRevision > 0 ? `${base.revision}.${edit.id}.${edit.specRevision}` : base.revision,
      };
    });
    const customs = stored
      .filter((s) => !s.builtinId)
      .map((s, index): LensDefinition => ({
        id: s.id, origin: 'custom', customized: false,
        name: s.name, description: s.description, color: currentColor(s.color), idea: s.idea, spec: s.spec,
        revision: `c${s.specRevision}`,
        sortOrder: 100 + index,
      }));
    return [...builtins, ...customs];
  }

  async compileIdea(userId: string, rawIdea: string): Promise<LensDraft> {
    const idea = String(rawIdea || '').trim().slice(0, 1200);
    if (idea.length < 3) throw new BadRequestException('Describe what you want to collect.');
    const result = await this.pool.run(LensTaskPriority.Interactive, () =>
      this.ask(userId, buildCompilePrompt(idea), 'lenses:compile'),
    );
    return this.cleanDraft({ ...result, spec: result, idea });
  }

  createLens(userId: string, input: Partial<LensDraft>): LensDefinition {
    const customCount = this.repo.listLenses(userId).filter((l) => !l.builtinId).length;
    if (customCount >= MAX_CUSTOM_LENSES) {
      throw new BadRequestException(`You can keep up to ${MAX_CUSTOM_LENSES} custom lenses. Delete one first.`);
    }
    const id = `lens_${uuidv4()}`;
    this.repo.saveLens(userId, { ...this.cleanDraft(input), id, builtinId: '', specRevision: 1 });
    return this.requireLens(userId, id);
  }

  updateLens(userId: string, lensId: string, input: Partial<LensDraft>): LensDefinition {
    const current = this.requireLens(userId, lensId);
    const draft = this.cleanDraft({ ...current, ...input });
    const stored = this.findStored(userId, lensId);
    const specChanged = JSON.stringify(draft.spec) !== JSON.stringify(current.spec);
    this.repo.saveLens(userId, {
      ...draft,
      id: stored?.id ?? `edit_${uuidv4()}`,
      builtinId: current.origin === 'builtin' ? lensId : '',
      specRevision: (stored?.specRevision ?? 0) + (specChanged ? 1 : 0),
    });
    return this.requireLens(userId, lensId);
  }

  /** Deletes a custom lens, or restores a built-in one to its original definition. */
  removeLens(userId: string, lensId: string): LensDefinition[] {
    const stored = this.findStored(userId, lensId);
    if (!stored) throw new NotFoundException('Lens not found.');
    this.repo.deleteLens(userId, stored);
    return this.listLenses(userId);
  }

  private findStored(userId: string, lensId: string): StoredLens | undefined {
    return this.repo.listLenses(userId).find((s) => s.id === lensId || s.builtinId === lensId);
  }

  private requireLens(userId: string, lensId: string): LensDefinition {
    const lens = this.listLenses(userId).find((l) => l.id === lensId);
    if (!lens) throw new NotFoundException('Lens not found.');
    return lens;
  }

  private cleanDraft(input: Partial<LensDraft>): LensDraft {
    const text = (value: unknown, max: number) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
    const list = (value: unknown, maxItems: number, maxLength: number) =>
      (Array.isArray(value) ? value : []).map((v) => text(v, maxLength)).filter(Boolean).slice(0, maxItems);

    const spec = (input.spec ?? {}) as Partial<LensSpec>;
    const name = text(input.name, 24);
    const goal = text(spec.goal, 600);
    if (!name || !goal) throw new BadRequestException('A lens needs a name and a goal.');
    const color = String(input.color ?? '').toUpperCase();
    return {
      name,
      description: text(input.description, 120),
      color: LENS_COLORS.includes(color) ? color : LENS_COLORS[0],
      idea: text(input.idea, 1200) || goal,
      spec: {
        goal,
        include: list(spec.include, 8, 200),
        exclude: list(spec.exclude, 8, 200),
        kinds: list(spec.kinds, 8, 32).map((k) => k.replace(/,/g, ' ')),
        granularity: GRANULARITIES.includes(spec.granularity as LensGranularity)
          ? (spec.granularity as LensGranularity)
          : 'phrase',
      },
    };
  }

  /* ---- Lesson state ---- */

  getLessonState(userId: string, lessonId: string, languageTag?: string): LensLessonState {
    const lesson = this.loadLesson(userId, lessonId);
    this.repo.dropStaleResults(lesson, lesson.stamp);
    const active = [...this.runs.values()].find(
      (r) => r.userId === userId && r.record.lessonId === lessonId && r.record.status === 'running',
    );
    return {
      findings: this.repo.listFindings(lesson),
      cards: this.repo.listCards(lesson, getLanguage(languageTag).tag),
      coverage: this.listLenses(userId).flatMap((lens) =>
        this.coverageOf(lesson, lens).map((range) => ({ lensId: lens.id, ...range })),
      ),
      knownTerms: this.repo.listKnownTerms(userId),
      runs: this.repo.listRuns(lesson),
      activeRunId: active?.record.id ?? null,
    };
  }

  setKnownTerm(userId: string, termKey: string, known: boolean): void {
    const key = toTermKey(termKey);
    if (!key) throw new BadRequestException('A term is required.');
    this.repo.setKnownTerm(userId, key, known);
  }

  deleteFinding(userId: string, lessonId: string, findingId: string): void {
    if (!this.repo.deleteFinding({ userId, lessonId }, findingId)) throw new NotFoundException('Finding not found.');
  }

  clearLens(userId: string, lessonId: string, lensId: string): void {
    const busy = [...this.runs.values()].some(
      (r) => r.userId === userId && r.record.lessonId === lessonId && r.record.lensIds.includes(lensId),
    );
    if (busy) throw new BadRequestException('This lens is still extracting. Stop it first.');
    this.repo.clearLens(this.loadLesson(userId, lessonId), lensId);
  }

  private coverageOf(lesson: LessonContext, lens: LensDefinition): MsRange[] {
    return this.repo.listCoverage(lesson, lens.id, lens.revision, lesson.stamp);
  }

  private loadLesson(userId: string, lessonId: string): LessonContext {
    const item = this.history.findById(lessonId, { userId });
    if (!item) throw new NotFoundException('Lesson not found.');
    const lines = toLensLines(item);
    if (!lines.length) throw new BadRequestException('This lesson has no transcript to extract from yet.');
    const source = item.transcriptData?.raw?.fullText || lines.map((l) => l.text).join(' ');
    return {
      userId,
      lessonId,
      title: item.title,
      lines,
      stamp: createHash('sha1').update(source).digest('hex').slice(0, 16),
    };
  }

  /* ---- Runs ---- */

  startRun(userId: string, lessonId: string, input: StartRunInput): { run: LensRunRecord | null; skippedMs: number } {
    const lesson = this.loadLesson(userId, lessonId);
    const lastMs = lesson.lines[lesson.lines.length - 1].endMs;
    const startMs = Math.max(0, Math.round(Number(input.startMs) || 0));
    const endMs = Math.min(lastMs, Math.round(Number(input.endMs) || lastMs));
    if (endMs <= startMs) throw new BadRequestException('Choose an end time after the start time.');

    const lensIds = [...new Set(input.lensIds || [])];
    if (!lensIds.length) throw new BadRequestException('Choose at least one lens.');
    const lenses = lensIds.map((id) => this.requireLens(userId, id));
    const language = getLanguage(input.language);
    const depth: LensDepth = input.depth === 'thorough' ? 'thorough' : 'standard';

    const inRange = (line: LensLine) => line.startMs >= startMs && line.startMs < endMs;
    let skippedMs = 0;
    const work = lenses.map((lens) => {
      const coverage = this.coverageOf(lesson, lens);
      const isPending = (line: LensLine) => {
        if (!inRange(line)) return false;
        const done = isLineCovered(line, coverage) || this.reservedLines.has(lineKey(lesson, lens, line));
        if (done) skippedMs += line.endMs - line.startMs;
        return !done;
      };
      return { lens, chunks: chunkPendingLines(lesson.lines, isPending, CHUNK_LIMITS[depth]) };
    });

    const totalChunks = work.reduce((sum, w) => sum + w.chunks.length, 0);
    if (!totalChunks) return { run: null, skippedMs };

    const run: ActiveRun = {
      userId,
      depth,
      startedAt: Date.now(),
      abort: new AbortController(),
      events: new EventEmitter(),
      record: {
        id: uuidv4(), lessonId, lensIds, language: language.tag, startMs, endMs, status: 'running',
        totalChunks, doneChunks: 0, failedChunks: 0, itemCount: 0, durationMs: 0, error: '',
        createdAt: new Date().toISOString(),
      },
    };
    run.events.setMaxListeners(0);
    this.runs.set(run.record.id, run);
    this.repo.saveRun(userId, run.record);
    void this.executeRun(run, lesson, language, work);
    return { run: run.record, skippedMs };
  }

  cancelRun(userId: string, runId: string): void {
    this.requireRun(userId, runId).abort.abort();
  }

  /** Subscribes to a live run. Runs keep going without listeners, so closing the page loses nothing. */
  subscribe(userId: string, runId: string, listener: (event: LensRunEvent) => void): () => void {
    const run = this.requireRun(userId, runId);
    listener({ type: 'progress', run: run.record });
    run.events.on('event', listener);
    return () => run.events.off('event', listener);
  }

  private requireRun(userId: string, runId: string): ActiveRun {
    const run = this.runs.get(runId);
    if (!run || run.userId !== userId) throw new NotFoundException('This extraction has already finished.');
    return run;
  }

  private async executeRun(
    run: ActiveRun,
    lesson: LessonContext,
    language: ResolvedLanguage,
    work: Array<{ lens: LensDefinition; chunks: LineChunk[] }>,
  ): Promise<void> {
    const tasks = work.flatMap(({ lens, chunks }) =>
      chunks.map((chunk) => {
        const keys = lesson.lines.slice(chunk.from, chunk.to + 1).map((line) => lineKey(lesson, lens, line));
        keys.forEach((key) => this.reservedLines.add(key));
        return this.processChunk(run, lesson, language, lens, chunk).finally(() =>
          keys.forEach((key) => this.reservedLines.delete(key)),
        );
      }),
    );
    await Promise.allSettled(tasks);

    const { record } = run;
    record.durationMs = Date.now() - run.startedAt;
    if (run.abort.signal.aborted && !record.error) record.status = 'cancelled';
    else if (record.failedChunks === 0 && !record.error) record.status = 'completed';
    else record.status = record.doneChunks > 0 ? 'partial' : 'failed';
    this.persistRun(run);
    this.emit(run, { type: 'done', run: record });
    this.runs.delete(record.id);
  }

  private async processChunk(
    run: ActiveRun,
    lesson: LessonContext,
    language: ResolvedLanguage,
    lens: LensDefinition,
    chunk: LineChunk,
  ): Promise<void> {
    const { record } = run;
    let findings: LensFinding[];
    try {
      findings = await this.pool.run(LensTaskPriority.Detect, () => this.detect(run, lesson, lens, chunk));
      this.repo.saveChunk(lesson, {
        startMs: chunk.startMs, endMs: chunk.endMs, lensId: lens.id, revision: lens.revision, stamp: lesson.stamp, findings,
      });
    } catch (err: any) {
      if (run.abort.signal.aborted) return;
      record.failedChunks += 1;
      this.logger.warn(`Lens ${lens.id} chunk failed: ${err?.message || err}`);
      this.stopIfFatal(run, err);
      this.emit(run, { type: 'progress', run: record });
      return;
    }

    record.doneChunks += 1;
    this.announceFindings(run, lesson, lens, findings);
    await Promise.allSettled([
      this.explain(run, lesson, language, lens, findings),
      this.recheck(run, lesson, language, lens, chunk, findings),
    ]);
  }

  /** A used-up quota or a missing sign-in fails every later request too, so the run stops at once. */
  private stopIfFatal(run: ActiveRun, err: Error): void {
    // A passing limit clears by itself; everything else that ends all requests ends the run.
    const hopeless = isHopeless(err) && (err as any).aiCode !== 'rate_limit';
    if (!hopeless && !FATAL_AI_ERROR.test(err?.message || '')) return;
    run.record.error = err.message;
    run.abort.abort();
  }

  private announceFindings(run: ActiveRun, lesson: LessonContext, lens: LensDefinition, findings: LensFinding[]): void {
    run.record.itemCount += findings.length;
    this.persistRun(run);
    this.emit(run, {
      type: 'findings', run: run.record, lensId: lens.id, findings, coverage: this.coverageOf(lesson, lens),
    });
  }

  private async detect(
    run: ActiveRun,
    lesson: LessonContext,
    lens: LensDefinition,
    chunk: LineChunk,
    known: LensFinding[] = [],
  ): Promise<LensFinding[]> {
    const lineNumber = (f: LensFinding) =>
      lesson.lines.findIndex((l, i) => i >= chunk.from && l.startMs === f.lineStartMs) - chunk.from + 1;
    const prompt = buildDetectPrompt(
      lens, lesson.lines, chunk, known.map((f) => ({ line: lineNumber(f), quote: f.quote })),
    );

    let lastError: unknown;
    for (let attempt = 0; attempt < CHUNK_ATTEMPTS; attempt++) {
      try {
        const reply = await this.ask(run.userId, prompt, 'lenses:detect', run.abort.signal);
        if (!Array.isArray(reply.m)) throw new Error('The model reply had no match list.');
        return dropOverlaps(this.groundMatches(reply.m, lesson.lines, lens, chunk), known);
      } catch (err: any) {
        lastError = err;
        if (run.abort.signal.aborted || FATAL_AI_ERROR.test(err?.message || '')) break;
      }
    }
    throw lastError;
  }

  /** Only wording that really exists on the referenced line survives, timed from its own words. */
  private groundMatches(matches: any[], lines: LensLine[], lens: LensDefinition, chunk: LineChunk): LensFinding[] {
    const findings: LensFinding[] = [];
    for (const match of matches) {
      const index = chunk.from + Number(match?.i) - 1;
      if (!(index >= chunk.from && index <= chunk.to)) continue;
      const line = lines[index];
      const span = groundQuote(line, String(match.q || ''), Number(match.o) || 1);
      const termKey = span ? toTermKey(span.quote) : '';
      if (!span || !termKey) continue;
      const register = String(match.r || '').toLowerCase() as LensRegister;
      findings.push({
        id: uuidv4(),
        lensId: lens.id,
        termKey,
        quote: span.quote,
        kind: String(match.k || '').trim().toLowerCase().slice(0, 32),
        cefr: normalizeCefrTag(match.l),
        register: REGISTERS.includes(register) ? register : 'neutral',
        startMs: span.startMs,
        endMs: span.endMs,
        lineText: line.text,
        lineStartMs: line.startMs,
        lineEndMs: line.endMs,
      });
    }
    return findings;
  }

  /** A second reader looks for misses in the background; the first results are already on screen. */
  private async recheck(
    run: ActiveRun,
    lesson: LessonContext,
    language: ResolvedLanguage,
    lens: LensDefinition,
    chunk: LineChunk,
    findings: LensFinding[],
  ): Promise<void> {
    if (run.depth !== 'thorough' || !findings.length) return;
    const extra = await this.pool.run(LensTaskPriority.Recheck, () => this.detect(run, lesson, lens, chunk, findings));
    if (!extra.length) return;
    this.repo.addFindings(lesson, lens.revision, extra);
    this.announceFindings(run, lesson, lens, extra);
    await this.explain(run, lesson, language, lens, extra);
  }

  /* ---- Explanation cards ---- */

  /** Writes any missing cards for the given terms, for example after the learner switches language. */
  async ensureCards(
    userId: string,
    lessonId: string,
    lensId: string,
    termKeys: string[],
    languageTag?: string,
  ): Promise<LensCard[]> {
    const lesson = this.loadLesson(userId, lessonId);
    const lens = this.requireLens(userId, lensId);
    const language = getLanguage(languageTag);
    const wanted = new Set(termKeys.slice(0, 80));
    const findings = this.repo.listFindings(lesson).filter((f) => f.lensId === lensId && wanted.has(f.termKey));
    const failure = await this.writeCards(lesson, language, lens, findings, LensTaskPriority.Interactive);
    if (failure) throw failure;
    return this.repo.listCards(lesson, language.tag).filter((c) => c.lensId === lensId && wanted.has(c.termKey));
  }

  private async explain(
    run: ActiveRun,
    lesson: LessonContext,
    language: ResolvedLanguage,
    lens: LensDefinition,
    findings: LensFinding[],
  ): Promise<void> {
    const failure = await this.writeCards(
      lesson, language, lens, findings, LensTaskPriority.Explain, run.abort.signal,
      (cards) => this.emit(run, { type: 'cards', cards }),
    );
    if (failure) this.stopIfFatal(run, failure);
  }

  /** One card per distinct term: twenty "um"s share a single explanation. Returns the first failure, if any. */
  private async writeCards(
    lesson: LessonContext,
    language: ResolvedLanguage,
    lens: LensDefinition,
    findings: LensFinding[],
    priority: LensTaskPriority,
    signal?: AbortSignal,
    onCards?: (cards: LensCard[]) => void,
  ): Promise<Error | null> {
    const cardKey = (termKey: string) => [lesson.userId, lesson.lessonId, lens.id, language.tag, termKey].join('|');
    const existing = new Set(
      this.repo.listCards(lesson, language.tag).filter((c) => c.lensId === lens.id).map((c) => c.termKey),
    );
    const terms = new Map<string, CardRequestTerm>();
    const waiting: Promise<void>[] = [];
    for (const f of findings) {
      if (existing.has(f.termKey) || terms.has(f.termKey)) continue;
      const inFlight = this.pendingCards.get(cardKey(f.termKey));
      if (inFlight) waiting.push(inFlight);
      else terms.set(f.termKey, { termKey: f.termKey, quote: f.quote, kind: f.kind || lens.name, lineText: f.lineText });
    }

    const batches = splitEvery([...terms.values()], itemsPerRequest(CARDS_PER_REQUEST, OUTPUT_TOKENS_PER_CARD, this.ai.workLimits(lesson.userId, 'lenses:cards'))).map((batch) => {
      const job = this.pool
        .run(priority, () => this.requestCards(lesson, language, lens, batch, signal))
        .then((cards) => {
          this.repo.saveCards(lesson, cards);
          onCards?.(cards);
        })
        .finally(() => batch.forEach((term) => this.pendingCards.delete(cardKey(term.termKey))));
      batch.forEach((term) => this.pendingCards.set(cardKey(term.termKey), job));
      return job;
    });
    const results = await Promise.allSettled([...batches, ...waiting]);
    const failure = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (!failure || signal?.aborted) return null;
    this.logger.warn(`Cards for ${lens.id} failed: ${failure.reason?.message || failure.reason}`);
    return failure.reason;
  }

  private async requestCards(
    lesson: LessonContext,
    language: ResolvedLanguage,
    lens: LensDefinition,
    batch: CardRequestTerm[],
    signal?: AbortSignal,
  ): Promise<LensCard[]> {
    const reply = await this.ask(
      lesson.userId, buildCardsPrompt(lens, batch, language, lesson.title), 'lenses:cards', signal,
    );
    const text = (value: unknown, max = 400) => String(value ?? '').trim().slice(0, max);
    return (Array.isArray(reply.cards) ? reply.cards : []).flatMap((raw: any): LensCard[] => {
      const term = batch[Number(raw?.n) - 1];
      if (!term || !text(raw.meaning)) return [];
      return [{
        lensId: lens.id,
        termKey: term.termKey,
        language: language.tag,
        meaning: text(raw.meaning),
        gloss: text(raw.gloss),
        explanation: text(raw.explain, 600),
        ipa: text(raw.ipa, 160),
        spokenForm: text(raw.say, 160),
        soundTip: text(raw.tip),
        example: text(raw.ex),
        exampleGloss: text(raw.exg),
        alternatives: (Array.isArray(raw.alt) ? raw.alt : []).map((a: unknown) => text(a, 120)).filter(Boolean).slice(0, 3),
      }];
    });
  }

  /* ---- Plumbing ---- */

  private async ask(userId: string, prompt: PromptPair, feature: string, signal?: AbortSignal): Promise<any> {
    try {
      const response = await this.ai.executeChat(userId, {
        systemPrompt: prompt.system,
        userPrompt: prompt.user,
        json: true,
        textOnly: true,
        timeoutMs: REQUEST_TIMEOUT_MS,
        signal,
        feature,
      });
      return parseModelJsonObject(response.content);
    } catch (err: any) {
      throw Object.assign(new ServiceUnavailableException(String(err?.message || 'The AI engine did not answer.').slice(0, 240)), { aiCode: err?.aiCode });
    }
  }

  private persistRun(run: ActiveRun): void {
    try {
      this.repo.saveRun(run.userId, run.record);
    } catch (err: any) {
      // The lesson can be deleted while a run is finishing; its rows are gone by design.
      this.logger.debug(`Run ${run.record.id} not saved: ${err?.message || err}`);
    }
  }

  private emit(run: ActiveRun, event: LensRunEvent): void {
    run.events.emit('event', event);
  }
}

function lineKey(lesson: LessonContext, lens: LensDefinition, line: LensLine): string {
  return [lesson.userId, lesson.lessonId, lens.id, lens.revision, line.startMs].join('|');
}

/** Full grammatical sentences with word timing, whichever transcript version the lesson has. */
export function toLensLines(item: HistoryItem): LensLine[] {
  const data = item.transcriptData;
  const sources: Array<Array<TranscriptSentence | SentenceItem> | undefined> = [
    data?.reviewed?.canonicalSentences,
    data?.reviewed?.sentences,
    data?.raw?.canonicalSentences,
    data?.raw?.sentences,
    item.sentences,
  ];
  const sentences = sources.find((s) => Array.isArray(s) && s.length > 0) || [];
  return sentences.map((s) => {
    const startMs = Math.round(s.startMs ?? s.startSec * 1000);
    const endMs = Math.round(s.endMs ?? s.endSec * 1000);
    const words = s.words?.length ? s.words : spreadWords(s.text, startMs, endMs);
    return { startMs, endMs, text: s.text, words: words.map((w) => ({ word: w.word, startMs: w.startMs, endMs: w.endMs })) };
  });
}

/** Lessons without word timing (generated dialogues) share the line's time by word length. */
function spreadWords(text: string, startMs: number, endMs: number) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const total = words.reduce((sum, w) => sum + w.length + 1, 0) || 1;
  let passed = 0;
  return words.map((word) => {
    const from = startMs + ((endMs - startMs) * passed) / total;
    passed += word.length + 1;
    return { word, startMs: Math.round(from), endMs: Math.round(startMs + ((endMs - startMs) * passed) / total) };
  });
}
