import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planChanges, blobSHA } from './publisher/changes.mjs';
import { digest, profileFile } from '../assets/js/contributor-data.js';

// Exercise the same path that consumes an approved request from Firestore.
async function fixture() {
  const handle = 'sara';
  const data = {name:'Sara Khan',headline:'Writer',bio:'Fieldwork'};
  const file = profileFile({handle},data);
  const sha = blobSHA(file.text);
  const records = {
    'deskAccounts/owner': {role:'member',blocked:false},
    'deskAccounts/writer': {role:'member',blocked:false},
    'deskProfiles/writer': {handle,sha,data}
  };
  const db = { async read(path) { if (records[path]) return {path,data:records[path]}; } };
  const article = '_posts/2026-01-04-coast.html';
  const body = {
    [file.path]: file.text,
    [article]: '---\nauthor_handle: "sara"\n---\nAn essay',
    '_posts/2026-01-05-personal.md':'---\ntitle: "Personal"\n---\nA note',
    '_posts/2026-01-06-elsewhere.html':'---\nauthor_handle: "other"\n---\nAnother essay'
  };
  const files = new Map(Object.entries(body).map(([path,text])=>[path,blobSHA(text)]));
  const snapshot = {files,async text(path){return body[path];}};
  const ownerHash = await digest('reviewer/owner');
  const plan = (kind,fields,actor='owner') => planChanges(db,snapshot,{
    path:'deskJobs/test',data:{kind,actor,payload:{uid:'writer',sha,...fields}}
  },ownerHash);
  return {plan,records,files,file,article,data};
}

test('the publisher verifies Firebase roles before editing an author profile', async () => {
  const {plan,records,data,file} = await fixture();
  const update = {data:{...data,name:'Sara',handle:'other'}};
  await assert.rejects(plan('profile',update,'writer'),/access has changed/);
  const result = await plan('profile',update);
  assert.equal(result.changes[0].path,file.path);
  assert.match(result.changes[0].text,/title: "Sara"/);
  assert.equal(result.finish[0].data.handle,'sara');
  records['deskAccounts/writer'].role='admin';
  await assert.rejects(plan('profile',update),/Demote/);
  records['deskAccounts/owner'].blocked=true;
  await assert.rejects(plan('profile',update),/access has changed/);
});

for (const removePosts of [true,false]) test('profile removal preserves unrelated articles and ' +
  (removePosts ? 'removes the selected posts' : 'retains the author credit'),async()=>{
  const {plan,file,files,article} = await fixture();
  const request = {removePosts,confirm:'sara'};
  await assert.rejects(plan('remove',{...request,confirm:'wrong'}));
  const result = await plan('remove',request);
  assert.deepEqual(result.changes.map(c=>c.path),[file.path,article]);
  assert.equal(result.finish[0].data.status,'removed');
  if (removePosts) assert.equal(result.changes[1].text,undefined);
  else assert.match(result.changes[1].text,/author_credit: "Sara Khan"/);
  files.set(file.path,'a'.repeat(40));
  await assert.rejects(plan('remove',request),/file changed/);
});
