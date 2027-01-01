import { Injectable } from '@nestjs/common';
import { SqliteService } from '../../../../core/database/sqlite.service';
import { mergeRanges } from './lens-timing.util';
import {
  LensCard,
  LensDraft,
  LensFinding,
  LensRegister,
  LensRunRecord,
  LensRunStatus,
  LensSpec,
  MsRange,
} from './lens.types';

export interface StoredLens extends LensDraft {
  id: string;
  /** Set when this row holds the user's edits to a built-in lens. */
  builtinId: string;
  specRevision: number;
}

interface LessonKey {
  userId: string;
  lessonId: string;
}

const RUN_HISTORY_LIMIT = 40;

@Injectable()
export class LensRepository {
  constructor(private readonly sqlite: SqliteService) {
    this.sqlite.db.exec(`
      CREATE TABLE IF NOT EXISTS lens_definitions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        builtin_id TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL,
        idea TEXT NOT NULL DEFAULT '',
        spec_json TEXT NOT NULL,
        spec_revision INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_lens_definitions_user ON lens_definitions(user_id, created_at);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_lens_definitions_builtin
        ON lens_definitions(user_id, builtin_id) WHERE builtin_id != '';

      CREATE TABLE IF NOT EXISTS lens_findings (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        lens_id TEXT NOT NULL,
        revision TEXT NOT NULL,
        term_key TEXT NOT NULL,
        quote TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT '',
        cefr TEXT NOT NULL DEFAULT '',
        register TEXT NOT NULL DEFAULT 'neutral',
        start_ms INTEGER NOT NULL,
        end_ms INTEGER NOT NULL,
        line_text TEXT NOT NULL,
        line_start_ms INTEGER NOT NULL,
        line_end_ms INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_lens_findings_span
        ON lens_findings(user_id, lesson_id, lens_id, start_ms, end_ms);

      CREATE TABLE IF NOT EXISTS lens_cards (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        lens_id TEXT NOT NULL,
        term_key TEXT NOT NULL,
        language TEXT NOT NULL,
        card_json TEXT NOT NULL,
        PRIMARY KEY (user_id, lesson_id, lens_id, term_key, language)
      );

      CREATE TABLE IF NOT EXISTS lens_coverage (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        lens_id TEXT NOT NULL,
        revision TEXT NOT NULL,
        transcript_stamp TEXT NOT NULL,
        start_ms INTEGER NOT NULL,
        end_ms INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_lens_coverage_lesson ON lens_coverage(user_id, lesson_id, lens_id);

      CREATE TABLE IF NOT EXISTS lens_known_terms (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        term_key TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, term_key)
      );

      CREATE TABLE IF NOT EXISTS lens_runs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
        lens_ids_json TEXT NOT NULL,
        language TEXT NOT NULL,
        start_ms INTEGER NOT NULL,
        end_ms INTEGER NOT NULL,
        status TEXT NOT NULL,
        total_chunks INTEGER NOT NULL DEFAULT 0,
        done_chunks INTEGER NOT NULL DEFAULT 0,
        failed_chunks INTEGER NOT NULL DEFAULT 0,
        item_count INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_lens_runs_lesson ON lens_runs(user_id, lesson_id, created_at DESC);
    `);
  }

  private transaction(work: () => void): void {
    this.sqlite.db.exec('BEGIN IMMEDIATE');
    try {
      work();
      this.sqlite.db.exec('COMMIT');
    } catch (err) {
      this.sqlite.db.exec('ROLLBACK');
      throw err;
    }
  }

  /* ---- Lens definitions ---- */

  listLenses(userId: string): StoredLens[] {
    const rows = this.sqlite.db
      .prepare('SELECT * FROM lens_definitions WHERE user_id = ? ORDER BY created_at')
      .all(userId) as any[];
    return rows.map((r) => ({
      id: r.id,
      builtinId: r.builtin_id,
      name: r.name,
      description: r.description,
      color: r.color,
      idea: r.idea,
      spec: JSON.parse(r.spec_json) as LensSpec,
      specRevision: Number(r.spec_revision),
    }));
  }

  saveLens(userId: string, lens: StoredLens): void {
    const now = new Date().toISOString();
    this.sqlite.db
      .prepare(
        `INSERT INTO lens_definitions
           (id, user_id, builtin_id, name, description, color, idea, spec_json, spec_revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, description = excluded.description, color = excluded.color,
           idea = excluded.idea, spec_json = excluded.spec_json,
           spec_revision = excluded.spec_revision, updated_at = excluded.updated_at
         WHERE lens_definitions.user_id = excluded.user_id`,
      )
      .run(
        lens.id, userId, lens.builtinId, lens.name, lens.description, lens.color,
        lens.idea, JSON.stringify(lens.spec), lens.specRevision, now, now,
      );
  }

