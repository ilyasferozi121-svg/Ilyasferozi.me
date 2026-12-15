// Local-only exercise of the exact browser modules with simulated GitHub responses.
import { test } from 'node:test';
import { photo } from './photo-fixture.mjs';
import assert from 'node:assert/strict';
import { Desk } from '../assets/js/contributor-github.js';
import { makeReviewKey, openTicket, seal, encode, decode, unlock, publication, validate, validPhoto, profileFile } from '../assets/js/contributor-data.js';

const owner = { login: 'ilyasferozi121-svg', id: 231227306, type: 'User' };
const author = { login: 'Sara', id: 22, type: 'User' };
const profile = { photo, name: 'Sara Khan', headline: 'Policy researcher', bio: 'Ocean governance', website: 'https://example.org' };
const post = { title: 'A changing coast', summary: 'Research notes', body: 'Field notes.\n\n## Context\n\n<em>Text</em> {{ site.title }}' };
const keys = await makeReviewKey();
const pub = { kty: 'RSA', n: keys.n, e: keys.e };

test('encrypted submissions are bound to the GitHub account and protected against edits', async () => {
  const key = await unlock(keys, pub);
  const { text } = await seal(pub, author.id, 'profile', profile);
  assert.ok(!text.includes(profile.bio));
  assert.ok(!text.includes(photo));
  const issue = { number: 1, created_at: '2026-01-02T12:00:00Z', user: author, body: text };
  assert.equal((await openTicket(key, issue)).data.name, profile.name);
  await assert.rejects(openTicket(key, { ...issue, user: owner }));
  await assert.rejects(openTicket(key, { ...issue, body: text.slice(0, -8) + 'AAAAAAAA' }));
  await assert.rejects(openTicket(key, { ...issue, pull_request: {} }));
  assert.throws(() => validate('profile', { ...profile, website: 'http://example.org' }, true));
  await assert.rejects(seal(pub, author.id, 'post', { ...post, body: '文'.repeat(30000) }), /size limit/);
});

test('the profile gate and identity check also run when generating a publication', () => {
  const item = { kind: 'post', data: post, handle: 'sara', userId: 22, number: 1, created: '2026-01-02' };
  assert.throws(() => publication(item, null), /approved profile/);
  assert.throws(() => publication(item, { handle: 'sara', github_id: 23 }), /another GitHub account/);
  assert.throws(() => publication({ ...item, handle: '../other' }, null), /Invalid GitHub/);
});

