import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GoogleDesk, readPage, recordsById } from '../../assets/js/contributor-firebase.js';

// Model Firestore page boundaries, including ties in the sort field, without
// touching a real database. desk.test.mjs covers scoped reads in the emulator.
function fixture({unindexed=false, failure}={}) {
  const queries = [];
  const updated = {toMillis:()=>1};
  const all = Array.from({length:46},(_,n)=>({
    id:'entry-'+String(n).padStart(2,'0'),
    data:()=>({kind:'post',status:'pending',updated,uid:'user-'+(n%8)})
  }));
  const store = {
    collection:(_,name)=>name,
    query:(name,...filters)=>({name,filters}),
    where:(key,op,value)=>({key,op,value}),
    orderBy:key=>({order:key}),
    startAfter:doc=>({doc}),
    limit:size=>({size}),
    documentId:()=>'id',
    async getDocs(q) {
      queries.push(q);
      if (failure) throw failure;
      if (q.name === 'deskProfiles') {
        return {docs:q.filters[0].value.map(id=>({id,data:()=>({data:{name:id}})}))};
      }
      if (unindexed && q.filters.some(f=>f.order)) throw {code:'failed-precondition'};
      const cursor = q.filters.find(f=>f.doc)?.doc;
      const start = cursor ? all.indexOf(cursor)+1 : 0;
      const {size} = q.filters.find(f=>f.size);
      return {docs:all.slice(start,start+size)};
    }
  };
  const desk = new GoogleDesk({store},{});
  desk.user = {admin:true,id:'editor'};
  return {desk,queries,all};
}

for (const unindexed of [false,true]) test('cursor pages keep review scope with '+(unindexed ? 'default ordering' : 'date ordering'), async()=>{
  const {desk,queries,all} = fixture({unindexed});
  let next;
  const ids = [];
  do {
    const page = await desk.itemPage('submissions',next);
    assert.ok(page.items.length<=20);
    assert.ok(page.items.every(item=>item.author===item.uid));
    ids.push(...page.items.map(item=>item.id));
    next = page.next;
  } while (next);
  assert.deepEqual(ids,all.map(doc=>doc.id));
  const reads = queries.filter(q=>q.name==='deskSubmissions');
  assert.equal(reads.length,unindexed?4:3);
  for (const {filters} of reads) {
    assert.equal(filters.find(f=>f.size)?.size,21);
    assert.deepEqual(filters.find(f=>f.key==='status').value,['pending','publishing']);
    assert.equal(filters.find(f=>f.key==='kind').value,'post');
  }
  const joins = queries.filter(q=>q.name==='deskProfiles');
  assert.equal(joins.length,3);
  assert.ok(joins.every(q=>q.filters[0].value.length<=8));
});

test('short joins are batched, empty joins cost no reads and unrelated errors never broaden a query',async()=>{
  const {desk,queries} = fixture();
  await recordsById(desk,'deskProfiles',[]);
  assert.equal(queries.length,0);
  const ids = Array.from({length:41},(_,i)=>String(i));
  const profiles = await recordsById(desk,'deskProfiles',[...ids,...ids]);
  assert.equal(profiles.size,41);
  assert.deepEqual(queries.map(q=>q.filters[0].value.length),[20,20,1]);
  const broken = fixture({failure:{code:'unavailable'}});
  await assert.rejects(readPage(broken.desk,'deskAccounts',[],null,['name','asc']),{code:'unavailable'});
  assert.equal(broken.queries.length,1);
});
