import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';

// Each test gets a fresh in-memory database and one logged-in agent per user.
let app;
async function login(email) {
  const agent = request.agent(app);
  await agent.post('/api/session').send({ email }).expect(200);
  return agent;
}

beforeEach(() => {
  app = createApp({ db: openDb(':memory:') });
});

describe('auth', () => {
  it('rejects unauthenticated requests', async () => {
    await request(app).get('/api/documents').expect(401);
  });

  it('rejects unknown accounts', async () => {
    await request(app).post('/api/session').send({ email: 'mallory@evil.test' }).expect(401);
  });

  it('ignores a forged (unsigned) user cookie', async () => {
    await request(app).get('/api/documents').set('Cookie', 'uid=u_alice').expect(401);
  });
});

describe('documents', () => {
  it('creates, renames, saves and reopens a document with formatting intact', async () => {
    const alice = await login('alice@ajaia.test');
    const { body: created } = await alice.post('/api/documents').send({}).expect(201);
    expect(created.title).toBe('Untitled document');
    expect(created.role).toBe('owner');

    const html = '<h1>Plan</h1><p><strong>Bold</strong> <em>it</em> <u>under</u></p><ul><li><p>one</p></li></ul>';
    await alice
      .patch(`/api/documents/${created.id}`)
      .send({ title: 'Q3 Plan', content: html, baseVersion: created.version })
      .expect(200);

    const { body: reopened } = await alice.get(`/api/documents/${created.id}`).expect(200);
    expect(reopened.title).toBe('Q3 Plan');
    expect(reopened.content).toBe(html);
    expect(reopened.version).toBe(2);
  });

  it('strips scripts and event handlers from saved content', async () => {
    const alice = await login('alice@ajaia.test');
    const { body } = await alice
      .post('/api/documents')
      .send({ content: '<p onclick="steal()">hi<script>alert(1)</script></p><img src=x onerror=alert(1)>' })
      .expect(201);
    expect(body.content).toBe('<p>hi</p>');
  });

  it('keeps table structure but strips inline styles and handlers', async () => {
    const alice = await login('alice@ajaia.test');
    const editorHtml = '<table style="min-width: 75px"><colgroup><col style="min-width: 25px"></colgroup><tbody>'
      + '<tr><th colspan="1" rowspan="1"><p>Owner</p></th><th colspan="2" rowspan="1" onclick="x()"><p>Task</p></th></tr>'
      + '<tr><td colspan="1" rowspan="1" colwidth="120"><p><strong>Bob</strong></p></td><td colspan="2" rowspan="1"><p>Test import</p></td></tr>'
      + '</tbody></table>';
    const { body } = await alice.post('/api/documents').send({ content: editorHtml }).expect(201);
    expect(body.content).toBe(
      '<table><tbody>'
      + '<tr><th colspan="1" rowspan="1"><p>Owner</p></th><th colspan="2" rowspan="1"><p>Task</p></th></tr>'
      + '<tr><td colspan="1" rowspan="1" colwidth="120"><p><strong>Bob</strong></p></td><td colspan="2" rowspan="1"><p>Test import</p></td></tr>'
      + '</tbody></table>',
    );
  });

  it('validates titles', async () => {
    const alice = await login('alice@ajaia.test');
    await alice.post('/api/documents').send({ title: '   ' }).expect(400);
    await alice.post('/api/documents').send({ title: 'x'.repeat(201) }).expect(400);
  });

  it('returns 409 instead of overwriting a newer version', async () => {
    const alice = await login('alice@ajaia.test');
    const { body: doc } = await alice.post('/api/documents').send({}).expect(201);
    await alice.patch(`/api/documents/${doc.id}`).send({ content: '<p>first</p>', baseVersion: 1 }).expect(200);
    const { body } = await alice
      .patch(`/api/documents/${doc.id}`)
      .send({ content: '<p>stale</p>', baseVersion: 1 })
      .expect(409);
    expect(body.current.content).toBe('<p>first</p>');
  });
});

