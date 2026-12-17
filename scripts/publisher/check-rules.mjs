// Read the release used by the default database. Never print rule source, UIDs or credentials.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const project = 'my-website-86ff5';
const release = 'projects/' + project + '/releases/cloud.firestore';
const normalize = text => text.replace(/\r\n/g, '\n').trim();

export function matchesRules(files, template, reviewerHash) {
  if (!Array.isArray(files) || files.length !== 1 || typeof files[0].content !== 'string') return false;
  const actual = normalize(files[0].content);
  const uid = actual.match(/function ownerId\(\) \{ return '([\w-]{1,128})'; \}/)?.[1];
  return !!uid && uid !== 'REVIEWER_UID' &&
    createHash('sha256').update('reviewer/' + uid).digest('hex') === reviewerHash &&
    actual === normalize(template).replace("'REVIEWER_UID'", "'" + uid + "'");
}

class CheckError extends Error {}

export async function checkRules(token, request = fetch) {
  const config = JSON.parse(await readFile(new URL('../../_data/contributor_firebase.json',import.meta.url),'utf8'));
  const template = await readFile(new URL('../../assets/desk.rules',import.meta.url),'utf8');
  if (!token || config.projectId !== project) throw new CheckError('Missing credentials or unexpected Firebase project.');
  async function get(path) {
    const response = await request('https://firebaserules.googleapis.com/v1/' + path, {
      headers: {Authorization: 'Bearer ' + token}, redirect:'error', signal:AbortSignal.timeout(15000)
    });
    if (!response.ok) {
      const body = await response.json().catch(()=>null);
      const disabled = body?.error?.details?.some(item=>item.reason === 'SERVICE_DISABLED');
      throw new CheckError('Firebase Rules API returned HTTP ' + response.status +
        (disabled ? ' (API disabled).' : '.'));
    }
    return response.json();
  }
  const { rulesetName } = await get(release);
  const parts = rulesetName?.split('/');
  const projectNumber = config.appId.split(':')[1];
  if (parts?.length !== 4 || parts[0] !== 'projects' || ![project,projectNumber].includes(parts[1]) ||
      parts[2] !== 'rulesets' || !/^[\w-]+$/.test(parts[3]))
    throw new CheckError('Unexpected ruleset reference.');
  const rules = await get(rulesetName);
  if (!matchesRules(rules.source?.files, template, config.reviewerHash))
    throw new CheckError('Published Firestore rules differ from the tested owner rules. Review the Firebase console.');
  if ((await get(release)).rulesetName !== rulesetName)
    throw new CheckError('Published rules changed during verification. Run the check again.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await checkRules(process.env.GOOGLE_ACCESS_TOKEN);
    console.log('The deployed default Firestore rules and owner match the tested template.');
  } catch (error) {
    const reason = error instanceof CheckError ? error.message : 'Unable to read the Firebase Rules release.';
    const prefix = process.env.GITHUB_ACTIONS === 'true' ? '::warning::' : '';
    console.error(prefix + 'Firestore rules could not be verified. ' + reason + ' See docs/ADMIN.md.');
    process.exitCode = 1;
  }
}
