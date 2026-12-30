import { digest, Problem } from './account-data.js?v=auth-1';

export const configFromPage = () => JSON.parse(document.getElementById('desk-firebase-config').textContent);
export const roleError = () => new Problem(403, 'This account cannot access the writing desk. Contact the site owner.');
export const documentRef = (desk, ...path) => desk.store.doc(desk.db, ...path);
export const read = async (desk, ...path) => (await desk.store.getDoc(documentRef(desk, ...path))).data();
export async function rows(desk, collection, ...filters) {
  const s = desk.store;
  const snapshot = await s.getDocs(s.query(s.collection(desk.db, collection), ...filters));
  return snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
}

async function mailEnabled(desk) {
  try { return (await read(desk, 'deskSystem', 'mail'))?.enabled === true; }
  catch (error) {
    if (error.code === 'permission-denied') return false; // Earlier rules do not expose the flag.
    throw error;
  }
}

// Never drop an event to work around a failed write. Retry without mail only
// if the owner disabled it while this tab was open. Failed batches are atomic.
export async function withMail(desk, write) {
  if (!desk.mailEnabled) return write(false);
  try { return await write(true); }
  catch (error) {
    if (error.code !== 'permission-denied' || await mailEnabled(desk)) throw error;
    desk.mailEnabled = false;
    return write(false);
  }
}

export function queueMail(desk, batch, type, submission, {uid, kind, version, feedback}) {
  const id = type === 'welcome' ? 'welcome-' + uid : [type, submission, version].join('-');
  batch.set(documentRef(desk, 'deskMail', id), {
    type, uid, kind, submission, version, feedback,
    created: desk.store.serverTimestamp(), due: desk.store.serverTimestamp()
  });
}

export async function register(desk, identity, readOnly = false) {
  const s = desk.store;
  const uid = identity.uid;
  const ref = documentRef(desk, 'deskAccounts', uid);
  // Reserve the registration transaction for new or incomplete accounts.
  let [account, profile, enabled] = await Promise.all([
    read(desk, 'deskAccounts', uid), read(desk, 'deskProfiles', uid), !readOnly && mailEnabled(desk)
  ]);
  desk.mailEnabled = enabled;
  if (!readOnly && !account?.email) account = await withMail(desk, mail => s.runTransaction(desk.db, async tx => {
    const previous = (await tx.get(ref)).data();
    if (previous) {
      if (!previous.email) tx.update(ref, { email: identity.email });
      return previous;
    }
    const record = {
      email: identity.email, name: (identity.displayName || identity.email).slice(0,120),
      role: 'member', blocked: false, created: s.serverTimestamp()
    };
    tx.set(ref, record);
    if (mail) queueMail(desk, tx, 'welcome', '', {uid, kind:'account', version:1, feedback:''});
    return record;
  }));
  if (!account || account.blocked || profile?.status) throw roleError();
  desk.approvedProfile = profile;
  const owner = await digest('reviewer/' + uid) === desk.config.reviewerHash;
  desk.user = { id: uid, login: identity.displayName || 'Google account', photo: identity.photoURL, owner, admin: owner || (account.role === 'admin' && !!profile?.handle) };
  desk.unified = true;
  if (!readOnly && desk.user.admin) desk.publisherStatus = await read(desk, 'deskSystem', 'publisher');
}

// The UI follows the same access documents that rules check on every request.
export function watchAccess(desk, onLoss, onChange) {
  const { id, admin, owner } = desk.user;
  let stopped = false, checking = false;
  async function check() {
    if (stopped || checking || document.hidden) return;
    checking = true;
    try {
      const [account, profile] = await Promise.all([
        read(desk, 'deskAccounts', id), read(desk, 'deskProfiles', id)
      ]);
      if (stopped) return;
      if (!account || account.blocked || profile?.status || (!owner && admin && account.role !== 'admin'))
        throw roleError();
      if ((!admin && account.role === 'admin' && profile?.handle) || desk.approvedProfile?.sha !== profile?.sha ||
          desk.approvedProfile?.handle !== profile?.handle) onChange?.();
    } catch (error) {
      if (!stopped && (error.code === 'permission-denied' || error instanceof Problem)) {
        stop();
        onLoss();
      }
    } finally { checking = false; }
  }
  const timer = setInterval(check, 60000);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  function stop() {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('focus', check);
  }
  return stop;
}

