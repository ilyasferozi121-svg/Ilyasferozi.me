import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planChanges, blobSHA } from './publisher/changes.mjs';
import { digest, profileFile } from '../assets/js/contributor-data.js';
import { photo } from './photo-fixture.mjs';

// Exercise the same path that consumes an approved request from Firestore.
async function fixture(extra = {}, sectionPages = false) {
  const handle = 'sara';
  const data = {name:'Sara Khan',headline:'Writer',bio:'Fieldwork',...extra};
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
    ...(sectionPages && Object.fromEntries(file.pages.map(file=>[file.path,file.text]))),
    [article]: '---\nauthor_handle: "sara"\n---\nAn essay',
    '_posts/2026-01-05-personal.md':'---\ntitle: "Personal"\n---\nA note',
    '_posts/2026-01-06-elsewhere.html':'---\nauthor_handle: "other"\n---\nAnother essay'
  };
  const files = new Map(Object.entries(body).map(([path,text])=>[path,blobSHA(text)]));
  const snapshot = {files,async text(path){return body[path];}};
  const ownerHash = await digest('reviewer/owner');
  const plan = (kind,fields,actor='owner') => planChanges(db,snapshot,{
    path:'deskJobs/test',data:{kind,actor,created:new Date('2026-05-01T09:30:00Z'),payload:{uid:'writer',sha,...fields}}
  },ownerHash);
  return {plan,records,files,file,article,data,body};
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

test('profile edits retain private catalog data while atomically replacing all public pages', async () => {
  const details = {schemaVersion:2,contact:{professionalEmail:'private@example.org'},projects:[{title:'Published project'}]};
  const {plan,data} = await fixture({details});
  const {details: ignored,...oldClient} = data;
  const result = await plan('profile',{data:{...oldClient,name:'Sara Updated'}});
  assert.equal(result.changes.length,5);
  assert.equal(result.finish[0].data.data.details.contact.professionalEmail,'private@example.org');
  assert.equal(result.finish[0].data.data.details.projects[0].title,'Published project');
  assert.doesNotMatch(result.changes.map(file=>file.text).join('\n'),/private@example/);
  assert.match(result.changes[0].text,/last_modified_at: "2026-05-01T09:30:00.000Z"/);
  assert.deepEqual(result.changes.slice(1).map(file=>file.path),['writing','background','work','connect'].map(section=>
    'author-pages/sara/'+section+'.html'));
});

test('profile approval uses the independently reviewed snapshot and preserves private data', async () => {
  const {plan,records,data} = await fixture();
  records['deskSubmissions/profile-writer'] = {uid:'writer',kind:'profile',status:'publishing',version:2,event:'test',
    updated:new Date('2026-04-30T12:00:00Z'),data:{...data,photo,details:{schemaVersion:2,
      projects:[{title:'Reviewed project'},{title:'Private project',visibility:'private'}]}}};
  const result = await plan('review',{id:'profile-writer',version:2,data:{...data,name:'Injected name'}});
  assert.equal(result.changes.length,5);
  assert.match(result.changes[0].text,/Reviewed project/);
  assert.doesNotMatch(result.changes.map(file=>file.text).join('\n'),/Injected name|Private project/);
  assert.equal(result.finish[0].data.data.details.projects.length,2);
  assert.equal(result.finish[1].data.status,'approved');
  await assert.rejects(plan('review',{id:'profile-writer',version:1}),/no longer pending/);
});

test('removing an author removes all owned section pages and keeps unrelated files', async () => {
  const {plan,file,files,article} = await fixture({},true);
  files.set('author-pages/other/work.html','a'.repeat(40));
  const result = await plan('remove',{removePosts:false,confirm:'sara'});
  assert.deepEqual(result.changes.map(file=>file.path),[file.path,...file.pages.map(file=>file.path),article]);
  assert.ok(!result.changes.some(file=>file.path==='author-pages/other/work.html'));
  assert.match(result.changes.at(-1).text,/author_credit: "Sara Khan"/);
});

test('profile changes refuse to replace or delete unrelated and customized sibling files', async () => {
  const {plan,data,files,body,file} = await fixture({},true);
  const path = 'author-pages/sara/work.html';
  body[path] = '<h1>A separately maintained page</h1>';
  files.set(path,blobSHA(body[path]));
  await assert.rejects(plan('profile',{data}),/section page was customized/);
  await assert.rejects(plan('remove',{removePosts:false,confirm:'sara'}),/section page was customized/);
  body[path] = file.pages.find(page=>page.path===path).text + '\nA manual addition\n';
  files.set(path,blobSHA(body[path]));
  await assert.rejects(plan('profile',{data}),/section page was customized/);
  body[path] = file.pages.find(page=>page.path===path).text;
  files.set(path,blobSHA(body[path]));
  assert.equal((await plan('profile',{data})).changes.length,5);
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
