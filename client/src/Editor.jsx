import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor, useEditorState, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { TableKit } from '@tiptap/extension-table';
import { api, UPLOAD_ACCEPT, UPLOAD_HINT } from './api.js';
import ShareDialog from './ShareDialog.jsx';
import { UserMenu } from './App.jsx';
import { Avatar, Icon, Logo } from './ui.jsx';

const SAVE_DELAY_MS = 800;
const POLL_MS = 5000;

const STATUS_TEXT = {
  idle: '',
  dirty: 'Unsaved changes',
  saving: 'Saving…',
  saved: 'All changes saved',
  error: 'Save failed, retrying on next edit',
};

export default function Editor({ docId, user, onLogout }) {
  const [doc, setDoc] = useState(null); // last server snapshot (title, role, owner, shares…)
  const [loadError, setLoadError] = useState('');
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState('idle');
  const [conflict, setConflict] = useState(null); // server doc that beat our save
  const [notice, setNotice] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const fileInput = useRef(null);

  // Save bookkeeping lives in refs so the debounced save always sees the
  // latest values without re-creating the editor.
  const version = useRef(null);
  const dirty = useRef({ content: false, title: false });
  const titleRef = useRef('');
  const inflight = useRef(null);
  const again = useRef(false);
  const timer = useRef(null);
  const html = useRef(''); // latest editor HTML, so saves never touch a destroyed editor

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true },
      }),
      Placeholder.configure({ placeholder: 'Start writing…' }),
      TableKit.configure({ table: { resizable: true } }),
    ],
    editable: false,
    content: '',
    onUpdate: ({ editor: e }) => {
      html.current = e.getHTML();
      markDirty('content');
    },
  });

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (inflight.current) {
      again.current = true;
      return inflight.current;
    }
    const d = dirty.current;
    if (!d.content && !d.title) return;
    if (version.current == null) return;

    const payload = { baseVersion: version.current };
    if (d.content) payload.content = html.current;
    if (d.title) {
      const t = titleRef.current.trim();
      if (t) payload.title = t;
      else if (!d.content) return; // blank title: wait until the user types one
    }
    dirty.current = { content: false, title: false };
    setStatus('saving');

    inflight.current = api.saveDoc(docId, payload)
      .then((saved) => {
        version.current = saved.version;
        setDoc(saved);
        setStatus(dirty.current.content || dirty.current.title ? 'dirty' : 'saved');
      })
      .catch((e) => {
        if (e.status === 409) {
          setConflict(e.body.current);
          setStatus('idle');
          return;
        }
        // Keep the unsaved changes marked so the next edit retries them.
        if (payload.content !== undefined) dirty.current.content = true;
        if (payload.title !== undefined) dirty.current.title = true;
        setStatus('error');
        setNotice(e.message);
      })
      .finally(() => {
        inflight.current = null;
        if (again.current) {
          again.current = false;
          flush();
        }
      });
    return inflight.current;
  }, [docId]);

  const markDirty = (field) => {
    dirty.current[field] = true;
    setStatus('dirty');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), SAVE_DELAY_MS);
  };

  // Initial load.
  useEffect(() => {
    if (!editor) return;
    let cancelled = false;
    api.getDoc(docId).then(
      (d) => {
        if (cancelled) return;
        version.current = d.version;
        titleRef.current = d.title;
        setTitle(d.title);
        setDoc(d);
        editor.commands.setContent(d.content, { emitUpdate: false });
        html.current = editor.getHTML();
        editor.setEditable(d.role !== 'viewer', false);
        if (d.role !== 'viewer' && !d.content) editor.commands.focus();
      },
      (e) => !cancelled && setLoadError(e.status === 404 ? 'This document does not exist, or it has not been shared with you.' : e.message),
    );
    return () => { cancelled = true; };
  }, [docId, editor]);

  // Pick up other people's saves while we have no local changes, so two
  // people taking turns on a shared doc see each other's work.
  useEffect(() => {
    if (!editor || !doc) return;
    const id = setInterval(async () => {
      if (document.hidden || inflight.current || dirty.current.content || dirty.current.title || conflict) return;
      try {
        const latest = await api.getDoc(docId);
        if (latest.version === version.current || dirty.current.content || dirty.current.title) return;
        version.current = latest.version;
        if (latest.content !== editor.getHTML()) {
          const { from, to } = editor.state.selection;
          editor.commands.setContent(latest.content, { emitUpdate: false });
          const max = editor.state.doc.content.size;
          editor.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
          html.current = editor.getHTML();
        }
        titleRef.current = latest.title;
        setTitle(latest.title);
        setDoc(latest);
        editor.setEditable(latest.role !== 'viewer', false);
      } catch (e) {
        if (e.status === 404) setLoadError('Your access to this document was removed.');
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [docId, editor, doc?.id, conflict]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save on leave; warn if the tab closes with unsaved work.
  useEffect(() => {
    const onUnload = (e) => {
      if (dirty.current.content || dirty.current.title || inflight.current) {
        flush();
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      flush();
    };
  }, [flush]);

  const onTitle = (e) => {
    setTitle(e.target.value);
    titleRef.current = e.target.value;
    markDirty('title');
  };

  const onTitleBlur = () => {
    if (!titleRef.current.trim() && doc) {
      titleRef.current = doc.title;
      setTitle(doc.title);
      dirty.current.title = false;
      setNotice('A document needs a title, so we kept the previous one.');
    }
  };

  const takeLatest = () => {
    version.current = conflict.version;
    dirty.current = { content: false, title: false };
    editor.commands.setContent(conflict.content, { emitUpdate: false });
    html.current = editor.getHTML();
    titleRef.current = conflict.title;
    setTitle(conflict.title);
    setDoc(conflict);
    setConflict(null);
    setStatus('saved');
  };

  const insertFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice('');
    try {
      const { html } = await api.convertFile(file);
      editor.chain().focus().insertContent(html).run();
      setNotice(`Inserted "${file.name}".`);
    } catch (err) {
      setNotice(`Couldn't import "${file.name}": ${err.message}`);
    }
  };

  if (loadError) {
    return (
      <main className="center">
        <p className="error">{loadError}</p>
        <a className="btn" href="#/">Back to documents</a>
      </main>
    );
  }

  const readOnly = doc?.role === 'viewer';
  const isOwner = doc?.role === 'owner';

  const people = doc ? [doc.owner, ...(doc.shares ?? [])] : [];

  return (
    <div className="editor-shell">
      <header className="doc-header">
        <a className="doc-home" href="#/" title="All documents" aria-label="Back to all documents">
          <Logo size={30} />
        </a>
        <div className="doc-heading">
          <input
            className="title-input"
            value={title}
            onChange={onTitle}
            onBlur={onTitleBlur}
            readOnly={readOnly || !doc}
            maxLength={200}
            aria-label="Document title"
            placeholder="Untitled document"
            size={Math.max(12, Math.min(title.length + 2, 60))}
          />
          <div className="doc-sub">
            {doc && (
              <span className={`pill ${doc.role}`}>
                {isOwner ? 'Owner' : readOnly ? 'View only' : 'Can edit'}
              </span>
            )}
            {doc && !isOwner && <span>Owned by {doc.owner.name}</span>}
            {doc?.updatedBy && <span>Last edit by {doc.updatedBy === user.name ? 'you' : doc.updatedBy}</span>}
            <SaveStatus status={status} />
          </div>
        </div>

        <div className="doc-actions">
          {people.length > 1 && (
            <div className="avatar-stack" title={people.map((p) => p.name).join(', ')}>
              {people.slice(0, 4).map((p) => <Avatar key={p.id} name={p.name} size={30} ring />)}
            </div>
          )}
          {isOwner && (
            <button className="btn primary" onClick={() => setShareOpen(true)}>
              <Icon name="share" size={16} /> Share
            </button>
          )}
          {!isOwner && doc && (
            <span className="shared-by"><Icon name={readOnly ? 'lock' : 'users'} size={15} /> Shared with you</span>
          )}
          <span className="divider" />
          <UserMenu user={user} onLogout={onLogout} />
        </div>
      </header>

      {editor && !readOnly && <Toolbar editor={editor} onInsertFile={() => fileInput.current?.click()} />}
      <input ref={fileInput} type="file" accept={UPLOAD_ACCEPT} hidden onChange={insertFile} />

      <main className="canvas">
        {readOnly && (
          <div className="alert info"><Icon name="lock" size={16} /> You have view-only access. Ask {doc.owner.name} if you need to edit.</div>
        )}
        {conflict && (
          <div className="alert warn" role="alert">
            <Icon name="alert" size={16} />
            <span>{conflict.updatedBy ?? 'Someone'} saved a newer version while you were editing, so your last change was not saved.</span>
            <button className="btn small" onClick={takeLatest}>Load their version</button>
          </div>
        )}
        {notice && (
          <div className="alert info" role="status">
            <span>{notice}</span>
            <button className="btn ghost small icon-btn" onClick={() => setNotice('')} aria-label="Dismiss"><Icon name="close" size={14} /></button>
          </div>
        )}

        <article className="page">
          {!doc && <div className="page-loading"><i /><i /><i className="short" /></div>}
          <EditorContent editor={editor} className="prose" />
        </article>
      </main>

      {editor && doc && <StatusBar editor={editor} />}

      {shareOpen && (
        <ShareDialog
          doc={doc}
          user={user}
          onClose={() => setShareOpen(false)}
          onChange={(shares) => setDoc((d) => ({ ...d, shares }))}
        />
      )}
    </div>
  );
}

function SaveStatus({ status }) {
  if (status === 'idle') return null;
  return (
    <span className={`save-status ${status}`} aria-live="polite">
      {status === 'saved' && <Icon name="check" size={14} />}
      {status === 'error' && <Icon name="alert" size={14} />}
      {status === 'saving' && <span className="spinner" />}
      {STATUS_TEXT[status]}
    </span>
  );
}

function StatusBar({ editor }) {
  const { words, chars } = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const text = e.getText();
      return { words: text.split(/\s+/).filter(Boolean).length, chars: text.length };
    },
  });
  return (
    <footer className="statusbar">
      {words} {words === 1 ? 'word' : 'words'} · {chars} characters
    </footer>
  );
}

function Toolbar({ editor, onInsertFile }) {
  // Re-render only when the formatting state under the cursor changes.
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      block: e.isActive('heading', { level: 1 }) ? 'h1'
        : e.isActive('heading', { level: 2 }) ? 'h2'
        : e.isActive('heading', { level: 3 }) ? 'h3' : 'p',
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      inTable: e.isActive('table'),
      canMergeOrSplit: e.can().mergeOrSplit(),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });

  const run = (fn) => () => fn(editor.chain().focus()).run();
  const setBlock = (e) => {
    const v = e.target.value;
    const chain = editor.chain().focus();
    (v === 'p' ? chain.setParagraph() : chain.setHeading({ level: Number(v[1]) })).run();
  };

  return (
    <div className="toolbar-wrap">
      <div className="toolbar" role="toolbar" aria-label="Formatting">
        <Btn label="Undo (Ctrl+Z)" onClick={run((c) => c.undo())} disabled={!s.canUndo}><Icon name="undo" size={17} /></Btn>
        <Btn label="Redo (Ctrl+Y)" onClick={run((c) => c.redo())} disabled={!s.canRedo}><Icon name="redo" size={17} /></Btn>
        <span className="sep" />
        <select value={s.block} onChange={setBlock} aria-label="Text style" className="block-select">
          <option value="p">Normal text</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
        </select>
        <span className="sep" />
        <Btn label="Bold (Ctrl+B)" active={s.bold} onClick={run((c) => c.toggleBold())}><b>B</b></Btn>
        <Btn label="Italic (Ctrl+I)" active={s.italic} onClick={run((c) => c.toggleItalic())}><i className="serif">I</i></Btn>
        <Btn label="Underline (Ctrl+U)" active={s.underline} onClick={run((c) => c.toggleUnderline())}><u>U</u></Btn>
        <Btn label="Strikethrough" active={s.strike} onClick={run((c) => c.toggleStrike())}><s>S</s></Btn>
        <span className="sep" />
        <Btn label="Bulleted list" active={s.bullet} onClick={run((c) => c.toggleBulletList())}><Icon name="ul" size={18} /></Btn>
        <Btn label="Numbered list" active={s.ordered} onClick={run((c) => c.toggleOrderedList())}><Icon name="ol" size={18} /></Btn>
        <Btn label="Quote" active={s.quote} onClick={run((c) => c.toggleBlockquote())}><Icon name="quote" size={17} /></Btn>
        <Btn
          label="Insert table (3 × 3)"
          active={s.inTable}
          disabled={s.inTable}
          onClick={run((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }))}
        >
          <Icon name="table" size={17} />
        </Btn>
        <span className="sep" />
        <button type="button" className="tb-btn wide" onClick={onInsertFile} title={`Insert a file at the cursor. ${UPLOAD_HINT}`}>
          <Icon name="file" size={16} /> Insert file
        </button>
      </div>

      {s.inTable && (
        <div className="toolbar table-bar" role="toolbar" aria-label="Table">
          <span className="table-bar-label"><Icon name="table" size={15} /> Table</span>
          <TBtn label="Insert row above" onClick={run((c) => c.addRowBefore())}>+ Row above</TBtn>
          <TBtn label="Insert row below" onClick={run((c) => c.addRowAfter())}>+ Row below</TBtn>
          <TBtn label="Insert column left" onClick={run((c) => c.addColumnBefore())}>+ Col left</TBtn>
          <TBtn label="Insert column right" onClick={run((c) => c.addColumnAfter())}>+ Col right</TBtn>
          <span className="sep" />
          <TBtn label="Delete row" onClick={run((c) => c.deleteRow())}>− Row</TBtn>
          <TBtn label="Delete column" onClick={run((c) => c.deleteColumn())}>− Col</TBtn>
          <span className="sep" />
          <TBtn label="Toggle header row" onClick={run((c) => c.toggleHeaderRow())}>Header row</TBtn>
          <TBtn label="Merge or split cells" onClick={run((c) => c.mergeOrSplit())} disabled={!s.canMergeOrSplit}>Merge / split</TBtn>
          <span className="sep" />
          <TBtn label="Delete table" danger onClick={run((c) => c.deleteTable())}><Icon name="trash" size={15} /> Delete table</TBtn>
        </div>
      )}
    </div>
  );
}

function TBtn({ label, onClick, disabled, danger, children }) {
  return (
    <button
      type="button"
      className={`tb-btn wide ${danger ? 'danger' : ''}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      title={label}
    >
      {children}
    </button>
  );
}

function Btn({ label, active, disabled, onClick, children }) {
  return (
    <button
      type="button"
      className={`tb-btn ${active ? 'active' : ''}`}
      onMouseDown={(e) => e.preventDefault()} // keep the editor selection
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      aria-pressed={active ?? undefined}
    >
      {children}
    </button>
  );
}
