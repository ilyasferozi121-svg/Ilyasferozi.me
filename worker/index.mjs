import { Problem, publication, validate } from './publication.mjs';

const domain = 'ilyasferozi.me';
const origin = 'https://' + domain;
const owner = 'ilyasferozi121-svg';
const repo = '/repos/' + owner + '/Ilyasferozi.me';
const editor = { name: 'Mohammad Ilyas', email: '231227306+ilyasferozi121-svg@users.noreply.github.com' };
const handlePattern = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/;
const utf8 = new TextEncoder();

async function github(token, path, body) {
  const response = await fetch('https://api.github.com' + path, {
    method: body ? 'PUT' : 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json',
      'User-Agent': 'IlyasContributorDesk', 'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (response.status === 401) throw new Problem(401, 'GitHub rejected this key. Sign in with a valid personal token.');
  if (response.status === 403 || response.status === 429) throw new Problem(403, 'GitHub denied access. Check token permissions or rate limits.');
  return response;
}

async function identity(token) {
  const response = await github(token, '/user');
  if (!response.ok) throw new Problem(502, 'GitHub could not verify this account.');
  const user = await response.json();
  const login = String(user.login || '').toLowerCase();
  if (!Number.isSafeInteger(user.id) || user.id < 1 || !handlePattern.test(login) || user.type !== 'User') {
    throw new Problem(403, 'Sign in with a personal GitHub account.');
  }
  const admin = login === owner;
  if (admin) {
    const result = await github(token, repo);
    const site = result.ok && await result.json();
    if (site?.owner?.id !== user.id || site.permissions?.admin !== true) {
      throw new Problem(403, 'Only the repository owner with administrator access may review submissions.');
    }
  }
  return { id: user.id, login, admin };
}

function encode(text) {
  const bytes = utf8.encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

async function commit(token, file) {
  const endpoint = repo + '/contents/' + file.path;
  const content = encode(file.text);
  // A previous request could have committed before a timeout or database outage.
  const lookup = await github(token, endpoint + '?ref=main');
  if (lookup.ok) {
    const existing = await lookup.json();
    if (existing.path === file.path && existing.content?.replace(/\s/g, '') === content &&
        /^[a-f0-9]{40}$/.test(existing.sha)) return existing.sha;
    if (!file.sha || existing.sha !== file.sha) throw new Problem(409, 'A different file is already at this address. Check GitHub before retrying.');
  } else if (lookup.status !== 404) throw new Problem(502, 'Cannot verify the previous publication. Retry later.');
  const response = await github(token, endpoint, {
    message: 'Approve contributor publication in ' + file.path,
    content, branch: 'main', author: editor, committer: editor, ...(file.sha ? { sha: file.sha } : {})
  });
  if ([409, 422].includes(response.status)) throw new Problem(409, 'GitHub reported a file conflict. Check the repository before retrying.');
  if (!response.ok) throw new Problem(502, 'GitHub did not confirm publication. Check repository access and retry.');
  const result = await response.json();
  if (result.content?.path !== file.path || !/^[0-9a-f]{40}$/.test(result.content?.sha) ||
      !/^[0-9a-f]{40}$/.test(result.commit?.sha)) throw new Problem(502, 'GitHub did not confirm the file and commit. Retry to verify.');
  return result.content.sha;
}

const conflict = () => new Problem(409, 'This submission has changed. Refresh the desk and review it again.');
const profileFor = (db, id) => db.prepare('SELECT * FROM profiles WHERE user_id=?').bind(id).first();

async function save(db, user, input, profile) {
  const { kind, id, version, action } = input;
  if (user.admin) throw new Problem(403, 'Use the administrator editor for your own posts.');
  if (kind === 'post' && !profile) throw new Problem(403, 'Wait for your profile to be approved before writing posts.');
  const status = action === 'submit' ? 'pending' : 'draft';
  const data = JSON.stringify(validate(kind, input.data, action === 'submit'));
  const handle = profile?.handle || user.login;
  if (id) {
    const result = await db.prepare(`UPDATE submissions SET data=?, status=?, handle=?, feedback='',
      version=version+1, updated=? WHERE id=? AND user_id=? AND kind=? AND version=? AND status IN ('draft','changes')`)
      .bind(data, status, handle, Date.now(), id, user.id, kind, version).run();
    if (!result.meta.changes) throw conflict();
  } else {
    const result = await db.prepare(`INSERT OR IGNORE INTO submissions(id,user_id,handle,kind,data,status,updated)
      SELECT ?,?,?,?,?,?,? WHERE (SELECT count(*) FROM submissions WHERE user_id=? AND status NOT IN ('approved','declined')) < 20`)
      .bind(crypto.randomUUID(), user.id, handle, kind, data, status, Date.now(), user.id).run();
    if (!result.meta.changes) throw new Problem(409, 'Open your existing profile request or finish an outstanding draft first.');
  }
}

async function review(db, token, input) {
  const { id, version, action } = input;
  if (action === 'return' || action === 'decline') {
    const note = String(input.feedback || '').trim();
    if (!note || note.length > 800) throw new Problem(400, 'Add feedback of up to 800 characters.');
    const result = await db.prepare(`UPDATE submissions SET status=?, feedback=?, version=version+1, updated=?
      WHERE id=? AND version=? AND status='pending'`).bind(action === 'return' ? 'changes' : 'declined', note, Date.now(), id, version).run();
    if (!result.meta.changes) throw conflict();
    return;
  }
  // Claim an immutable version once. A retry uses the same path and content.
  const now = Date.now();
  const day = new Date(now + 5 * 3600000).toISOString().slice(0, 10); // Asia/Karachi
  const row = await db.prepare(`UPDATE submissions SET status='publishing', updated=?, version=version+1,
    publication_day=coalesce(publication_day,?) WHERE id=? AND version=? AND
    (status='pending' OR (status='publishing' AND updated < ?)) RETURNING *`)
    .bind(now, day, id, version, now - 60000).first();
  if (!row) throw conflict();
  const profile = await profileFor(db, row.user_id);
  let sha;
  try {
    if (row.kind === 'profile') {
      // Refuse a recycled GitHub username, even if a public file was removed.
      const taken = await db.prepare('SELECT user_id FROM profiles WHERE handle=?').bind(row.handle).first();
      if (taken && taken.user_id !== row.user_id) throw new Problem(409, 'This author address is already in use.');
    }
    sha = await commit(token, publication(row, profile));
  } catch (error) {
    // On a definite rejection, release the claim. On an ambiguous failure
    // keep the snapshot locked so neither author nor reviewer can change it.
    if (error instanceof Problem && error.status < 500) {
      await db.prepare("UPDATE submissions SET status='pending' WHERE id=? AND version=?").bind(id, row.version).run();
    }
    throw error;
  }
  const statements = [db.prepare("UPDATE submissions SET status='approved', updated=? WHERE id=? AND version=?")
    .bind(Date.now(), id, row.version)];
  if (row.kind === 'profile') {
    statements.push(db.prepare(`INSERT INTO profiles(user_id,handle,data,sha) VALUES (?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, sha=excluded.sha`)
      .bind(row.user_id, row.handle, row.data, sha));
  }
  await db.batch(statements);
}

async function desk(db, token, input) {
  const reviewing = ['approve', 'return', 'decline'].includes(input.action);
  if ((reviewing || input.id !== undefined) && (typeof input.id !== 'string' ||
      !/^[0-9a-f-]{36}$/.test(input.id) || !Number.isSafeInteger(input.version))) {
    throw new Problem(400, 'Select a current submission and try again.');
  }
  const user = await identity(token);
  const profile = await profileFor(db, user.id);
  if (reviewing) {
    if (!user.admin) throw new Problem(403, 'The site owner must review this submission.');
    await review(db, token, input);
  } else if (['submit', 'save'].includes(input.action)) {
    await save(db, user, input, profile);
  } else if (input.action !== 'list') throw new Problem(400, 'Unknown action.');

  const columns = 'id, user_id, handle, kind, data, status, version, feedback, updated';
  const query = user.admin
    ? db.prepare(`SELECT ${columns} FROM submissions WHERE status IN ('pending','publishing') ORDER BY updated LIMIT 25`)
    : db.prepare(`SELECT ${columns} FROM submissions WHERE user_id=? ORDER BY status IN ('approved','declined'), updated DESC LIMIT 40`).bind(user.id);
  const { results } = await query.all();
  const items = results.map(row => ({ ...row, data: JSON.parse(row.data) }));
  return { user, profile: profile ? { handle: profile.handle, data: JSON.parse(profile.data) } : null, items };
}

async function profilePage(request, url, db) {
  const handle = url.hostname.match(/^by-([a-z0-9-]+)\.ilyasferozi\.me$/)?.[1];
  if (!handle || !handlePattern.test(handle) || !['GET','HEAD'].includes(request.method) ||
      url.pathname !== '/' || !await db.prepare('SELECT 1 FROM profiles WHERE handle=?').bind(handle).first()) {
    return new Response('Author page unavailable', { status: 404 });
  }
  const res = await fetch(origin + '/authors/' + handle + '/', { redirect: 'manual' });
  if (!res.ok || !res.headers.get('content-type')?.includes('text/html')) {
    return new Response('Profile is not available yet.', { status: 404 });
  }
  // All navigation, assets and canonical URLs resolve to the main site.
  const html = (await res.text()).replace('<head>', '<head><base href="' + origin + '/">');
  return new Response(request.method === 'HEAD' ? null : html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=120', 'X-Content-Type-Options': 'nosniff' }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.hostname !== 'desk.' + domain) return profilePage(request, url, env.DB);
    const headers = {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    };
    const json = (payload, status = 200) => Response.json(payload, { status, headers });
    if (url.pathname !== '/v1' || request.headers.get('Origin') !== origin) return json({ error: 'Forbidden' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { headers, status: 204 });
    try {
      if (request.method === 'GET') {
        await env.DB.prepare('SELECT 1 FROM submissions LIMIT 1').first();
        return json({ ready: true });
      }
      if (request.method !== 'POST' || !request.headers.get('Content-Type')?.startsWith('application/json')) {
        throw new Problem(400, 'Expected a JSON request.');
      }
      const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1];
      if (!token) throw new Problem(401, 'Enter your GitHub access key.');
      if (Number(request.headers.get('Content-Length')) > 240000) throw new Problem(413, 'Request too large.');
      const text = await request.text();
      if (text.length > 240000) throw new Problem(413, 'Request too large.');
      const input = JSON.parse(text);
      if (!input || typeof input.action !== 'string') throw new Problem(400, 'Invalid request.');
      return json(await desk(env.DB, token, input));
    } catch (error) {
      if (error instanceof Problem) return json({ error: error.message }, error.status);
      return json({ error: 'Could not confirm the request. Refresh the desk before retrying.' }, 503);
    }
  }
};
