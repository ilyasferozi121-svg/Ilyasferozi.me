import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEmail } from './check-email.mjs';

const context = {
  GITHUB_EVENT_NAME:'workflow_dispatch', GITHUB_REF:'refs/heads/main',
  GITHUB_REPOSITORY_ID:'1455316704', GITHUB_RUN_ID:'42',
  DESK_MAIL_FROM:'desk@news.example.org', DESK_MAIL_INBOX:'editors@example.org',
  RESEND_API_KEY:'re_test'
};

test('Manual check only targets the editorial mailbox, with a stable key across reruns',async()=>{
  const calls = [];
  const mock = async (url,req) => {
    assert.equal(url,'https://api.resend.com/emails');
    calls.push(req);
    return Response.json({id:'mock-id'});
  };
  await checkEmail(context,mock);
  await checkEmail({...context,GITHUB_RUN_ATTEMPT:'2'},mock);
  assert.equal(calls.length,2);
  assert.equal(calls[0].headers['Idempotency-Key'],calls[1].headers['Idempotency-Key']);
  const body = JSON.parse(calls[0].body);
  assert.deepEqual(body.to,[context.DESK_MAIL_INBOX]);
  assert.equal(body.reply_to,context.DESK_MAIL_INBOX);
  assert.match(body.text,/delivery test/);
});

test('Reject other invocations and missing configuration before any network request',async()=>{
  let calls=0;
  for (const change of [{GITHUB_REF:'refs/heads/feature'}, {GITHUB_REPOSITORY_ID:'2'},
    {GITHUB_EVENT_NAME:'schedule'},{GITHUB_RUN_ID:''},{RESEND_API_KEY:''},{DESK_MAIL_FROM:''},{DESK_MAIL_INBOX:''}]) {
    await assert.rejects(checkEmail({...context,...change},async()=>{calls++;}));
  }
  assert.equal(calls,0);
});
