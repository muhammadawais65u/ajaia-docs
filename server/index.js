import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { createApp } from './app.js';
import { openDb } from './db.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3001;
const DB_FILE = process.env.DB_FILE || join(root, 'data', 'ajaia.db');
const isProd = process.env.NODE_ENV === 'production';

if (isProd && !process.env.SESSION_SECRET) {
  console.warn('SESSION_SECRET is not set: using an insecure default.');
}

const db = openDb(DB_FILE);
const app = createApp({
  db,
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-secret',
  secureCookies: isProd,
});
app.set('trust proxy', 1);

// Serve the built frontend (npm run build) with a SPA fallback.
const dist = join(root, 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

app.listen(PORT, () => {
  console.log(`Ajaia Docs listening on http://localhost:${PORT} (db: ${DB_FILE})`);
});
