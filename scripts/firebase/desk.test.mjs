import { test } from 'node:test';
import { photo } from '../photo-fixture.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, readFile, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeApp, deleteApp } from 'firebase/app';
import * as store from 'firebase/firestore/lite';
import { GoogleDesk, publicConfig, rulesForOwner, verifyRules } from '../../assets/js/contributor-firebase.js';
import { digest, decode } from '../../assets/js/contributor-data.js';

const owner = 'editor-user';
const config = { reviewerHash: await digest('reviewer/' + owner) };
const profile = { photo, name: 'Sara Khan', headline: 'Writer', bio: 'Coastal governance' };
const post = { title: 'A changing coast', summary: 'Fieldwork', body: 'Notes.\n\n## Results\n\n{{ site.title }} <b>text</b>' };
const denied = err => err.code === 'permission-denied';
store.setLogLevel('silent');

async function emulator(t, unified = false) {
  const directory = await mkdtemp(join(tmpdir(), 'firebase-contributors-'));
  const path = join(directory, 'firestore.rules');
  const template = await readFile(unified ? '../../assets/desk.rules' : '../../assets/contributor-firestore.rules', 'utf8');
  await writeFile(path, rulesForOwner(template, owner));
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  listener.close();
  await once(listener, 'close');
  const child = spawn(process.execPath, ['node_modules/hidane/bin/hidane.js', '--host', '127.0.0.1', '--port', String(port),
    '--project_id', 'demo-ilyas', '--rules', path]);
  const apps = [];
  t.after(async () => {
    await Promise.all(apps.map(app => deleteApp(app)));
    if (child.exitCode === null) child.kill();
    await unlink(path);
    await rmdir(directory);
  });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Firestore startup timed out')), 10000);
    child.on('exit', code => { clearTimeout(timeout); reject(new Error('Emulator stopped: ' + code)); });
    function ready(data) {
      if (String(data).includes('running')) { clearTimeout(timeout); resolve(); }
    }
    child.stdout.on('data', ready);
    child.stderr.on('data', ready);
  });

  return async (uid, provider = 'google.com') => {
    const app = initializeApp({ projectId: 'demo-ilyas', apiKey: 'test' }, uid + '-' + apps.length);
    apps.push(app);
    const db = store.getFirestore(app);
    store.connectFirestoreEmulator(db, '127.0.0.1', port, {
      mockUserToken: { sub: uid, email: uid + "@example.org", email_verified: true, auth_time: Math.floor(Date.now() / 1000), firebase: { sign_in_provider: provider } }
    });
    const desk = new GoogleDesk({ store, db, shared: unified, recent: async () => {},
      signIn: async () => ({ uid, email: uid + '@example.org' }), close: async () => {} }, config);
    desk.testPort = port;
    await desk.signIn();
    return desk;
  };
}

test('setup limits web configuration and rejects open rules', async () => {
  const web = { projectId: 'demo-ilyas', apiKey: 'A'.repeat(39), authDomain: 'demo-ilyas.firebaseapp.com', appId: '1:123:web:abcd' };
  assert.deepEqual(publicConfig(JSON.stringify({ ...web, extra: 'unused' })), web);
  assert.throws(() => publicConfig(JSON.stringify({ ...web, private_key: 'forbidden' })));
  assert.throws(() => publicConfig(JSON.stringify({ ...web, authDomain: 'example.org' })));
  assert.throws(() => rulesForOwner("'REVIEWER_UID'", "bad'uid"));
  await assert.rejects(verifyRules({ store: { doc() {}, async getDoc() {} } }), /public access/);
});

