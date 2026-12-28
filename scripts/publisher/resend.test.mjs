import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resend, validAddress } from './resend.mjs';

const config = {apiKey:'re_test_example', from:'desk@example.org', replyTo:'editors@example.org'};
const message = {
  to:'writer+desk@example.org', subject:'Submission reviewed',
  text:'Private feedback', html:'<p>Private feedback</p>', key:'review/abc-123:2'
};

test('Accept a single plain mailbox with bounded local part and DNS labels', () => {
  for (const address of ['first.last+tag@sub.example.org', 'O\'Neil@EXAMPLE.ORG', 'a@x.io']) {
    assert.equal(validAddress(address), true);
  }
  for (const address of [
    undefined, null, [message.to], '', 'user', '@example.org', 'a@b@c.com', 'a@localhost',
    'Editor <a@example.org>', 'a@example.org,b@example.org', 'a@example.org; b@example.org',
    ' a@example.org', 'a@example.org ', 'a@example.org\n', 'a@example.org\r\nBcc:b@example.org',
    '.a@example.org', 'a..b@example.org', 'a.@example.org', 'a b@example.org',
    'a@-a.com', 'a@b-.org', 'a@b..org', 'a@127.0.0.1', 'a@b_c.org',
    'a'.repeat(65)+'@example.org', 'a@'+'b'.repeat(64)+'.org', 'a@'+'b.'.repeat(126)+'org'
  ]) assert.equal(validAddress(address), false);
});

test('Require complete configuration and reject invalid mail before calling the provider', async () => {
  let calls = 0;
  const request = async () => { calls++; };
  for (const invalid of [
    {apiKey:''}, {apiKey:undefined}, {apiKey:'bad key'}, {apiKey:'re_test\r\nX-Header:value'},
    {from:'Desk <desk@example.org>'}, {from:null}, {replyTo:undefined}, {replyTo:'a@b.org,c@d.org'}
  ]) assert.throws(() => resend({...config, ...invalid}, request), {status:0, message:'Invalid Resend configuration.'});
  const send = resend(config, request);
  for (const invalid of [
    {to:[message.to]}, {to:'a@b.org,c@d.org'}, {subject:'Hi\r\nBcc: b@example.org'},
    {subject:''}, {text:null}, {html:' '}, {key:''}, {key:'k\r\nheader'}, {key:'a'.repeat(257)}
  ]) await assert.rejects(send({...message, ...invalid}), {status:400, message:'Invalid transactional email.'});
  assert.equal(calls, 0);
});

test('Send only the intended fields to Resend and preserve the idempotency key on a retry', async () => {
  const calls = [];
  const send = resend(config, async (url, options) => {
    calls.push({url, options});
    return Response.json({id:'email-123'});
  });
  for (let i = 0; i < 2; i++) {
    assert.equal(await send({...message, bcc:'ignored@example.org', from:'ignored@example.org'}), 'email-123');
  }
  assert.equal(calls.length, 2);
  for (const {url, options} of calls) {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    const headers = new Headers(options.headers);
    assert.equal(headers.get('authorization'), 'Bearer ' + config.apiKey);
    assert.equal(headers.get('content-type'), 'application/json');
    assert.equal(headers.get('idempotency-key'), message.key);
    assert.deepEqual(JSON.parse(options.body), {
      from:'Perspectives <desk@example.org>', reply_to:config.replyTo, to:[message.to],
      subject:message.subject, text:message.text, html:message.html
    });
  }
});

test('Report HTTP status without provider details or private data', async () => {
  for (const status of [400, 401, 409, 429, 503]) {
    const send = resend(config, async () => Response.json({...message, ...config}, {status}));
    await assert.rejects(send(message), {message:'Resend returned HTTP ' + status, status});
  }
});

test('Network errors, timeouts and ambiguous results give a sanitized unknown outcome', async () => {
  for (const request of [
    async () => { throw new Error(JSON.stringify({...config, ...message})); },
    async () => { throw new DOMException(message.text, 'TimeoutError'); },
    async () => new Response(message.text),
    async () => Response.json({}),
    async () => Response.json({id:message.to}),
    async () => Response.json({id:123}),
    async () => Response.json({id:''})
  ]) {
    await assert.rejects(resend(config, request)(message), error => {
      assert.equal(error.message, 'Resend delivery status is unknown.');
      assert.equal(error.status, 0);
      assert.equal(error.cause, undefined);
      return true;
    });
  }
});
