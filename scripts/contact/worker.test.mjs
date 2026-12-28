import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';

const env = {CONTACT_TO:'owner@example.org',TURNSTILE_SITE_KEY:'public',
  TURNSTILE_SECRET_KEY:'secret',RESEND_API_KEY:'mock'};
const origin = 'https://ilyasferozi.me';
const data = {name:'Visitor',email:'writer@example.org',token:'test',message:'Hello <b>world</b>',
  id:crypto.randomUUID()};
function run(fields={},method='POST',site=origin,config=env) {
  return worker.fetch(new Request('https://contact.ilyasferozi.me/submit',{
    method,headers:{Origin:site,'Content-Type':'application/json'},
    body:method==='POST'?JSON.stringify({...data,...fields}):undefined
  }),config);
}

test('CORS and public configuration reveal only the widget key',async()=>{
  assert.equal((await run({},'OPTIONS')).status,204);
  const res = await run({},'GET');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'),origin);
  assert.deepEqual(await res.json(),{sitekey:'public'});
  assert.equal((await run({},'GET',origin,{})).status,503);
});
test('Invalid requests do not contact either provider',async t=>{
  const mock=t.mock.method(globalThis,'fetch',()=>assert.fail());
  assert.equal((await run({},'POST','https://example.org')).status,403);
  for(const fields of [{name:' '},{message:''},{email:'a@b.co\r\nBcc: a@c.co'},
    {botcheck:true},{token:''},{id:'bad'},{message:'x'.repeat(70000)}])
    assert.equal((await run(fields)).status,400);
  assert.equal(mock.mock.callCount(),0);
});
const check={success:true,hostname:'ilyasferozi.me',action:'contact'};
test('Reject unverified tokens, foreign hosts and incorrect actions',async t=>{
  const mock=t.mock.method(globalThis,'fetch');
  for(const item of [{success:false},{hostname:'example.org'},{action:'signup'}]){
    mock.mock.mockImplementation(()=>Response.json({...check,...item}));
    assert.equal((await run()).status,403);
  }
  assert.equal(mock.mock.callCount(),3);
});
test('Only send to the private recipient and reuse the request ID on retry',async t=>{
  const sent=[];
  t.mock.method(globalThis,'fetch',(url,opts)=>{
    if(url.includes('siteverify')) return Response.json(check);
    assert.equal(url,'https://api.resend.com/emails');
    sent.push(opts);
    return sent.length===1 ? Response.json({error:'private details'},{status:403}) : Response.json({id:'accepted'});
  });
  const failed=await run();
  assert.equal(failed.status,502);
  assert.deepEqual(await failed.json(),{success:false});
  const response=await run({token:'fresh',to:'other@example.org',subject:'override'});
  assert.deepEqual(await response.json(),{success:true});
  assert.equal(sent[0].headers['Idempotency-Key'],sent[1].headers['Idempotency-Key']);
  const payload=JSON.parse(sent[1].body);
  assert.deepEqual(payload.to,[env.CONTACT_TO]);
  assert.equal(payload.reply_to,data.email);
  assert.equal(payload.subject,'New enquiry from ilyasferozi.me');
  assert.ok(payload.text.includes(data.message));
  assert.equal(payload.html,undefined);
});
