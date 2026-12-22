# Submission

**Live product:** https://idyllic-kringle-d1c5d3.netlify.app
**Walkthrough video:** see [VIDEO_URL.txt](VIDEO_URL.txt)
**Test accounts:** alice@ajaia.test, bob@ajaia.test, carol@ajaia.test (pick one on the sign-in screen; no password)

## Included

| Item | Location |
|---|---|
| Source code | `server/`, `client/`, `test/`, `package.json`, `vite.config.js` |
| Setup and run instructions | [README.md](README.md) |
| Architecture note | [ARCHITECTURE.md](ARCHITECTURE.md) |
| AI workflow note | [AI_WORKFLOW.md](AI_WORKFLOW.md) |
| Automated tests | `test/api.test.js`, `test/blob-handler.test.js` (run with `npm test`) |
| Deployment config | [netlify.toml](netlify.toml), [netlify/functions/api.mjs](netlify/functions/api.mjs) |
| Sample upload file | `samples/meeting-notes.md` |
| Walkthrough video link | [VIDEO_URL.txt](VIDEO_URL.txt) |

## Status

**Working end to end:** create, rename, edit, autosave and reopen documents; bold, italic, underline, strikethrough, headings, bulleted and numbered lists, quotes, tables; upload .txt/.md/.docx as a new document or insert into an existing one; share with editor or viewer roles, change or revoke access; owned vs shared lists; SQLite persistence; conflict detection on concurrent saves; other users' saves appear within about 5 seconds.

**Incomplete / known limits:** no real-time co-editing (simultaneous typing in one doc gets a conflict prompt instead of merging); mocked auth; images in .docx are dropped; on Netlify the whole SQLite file is read and written per request, which is fine for a demo but would not scale.

**Next 2–4 hours:** Yjs real-time collaboration with presence, version history, Markdown/PDF export, persistent hosted storage, and an end-to-end Playwright test.
