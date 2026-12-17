import { register, decide, configFromPage } from './desk-access.js?v=4';
import { digest, googlePublication, Problem, submissionData, validate } from './contributor-data.js?v=6';

export function publicConfig(input) {
  if (/private_key|client_secret|service_account/i.test(input)) {
    throw new Problem(400, 'Use the web app configuration from Project settings. Never paste account credentials.');
  }
  const config = {};
  for (const key of ['apiKey', 'projectId', 'authDomain', 'appId']) {
    // Firebase Console provides a JavaScript literal. Only extract known strings.
    config[key] = input.match(new RegExp('["\x27]?\\b' + key + '["\x27]?\\s*:\\s*["\x27]([a-zA-Z0-9:_.-]+)["\x27]'))?.[1];
  }
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(config.projectId || '') ||
      config.authDomain !== config.projectId + '.firebaseapp.com' ||
      !/^1:\d+:web:[a-zA-Z0-9]+$/.test(config.appId || '') || !/^[\w-]{30,80}$/.test(config.apiKey || '')) {
    throw new Problem(400, 'Paste the Firebase web app configuration with apiKey, projectId, authDomain and appId.');
  }
  return config;
}

export function rulesForOwner(template, uid) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid) || !template.includes("'REVIEWER_UID'")) {
    throw new Problem(400, 'Unable to create owner rules. Sign in with your Google account again.');
  }
  return template.replace("'REVIEWER_UID'", "'" + uid + "'");
}

// Load the pinned browser SDK only for Google sign-in or owner setup.
export async function connectGoogle(config, shared = false, remember = true) {
  const base = 'https://www.gstatic.com/firebasejs/13.5.1/';
  const [core, authSDK, store] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore-lite.js')
  ]);
  const app = core.initializeApp(publicConfig(JSON.stringify(config)), shared ? 'editorial' : crypto.randomUUID());
  const persistence = local => local ? authSDK.browserLocalPersistence : authSDK.browserSessionPersistence;
  const auth = authSDK.initializeAuth(app, {
    persistence: shared ? persistence(remember) : authSDK.inMemoryPersistence, popupRedirectResolver: authSDK.browserPopupRedirectResolver
  });
  const provider = new authSDK.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await auth.authStateReady();
  return {
    store, db: store.getFirestore(app), shared,
    hasSession: () => Boolean(auth.currentUser),
    currentId: () => auth.currentUser?.uid,
    observe: callback => authSDK.onAuthStateChanged(auth, user => callback(user?.uid)),
    remember: enabled => authSDK.setPersistence(auth, persistence(enabled)),
    async recent() {
      const user = auth.currentUser;
      const { claims } = await user.getIdTokenResult();
      if (Date.now() - claims.auth_time * 1000 > 240000) {
        await authSDK.reauthenticateWithPopup(user, provider);
        await user.getIdToken(true);
      }
    },
    async signIn(interactive = true) {
      if (!interactive && !auth.currentUser) return null;
      const user = auth.currentUser || (await authSDK.signInWithPopup(auth, provider)).user;
      if (!user.emailVerified) throw new Problem(403, 'A verified Google account is required.');
      return user;
    },
    async close() {
      try { await authSDK.signOut(auth); } finally { if (!shared) await core.deleteApp(app); }
    }
  };
}

export async function verifyRules({ store, db }) {
  // The owner-only probe is readable even when it does not exist. The other
  // probe must fail, so a database in open test mode cannot be activated.
  async function verifyDenied() {
    try { await store.getDoc(store.doc(db, 'deskCheck', 'forbidden')); }
    catch (error) {
      if (error.code === 'permission-denied') return;
      throw error;
    }
    throw new Problem(403, 'This database allows public access. Publish the owner rules before continuing.');
  }
  await Promise.all([store.getDoc(store.doc(db, 'deskCheck', 'owner')), verifyDenied()]);
}

export function friendlyGoogleError(error) {
  if (error instanceof Problem) return error.message;
  const messages = {
    'auth/popup-blocked': 'Allow pop-ups for this site and try Google sign-in again.',
    'auth/popup-closed-by-user': 'Google sign-in was cancelled.',
    'auth/unauthorized-domain': 'Add this site to Authorized domains under Firebase Authentication settings.',
    'auth/operation-not-allowed': 'Enable Google in Firebase Authentication under Sign-in method.',
    'auth/invalid-api-key': 'Check the web API key in your Firebase project settings.',
    'permission-denied': 'Firebase denied access. Check the published Firestore rules and the selected Google account.',
    'not-found': 'Create the default Cloud Firestore database and publish the rules first.'
  };
  return messages[error.code] || 'Could not finish the request. Check your connection, refresh and try again.';
}

