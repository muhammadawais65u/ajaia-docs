import { describe, it, expect, beforeEach } from 'vitest';
import { createBlobHandler, DB_KEY } from '../server/blob-handler.js';

// In-memory stand-in for Netlify Blobs with the same conditional-write
// semantics (ETags, onlyIfMatch / onlyIfNew). The small delay lets
// concurrent requests interleave, as they would on real infrastructure.
function fakeStore() {
  const data = new Map();
  let n = 0;
  const tick = () => new Promise((r) => setTimeout(r, 5));
  return {
    writes: 0,
    async getWithMetadata(key) {
      await tick();
      const entry = data.get(key);
      return entry ? { data: entry.bytes.buffer.slice(entry.bytes.byteOffset, entry.bytes.byteOffset + entry.bytes.length), etag: entry.etag } : null;
    },
    async set(key, bytes, opts = {}) {
      await tick();
      const entry = data.get(key);
      if (opts.onlyIfNew && entry) return { modified: false };
      if (opts.onlyIfMatch && entry?.etag !== opts.onlyIfMatch) return { modified: false };
      const etag = `"${++n}"`;
      data.set(key, { bytes: Buffer.from(bytes), etag });
      this.writes++;
      return { modified: true, etag };
    },
    has: (key) => data.has(key),
  };
}

let store;
let handler;

beforeEach(() => {
  store = fakeStore();
  handler = createBlobHandler({ getStore: () => store, sessionSecret: 'test', secureCookies: false });
});

// Build a Lambda-style event the way Netlify sends it after the redirect.
function event(method, path, { body, cookie } = {}) {
  return {
    httpMethod: method,
    path: `/.netlify/functions/api${path.replace(/^\/api/, '')}`,
    headers: {
      host: 'example.netlify.app',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
    },
    multiValueHeaders: {},
    queryStringParameters: {},
    body: body ? JSON.stringify(body) : null,
    isBase64Encoded: false,
  };
}

async function call(method, path, opts) {
  const res = await handler(event(method, path, opts), {});
  return { ...res, json: res.body ? JSON.parse(res.body) : null };
}

async function login(email) {
  const res = await call('POST', '/api/session', { body: { email } });
  expect(res.statusCode).toBe(200);
  const setCookie = res.multiValueHeaders?.['set-cookie']?.[0] ?? res.headers['set-cookie'];
  return String(setCookie).split(';')[0];
}

describe('Netlify blob-backed handler', () => {
  it('persists documents and sharing across requests (each request gets a fresh process)', async () => {
    const alice = await login('alice@ajaia.test');
    const created = await call('POST', '/api/documents', { cookie: alice, body: { title: 'Plan' } });
    expect(created.statusCode).toBe(201);
    expect(store.has(DB_KEY)).toBe(true);

    await call('POST', `/api/documents/${created.json.id}/shares`, {
      cookie: alice, body: { email: 'bob@ajaia.test', role: 'viewer' },
    });

    const bob = await login('bob@ajaia.test');
    const list = await call('GET', '/api/documents', { cookie: bob });
    expect(list.json.shared).toEqual([expect.objectContaining({ title: 'Plan', role: 'viewer' })]);
  });

  it('does not rewrite the blob for reads or sign-ins', async () => {
    const alice = await login('alice@ajaia.test');
    await call('POST', '/api/documents', { cookie: alice, body: {} });
    const writes = store.writes;
    await call('GET', '/api/documents', { cookie: alice });
    await login('bob@ajaia.test');
    expect(store.writes).toBe(writes);
  });

  it('keeps both writes when two requests save at the same time', async () => {
    const alice = await login('alice@ajaia.test');
    await call('POST', '/api/documents', { cookie: alice, body: { title: 'seed' } });
    await Promise.all(
      ['A', 'B', 'C', 'D'].map((t) => call('POST', '/api/documents', { cookie: alice, body: { title: t } })),
    );
    const list = await call('GET', '/api/documents', { cookie: alice });
    expect(list.json.owned.map((d) => d.title).sort()).toEqual(['A', 'B', 'C', 'D', 'seed']);
  });

  it('returns API errors unchanged', async () => {
    const res = await call('GET', '/api/documents');
    expect(res.statusCode).toBe(401);
  });
});

describe('Netlify modern-function wrapper (Request -> event -> Response)', () => {
  it('handles sign-in cookies, JSON and multipart uploads end to end', async () => {
    const { toEvent, toResponse } = await import('../netlify/functions/api.mjs');
    const base = 'https://example.netlify.app';
    const send = async (req) => toResponse(await handler(await toEvent(req), {}));

    const login = await send(new Request(`${base}/api/session`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'alice@ajaia.test' }),
    }));
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    expect(cookie).toMatch(/^uid=/);

    const form = new FormData();
    form.append('file', new Blob(['# Hello\n\n- one\n- two\n']), 'hello.md');
    const imported = await send(new Request(`${base}/api/import`, { method: 'POST', headers: { cookie }, body: form }));
    expect(imported.status).toBe(201);
    const doc = await imported.json();
    expect(doc.title).toBe('hello');
    expect(doc.content).toContain('<h1>Hello</h1>');

    const list = await send(new Request(`${base}/api/documents`, { headers: { cookie } }));
    expect((await list.json()).owned.map((d) => d.title)).toEqual(['hello']);

    const removed = await send(new Request(`${base}/api/documents/${doc.id}`, { method: 'DELETE', headers: { cookie } }));
    expect(removed.status).toBe(204);
  });
});