test('Firestore isolates drafts, freezes submissions and restricts editorial permissions', async t => {
  const connect = await emulator(t);
  const author = await connect('author-one');
  const other = await connect('author-two');
  const editor = await connect(owner);
  const wrongProvider = await connect('no-google', 'password');
  const draft = await author.prepare({kind:'profile'}, profile, false);
  const ref = client => store.doc(client.db, 'deskSubmissions', draft.id);
  assert.equal((await author.items()).length, 1);
  assert.deepEqual(await editor.items(), []);
  assert.deepEqual(await other.items(), []);
  await assert.rejects(store.getDoc(ref(other)), denied);
  await assert.rejects(store.getDoc(ref(editor)), denied);
  await assert.rejects(wrongProvider.prepare({kind:'profile'}, profile, true), denied);
  await assert.rejects(store.setDoc(store.doc(author.db, 'deskProfiles', author.user.id),
    {handle:'test', sha:'a'.repeat(40),data:draft.data}), denied);
  const change = { updated: store.serverTimestamp(), version: 2 };
  await assert.rejects(store.updateDoc(ref(other), change), denied);
  await assert.rejects(store.updateDoc(ref(author), { ...change, status: 'approved' }), denied);
  await assert.rejects(store.setDoc(store.doc(author.db,'deskSubmissions',crypto.randomUUID()),
    {uid:author.user.id,kind:'post',data:{...post,topics:''},status:'pending',feedback:'',updated:store.serverTimestamp(),version:1}), denied);
  await author.prepare(draft, profile, true);
  const item = (await editor.items())[0];
  await assert.rejects(author.prepare(item, profile, true), denied);
  await assert.rejects(other.review(item,'approved',''), /owner/);
  await assert.rejects(store.updateDoc(ref(author), { ...change, status:'publishing',version:3 }), denied);
  await editor.review(item, 'changes', 'More detail');
  const revision = (await author.items())[0];
  assert.equal(revision.feedback, 'More detail');
  await author.prepare(revision, { ...profile, location: 'Karachi' }, true);
  await assert.rejects(editor.review(item,'declined','Old version'), /changed/);
  await editor.review((await editor.items())[0], 'declined', 'Reviewed');
  assert.equal((await author.items())[0].status, 'declined');
});

test('owner confirms GitHub publication before profile access, then publishes an article', async t => {
  const connect = await emulator(t);
  const author = await connect('private-author-uid');
  const editor = await connect(owner);
  const files = new Map();
  let interrupted = true;
  const savedFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (!String(url).startsWith('https://api.github.com/')) return savedFetch(url,opts);
    const path = new URL(url).pathname;
    const githubOwner = {id:231227306, login:'ilyasferozi121-svg', type:'User'};
    if (path === '/user') return Response.json(githubOwner);
    if (!path.includes('contents/')) return Response.json({ owner: githubOwner, permissions: {admin:true} });
    const name = path.split('/contents/')[1];
    if (opts.method === 'GET') return Response.json(files.get(name) || {}, {status: files.has(name) ? 200 : 404});
    const data = JSON.parse(opts.body);
    assert.equal(data.sha, files.get(name)?.sha);
    assert.doesNotMatch(decode(data.content), /private-author-uid/);
    const content = { content:data.content, path:name, sha:'a'.repeat(40) };
    files.set(name,content);
    if (interrupted) { interrupted = false; throw new Error('response interrupted'); }
    return Response.json({content,commit:{sha:'b'.repeat(40)}});
  });
  await author.prepare({kind:'profile'},profile,true);
  const first = (await editor.items())[0];
  await assert.rejects(editor.review(first,'approved',''), /token/);
  await editor.publisher('mock');
  await assert.rejects(editor.review(first,'approved',''), /interrupted/);
  assert.equal(await author.profile(),null);
  const locked = (await editor.items())[0];
  assert.equal(locked.status,'publishing');
  await editor.review(locked,'approved','');
  const published = await author.profile();
  assert.match(published.handle,/^sara-khan-/);
  assert.equal(published.data.photo,photo);
  await author.prepare({kind:'post'},post,true);
  const article = (await editor.items())[0];
  assert.equal(article.author,profile.name);
  await editor.review(article,'approved','');
  assert.equal(files.size,2);
  const result = decode([...files.values()][1].content);
  assert.ok(result.includes('author_handle: "' + published.handle + '"'));
  assert.doesNotMatch(result, /\{\{|<b>/);
  assert.equal((await editor.items()).length,0);
});

