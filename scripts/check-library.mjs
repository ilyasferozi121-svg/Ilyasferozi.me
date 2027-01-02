import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { DraftCloud, recoveryKeys } from '../assets/js/draft-cloud.js';
import { publishedIndex } from '../assets/js/library-index.js';

const portfolio = 'https://ilyasferozi.me';
const journal = 'https://perspectives.ilyasferozi.me';
const source = rows => ({dataset: {portfolio, journal}, textContent: JSON.stringify(rows)});
const personal = {
  path: '_posts/2024-01-02-coast.markdown', title: 'Trade & "security" </script>',
  date: '2024-01-02', url: portfolio + '/blogs/coast/', publication: 'My Writing'
};
const guest = {
  path: '_posts/2024-01-03-guest.html', title: 'Coastal policy',
  date: '2024-01-03', url: journal + '/blogs/guest/', publication: 'Perspectives'
};

test('published labels are keyed by exact source path and expose only display fields', () => {
  const index = publishedIndex(source([personal, {...guest, body: 'Article text', sha: 'old'}]));
  assert.equal(index.size, 2);
  for (const {path, ...display} of [personal, guest]) assert.deepEqual(index.get(path), display);
  assert.equal(index.has(personal.path.replace('.markdown', '.md')), false);
});

test('single-site builds keep guest labels with portfolio links', () => {
  const fallback = source([{...guest, url: portfolio + '/blogs/guest/'}]);
  fallback.dataset.journal = portfolio;
  const item = publishedIndex(fallback).get(guest.path);
  assert.equal(item.publication, 'Perspectives');
  assert.equal(item.url, portfolio + '/blogs/guest/');
});

test('missing or malformed optional metadata leaves the file browser usable', () => {
  for (const data of [null, {textContent: 'incomplete'}, source({}), source([])]) {
    assert.equal(publishedIndex(data).size, 0);
  }
  const invalid = [
    {path: '_drafts/2024-01-02-coast.md'}, {path: '_posts/2024-01-02-../other.md'},
    {title: ' '}, {date: 'Jan 2024'}, {publication: 'Private'},
    {url: 'javascript:void(0)'}, {url: 'https://ilyasferozi.me.example.org/blogs/coast/'},
    {url: 'https://someone@ilyasferozi.me/blogs/coast/'}, {url: journal + '/blogs/coast/'}
  ];
  const index = publishedIndex(source([null, ...invalid.map(row => ({...personal, ...row})), guest]));
  assert.deepEqual([...index.keys()], [guest.path]);
});

const device = () => {
  const values = new Map();
  return {getItem:key=>values.get(key) ?? null, setItem:(key,value)=>values.set(key,value), removeItem:key=>values.delete(key)};
};
const draft = (id,body) => ({id, values:{body}, revisions:[{values:{body:'Previous'}}]});
const backup = (drafts,activeId=drafts[0]?.id) => JSON.stringify({version:2,activeId,drafts});
const bytes = value => ({toUint8Array:()=>value});

function cloudFixture(t) {
  const docs = new Map(), reads = [], commits = [];
  const snapshot = name => ({data:()=>docs.get(name)});
  const store = {
    doc:(_, ...path)=>path.at(-1),
    getDoc:name=>{reads.push(name); return snapshot(name);},
    Bytes:{fromUint8Array:bytes}, serverTimestamp:()=>0,
    async runTransaction(_,run) {
      const writes = new Map();
      await run({get:snapshot, set:(name,value)=>writes.set(name,value), delete:name=>writes.set(name,null)});
      await store.beforeCommit?.();
      if (store.offline) throw new Error('Offline');
      for (const [name,value] of writes) value ? docs.set(name,value) : docs.delete(name);
      commits.push([...writes.keys()]);
    }
  };
  function connect(storage=device()) {
    const cloud = new DraftCloud({store,user:{id:'author'}},()=>{},storage);
    t.after(()=>cloud.close());
    return cloud;
  }
  return {docs,reads,commits,store,connect};
}
function save(cloud,raw) {
  cloud.storage.setItem(cloud.key,raw);
  cloud.schedule(raw);
  return cloud.flush();
}

