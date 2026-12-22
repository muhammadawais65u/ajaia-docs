// Persistence layer: a single SQLite file via Node's built-in `node:sqlite`
// (no native build step, nothing for reviewers to install or pay for).
// Loaded at runtime rather than with `import`: some bundlers (Netlify's)
// rewrite `node:sqlite` to `sqlite`, which does not exist. node:sqlite has
// no un-prefixed name, so it must be requested exactly like this.
const sqlite = process.getBuiltinModule?.('node:sqlite');
if (!sqlite) {
  throw new Error(`node:sqlite is not available in Node ${process.version}. Use Node 22.13 or later.`);
}
const { DatabaseSync } = sqlite;
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const SEED_USERS = [
  { id: 'u_alice', email: 'alice@ajaia.test', name: 'Alice Chen' },
  { id: 'u_bob', email: 'bob@ajaia.test', name: 'Bob Okafor' },
  { id: 'u_carol', email: 'carol@ajaia.test', name: 'Carol Diaz' },
];

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id    TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS documents (
    id         TEXT PRIMARY KEY,
    owner_id   TEXT NOT NULL REFERENCES users(id),
    title      TEXT NOT NULL,
    content    TEXT NOT NULL DEFAULT '',
    version    INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_id);

  CREATE TABLE IF NOT EXISTS shares (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id),
    role        TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
    created_at  TEXT NOT NULL,
    PRIMARY KEY (document_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_shares_user ON shares(user_id);
`;

// journalMode: WAL for the long-running server; DELETE when the file is
// shipped around as a single blob (Netlify), so all data is in one file.
export function openDb(file = ':memory:', { journalMode = 'WAL' } = {}) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA foreign_keys = ON; PRAGMA journal_mode = ${journalMode === 'DELETE' ? 'DELETE' : 'WAL'};`);
  db.exec(SCHEMA);
  const insert = db.prepare('INSERT OR IGNORE INTO users (id, email, name) VALUES (?, ?, ?)');
  for (const u of SEED_USERS) insert.run(u.id, u.email, u.name);
  return db;
}