  /** Removes a stored lens; results of a custom lens go with it, a built-in only loses its edits. */
  deleteLens(userId: string, lens: StoredLens): void {
    this.transaction(() => {
      this.sqlite.db.prepare('DELETE FROM lens_definitions WHERE id = ? AND user_id = ?').run(lens.id, userId);
      if (lens.builtinId) return;
      for (const table of ['lens_findings', 'lens_cards', 'lens_coverage']) {
        this.sqlite.db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND lens_id = ?`).run(userId, lens.id);
      }
    });
  }

  /* ---- Findings & coverage ---- */

  listFindings({ userId, lessonId }: LessonKey): Array<LensFinding & { revision: string }> {
    const rows = this.sqlite.db
      .prepare('SELECT * FROM lens_findings WHERE user_id = ? AND lesson_id = ? ORDER BY start_ms, end_ms')
      .all(userId, lessonId) as any[];
    return rows.map((r) => ({
      id: r.id,
      lensId: r.lens_id,
      revision: r.revision,
      termKey: r.term_key,
      quote: r.quote,
      kind: r.kind,
      cefr: r.cefr,
      register: r.register as LensRegister,
      startMs: Number(r.start_ms),
      endMs: Number(r.end_ms),
      lineText: r.line_text,
      lineStartMs: Number(r.line_start_ms),
      lineEndMs: Number(r.line_end_ms),
    }));
  }

  listCoverage(key: LessonKey, lensId: string, revision: string, stamp: string): MsRange[] {
    const rows = this.sqlite.db
      .prepare(
        `SELECT start_ms, end_ms FROM lens_coverage
         WHERE user_id = ? AND lesson_id = ? AND lens_id = ? AND revision = ? AND transcript_stamp = ?`,
      )
      .all(key.userId, key.lessonId, lensId, revision, stamp) as any[];
    return mergeRanges(rows.map((r) => ({ startMs: Number(r.start_ms), endMs: Number(r.end_ms) })));
  }

  /** Stores what one moment of a run brought in, so nothing is lost when the run stops half way. */
  saveItems(key: LessonKey, revisions: Map<string, string>, findings: LensFinding[], cards: LensCard[]): void {
    this.transaction(() => {
      this.insertFindings(key, revisions, findings);
      this.insertCards(key, cards);
    });
  }

  /** Marks a range as read, and drops what older instructions had found in it. */
  saveCoverage(key: LessonKey, done: MsRange & { lensId: string; revision: string; stamp: string }): void {
    const { userId, lessonId } = key;
    this.transaction(() => {
      this.sqlite.db
        .prepare(
          `DELETE FROM lens_findings
           WHERE user_id = ? AND lesson_id = ? AND lens_id = ? AND revision != ? AND start_ms >= ? AND start_ms < ?`,
        )
        .run(userId, lessonId, done.lensId, done.revision, done.startMs, done.endMs);
      this.sqlite.db
        .prepare(
          `INSERT INTO lens_coverage (user_id, lesson_id, lens_id, revision, transcript_stamp, start_ms, end_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(userId, lessonId, done.lensId, done.revision, done.stamp, done.startMs, done.endMs);
    });
  }

  private insertFindings({ userId, lessonId }: LessonKey, revisions: Map<string, string>, findings: LensFinding[]): void {
    const insert = this.sqlite.db.prepare(
      `INSERT INTO lens_findings
         (id, user_id, lesson_id, lens_id, revision, term_key, quote, kind, cefr, register,
          start_ms, end_ms, line_text, line_start_ms, line_end_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, lesson_id, lens_id, start_ms, end_ms) DO UPDATE SET
         id = excluded.id, revision = excluded.revision, term_key = excluded.term_key, quote = excluded.quote,
         kind = excluded.kind, cefr = excluded.cefr, register = excluded.register`,
    );
    for (const f of findings) {
      insert.run(
        f.id, userId, lessonId, f.lensId, revisions.get(f.lensId) || '', f.termKey, f.quote, f.kind, f.cefr, f.register,
        f.startMs, f.endMs, f.lineText, f.lineStartMs, f.lineEndMs,
      );
    }
  }

  /** Removes one mention, in every section an older version may have filed it under. */
  deleteFinding({ userId, lessonId }: LessonKey, findingId: string): boolean {
    const found = this.sqlite.db
      .prepare('SELECT term_key, start_ms FROM lens_findings WHERE id = ? AND user_id = ? AND lesson_id = ?')
      .get(findingId, userId, lessonId) as any;
    if (!found) return false;
    this.sqlite.db
      .prepare('DELETE FROM lens_findings WHERE user_id = ? AND lesson_id = ? AND term_key = ? AND start_ms = ?')
      .run(userId, lessonId, found.term_key, found.start_ms);
    return true;
  }

  /** Drops everything a lens found in a lesson so the learner can deliberately extract it again. */
  clearLens({ userId, lessonId }: LessonKey, lensId: string): void {
    this.transaction(() => {
      for (const table of ['lens_findings', 'lens_cards', 'lens_coverage']) {
        this.sqlite.db
          .prepare(`DELETE FROM ${table} WHERE user_id = ? AND lesson_id = ? AND lens_id = ?`)
          .run(userId, lessonId, lensId);
      }
    });
  }

  /** A replaced transcript invalidates every timing taken from the old one. */
  dropStaleResults({ userId, lessonId }: LessonKey, stamp: string): void {
    const stale = this.sqlite.db
      .prepare(
        'SELECT 1 FROM lens_coverage WHERE user_id = ? AND lesson_id = ? AND transcript_stamp != ? LIMIT 1',
      )
      .get(userId, lessonId, stamp);
    if (!stale) return;
    this.transaction(() => {
      for (const table of ['lens_findings', 'lens_coverage']) {
        this.sqlite.db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND lesson_id = ?`).run(userId, lessonId);
      }
    });
  }

  /* ---- Cards ---- */

  listCards({ userId, lessonId }: LessonKey, language: string): LensCard[] {
    const rows = this.sqlite.db
      .prepare('SELECT * FROM lens_cards WHERE user_id = ? AND lesson_id = ? AND language = ?')
      .all(userId, lessonId, language) as any[];
    return rows.map((r) => ({
      ...JSON.parse(r.card_json),
      lensId: r.lens_id,
      termKey: r.term_key,
      language: r.language,
    }));
  }

  saveCards(key: LessonKey, cards: LensCard[]): void {
    this.transaction(() => this.insertCards(key, cards));
  }

  private insertCards({ userId, lessonId }: LessonKey, cards: LensCard[]): void {
    const insert = this.sqlite.db.prepare(
      `INSERT INTO lens_cards (user_id, lesson_id, lens_id, term_key, language, card_json)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, lesson_id, lens_id, term_key, language) DO UPDATE SET card_json = excluded.card_json`,
    );
    for (const { lensId, termKey, language, ...body } of cards) {
      insert.run(userId, lessonId, lensId, termKey, language, JSON.stringify(body));
    }
  }

  /* ---- Known terms ---- */

  listKnownTerms(userId: string): string[] {
    const rows = this.sqlite.db
      .prepare('SELECT term_key FROM lens_known_terms WHERE user_id = ?')
      .all(userId) as any[];
    return rows.map((r) => r.term_key);
  }

  clearKnownTerms(userId: string): void {
    this.sqlite.db.prepare('DELETE FROM lens_known_terms WHERE user_id = ?').run(userId);
  }

  /** Custom lenses and edits to built-in ones. Results go with their lessons. */
  clearDefinitions(userId: string): void {
    this.sqlite.db.prepare('DELETE FROM lens_definitions WHERE user_id = ?').run(userId);
  }

  setKnownTerm(userId: string, termKey: string, known: boolean): void {
    if (known) {
      this.sqlite.db
        .prepare('INSERT OR IGNORE INTO lens_known_terms (user_id, term_key, created_at) VALUES (?, ?, ?)')
        .run(userId, termKey, new Date().toISOString());
    } else {
      this.sqlite.db.prepare('DELETE FROM lens_known_terms WHERE user_id = ? AND term_key = ?').run(userId, termKey);
    }
  }

  /* ---- Run history ---- */

  saveRun(userId: string, run: LensRunRecord): void {
    this.sqlite.db
      .prepare(
        `INSERT INTO lens_runs
           (id, user_id, lesson_id, lens_ids_json, language, start_ms, end_ms, status, total_chunks,
            done_chunks, failed_chunks, item_count, duration_ms, error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           status = excluded.status, done_chunks = excluded.done_chunks, failed_chunks = excluded.failed_chunks,
           item_count = excluded.item_count, duration_ms = excluded.duration_ms, error = excluded.error`,
      )
      .run(
        run.id, userId, run.lessonId, JSON.stringify(run.lensIds), run.language, run.startMs, run.endMs,
        run.status, run.totalChunks, run.doneChunks, run.failedChunks, run.itemCount, run.durationMs,
        run.error, run.createdAt,
      );
  }

  listRuns({ userId, lessonId }: LessonKey): LensRunRecord[] {
    const rows = this.sqlite.db
      .prepare('SELECT * FROM lens_runs WHERE user_id = ? AND lesson_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(userId, lessonId, RUN_HISTORY_LIMIT) as any[];
    return rows.map((r) => ({
      id: r.id,
      lessonId: r.lesson_id,
      lensIds: JSON.parse(r.lens_ids_json),
      language: r.language,
      startMs: Number(r.start_ms),
      endMs: Number(r.end_ms),
      status: r.status as LensRunStatus,
      totalChunks: Number(r.total_chunks),
      doneChunks: Number(r.done_chunks),
      failedChunks: Number(r.failed_chunks),
      itemCount: Number(r.item_count),
      durationMs: Number(r.duration_ms),
      error: r.error,
      createdAt: r.created_at,
    }));
  }

  /** Runs live in memory; anything still "running" after a restart was cut off. */
  markInterruptedRuns(): void {
    this.sqlite.db.prepare("UPDATE lens_runs SET status = 'interrupted' WHERE status = 'running'").run();
  }
}
