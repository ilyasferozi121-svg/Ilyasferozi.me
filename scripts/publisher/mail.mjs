// Runs in the scheduled publisher only. No browser request supplies an address,
// a subject or a link. The queue carries no mail credentials or draft content.
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { firestore } from './storage.mjs';
import { renderMail } from './mail-templates.mjs';
import { resend, validAddress } from './resend.mjs';

const minute = 60000;
const settings = 'deskSystem/mail';

async function messageFor(db, event, inbox) {
  const {uid,type,kind,submission,version,feedback} = event;
  if (typeof uid !== 'string' || !/^[\w-]{1,128}$/.test(uid)) return null;
  if (type === 'welcome') {
    if (kind !== 'account' || submission !== '') return null;
  } else if (!(kind === 'profile' && submission === 'profile-'+uid ||
      kind === 'post' && typeof submission === 'string' && /^[a-f0-9-]{36}$/.test(submission))) return null;

  const account = await db.read('deskAccounts/'+uid);
  if (account?.data.blocked !== false || (await db.read('deskProfiles/'+uid))?.data.status) return null;
  const to = type === 'review' ? inbox : account.data.email;
  if (!validAddress(to)) return null;
  // Don't prompt editors to review work they already handled between runs.
  if (type === 'review') {
    const item = (await db.read('deskSubmissions/'+submission))?.data;
    if (item?.uid !== uid || item.status !== 'pending' || item.version !== version) return null;
  }
  const url = type === 'published' ? 'https://perspectives.ilyasferozi.me/blogs/essay-'+submission+'/' : undefined;
  try { return {to,...renderMail({type,kind,feedback,url})}; }
  catch { return null; } // An invalid template input must not block the rest of the queue.
}

// A completed record is a receipt. Replacing the document removes its due
// timestamp from the index and drops feedback and recipient details.
async function finish(db, event, status, detail={}) {
  await db.write({path:event.path,time:event.time,data:{
    type:event.data.type,status,finished:new Date(),attempts:event.data.attempts || 0,...detail
  }});
  return status;
}

async function deliver(db, event, {send,inbox,since,now,pause}) {
  const {data,path} = event;
  const start = now();
  if (!(data.created instanceof Date) || data.created < since) return finish(db,event,'skipped');
  // Resend retains keys for 24 hours. Don't repeat an ambiguous delivery after that window.
  const firstAttempt = data.firstAttempt || start;
  const attempts = (data.attempts || 0) + 1;
  if (start - firstAttempt >= 23*60*minute || attempts > 7) return finish(db,event,'failed');
  const message = await messageFor(db,data,inbox);
  if (!message) return finish(db,event,'skipped');

  // Conditional lease also covers a runner disappearing after Resend accepted mail.
  const due = new Date(start.getTime() + Math.min(240,10*2**(attempts-1))*minute);
  const [claim] = await db.write({path,time:event.time,mask:true,data:{firstAttempt,attempts,due}});
  if (!claim?.updateTime) throw new Error('Mail lease unavailable');
  const claimed = {path,time:claim.updateTime,data:{...data,attempts}};
  const key = 'perspectives/'+createHash('sha256').update(path).digest('hex');
  await pause(600);
  let providerId;
  try {
    providerId = await send({...message,key});
  } catch (error) {
    const code = error.status || 0;
    if ([400,422].includes(code) || attempts === 7) return finish(db,claimed,'failed',{code});
    // Leave the lease in place for a later run. Stop this batch on rate limits,
    // service outages or bad credentials instead of consuming more attempts.
    return 'deferred';
  }
  return finish(db,claimed,'accepted',{providerId});
}

export async function drainMail(db,{send,inbox,since,now=()=>new Date(),pause=wait}) {
  if (!validAddress(inbox) || !(since instanceof Date) || !Number.isFinite(since.getTime()))
    throw new Error('Mail settings missing');
  const events = await db.query('deskMail','due',now(),20,'LESS_THAN_OR_EQUAL');
  const counts = {accepted:0,skipped:0,failed:0,deferred:0};
  for (const event of events) {
    const status = await deliver(db,event,{send,inbox,since,now,pause});
    counts[status]++;
    if (status === 'deferred') break;
  }
  return counts;
}

export async function configureMail(db, enabled) {
  const previous = await db.read(settings);
  if (previous?.data.enabled === enabled) return previous.data.since;
  const since = new Date();
  await db.write({path:settings,time:previous?.time ?? null,data:{enabled,since}});
  return since;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const {GITHUB_REPOSITORY,GITHUB_REF,GOOGLE_ACCESS_TOKEN,DESK_MAIL_ENABLED,
      RESEND_API_KEY,DESK_MAIL_FROM,DESK_MAIL_INBOX} = process.env;
    if (GITHUB_REPOSITORY !== 'ilyasferozi121-svg/Ilyasferozi.me' || GITHUB_REF !== 'refs/heads/main' ||
        !GOOGLE_ACCESS_TOKEN || !['true','false'].includes(DESK_MAIL_ENABLED)) throw new Error('Unexpected target');
    const db = firestore('my-website-86ff5',GOOGLE_ACCESS_TOKEN);
    if (DESK_MAIL_ENABLED === 'false') {
      await configureMail(db,false);
      console.log('Perspectives email disabled.');
    } else {
      const send = resend({apiKey:RESEND_API_KEY,from:DESK_MAIL_FROM,replyTo:DESK_MAIL_INBOX});
      const since = await configureMail(db,true);
      const result = await drainMail(db,{send,inbox:DESK_MAIL_INBOX,since});
      console.log('Perspectives email counts',result);
      if (result.failed || result.deferred) process.exitCode = 1;
    }
  } catch {
    console.error('::error::Email check failed. Check mail settings, Firestore access and Resend delivery logs.');
    process.exitCode = 1;
  }
}