test('the next successful sync atomically migrates old backups and removes only obsolete chunks', async t => {
  const {store,docs,connect,commits} = cloudFixture(t);
  const old = backup([draft('first','Test'),draft('second','پانی')]);
  const snapshot = gzipSync(old);
  docs.set('current',{revision:'legacy',count:2});
  for (let i=0;i<2;i++) docs.set(String(i),{revision:'legacy',bytes:bytes(i ? snapshot.subarray(5) : snapshot.subarray(0,5))});
  const cloud = connect();
  await cloud.restore(JSON.parse);
  assert.equal(cloud.storage.getItem(cloud.key),old);
  assert.equal(commits.length,0);
  const next = backup([draft('first','New'),draft('second','پانی')]);
  store.offline = true;
  await save(cloud,next);
  assert.equal(cloud.pending,next);
  assert.deepEqual([...docs.keys()],['current','0','1']);
  store.offline = false;
  await cloud.flush();
  assert.equal(cloud.pending,null);
  assert.deepEqual([...docs.keys()],['current','draft-first-0','draft-second-0']);
  assert.equal(docs.get('current').count,0); // Earlier editors stop before opening an unknown layout.
  const other = connect();
  await other.restore(JSON.parse);
  assert.equal(other.storage.getItem(other.key),next);
});

test('a 100-draft library syncs only changed drafts and verifies the local cache on reopen',async t=>{
  const {connect,reads,commits,docs} = cloudFixture(t);
  const cloud = connect();
  const list = Array.from({length:100},(_,i)=>draft(String(i),'Article '+i));
  await save(cloud,backup(list));
  assert.equal(commits[0].length,101);
  const current = connect(cloud.storage);
  await current.restore(JSON.parse);
  assert.deepEqual(reads,['current']);
  list[71].values.body = 'Revised';
  await save(current,backup(list));
  assert.deepEqual(commits.at(-1),['draft-71-0','current']);
  await save(current,backup(list,'71'));
  assert.deepEqual(commits.at(-1),['current']);
  const previous = backup(list);
  list.splice(33,1);
  await save(current,backup(list,'71'));
  assert.deepEqual(commits.at(-1),['draft-33-0','current']);
  assert.ok(!docs.has('draft-33-0'));
  const copy = connect();
  copy.storage.setItem(copy.key,previous.replace('Revised','Damaged cache'));
  reads.length = 0;
  await copy.restore(JSON.parse);
  assert.deepEqual(reads,['current','draft-71-0']);
  assert.equal(copy.storage.getItem(copy.key),backup(list,'71'));
});

test('large drafts round trip across parts, trim unused parts and reject mixed revisions',async t=>{
  const {connect,docs} = cloudFixture(t);
  // Deterministic, poorly compressible text forces a second chunk.
  const body = Array.from({length:120000},(_,i)=>Math.sin(i).toString(36).slice(3,10)).join('');
  const cloud = connect();
  const raw = backup([draft('one',body)]);
  await save(cloud,raw);
  assert.ok(docs.has('draft-one-1'));
  const copy = connect();
  await copy.restore(JSON.parse);
  assert.equal(copy.storage.getItem(copy.key),raw);
  docs.get('draft-one-1').hash = 'old';
  const stale = connect();
  stale.storage.setItem(stale.key,'local data');
  await assert.rejects(stale.restore(JSON.parse),error=>error.status===409);
  assert.equal(stale.storage.getItem(stale.key),'local data');
  await save(cloud,backup([draft('one','Shorter')]));
  assert.ok(!docs.has('draft-one-1'));
});

test('interrupted sync resumes against the same revision and preserves each competing recovery copy',async t=>{
  const {connect,store} = cloudFixture(t);
  const one = connect(), local = device();
  const raw = text=>backup([draft('one',text)]);
  await save(one,raw('first'));
  let two = connect(local);
  const key = two.key;
  await two.restore(JSON.parse);
  store.offline = true;
  await save(two,raw('unsynced'));
  two.close();
  store.offline = false;
  two = connect(local);
  await two.restore(JSON.parse);
  assert.equal(two.pending,raw('unsynced'));
  await two.flush();
  assert.equal(local.getItem(key+'.pending'),null);
  for (let i=1;i<=2;i++) {
    const other = connect();
    await other.restore(JSON.parse);
    await save(other,raw('remote'+i));
    await save(two,raw('local'+i));
    assert.equal(two.pending,raw('local'+i));
    two = connect(local);
    await two.restore(JSON.parse);
    assert.equal(local.getItem(key),raw('remote'+i));
  }
  assert.deepEqual(recoveryKeys(local,key).map(name=>local.getItem(name)),[raw('local1'),raw('local2')]);
});

test('a second edit during a save survives a reload without losing the pending marker',async t=>{
  const {connect,store} = cloudFixture(t);
  const cloud = connect();
  const latest = backup([draft('one','Second')]);
  store.beforeCommit = () => {
    cloud.storage.setItem(cloud.key,latest);
    cloud.schedule(latest);
  };
  await save(cloud,backup([draft('one','First')]));
  cloud.close();
  store.beforeCommit = null;
  const resumed = connect(cloud.storage);
  await resumed.restore(JSON.parse);
  assert.equal(resumed.pending,latest);
  await resumed.flush();
  const check = connect();
  await check.restore(JSON.parse);
  assert.equal(check.storage.getItem(check.key),latest);
});
