// Adaptateur de stockage découplé (SQLite relationnel + FTS5 + WAL en local, prêt pour bascule PostgreSQL via DATABASE_URL)
import path from 'node:path';
import { ROOT_DIR, getSqliteStats, queryUserCoursesRelational } from './db.mjs';

export function getStorageEngineInfo() {
  const pgUrl = (process.env.DATABASE_URL || '').trim();
  const stats = getSqliteStats();
  if (pgUrl.startsWith('postgres://') || pgUrl.startsWith('postgresql://')) {
    return {
      engine: 'postgresql_configured',
      schema_sql: path.join(ROOT_DIR, 'database', 'schema.sql'),
      local_fallback_stats: stats
    };
  }
  return {
    engine: stats.storage_engine || 'sqlite_relational_fts5_wal',
    schema_sql: path.join(ROOT_DIR, 'database', 'schema.sql'),
    stats
  };
}

export function listCoursesForUser(userId) {
  return queryUserCoursesRelational(userId);
}
