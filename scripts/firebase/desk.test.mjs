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
import { digest } from '../../assets/js/contributor-data.js';

const owner = 'editor-user';
const config = { reviewerHash: await digest('reviewer/' + owner) };
const profile = { photo, name: 'Sara Khan', headline: 'Writer', bio: 'Coastal governance' };
const domains = JSON.parse(await readFile('../../_data/domains.json','utf8'));
const post = { domain: domains[0], topics:'Coastal Cities,Pakistan', title: 'A changing coast', summary: 'Fieldwork', body: 'Notes.\n\n## Results\n\n{{ site.title }} <b>text</b>' };
const denied = err => err.code === 'permission-denied';
store.setLogLevel('silent');

async function emulator(t) {
  const directory = await mkdtemp(join(tmpdir(), 'firebase-contributors-'));
  const path = join(directory, 'firestore.rules');
  const template = await readFile('../../assets/desk.rules', 'utf8');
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
    const desk = new GoogleDesk({ store, db, recent: async () => {},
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
  await assert.rejects(other.review(item,'approved',''), /editor/);
  await assert.rejects(store.updateDoc(ref(author), { ...change, status:'publishing',version:3 }), denied);
  await editor.review(item, 'changes', 'More detail');
  const revision = (await author.items())[0];
  assert.equal(revision.feedback, 'More detail');
  await author.prepare(revision, { ...profile, location: 'Karachi' }, true);
  await assert.rejects(editor.review(item,'declined','Old version'), /already/);
  await editor.review((await editor.items())[0], 'declined', 'Reviewed');
  assert.equal((await author.items())[0].status, 'declined');
});

test('Firestore rejects GitHub sessions even with an existing Google account ID', async t => {
  const connect = await emulator(t);
  const google = await connect('writer');
  const draft = await google.prepare({kind:'profile'},profile,false);
  const other = await connect('writer','github.com');
  await assert.rejects(read(other,'deskAccounts','writer'),denied);
  await assert.rejects(read(other,'deskSubmissions',draft.id),denied);
  await assert.rejects(other.prepare(draft,profile,true),denied);
  await assert.rejects(connect(owner,'github.com'),denied);
});

test('versioned author profiles save privately and keep schema bounds during review', async t => {
  const connect = await emulator(t);
  const author = await connect('catalog-author');
  const other = await connect('catalog-other');
  const editor = await connect(owner);
  assert.equal(await author.supports('authorProfiles'),true);
  const details = {schemaVersion:2,identity:{nativeName:'سارہ خان'},contact:{professionalEmail:'private@example.org'},
    projects:[{title:'Private research',visibility:'private'}],visibility:{'contact.professionalEmail':'private'}};
  const draft = await author.prepare({kind:'profile'},{...profile,details},false);
  const ref = client => store.doc(client.db,'deskSubmissions',draft.id);
  assert.equal((await store.getDoc(ref(author))).data().data.details.contact.professionalEmail,'private@example.org');
  await assert.rejects(store.getDoc(ref(other)),denied);
  const raw = async bad => store.updateDoc(ref(author),{
    data:{...draft.data,details:bad},version:2,updated:store.serverTimestamp()
  });
  for (const bad of [{schemaVersion:3},{schemaVersion:2,privateAccount:'injected'},
    {schemaVersion:2,identity:[]},
    {schemaVersion:2,projects:Array.from({length:13},()=>({title:'Project'}))},
    {schemaVersion:2,visibility:{contact:'hidden'}}]) await assert.rejects(raw(bad),denied);
  const pending = await author.prepare(draft,{...profile,details},true);
  await assert.rejects(author.prepare(pending,{...profile,details:{schemaVersion:2}},false),denied);
  const reviewed = (await editor.items()).find(item=>item.id===draft.id);
  assert.equal(reviewed.data.details.projects[0].visibility,'private');
  await editor.review(reviewed,'changes','Clarify your affiliation.');
  assert.equal((await author.items())[0].status,'changes');
});

test('approval waits for a configured publisher and never takes a browser credential', async t => {
  const connect = await emulator(t);
  const editor = await connect(owner);
  const author = await connect('writer');
  const first = await author.prepare({kind:'profile'},profile,true);
  await assert.rejects(editor.review(first,'approved',''), /GitHub Actions/);
  assert.equal((await author.items())[0].status,'pending');
  editor.publisherStatus = {ready:true};
  await editor.review(first,'approved','');
  const pending = await read(editor,'deskSubmissions',first.id);
  assert.equal(pending.status,'publishing');
  assert.equal((await read(editor,'deskJobs',pending.event)).state,'queued');
  assert.equal(await author.profile(),null);
});

test('photo rules support drafts and block cross-account edits and invalid picture submissions', async t => {
  const connect = await emulator(t);
  const author = await connect('portrait-owner');
  const other = await connect('someone-else');
  const editor = await connect(owner);
  assert.equal(await editor.supports('profilePhotos'), true);
  assert.equal(await editor.supports('articleDomains'), true);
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

test('scoped pages, counts, review filters and direct bookmarks work under deployed-style rules', async t => {
  const connect = await emulator(t);
  const editor = await connect(owner);
  const writer = await connect('writer');
  const applicant = await connect('applicant');
  await seed(editor,'deskProfiles/writer',{handle:{stringValue:'writer'}});
  const pending = await applicant.prepare({kind:'profile'},profile,true);
  const draft = await writer.prepare({kind:'post'},{title:'My draft'},false);
  const article = await writer.prepare({kind:'post'},post,true);
  assert.equal(await writer.itemCount('drafts'),1);
  assert.equal(await writer.itemCount('review'),1);
  assert.deepEqual((await writer.itemPage('drafts')).items.map(item=>item.id),[draft.id]);
  assert.deepEqual((await writer.itemPage('item-'+draft.id)).items.map(item=>item.id),[draft.id]);
  assert.deepEqual((await writer.itemPage('profile')).items,[]);
  assert.deepEqual((await editor.itemPage('applications')).items.map(item=>item.id),[pending.id]);
  assert.deepEqual((await editor.itemPage('submissions')).items.map(item=>item.id),[article.id]);
});

test('article rules allow unfinished drafts and protect the submitted domain and tags', async t => {
  const connect = await emulator(t);
  const editor = await connect(owner);
  const author = await connect('contributor');
  await seed(editor,'deskProfiles/contributor',{handle:{stringValue:'writer'}});
  const draft = await author.prepare({kind:'post'}, {title:'Draft'}, false);
  const ref = desk => store.doc(desk.db,'deskSubmissions',draft.id);
  assert.equal(draft.data.domain,undefined);
  assert.equal(draft.data.topics,'');
  await assert.rejects(store.getDoc(ref(editor)),denied);
  const pending = data => ({status:'pending',data,updated:store.serverTimestamp(),version:2});
  for (const invalid of [{domain:''},{domain:[]},{domain:' '},{domain:'x'.repeat(61)},{topics:''},
    {topics:'a,b,c,d,e,f'},{topics:'a,,b'},{topics:'a, '},{topics:'<script>'},{tags:['Extra']}]) {
    await assert.rejects(store.updateDoc(ref(author),pending({...post,...invalid})),denied);
  }
  const next = await author.prepare(draft,post,true);
  for (const actor of [editor,author]) {
    await assert.rejects(store.updateDoc(ref(actor),{'data.topics':'Override'}),denied);
  }
  await editor.review(next,'changes','Please revise',{domain:domains.at(-1),topics:'Ignore'});
  assert.deepEqual((await author.items())[0].data,post);
});

test('shared sign-in protects the owner, roles, private drafts and frozen approvals', async t => {
  const connect = await emulator(t);
  const alice = await connect('alice');
  const bob = await connect('bob');
  const chief = await connect(owner);
  assert.equal(alice.unified, true);
  assert.equal(chief.user.owner, true);
  assert.equal(chief.publisher,undefined);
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
import { configureMail, drainMail } from '../publisher/mail.mjs';
import { run, runScheduled, runWithRetry } from '../publisher/run.mjs';
import { DraftCloud } from '../../assets/js/draft-cloud.js';
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

test('Mail follows new accounts, submissions and editorial decisions in the same commit', async t => {
  const connect = await emulator(t);
  const original = await connect(owner);
  const db = firestore('demo-ilyas','owner','http://127.0.0.1:'+original.testPort);
  const queue = async () => (await db.query('deskMail')).map(doc => doc.path.slice('deskMail/'.length)).sort();
  assert.equal(original.mailEnabled,false);
  const since = await configureMail(db,true);
  const chief = await connect(owner);
  const author = await connect('writer');
  await connect('writer');
  const draft = await author.prepare({kind:'profile'},profile,false);
  assert.deepEqual(await queue(),['welcome-writer']);
  const welcome = (await db.read('deskMail/welcome-writer')).data;
  assert.deepEqual(welcome,{type:'welcome',uid:'writer',kind:'account',submission:'',version:1,feedback:'',
    created:(await db.read('deskAccounts/writer')).data.created,due:welcome.created});
  const pending = await author.prepare(draft,profile,true);
  assert.deepEqual(await queue(),['review-profile-writer-2','submitted-profile-writer-2','welcome-writer']);
  const receipt = (await db.read('deskMail/submitted-profile-writer-2')).data;
  assert.deepEqual(receipt,{type:'submitted',uid:'writer',kind:'profile',submission:pending.id,version:2,feedback:'',
    created:(await db.read('deskSubmissions/'+pending.id)).data.updated,due:receipt.created});
  assert.deepEqual((await db.read('deskMail/review-profile-writer-2')).data,{...receipt,type:'review'});
  const sent = [];
  const drain = () => drainMail(db,{since,inbox:'staff@example.org',pause:async()=>{},
    send:async message => { sent.push(message); return 'mock-'+sent.length; }});
  assert.deepEqual(await drain(),{accepted:3,skipped:0,failed:0,deferred:0});
  assert.deepEqual(await drain(),{accepted:0,skipped:0,failed:0,deferred:0});
  assert.deepEqual(sent.map(message => message.to).sort(),['staff@example.org','writer@example.org','writer@example.org']);
  assert.equal(new Set(sent.map(message => message.key)).size,3);
  await chief.review(pending,'changes','  Add detail  ');
  const changes = (await db.read('deskMail/changes-profile-writer-3')).data;
  assert.equal(changes.uid,'writer');
  assert.equal(changes.feedback,'Add detail');
  const revised = await author.prepare((await author.items())[0],profile,true);
  await chief.review(revised,'declined','Outside scope');
  assert.equal((await db.read('deskMail/declined-profile-writer-5')).data.feedback,'Outside scope');
  assert.ok(await db.read('deskMail/submitted-profile-writer-4'));
  await seed(chief,'deskProfiles/writer',{handle:{stringValue:'writer'}});
  await changeAccess(chief,{id:'writer',...await read(chief,'deskAccounts','writer')},{role:'admin'});
  const editor = await connect('writer');
  const own = await editor.authorView().prepare({kind:'post'},post,true);
  assert.equal((await db.read('deskMail/review-'+own.id+'-1')).data.kind,'post');
  chief.publisherStatus = {ready:true};
  const before = await queue();
  await chief.review(own,'approved','');
  assert.deepEqual(await queue(),before); // Approval waits for the trusted publisher.
  // A tab signed in before the owner paused email can still submit and review.
  await configureMail(db,false);
  const last = await editor.authorView().prepare({kind:'post'},post,true);
  await chief.review(last,'declined','Reviewed');
  assert.equal((await db.read('deskSubmissions/'+last.id)).data.status,'declined');
  assert.deepEqual(await queue(),before);
});

test('Mail is private and must match the exact source write, actor and version', async t => {
  const connect = await emulator(t);
  const chief = await connect(owner);
  const db = firestore('demo-ilyas','owner','http://127.0.0.1:'+chief.testPort);
  const control = store.doc(chief.db,'deskSystem/mail');
  await assert.rejects(store.setDoc(control,{enabled:true}),denied);
  await db.write({path:'deskSystem/mail',data:{enabled:true}});
  const writer = await connect('writer');
  for (const client of [chief,writer]) {
    const ref = store.doc(client.db,'deskMail/welcome-writer');
    await assert.rejects(store.getDoc(ref),denied);
    await assert.rejects(store.updateDoc(ref,{uid:'someone'}),denied);
    await assert.rejects(store.deleteDoc(ref),denied);
  }
  const timestamp = store.serverTimestamp();
  const event = {type:'submitted',uid:'writer',kind:'profile',submission:'profile-writer',
    version:1,feedback:'',created:timestamp,due:timestamp};
  const path = 'deskMail/submitted-profile-writer-1';
  await assert.rejects(store.setDoc(store.doc(writer.db,path),event),denied);
  const draft = await writer.prepare({kind:'profile'},profile,false);
  const source = store.doc(writer.db,'deskSubmissions',draft.id);
  for (const change of [{uid:'someone'},{to:'other@example.org'},{feedback:'Fake'},{kind:'post'},
                        {type:'approved'},{version:3},{due:new Date(0)}]) {
    const batch = store.writeBatch(writer.db);
    batch.update(source,{version:2,status:'pending',updated:timestamp});
    batch.set(store.doc(writer.db,'deskMail/submitted-profile-writer-2'),{...event,version:2,...change});
    await assert.rejects(batch.commit(),denied);
  }
  assert.equal((await store.getDoc(source)).data().status,'draft');
  assert.equal(await db.read('deskMail/submitted-profile-writer-2'),null);
});

test('Previous rules can still register an author and accept work before mail activation', async t => {
  const connect = await emulator(t);
  const original = await connect('writer');
  const db = firestore('demo-ilyas','owner','http://127.0.0.1:'+original.testPort);
  await db.write({path:'deskAccounts/writer'});
  const legacy = new GoogleDesk({...original.connection,store:{...store,async getDoc(ref) {
    if (ref.path === 'deskSystem/mail') throw Object.assign(new Error(),{code:'permission-denied'});
    return store.getDoc(ref);
  }}},config);
  await legacy.signIn();
  assert.equal(legacy.mailEnabled,false);
  const submission = await legacy.prepare({kind:'profile'},profile,true);
  assert.equal((await db.read('deskSubmissions/'+submission.id)).data.status,'pending');
  assert.deepEqual(await db.query('deskMail'),[]);
});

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

test('publisher retries a transient mail-setting read before checking the queue',async()=>{
  let mailReads = 0;
  const db = {
    async read(path) {
      if (path === 'deskSystem/mail' && mailReads++ === 0) throw new Error('temporary Firestore failure');
      if (path === 'deskSystem/mail') return {data:{enabled:true}};
      if (path === 'deskSystem/publisher') return {data:{ready:true}};
      throw new Error('Unexpected read');
    },
    async query() { return []; },
    async write() {}
  };
  const result = await runScheduled(db,{},'owner',true,async()=>{});
  assert.equal(mailReads,2);
  assert.deepEqual(result,{checked:0,deployed:0});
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
  await mkdir(join(cwd,'_data'));
  await writeFile(join(cwd,'_data/domains.json'),JSON.stringify(domains));
  git('add','_data/domains.json');
  git('commit','-m','Start');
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

test('domain changes use the current list, preserve articles and reject stale or invalid work',async t=>{
  const connect = await emulator(t);
  const git = await branch(t);
  const chief = await connect(owner);
  const author = await connect('contributor');
  const db = firestore('demo-ilyas','owner','http://127.0.0.1:'+chief.testPort);
  const publish = () => run(db,git,config.reviewerHash);
  await publish();
  chief.publisherStatus = {ready:true};
  await seed(chief,'deskProfiles/contributor',{handle:{stringValue:'writer'}});
  const next = ['Public Health','Education'];
  const payload = {previous:domains,domains:next};
  await assert.rejects(store.setDoc(store.doc(author.db,'deskJobs',crypto.randomUUID()), {
    actor:author.user.id, kind:'domains', payload,state:'queued',created:store.serverTimestamp()
  }),denied);
  const job = await enqueue(chief,'domains',payload);
  await publish();
  assert.equal((await read(chief,'deskJobs',job)).state,'committed');
  const stale = await enqueue(chief,'domains',{...payload,domains:['Stale']});
  const invalid = await enqueue(chief,'domains',{previous:next,domains:['Art','ART']});
  const submission = await author.prepare({kind:'post'},post,true);
  await chief.review(submission,'approved','');
  await publish();
  assert.match((await read(chief,'deskJobs',stale)).message,/list changed/);
  assert.equal((await read(chief,'deskJobs',invalid)).state,'failed');
  const pending = await read(chief,'deskSubmissions',submission.id);
  assert.equal(pending.status,'pending');
  assert.deepEqual(pending.data,post);
  assert.deepEqual(JSON.parse(await (await git.snapshot()).text('_data/domains.json')),next);
  await chief.review({...pending,id:submission.id},'approved','',{domain:next[0],topics:'Health'});
  await publish();
  const approved = await read(chief,'deskSubmissions',submission.id);
  assert.equal(approved.data.domain,next[0]);
  assert.equal(approved.status,'approved');
  const previousText = await (await git.snapshot()).text(approved.publicationPath);
  await enqueue(chief,'domains',{previous:next,domains});
  await publish();
  assert.equal(await (await git.snapshot()).text(approved.publicationPath),previousText);
});

test('owner article jobs check new domain choices and preserve existing and legacy metadata',async t=>{
  const connect = await emulator(t);
  const git = await branch(t);
  const chief = await connect(owner);
  const db = firestore('demo-ilyas','owner','http://127.0.0.1:'+chief.testPort);
  const publish = () => run(db,git,config.reviewerHash);
  await publish();
  chief.publisherStatus = {ready:true};
  const path = '_posts/2025-05-10-notes.md';
  const values = {title:'Notes',slug:'notes',body:'Field notes.',date:'2025-05-10'};
  async function article(fields, expected) {
    const sha = (await git.snapshot()).files.get(path) ?? null;
    const id = await enqueue(chief,'article',{path,sha,values:{...values,...fields}});
    await publish();
    const job = await read(chief,'deskJobs',id);
    const snapshot = await git.snapshot();
    if (expected === null) {
      assert.equal(job.state,'failed');
      assert.match(job.message,/Choose a current domain/);
      assert.equal(snapshot.files.get(path) ?? null,sha);
    } else {
      assert.equal(job.state,'committed');
      assert.equal(job.target,'portfolio');
      const result = globalThis.IlyasEditorContent.parsePost(await snapshot.text(path));
      assert.equal(result.values.domain,expected);
    }
  }
  await article({domain:''},null);
  await article({domain:42},null);
  await article({},''); // Created by an older client.
  await article({domain:''},'');
  await article({domain:domains[0]},domains[0]);
  const replacement = domains[0] === 'History' ? 'Education' : 'History';
  await enqueue(chief,'domains',{previous:domains,domains:[replacement]});
  await publish();
  await article({title:'Revised by older client'},domains[0]);
  await article({domain:domains[0]},domains[0]);
  await article({domain:''},null);
  await article({domain:replacement},replacement);
  await article({domain:domains[0]},null);
});

test('Spark publisher verifies authority, authors, images, retries and deployment on an isolated branch',async t=>{
  const connect = await emulator(t);
  const git = await branch(t);
  const chief = await connect(owner);
  const writer = await connect('writer');
  const db = firestore('demo-ilyas','owner','http://127.0.0.1:'+chief.testPort);
  const publish = () => run(db,git,config.reviewerHash,true);
  const notices = async () => (await db.query('deskMail')).map(row => row.path).sort();
  await publish();
  chief.publisherStatus = await read(chief,'deskSystem','publisher');
  const application = await writer.prepare({kind:'profile'},profile,true);
  await chief.review(application,'approved','');
  git.interrupt = true;
  await assert.rejects(publish(),/deferred/);
  assert.deepEqual(await notices(),[]);
  await publish();
  await publish();
  const profileJob = (await read(chief,'deskSubmissions',application.id)).event;
  assert.deepEqual(await notices(),['deskMail/approved-'+profileJob]);
  assert.equal(git.count(),2);
  const p = await writer.profile();
  assert.ok(p.handle.startsWith('sara-khan-'));
  const publicProfile = '_authors/'+p.handle+'.html';
  assert.equal((await git.snapshot()).files.get(publicProfile),p.sha);
  const article = await writer.prepare({kind:'post'},post,true);
  const correction = { domain:domains.at(-1), topics:'Pakistan,Water Security,pakistan' };
  await chief.review(article,'approved','Accepted',{...correction, title:'Override', body:'Override'});
  const queued = await read(chief,'deskSubmissions',article.id);
  assert.deepEqual(queued.data,post); // Remains frozen until the publisher commits.
  assert.deepEqual((await read(chief,'deskJobs',queued.event)).payload.taxonomy,
    {domain:correction.domain,topics:'Pakistan,Water Security'});
  git.release = (await git.snapshot()).head;
  await publish();
  await publish();
  const approved = await read(chief,'deskSubmissions',article.id);
  assert.equal(approved.status,'approved');
  const approvals = ['deskMail/approved-'+profileJob,'deskMail/approved-'+approved.event].sort();
  assert.deepEqual(await notices(),approvals);
  const file = approved.publicationPath;
  const textPublished = await (await git.snapshot()).text(file);
  assert.ok(textPublished.includes(p.handle));
  assert.ok(textPublished.includes('domain: '+JSON.stringify(correction.domain)));
  assert.ok(textPublished.includes('tags: ["Pakistan","Water Security"]'));
  assert.deepEqual(approved.data,{...post,domain:correction.domain,topics:'Pakistan,Water Security'});
  git.release = (await git.snapshot()).head;
  const revision = await enqueue(chief,'guest',{id:article.id,version:approved.version,
    sha:(await git.snapshot()).files.get(file),data:{...post,title:'Updated fieldwork'}});
  await publish();
  const publishedPath = 'deskMail/published-'+approved.event;
  assert.deepEqual(await notices(),[...approvals,publishedPath]);
  const publication = (await db.read(publishedPath)).data;
  assert.equal(publication.submission,article.id);
  assert.equal(publication.uid,'writer');
  await publish();
  const waiting = await read(chief,'deskJobs',revision);
  assert.equal(waiting.state,'committed');
  assert.equal(waiting.target,'perspectives');
  assert.match(waiting.message,/Waiting for the Perspectives/);
  git.release = null;
  await publish();
  assert.equal((await read(chief,'deskJobs',revision)).state,'deployed');
  assert.deepEqual(await notices(),[...approvals,publishedPath]);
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
  const edit = {path,sha:snapshot.files.get(path),values:{...values,title:'Guest revision',domain:domains[0]}};
  const selfEdit = await enqueue(editor,'article',edit);
  const selfDelete = await enqueue(editor,'delete',{path,sha:edit.sha,confirm:path.slice(7)});
  await publish();
  for (const key of [selfEdit,selfDelete]) {
    assert.match((await read(editor,'deskJobs',key)).message,/Another editor/);
  }
  assert.equal((await git.snapshot()).files.get(path),edit.sha);
  const badDomain = await enqueue(peer,'article',{...edit,values:{...edit.values,domain:'<invalid>'}});
  await publish();
  assert.match((await read(peer,'deskJobs',badDomain)).message,/Choose a current domain/);
  const guestEdit = await enqueue(peer,'article',edit);
  await publish();
  assert.equal((await read(peer,'deskJobs',guestEdit)).state,'committed');
  assert.equal(globalThis.IlyasEditorContent.parsePost(await (await git.snapshot()).text(path)).values.domain,domains[0]);
  const guestSha = (await git.snapshot()).files.get(path);
  assert.notEqual(guestSha,snapshot.files.get(path));
  const personal = '_posts/2025-05-10-owner.md';
  const ownerValues = {...values,slug:'owner',domain:domains[0],body:'Personal notes.\n\nauthor_handle: "writer"'};
  const personalId = await enqueue(chief,'article',{path:personal,sha:null,values:ownerValues});
  await assert.rejects(read(editor,'deskJobs',personalId),denied);
  await publish();
  const published = await git.snapshot();
  const original = published.files.get(personal);
  assert.ok(original);
  assert.equal(globalThis.IlyasEditorContent.parsePost(await published.text(personal)).values.domain,domains[0]);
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
  const connect=await emulator(t);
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

test('Mail retries reuse the same Resend key through outages and an interrupted receipt write', async t => {
  const connect = await emulator(t);
  const chief = await connect(owner);
  const db = firestore('demo-ilyas','owner','http://127.0.0.1:'+chief.testPort);
  const since = await configureMail(db,true);
  await connect('writer');
  const path = 'deskMail/welcome-writer';
  let clock = Date.now() + 1000;
  const keys = [];
  const runMail = (storage=db) => drainMail(storage,{
    since,inbox:'staff@example.org',now:()=>new Date(clock),pause:async()=>{},
    send:async mail=>{
      keys.push(mail.key);
      if (keys.length === 1) throw Object.assign(new Error(),{status:429});
      return 'provider-id';
    }
  });
  assert.equal((await runMail()).deferred,1);
  assert.equal((await runMail()).deferred,0);
  assert.equal(keys.length,1);
  clock += 11*60000;
  const interrupted = {...db, write:async change=>{
    if (change.data.status === 'accepted') throw new Error('connection lost');
    return db.write(change);
  }};
  await assert.rejects(runMail(interrupted),/connection lost/);
  assert.equal((await runMail()).accepted,0);
  clock += 21*60000;
  assert.equal((await runMail()).accepted,1);
  assert.equal(keys.length,3);
  assert.equal(new Set(keys).size,1);
  assert.doesNotMatch(keys[0],/writer/);
  const receipt = (await db.read(path)).data;
  assert.equal(receipt.attempts,3);
  assert.equal(receipt.providerId,'provider-id');
  assert.deepEqual(Object.keys(receipt).sort(),['attempts','finished','providerId','status','type']);
  assert.equal((await runMail()).accepted,0);
});

test('Mail skips old, blocked and stale tasks, limits ambiguous retries and isolates invalid messages',async t=>{
  const connect = await emulator(t);
  const chief = await connect(owner);
  const db = firestore('demo-ilyas','owner','http://127.0.0.1:'+chief.testPort);
  const since = await configureMail(db,true);
  await db.write({path:'deskAccounts/blocked',data:{blocked:true,email:'blocked@example.org'}});
  const now = new Date(Date.now()+1000);
  const base = {created:now,due:now,uid:owner,submission:'profile-'+owner,kind:'profile',type:'approved'};
  const events = [
    {created:new Date(since-1)}, {uid:'blocked',submission:'profile-blocked'}, {type:'review',version:2},
    {type:'declined',feedback:'   '}, {firstAttempt:new Date(now-24*3600000),attempts:1},
    {type:'changes',feedback:'Please add an example.'}, {type:'published',kind:'post',submission:crypto.randomUUID()}
  ];
  await db.write(...events.map((data,i)=>({path:'deskMail/event-'+i,data:{...base,...data}})));
  const messages = [];
  const result = await drainMail(db,{since,inbox:'staff@example.org',now:()=>now,pause:async()=>{},
    send:async mail=>{
      messages.push(mail);
      if (mail.subject.includes('revise')) throw Object.assign(new Error(),{status:422});
      return 'accepted-id';
    }
  });
  assert.deepEqual(result,{accepted:1,skipped:4,failed:2,deferred:0});
  assert.equal(messages.length,2);
  assert.ok(messages.every(mail=>mail.to===owner+'@example.org'));
  assert.ok(messages.some(mail=>mail.text.includes('https://perspectives.ilyasferozi.me/blogs/essay-'+events[6].submission+'/')));
  assert.equal((await db.read('deskMail/event-5')).data.feedback,undefined);
  assert.equal((await db.read('deskMail/event-5')).data.code,422);
});

test('private media stays with its reviewed revision and becomes static files only at publication', async t => {
  const connect = await emulator(t);
  const chief = await connect(owner);
  const git = await branch(t);
  const db = firestore('demo-ilyas','owner','http://127.0.0.1:'+chief.testPort);
  const publish = () => run(db,git,config.reviewerHash);
  await publish();
  chief.publisherStatus = {ready:true};
  const author = await connect('media-author');
  await seed(chief,'deskProfiles/media-author',{handle:{stringValue:'reporter'}});
  assert.equal(await author.supports('articleMedia'),true);
  const key = '#picture-' + crypto.randomUUID();
  const pictures = new Map([[key,'data:image/jpeg;base64,' + photo]]);
  const body = 'Report. '.repeat(4940) + '\n\n![The bay](' + key + ')';
  const draft = await author.prepare({kind:'post'},{...post,body},false,pictures);
  const path = 'deskSubmissions/'+draft.id+'/media/current';
  const record = await read(author,path);
  assert.equal(record.version,draft.version);
  assert.equal(draft.data.body,body);
  assert.equal(draft.data.mediaVersion,draft.version);
  assert.deepEqual(JSON.parse(record.photos),[...pictures]);
  await assert.rejects(read(chief,path),denied);
  await assert.rejects(author.prepare(draft,{...post,body},false,new Map()),/unavailable/);
  const plain = await author.prepare(draft,post,false,new Map());
  assert.equal(await db.read(path),null);
  const submitted = await author.prepare(plain,{...post,body},true,pictures);
  const frozen = await read(chief,path);
  assert.equal(frozen.version,submitted.version);
  await assert.rejects(store.setDoc(store.doc(author.db,path),frozen),denied);
  await chief.review(submitted,'approved','');
  await publish();
  const approved = await read(chief,'deskSubmissions',draft.id);
  assert.equal(approved.status,'approved');
  const snapshot = await git.snapshot();
  const page = await snapshot.text(approved.publicationPath);
  const match = page.match(/src="\/(source-assets\/blog\/guest\/[\w-]+\.jpg)"/);
  assert.ok(match);
  assert.ok(snapshot.files.has(match[1]));
  assert.doesNotMatch(page,/base64|#picture-/);
  assert.match(page,/alt="The bay"/);
});

test('reading sync is optional, owner-only and works before author application',async t=>{
  const connect = await emulator(t);
  const reader = await connect('reader');
  const chief = await connect(owner);
  const path = 'deskAccounts/reader/preferences/reading';
  const ref = store.doc(reader.db,path);
  const data = {version:1,content:JSON.stringify({version:1,articles:[],authors:[]}),updated:store.serverTimestamp()};
  await store.runTransaction(reader.db,async tx=>{
    assert.equal((await tx.get(ref)).exists(),false);
    tx.set(ref,data);
  });
  assert.equal((await read(reader,path)).content,data.content);
  await assert.rejects(read(chief,path),denied);
  await store.deleteDoc(ref);
  assert.equal(await read(reader,path),undefined);
});
