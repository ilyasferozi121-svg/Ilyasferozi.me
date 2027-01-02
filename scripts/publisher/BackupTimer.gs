// Standalone, private Google Apps Script. See docs/BACKUP-TIMER.md.
// Keep the GitHub token in Script Properties, never in this file.
const PRIMARY = 'Ilyasferozi.me';
const JOURNAL = 'Perspectives';
const MINUTE = 60000;
const WORKFLOW = 'actions/workflows/publish.yml';
// Leave room for a minute trigger to drift a few seconds either way.
const COOLDOWN = 3 * MINUTE - 15000;
const VERIFIED_REVISION = 'verifiedPerspectivesRevision';

function timerState_() {
  const store = PropertiesService.getScriptProperties();
  const token = (store.getProperty('PUBLISHING_TOKEN') || '').trim();
  if (!token) throw new Error('Set PUBLISHING_TOKEN under Project Settings, Script Properties.');
  return {store, token, now:Date.now()};
}

function timerFetch_(url, options) {
  try {
    return UrlFetchApp.fetch(url, options);
  } catch {
    // Apps Script may include request details in the original exception.
    throw new Error('Publishing timer connection failed. Check network availability and Apps Script quotas.');
  }
}

function github_(state, repo, path, dispatch) {
  const options = {
    method: dispatch ? 'post' : 'get',
    headers: {
      Authorization: 'Bearer ' + state.token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    },
    followRedirects: false, muteHttpExceptions: true
  };
  if (dispatch) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify({ref:'main'});
  }
  const result = timerFetch_('https://api.github.com/repos/ilyasferozi121-svg/' + repo + '/' + path, options);
  const code = result.getResponseCode();
  if (dispatch && (code === 204 || code === 200)) return;
  if (!dispatch && code === 200) {
    try { return JSON.parse(result.getContentText()); }
    catch { throw new Error('Unexpected GitHub response. Check the publishing timer.'); }
  }
  throw new Error(repo + ' GitHub request failed (HTTP ' + code + '). Check the token, its expiry and repository selection.');
}

function liveRevision_() {
  // Never send authorization headers to the public site.
  const response = timerFetch_('https://perspectives.ilyasferozi.me/revision.txt?timer=' + Date.now(), {
    followRedirects:false, muteHttpExceptions:true
  });
  const revision = response.getContentText().trim();
  if (response.getResponseCode() !== 200 || !/^[a-f0-9]{40}$/.test(revision))
    throw new Error('Cannot verify the live Perspectives revision. Check Pages and HTTPS.');
  return revision;
}

function checkEnabled_(state, repo) {
  if (github_(state,repo,WORKFLOW).state !== 'active')
    throw new Error(repo + ' publishing workflow is disabled.');
}

function checkWorkflow_(state, repo, dryRun) {
  const key = 'lastDispatch.' + repo;
  const requested = Number(state.store.getProperty(key) || 0);
  if (!dryRun && requested <= state.now && state.now - requested < COOLDOWN)
    return repo + ' recently requested';

  // Fetch only the Git ref, without commit messages, file lists or patches.
  // Recheck a known-good release every five minutes or as soon as main changes.
  let head, current = false;
  if (repo === JOURNAL) {
    head = github_(state,PRIMARY,'git/ref/heads/main').object?.sha;
    if (!/^[a-f0-9]{40}$/.test(head)) throw new Error('Unexpected portfolio revision.');
    const [verified, time] = (state.store.getProperty(VERIFIED_REVISION) || '').split(':');
    if (!dryRun && head === verified && Number(time) <= state.now && state.now - Number(time) < 5 * MINUTE)
      return 'Perspectives is current (recently verified)';
    current = head === liveRevision_();
  }
  if (dryRun) checkEnabled_(state, repo);
  const runs = github_(state,repo,WORKFLOW + '/runs?branch=main&per_page=10').workflow_runs;
  if (!Array.isArray(runs) || runs.some(run => !run?.status || !Number.isFinite(Date.parse(run.created_at))))
    throw new Error(repo + ' publishing history could not be verified.');
  const active = runs.filter(run => run.status !== 'completed');
  if (active.length) {
    if (active.some(run => state.now - Date.parse(run.created_at) > 45 * MINUTE))
      throw new Error(repo + ' publishing has been waiting for over 45 minutes. Check GitHub Actions.');
    return repo + ' already running or queued';
  }
  const last = runs[0];
  const elapsed = last ? state.now - Date.parse(last.created_at) : Infinity;
  // Slow retries after a failed run. Scheduled GitHub checks remain independent.
  if (elapsed < 9 * MINUTE && ['failure','timed_out'].includes(last?.conclusion))
    throw new Error(repo + ' publishing failed. Check the most recent run in GitHub Actions.');
  if (current) {
    if (!dryRun) state.store.setProperty(VERIFIED_REVISION, head + ':' + state.now);
    return 'Perspectives is current';
  }
  if (elapsed < COOLDOWN) return repo + ' recently checked';
  if (dryRun) return repo + ' due for a check';
  checkEnabled_(state, repo);
  // A lost response may still mean GitHub accepted the dispatch. Reserve the
  // cooldown before sending, under the script lock, even when the request fails.
  state.store.setProperty(key,String(state.now));
  github_(state,repo,WORKFLOW + '/dispatches',true);
  return repo + ' check requested';
}

// Read-only test. A successful test does not prove that dispatch permission was granted.
function testConnection() {
  const state = timerState_();
  for (const repo of [PRIMARY,JOURNAL]) console.log(checkWorkflow_(state,repo,true));
  console.log('Both workflows and the public release are readable.');
}

function checkPublishing() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const state = timerState_();
    const problems = [];
    for (const repo of [PRIMARY,JOURNAL]) {
      try { console.log(checkWorkflow_(state,repo,false)); }
      catch (error) { problems.push(error.message); }
    }
    if (problems.length) throw new Error(problems.join(' / '));
  } finally { lock.releaseLock(); }
}

function installTimer() {
  testConnection();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('Timer busy. Run installTimer again in a minute.');
  try {
    const existing = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'checkPublishing');
    ScriptApp.newTrigger('checkPublishing').timeBased().everyMinutes(1).create();
    existing.forEach(t => ScriptApp.deleteTrigger(t));
  } finally { lock.releaseLock(); }
  console.log('Installed a single one-minute publishing timer. No web app deployment is required.');
}

function removeTimer() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'checkPublishing')
    .forEach(t => ScriptApp.deleteTrigger(t));
}
