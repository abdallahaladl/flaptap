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
import { LensClaims, onePerExpression } from './lens-claims';
import { buildCardsPrompt, buildCompilePrompt, buildExtractPrompt, CardRequestTerm, PromptPair, sectionCode } from './lens.prompt';
import { LensRepository, StoredLens } from './lens.repository';
import { JsonItemStream } from '../../../../core/ai/json-item-stream';
import { isHopeless, itemsPerRequest, partsFor, splitEvery } from '../../../../core/ai/request-planner';
import { LensTaskPool, LensTaskPriority } from './lens-task-pool';
import { groundQuote, isLineCovered, LineChunk, lineRange, MAX_PART_WORDS, splitPendingLines, toTermKey } from './lens-timing.util';
import {
  LensCard,
  LensCoverage,
  LensDefinition,
  LensDepth,
  LensDraft,
  LensFinding,
  LensGranularity,
  LensLessonState,
  LensLine,
  LensRegister,
  LensRunEstimate,
  LensRunEvent,
  LensRunRecord,
  LensSpec,
  MsRange,
} from './lens.types';

const MAX_PARALLEL_REQUESTS = 10;
const CARDS_PER_REQUEST = 20;
/** Measured, with its share of thinking. */
const OUTPUT_TOKENS_PER_CARD = 300;
const REQUEST_TIMEOUT_MS = 180_000;
const PART_ATTEMPTS = 2;
/** Items arrive several a second; the page redraws at most four times a second. */
const FLUSH_MS = 250;
const MAX_LISTED_TERMS = 120;
const MAX_CUSTOM_LENSES = 60;

/** How many items a section usually finds in 100 spoken words. Measured; only used to size requests. */
const ITEMS_PER_100_WORDS: Record<LensGranularity, number> = { word: 16, phrase: 6, opening: 5, clause: 3, sentence: 5 };
/** Sections share the same words, so many of them together find less than their sum. */
const MOST_ITEMS_PER_100_WORDS = 30;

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

/** One request: some lines, read for some sections at once. */
interface RunPart extends LineChunk {
  lenses: LensDefinition[];
}

/** What is known about an expression of this video, so that its repeats need no second description. */
interface KnownTerm {
  lensId: string;
  quote: string;
  kind: string;
  cefr: string;
  register: LensRegister;
}

