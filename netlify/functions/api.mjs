// Netlify Function (modern format): serves every /api/* request.
// The modern format configures Netlify Blobs automatically, including the
// strong-consistency reads we rely on (read-your-own-writes after a save).
import { getStore } from '@netlify/blobs';
import { createBlobHandler } from '../../server/blob-handler.js';

if (!process.env.SESSION_SECRET) {
  console.warn('SESSION_SECRET is not set: using an insecure default. Set it in Site configuration > Environment variables.');
}

const handle = createBlobHandler({
  getStore: () => getStore({ name: 'ajaia-docs', consistency: 'strong' }),
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-secret',
  secureCookies: true,
});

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

export default async (req, context) => toResponse(await handle(await toEvent(req), context));

export const config = { path: '/api/*' };
