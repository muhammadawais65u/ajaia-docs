// Bundles the Netlify Function's code and all its dependencies into a single
// ES module, so Netlify ships it without needing node_modules at runtime.
import { build } from 'esbuild';

await build({
  entryPoints: ['netlify/core.mjs'],
  outfile: 'netlify/build/core.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  logLevel: 'warning',
  // Bundled CommonJS packages (express, multer…) call require() for Node
  // built-ins; give them a real require inside the ES module.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});

console.log('Built netlify/build/core.mjs');