test('author administration requires a reviewer and blocks stale edits, writes and approvals after suspension', async t => {
  const connect = await emulator(t);
  const author = await connect('managed-author');
  const editor = await connect(owner);
  const ref = store.doc(editor.db, 'deskProfiles', author.user.id);
  const approved = { handle:'sara', sha:'a'.repeat(40),
    data: { ...(await author.prepare({ kind:'profile' }, profile, true)).data } };
  await store.setDoc(ref, approved);
  await assert.rejects(author.accounts(), /Owner access/);
  await assert.rejects(store.getDocs(store.collection(author.db, 'deskProfiles')), denied);
  const [account] = await editor.accounts();
  assert.equal(account.uid, author.user.id);
  await assert.rejects(author.changeAccount(account, {status:'suspended'}), /reviewer/);
  const item = await author.prepare({kind:'post'}, post, true);
  const pending = store.doc(editor.db,'deskSubmissions',item.id);
  const suspended = await editor.changeAccount(account, {status:'suspended'});
  await assert.rejects(editor.changeAccount(account,{status:null}), /changed/);
  assert.equal((await author.profile()).status, 'suspended');
  await assert.rejects(author.prepare({kind:'profile'},profile,true), /cannot submit/);
  const directPost = { ...item, updated:store.serverTimestamp() };
  delete directPost.id;
  await assert.rejects(store.setDoc(store.doc(author.db,'deskSubmissions',crypto.randomUUID()),directPost), denied);
  await assert.rejects(store.updateDoc(pending,{status:'publishing',version:2,updated:store.serverTimestamp()}), denied);
  await assert.rejects(store.setDoc(store.doc(author.db,'deskProfiles',author.user.id),approved), denied);
  const active = await editor.changeAccount(suspended,{status:null});
  await author.prepare({kind:'post'},post,true);
  await store.updateDoc(pending,{status:'publishing',version:2,updated:store.serverTimestamp()});
  await assert.rejects(editor.checkPublishing(account.uid), /in progress/);
  await store.updateDoc(pending,{status:'approved',version:3,updated:store.serverTimestamp()});
  await editor.checkPublishing(account.uid);
  const removing = await editor.changeAccount(active, {status:'removing'});
  await editor.changeAccount(removing, {status:'removed'});
  assert.deepEqual(await author.profile(), {status:'removed'});
  assert.deepEqual(await editor.accounts(), []);
  await assert.rejects(store.setDoc(ref,approved), denied);
  await assert.rejects(store.setDoc(store.doc(author.db,'deskSubmissions',crypto.randomUUID()),directPost), denied);
});

test('photo rules support drafts and block cross-account edits and invalid picture submissions', async t => {
  const connect = await emulator(t);
  const author = await connect('portrait-owner');
  const other = await connect('someone-else');
  const editor = await connect(owner);
  assert.equal(await editor.supportsPhotos(), true);
  const {photo: picture, ...withoutPhoto} = profile;
  const draft = await author.prepare({kind:'profile'},withoutPhoto,false);
  await assert.rejects(author.prepare(draft,withoutPhoto,true), /profile picture/);
  const ref = desk => store.doc(desk.db,'deskSubmissions',draft.id);
  const submit = data => ({status:'pending',data,updated:store.serverTimestamp(),version:2});
  await assert.rejects(store.updateDoc(ref(author),submit(draft.data)), denied);
  for (const invalid of ['https://example.com/bad.png', '<svg/>',picture.repeat(20)]) {
    await assert.rejects(store.updateDoc(ref(author),submit({...draft.data,photo:invalid})),denied);
  }
  await assert.rejects(store.updateDoc(ref(other),submit({...draft.data,photo:picture})),denied);
  await author.prepare(draft,profile,true);
  assert.equal((await editor.items())[0].data.photo, picture);
  await assert.rejects(store.updateDoc(ref(author),{version:3,updated:store.serverTimestamp(),'data.photo':''}),denied);
});

import { planChanges } from '../../scripts/publisher/changes.mjs';
import { changeAccess, saveSettings, enqueue, stagePicture, read } from '../../assets/js/desk-access.js';

async function seed(desk, path, fields) {
  const response = await fetch('http://127.0.0.1:' + desk.testPort + '/v1/projects/demo-ilyas/databases/(default)/documents/' + path,
    { method: 'PATCH', headers: { authorization: 'Bearer owner', 'Content-Type':'application/json' }, body: JSON.stringify({ fields }) });
  assert.equal(response.status, 200, await response.text());
}

