import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const SQLITE_DB_PATH = path.join(ROOT_DIR, 'donnees.sqlite');

let dbInstance = null;
const savedKeySnapshots = new Map();

const FTS_STOPWORDS = new Set([
  'dans', 'avec', 'pour', 'sans', 'sous', 'vers', 'chez', 'entre', 'cette', 'cela',
  'sont', 'etre', 'avoir', 'faire', 'plus', 'moins', 'tout', 'tous', 'toute', 'comme',
  'donc', 'alors', 'mais', 'elle', 'elles', 'leur', 'leurs', 'nous', 'vous', 'quoi',
  'comment', 'pourquoi', 'quand', 'quel', 'quelle', 'quels', 'quelles', 'est', 'une',
  'des', 'les', 'aux', 'par', 'sur', 'qui', 'que', 'pas', 'peux', 'peut', 'explique',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'what', 'how',
  'why', 'explain', 'between', 'about'
]);

function getDb() {
  if (dbInstance) return dbInstance;
  const db = new DatabaseSync(SQLITE_DB_PATH);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA temp_store = MEMORY;
    CREATE TABLE IF NOT EXISTS kv_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
      cours_id UNINDEXED,
      notion_id UNINDEXED,
      page UNINDEXED,
      texte,
      tokenize='unicode61 remove_diacritics 2'
    );
    CREATE TABLE IF NOT EXISTS chunk_embeddings (
      cours_id INTEGER NOT NULL,
      chunk_idx INTEGER NOT NULL,
      page INTEGER NOT NULL,
      content_hash TEXT NOT NULL,
      dim INTEGER NOT NULL,
      vector TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (cours_id, chunk_idx)
    );
  `);
  dbInstance = db;
  return dbInstance;
}

function buildInitialChunksForCourse(cours, allMorceaux = []) {
  const courseMorceaux = (allMorceaux || []).filter(m => Number(m.cours_id) === Number(cours.id));
  if (courseMorceaux.length > 0) {
    return courseMorceaux.map(m => ({
      cours_id: cours.id,
      notion_id: m.notion_id ?? null,
      page: m.page ?? 1,
      texte: m.texte || ''
    }));
  }
  return (cours.pages || []).map(p => ({
    cours_id: cours.id,
    notion_id: null,
    page: p.page ?? 1,
    texte: p.text || ''
  }));
}

export function reindexCourseChunksFTS5(coursId, chunks = []) {
  const db = getDb();
  const delStmt = db.prepare('DELETE FROM chunks_fts WHERE cours_id = ?');
  const insStmt = db.prepare('INSERT INTO chunks_fts (cours_id, notion_id, page, texte) VALUES (?, ?, ?, ?)');

  db.exec('BEGIN');
  try {
    delStmt.run(String(coursId));
    for (const ch of chunks) {
      const txt = String(ch.texte ?? ch.text ?? '').trim();
      if (!txt) continue;
      insStmt.run(
        String(coursId),
        ch.notion_id != null ? String(ch.notion_id) : '',
        String(ch.page ?? 1),
        txt
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function searchChunksFTS5(coursId, query, limit = 6) {
  const db = getDb();
  const rawTokens = String(query || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(w => w.length >= 3 && !FTS_STOPWORDS.has(w));

  const uniqueTokens = [...new Set(rawTokens)].slice(0, 10);
  if (uniqueTokens.length === 0) return [];

  const matchExpr = uniqueTokens.map(t => `"${t}"*`).join(' OR ');
  try {
    const stmt = db.prepare(`
      SELECT
        CAST(cours_id AS INTEGER) AS cours_id,
        CASE WHEN notion_id = '' THEN NULL ELSE CAST(notion_id AS INTEGER) END AS notion_id,
        CAST(page AS INTEGER) AS page,
        texte
      FROM chunks_fts
      WHERE cours_id = ? AND chunks_fts MATCH ?
      ORDER BY bm25(chunks_fts)
      LIMIT ?
    `);
    return stmt.all(String(coursId), matchExpr, Number(limit) || 6);
  } catch {
    return [];
  }
}

export function saveStoreToSqlite(data) {
  const db = getDb();
  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO kv_state (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at
  `);

  db.exec('BEGIN');
  try {
    for (const [k, v] of Object.entries(data || {})) {
      const serialized = JSON.stringify(v);
      if (savedKeySnapshots.get(k) === serialized) continue;
      upsert.run(k, serialized, now);
      savedKeySnapshots.set(k, serialized);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function loadStoreFromSqlite(jsonFallbackPath, createInitialStateFn) {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM kv_state').all();

  if (rows.length > 0) {
    const assembled = {};
    for (const row of rows) {
      try {
        assembled[row.key] = JSON.parse(row.value);
        savedKeySnapshots.set(row.key, row.value);
      } catch {
        // Ignore corrupted row cleanly
      }
    }
    if (assembled && assembled.seq && Array.isArray(assembled.utilisateurs)) {
      const ftsCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM chunks_fts').get();
      if ((ftsCountRow?.cnt || 0) === 0 && Array.isArray(assembled.cours)) {
        for (const c of assembled.cours) {
          reindexCourseChunksFTS5(c.id, buildInitialChunksForCourse(c, assembled.morceaux));
        }
      }
      return assembled;
    }
  }

  let initialData = null;
  if (jsonFallbackPath && fs.existsSync(jsonFallbackPath)) {
    try {
      initialData = JSON.parse(fs.readFileSync(jsonFallbackPath, 'utf8'));
    } catch {
      initialData = null;
    }
  }
  if (!initialData) {
    initialData = createInitialStateFn();
  }

  saveStoreToSqlite(initialData);
  if (Array.isArray(initialData.cours)) {
    for (const c of initialData.cours) {
      reindexCourseChunksFTS5(c.id, buildInitialChunksForCourse(c, initialData.morceaux));
    }
  }
  return initialData;
}

export function saveCourseChunkEmbeddings(coursId, entries = []) {
  const db = getDb();
  const cId = Number(coursId);
  const now = new Date().toISOString();
  const delStmt = db.prepare('DELETE FROM chunk_embeddings WHERE cours_id = ?');
  const insStmt = db.prepare(`
    INSERT INTO chunk_embeddings (cours_id, chunk_idx, page, content_hash, dim, vector, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cours_id, chunk_idx) DO UPDATE SET
      page = excluded.page,
      content_hash = excluded.content_hash,
      dim = excluded.dim,
      vector = excluded.vector,
      updated_at = excluded.updated_at
  `);

  db.exec('BEGIN');
  try {
    delStmt.run(cId);
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i];
      if (!Array.isArray(e?.vector) || e.vector.length === 0) continue;
      insStmt.run(
        cId,
        Number(e.chunk_idx ?? i),
        Number(e.page ?? 1),
        String(e.content_hash || ''),
        e.vector.length,
        JSON.stringify(e.vector),
        now
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getCourseChunkEmbeddings(coursId) {
  const db = getDb();
  const rows = db.prepare(
    'SELECT chunk_idx, page, content_hash, dim, vector FROM chunk_embeddings WHERE cours_id = ? ORDER BY chunk_idx ASC'
  ).all(Number(coursId));
  return rows.map(r => {
    let vec = [];
    try {
      vec = JSON.parse(r.vector);
    } catch {
      vec = [];
    }
    return {
      chunk_idx: r.chunk_idx,
      page: r.page,
      content_hash: r.content_hash,
      dim: r.dim,
      vector: vec
    };
  }).filter(r => r.vector.length > 0);
}

export function deleteCourseChunkEmbeddings(coursId) {
  const db = getDb();
  db.prepare('DELETE FROM chunk_embeddings WHERE cours_id = ?').run(Number(coursId));
}

export function getSqliteStats() {
  const db = getDb();
  const kvCount = db.prepare('SELECT COUNT(*) AS cnt FROM kv_state').get()?.cnt || 0;
  const ftsCount = db.prepare('SELECT COUNT(*) AS cnt FROM chunks_fts').get()?.cnt || 0;
  const embCount = db.prepare('SELECT COUNT(*) AS cnt FROM chunk_embeddings').get()?.cnt || 0;
  return { sqlite_path: SQLITE_DB_PATH, kv_keys: kvCount, fts_chunks: ftsCount, embedded_chunks: embCount };
}