test('private drafts, owner setup, revisions, stale review, approval, decline and bylines', async t => {
  const files = new Map();
  const issues = [];
  const comments = [];
  const store = Object.create(null);
  Object.defineProperties(store, {
    setItem: { value(name, value) { this[name] = value; } },
    getItem: { value(name) { return this[name]; } }
  });
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true });
  t.after(() => { delete globalThis.localStorage; });
  const users = { author, owner, other: { ...author, id: 33, login: 'Mira' }, replacement: author };
  t.mock.method(globalThis, 'fetch', async (target, opts) => {
    const url = new URL(target);
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(opts.redirect, 'error');
    const user = users[opts.headers.Authorization.slice(7)];
    if (!user) return Response.json({}, { status: 401 });
    if (url.pathname === '/user') return Response.json(user);
    const path = url.pathname.replace('/repos/ilyasferozi121-svg/Ilyasferozi.me', '');
    if (path === '') return Response.json({ owner, permissions: { admin: true } });
    const body = opts.body && JSON.parse(opts.body);
    if (opts.method !== 'GET') assert.equal(user, owner);
    if (path.startsWith('/contents/')) {
      const file = path.slice(10);
      const existing = files.get(file);
      if (opts.method === 'GET') return Response.json(existing || {}, { status: existing ? 200 : 404 });
      assert.equal(body.branch, 'main');
      assert.equal(body.sha, existing?.sha);
      const entry = { content: body.content, sha: 'a'.repeat(40), path: file };
      files.set(file, entry);
      return Response.json({ content: entry, commit: { sha: 'b'.repeat(40) } });
    }
    if (path === '/issues') return Response.json(issues.filter(i => user === owner ? i.state === 'open' : i.user.id === user.id));
    const issue = issues[Number(path.split('/')[2]) - 1];
    if (path.endsWith('/comments')) {
      if (body) {
        comments.push({ body: body.body, user: owner });
        issue.comments++;
      }
      return Response.json(comments);
    }
    if (body) issue.state = body.state;
    return Response.json(issue);
  });
  function submit(draft) {
    issues.push({ number: issues.length + 1, user: author, state: 'open', comments: 0,
      created_at: '2026-01-02T12:00:00Z', body: draft.ticket.text });
  }
  const editor = new Desk('owner');
  const writer = new Desk('author');
  const second = new Desk('other');
  await assert.rejects(new Desk('bad').signIn(), /rejected/);
  for (const d of [editor, writer, second]) await d.signIn();
  await assert.rejects(writer.unlockInbox(keys, true), /Owner/);
  await assert.rejects(writer.prepare({kind:'profile'}, profile, true), /not opened/);
  await editor.unlockInbox(keys, true);
  assert.deepEqual(JSON.parse(decode(files.get('assets/contributor-public-key.json').content)), pub);
  await assert.rejects(writer.prepare({kind:'post'}, post, true), /approved profile/);
  await writer.prepare({kind:'profile'}, profile, false);
  assert.ok(!JSON.stringify(store).includes(profile.bio));
  assert.equal((await second.drafts()).length, 0);
  const changed = new Desk('replacement');
  await changed.signIn();
  assert.equal((await changed.drafts()).length, 0);
  const draft = (await writer.drafts())[0];
  submit(await writer.prepare(draft, profile, true));
  assert.equal((await writer.drafts())[0].status, 'pending');
  const request = (await editor.inbox())[0];
  await assert.rejects(writer.review(request, 'approved', ''), /Owner/);
  const original = issues[0].body;
  issues[0].body += 'changed';
  await assert.rejects(editor.review(request, 'approved', ''), /changed/);
  issues[0].body = original;
  await editor.review(request, 'changes', 'Add your education.');
  assert.ok(!comments[0].body.includes('education'));
  assert.equal((await writer.drafts())[0].feedback, 'Add your education.');
  submit(await writer.prepare(draft, { ...profile, education: 'MPhil' }, true));
  await editor.review((await editor.inbox())[0], 'approved', '');
  assert.ok(files.has('_authors/sara.html'));
  const approved = await writer.profile('sara', author.id);
  assert.equal(approved.data.education, 'MPhil');
  assert.equal(approved.data.photo, photo);
  await assert.rejects(second.profile('sara', 33));
  submit(await writer.prepare({kind:'post'}, post, true));
  const article = (await editor.inbox())[0];
  article.data.title = 'Unexpected change';
  await editor.review(article, 'approved', '');
  const published = decode(files.get('_posts/2026-01-02-guest-3.html').content);
  assert.match(published, /author_handle: "sara"/);
  assert.match(published, /<h2>Context<\/h2>/);
  assert.doesNotMatch(published, /<em>|\{\{|Unexpected change/);
  await assert.rejects(editor.review(article, 'approved', ''), /changed/);
  submit(await writer.prepare({kind:'post'}, post, true));
  await editor.review((await editor.inbox())[0], 'declined', 'Already published');
  assert.equal(files.size, 3);
  assert.equal((await writer.drafts()).find(i => i.number === 4).status, 'declined');
  assert.equal((await editor.inbox()).length, 0);
  writer.close();
  await assert.rejects(writer.loadPublicKey());
});

test('pictures are required on submission, bounded, and safe for older profiles', async () => {
  const { photo: oldPicture, ...legacy } = profile;
  const oldFile = profileFile({ handle:'sara',github_id:22 },legacy);
  assert.doesNotMatch(oldFile.text, /^photo:/m);
  await assert.rejects(seal(pub,author.id,'profile',legacy),/profile picture/);
  assert.equal(validPhoto(photo),true);
  for (const invalid of ['<svg/>','https://example.com/a.jpg', photo.repeat(20), 'abc',photo.slice(0,-4),null]) {
    assert.throws(() => validate('profile',{...legacy,photo:invalid},true),/Invalid profile picture/);
  }
  assert.ok(profileFile({handle:'sara'},profile).text.includes('photo: "' + oldPicture + '"'));
});
