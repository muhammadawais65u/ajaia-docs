# Ajaia Docs

A lightweight collaborative document editor: create and format documents, import files, and share them with other people as editors or viewers.

**Live demo:** https://idyllic-kringle-d1c5d3.netlify.app

## Demo accounts

Sign-in is mocked: pick an account on the sign-in screen (no password).

| User | Email |
|---|---|
| Alice Chen | alice@ajaia.test |
| Bob Okafor | bob@ajaia.test |
| Carol Diaz | carol@ajaia.test |

**Try sharing in 1 minute:** sign in as Alice, create a document, click **Share**, add `bob@ajaia.test` (Can edit) and `carol@ajaia.test` (Can view). Then open a private/incognito window, sign in as Bob: the doc appears under **Shared with me** and is editable. Sign in as Carol: it is read-only. Edits saved by one user appear in another user's open tab within about 5 seconds.

## What works

- **Documents:** create, rename (click the title), edit, autosave (about 0.8 s after you stop typing), reopen, delete (owner only).
- **Rich text:** bold, italic, underline, strikethrough, Heading 1/2/3, bulleted and numbered lists, quotes, tables (add/remove rows and columns, header row, merge/split cells, resizable columns), undo/redo. Markdown shortcuts work too (`# `, `- `, `1. `, `**bold**`).
- **File upload:** `.txt`, `.md` and `.docx` up to 4 MB.
  - *Upload a file* on the home page turns the file into a new document (formatting from Markdown and Word headings, lists and bold/italic is kept).
  - *Insert from file…* in the editor toolbar inserts a file's content at the cursor of the current document.
- **Sharing:** every document has one owner. The owner can share by email as **Can edit** or **Can view**, change the role, or remove access. The home page separates **My documents** from **Shared with me**, with owner and role shown.
- **Persistence:** SQLite. Content is stored as sanitized HTML, so formatting survives reloads.
- **Safety nets:** server-side HTML sanitizing on every write, input validation with clear error messages, documents you cannot access return 404 (their existence is not leaked), and save conflicts are detected (see below).

## Run locally

Requires **Node.js 22.13 or later** (uses the built-in `node:sqlite`; no native modules to compile).

```bash
npm install
npm run build      # builds the React frontend into dist/
npm start          # serves app + API on http://localhost:3001
```

For development with hot reload:

```bash
npm run dev        # API on :3001, Vite dev server on http://localhost:5173
```

Run the tests:

```bash
npm test
```

Configuration (all optional):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | HTTP port |
| `DB_FILE` | `./data/ajaia.db` | SQLite file location (created automatically) |
| `SESSION_SECRET` | dev value | Signs the session cookie; set it in production |

Sample files to try the upload with are in [`samples/`](samples/).

## Tests

`npm test` runs 23 tests (Vitest + Supertest, in-memory database).

`test/api.test.js` covers:

- auth: unauthenticated requests, unknown users, forged cookies
- create → rename → save → reopen keeps formatting; tables survive sanitizing; XSS payloads are stripped; title validation
- a stale save gets `409` instead of overwriting newer work
- access control: hidden from non-shared users, owned vs shared listing, editor can save but not share/delete, viewer is read-only, revoking access
- file import: Markdown (including tables) and text conversion, unsupported/empty file errors

`test/blob-handler.test.js` runs the Netlify handler against a fake blob store: data and sharing persist across requests, reads cause no writes, and four simultaneous saves all survive.

## Deployment (Netlify, free tier)

Configured by [`netlify.toml`](netlify.toml):

- The React app is built (`npm run build`) and served from `dist/`.
- Every `/api/*` request goes to one Netlify Function ([`netlify/functions/api.mjs`](netlify/functions/api.mjs)), which runs the same Express app.
- Functions have no disk, so the SQLite file is stored in **Netlify Blobs** (free, built in, no setup). Each request downloads the file, runs, and if data changed uploads it again with a conditional write, retrying if another request saved first ([`server/blob-handler.js`](server/blob-handler.js), tested in `test/blob-handler.test.js`). Data survives redeploys.

To deploy your own copy:

1. In Netlify: **Add new site → Import an existing project → GitHub**, pick this repo. The build settings are read from `netlify.toml`.
2. In **Site configuration → Environment variables**, add `SESSION_SECRET` with a long random value, then redeploy.

Uploads are limited to 4 MB because Netlify Functions accept requests up to 6 MB (files are base64-encoded in transit).

**Known limitation:** downloading and re-uploading the whole database per request is fine for a demo with a handful of users, not for real traffic. For production, swap SQLite for a hosted Postgres (e.g. Netlify DB / Neon); the data layer is `server/db.js` plus the queries in `server/app.js`.

For running it as a normal long-lived server (`npm start`), any Node host works; set `DB_FILE` to a persistent disk.

## Project layout

```
server/
  index.js     start-up for local / long-running server: serves API and built frontend
  blob-handler.js  serverless adapter: SQLite file kept in Netlify Blobs
  app.js       Express API: auth, documents, sharing, upload, error handling
  content.js   HTML sanitizer and .txt / .md / .docx importers
  db.js        SQLite schema and seeded demo users
client/src/
  App.jsx          session + hash routing
  DocList.jsx      home: new/upload, search, My documents / Shared with me cards
  Editor.jsx       TipTap editor, toolbar, autosave, conflict handling, live refresh
  ShareDialog.jsx  share by email, change role, remove access
  ui.jsx           icons, avatars, logo
test/api.test.js
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for decisions and tradeoffs, and [AI_WORKFLOW.md](AI_WORKFLOW.md) for how AI tools were used.
