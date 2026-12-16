import { readFile } from 'node:fs/promises';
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
}

export async function processJob(db,git,job,ownerHash) {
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
      await failed(db,job,error instanceof Conflict ? error.message : 'Content validation failed. Review the source and try again.');
      return;
    }
    if (!commit || job.data.parent !== snapshot.head) {
      commit = await git.prepare(snapshot,result.changes,id);
      finish = result.finish;
      await db.write(patch(job,{commit,finish,parent:snapshot.head}));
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
  await db.write(...finish,patch(job,{state:'committed',commit,finish:[]}));
}

export async function run(db,git,ownerHash) {
  const pages = await git.pages();
  const status = await db.read(heartbeat);
  if (!status?.data.ready) {
    await git.snapshot();
    await migrate(db);
  }
  const jobs = await db.query('deskJobs','state',['processing','queued','committed'],100);
  let deferred;
  const priority = row => row.data.state === 'processing' ? 0 : row.data.kind === 'picture' ? 1 : 2;
  jobs.sort((a,b)=>priority(a)-priority(b) || a.data.created-b.data.created);
  for (const job of jobs) {
    try {
      if (job.data.state === 'committed') {
        if (pages.status === 'built' && await git.contains(job.data.commit,pages.commit))
          await db.write(patch(job,{state:'deployed',message:''}));
        else if (pages.status === 'errored' && !job.data.message)
          await db.write(patch(job,{message:'Pages build failed. Inspect GitHub Pages and rebuild.'}));
      } else await processJob(db,git,job,ownerHash);
    } catch (error) {
      // Remote errors are retryable. Never log tokens, request bodies or submitted text.
      deferred = error instanceof PublisherError ? error.message : 'connection or revision conflict';
      break;
    }
  }
  await db.write({path:heartbeat,data:{ready:true,checked:new Date(),failures:deferred ? 1 : 0}});
  if (deferred) throw new PublisherError('Publisher must retry a deferred job. ' + deferred);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const {GOOGLE_ACCESS_TOKEN,GH_APP_TOKEN,GITHUB_REPOSITORY,GITHUB_REF} = process.env;
    const config = JSON.parse(await readFile(new URL('../../_data/contributor_firebase.json',import.meta.url),'utf8'));
    if (!GOOGLE_ACCESS_TOKEN || !GH_APP_TOKEN || GITHUB_REPOSITORY !== 'ilyasferozi121-svg/Ilyasferozi.me' ||
        GITHUB_REF !== 'refs/heads/main' || config.projectId !== 'my-website-86ff5')
      throw new PublisherError('Publisher configuration missing or unexpected deployment target');
    await run(firestore(config.projectId,GOOGLE_ACCESS_TOKEN),github(GH_APP_TOKEN),config.reviewerHash);
  } catch (error) {
    const message = error instanceof PublisherError ? error.message :
      error.name === 'TimeoutError' ? 'Publisher request timed out' : 'Unexpected publisher error';
    console.error('::error title=Editorial publishing::' + message);
    process.exitCode = 1;
  }
}
