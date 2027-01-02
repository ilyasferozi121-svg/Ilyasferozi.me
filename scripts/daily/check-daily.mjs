// Simulate Apps Script and Google APIs. No contact with cloud accounts.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gzipSync, gunzipSync} from 'node:zlib';
import vm from 'node:vm';

const src = readFileSync(new URL('DailyBackup.gs',import.meta.url),'utf8');
const id = 'my-website-86ff5';
const source = 'projects/'+id+'/databases/(default)/documents';
const roots = ['deskAccounts', 'deskCheck', 'deskEvents', 'deskJobs', 'deskMail',
  'deskProfiles', 'deskSubmissions', 'deskSystem'];
const fields = {value:{stringValue:'example — private test data'}, big:{integerValue:'9007199254740993'}};
const documents = Object.fromEntries([
  ...roots.map(r=>r+'/example'), 'deskAccounts/abc/library/part', 'deskAccounts/abc/preferences/reading',
  'deskJobs/example/parts/0','deskSubmissions/post/media/current',
  ...Array.from({length:30},(_,n)=>'deskAccounts/sample-'+n)
].map(path=>[path,fields]));
const stamp = '2027-01-02T14:00:00.001Z';
const digest = input => createHash('sha256').update(Buffer.from(input)).digest();
const signed = input => Array.from(new Int8Array(Buffer.from(input)));
function blob(input) {
  const bytes = Buffer.from(input);
  return {getBytes:()=>signed(bytes),getDataAsString:()=>bytes.toString('utf8')};
}
function fixture(opts={}) {
  const state={day:0,plan:{projectId:id,billingEnabled:false},documents,reads:0,requests:0,logs:[],...opts};
  const props = new Map([['BACKUP_KEY',randomBytes(32).toString('hex')]]);
  const files = new Map(), timers = [{fn:'other',getHandlerFunction(){return this.fn;}}];
  const flags = {getProperty:k=>props.get(k)??null,setProperty(k,v){props.set(k,v);}};
  const lock = {tryLock:()=>state.locked?false:(state.locked=true),releaseLock:()=>{state.locked=false;}};
  const drive = {
    create(meta,data,options) {
      assert.ok(options.ignoreDefaultVisibility);
      const content = data && Buffer.from(data.getBytes());
      const file={...meta,id:'doc-'+files.size,ownedByMe:true,shared:false,trashed:false,content,
        sha256Checksum:!state.omitDigest && content ? digest(content).toString('hex') : undefined};
      files.set(file.id,file);return file;
    },
    get:k=>files.get(k),update(change,k){assert.equal(change.trashed,true);files.get(k).trashed=true;}
  };
  function response(obj,status=200) {
    return {getResponseCode:()=>status,getContentText:()=>JSON.stringify(obj),getContent:()=>signed(obj)};
  }
  function fetch(url,options) {
    ++state.requests;
    assert.equal(options.followRedirects,false);
    assert.equal(options.headers.Authorization,'Bearer mock');
    if (url.startsWith('https://www.googleapis.com/drive/v3/files/')) {
      assert.equal(options.method,undefined);
      const file=files.get(new URL(url).pathname.split('/').at(-1));
      return response(state.broken ? Buffer.from('truncated') : file.content);
    }
    assert.equal(options.headers['X-Goog-User-Project'],id);
    if(url==='https://cloudbilling.googleapis.com/v1/projects/'+id+'/billingInfo') {
      assert.equal(options.method,'get');
      return response(state.plan,state.planStatus);
    }
    ++state.reads;
    assert.equal(options.method,'post');
    const payload=JSON.parse(options.payload), endpoint='https://firestore.googleapis.com/v1/'+source+':';
    if(url===endpoint+'batchGet') {
      assert.deepEqual(payload.documents,[source+'/deskSystem/publisher']);
      return response([{readTime:stamp}]);
    }
    assert.equal(url,endpoint+'runQuery');
    const q=payload.structuredQuery, group=q.from[0].collectionId;
    assert.equal(q.from[0].allDescendants,!roots.includes(group));
    assert.equal(payload.readTime,stamp);
    if(state.denied)return response({secret:'private test data'},403);
    if(state.invalid)return response(state.invalid);
    if(q.startAt)assert.equal(q.startAt.before,false);
    const last=q.startAt?.values[0].referenceValue||'';
    const page=Object.keys(state.documents).sort().filter(k=>k.split('/').at(-2)===group &&
      (state.repeat || source+'/'+k>last)).slice(0,q.limit).map(k=>({
        document:{name:source+'/'+k,fields:state.documents[k]},readTime:stamp}));
    return response(page.length?page:[{readTime:stamp}]);
  }
  const time = {atHour(n){assert.equal(n,3);return this;},everyDays(n){assert.equal(n,1);return this;},
    inTimezone(z){assert.equal(z,'Asia/Karachi');return this;},
    create(){if(state.failInstall)throw Error('trigger limit');timers.push({fn:'dailyBackup',getHandlerFunction(){return this.fn;}});}};
  const log=x=>state.logs.push(x);
  const ctx = vm.createContext({
    console:{log,warn:log},Drive:{Files:drive},UrlFetchApp:{fetch},LockService:{getScriptLock:()=>lock},
    PropertiesService:{getScriptProperties:()=>flags},
    ScriptApp:{getOAuthToken:()=>'mock',getProjectTriggers:()=>[...timers],
      newTrigger(fn){assert.equal(fn,'dailyBackup');return {timeBased:()=>time};},
      deleteTrigger(t){timers.splice(timers.indexOf(t),1);}},
    Utilities:{formatDate:()=> '2027-01-'+String(state.day+1).padStart(2,'0'),getUuid:randomUUID,
      newBlob:blob, gzip:b=>blob(gzipSync(Buffer.from(b.getBytes()))),ungzip:b=>blob(gunzipSync(Buffer.from(b.getBytes()))),
      DigestAlgorithm:{SHA_256:1},Charset:{UTF_8:1},computeDigest:(alg,x)=>signed(digest(x))}
  });
  vm.runInContext(src,ctx);
  return {ctx,state,files,props,timers,active:()=>Array.from(files.values()).filter(f=>f.content&&!f.trashed)};
}

