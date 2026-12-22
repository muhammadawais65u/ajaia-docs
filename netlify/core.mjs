// Everything the Netlify Function needs, bundled into one file at build time
// by scripts/build-function.mjs (output: netlify/build/core.mjs).
//
// Why pre-bundle: Netlify copies node_modules as-is for modern functions, and
// its Node runtime cannot `require()` ES-module-only packages (sanitize-html
// requires htmlparser2, which is ESM-only). A single esbuild bundle has no
// such requires left.
//
// The modern function format also configures Netlify Blobs automatically,
// including the strong-consistency reads we rely on.
import { getStore } from '@netlify/blobs';
import { createBlobHandler } from '../server/blob-handler.js';

if (!process.env.SESSION_SECRET) {
  console.warn('SESSION_SECRET is not set: using an insecure default. Set it in Site configuration > Environment variables.');
}

export function createNetlifyHandler({ store, sessionSecret, secureCookies = true } = {}) {
  const handle = createBlobHandler({
    getStore: store ? () => store : () => getStore({ name: 'ajaia-docs', consistency: 'strong' }),
    sessionSecret: sessionSecret ?? (process.env.SESSION_SECRET || 'dev-only-secret'),
    secureCookies,
  });
  return async (req, context) => toResponse(await handle(await toEvent(req), context));
}

// Web Request -> Lambda-style event (what serverless-http understands).
export async function toEvent(req) {
  const url = new URL(req.url);
  const body = req.method === 'GET' || req.method === 'HEAD' ? null : Buffer.from(await req.arrayBuffer());
  return {
    httpMethod: req.method,
    path: url.pathname,
    headers: Object.fromEntries(req.headers),
    multiValueHeaders: {},
    queryStringParameters: Object.fromEntries(url.searchParams),
    body: body && body.length ? body.toString('base64') : null,
    isBase64Encoded: Boolean(body && body.length),
  };
}

// Lambda-style result -> Web Response.
export function toResponse(result) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(result.headers ?? {})) headers.set(k, String(v));
  for (const [k, values] of Object.entries(result.multiValueHeaders ?? {})) {
    headers.delete(k);
    for (const v of values) headers.append(k, String(v));
  }
  const status = result.statusCode ?? 200;
  const body = status === 204 || status === 304 || !result.body
    ? null
    : result.isBase64Encoded ? Buffer.from(result.body, 'base64') : result.body;
  return new Response(body, { status, headers });
}
