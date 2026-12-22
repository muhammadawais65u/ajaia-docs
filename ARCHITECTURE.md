# Architecture note

## Shape

One Node.js service: Express serves a JSON API under `/api` and the built React app for everything else. SQLite (Node's built-in `node:sqlite`) holds users, documents and shares. One deployable, one process, no paid services.

```
Browser (React + TipTap)  ──fetch /api──▶  Express (auth, access checks, sanitize)  ──▶  SQLite
```

Data model:

- `users(id, email, name)`: three seeded demo users
- `documents(id, owner_id, title, content, version, updated_at, updated_by)`: `content` is sanitized HTML
- `shares(document_id, user_id, role ∈ {viewer, editor})`

## What I prioritized, and why

1. **An editing flow that feels solid.** TipTap (ProseMirror) gives a real document model, keyboard shortcuts, Markdown input rules and undo, instead of a fragile `contentEditable` + `execCommand` editor. Autosave with a visible status ("Saving… / All changes saved") replaces a Save button, which is what people expect from a docs tool.
2. **Access control enforced on the server.** Every document route goes through one function (`loadDocFor`) that resolves the caller's role (owner / editor / viewer) and demands a minimum level. Documents you cannot access return 404, not 403, so their existence is not leaked. The UI hides controls by role too, but that is presentation only.
3. **Not losing work.** Shared editing without real-time sync can silently overwrite someone's changes. Each save sends the `version` it started from, and the update only applies `WHERE version = ?`. A stale save gets `409` with the latest document, and the UI offers to load it. While you have no unsaved changes, the editor polls every 5 s and pulls in other people's saves, so taking turns on a shared doc works smoothly.
4. **Treating content as untrusted.** All HTML (typed, imported, or sent straight to the API) is passed through an allowlist sanitizer that matches what the editor can render. Imported files are converted on the server (`mammoth` for .docx, `marked` for Markdown, escaped paragraphs for text) and go through the same sanitizer.

## Decisions and tradeoffs

| Decision | Why | Cost |
|---|---|---|
| HTML as the storage format | Imports (docx/md) produce HTML, and TipTap reads and writes it losslessly for the supported nodes. Easy to inspect and export. | Less structured than ProseMirror JSON; harder to diff or merge. |
| Optimistic locking + polling instead of real-time CRDT (Yjs) | Shows clear, correct intent in the time available; no websocket infrastructure. | Two people typing in the same doc at the same moment: the second save gets a conflict and must reload, instead of merging. |
| Mocked auth (pick a seeded user, signed httpOnly cookie) | The brief is about sharing, not identity. The cookie is HMAC-signed, so the user id cannot be forged by editing it. | No passwords; anyone with the URL can sign in as a demo user. |
| SQLite via `node:sqlite` | No native compilation, no external DB, trivial local setup. | On Render's free tier the file is ephemeral (resets on redeploy or idle restart). |
| Sharing only with existing users, two roles | Covers the brief (owner, grant access, owned vs shared) plus the "role-based permissions" stretch at little cost. | No link sharing, invites for unknown emails, or transfer of ownership. |
| File upload creates a doc *or* inserts into the open doc | Both are common workflows; they share one conversion function, so the second costs very little. | Images in .docx are dropped (the editor does not support images yet). Tables are kept. |

## Intentionally left out

- Real-time co-editing and presence (cursors, avatars): the next big step, via Yjs + `@tiptap/extension-collaboration` over a websocket.
- Comments, suggestions, version history, export.
- Images, fonts, colours, page layout.
- Real authentication, rate limiting, and a migrations tool.

## With another 2–4 hours

1. Real-time collaboration with Yjs (replaces polling and the conflict banner) and presence avatars.
2. Version history: snapshot `content` into a `document_versions` table on each save, with a restore button.
3. Export to Markdown / PDF.
4. Persistent storage on the deployment (Render disk or a free Postgres), plus a Playwright end-to-end test of the share flow.