const changed = () => new Problem(409, 'This draft or submission has changed. Refresh and review the latest version.');
const submissions = 'deskSubmissions';
const profiles = 'deskProfiles';

export class GoogleDesk {
  google = true;
  #publisher;
  #closed = false;

  constructor(connection, config) {
    this.connection = connection;
    this.store = connection.store;
    this.db = connection.db;
    this.config = config;
  }

  async signIn({interactive = true, readOnly = false} = {}) {
    const identity = await this.connection.signIn(interactive);
    if (!identity) throw new Problem(401, 'Sign in with Google.');
    if (readOnly) return register(this, identity, true);
    const admin = await digest('reviewer/' + identity.uid) === this.config.reviewerHash;
    // Check independent rules in parallel. Do not grant access until all succeed.
    const roles = this.connection.shared && this.store.getDoc(this.store.doc(this.db, 'deskCheck', 'roles'))
      .then(() => true, error => {
        if (error.code === 'permission-denied') return false; // pre-migration project
        throw error;
      });
    const [unified] = await Promise.all([roles, admin && verifyRules(this.connection)]);
    this.user = { admin, owner: admin, id: identity.uid, login: identity.displayName || 'Google account' };
    if (unified) await register(this, identity);
  }

  close() {
    this.#closed = true;
    this.#publisher?.close();
    this.connection.close().catch(() => {});
  }