interface ActiveRun {
  userId: string;
  record: LensRunRecord;
  depth: LensDepth;
  startedAt: number;
  abort: AbortController;
  events: EventEmitter;
  lesson: LessonContext;
  language: ResolvedLanguage;
  revisions: Map<string, string>;
  claims: LensClaims;
  terms: Map<string, KnownTerm>;
  /** Lens and term of every card that exists in the run's language. */
  explained: Set<string>;
  found: LensFinding[];
  outbox: { findings: LensFinding[]; cards: LensCard[]; timer: NodeJS.Timeout | null };
  linesRead: Map<RunPart, number>;
  linesTotal: number;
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
    const active = this.runOn(userId, lessonId);
    const lenses = this.listLenses(userId);
    return {
      findings: onePerExpression(lenses, this.repo.listFindings(lesson)),
      cards: this.repo.listCards(lesson, getLanguage(languageTag).tag),
      coverage: lenses.flatMap((lens) => this.coverageOf(lesson, lens)),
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

  private coverageOf(lesson: LessonContext, lens: LensDefinition): LensCoverage[] {
    return this.repo.listCoverage(lesson, lens.id, lens.revision, lesson.stamp).map((range) => ({ lensId: lens.id, ...range }));
  }

  private runOn(userId: string, lessonId: string): ActiveRun | undefined {
    return [...this.runs.values()].find((r) => r.userId === userId && r.record.lessonId === lessonId);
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
    const { lesson, lenses, startMs, endMs, depth, parts, skippedMs } = this.planRun(userId, lessonId, input);
    if (!parts.length) return { run: null, skippedMs };

    const language = getLanguage(input.language);
    const revisions = new Map(lenses.map((lens) => [lens.id, lens.revision]));
    // Results of older instructions are about to be replaced, so they claim nothing.
    const stored = this.repo.listFindings(lesson).filter(
      (f) => !(revisions.has(f.lensId) && f.revision !== revisions.get(f.lensId) && f.startMs >= startMs && f.startMs < endMs),
    );
    const library = this.listLenses(userId);
    const current = onePerExpression(library, stored);
    const sibling = this.runOn(userId, lessonId);
    const run: ActiveRun = {
      userId, depth, lesson, language, revisions,
      startedAt: Date.now(),
      abort: new AbortController(),
      events: new EventEmitter(),
      claims: sibling?.claims ?? new LensClaims(library, current),
      terms: sibling?.terms ?? new Map(current.map((f) => [f.termKey, knownTerm(f)])),
      explained: new Set(this.repo.listCards(lesson, language.tag).map(cardId)),
      found: [],
      outbox: { findings: [], cards: [], timer: null },
      linesRead: new Map(),
      linesTotal: parts.reduce((sum, part) => sum + part.to - part.from + 1, 0),
      record: {
        id: uuidv4(), lessonId, lensIds: lenses.map((l) => l.id), language: language.tag, startMs, endMs, status: 'running',
        totalChunks: parts.length, doneChunks: 0, failedChunks: 0, itemCount: 0, durationMs: 0, error: '',
        createdAt: new Date().toISOString(), progress: 0,
      },
    };
    run.events.setMaxListeners(0);
    this.runs.set(run.record.id, run);
    this.repo.saveRun(userId, run.record);
    void this.executeRun(run, parts);
    return { run: run.record, skippedMs };
  }

  estimateRun(userId: string, lessonId: string, input: StartRunInput): LensRunEstimate {
    const { parts, items, depth } = this.planRun(userId, lessonId, input);
    return { requests: parts.length * (depth === 'thorough' ? 2 : 1), items };
  }

  /** Lines that still need the same sections are read together, in as few requests as stay fast and complete. */
  private planRun(userId: string, lessonId: string, input: StartRunInput) {
    const lesson = this.loadLesson(userId, lessonId);
    const lastMs = lesson.lines[lesson.lines.length - 1].endMs;
    const startMs = Math.max(0, Math.round(Number(input.startMs) || 0));
    const endMs = Math.min(lastMs, Math.round(Number(input.endMs) || lastMs));
    if (endMs <= startMs) throw new BadRequestException('Choose an end time after the start time.');

    const lensIds = [...new Set(input.lensIds || [])];
    if (!lensIds.length) throw new BadRequestException('Choose at least one lens.');
    const lenses = lensIds.map((id) => this.requireLens(userId, id));
    const coverage = new Map(lenses.map((lens) => [lens.id, this.coverageOf(lesson, lens)]));
    const depth: LensDepth = input.depth === 'thorough' ? 'thorough' : 'standard';
    const limits = this.ai.workLimits(userId, 'lenses:extract');

    let skippedMs = 0;
    const groups = new Map<string, LensDefinition[]>();
    const groupOfLine = lesson.lines.map((line) => {
      if (line.startMs < startMs || line.startMs >= endMs) return '';
      const pending = lenses.filter(
        (lens) => !isLineCovered(line, coverage.get(lens.id)!) && !this.reservedLines.has(lineKey(lesson, lens, line)),
      );
      skippedMs += (lenses.length - pending.length) * (line.endMs - line.startMs);
      const key = pending.map((lens) => lens.id).join('|');
      if (key) groups.set(key, pending);
      return key;
    });

    let items = 0;
    const parts = [...groups].flatMap(([key, group]): RunPart[] => {
      const isPending = (_line: LensLine, index: number) => groupOfLine[index] === key;
      const words = lesson.lines.reduce((sum, line, i) => sum + (groupOfLine[i] === key ? line.words.length : 0), 0);
      const density = group.reduce((sum, lens) => sum + ITEMS_PER_100_WORDS[lens.spec.granularity], 0);
      const expected = (words * Math.min(MOST_ITEMS_PER_100_WORDS, density)) / 100;
      items += expected;
      const count = Math.max(partsFor(expected * OUTPUT_TOKENS_PER_CARD, limits), Math.ceil(words / MAX_PART_WORDS[depth]));
      return splitPendingLines(lesson.lines, isPending, count).map((part) => ({ ...part, lenses: group }));
    });
    return { lesson, lenses, startMs, endMs, depth, parts, skippedMs, items: Math.round(items) };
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

  private async executeRun(run: ActiveRun, parts: RunPart[]): Promise<void> {
    const { lesson, record } = run;
    const tasks = parts.map((part) => {
      const keys = part.lenses.flatMap((lens) =>
        lesson.lines.slice(part.from, part.to + 1).map((line) => lineKey(lesson, lens, line)),
      );
      keys.forEach((key) => this.reservedLines.add(key));
      return this.pool
        .run(LensTaskPriority.Extract, () => this.readPart(run, part))
        .then(() => this.review(run, part))
        .finally(() => keys.forEach((key) => this.reservedLines.delete(key)));
    });
    await Promise.allSettled(tasks);
    await this.explainLeftovers(run);

    this.flush(run);
    record.durationMs = Date.now() - run.startedAt;
    if (run.abort.signal.aborted && !record.error) record.status = 'cancelled';
    else if (record.failedChunks === 0 && !record.error) record.status = 'completed';
    else record.status = run.found.length > 0 || record.doneChunks > 0 ? 'partial' : 'failed';
    this.persistRun(run);
    this.emit(run, { type: 'done', run: record });
    this.runs.delete(record.id);
  }

  /** Reads one part. An answer that stops early keeps what it brought, and only the rest is asked for again. */
  private async readPart(run: ActiveRun, part: RunPart): Promise<void> {
    const { record, lesson } = run;
    let from = part.from;
    let failures = 0;
    while (from <= part.to && failures < PART_ATTEMPTS && !run.abort.signal.aborted) {
      const { next, error } = await this.extract(run, part, lineRange(lesson.lines, from, part.to));
      this.flush(run);
      if (next > from) {
        this.markRead(run, part, lineRange(lesson.lines, from, next - 1));
        from = next;
        failures = 0;
      }
      if (!error || run.abort.signal.aborted) continue;
      failures += 1;
      this.logger.warn(`Extraction stopped at line ${from}: ${error.message}`);
      this.stopIfFatal(run, error);
    }
    if (from > part.to) record.doneChunks += 1;
    else if (!run.abort.signal.aborted || record.error) record.failedChunks += 1;
    this.persistRun(run);
    this.emit(run, { type: 'progress', run: record });
  }

  /** A used-up quota or a missing sign-in fails every later request too, so the run stops at once. */
  private stopIfFatal(run: ActiveRun, err: Error): void {
    // A passing limit clears by itself; everything else that ends all requests ends the run.
    const hopeless = isHopeless(err) && (err as any).aiCode !== 'rate_limit';
    if (!hopeless && !FATAL_AI_ERROR.test(err?.message || '')) return;
    run.record.error = err.message;
    run.abort.abort();
  }

  private markRead(run: ActiveRun, part: RunPart, range: LineChunk): void {
    const { lesson, record } = run;
    try {
      for (const lens of part.lenses) {
        this.repo.saveCoverage(lesson, {
          startMs: range.startMs, endMs: range.endMs, lensId: lens.id, revision: lens.revision, stamp: lesson.stamp,
        });
      }
    } catch (err: any) {
      // The lesson was deleted while it was being read; there is nothing left to mark.
      return this.logger.debug(`Range not saved: ${err?.message || err}`);
    }
    this.noteProgress(run, part, range.to);
    this.emit(run, { type: 'coverage', run: record, coverage: part.lenses.flatMap((lens) => this.coverageOf(lesson, lens)) });
  }

  private noteProgress(run: ActiveRun, part: RunPart, line: number): void {
    run.linesRead.set(part, Math.max(run.linesRead.get(part) || 0, line - part.from + 1));
    const read = [...run.linesRead.values()].reduce((sum, n) => sum + n, 0);
    run.record.progress = Math.min(1, read / Math.max(1, run.linesTotal));
  }

  /**
   * One request for these lines and all sections of the part. Items are taken out of the answer while it is being
   * written. `next` is the first line that was not finished.
   */
  private async extract(
    run: ActiveRun,
    part: RunPart,
    range: LineChunk,
    found?: LensFinding[],
  ): Promise<{ next: number; error?: Error }> {
    const { lesson, language } = run;
    const lineOf = (f: LensFinding) => lesson.lines.findIndex((l, i) => i >= range.from && l.startMs === f.lineStartMs) - range.from + 1;
    const prompt = buildExtractPrompt({
      lenses: part.lenses, lines: lesson.lines, ref: range, language, videoTitle: lesson.title,
      ...this.alreadyCollected(run, part, range),
      found: found?.map((f) => ({ line: lineOf(f), quote: f.quote })),
    });

    let next = range.from;
    const take = (items: any[]) => {
      for (const item of items) {
        const index = range.from + Number(item?.i) - 1;
        if (!(index >= range.from && index <= range.to)) continue;
        next = Math.max(next, index);
        this.accept(run, part, index, item);
      }
      if (items.length && !found) this.noteProgress(run, part, next - 1);
    };
    try {
      let list = new JsonItemStream();
      const answer = await this.chat(run.userId, prompt, 'lenses:extract', run.abort.signal, (chunk) => take(list.push(chunk)));
      if (!list.started) {
        // This engine answers in one piece.
        list = new JsonItemStream();
        take(list.push(answer));
      }
      if (!list.started) throw new Error('The model reply had no item list.');
      if (!list.complete) throw new Error('The answer stopped early.');
      return { next: range.to + 1 };
    } catch (error: any) {
      return { next, error };
    }
  }

  /** Expressions of these lines that need no new card, or belong to a section outside this request. */
  private alreadyCollected(run: ActiveRun, part: RunPart, range: LineChunk) {
    const text = ` ${toTermKey(run.lesson.lines.slice(range.from, range.to + 1).map((l) => l.text).join(' '))} `;
    const explained: Array<{ lensId: string; quote: string }> = [];
    const skip: string[] = [];
    for (const [termKey, { lensId, quote }] of run.terms) {
      if (!text.includes(` ${termKey} `)) continue;
      if (!part.lenses.some((lens) => lens.id === lensId)) skip.push(quote);
      else if (run.explained.has(cardId({ lensId, termKey }))) explained.push({ lensId, quote });
    }
    return { explained: explained.slice(0, MAX_LISTED_TERMS), skip: skip.slice(0, MAX_LISTED_TERMS) };
  }

  /** Only wording that really exists on its line survives, once, timed from its own words. */
  private accept(run: ActiveRun, part: RunPart, index: number, item: any): void {
    const line = run.lesson.lines[index];
    const code = String(item.s || '').trim().toUpperCase();
    const section = part.lenses.find((_lens, i) => sectionCode(i) === code) || (part.lenses.length === 1 ? part.lenses[0] : undefined);
    if (!section) return;

    const quote = String(item.q || '');
    const asked = Number(item.n) || 0;
    let finding: LensFinding | null = null;
    // Without a number it is the first mention on the line that is not taken yet.
    for (let nth = asked || 1, before = -1; !finding; nth++) {
      const span = groundQuote(line, quote, nth);
      const termKey = span ? toTermKey(span.quote) : '';
      if (!span || !termKey || span.startMs === before) return;
      const known = run.terms.get(termKey);
      const lensId = known?.lensId ?? section.id;
      if (!part.lenses.some((lens) => lens.id === lensId)) return;
      const register = String(item.r || '').toLowerCase() as LensRegister;
      const candidate: LensFinding = {
        id: uuidv4(), lensId, termKey, quote: span.quote,
        kind: String(item.k || known?.kind || '').trim().toLowerCase().slice(0, 32),
        cefr: normalizeCefrTag(item.l) || known?.cefr || '',
        register: REGISTERS.includes(register) ? register : known?.register || 'neutral',
        startMs: span.startMs, endMs: span.endMs,
        lineText: line.text, lineStartMs: line.startMs, lineEndMs: line.endMs,
      };
      if (run.claims.claim(candidate)) finding = candidate;
      else if (asked) return;
      before = span.startMs;
    }

    if (!run.terms.has(finding.termKey)) {
      run.terms.set(finding.termKey, knownTerm(finding));
      run.record.itemCount += 1;
    }
    run.found.push(finding);
    run.outbox.findings.push(finding);
    const card = run.explained.has(cardId(finding)) ? null : toCard(item, finding, run.language.tag);
    if (card) {
      run.explained.add(cardId(card));
      run.outbox.cards.push(card);
    }
    run.outbox.timer ??= setTimeout(() => this.flush(run), FLUSH_MS);
  }

  /** Saves and shows what has arrived since the last time. */
  private flush(run: ActiveRun): void {
    const { findings, cards, timer } = run.outbox;
    if (timer) clearTimeout(timer);
    run.outbox = { findings: [], cards: [], timer: null };
    if (!findings.length && !cards.length) return;
    try {
      this.repo.saveItems(run.lesson, run.revisions, findings, cards);
    } catch (err: any) {
      return this.logger.debug(`Items not saved: ${err?.message || err}`);
    }
    this.emit(run, { type: 'items', run: run.record, findings, cards });
  }

  /** A second reader looks for misses; the first results are already on screen. */
  private async review(run: ActiveRun, part: RunPart): Promise<void> {
    if (run.depth !== 'thorough' || run.abort.signal.aborted) return;
    const found = run.found.filter((f) => f.startMs >= part.startMs && f.startMs < part.endMs);
    if (!found.length) return;
    const { error } = await this.pool.run(LensTaskPriority.Review, () => this.extract(run, part, part, found));
    this.flush(run);
    if (error && !run.abort.signal.aborted) this.stopIfFatal(run, error);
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
    this.requireLens(userId, lensId);
    const language = getLanguage(languageTag);
    const wanted = new Set(termKeys.slice(0, 80));
    const findings = this.repo.listFindings(lesson).filter((f) => f.lensId === lensId && wanted.has(f.termKey));
    const failure = await this.writeCards(lesson, language, findings);
    if (failure) throw failure;
    return this.repo.listCards(lesson, language.tag).filter((c) => c.lensId === lensId && wanted.has(c.termKey));
  }

  /** Cards the extraction left out, if any, are written together in one last request. */
  private async explainLeftovers(run: ActiveRun): Promise<void> {
    const missing = run.found.filter((f) => !run.explained.has(cardId(f)));
    if (!missing.length || run.abort.signal.aborted) return;
    const failure = await this.writeCards(run.lesson, run.language, missing, run.abort.signal, (cards) =>
      this.emit(run, { type: 'items', run: run.record, findings: [], cards }),
    );
    if (failure) this.stopIfFatal(run, failure);
  }

  /** One card per distinct term: twenty "um"s share a single explanation. Returns the first failure, if any. */
  private async writeCards(
    lesson: LessonContext,
    language: ResolvedLanguage,
    findings: LensFinding[],
    signal?: AbortSignal,
    onCards?: (cards: LensCard[]) => void,
  ): Promise<Error | null> {
    const pendingKey = (f: LensFinding) => [lesson.userId, lesson.lessonId, language.tag, cardId(f)].join('|');
    const existing = new Set(this.repo.listCards(lesson, language.tag).map(cardId));
    const terms = new Map<string, LensFinding>();
    const waiting: Promise<void>[] = [];
    for (const f of findings) {
      if (existing.has(cardId(f)) || terms.has(cardId(f))) continue;
      const inFlight = this.pendingCards.get(pendingKey(f));
      if (inFlight) waiting.push(inFlight);
      else terms.set(cardId(f), f);
    }

    const size = itemsPerRequest(CARDS_PER_REQUEST, OUTPUT_TOKENS_PER_CARD, this.ai.workLimits(lesson.userId, 'lenses:cards'));
    const batches = splitEvery([...terms.values()], size).map((batch) => {
      const job = this.pool
        .run(LensTaskPriority.Interactive, () => this.requestCards(lesson, language, batch, signal))
        .then((cards) => {
          this.repo.saveCards(lesson, cards);
          onCards?.(cards);
        })
        .finally(() => batch.forEach((f) => this.pendingCards.delete(pendingKey(f))));
      batch.forEach((f) => this.pendingCards.set(pendingKey(f), job));
      return job;
    });
    const results = await Promise.allSettled([...batches, ...waiting]);
    const failure = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (!failure || signal?.aborted) return null;
    this.logger.warn(`Cards failed: ${failure.reason?.message || failure.reason}`);
    return failure.reason;
  }

  private async requestCards(
    lesson: LessonContext,
    language: ResolvedLanguage,
    batch: LensFinding[],
    signal?: AbortSignal,
  ): Promise<LensCard[]> {
    const terms: CardRequestTerm[] = batch.map((f) => ({ termKey: f.termKey, quote: f.quote, kind: f.kind || 'phrase', lineText: f.lineText }));
    const reply = await this.ask(lesson.userId, buildCardsPrompt(terms, language, lesson.title), 'lenses:cards', signal);
    return (Array.isArray(reply.cards) ? reply.cards : []).flatMap((raw: any): LensCard[] => {
      const finding = batch[Number(raw?.n) - 1];
      const card = finding && toCard(raw, finding, language.tag);
      return card ? [card] : [];
    });
  }

  /* ---- Plumbing ---- */

  private async ask(userId: string, prompt: PromptPair, feature: string, signal?: AbortSignal): Promise<any> {
    const answer = await this.chat(userId, prompt, feature, signal);
    try {
      return parseModelJsonObject(answer);
    } catch (err: any) {
      throw new ServiceUnavailableException(err.message);
    }
  }

  private async chat(
    userId: string,
    prompt: PromptPair,
    feature: string,
    signal?: AbortSignal,
    onDelta?: (chunk: string) => void,
  ): Promise<string> {
    try {
      const response = await this.ai.executeChat(userId, {
        systemPrompt: prompt.system,
        userPrompt: prompt.user,
        json: true,
        textOnly: true,
        timeoutMs: REQUEST_TIMEOUT_MS,
        signal,
        feature,
        onDelta,
      });
      return response.content;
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

const cardId = ({ lensId, termKey }: { lensId: string; termKey: string }): string => `${lensId}|${termKey}`;

const knownTerm = ({ lensId, quote, kind, cefr, register }: LensFinding): KnownTerm => ({ lensId, quote, kind, cefr, register });

/** Null when the model gave no explanation, as for a repeat. */
function toCard(raw: any, { lensId, termKey }: LensFinding, language: string): LensCard | null {
  const text = (value: unknown, max = 400) => String(value ?? '').trim().slice(0, max);
  if (!text(raw.m)) return null;
  return {
    lensId, termKey, language,
    meaning: text(raw.m),
    gloss: text(raw.g),
    explanation: text(raw.e, 600),
    ipa: text(raw.p, 160),
    spokenForm: text(raw.y, 160),
    soundTip: text(raw.t),
    example: text(raw.x),
    exampleGloss: text(raw.z),
    alternatives: (Array.isArray(raw.a) ? raw.a : []).map((a: unknown) => text(a, 120)).filter(Boolean).slice(0, 3),
  };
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