test('shared sign-in protects the owner, roles, private drafts and frozen approvals', async t => {
  const connect = await emulator(t, true);
  const alice = await connect('alice');
  const bob = await connect('bob');
  const chief = await connect(owner);
  assert.equal(alice.unified, true);
  assert.equal(chief.user.owner, true);
  await assert.rejects(chief.publisher('fixture-only'), /Use the publishing queue/);
  assert.equal(chief.user.admin, true);
  assert.equal(alice.user.admin, false);
  assert.throws(() => chief.authorView(), /approved contributor/);
  assert.throws(() => alice.authorView(), /approved contributor/);
  const getAccount = async id => ({ id, ...await read(chief, 'deskAccounts', id) });
  const account = await getAccount('alice');
  await assert.rejects(store.updateDoc(store.doc(alice.db,'deskAccounts','alice'), {role:'admin'}), denied);
  await assert.rejects(read(alice, 'deskAccounts','bob'), denied);
  await assert.rejects(changeAccess(chief, account, { role:'admin' }), denied);
  await seed(chief, 'deskProfiles/alice', { handle:{stringValue:'alice'} });
  await changeAccess(chief, account, { role:'admin' });
  const admin = await connect('alice');
  assert.ok(admin.user.admin && !admin.user.owner);
  await read(chief, 'deskCheck', 'independentReview');
  await assert.rejects(read(admin, 'deskCheck', 'independentReview'), denied);
  await assert.rejects(changeAccess(admin, await getAccount(owner), {blocked:true}), denied);
  await assert.rejects(changeAccess(admin, await getAccount('bob'), {role:'admin'}), denied);
  await store.setDoc(store.doc(admin.db, 'deskAccounts/alice/library/current'), { content:'private' });
  await assert.rejects(read(chief, 'deskAccounts/alice/library/current'), denied);
  await saveSettings(admin, false, true);
  const draft = await bob.prepare({kind:'profile'}, profile, false);
  await assert.rejects(read(admin, 'deskSubmissions', draft.id), denied);
  await assert.rejects(bob.prepare(draft, profile, true), denied);
  await saveSettings(chief, true, true);
  const item = await bob.prepare(draft, profile, true);
  const personal = admin.authorView();
  assert.equal(personal.user.admin, false);
  assert.equal(admin.user.admin, true);
  const article = await personal.prepare({kind:'post'}, post, false);
  assert.deepEqual((await personal.items()).map(row => row.id), [article.id]);
  assert.deepEqual((await admin.items()).map(row => row.id), [item.id]);
  const own = await personal.prepare(article, post, true);
  await assert.rejects(admin.review(own, 'approved', ''), /Another administrator/);
  await assert.rejects(admin.review(own, 'changes', 'Edit'), /Another administrator/);
  const restored = new GoogleDesk(admin.connection, config);
  await restored.signIn({interactive:false,readOnly:true});
  assert.equal(restored.user.admin, true);
  assert.equal(restored.approvedProfile.handle, 'alice');
  assert.equal(restored.publisherStatus, undefined);
  admin.publisherStatus = { ready:true };
  const job = await stagePicture(admin, 'image.jpg', 'a'.repeat(400100));
  assert.equal((await read(admin, 'deskJobs', job, 'parts', '1')).content.length, 100);
  await admin.review(item, 'approved', 'Good');
  const pending = await read(admin,'deskSubmissions',item.id);
  assert.equal(pending.status,'publishing');
  assert.equal((await read(admin,'deskJobs',pending.event)).state,'queued');
  await assert.rejects(admin.review(item, 'approved',''), /already/);
  await assert.rejects(bob.prepare(item,profile,true),denied);
  await changeAccess(admin,await getAccount('bob'),{blocked:true});
  await assert.rejects(read(bob,'deskSubmissions',item.id), denied);
  await assert.rejects(connect('bob'),/cannot access/);
  const header = new GoogleDesk(bob.connection,config);
  await assert.rejects(header.signIn({interactive:false,readOnly:true}), /cannot access/);
  await changeAccess(chief,await getAccount('alice'),{role:'member'});
  await assert.rejects(enqueue(admin,'delete',{}),denied);
  await assert.rejects(saveSettings(admin,true,true),denied);
});

import { firestore, github, RemoteError } from '../publisher/storage.mjs';
import { run, runWithRetry } from '../publisher/run.mjs';
import { DraftCloud } from '../../assets/js/draft-cloud.js';
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

