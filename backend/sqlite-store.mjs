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
    CREATE TABLE IF NOT EXISTS rel_users (
      id INTEGER PRIMARY KEY,
      prenom TEXT,
      telephone TEXT,
      pays TEXT,
      niveau TEXT,
      systeme_educatif TEXT,
      objectif TEXT,
      langue TEXT,
      formule TEXT,
      onboarded INTEGER DEFAULT 0,
      cree_le TEXT
    );
    CREATE TABLE IF NOT EXISTS rel_dossiers (
      id INTEGER PRIMARY KEY,
      utilisateur_id INTEGER NOT NULL,
      parent_id INTEGER,
      nom TEXT NOT NULL,
      type TEXT DEFAULT 'dossier'
    );
    CREATE INDEX IF NOT EXISTS idx_rel_dossiers_user ON rel_dossiers(utilisateur_id);
    CREATE TABLE IF NOT EXISTS rel_cours (
      id INTEGER PRIMARY KEY,
      utilisateur_id INTEGER NOT NULL,
      dossier_id INTEGER,
      titre TEXT NOT NULL,
      matiere_detectee TEXT,
      type_fichier TEXT,
      statut TEXT,
      nb_pages INTEGER DEFAULT 1,
      empreinte TEXT,
      cree_le TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_rel_cours_user ON rel_cours(utilisateur_id);
    CREATE TABLE IF NOT EXISTS rel_notions (
      id INTEGER PRIMARY KEY,
      cours_id INTEGER NOT NULL,
      titre TEXT NOT NULL,
      page_debut INTEGER DEFAULT 1,
      page_fin INTEGER DEFAULT 1,
      niveau INTEGER DEFAULT 1,
      resume TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_rel_notions_cours ON rel_notions(cours_id);
    CREATE TABLE IF NOT EXISTS rel_progression_notions (
      utilisateur_id INTEGER NOT NULL,
      notion_id INTEGER NOT NULL,
      maitrise REAL DEFAULT 0,
      stability REAL DEFAULT 0,
      difficulty REAL DEFAULT 5,
      retrievability REAL DEFAULT 0,
      prochaine_revision TEXT,
      fsrs_version TEXT,
      PRIMARY KEY (utilisateur_id, notion_id)
    );
    CREATE TABLE IF NOT EXISTS rel_epreuves (
      id INTEGER PRIMARY KEY,
      utilisateur_id INTEGER NOT NULL,
      cours_id INTEGER,
      titre TEXT NOT NULL,
      matiere TEXT,
      norme_code TEXT,
      cree_le TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_rel_epreuves_user ON rel_epreuves(utilisateur_id);
  `);
  dbInstance = db;
  return dbInstance;
}

function syncRelationalTables(db, data, keysToSync = null) {
  const shouldSync = k => !keysToSync || keysToSync.has(k);

  if (shouldSync('utilisateurs') && Array.isArray(data.utilisateurs)) {
    db.exec('DELETE FROM rel_users');
    const ins = db.prepare(`
      INSERT OR REPLACE INTO rel_users (id, prenom, telephone, pays, niveau, systeme_educatif, objectif, langue, formule, onboarded, cree_le)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const u of data.utilisateurs) {
      ins.run(
        Number(u.id),
        String(u.prenom || ''),
        String(u.telephone || ''),
        String(u.pays || ''),
        String(u.niveau || ''),
        String(u.systeme_educatif || ''),
        String(u.objectif || ''),
        String(u.langue || 'fr'),
        String(u.formule || 'gratuite'),
        u.onboarded ? 1 : 0,
        String(u.cree_le || '')
      );
    }
  }

  if (shouldSync('dossiers') && Array.isArray(data.dossiers)) {
    db.exec('DELETE FROM rel_dossiers');
    const ins = db.prepare('INSERT OR REPLACE INTO rel_dossiers (id, utilisateur_id, parent_id, nom, type) VALUES (?, ?, ?, ?, ?)');
    for (const d of data.dossiers) {
      ins.run(Number(d.id), Number(d.utilisateur_id || 1), d.parent_id != null ? Number(d.parent_id) : null, String(d.nom || ''), String(d.type || 'dossier'));
    }
  }

  if (shouldSync('cours') && Array.isArray(data.cours)) {
    db.exec('DELETE FROM rel_cours');
    const ins = db.prepare(`
      INSERT OR REPLACE INTO rel_cours (id, utilisateur_id, dossier_id, titre, matiere_detectee, type_fichier, statut, nb_pages, empreinte, cree_le)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const c of data.cours) {
      ins.run(
        Number(c.id),
        Number(c.utilisateur_id || 1),
        c.dossier_id != null ? Number(c.dossier_id) : null,
        String(c.titre || ''),
        String(c.matiere_detectee || ''),
        String(c.type_fichier || 'pdf'),
        String(c.statut || 'pret'),
        Number(c.nb_pages || 1),
        String(c.empreinte || ''),
        String(c.cree_le || '')
      );
    }
  }

  if (shouldSync('notions') && Array.isArray(data.notions)) {
    db.exec('DELETE FROM rel_notions');
    const ins = db.prepare('INSERT OR REPLACE INTO rel_notions (id, cours_id, titre, page_debut, page_fin, niveau, resume) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const n of data.notions) {
      ins.run(Number(n.id), Number(n.cours_id || 0), String(n.titre || ''), Number(n.page_debut || 1), Number(n.page_fin || 1), Number(n.niveau || 1), String(n.resume || '').slice(0, 600));
    }
  }

  if (shouldSync('progression_notions') && Array.isArray(data.progression_notions)) {
    db.exec('DELETE FROM rel_progression_notions');
    const ins = db.prepare(`
      INSERT OR REPLACE INTO rel_progression_notions (utilisateur_id, notion_id, maitrise, stability, difficulty, retrievability, prochaine_revision, fsrs_version)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const p of data.progression_notions) {
      ins.run(
        Number(p.utilisateur_id || 1),
        Number(p.notion_id || 0),
        Number(p.maitrise || 0),
        Number(p.stability || 0),
        Number(p.difficulty || 5),
        Number(p.retrievability || 0),
        String(p.prochaine_revision || ''),
        String(p.fsrs_version || '')
      );
    }
  }

  if (shouldSync('epreuves') && Array.isArray(data.epreuves)) {
    db.exec('DELETE FROM rel_epreuves');
    const ins = db.prepare('INSERT OR REPLACE INTO rel_epreuves (id, utilisateur_id, cours_id, titre, matiere, norme_code, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const e of data.epreuves) {
      ins.run(Number(e.id), Number(e.utilisateur_id || 1), e.cours_id != null ? Number(e.cours_id) : null, String(e.titre || ''), String(e.matiere || ''), String(e.norme_code || ''), String(e.cree_le || ''));
    }
  }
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
    const changedKeys = new Set();
    for (const [k, v] of Object.entries(data || {})) {
      const serialized = JSON.stringify(v);
      if (savedKeySnapshots.get(k) === serialized) continue;
      upsert.run(k, serialized, now);
      savedKeySnapshots.set(k, serialized);
      changedKeys.add(k);
    }
    if (changedKeys.size > 0) {
      syncRelationalTables(db, data, changedKeys);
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
      const relCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM rel_users').get();
      if ((relCountRow?.cnt || 0) === 0) {
        db.exec('BEGIN');
        try {
          syncRelationalTables(db, assembled, null);
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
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

export function queryUserCoursesRelational(userId) {
  const db = getDb();
  return db.prepare(`
    SELECT c.id, c.utilisateur_id, c.dossier_id, d.nom AS dossier_nom, c.titre, c.matiere_detectee,
           c.type_fichier, c.statut, c.nb_pages, c.empreinte, c.cree_le
    FROM rel_cours c
    LEFT JOIN rel_dossiers d ON d.id = c.dossier_id
    WHERE c.utilisateur_id = ?
    ORDER BY c.id DESC
  `).all(Number(userId));
}

export function getSqliteStats() {
  const db = getDb();
  const kvCount = db.prepare('SELECT COUNT(*) AS cnt FROM kv_state').get()?.cnt || 0;
  const ftsCount = db.prepare('SELECT COUNT(*) AS cnt FROM chunks_fts').get()?.cnt || 0;
  const embCount = db.prepare('SELECT COUNT(*) AS cnt FROM chunk_embeddings').get()?.cnt || 0;
  const relUsers = db.prepare('SELECT COUNT(*) AS cnt FROM rel_users').get()?.cnt || 0;
  const relCours = db.prepare('SELECT COUNT(*) AS cnt FROM rel_cours').get()?.cnt || 0;
  const relNotions = db.prepare('SELECT COUNT(*) AS cnt FROM rel_notions').get()?.cnt || 0;
  const relProgression = db.prepare('SELECT COUNT(*) AS cnt FROM rel_progression_notions').get()?.cnt || 0;
  return {
    storage_engine: 'sqlite_relational_fts5_wal',
    sqlite_path: SQLITE_DB_PATH,
    kv_keys: kvCount,
    fts_chunks: ftsCount,
    embedded_chunks: embCount,
    rel_users: relUsers,
    rel_cours: relCours,
    rel_notions: relNotions,
    rel_progression: relProgression
  };
}