describe('sharing and access control', () => {
  let alice, bob, carol, docId;

  beforeEach(async () => {
    alice = await login('alice@ajaia.test');
    bob = await login('bob@ajaia.test');
    carol = await login('carol@ajaia.test');
    ({ body: { id: docId } } = await alice.post('/api/documents').send({ title: 'Secret plan' }));
  });

  it('hides a document from users it is not shared with', async () => {
    await bob.get(`/api/documents/${docId}`).expect(404);
    const { body } = await bob.get('/api/documents').expect(200);
    expect(body.owned).toHaveLength(0);
    expect(body.shared).toHaveLength(0);
  });

  it('lists shared docs separately from owned docs', async () => {
    await alice.post(`/api/documents/${docId}/shares`).send({ email: 'bob@ajaia.test', role: 'editor' }).expect(201);
    const { body } = await bob.get('/api/documents').expect(200);
    expect(body.owned).toHaveLength(0);
    expect(body.shared).toEqual([expect.objectContaining({ id: docId, owner_name: 'Alice Chen', role: 'editor' })]);
  });

  it('lets an editor save but not share or delete', async () => {
    await alice.post(`/api/documents/${docId}/shares`).send({ email: 'bob@ajaia.test', role: 'editor' });
    await bob.patch(`/api/documents/${docId}`).send({ content: '<p>bob was here</p>', baseVersion: 1 }).expect(200);
    await bob.post(`/api/documents/${docId}/shares`).send({ email: 'carol@ajaia.test' }).expect(403);
    await bob.delete(`/api/documents/${docId}`).expect(403);
    const { body } = await alice.get(`/api/documents/${docId}`);
    expect(body.content).toBe('<p>bob was here</p>');
    expect(body.updatedBy).toBe('Bob Okafor');
  });

  it('gives viewers read-only access', async () => {
    await alice.post(`/api/documents/${docId}/shares`).send({ email: 'carol@ajaia.test', role: 'viewer' });
    const { body } = await carol.get(`/api/documents/${docId}`).expect(200);
    expect(body.role).toBe('viewer');
    expect(body.shares).toBeUndefined();
    await carol.patch(`/api/documents/${docId}`).send({ title: 'hijack', baseVersion: 1 }).expect(403);
  });

  it('revokes access', async () => {
    await alice.post(`/api/documents/${docId}/shares`).send({ email: 'bob@ajaia.test' });
    await bob.get(`/api/documents/${docId}`).expect(200);
    await alice.delete(`/api/documents/${docId}/shares/u_bob`).expect(200);
    await bob.get(`/api/documents/${docId}`).expect(404);
  });

  it('rejects bad share requests', async () => {
    await alice.post(`/api/documents/${docId}/shares`).send({ email: 'nobody@ajaia.test' }).expect(404);
    await alice.post(`/api/documents/${docId}/shares`).send({ email: 'alice@ajaia.test' }).expect(400);
    await alice.post(`/api/documents/${docId}/shares`).send({ email: 'bob@ajaia.test', role: 'admin' }).expect(400);
  });
});

describe('file import', () => {
  it('turns a markdown file into a new formatted document', async () => {
    const alice = await login('alice@ajaia.test');
    const md = '# Launch notes\n\nShip **on time**.\n\n- design\n- build\n';
    const { body } = await alice
      .post('/api/import')
      .attach('file', Buffer.from(md), 'launch-notes.md')
      .expect(201);
    expect(body.title).toBe('launch-notes');
    expect(body.content).toContain('<h1>Launch notes</h1>');
    expect(body.content).toContain('<strong>on time</strong>');
    expect(body.content).toContain('<li>design</li>');
  });

  it('keeps tables from imported markdown', async () => {
    const alice = await login('alice@ajaia.test');
    const md = '| Name | Role |\n|---|---|\n| Alice | Owner |\n';
    const { body } = await alice.post('/api/import').attach('file', Buffer.from(md), 'team.md').expect(201);
    expect(body.content).toContain('<table>');
    expect(body.content).toContain('<th>Name</th>');
    expect(body.content).toContain('<td>Alice</td>');
  });

  it('turns a text file into escaped paragraphs', async () => {
    const alice = await login('alice@ajaia.test');
    const { body } = await alice
      .post('/api/import')
      .attach('file', Buffer.from('Hello <world>\n\nSecond para'), 'notes.txt')
      .expect(201);
    expect(body.content).toBe('<p>Hello &lt;world&gt;</p><p>Second para</p>');
  });

  it('rejects unsupported and empty files with a clear message', async () => {
    const alice = await login('alice@ajaia.test');
    const { body } = await alice.post('/api/import').attach('file', Buffer.from('x'), 'photo.png').expect(422);
    expect(body.error).toMatch(/Unsupported file type/);
    await alice.post('/api/import').attach('file', Buffer.from('   '), 'empty.txt').expect(422);
    await alice.post('/api/import').expect(400);
  });
});
