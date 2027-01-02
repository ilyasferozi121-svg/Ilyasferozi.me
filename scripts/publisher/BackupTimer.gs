// Install in a private, standalone Google Apps Script project. See docs/BACKUP-TIMER.md.
// The GitHub token belongs in Script Properties, never in this file.
const PRIMARY = 'Ilyasferozi.me';
const JOURNAL = 'Perspectives';
const MINUTE = 60000;

function github_(repo, path, dispatch) {
  const token = PropertiesService.getScriptProperties().getProperty('PUBLISHING_TOKEN');
  if (!token) throw new Error('Set PUBLISHING_TOKEN under Project Settings, Script Properties.');
  const options = {
    method: dispatch ? 'post' : 'get',
    headers: {
      Authorization: 'Bearer ' + token.trim(),
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    },
    followRedirects: false, muteHttpExceptions: true
  };
  if (dispatch) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify({ref:'main'});
  }
  const result = UrlFetchApp.fetch('https://api.github.com/repos/ilyasferozi121-svg/' + repo + '/' + path, options);
  const code = result.getResponseCode();
  if (dispatch && (code === 204 || code === 200)) return;
  if (!dispatch && code === 200) return JSON.parse(result.getContentText());
  throw new Error(repo + ' GitHub request failed (HTTP ' + code + '). Check the token, its expiry and repository selection.');
}

function liveRevision_() {
  // Never send authorization headers to the public site.
  const response = UrlFetchApp.fetch('https://perspectives.ilyasferozi.me/revision.txt?timer=' + Date.now(), {
    followRedirects:false, muteHttpExceptions:true
  });
  const revision = response.getContentText().trim();
  if (response.getResponseCode() !== 200 || !/^[a-f0-9]{40}$/.test(revision))
    throw new Error('Cannot verify the live Perspectives revision. Check Pages and HTTPS.');
  return revision;
}

function checkWorkflow_(repo, dryRun) {
  const path = 'actions/workflows/publish.yml';
  const runs = github_(repo, path + '/runs?branch=main&per_page=10').workflow_runs;
  const active = runs.filter(run => run.status !== 'completed');
  if (active.length) {
    if (active.some(run => Date.now() - Date.parse(run.created_at) > 45 * MINUTE))
      throw new Error(repo + ' publishing has been waiting for over 45 minutes. Check GitHub Actions.');
    return repo + ' already running or queued';
  }
  const last = runs[0];
  const properties = PropertiesService.getScriptProperties();
  const key = 'lastDispatch.' + repo;
  const lastStart = Math.max(Number(properties.getProperty(key) || 0),
    last ? Date.parse(last.created_at) : 0);
  const elapsed = Date.now() - lastStart;
  // A lock and cooldown also cover delays before a dispatch appears in the API.
  const cooldown = repo === PRIMARY ? 9 : 4;
  if (!Number.isFinite(elapsed) || elapsed < cooldown * MINUTE) {
    // Trigger failure summaries are delivered by Apps Script. Still allow a
    // fresh dispatch on the next eligible run instead of suppressing retries.
    if (['failure','timed_out'].includes(last?.conclusion))
      throw new Error(repo + ' publishing failed. Check the most recent run in GitHub Actions.');
    return repo + ' recently checked';
  }
  if (repo === JOURNAL) {
    const head = github_(PRIMARY, 'commits/main').sha;
    if (!/^[a-f0-9]{40}$/.test(head)) throw new Error('Unexpected portfolio revision.');
    if (head === liveRevision_()) return 'Perspectives is current';
  }
  if (dryRun) return repo + ' due for a check';
  if (github_(repo,path).state !== 'active') throw new Error(repo + ' publishing workflow is disabled.');
  github_(repo,path + '/dispatches',true);
  properties.setProperty(key,String(Date.now()));
  return repo + ' check requested';
}

// Read-only test. A successful test does not prove that dispatch permission was granted.
function testConnection() {
  for (const repo of [PRIMARY,JOURNAL]) {
    if (github_(repo,'actions/workflows/publish.yml').state !== 'active')
      throw new Error(repo + ' publishing workflow is disabled.');
    console.log(checkWorkflow_(repo,true));
  }
  if (!/^[a-f0-9]{40}$/.test(github_(PRIMARY,'commits/main').sha))
    throw new Error('Cannot read the portfolio revision.');
  liveRevision_();
  console.log('Both workflows and the public release are readable.');
}

function checkPublishing() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const problems = [];
    for (const repo of [PRIMARY,JOURNAL]) {
      try { console.log(checkWorkflow_(repo,false)); }
      catch (error) { problems.push(error.message); }
    }
    if (problems.length) throw new Error(problems.join(' / '));
  } finally { lock.releaseLock(); }
}

function installTimer() {
  testConnection();
  const existing = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'checkPublishing');
  ScriptApp.newTrigger('checkPublishing').timeBased().everyMinutes(5).create();
  existing.forEach(t => ScriptApp.deleteTrigger(t));
  console.log('Installed one backup timer. No web app deployment is required.');
}

function removeTimer() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'checkPublishing')
    .forEach(t => ScriptApp.deleteTrigger(t));
}
