// Netlify Function entry: serves every /api/* request.
// The real code is pre-bundled into ../build/core.mjs by `npm run build`
// (see scripts/build-function.mjs for why).
import { createNetlifyHandler } from '../build/core.mjs';

export default createNetlifyHandler();

export const config = { path: '/api/*' };
