import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const api = 'https://desk.ilyasferozi.me/v1';
const site = 'https://ilyasferozi.me';
const author = { id: 11, login: 'Sara' };
const owner = { id: 22, login: 'ilyasferozi121-svg' };
const profile = { name: 'Sara Khan', bio: 'Policy researcher', headline: 'Writer', website: 'https://example.org' };
const post = { title: 'A changing coast', summary: 'Research notes', body: 'First paragraph.\n\n## Context\n\n<em>Plain</em> {{ site.title }}' };
const ref = row => ({ id: row.id, version: row.version });

async function setup(t) {
  const files = new Map();
  const users = { author, owner, other: { login: 'Mira', id: 33 }, impostor: { ...owner, id: 44 } };
  let writes = 0;
  let interrupted = false;
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: ['index.mjs', 'publication.mjs'].map(path => ({ type: 'ESModule', path })), compatibilityDate: '2025-06-01', d1Databases: ['DB'],
    outboundService: async req => {
      if (req.url === site + '/authors/sara/') {
        assert.equal(req.headers.get('Authorization'), null);
        return new Response('<html><head></head><body>Sara Khan</body></html>', { headers: { 'Content-Type': 'text/html' } });
      }
      const { pathname, origin } = new URL(req.url);
      assert.equal(origin, 'https://api.github.com');
      const user = users[req.headers.get('Authorization').slice(7)];
      if (!user) return new Response('', { status: 401 });
      if (pathname === '/user') return Response.json({ ...user, type: 'User' });
      const repo = '/repos/ilyasferozi121-svg/Ilyasferozi.me';
      if (pathname === repo) return Response.json({ owner, permissions: { admin: true } });
      assert.equal(user, owner);
      assert.ok(pathname.startsWith(repo + '/contents/'));
      const path = pathname.slice((repo + '/contents/').length);
      const previous = files.get(path);
      if (req.method === 'GET') return previous ? Response.json(previous) : new Response('', { status: 404 });
      const data = await req.json();
      assert.equal(data.branch, 'main');
      if (data.sha !== previous?.sha) return new Response('', { status: 409 });
      const file = { path, content: data.content, sha: (++writes).toString(16).padStart(40, '0') };
      files.set(path, file);
      if (interrupted) return new Response('', { status: 503 });
      return Response.json({ content: file, commit: { sha: 'a'.repeat(40) } }, { status: 201 });
    }
  }));
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database('DB');
  for (const sql of readFileSync('schema.sql', 'utf8').split(';')) if (sql.trim()) await db.prepare(sql).run();

  async function call(key, action = 'list', params = {}, expected = 200) {
    const result = await runtime.dispatchFetch(api, {
      method: 'POST', headers: { Origin: site, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...params })
    });
    const answer = await result.json();
    assert.equal(result.status, expected, JSON.stringify(answer));
    assert.equal(result.headers.get('Cache-Control'), 'no-store');
    return answer;
  }
  return { runtime, db, files, call, interrupt: () => { interrupted = true; }, writes: () => writes };
}

test('GitHub identity, owner checks, private drafts and pre-approval restrictions', async t => {
  const { call, runtime } = await setup(t);
  assert.equal((await runtime.dispatchFetch(api, { headers: { Origin: 'https://example.org' } })).status, 403);
  await call('wrong', 'list', {}, 401);
  await call('impostor', 'list', {}, 403);
  await call('author', 'submit', { kind: 'post', data: post, admin: true }, 403);
  await call('author', 'submit', { kind: 'profile', data: { ...profile, website: 'http://example.org' } }, 400);
  const item = (await call('author', 'save', { kind: 'profile', data: profile })).items[0];
  assert.equal(item.status, 'draft');
  assert.deepEqual((await call('other')).items, []);
  assert.deepEqual((await call('owner')).items, []);
  await call('other', 'submit', { kind: 'profile', data: profile, ...ref(item) }, 409);
  await call('owner', 'approve', ref(item), 409);
  await call('author', 'approve', ref(item), 403);
  const sent = (await call('author', 'submit', { kind: 'profile', data: profile, ...ref(item) })).items[0];
  await call('owner', 'decline', { ...ref(sent), feedback: 'Outside the scope of this site.' });
  const declined = (await call('author')).items[0];
  assert.equal(declined.status, 'declined');
  await call('owner', 'approve', ref(declined), 409);
  await call('author', 'submit', { kind: 'profile', data: profile });
});

test('profile review, revision checks, approved byline and owner-controlled publication', async t => {
  const { call, runtime, files } = await setup(t);
  const request = (await call('author', 'submit', { kind: 'profile', data: profile })).items[0];
  assert.equal(files.size, 0);
  await call('author', 'save', { ...ref(request), kind: 'profile', data: profile }, 409);
  await call('owner', 'return', { ...ref(request), feedback: 'Add your university.' });
  const revision = (await call('author')).items[0];
  assert.equal(revision.feedback, 'Add your university.');
  const revised = (await call('author', 'submit', { kind: 'profile', data: { ...profile, institution: 'University' }, ...ref(revision) })).items[0];
  await call('owner', 'approve', ref(request), 409);
  await call('owner', 'approve', ref(revised));
  await call('owner', 'approve', ref(revised), 409);
  assert.equal((await call('author')).profile.handle, 'sara');
  assert.ok(files.has('_authors/sara.html'));
  const response = await runtime.dispatchFetch('https://by-sara.ilyasferozi.me/');
  assert.match(await response.text(), /<base href="https:\/\/ilyasferozi.me\/">/);
  assert.equal((await runtime.dispatchFetch('https://by-other.ilyasferozi.me/')).status, 404);
  assert.equal((await runtime.dispatchFetch('https://by-sara.ilyasferozi.me/write/')).status, 404);
  const edit = (await call('author', 'submit', { kind: 'profile', data: { ...profile, headline: 'New headline' } })).items[0];
  assert.equal((await call('author')).profile.data.headline, 'Writer');
  await call('owner', 'approve', ref(edit));
  assert.equal((await call('author')).profile.data.headline, 'New headline');
  const article = (await call('author', 'submit', { kind: 'post', data: { ...post, layout: 'default', author_handle: 'other' } })).items[0];
  assert.equal(files.size, 1);
  await call('other', 'approve', ref(article), 403);
  await call('owner', 'approve', { ...ref(article), data: { title: 'Changed during approval' } });
  const paths = [...files.keys()];
  assert.match(paths[1], /^_posts\/\d{4}-\d\d-\d\d-a-changing-coast-.*\.html$/);
  const text = Buffer.from(files.get(paths[1]).content, 'base64').toString();
  assert.match(text, /author_handle: "sara"/);
  assert.match(text, /<h2>Context<\/h2>/);
  assert.doesNotMatch(text, /Changed during approval|<em>|\{\{|author_handle: "other"/);
});

test('an interrupted GitHub response can be reconciled without a second commit', async t => {
  const { call, interrupt, db, writes } = await setup(t);
  const item = (await call('author', 'submit', { kind: 'profile', data: profile })).items[0];
  interrupt();
  await call('owner', 'approve', ref(item), 502);
  const locked = (await call('owner')).items[0];
  assert.equal(locked.status, 'publishing');
  await call('owner', 'approve', ref(locked), 409);
  await db.prepare('UPDATE submissions SET updated=0').run();
  await call('owner', 'approve', ref(locked));
  assert.equal(writes(), 1);
  assert.equal((await call('author')).profile.handle, 'sara');
});
