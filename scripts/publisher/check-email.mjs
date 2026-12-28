import { pathToFileURL } from 'node:url';
import { resend } from './resend.mjs';

// No user-controlled destination, credentials for the publisher, or access to its queues.
export async function checkEmail(env, request = fetch) {
  if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.GITHUB_REF !== 'refs/heads/main' ||
      env.GITHUB_REPOSITORY_ID !== '1455316704' || !/^\d+$/.test(env.GITHUB_RUN_ID))
    throw new Error('Unexpected workflow context.');
  const send = resend({
    apiKey:env.RESEND_API_KEY, from:env.DESK_MAIL_FROM, replyTo:env.DESK_MAIL_INBOX
  },request);
  const text = 'This is a delivery test for the Perspectives editorial inbox. No author notifications were triggered.';
  await send({
    to:env.DESK_MAIL_INBOX, key:'perspectives/check/'+env.GITHUB_RUN_ID,
    subject:'Perspectives · Editorial email test', text, html:'<p>'+text+'</p>'
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await checkEmail(process.env);
    console.log('Resend accepted the test. Confirm arrival in the editorial inbox before enabling notifications.');
  } catch (error) {
    const code = Number.isInteger(error.status) && error.status > 0 ? ' (HTTP '+error.status+')' : '';
    console.error('::error::Email check failed'+code+'. Check the three Actions secrets, verified sending domain and Resend logs.');
    process.exitCode = 1;
  }
}
