import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReadingStore, readingKey } from '../assets/perspectives/reading-store.js';
import { syncReading } from '../assets/js/reading-sync.js';

const origin = 'https://perspectives.ilyasferozi.me';
const article = n => ({url:'/blogs/essay-'+n+'/',title:'Essay '+n});
const author = {name:'Sara Khan',url:'/authors/sara/',handle:'sara'};

function device() {
  const values = new Map();
  const storage = {getItem:key=>values.get(key) ?? null,setItem:(key,value)=>values.set(key,value)};
  return {storage,reader:createReadingStore({storage,origin})};
}

function account() {
  const records = new Map();
  const controller = new AbortController();
  const ref = 'deskAccounts/reader/preferences/reading';
  const store = {
    doc:(_, ...path)=>path.join('/'),
    serverTimestamp:()=>123,
    writes:0,
    async runTransaction(_,run) {
      const pending = new Map();
      const tx = {
        get:key=>({data:()=>records.get(key)}),
        set:(key,value)=>pending.set(key,value),
        delete:key=>pending.set(key,null)
      };
      const result = await run(tx);
      if (store.retry) {
        store.retry();
        store.retry = null;
        return store.runTransaction(_,run);
      }
      if (store.offline) throw new Error('Offline');
      for (const [key,value] of pending) {
        value ? records.set(key,value) : records.delete(key);
        store.writes++;
      }
      store.afterCommit?.();
      return result;
    }
  };
  const desk = {store,user:{id:'reader'},connection:{currentId:()=>'reader'}};
  const sync = ({storage},clear=false) => syncReading({desk,signal:controller.signal,storage,origin,clear});
  return {sync,records,ref,controller,store,desk};
}

test('local saves stay local until a manual sync, then merge and clear without touching device lists',async()=>{
  const {sync,records,ref,store} = account();
  const a = device(), b = device();
  a.reader.addArticle(article(1));
  a.reader.addAuthor(author);
  b.reader.addArticle(article(2));
  assert.equal(records.size,0);
  await sync(a);
  assert.deepEqual(records.get(ref),{version:1,content:JSON.stringify(a.reader.read()),updated:123});
  await sync(b);
  assert.deepEqual(b.reader.read().articles.map(row=>row.title),['Essay 1','Essay 2']);
  assert.equal(b.reader.read().authors[0].handle,'sara');
  await sync(a);
  assert.deepEqual(a.reader.read(),b.reader.read());
  assert.equal(store.writes,2);
  a.reader.removeAuthor('sara');
  await sync(a);
  assert.equal(a.reader.read().authors.length,1);
  await sync({},true);
  assert.equal(records.size,0);
  assert.equal(a.reader.read().articles.length,2);
  assert.equal(b.reader.read().authors.length,1);
});

test('rejects invalid provenance, malformed lists and oversized unions without replacing either list',async()=>{
  const {sync,records,ref,store} = account();
  const a = device();
  a.reader.addArticle(article(1));
  const previous = a.storage.getItem(readingKey);
  for (const content of ['broken',JSON.stringify({version:1,articles:[{...article(2),url:'/admin/'}],authors:[]}),
    JSON.stringify({version:1,articles:[],authors:[{...author,url:'https://example.org/authors/sara/'}]})]) {
    records.set(ref,{version:1,content});
    await assert.rejects(sync(a),{code:'invalid-data'});
    assert.equal(a.storage.getItem(readingKey),previous);
    assert.equal(records.get(ref).content,content);
  }
  records.set(ref,{version:1,content:JSON.stringify({version:1,articles:Array.from({length:200},(_,i)=>article(i+2)),authors:[]})});
  await assert.rejects(sync(a),{code:'list-full'});
  assert.equal(store.writes,0);
  assert.equal(a.storage.getItem(readingKey),previous);
  records.clear();
  a.storage.setItem(readingKey,JSON.stringify({version:1,articles:[{...article(3),url:'https://elsewhere.test/blogs/essay-1/'}],authors:[]}));
  await assert.rejects(sync(a),{code:'invalid-data'});
  assert.equal(records.size,0);
});

test('Firestore retries pick up concurrent saves and stop a delete if the account list changes',async()=>{
  const {sync,records,ref,store} = account();
  const a = device(), b = device();
  a.reader.addArticle(article(1));
  b.reader.addArticle(article(2));
  store.retry = ()=> records.set(ref,{version:1,content:b.storage.getItem(readingKey)});
  await sync(a);
  assert.equal(a.reader.read().articles.length,2);
  b.reader.addAuthor(author);
  store.retry = ()=>records.set(ref,{version:1,content:b.storage.getItem(readingKey)});
  await assert.rejects(sync(a,true),{code:'list-changed'});
  assert.equal(records.get(ref).content,b.storage.getItem(readingKey));
});

test('offline, local quota and cross-tab changes allow retry without overwriting unsynced browser edits',async()=>{
  const {sync,records,store} = account();
  const a = device(), b = device();
  a.reader.addArticle(article(1));
  store.offline = true;
  await assert.rejects(sync(a),/Offline/);
  assert.equal(records.size,0);
  store.offline = false;
  await sync(a);
  await assert.rejects(sync({storage:{getItem:()=>null,setItem:()=>{throw new Error('Full');}}}),{code:'local-write'});
  store.afterCommit = ()=>b.reader.addArticle(article(2));
  await assert.rejects(sync(b),{code:'list-changed'});
  assert.equal(b.reader.read().articles[0].title,'Essay 2');
  store.afterCommit = null;
  await sync(b);
  assert.deepEqual(b.reader.read().articles.map(row=>row.title),['Essay 1','Essay 2']);
});

test('no account data is copied locally after sign-out or an account switch',async()=>{
  const {sync,controller,store,desk} = account();
  const a = device(), b = device();
  a.reader.addArticle(article(1));
  await sync(a);
  desk.connection.currentId = ()=>'other-user';
  await assert.rejects(sync(b),{code:'session-ended'});
  desk.connection.currentId = ()=>'reader';
  store.afterCommit = ()=>controller.abort();
  await assert.rejects(sync(b),{code:'session-ended'});
  assert.equal(b.storage.getItem(readingKey),null);
});