test('Publisher pins GitHub tree reads to the commit and keeps API errors private', async t=>{
  const head = 'a'.repeat(40), root = 'b'.repeat(40);
  const git = github('fake-token');
  const routes = [
    ['commits/main',{sha:head,commit:{tree:{sha:root}}}],
    ['git/trees/'+root+'?recursive=1',{sha:root,truncated:false,tree:[{type:'blob',path:'post.md',sha:'blob'}]}]
  ];
  t.mock.method(globalThis,'fetch',async url=>{
    if (!routes.length) return new Response('private details',{status:403});
    const [path,body] = routes.shift();
    assert.equal(url,'https://api.github.com/repos/ilyasferozi121-svg/Ilyasferozi.me/'+path);
    return Response.json(body);
  });
  const snapshot = await git.snapshot();
  assert.equal(snapshot.head,head);
  assert.equal(snapshot.tree,root);
  assert.equal(snapshot.files.get('post.md'),'blob');
  await assert.rejects(git.pages(),error=>error instanceof RemoteError &&
    error.message === 'GitHub read Pages build returned HTTP 403');
});

test('publisher retries transient failures with a limit and never sends credentials to public Pages',async t=>{
  const delays = [];
  let calls = 0;
  await runWithRetry(async () => {
    if (++calls < 3) throw new RemoteError('service',503);
  },async delay => delays.push(delay));
  assert.deepEqual(delays,[5000,20000]);
  let attempts = 0;
  await assert.rejects(runWithRetry(async ()=>{ attempts++; throw new Error('offline'); },async()=>{}));
  assert.equal(attempts,3);
  const git = github('fixture');
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    assert.equal(new URL(url).origin,'https://perspectives.ilyasferozi.me');
    assert.equal(init.headers,undefined);
    assert.equal(init.redirect,'error');
    return new Response('an HTML error page');
  });
  await assert.rejects(git.perspectivesRevision(),/Invalid Perspectives revision/);
});

// An isolated branch exercises the real Firestore REST adapter and Git blob
// hashes, with no repository credentials or network access beyond localhost.
async function branch(t) {
  const cwd = await mkdtemp(join(tmpdir(),'publishing-branch-'));
  t.after(()=>rm(cwd,{recursive:true,force:true}));
  function git(...args) {
    return execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  }
  git('init','-b','preflight');
  git('config','user.name','Desk Test');
  git('config','user.email','desk@example.org');
  git('commit','--allow-empty','-m','Start');
  const head = () => git('rev-parse','HEAD');
  return {
    pages: async()=>({status:'built',commit:head()}),
    async perspectivesRevision() { return this.release || head(); },
    async snapshot() {
      const tree = git('ls-tree','-r','HEAD');
      const files = new Map(tree ? tree.split('\n').map(line=>[line.split('\t')[1],line.split('\t')[0].split(' ')[2]]) : []);
      return {head:head(), files, text:path=>readFile(join(cwd,path),'utf8')};
    },
    async prepare(snapshot,changes,id) {
      for (const change of changes) {
        const path = join(cwd,change.path);
        await mkdir(dirname(path),{recursive:true});
        if (change.text !== undefined || change.bytes) await writeFile(path,change.bytes || change.text);
        else await unlink(path);
      }
      git('add','.');
      return git('commit-tree',git('write-tree'),'-p',snapshot.head,'-m',id);
    },
    async advance(sha) {
      git('update-ref','HEAD',sha,head());
      if (this.interrupt) { this.interrupt=false; throw new Error('Simulated connection loss'); }
    },
    async contains(sha,branch='HEAD') { return git('merge-base',sha,branch)===sha; },
    count:()=>Number(git('rev-list','--count','HEAD'))
  };
}

