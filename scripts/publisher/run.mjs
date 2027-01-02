import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { Conflict, PublisherError, RemoteError, firestore, github } from './storage.mjs';
import { planChanges, privileges } from './changes.mjs';

const heartbeat = 'deskSystem/publisher';
const patch = (job, data) => ({ path:job.path, time:job.time, mask:true, data:{...data,updated:new Date()} });

// Run once against the previous Google desk. Never auto-approve interrupted reviews.
async function migrate(db) {
  for (const collection of ['deskProfiles','deskSubmissions']) {
    const entries = collection === 'deskProfiles' ? await db.query(collection,null,null,10000)
      : await db.query(collection,'status',['pending','publishing'],10000);
    if (entries.length === 10000) throw new PublisherError('Review migration size');
    for (const entry of entries) {
      const profile = collection === 'deskProfiles';
      const uid = profile ? entry.path.split('/')[1] : entry.data.uid;
      const path = 'deskAccounts/'+uid;
      if (!await db.read(path)) {
        await db.write({path,time:null,data:{email:'',name:entry.data.data?.name || 'Existing contributor',
          created:new Date(),role:'member',blocked:profile && Boolean(entry.data.status)}});
      }
      if (profile && entry.data.status === 'suspended') {
        const { status, ...data } = entry.data;
        await db.write({...entry,data});
      }
      if (!profile && entry.data.status === 'publishing' && !entry.data.event)
        throw new PublisherError('Resolve interrupted legacy reviews before activating the queue.');
    }
  }
}

async function failed(db,job,message) {
  const changes = [patch(job,{state:'failed',message})];
  const {kind,payload} = job.data;
  if (kind === 'review' && typeof payload.id==='string' && /^[\w-]{1,150}$/.test(payload.id)) {
    const row = await db.read('deskSubmissions/'+payload.id);
    if (row?.data.status==='publishing' && row.data.event === job.path.split('/')[1])
      changes.push(patch(row,{status:'pending',version:row.data.version+1,feedback:''}));
  }
  if (kind === 'picture') {
    for (let i=0;i<16;i++) changes.push({path:job.path+'/parts/'+i});
  }
  await db.write(...changes);
  return 'failed';
}

// Only a validated, independent review can produce these events. Commit the
// notice with its state change so a retried Git push cannot send a second copy.
function mailEvent(job, type) {
  const now = new Date();
  return {path:'deskMail/'+type+'-'+job.path.split('/')[1],time:null,
    data:{...job.data.notice,type,created:now,due:now,feedback:''}};
}

export async function processJob(db,git,job,ownerHash,mailEnabled=false) {
  const id = job.path.split('/')[1];
  if (job.data.state === 'queued') {
    await db.write(patch(job,{state:'processing'}));
    job = await db.read(job.path);
  }
  if (job.data.state !== 'processing') return;
  let {commit,finish} = job.data;
  // Save the exact commit before changing main. A lost response can then be
  // distinguished from an unsuccessful write, even after other commits land.
  if (!commit || !await git.contains(commit)) {
    const snapshot = await git.snapshot();
    let result;
    try {
      result = await planChanges(db,snapshot,job,ownerHash);
    } catch (error) {
      if (error instanceof RemoteError || error.name === 'TimeoutError' || error.cause?.code) throw error;
      return failed(db,job,error instanceof Conflict ? error.message : 'Content validation failed. Review the source and try again.');
    }
    if (!commit || job.data.parent !== snapshot.head) {
      commit = await git.prepare(snapshot,result.changes,id);
      finish = result.finish;
      const notice = mailEnabled && result.notice;
      await db.write(patch(job,{commit,finish,parent:snapshot.head,target:result.target,
        ...(notice && {notice})}));
      job = await db.read(job.path);
    }
    try {
      await privileges(db,job.data.actor,ownerHash);
      if (job.data.kind === 'review') {
        const row = await db.read('deskSubmissions/'+job.data.payload.id);
        const author = await db.read('deskAccounts/'+row.data.uid);
        const profile = await db.read('deskProfiles/'+row.data.uid);
        if (author?.data.blocked || profile?.data.status || row.data.event !== id || row.data.status !== 'publishing')
          throw new Conflict('Author or submission changed during publication.');
      }
    } catch (error) {
      if (!(error instanceof Conflict)) throw error;
      return failed(db,job,error.message);
    }
    await git.advance(commit);
  }
  const approved = mailEnabled && job.data.kind === 'review' && job.data.notice;
  await db.write(...finish,...(approved ? [mailEvent(job,'approved')] : []),
    patch(job,{state:'committed',commit,finish:[]}));
}