function audit(desk, tx, action, target) {
  const event = crypto.randomUUID();
  tx.set(documentRef(desk, 'deskEvents', event), {
    actor: desk.user.id, action, target, time: desk.store.serverTimestamp()
  });
  return event;
}

export async function changeAccess(desk, account, change) {
  if (!desk.user.admin || account.id === desk.user.id) throw roleError();
  const ref = documentRef(desk, 'deskAccounts', account.id);
  if (desk.user.owner) await desk.connection.recent();
  return desk.store.runTransaction(desk.db, async tx => {
    const current = (await tx.get(ref)).data();
    if (!current || account.role !== current.role || account.blocked !== current.blocked)
      throw new Problem(409, 'Account changed. Refresh and try again.');
    const { role, blocked } = { ...current, ...change };
    const event = audit(desk, tx, role + (blocked ? '-blocked' : '-active'), account.id);
    tx.update(ref, { role, blocked, event });
  });
}

export async function saveSettings(desk, applications, articles) {
  const batch = desk.store.writeBatch(desk.db);
  const event = audit(desk, batch, 'settings', 'desk');
  batch.set(documentRef(desk, 'deskSystem', 'settings'), { applications, articles, event });
  await batch.commit();
}

function addJob(desk, batch, kind, payload, id = crypto.randomUUID()) {
  if (!desk.user.admin || !desk.publisherStatus?.ready)
    throw new Problem(503, 'Publishing is waiting for the owner to connect GitHub Actions.');
  batch.set(documentRef(desk, 'deskJobs', id), {
    kind, payload, actor: desk.user.id, state: 'queued', created: desk.store.serverTimestamp()
  });
  return id;
}

export async function enqueue(desk, kind, payload) {
  const batch = desk.store.writeBatch(desk.db);
  const id = addJob(desk, batch, kind, JSON.parse(JSON.stringify(payload)));
  await batch.commit();
  return id;
}

export async function stagePicture(desk, path, content) {
  if (!content.length || content.length > 4194304) throw new Problem(400, 'Choose a picture up to 3 MB.');
  const batch = desk.store.writeBatch(desk.db);
  const parts = [];
  for (let start = 0; start < content.length; start += 400000) parts.push(content.slice(start, start + 400000));
  const id = addJob(desk, batch, 'picture', { path, count: parts.length });
  parts.forEach((part, index) => batch.set(documentRef(desk, 'deskJobs', id, 'parts', String(index)), { content: part }));
  await batch.commit();
  return id;
}

export async function decide(desk, item, action, feedback, taxonomy) {
  if (item.uid === desk.user.id) throw new Problem(403, 'Another administrator must review this submission.');
  const ref = documentRef(desk, 'deskSubmissions', item.id);
  return withMail(desk, mail => desk.store.runTransaction(desk.db, async tx => {
    const row = (await tx.get(ref)).data();
    if (row?.status !== 'pending' || row.version !== item.version || row.uid !== item.uid)
      throw new Problem(409, 'This version has already been reviewed. Refresh the inbox.');
    const version = row.version + 1;
    const publish = action === 'approved';
    const payload = { id: item.id, version };
    if (publish && row.kind === 'post') {
      // Keep the author's submission frozen until the publisher commits the
      // review. A failed approval must restore the original pending version.
      const { validate } = await import('./contributor-data.js?v=profiles-2');
      const source = taxonomy ?? row.data;
      const {domain, topics} = validate('post', { ...row.data, domain:source.domain, topics:source.topics }, true);
      payload.taxonomy = {domain, topics};
    }
    const event = publish ? addJob(desk, tx, 'review', payload) : audit(desk, tx, action, item.id);
    tx.update(ref, { version, status: publish ? 'publishing' : action, feedback: feedback.trim(),
      updated: desk.store.serverTimestamp(), event });
    if (mail && !publish) queueMail(desk, tx, action, item.id, { ...row, version, feedback: feedback.trim() });
  }));
}