test('Spark publisher verifies authority, authors, images, retries and deployment on an isolated branch',async t=>{
  const connect = await emulator(t,true);
  const git = await branch(t);
  const chief = await connect(owner);
  const writer = await connect('writer');
  const db = firestore('demo-ilyas','owner','http://127.0.0.1:'+chief.testPort);
  const publish = () => run(db,git,config.reviewerHash);
  await publish();
  chief.publisherStatus = await read(chief,'deskSystem','publisher');
  const application = await writer.prepare({kind:'profile'},profile,true);
  await chief.review(application,'approved','');
  git.interrupt = true;
  await assert.rejects(publish(),/deferred/);
  await publish();
  await publish();
  assert.equal(git.count(),2);
  const p = await writer.profile();
  assert.ok(p.handle.startsWith('sara-khan-'));
  const publicProfile = '_authors/'+p.handle+'.html';
  assert.equal((await git.snapshot()).files.get(publicProfile),p.sha);
  const article = await writer.prepare({kind:'post'},post,true);
  await chief.review(article,'approved','Accepted');
  await publish();
  const approved = await read(chief,'deskSubmissions',article.id);
  assert.equal(approved.status,'approved');
  const file = approved.publicationPath;
  assert.ok((await (await git.snapshot()).text(file)).includes(p.handle));
  git.release = (await git.snapshot()).head;
  const revision = await enqueue(chief,'guest',{id:article.id,version:approved.version,
    sha:(await git.snapshot()).files.get(file),data:{...post,title:'Updated fieldwork'}});
  await publish();
  await publish();
  const waiting = await read(chief,'deskJobs',revision);
  assert.equal(waiting.state,'committed');
  assert.equal(waiting.target,'perspectives');
  assert.match(waiting.message,/Waiting for the Perspectives/);
  git.release = null;
  await publish();
  assert.equal((await read(chief,'deskJobs',revision)).state,'deployed');
  assert.ok((await (await git.snapshot()).text(file)).includes('Updated fieldwork'));
  await changeAccess(chief,{id:'writer',...await read(chief,'deskAccounts','writer')},{role:'admin'});
  const editor = await connect('writer');
  const values = {title:'Notes from the coast',summary:'Field notes',slug:'coast',body:'## Notes\n\nSome text.',date:'2025-05-10',toc:true};
  const path = '_posts/2025-05-10-coast.md';
  const imagePath = 'source-assets/blog/2025/05/'+crypto.randomUUID()+'.jpg';
  const picture = await stagePicture(editor,imagePath,photo);
  const create = {path,sha:null,values};
  await assert.rejects(enqueue(editor,'article',create),denied);
  const rejectedByPublisher = async (kind,payload,reason) => {
    const job = {path:'deskJobs/'+crypto.randomUUID(),data:{kind,payload,created:new Date(),actor:editor.user.id}};
    await assert.rejects(planChanges(db,await git.snapshot(),job,config.reviewerHash), reason);
  };
  await rejectedByPublisher('article',create,/independent review/);
  const ownRevision = {id:article.id,version:approved.version+1,sha:(await git.snapshot()).files.get(file),data:post};
  await assert.rejects(enqueue(editor,'guest',ownRevision),denied);
  await rejectedByPublisher('guest',ownRevision,/no longer pending/);
  await rejectedByPublisher('delete',{path:file,sha:ownRevision.sha,confirm:file.slice(7)},/Another editor/);
  // A second approved administrator may publish the first one's submission.
  await connect('peer');
  await seed(chief,'deskProfiles/peer',{handle:{stringValue:'peer'}});
  await changeAccess(chief,{id:'peer',...await read(chief,'deskAccounts','peer')},{role:'admin'});
  const peer = await connect('peer');
  const own = await editor.authorView().prepare({kind:'post'},post,true);
  await assert.rejects(editor.review(own,'approved',''),/Another administrator/);
  await assert.rejects(enqueue(editor,'review',{id:own.id,version:own.version}),denied);
  await peer.review(own,'approved','Approved by another editor');
  const id = (await read(peer,'deskSubmissions',own.id)).event;
  await publish();
  assert.equal((await read(peer,'deskJobs',id)).state,'committed');
  assert.equal((await read(editor,'deskSubmissions',own.id)).status,'approved');
  assert.equal((await read(editor,'deskJobs',picture)).state,'committed');
  assert.equal(await db.read('deskJobs/'+picture+'/parts/0'),null);
  // Preserve Markdown published before independent review became mandatory.
  const text = globalThis.IlyasEditorContent.serializePost(values,
    {originalFrontmatter:['author_handle: '+JSON.stringify(p.handle)]});
  await git.advance(await git.prepare(await git.snapshot(),[{path,text}],'legacy guest article'));
  const snapshot = await git.snapshot();
  assert.ok((await snapshot.text(path)).includes(p.handle));
  assert.ok(snapshot.files.has(imagePath));
  const edit = {path,sha:snapshot.files.get(path),values:{...values,title:'Guest revision'}};
  const selfEdit = await enqueue(editor,'article',edit);
  const selfDelete = await enqueue(editor,'delete',{path,sha:edit.sha,confirm:path.slice(7)});
  await publish();
  for (const key of [selfEdit,selfDelete]) {
    assert.match((await read(editor,'deskJobs',key)).message,/Another editor/);
  }
  assert.equal((await git.snapshot()).files.get(path),edit.sha);
  const guestEdit = await enqueue(peer,'article',edit);
  await publish();
  assert.equal((await read(peer,'deskJobs',guestEdit)).state,'committed');
  const guestSha = (await git.snapshot()).files.get(path);
  assert.notEqual(guestSha,snapshot.files.get(path));
  const personal = '_posts/2025-05-10-owner.md';
  const ownerValues = {...values,slug:'owner',body:'Personal notes.\n\nauthor_handle: "writer"'};
  const personalId = await enqueue(chief,'article',{path:personal,sha:null,values:ownerValues});
  await assert.rejects(read(editor,'deskJobs',personalId),denied);
  await publish();
  const original = (await git.snapshot()).files.get(personal);
  assert.ok(original);
  const forbiddenUpdate = await enqueue(editor,'article',{path:personal,sha:original,
    values:{...ownerValues,title:'Attempted overwrite',author_handle:p.handle}});
  const forbiddenDelete = await enqueue(editor,'delete',{path:personal,sha:original,confirm:personal.slice(7)});
  await publish();
  for (const key of [forbiddenUpdate,forbiddenDelete]) {
    const result = await read(editor,'deskJobs',key);
    assert.equal(result.state,'failed');
    assert.match(result.message,/Only the owner/);
  }
  assert.equal((await git.snapshot()).files.get(personal),original);
  const ownerUpdate = await enqueue(chief,'article',{path:personal,sha:original,
    values:{...ownerValues,title:'Authorized revision'}});
  await publish();
  assert.equal((await read(chief,'deskJobs',ownerUpdate)).state,'committed');
  assert.equal((await read(chief,'deskJobs',ownerUpdate)).target,'portfolio');
  const stale = await enqueue(chief,'delete',{path,confirm:path.slice(7),sha:'0'.repeat(40)});
  const invalid = await enqueue(chief,'delete',{path:'_config.yml',confirm:'_config.yml',sha:null});
  const update = await enqueue(chief,'article',{path,sha:guestSha,values:{...values,title:'Updated'}});
  const later = await enqueue(editor,'delete',{path,sha:guestSha,confirm:path.slice(7)});
  await changeAccess(chief,{id:'writer',...await read(chief,'deskAccounts','writer')},{role:'member'});
  await publish();
  assert.equal((await read(chief,'deskJobs',id)).state,'deployed');
  assert.equal((await read(chief,'deskJobs',update)).state,'committed');
  for (const blocked of [invalid,stale,later]) assert.equal((await read(chief,'deskJobs',blocked)).state,'failed');
  assert.ok((await (await git.snapshot()).text(path)).includes(p.handle));
  await enqueue(chief,'remove',{uid:'writer',sha:p.sha,confirm:p.handle,removePosts:false});
  await publish();
  const end = await git.snapshot();
  assert.equal(end.files.has(publicProfile),false);
  for (const name of [path,file]) assert.match(await end.text(name),/author_credit: "Sara Khan"/);
  assert.equal((await writer.profile()).status,'removed');
});

