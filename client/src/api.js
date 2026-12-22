// Thin fetch wrapper: JSON in/out, errors carry the server's message.
export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function call(method, path, body) {
  const init = { method, credentials: 'same-origin', headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection.');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data);
  return data;
}

function fileForm(file) {
  const form = new FormData();
  form.append('file', file);
  return form;
}

export const api = {
  me: () => call('GET', '/session'),
  login: (email) => call('POST', '/session', { email }),
  logout: () => call('DELETE', '/session'),
  users: () => call('GET', '/users'),
  listDocs: () => call('GET', '/documents'),
  createDoc: (data = {}) => call('POST', '/documents', data),
  getDoc: (id) => call('GET', `/documents/${id}`),
  saveDoc: (id, data) => call('PATCH', `/documents/${id}`, data),
  deleteDoc: (id) => call('DELETE', `/documents/${id}`),
  share: (id, email, role) => call('POST', `/documents/${id}/shares`, { email, role }),
  unshare: (id, userId) => call('DELETE', `/documents/${id}/shares/${userId}`),
  importFile: (file) => call('POST', '/import', fileForm(file)),
  convertFile: (file) => call('POST', '/convert', fileForm(file)),
};

export const UPLOAD_ACCEPT = '.txt,.md,.markdown,.docx';
export const UPLOAD_HINT = 'Supports .txt, .md and .docx (up to 5 MB)';
