// Everything that turns untrusted input into stored document HTML lives here:
// the sanitizer every write goes through, and the file importers.
import sanitizeHtml from 'sanitize-html';
import { marked } from 'marked';
import mammoth from 'mammoth';
import { extname } from 'node:path';

// Only the structure the editor can actually render. Anything else
// (scripts, styles, event handlers, iframes, images) is dropped on write.
const SANITIZE_OPTIONS = {
  allowedTags: [
    'p', 'br', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 's',
    'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'hr', 'a',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
  ],
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    // Cell spans and resized column widths, as the editor writes them.
    th: ['colspan', 'rowspan', 'colwidth'],
    td: ['colspan', 'rowspan', 'colwidth'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  transformTags: {
    b: 'strong',
    i: 'em',
    // Headings deeper than the editor supports collapse to h3.
    h4: 'h3', h5: 'h3', h6: 'h3',
    a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }),
  },
};

export function sanitizeContent(html) {
  return sanitizeHtml(String(html ?? ''), SANITIZE_OPTIONS);
}

export const MAX_CONTENT_BYTES = 1_000_000; // 1 MB of HTML per document
// 4 MB: base64-encoded it still fits Netlify Functions' 6 MB request limit.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const SUPPORTED_EXTENSIONS = ['.txt', '.md', '.markdown', '.docx'];

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Plain text: blank lines separate paragraphs, single newlines become <br>.
export function textToHtml(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export class ImportError extends Error {
  constructor(message) {
    super(message);
    this.status = 422;
  }
}

/**
 * Convert an uploaded file into sanitized editor HTML.
 * Returns { title, html } where title is derived from the filename.
 */
export async function convertFile({ originalname, buffer }) {
  const ext = extname(originalname || '').toLowerCase();
  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    throw new ImportError(
      `Unsupported file type "${ext || 'none'}". Supported: ${SUPPORTED_EXTENSIONS.join(', ')}`,
    );
  }

  let html;
  if (ext === '.docx') {
    try {
      const result = await mammoth.convertToHtml({ buffer });
      html = result.value;
    } catch {
      throw new ImportError('Could not read this .docx file. Is it a valid Word document?');
    }
  } else {
    const text = buffer.toString('utf8');
    if (text.includes('\u0000')) throw new ImportError('This file looks binary, not text.');
    html = ext === '.txt' ? textToHtml(text) : await marked.parse(text);
  }

  const clean = sanitizeContent(html);
  if (!clean.trim()) throw new ImportError('The file is empty, or has no content we can import.');

  const title = (originalname || 'Imported document').replace(/\.[^.]+$/, '').trim().slice(0, 200);
  return { title: title || 'Imported document', html: clean };
}
