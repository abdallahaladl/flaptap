import { Injectable } from '@nestjs/common';
import { SqliteService } from '../../core/database/sqlite.service';

export type PhraseOrigin = 'miner' | 'builder';

export interface Phrase {
  /** Unique across both stores. */
  id: string;
  origin: PhraseOrigin;
  term: string;
  ipa: string;
  partOfSpeech: string;
  register: string;
  meaning: string;
  translation: string;
  example: string;
  /** The study guide or the expression to open. */
  parentId: string;
  parentTitle: string;
  createdAt: string;
}

export interface PhraseQuery {
  q?: string;
  origin?: string;
  limit?: unknown;
  offset?: unknown;
}

const PAGE_SIZE = 40;

/** Phrases live inside study guides (Phrase Miner) or on their own (Phrase Builder). This reads both as one list. */
const PHRASES_SQL = `
  SELECT 'miner:' || n.id || ':' || item.key AS id, 'miner' AS origin, n.user_id, item.key AS place,
         COALESCE(json_extract(item.value, '$.term'), '') AS term,
         COALESCE(json_extract(item.value, '$.ipa'), '') AS ipa,
         COALESCE(json_extract(item.value, '$.partOfSpeech'), '') AS part_of_speech,
         COALESCE(json_extract(item.value, '$.register'), '') AS register,
         COALESCE(json_extract(item.value, '$.meaning'), '') AS meaning,
         COALESCE(json_extract(item.value, '$.localizedMeaning'), '') AS translation,
         COALESCE(NULLIF(json_extract(item.value, '$.contextSentence'), ''), json_extract(item.value, '$.example'), '') AS example,
         n.id AS parent_id, n.title AS parent_title, n.created_at
  FROM american_extractor_notes n, json_each(n.items_json) item
  UNION ALL
  SELECT 'builder:' || b.id, 'builder', b.user_id, 0, b.expression, b.ipa, '', b.register, b.core_meaning, b.localized_meaning,
         COALESCE(json_extract(b.examples_json, '$[0].sentence'), ''),
         b.id, b.category_label, b.created_at
  FROM learning_library_items b`;

@Injectable()
export class PhrasesService {
  constructor(private readonly sqlite: SqliteService) {}

  list(userId: string, query: PhraseQuery = {}) {
    const where = ["user_id = ? AND term != ''"];
    const params: Array<string | number> = [userId];
    if (query.origin === 'miner' || query.origin === 'builder') {
      where.push('origin = ?');
      params.push(query.origin);
    }
    const search = String(query.q || '').trim().toLowerCase();
    if (search) {
      where.push(`instr(lower(term || ' ' || meaning || ' ' || translation || ' ' || example), ?) > 0`);
      params.push(search);
    }
    const from = `FROM (${PHRASES_SQL}) WHERE ${where.join(' AND ')}`;
    const limit = Math.max(1, Math.min(200, Math.round(Number(query.limit)) || PAGE_SIZE));
    const offset = Math.max(0, Math.round(Number(query.offset)) || 0);
    const rows = this.sqlite.db
      .prepare(`SELECT * ${from} ORDER BY created_at DESC, parent_id, place LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const total = Number(this.sqlite.db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...params)?.n) || 0;
    return { total, items: rows.map((row) => this.toPhrase(row)) };
  }

  private toPhrase(row: Record<string, any>): Phrase {
    return {
      id: String(row.id),
      origin: row.origin,
      term: String(row.term),
      ipa: String(row.ipa),
      partOfSpeech: String(row.part_of_speech),
      register: String(row.register),
      meaning: String(row.meaning),
      translation: String(row.translation),
      example: String(row.example),
      parentId: String(row.parent_id),
      parentTitle: String(row.parent_title),
      createdAt: String(row.created_at),
    };
  }
}