if(process.argv[2]==='--fixture') {
  // Ephemeral, synthetic fixture for the offline browser round trip.
  const t=fixture();
  t.ctx.installDailyBackup();
  process.stdout.write(JSON.stringify({bytes:t.active()[0].content.toString('base64'),
    key:t.props.get('BACKUP_KEY'),source,documents}));
} else {
  test('the installer verifies all collections before installing, leaves unrelated triggers, and can be stopped',()=>{
    const t=fixture();
    t.ctx.installDailyBackup();
    assert.equal(t.state.reads,14);
    t.ctx.installDailyBackup();
    assert.equal(t.state.reads,14);
    assert.equal(t.active().length,1);
    assert.deepEqual(t.timers.map(t=>t.fn),['other','dailyBackup']);
    t.state.failInstall=true;
    assert.throws(()=>t.ctx.installDailyBackup(),/trigger limit/);
    assert.deepEqual(t.timers.map(t=>t.fn),['other','dailyBackup']);
    assert.ok(!t.state.logs.join('').includes(t.props.get('BACKUP_KEY')));
    assert.doesNotMatch(t.state.logs.join(''),/private test data/);
    t.ctx.stopDailyBackup();
    assert.deepEqual(t.timers.map(t=>t.fn),['other']);
    assert.equal(t.active().length,1);
  });
  test('stops on unknown billing, a linked billing account or a mismatched project before reading documents',()=>{
    for(const plan of [null,{}, {billingEnabled:false},{projectId:id,billingEnabled:true},
      {projectId:id,billingEnabled:false,billingAccountName:'linked'}]) {
      const t=fixture({plan});
      assert.throws(()=>t.ctx.installDailyBackup(),/Stopped/);
      assert.equal(t.state.reads,0);
      assert.equal(t.files.size,0);
      assert.equal(t.timers.length,1);
    }
    const t=fixture({planStatus:403});
    assert.throws(()=>t.ctx.dailyBackup(),/Cannot check billing.*403/);
    assert.equal(t.state.reads,0);
  });
  test('overlap, missing keys, key changes and shared destinations stop before further database reads',()=>{
    const t=fixture({locked:true});
    assert.throws(()=>t.ctx.dailyBackup(),/progress/);
    t.state.locked=false;
    const k=t.props.get('BACKUP_KEY');
    t.props.delete('BACKUP_KEY');
    assert.throws(()=>t.ctx.dailyBackup(),/BACKUP_KEY/);
    assert.equal(t.state.requests,0);
    t.props.set('BACKUP_KEY',k);
    t.ctx.dailyBackup();
    ++t.state.day;
    t.props.set('BACKUP_KEY',randomBytes(32).toString('hex'));
    assert.throws(()=>t.ctx.dailyBackup(),/Key changed/);
    t.props.set('BACKUP_KEY',k);
    t.files.get(t.props.get('BACKUP_FOLDER')).shared=true;
    assert.throws(()=>t.ctx.dailyBackup(),/Restricted/);
    assert.equal(t.state.reads,14);
  });
  test('missing Drive checksum uses file contents for verification and safe rotation',()=>{
    const t=fixture({omitDigest:true});
    t.ctx.installDailyBackup();
    const first=t.active()[0];
    assert.equal(first.sha256Checksum,undefined);
    first.content[0]^=1;
    assert.throws(()=>t.ctx.dailyBackup(),/readback/);
    for(let i=1;i<=15;i++){t.state.day=i;t.ctx.dailyBackup();}
    assert.equal(first.trashed,false);
    const second=Array.from(t.files.values()).find(f=>f.name==='desk-2027-01-02.json.gz.nacl');
    assert.equal(second.trashed,true);
    const latest=t.active().at(-1);
    latest.sha256Checksum='changed';
    assert.throws(()=>t.ctx.dailyBackup(),/changed or moved/);
  });
  test('readback failure does not install a trigger or mark the file verified',()=>{
    const t=fixture({broken:true});
    assert.throws(()=>t.ctx.installDailyBackup(),/readback/);
    assert.equal(t.timers.length,1);
    assert.equal(t.props.has('BACKUP_HISTORY'),false);
  });
  test('failed or partial exports never rotate older copies or leak a service response',()=>{
    for(const [patch,pattern] of [[{repeat:true},/duplicate/],[{invalid:[{}]},/Unexpected/],
      [{documents:{}},/No desk/],[{denied:true},/Database read failed.*403/],
      [{documents:{'deskProfiles/unexpected/library/x':{}}},/Unexpected/]]) {
      const t=fixture();
      t.ctx.installDailyBackup();
      const prev=t.props.get('BACKUP_HISTORY');
      Object.assign(t.state,patch,{day:1});
      assert.throws(()=>t.ctx.dailyBackup(),err=>pattern.test(err.message)&&!err.message.includes('private test data'));
      assert.equal(t.active().length,1);
      assert.equal(t.props.get('BACKUP_HISTORY'),prev);
    }
  });
  test('document and byte limits stop instead of silently truncating records',()=>{
    for(const [key,pattern] of [['LIMIT',/Document cap/],['BYTES',/exceeds/]]) {
      const t=fixture();
      const ctx=vm.createContext({...t.ctx});
      vm.runInContext(src.replace(new RegExp('const '+key+' = [^;]+;'),'const '+key+' = 2;'),ctx);
      assert.throws(()=>ctx.dailyBackup(),pattern);
      assert.equal(t.active().length,0);
    }
  });
  test('rolling 14 verified copies retain moved items and unrelated files, unique nonces and last successful copies',()=>{
    const t=fixture();
    for(let day=0;day<14;day++) {t.state.day=day;t.ctx.dailyBackup();}
    const prior=t.active();
    assert.equal(prior.length,14);
    assert.equal(new Set(prior.map(f=>f.content.subarray(0,24).toString('hex'))).size,14);
    prior[0].parents=['elsewhere'];
    t.state.day=14;
    t.ctx.dailyBackup();
    assert.equal(prior[0].trashed,false);
    t.state.day=15;
    t.ctx.dailyBackup();
    assert.equal(prior[1].trashed,true);
    assert.equal(JSON.parse(t.props.get('BACKUP_HISTORY')).length,14);
    t.state.day=16;t.state.broken=true;
    assert.throws(()=>t.ctx.dailyBackup(),/readback/);
    assert.equal(prior[2].trashed,false);
  });
}
