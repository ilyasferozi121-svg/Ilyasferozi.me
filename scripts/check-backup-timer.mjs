import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('./publisher/BackupTimer.gs', import.meta.url), 'utf8');
const main = 'Ilyasferozi.me', journal = 'Perspectives';
const sha = 'a'.repeat(40), next = 'b'.repeat(40);
const start = Date.UTC(2026,10,1,12,0);
const past = minutes => new Date(start - minutes*60000).toISOString();
const old = {status:'completed',created_at:past(60)};

function timer(options={}) {
  const state = {first:[old],second:[old],head:sha,revision:sha,now:start,...options};
  const props = new Map([['PUBLISHING_TOKEN','fixture-secret']]);
  const sent = [], requests = [], triggers = ['otherTimer'], logs = [];
  let locked = false;
  const response = (code,body) => ({getResponseCode:()=>code,getContentText:()=>body});
  const ok = object => response(200,JSON.stringify(object));
  const context = vm.createContext({
    console:{log:text=>logs.push(text)},
    Date:class extends Date { static now(){ return state.now; } },
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},
    LockService:{getScriptLock:()=>({tryLock:()=>locked?false:(locked=true),releaseLock:()=>{locked=false;}})},
    ScriptApp:{
      getProjectTriggers:()=>triggers.map(name=>({getHandlerFunction:()=>name})),
      deleteTrigger:t=>triggers.splice(triggers.indexOf(t.getHandlerFunction()),1),
      newTrigger:name=>({timeBased:()=>({everyMinutes:n=>({create(){
        assert.equal(n,1);
        if (state.installError) throw new Error('Trigger limit');
        triggers.push(name);
      }})})})
    },
    UrlFetchApp:{fetch(url,options) {
      requests.push(url);
      assert.equal(options.followRedirects,false);
      assert.equal(options.muteHttpExceptions,true);
      if (url.startsWith('https://perspectives.ilyasferozi.me/revision.txt?')) {
        assert.equal(options.headers,undefined);
        return response(200,state.revision);
      }
      const match = /^https:\/\/api\.github\.com\/repos\/ilyasferozi121-svg\/(Ilyasferozi\.me|Perspectives)\/(.*)$/.exec(url);
      assert.ok(match);
      const [,repo,path] = match;
      assert.equal(options.headers.Authorization,'Bearer fixture-secret');
      if (state.denied && repo===main && path.includes('/runs?')) return response(403,'private response');
      if (options.method === 'post') {
        assert.equal(path,'actions/workflows/publish.yml/dispatches');
        assert.deepEqual(JSON.parse(options.payload),{ref:'main'});
        sent.push(repo);
        if (state.lost === repo) throw new Error('fixture-secret request details');
        return response(204,'');
      }
      assert.equal(options.method,'get');
      if (path==='git/ref/heads/main') return ok({object:{sha:state.head}});
      if (path==='actions/workflows/publish.yml') return ok({state:state.disabled===repo?'disabled_manually':'active'});
      assert.match(path,/^actions\/workflows\/publish.yml\/runs\?branch=main/);
      return ok({workflow_runs:repo===main?state.first:state.second});
    }}
  });
  vm.runInContext(source,context);
  return {context,sent,props,triggers,requests,state,logs};
}

test('upgrading preserves the existing token and unrelated triggers, and tests cannot dispatch',()=>{
  const {context,sent,triggers,props,state}=timer();
  props.set('lastDispatch.'+main,String(start-100));
  props.set('verifiedPerspectivesRevision',sha+':'+start);
  const previous = new Map(props);
  triggers.push('checkPublishing','checkPublishing');
  context.installTimer();
  context.installTimer();
  assert.deepEqual(triggers,['otherTimer','checkPublishing']);
  assert.deepEqual(sent,[]);
  assert.deepEqual(props,previous);
  state.installError=true;
  assert.throws(()=>context.installTimer(),/Trigger limit/);
  assert.deepEqual(triggers,['otherTimer','checkPublishing']);
  state.installError=false;
  state.disabled=journal;
  assert.throws(()=>context.installTimer(),/disabled/);
  assert.deepEqual(triggers,['otherTimer','checkPublishing']);
  context.removeTimer();
  assert.deepEqual(triggers,['otherTimer']);
});

