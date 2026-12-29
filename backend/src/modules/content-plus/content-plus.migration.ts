import { SqliteService } from '../../core/database/sqlite.service';
import { VocabularyService } from '../vocabulary/vocabulary.service';

const REVIEW_KIND_LABELS: Record<string, string> = {
  idiom: 'Idiom',
  phrasal_verb: 'Phrasal verb',
  expression: 'Expression',
  slang: 'Slang',
  word: 'Word',
  sentence: 'Sentence',
};

/**
 * Moves what Study Radar stored into the Content Plus model. Runs on every start and only
 * finds work once: progress rows that exist are never overwritten, so an unchecked or reset
 * video stays that way, and the Study Bank table is gone after its rows are in Vocabulary.
 */
export function migrateStudyRadar(sqlite: SqliteService, vocabulary: VocabularyService): void {
  const { db } = sqlite;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `INSERT INTO video_progress (
         user_id, video_key, video_id, done, done_source, done_at, notes, lesson_id, last_watched_at, updated_at
       )
       SELECT user_id, video_key, MAX(video_id), MAX(status = 'done'),
              CASE WHEN MAX(status = 'done') THEN 'legacy' ELSE '' END,
              COALESCE(MAX(CASE WHEN status = 'done' THEN COALESCE(NULLIF(last_practiced_at, ''), updated_at) END), ''),
              COALESCE(GROUP_CONCAT(NULLIF(notes, ''), char(10) || char(10)), ''), MAX(linked_lesson_id), MAX(last_practiced_at), ?
       FROM channel_videos
       WHERE status = 'done' OR notes != '' OR linked_lesson_id != ''
       GROUP BY user_id, video_key
       ON CONFLICT(user_id, video_key) DO NOTHING`,
    ).run(new Date().toISOString());

    // Study Radar made up a date in the last 1,000 minutes when it had none. Real dates have whole seconds.
    db.exec(
      `UPDATE channel_videos SET published_at = ''
       WHERE published_at GLOB '*.[0-9][0-9][0-9]Z' AND published_at NOT LIKE '%.000Z'
         AND julianday(created_at) - julianday(published_at) BETWEEN -0.01 AND 0.71`,
    );

    if (db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'channel_review_items'`).get()) {
      moveStudyBank(sqlite, vocabulary);
      db.exec('DROP TABLE channel_review_items');
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function moveStudyBank(sqlite: SqliteService, vocabulary: VocabularyService): void {
  const rows = sqlite.db
    .prepare(
      `SELECT r.*, v.video_id AS youtube_id, v.title AS video_title
       FROM channel_review_items r LEFT JOIN channel_videos v ON v.id = r.video_id
       ORDER BY r.created_at ASC`,
    )
    .all() as Array<Record<string, any>>;
  const keepReview = sqlite.db.prepare(
    `UPDATE vocabulary_items SET mastery_level = MAX(mastery_level, ?),
            next_review_at = COALESCE(NULLIF(?, ''), next_review_at)
     WHERE id = ?`,
  );
  for (const row of rows) {
    const term = String(row.text || '').trim();
    if (!term) continue;
    const meaning = String(row.meaning || row.translation || '').trim() || term;
    const item = vocabulary.save(
      {
        term,
        definition: [meaning, String(row.user_note || '').trim()].filter(Boolean).join(' — '),
        translation: String(row.translation || ''),
        ipa: String(row.ipa || ''),
        partOfSpeech: REVIEW_KIND_LABELS[row.kind] || 'Expression',
        contextSentence: String(row.context_sentence || ''),
        videoId: String(row.youtube_id || ''),
        lessonTitle: String(row.video_title || ''),
        timestampSec: Number(row.start_sec) || 0,
      },
      { userId: String(row.user_id) },
    );
    keepReview.run(Math.min(4, Number(row.mastery_level) || 0), String(row.next_review_at || ''), item.id);
  }
}
