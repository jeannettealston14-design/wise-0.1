import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import fs from 'node:fs';
import path from 'node:path';

const port = Number(process.env.PG_PORT || 5432);
const host = process.env.PG_HOST || '127.0.0.1';
const dataDir = process.env.PG_DATA_DIR || path.resolve(process.cwd(), '../../data/pglite');

if (dataDir !== 'memory://') {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = await PGlite.create({
  dataDir: dataDir === 'memory://' ? undefined : dataDir,
  extensions: {
    vector,
    citext,
    pgcrypto,
  },
});

const server = new PGLiteSocketServer({
  db,
  port,
  host,
});

await server.start();
console.log(`PGlite PostgreSQL server listening on ${host}:${port} (dataDir=${dataDir})`);

const shutdown = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