test('recheck the portfolio about every three minutes and wake a stale publication on a new commit',()=>{
  const {context,sent,state,requests}=timer();
  context.checkPublishing();
  assert.deepEqual(sent,[main]);
  requests.length=0;
  state.now+=60000;
  context.checkPublishing();
  assert.equal(requests.length,1);
  assert.match(requests[0],/git\/ref\/heads\/main$/);
  state.head=next;
  state.now+=60000;
  context.checkPublishing();
  assert.deepEqual(sent,[main,journal]);
  state.now+=60000;
  context.checkPublishing();
  context.checkPublishing();
  assert.deepEqual(sent,[main,journal,main]);
  state.revision=next;
  state.now+=2*60000;
  context.checkPublishing();
  assert.deepEqual(sent,[main,journal,main]);
});

test('a cached revision expires so a rollback is picked up even without a new commit',()=>{
  const {context,sent,state}=timer();
  context.checkPublishing();
  state.revision=next;
  state.now+=4*60000;
  context.checkPublishing();
  assert.deepEqual(sent,[main,main]);
  state.now+=60000;
  context.checkPublishing();
  assert.deepEqual(sent,[main,main,journal]);
});

test('active runs, including earlier queue entries, and recent checks prevent dispatch',()=>{
  for (const status of ['queued','in_progress','waiting','completed']) {
    const row={status,created_at:past(status==='completed'?1:30)};
    const rows=status==='completed'?[row]:[old,row];
    const {context,sent}=timer({first:rows,second:rows,revision:next});
    context.checkPublishing();
    assert.deepEqual(sent,[]);
  }
});

test('a failed check releases the lock and does not expose credentials or block the other site',()=>{
  const {context,sent,props}=timer({denied:true,revision:next});
  assert.throws(()=>context.checkPublishing(),error=>/403/.test(error.message)&&!/fixture-secret|private response/.test(error.message));
  assert.deepEqual(sent,[journal]);
  props.clear();
  assert.throws(()=>context.checkPublishing(),/Set PUBLISHING_TOKEN/);
  assert.throws(()=>timer({revision:'invalid'}).context.testConnection(),/Cannot verify/);
  assert.throws(()=>timer({head:'invalid'}).context.checkPublishing(),/Unexpected portfolio/);
});

test('a lost dispatch response and overlapping triggers cannot duplicate the request',()=>{
  const {context,sent,requests,state,logs}=timer({lost:main,revision:next});
  const previous=context.LockService.getScriptLock();
  previous.tryLock(10);
  context.checkPublishing();
  assert.equal(requests.length,0);
  previous.releaseLock();
  assert.throws(()=>context.checkPublishing(),e=>/connection failed/.test(e.message)&&!/fixture-secret/.test(e.message));
  assert.deepEqual(sent,[main,journal]);
  requests.length=0;
  state.now+=60000;
  context.checkPublishing();
  assert.equal(requests.length,0);
  assert.deepEqual(sent,[main,journal]);
  assert.doesNotMatch(logs.join(' '),/fixture-secret/);
});

test('stalled and failed jobs raise alerts, then become eligible for a retry',()=>{
  const stalled = {created_at:past(60),status:'in_progress'};
  const failed = {created_at:past(2),status:'completed',conclusion:'failure'};
  assert.throws(()=>timer({first:[stalled]}).context.checkPublishing(),/over 45 minutes/);
  const {context,state,sent}=timer({first:[failed]});
  assert.throws(()=>context.checkPublishing(),/publishing failed/);
  assert.deepEqual(sent,[]);
  state.now+=7*60000;
  context.checkPublishing();
  assert.deepEqual(sent,[main]);
  assert.throws(()=>timer({second:[{...failed,conclusion:'timed_out'}]}).context.checkPublishing(),/publishing failed/);
  assert.throws(()=>timer({first:[{status:'completed',created_at:'unknown'}]}).context.checkPublishing(),/history/);
});

test('invalid release responses and disabled workflows cannot request publication',()=>{
  for (const options of [{revision:'502'}, {revision:next,disabled:journal}]) {
    const {context,sent}=timer(options);
    assert.throws(()=>context.checkPublishing(),/Cannot verify|disabled/);
    assert.deepEqual(sent,[main]);
  }
});

test('a full simulated day bounds idle URL fetches and never rebuilds a current publication',()=>{
  const {context,state,sent,requests}=timer();
  for (let i=0;i<1440;i++) {
    context.checkPublishing();
    state.now+=60000;
  }
  assert.equal(sent.length,480);
  assert.ok(sent.every(r=>r===main));
  assert.equal(requests.filter(url=>url.includes('revision.txt')).length,288);
  assert.ok(requests.length<=3500,'daily fetch count '+requests.length);
});
