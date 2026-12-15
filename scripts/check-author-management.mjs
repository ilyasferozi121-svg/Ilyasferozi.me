import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Desk, restrictionPath } from '../assets/js/contributor-github.js?v=4';
import { AuthorDirectory } from '../assets/js/author-directory.js';
import { encode, publication, profileFile } from '../assets/js/contributor-data.js?v=4';

function repository(t) {
  const gh = new Desk('test');
  gh.user = { admin:true, id:231227306 };
  const files = new Map();
  const hash = text => createHash('sha1').update(text).digest('hex');
  const put = ({path,text}) => files.set(path, {path, text, sha:hash(text), mode:'100644', type:'blob'});
  let version = 1;
  let updates = 0;
  let tree;
  for (const [handle,id] of [['sara',22], ['reem',23]]) {
    const author = {handle, github_id:id};
    put(profileFile(author, {name:handle,headline:'Writer',bio:'Author bio'}));
    for (const number of [id*2,id*2+1]) put(publication({ handle, userId:id, kind:'post',number,created:'2026-01-02',
      data:{title:handle + ' article',summary:'Notes',body:'An essay.'} }, author));
  }
  put({path:'_posts/2026-01-01-editor.md',text:'---\ntitle: Editor\n---\nOwner writing'});
  t.mock.method(gh, 'github', async (path, method = 'GET', body) => {
    const endpoint = path.split('/Ilyasferozi.me/')[1].split('?')[0];
    const head = hash(String(version));
    if (endpoint === 'commits/main') return {sha:head,commit:{tree:{sha:hash(head)}}};
    if (endpoint.startsWith('git/trees/')) return {sha:hash(head), tree:[...files.values()]};
    if (endpoint.startsWith('git/blobs/')) {
      const file = [...files.values()].find(file => endpoint.endsWith(file.sha));
      return {sha:file.sha,content:encode(file.text),encoding:'base64'};
    }
    if (endpoint.startsWith('contents/')) {
      const name = endpoint.slice(9);
      const file = files.get(name);
      if (method === 'GET') return file ? {sha:file.sha,content:encode(file.text)} : null;
      assert.equal(body.sha,file.sha);
      put({path:name,text:Buffer.from(body.content,'base64').toString()});
      version++;
      return {commit:{sha:hash(String(version))},content:files.get(name)};
    }
    if (endpoint === 'git/trees') {
      assert.equal(body.base_tree,hash(head));
      tree = body.tree;
      return {sha:hash(JSON.stringify(tree))};
    }
    if (endpoint === 'git/commits') {
      assert.deepEqual(body.parents,[head]);
      assert.equal(body.tree,hash(JSON.stringify(tree)));
      return {sha:hash(String(version+1))};
    }
    assert.equal(endpoint, 'git/refs/heads/main');
    assert.equal(method,'PATCH');
    assert.equal(body.force,false);
    assert.equal(body.sha,hash(String(++version)));
    updates++;
    for (const change of tree) {
      if (change.sha === null) files.delete(change.path);
      else put({path:change.path,text:change.content});
    }
    return {object:{sha:body.sha}};
  });
  return {gh,files,put,advance:()=>version++,updates:()=>updates};
}

test('owner edits preserve identity, suspensions block submission and only active authors can return',async t => {
  const {gh,files} = repository(t);
  assert.throws(() => new AuthorDirectory({user:{admin:false}}),/Owner/);
  const directory = new AuthorDirectory(gh);
  const load = async () => (await directory.load()).find(author=>author.handle==='sara');
  const sara = await load();
  assert.equal(sara.posts.length,2);
  await directory.edit(sara,{...sara.data,name:'Sara Khan'});
  assert.match(files.get('_authors/sara.html').text,/github_id: 22/);
  assert.equal((await load()).data.name,'Sara Khan');
  await directory.setSuspended(await load(),true);
  assert.equal(await gh.restriction(22),'suspended');
  gh.user={admin:false,id:22,login:'sara'};
  await assert.rejects(gh.prepare({kind:'profile'}, {}, true), /cannot submit/);
  gh.user={admin:true,id:231227306};
  await directory.setSuspended(await load(),false);
  assert.equal(await gh.restriction(22),null);
});

for (const choice of ['keep','remove']) test('one guarded commit to delete a profile and ' + choice + ' only its articles',async t => {
  const {gh,files,advance,updates} = repository(t);
  const directory = new AuthorDirectory(gh);
  const load = async () => (await directory.load()).find(author=>author.handle==='sara');
  const original = await load();
  const unchanged = [...files.values()].filter(file=>!file.path.includes('sara') && !file.text.includes('sara'));
  await assert.rejects(directory.remove(original,choice,'wrong'), /Confirm/);
  await assert.rejects(directory.remove(original,'invalid','sara'), /Confirm/);
  advance();
  await assert.rejects(directory.remove(original,choice,'sara'),/changed/);
  assert.equal(updates(),0);
  await directory.remove(await load(),choice,'sara');
  assert.equal(updates(),1);
  assert.equal(files.has('_authors/sara.html'),false);
  assert.equal(JSON.parse(files.get(await restrictionPath(22)).text).status,'removed');
  for (const post of original.posts) {
    if (choice==='keep') {
      assert.match(files.get(post.path).text,/author_credit: "sara"/);
      assert.doesNotMatch(files.get(post.path).text,/author_handle/);
    } else assert.ok(!files.has(post.path));
  }
  for (const file of unchanged) assert.equal(files.get(file.path),file);
  assert.equal((await directory.load()).length,1);
});

test('interrupted Google removal can finish after a reload without writing to GitHub twice', async t => {
  const {gh,put,updates,files} = repository(t);
  const {digest} = await import('../assets/js/contributor-data.js?v=4');
  const uid = 'google-account';
  const handle = 'sara-' + (await digest('author/' + uid)).slice(0,12);
  const data = {name:'Sara',headline:'Teacher',bio:'Public bio'};
  const profile = profileFile({handle},data);
  put(profile);
  let account = {handle,uid,data,sha:files.get(profile.path).sha};
  let interrupted = true;
  const reviewer = {
    user:{admin:true}, google:true, publishingDesk:gh,
    async accounts() { return account.status === 'removed' ? [] : [account]; },
    async checkPublishing(id) { assert.equal(id, uid); },
    async changeAccount(previous,update) {
      assert.equal(previous.status,account.status);
      if (update.status==='removed' && interrupted) {
        interrupted = false;
        throw new Error('connection interrupted');
      }
      account = {...account,...update};
      return account;
    }
  };
  const load = async () => {
    const directory = new AuthorDirectory(reviewer);
    const entry = (await directory.load()).find(author=>author.handle===handle);
    return {directory,entry};
  };
  const first = await load();
  await assert.rejects(first.directory.remove(first.entry,'keep',handle),/interrupted/);
  assert.equal(account.status,'removing');
  assert.ok(!files.has(profile.path));
  const retry = await load();
  assert.equal(retry.entry.missing,true);
  await retry.directory.remove(retry.entry,'keep',handle);
  assert.equal(account.status,'removed');
  assert.equal(updates(),1);
  assert.equal((await load()).entry,undefined);
});