  get canPublish() { return this.unified ? !!this.publisherStatus?.ready : this.#publisher?.user?.admin === true; }

  async publisher(token) {
    if (this.connection.shared || this.unified) throw new Problem(403, 'Use the publishing queue.');
    if (!this.user.admin || this.#closed) throw new Problem(403, 'Owner access required.');
    // Only the offline migration fixtures use the retired adapter. Jekyll excludes it.
    const { Desk } = await import('./contributor-github.js?v=6');
    const github = new Desk(token);
    try {
      await github.signIn();
      if (this.#closed || !github.user.admin) throw new Problem(403, 'Use the repository owner’s GitHub token.');
      this.#publisher = github;
    } catch (error) {
      github.close();
      throw error;
    }
  }

  get publishingDesk() {
    if (this.#closed || !this.user?.admin || !this.canPublish) throw new Problem(403, 'Connect GitHub publishing first.');
    return this.#publisher;
  }

  async supportsPhotos() {
    try {
      await this.store.getDoc(this.store.doc(this.db, 'deskCheck', 'profilePhotos'));
      return true;
    } catch (error) {
      if (error.code === 'permission-denied') return false;
      throw error;
    }
  }

  async accounts() {
    if (this.#closed || !this.user?.admin) throw new Problem(403, 'Owner access required.');
    const s = this.store;
    const records = await s.getDocs(s.collection(this.db, profiles));
    return records.docs.map(doc => ({ ...doc.data(), uid: doc.id })).filter(entry => entry.status !== 'removed');
  }

  async checkPublishing(uid) {
    if (this.#closed || !this.user?.admin) throw new Problem(403, 'Owner access required.');
    const s = this.store;
    const queue = await s.getDocs(s.query(s.collection(this.db, submissions), s.where('status', '==', 'publishing')));
    if (queue.docs.some(doc => doc.data().uid === uid)) {
      throw new Problem(409, 'A publication is in progress. If access is blocked, reactivate the author, then finish publication.');
    }
  }

  async changeAccount(previous, update) {
    if (this.#closed || !this.user?.admin || !previous.uid || previous.uid === this.user.id) {
      throw new Problem(403, 'Only the reviewer can manage authors.');
    }
    const s = this.store;
    const ref = s.doc(this.db, profiles, previous.uid);
    return s.runTransaction(this.db, async tx => {
      const record = (await tx.get(ref)).data();
      if (!record || !record.handle || record.handle !== previous.handle || record.sha !== previous.sha ||
          record.status !== previous.status) throw new Problem(409, 'Author details changed. Refresh the author list.');
      const next = { ...record, ...update };
      if (!next.status) delete next.status;
      tx.set(ref, next.status === 'removed' ? { status: 'removed' } : next);
      return { ...next, uid: previous.uid };
    });
  }

  async profile(uid = this.user.id) {
    const snap = await this.store.getDoc(this.store.doc(this.db, profiles, uid));
    return snap.exists() ? snap.data() : null;
  }

  // Keep personal drafts separate from an administrator's review inbox.
  authorView() {
    if (!this.unified || !this.user.admin || this.user.owner || !this.approvedProfile?.handle)
      throw new Problem(403, 'An approved contributor account is required.');
    const author = new GoogleDesk(this.connection, this.config);
    author.user = { ...this.user, admin:false, staff:true };
    author.unified = true;
    author.approvedProfile = this.approvedProfile;
    return author;
  }

  async items() {
    const s = this.store;
    const filter = this.user.admin ? s.where('status', 'in', ['pending', 'publishing']) : s.where('uid', '==', this.user.id);
    const snapshot = await s.getDocs(s.query(s.collection(this.db, submissions), filter));
    const entries = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
    if (this.user.admin) {
      const authors = new Map();
      for (const item of entries) {
        if (!authors.has(item.uid)) authors.set(item.uid, this.profile(item.uid));
      }
      await Promise.all(entries.map(async item => {
        const account = await authors.get(item.uid);
        if (item.kind === 'post') item.author = account?.data?.name;
        item.restricted = !!account?.status;
      }));
    }
    return entries.sort((a, b) => b.updated.toMillis() - a.updated.toMillis());
  }

  async prepare(item, fields, submit) {
    if (this.user.admin || this.#closed) throw new Problem(403, 'Only signed-in contributors can submit work.');
    const account = await this.profile();
    if (account?.status) throw new Problem(403, 'This account cannot submit work. Contact the editor.');
    if (item.kind === 'post' && !account) throw new Problem(403, 'An approved profile is required.');
    const s = this.store;
    const id = item.id || (item.kind === 'profile' ? 'profile-' + this.user.id : crypto.randomUUID());
    const ref = s.doc(this.db, submissions, id);
    const data = submit ? submissionData(item.kind, fields) : validate(item.kind, fields, false);
    const next = { uid: this.user.id, kind: item.kind, data,
      status: submit ? 'pending' : 'draft', feedback: '', version: (item.version || 0) + 1, updated: s.serverTimestamp() };
    // Firestore rules enforce version increments and freeze submitted snapshots.
    try { await s.setDoc(ref, next); }
    catch (error) {
      if (data.photo && error.code === 'permission-denied' && !await this.supportsPhotos()) {
        throw new Problem(403, 'Ask the site owner to enable profile pictures in Manage authors. Your changes are still in this form.');
      }
      throw error;
    }
    return { ...next, updated: s.Timestamp.now(), id };
  }

  async review(item, action, feedback) {
    if (this.#closed || !this.user.admin) throw new Problem(403, 'Only the owner can review submissions.');
    if (!['changes', 'declined', 'approved'].includes(action) || (action !== 'approved' && !feedback.trim())) {
      throw new Problem(400, 'Choose a decision and add feedback.');
    }
    if (this.unified) return decide(this, item, action, feedback);
    if (action === 'approved' && !this.canPublish) throw new Problem(403, 'Connect your GitHub publishing token first.');
    const s = this.store;
    const ref = s.doc(this.db, submissions, item.id);
    const current = async transaction => {
      const doc = await transaction.get(ref);
      const row = doc.data();
      if (!doc.exists() || row.version !== item.version || row.status !== item.status ||
          row.uid !== item.uid || row.kind !== item.kind) throw changed();
      return { ...row, id: doc.id };
    };
    if (action !== 'approved' || item.status !== 'publishing') {
      await s.runTransaction(this.db, async tx => {
        const row = await current(tx);
        if (row.status !== 'pending') throw changed();
        if (action === 'approved') {
          submissionData(row.kind, row.data);
          const account = (await tx.get(s.doc(this.db, profiles, row.uid))).data();
          if (account?.status || (row.kind === 'post' && !account)) {
            throw new Problem(403, 'This author does not have active publishing access.');
          }
        }
        tx.update(ref, { status: action === 'approved' ? 'publishing' : action, feedback: feedback.trim(),
          version: row.version + 1, updated: s.serverTimestamp() });
      });
      if (action !== 'approved') return;
      item = { ...item, status: 'publishing', version: item.version + 1 };
    }

    // A failed or interrupted write leaves a locked snapshot. Retries reuse
    // the same timestamp, GitHub path and contents, even after a page reload.
    const row = await s.runTransaction(this.db, current);
    const profile = await this.profile(row.uid);
    if (profile?.status) throw new Problem(403, 'This account cannot publish.');
    const file = await googlePublication(row, profile);
    const sha = await this.#publisher.commit(file);
    await s.runTransaction(this.db, async tx => {
      await current(tx);
      if (row.kind === 'profile') {
        tx.set(s.doc(this.db, profiles, row.uid), { handle: file.handle, data: validate('profile', row.data, true), sha });
      }
      tx.update(ref, { status: 'approved', version: row.version + 1, updated: s.serverTimestamp() });
    });
  }
}


let sharedConnection;
export async function sharedDesk(remember = true) {
  const config = configFromPage();
  sharedConnection ||= connectGoogle(config, true, remember).catch(error => { sharedConnection = null; throw error; });
  return new GoogleDesk(await sharedConnection, config);
}
