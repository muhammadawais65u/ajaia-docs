# Submission: Ajaia Docs

A lightweight collaborative document editor: create and format documents, import files, and share them with other people as editors or viewers.

## Quick links

| | |
|---|---|
| **Live product** | https://ajaia-docs1.netlify.app |
| **Google Drive folder** | https://drive.google.com/file/d/1nXUfFQAqSfkEqX9X6KFfWA0Ee3XQlLBi/view?usp=sharing |
| **Walkthrough video** | https://drive.google.com/file/d/1qhtjr6Gmv8m-mTNi7RTy2OmpnmnmkJD9/view |
| **Source code** | https://github.com/muhammadawais65u/ajaia-docs (same code is in the Drive folder) |

No payment, sign-up or API key is needed to review anything.

## Test accounts

Sign-in is a demo picker: click a name on the sign-in screen. There are no passwords, on purpose (see "Scope cuts").

| User | Email | Role in the demo |
|---|---|---|
| Alice Chen | alice@ajaia.test | Owner: creates and shares |
| Bob Okafor | bob@ajaia.test | Gets **Can edit** access |
| Carol Diaz | carol@ajaia.test | Gets **Can view** access |

### Review the sharing flow in about 2 minutes

1. Open the live link and sign in as **Alice**. Click **Blank document**, give it a title and type something.
2. Click **Share**. Add `bob@ajaia.test` as **Can edit** and `carol@ajaia.test` as **Can view**.
3. Open a **private / incognito window** (it keeps its own sign-in) and sign in as **Bob**. The document is under **Shared with me**, with Alice shown as owner. Open it and type: Alice's window shows the change within about 5 seconds.
4. In the private window, click the switch-user icon (top right) and sign in as **Carol**. The document opens read-only with a "view-only" banner.
5. Back as Alice, use **Share → Remove** on Bob. Bob loses access.

To try upload, use **Upload a file** on the home page with any `.txt`, `.md` or `.docx` file (a sample is in `samples/meeting-notes.md`).

## What's included

| Item | Location |
|---|---|
| Source code | `server/` (API), `client/` (React app), `netlify/` + `scripts/` (deployment), `test/` |
| Setup and run instructions | [README.md](https://github.com/muhammadawais65u/ajaia-docs/blob/main/README.md) |
| Architecture note | [ARCHITECTURE.md](https://github.com/muhammadawais65u/ajaia-docs/blob/main/ARCHITECTURE.md) |
| AI workflow note | [AI_WORKFLOW.md](https://github.com/muhammadawais65u/ajaia-docs/blob/main/AI_WORKFLOW.md) |
| This file | `SUBMISSION.md` |
| Walkthrough video link | `VIDEO_URL.txt` |
| Automated tests (23) | `test/api.test.js`, `test/blob-handler.test.js` |
| Deployment config | `netlify.toml` |
| Sample upload file | `samples/meeting-notes.md` |

`node_modules/`, `dist/`, `data/` and `netlify/build/` are not included; `npm install` and `npm run build` create them.

## Run locally

Requires **Node.js 22.13 or later**. Nothing else: the database is Node's built-in SQLite.

```bash
npm install
npm run build
npm start          # http://localhost:3001
```

Development mode with hot reload: `npm run dev` (http://localhost:5173). Tests: `npm test`. More detail in README.md.

## Status

### Working end to end (also on the live site)

**Documents and editing**
- Create, rename, edit, delete (owner only), reopen.
- Autosave about 0.8 s after typing stops, with a visible "Saving… / All changes saved" status and a warning before closing the tab with unsaved work.
- Bold, italic, underline, strikethrough, Heading 1–3, bulleted and numbered lists, quotes, undo/redo, Markdown shortcuts.
- Tables: insert, add/remove rows and columns, header row, merge/split cells, resizable columns.
- Word count, search, and owned / shared tabs on the home page.

**File upload**
- `.txt`, `.md` and `.docx` up to 4 MB, stated in the UI.
- **Upload a file** turns a file into a new document; **Insert file** in the editor adds a file's content at the cursor.
- Headings, lists, bold/italic, links and tables are kept. Unsupported, empty or broken files get a clear error.

**Sharing and access**
- Every document has one owner. The owner shares by email as **Can edit** or **Can view**, changes roles, or removes access.
- The home page separates **My documents** from **Shared with me**, with owner and role labels.
- Enforced on the server: viewers cannot save, editors cannot share or delete, and users without access get "not found", so they cannot tell the document exists.
- Taking turns works: while you have no unsaved changes, other people's saves appear within about 5 seconds.
- If two people save the same version at once, the second gets a conflict notice instead of silently overwriting the first.

**Persistence**
- SQLite, with content stored as sanitized HTML, so formatting survives reloads and redeploys.
- On Netlify, the database file lives in Netlify Blobs with conditional writes, so simultaneous saves are never lost (tested).

**Engineering**
- 23 automated tests: auth, create/save/reopen with formatting, XSS stripping, validation, conflicts, every sharing role, revoking, imports, and the Netlify storage layer including simultaneous saves.
- Server-side HTML sanitizing on every write, a signed httpOnly session cookie, and input validation with readable error messages.

### Incomplete or limited

- **No real-time co-editing.** Two people typing in the same document at the same moment get a conflict notice and reload, instead of their edits merging.
- **Demo sign-in only.** No passwords or sign-up; anyone with the link can sign in as a demo user.
- **Images in `.docx` are dropped** (the editor has no image support). Tables are kept.
- **Netlify storage is demo-scale.** Each request reads the whole database file and each change writes it back. It is correct, but would be slow with real traffic.
- The free Netlify site can be slow on the first request after being idle.

### Next, with another 2–4 hours

1. **Real-time collaboration** with Yjs and TipTap's collaboration extension, plus presence avatars and cursors. This replaces the polling and the conflict notice.
2. **Version history:** save a snapshot on each save, with a "restore this version" panel.
3. **Hosted Postgres** (e.g. Netlify DB / Neon) instead of the SQLite file in Blobs, so storage scales.
4. **Export to Markdown / PDF**, and an end-to-end browser test (Playwright) of the share flow.

## Scope cuts and why

The brief asks for depth over breadth, so I spent the time on the parts reviewers will use and cut the rest on purpose:

| Cut | Why |
|---|---|
| Real authentication | The task is about sharing and allows mocked users. A demo picker lets reviewers switch users in one click. |
| Real-time co-editing | The biggest single feature of a docs product, and too large to do well in the timebox. I protected data instead: conflict detection, plus pulling in other people's saves. |
| Comments, suggestions, version history | Optional stretch items; each would have taken time away from making the core flow solid. |
| Images, fonts, colours, page layout | Not needed to show a coherent editing experience. |

**Optional stretch done:** role-based sharing beyond basic access (Can edit vs Can view, enforced on the server).

## Where to look for each evaluation area

| Area | Where |
|---|---|
| Coherent product slice | The 2-minute flow above: create → format → upload → share → see it as another user |
| Frontend, backend, persistence, access logic | `client/src/`, `server/app.js` (API and the single access check `loadDocFor`), `server/db.js` |
| Editing experience | `client/src/Editor.jsx` (TipTap, autosave, conflict handling, live refresh, tables) |
| File upload and sharing | `server/content.js` (importers and sanitizer), `client/src/ShareDialog.jsx` |
| Deployment | `netlify.toml`, `server/blob-handler.js`, "Deployment" in README.md |
| Code clarity and tests | Small files with one job each; `npm test` (23 tests) |
| Tradeoffs | "Scope cuts" above and ARCHITECTURE.md |
| AI usage | AI_WORKFLOW.md and the end of the video |
