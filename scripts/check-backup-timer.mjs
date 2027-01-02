import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('./publisher/BackupTimer.gs', import.meta.url), 'utf8');
const main = 'Ilyasferozi.me', journal = 'Perspectives';
const sha = 'a'.repeat(40);
const past = minutes => new Date(Date.now() - minutes*60000).toISOString();
const old = {status:'completed',created_at:past(60)};

function timer({first=old,second=old,revision=sha,denied=false}={}) {
  const props = new Map([['PUBLISHING_TOKEN','fixture-secret']]);
  const sent = [], triggers = ['otherTimer'];
  let locked = false;
  const response = (code,body) => ({getResponseCode:()=>code,getContentText:()=>body});
  const ok = object => response(200,JSON.stringify(object));
  const context = vm.createContext({
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},
    LockService:{getScriptLock:()=>({tryLock:()=>locked?false:(locked=true),releaseLock:()=>{locked=false;}})},
    ScriptApp:{
      getProjectTriggers:()=>triggers.map(name=>({getHandlerFunction:()=>name})),
      deleteTrigger:t=>triggers.splice(triggers.indexOf(t.getHandlerFunction()),1),
      newTrigger:name=>({timeBased:()=>({everyMinutes:n=>({create(){
        assert.equal(n,5);triggers.push(name);
      }})})})
    },
    UrlFetchApp:{fetch(url,options) {
      assert.equal(options.followRedirects,false);
      if (url.startsWith('https://perspectives.ilyasferozi.me/revision.txt?')) {
        assert.equal(options.headers,undefined);
        return response(200,revision);
      }
      const match = /^https:\/\/api\.github\.com\/repos\/ilyasferozi121-svg\/(Ilyasferozi\.me|Perspectives)\/(.*)$/.exec(url);
      assert.ok(match);
      const [,repo,path] = match;
      assert.equal(options.headers.Authorization,'Bearer fixture-secret');
      if (denied && repo===main && path.includes('/runs?')) return response(403,'private response');
      if (options.method === 'post') {
        assert.equal(path,'actions/workflows/publish.yml/dispatches');
        assert.deepEqual(JSON.parse(options.payload),{ref:'main'});
        sent.push(repo);
        return response(204,'');
      }
      if (path==='commits/main') return ok({sha});
      if (path==='actions/workflows/publish.yml') return ok({state:'active'});
      assert.match(path,/^actions\/workflows\/publish.yml\/runs\?branch=main/);
      return ok({workflow_runs:[repo===main?first:second]});
    }}
  });
  vm.runInContext(source,context);
  return {context,sent,props,triggers};
}

test('timer installation is idempotent, read-only on GitHub and preserves unrelated triggers',()=>{
  const {context,sent,triggers}=timer();
  context.installTimer();
  context.installTimer();
  assert.deepEqual(triggers,['otherTimer','checkPublishing']);
  assert.deepEqual(sent,[]);
  context.removeTimer();
  assert.deepEqual(triggers,['otherTimer']);
});
test('backup dispatches only overdue checks and stale releases, with duplicate protection',()=>{
  const {context,sent}=timer({revision:'b'.repeat(40)});
  context.checkPublishing();
  context.checkPublishing();
  assert.deepEqual(sent,[main,journal]);
  const current=timer();
  current.context.checkPublishing();
  assert.deepEqual(current.sent,[main]);
});
test('backup skips active and recent checks',()=>{
  for (const status of ['queued','in_progress','waiting','completed']) {
    const row={status,created_at:past(status==='completed'?1:30)};
    const {context,sent}=timer({first:row,second:row,revision:'b'.repeat(40)});
    context.checkPublishing();
    assert.deepEqual(sent,[]);
  }
});
test('a failed check releases the lock and does not expose credentials or block the other site',()=>{
  const {context,sent,props}=timer({denied:true,revision:'b'.repeat(40)});
  assert.throws(()=>context.checkPublishing(),error=>/403/.test(error.message)&&!/fixture-secret|private response/.test(error.message));
  assert.deepEqual(sent,[journal]);
  props.clear();
  assert.throws(()=>context.checkPublishing(),/Set PUBLISHING_TOKEN/);
  assert.throws(()=>timer({revision:'invalid'}).context.testConnection(),/Cannot verify/);
});
test('alert on stalled or failed runs while allowing normal retries',()=>{
  const stalled = {created_at:past(60),status:'in_progress'};
  const failed = {created_at:past(2),status:'completed',conclusion:'failure'};
  assert.throws(()=>timer({first:stalled}).context.checkPublishing(),/over 45 minutes/);
  assert.throws(()=>timer({first:failed}).context.checkPublishing(),/publishing failed/);
  const retry=timer({first:{...failed,created_at:past(12)}});
  retry.context.checkPublishing();
  assert.deepEqual(retry.sent,[main]);
});
