// Netlify Function: serves every /api/* request (see netlify.toml).
import { connectLambda, getStore } from '@netlify/blobs';
import { createBlobHandler } from '../../server/blob-handler.js';

if (!process.env.SESSION_SECRET) {
  console.warn('SESSION_SECRET is not set: using an insecure default. Set it in Site settings > Environment variables.');
}

export const handler = createBlobHandler({
  getStore(event) {
    connectLambda(event);
    return getStore({ name: 'ajaia-docs', consistency: 'strong' });
  },
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-secret',
  secureCookies: true,
});
