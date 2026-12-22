// Serverless adapter (used by the Netlify Function).
//
// Functions have no persistent disk, so the whole SQLite file lives in a
// key-value blob store. Each request:
//   1. downloads the database file (with its ETag) into /tmp,
//   2. runs the normal Express app against it,
//   3. if the request changed the data, uploads the file again, but only if
//      nobody else wrote in the meantime (conditional write on the ETag).
// If another request won the race, we start over from the newer file, so
// concurrent writes are never lost. Fine at demo scale; a real deployment
// would use a database server instead (see ARCHITECTURE.md).
import serverless from 'serverless-http';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createApp } from './app.js';
import { openDb } from './db.js';

export const DB_KEY = 'ajaia.db';
const MAX_ATTEMPTS = 5;
const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * @param {object} opts
 * @param {() => { getWithMetadata: Function, set: Function }} opts.getStore
 *   Returns the blob store. Called per request (Netlify needs the event first).
 */
export function createBlobHandler({ getStore, sessionSecret, secureCookies = true }) {
  return async (event, context) => {
    const store = getStore(event);

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const existing = await store.getWithMetadata(DB_KEY, { type: 'arrayBuffer' });
      const before = existing ? Buffer.from(existing.data) : null;

      const file = join(tmpdir(), `ajaia-${randomUUID()}.db`);
      if (before) writeFileSync(file, before);

      let response;
      let after;
      try {
        const db = openDb(file, { journalMode: 'DELETE' });
        try {
          const app = createApp({ db, sessionSecret, secureCookies });
          app.set('trust proxy', 1);
          const handler = serverless(app, {
            // Requests arrive as /api/... (via the redirect) or as the raw
            // function path; the Express app expects /api/...
            request(req) {
              req.url = req.url.replace(/^\/\.netlify\/functions\/api/, '/api');
            },
          });
          response = await handler(event, context);
        } finally {
          db.close();
        }
        after = readFileSync(file);
      } finally {
        rmSync(file, { force: true });
      }

      const unchanged = before && before.equals(after);
      if (READ_ONLY.has(event.httpMethod) && before) return response;
      if (unchanged) return response;

      const result = before
        ? await store.set(DB_KEY, after, { onlyIfMatch: existing.etag })
        : await store.set(DB_KEY, after, { onlyIfNew: true });
      if (result.modified) return response;
      // Someone else saved first: replay this request against their version.
    }

    return {
      statusCode: 503,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ error: 'The server is busy. Please try again.' }),
    };
  };
}
