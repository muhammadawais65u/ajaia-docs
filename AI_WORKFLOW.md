# AI workflow note

> Draft: edit this into your own words before submitting. Reviewers will compare it with the walkthrough video.

## Tools used

- **Claude Code** (desktop app, agentic mode) for scaffolding, writing most of the code and tests, and driving a browser to test the running app.

## Where AI materially sped things up

- **Scaffolding and boilerplate:** Express routes, the SQLite schema, the React components and CSS took minutes instead of hours.
- **Library knowledge:** TipTap v3 APIs (`useEditorState`, StarterKit now including Underline and Link), `mammoth` for .docx, Node's built-in `node:sqlite`.
- **Tests:** the access-control matrix (owner / editor / viewer / stranger) was quick to enumerate as API tests, and all passed on the first run.
- **Manual QA:** the agent clicked through the real UI in a browser (create, format, rename, reload, share, switch users, upload a .md file, viewer mode, live refresh of another user's edit) and took screenshots.

## What I changed or rejected

- **Bug found in browser testing:** opening a new document immediately showed "Unsaved changes" and saved an empty version. The cause was TipTap's `setEditable()`, which emits an update event by default. Fixed by passing `emitUpdate: false`. The unit tests could not have caught this; only exercising the real UI did.
- **Stale closure risk:** the first version of autosave read `editor.getHTML()` inside a memoized callback, which could capture a stale or already-destroyed editor (for example when saving on navigation away). Changed to keep the latest HTML in a ref updated on every change.
- **Rejected a contentEditable + `execCommand` editor** (deprecated API, inconsistent across browsers) in favour of TipTap.
- **Rejected real-time CRDT collaboration** as too large for the timebox; chose optimistic locking (409 on stale saves) plus polling, and documented the tradeoff.
- **Rejected `better-sqlite3`** (native build step, a common source of setup failures on Windows and in CI) for Node's built-in `node:sqlite`.
- _Add your own: anything you reworded, restyled or cut._

## How I verified correctness and quality

- **Automated:** `npm test` covers auth, CRUD and formatting round-trip, XSS sanitizing, validation, conflict detection, every sharing role, and file import errors.
- **Manual, end to end in a browser:** each core flow above, as three different users, against the production build.
- **Security review of the access logic:** all document routes go through one role check; the session cookie is signed; content is sanitized on the server regardless of what the client sends.
- **Reading the code:** I reviewed every generated file and kept the structure small (4 server files, 5 client files) so it stays easy to reason about.