test('cloud library syncs compressed revisions, isolates users and preserves competing changes',async t=>{
  const connect=await emulator(t,true);
  const desk=await connect(owner);
  const storeForDevice = () => {
    const items = new Map();
    return {getItem:key=>items.get(key),setItem:(key,v)=>items.set(key,v),removeItem:key=>items.delete(key)};
  };
  const device = storeForDevice();
  const one = new DraftCloud(desk,()=>{},device);
  const two = new DraftCloud(desk,()=>{},storeForDevice());
  const first = JSON.stringify({body:'آزمائش',revisions:['first']});
  device.setItem(one.key,first);
  await one.restore(JSON.parse);
  await one.flush();
  await two.restore(JSON.parse);
  assert.equal(two.storage.getItem(two.key),first);
  one.schedule('{"value":2}');
  await one.flush();
  const conflict = '{"value":3}';
  two.storage.setItem(two.key,conflict);
  two.schedule(conflict);
  await two.flush();
  assert.equal(two.pending,conflict);
  const recovery=new DraftCloud(desk,()=>{},two.storage);
  await recovery.restore(JSON.parse);
  assert.equal(two.storage.getItem(two.key+'.conflict'),conflict);
  assert.equal(two.storage.getItem(two.key),'{"value":2}');
  one.close(); two.close(); recovery.close();
});