// A portfolio build alone does not establish that a guest profile or article
// has reached the publication. Older jobs lack a target, so check both sites.
async function confirmDeployments(db, git, jobs, mailEnabled) {
  if (!jobs.length) return 0;
  const pages = await git.pages();
  let live, deployed = 0;
  for (const job of jobs) {
    const {commit, target, kind, message} = job.data;
    let note = '';
    if (pages.status === 'errored') note = 'Portfolio build failed. Check GitHub Pages.';
    else if (pages.status !== 'built' || !await git.contains(commit,pages.commit))
      note = 'Waiting for the portfolio build.';
    else if (target !== 'portfolio' && kind !== 'picture') {
      live ??= await git.perspectivesRevision();
      if (commit !== live && !await git.contains(commit,live))
        note = 'Waiting for the Perspectives deployment.';
    }
    if (!note) {
      const published = mailEnabled && kind === 'review' && job.data.notice?.kind === 'post';
      await db.write(...(published ? [mailEvent(job,'published')] : []),
        patch(job,{state:'deployed',message:''}));
      deployed++;
    } else if (note !== message) await db.write(patch(job,{message:note}));
  }
  return deployed;
}

export function queueHealth(queued,committed,now = Date.now()) {
  const ages = [...queued,...committed].map(({data}) => now - data.created).filter(Number.isFinite);
  return {saturated:queued.length >= 100 || committed.length >= 100,
    oldestPendingMinutes:Math.floor(Math.max(0,...ages) / 60000)};
}

export async function run(db,git,ownerHash,mailEnabled=false) {
  const status = await db.read(heartbeat);
  if (!status?.data.ready) {
    await git.snapshot();
    await migrate(db);
  }
  // Committed jobs waiting for the CDN must never crowd out new approvals.
  const jobs = await db.query('deskJobs','state',['processing','queued'],100);
  let deferred, deployed = 0, failedJobs = 0, pending = [];
  const priority = row => row.data.state === 'processing' ? 0 : row.data.kind === 'picture' ? 1 : 2;
  jobs.sort((a,b)=>priority(a)-priority(b) || a.data.created-b.data.created);
  try {
    pending = await db.query('deskJobs','state',['committed'],100);
    for (const job of jobs) {
      if (await processJob(db,git,job,ownerHash,mailEnabled) === 'failed') failedJobs++;
    }
    deployed = await confirmDeployments(db,git,pending,mailEnabled);
  } catch (error) {
    // Never include request bodies, author identities or tokens in Actions logs.
    deferred = error instanceof PublisherError ? error.message : 'connection or revision conflict';
  }
  // The age is a sample at the start of this run. Never log article data or identities.
  const health = queueHealth(jobs,pending);
  await db.write({path:heartbeat,data:{ready:true,checked:new Date(),failedJobs,...health,
    failures:deferred ? (status?.data.failures || 0) + 1 : 0}});
  if (failedJobs) console.warn('::warning title=Editorial publishing::Review failed jobs in the publishing queue.');
  if (health.saturated || health.oldestPendingMinutes >= 30)
    console.warn('::warning title=Publishing delay::Check the queue and both deployment workflows.');
  if (deferred) throw new PublisherError('Publisher must retry a deferred job. ' + deferred);
  return {checked:jobs.length,deployed};
}

export async function runWithRetry(task, pause = wait) {
  for (let attempt = 0; ; attempt++) {
    try { return await task(); }
    catch (error) {
      if (attempt >= 2 || (error instanceof RemoteError &&
        error.status < 500 && ![408,409,429].includes(error.status))) throw error;
      // Reload jobs and saved commit IDs before retrying a lost response.
      await pause([5000,20000][attempt]);
    }
  }
}

export async function runScheduled(db,git,ownerHash,mailRequested,pause=wait) {
  return runWithRetry(async () => {
    const mailEnabled = mailRequested && (await db.read('deskSystem/mail'))?.data.enabled === true;
    return run(db,git,ownerHash,mailEnabled);
  },pause);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const {GOOGLE_ACCESS_TOKEN,GH_APP_TOKEN,GITHUB_REPOSITORY,GITHUB_REF} = process.env;
    const config = JSON.parse(await readFile(new URL('../../_data/contributor_firebase.json',import.meta.url),'utf8'));
    if (!GOOGLE_ACCESS_TOKEN || !GH_APP_TOKEN || GITHUB_REPOSITORY !== 'ilyasferozi121-svg/Ilyasferozi.me' ||
        GITHUB_REF !== 'refs/heads/main' || config.projectId !== 'my-website-86ff5')
      throw new PublisherError('Publisher configuration missing or unexpected deployment target');
    const db = firestore(config.projectId,GOOGLE_ACCESS_TOKEN);
    const git = github(GH_APP_TOKEN);
    const result = await runScheduled(db,git,config.reviewerHash,process.env.DESK_MAIL_ENABLED === 'true');
    console.log('::notice::Queue check finished. Requests checked: ' + result.checked +
      '. Deployments confirmed: ' + result.deployed + '.');
  } catch (error) {
    const message = error instanceof PublisherError ? error.message :
      error.name === 'TimeoutError' ? 'Publisher request timed out' : 'Unexpected publisher error';
    console.error('::error title=Editorial publishing::' + message);
    process.exitCode = 1;
  }
}
