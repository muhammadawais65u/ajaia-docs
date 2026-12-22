import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import {
  sanitizeContent, convertFile, MAX_CONTENT_BYTES, MAX_UPLOAD_BYTES, ImportError,
} from './content.js';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const now = () => new Date().toISOString();

// Short plain-text preview for the document cards on the home page.
function withPreview({ head, ...row }) {
  const preview = String(head ?? '')
    .replace(/<\/(p|h[1-3]|li|blockquote)>/g, ' ')
    .replace(/<[^>]*>?/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  return { ...row, preview };
}
const TITLE_MAX = 200;

function cleanTitle(raw, fallback) {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string') throw new HttpError(400, 'Title must be a string.');
  const t = raw.trim();
  if (!t) throw new HttpError(400, 'Title cannot be empty.');
  if (t.length > TITLE_MAX) throw new HttpError(400, `Title must be at most ${TITLE_MAX} characters.`);
  return t;
}

function cleanContent(raw) {
  if (typeof raw !== 'string') throw new HttpError(400, 'Content must be an HTML string.');
  if (Buffer.byteLength(raw) > MAX_CONTENT_BYTES) throw new HttpError(413, 'Document is too large (1 MB limit).');
  return sanitizeContent(raw);
}

/**
 * Build the Express app. The database is injected so tests can use an
 * in-memory instance.
 */
export function createApp({ db, sessionSecret = 'dev-only-secret', secureCookies = false }) {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser(sessionSecret));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

  // ---- data access -------------------------------------------------------
  const q = {
    userById: db.prepare('SELECT id, email, name FROM users WHERE id = ?'),
    userByEmail: db.prepare('SELECT id, email, name FROM users WHERE lower(email) = lower(?)'),
    allUsers: db.prepare('SELECT id, email, name FROM users ORDER BY name'),
    docById: db.prepare('SELECT * FROM documents WHERE id = ?'),
    shareRole: db.prepare('SELECT role FROM shares WHERE document_id = ? AND user_id = ?'),
    ownedDocs: db.prepare(`
      SELECT d.id, d.title, d.updated_at, d.owner_id, u.name AS owner_name, substr(d.content, 1, 800) AS head,
             (SELECT COUNT(*) FROM shares s WHERE s.document_id = d.id) AS share_count
      FROM documents d JOIN users u ON u.id = d.owner_id
      WHERE d.owner_id = ? ORDER BY d.updated_at DESC`),
    sharedDocs: db.prepare(`
      SELECT d.id, d.title, d.updated_at, d.owner_id, u.name AS owner_name, s.role, substr(d.content, 1, 800) AS head
      FROM shares s JOIN documents d ON d.id = s.document_id JOIN users u ON u.id = d.owner_id
      WHERE s.user_id = ? ORDER BY d.updated_at DESC`),
    sharesForDoc: db.prepare(`
      SELECT u.id, u.email, u.name, s.role FROM shares s JOIN users u ON u.id = s.user_id
      WHERE s.document_id = ? ORDER BY u.name`),
    insertDoc: db.prepare(`
      INSERT INTO documents (id, owner_id, title, content, version, created_at, updated_at, updated_by)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?)`),
    deleteDoc: db.prepare('DELETE FROM documents WHERE id = ?'),
    upsertShare: db.prepare(`
      INSERT INTO shares (document_id, user_id, role, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (document_id, user_id) DO UPDATE SET role = excluded.role`),
    deleteShare: db.prepare('DELETE FROM shares WHERE document_id = ? AND user_id = ?'),
  };

  function createDocument(ownerId, title, content) {
    const id = randomUUID();
    const ts = now();
    q.insertDoc.run(id, ownerId, title, content, ts, ts, ownerId);
    return id;
  }

  // Resolve the caller's role on a document: 'owner' | 'editor' | 'viewer'.
  // Documents the caller cannot see are reported as 404 so their existence
  // is not leaked.
  function loadDocFor(user, docId, { need = 'viewer' } = {}) {
    const doc = q.docById.get(docId);
    if (!doc) throw new HttpError(404, 'Document not found.');
    let role = null;
    if (doc.owner_id === user.id) role = 'owner';
    else role = q.shareRole.get(docId, user.id)?.role ?? null;
    if (!role) throw new HttpError(404, 'Document not found.');
    const rank = { viewer: 1, editor: 2, owner: 3 };
    if (rank[role] < rank[need]) {
      throw new HttpError(403, need === 'owner' ? 'Only the owner can do that.' : 'You have view-only access.');
    }
    return { doc, role };
  }

  function serializeDoc(doc, role) {
    const owner = q.userById.get(doc.owner_id);
    const updatedBy = doc.updated_by ? q.userById.get(doc.updated_by) : null;
    return {
      id: doc.id,
      title: doc.title,
      content: doc.content,
      version: doc.version,
      createdAt: doc.created_at,
      updatedAt: doc.updated_at,
      updatedBy: updatedBy?.name ?? null,
      owner,
      role,
      // Only the owner manages sharing, so only the owner sees the list.
      shares: role === 'owner' ? q.sharesForDoc.all(doc.id) : undefined,
    };
  }

  // ---- auth (mocked: pick a seeded user, signed httpOnly cookie) ---------
  const COOKIE = 'uid';
  const cookieOpts = { httpOnly: true, sameSite: 'lax', signed: true, secure: secureCookies, maxAge: 7 * 864e5 };

  function requireUser(req, _res, next) {
    const id = req.signedCookies?.[COOKIE];
    const user = id ? q.userById.get(id) : null;
    if (!user) return next(new HttpError(401, 'Please sign in.'));
    req.user = user;
    next();
  }

  const api = express.Router();

  api.get('/health', (_req, res) => res.json({ ok: true }));

  api.get('/users', (_req, res) => res.json(q.allUsers.all()));

  api.post('/session', (req, res) => {
    const email = req.body?.email;
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Email is required.');
    const user = q.userByEmail.get(email.trim());
    if (!user) throw new HttpError(401, 'No account with that email. Use one of the demo accounts.');
    res.cookie(COOKIE, user.id, cookieOpts).json(user);
  });

  api.delete('/session', (_req, res) => res.clearCookie(COOKIE).status(204).end());

  api.get('/session', requireUser, (req, res) => res.json(req.user));

  // ---- documents ---------------------------------------------------------
  api.get('/documents', requireUser, (req, res) => {
    res.json({
      owned: q.ownedDocs.all(req.user.id).map(withPreview),
      shared: q.sharedDocs.all(req.user.id).map(withPreview),
    });
  });

  api.post('/documents', requireUser, (req, res) => {
    const title = cleanTitle(req.body?.title, 'Untitled document');
    const content = req.body?.content === undefined ? '' : cleanContent(req.body.content);
    const id = createDocument(req.user.id, title, content);
    res.status(201).json(serializeDoc(q.docById.get(id), 'owner'));
  });

  api.get('/documents/:id', requireUser, (req, res) => {
    const { doc, role } = loadDocFor(req.user, req.params.id);
    res.json(serializeDoc(doc, role));
  });

  // Save. Uses optimistic concurrency: the client sends the version it
  // started from; if someone else saved in between we return 409 instead of
  // silently overwriting their work.
  api.patch('/documents/:id', requireUser, (req, res) => {
    const { doc, role } = loadDocFor(req.user, req.params.id, { need: 'editor' });
    const body = req.body ?? {};
    if (body.title === undefined && body.content === undefined) {
      throw new HttpError(400, 'Nothing to update.');
    }
    if (!Number.isInteger(body.baseVersion)) throw new HttpError(400, 'baseVersion is required.');
    const title = cleanTitle(body.title, doc.title);
    const content = body.content === undefined ? doc.content : cleanContent(body.content);

    const result = db.prepare(`
      UPDATE documents SET title = ?, content = ?, version = version + 1, updated_at = ?, updated_by = ?
      WHERE id = ? AND version = ?`).run(title, content, now(), req.user.id, doc.id, body.baseVersion);

    if (result.changes === 0) {
      const latest = q.docById.get(doc.id);
      return res.status(409).json({
        error: 'This document was changed by someone else. Reload to get the latest version.',
        current: serializeDoc(latest, role),
      });
    }
    res.json(serializeDoc(q.docById.get(doc.id), role));
  });

  api.delete('/documents/:id', requireUser, (req, res) => {
    const { doc } = loadDocFor(req.user, req.params.id, { need: 'owner' });
    q.deleteDoc.run(doc.id);
    res.status(204).end();
  });

  // ---- sharing -----------------------------------------------------------
  api.post('/documents/:id/shares', requireUser, (req, res) => {
    const { doc } = loadDocFor(req.user, req.params.id, { need: 'owner' });
    const { email, role = 'editor' } = req.body ?? {};
    if (!['viewer', 'editor'].includes(role)) throw new HttpError(400, 'Role must be "viewer" or "editor".');
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Email is required.');
    const target = q.userByEmail.get(email.trim());
    if (!target) throw new HttpError(404, `No user with email ${email.trim()}.`);
    if (target.id === doc.owner_id) throw new HttpError(400, 'You already own this document.');
    q.upsertShare.run(doc.id, target.id, role, now());
    res.status(201).json(q.sharesForDoc.all(doc.id));
  });

  api.delete('/documents/:id/shares/:userId', requireUser, (req, res) => {
    const { doc } = loadDocFor(req.user, req.params.id, { need: 'owner' });
    q.deleteShare.run(doc.id, req.params.userId);
    res.json(q.sharesForDoc.all(doc.id));
  });

  // ---- file upload -------------------------------------------------------
  const singleFile = (req, res, next) =>
    upload.single('file')(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'File is too large (5 MB limit).'));
      if (err) return next(new HttpError(400, err.message));
      if (!req.file) return next(new HttpError(400, 'Attach a file in the "file" field.'));
      next();
    });

  // Upload a file and turn it into a new document owned by the caller.
  api.post('/import', requireUser, singleFile, async (req, res) => {
    const { title, html } = await convertFile(req.file);
    const id = createDocument(req.user.id, title, html);
    res.status(201).json(serializeDoc(q.docById.get(id), 'owner'));
  });

  // Convert a file to HTML without saving, so the editor can insert it into
  // an existing draft (the save then goes through the normal PATCH path).
  api.post('/convert', requireUser, singleFile, async (req, res) => {
    res.json(await convertFile(req.file));
  });

  app.use('/api', api);

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));

  // Error handler: known errors keep their status, everything else is a 500
  // with the details only in the server log.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err instanceof HttpError || err instanceof ImportError ? err.status
      : err.type === 'entity.too.large' ? 413
      : err.type === 'entity.parse.failed' ? 400
      : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong on our side.' : err.message });
  });

  return app;
}
