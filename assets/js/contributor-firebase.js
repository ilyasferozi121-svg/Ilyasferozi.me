import { register, decide, configFromPage, queueMail, withMail } from './desk-access.js?v=profiles-2';
import { digest, Problem } from './account-data.js?v=auth-1';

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
async function connectGoogle(config, remember) {
  const base = 'https://www.gstatic.com/firebasejs/13.5.1/';
  let storePromise;
  const storeSDK = () => storePromise ||= import(base + 'firebase-firestore-lite.js').catch(error => {
    storePromise = null;
    throw error;
  });
  // A hint can start a code download early; it never establishes identity.
  // With no hint we still restore Firebase Auth, including sessions whose
  // application marker was removed, but do not initialize an unused database.
  try {
    if ((remember ? localStorage : sessionStorage).getItem('ilyas.account.active')) storeSDK().catch(() => {});
  } catch { /* Firebase reports unsupported persistence separately. */ }
  const [core, authSDK] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-auth.js')
  ]);
  const app = core.initializeApp(publicConfig(JSON.stringify(config)), 'editorial');
  const persistence = local => local ? authSDK.browserLocalPersistence : authSDK.browserSessionPersistence;
  const auth = authSDK.initializeAuth(app, { persistence: persistence(remember) });
  const provider = new authSDK.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await auth.authStateReady();
  const connection = {
    async loadStore() {
      if (connection.store) return;
      const store = await storeSDK();
      connection.store = store;
      connection.db = store.getFirestore(app);
    },
    hasSession: () => Boolean(auth.currentUser),
    currentId: () => auth.currentUser?.uid,
    observe: callback => authSDK.onAuthStateChanged(auth, user => callback(user?.uid)),
    remember: enabled => authSDK.setPersistence(auth, persistence(enabled)),
    async recent() {
      const user = auth.currentUser;
      const { claims } = await user.getIdTokenResult();
      if (Date.now() - claims.auth_time * 1000 > 240000) {
        await authSDK.reauthenticateWithPopup(user, provider, authSDK.browserPopupRedirectResolver);
        await user.getIdToken(true);
      }
    },
    async signIn(interactive = true) {
      if (!interactive && !auth.currentUser) return null;
      const user = auth.currentUser || (await authSDK.signInWithPopup(auth, provider, authSDK.browserPopupRedirectResolver)).user;
      // Verify the provider of this session, even for linked accounts and restored tabs.
      const { signInProvider } = await user.getIdTokenResult();
      if (signInProvider !== 'google.com' || !user.emailVerified) {
        await authSDK.signOut(auth);
        throw new Problem(403, 'Sign in with a verified Google account.');
      }
      return user;
    },
    close: () => authSDK.signOut(auth)
  };
  if (auth.currentUser) connection.loadStore().catch(() => {});
  return connection;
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

const submissions = 'deskSubmissions';
const profiles = 'deskProfiles';

export class GoogleDesk {
  #closed = false;

  constructor(connection, config) {
    this.connection = connection;
    this.store = connection.store;
    this.db = connection.db;
    this.config = config;
  }

  async signIn({interactive = true, readOnly = false} = {}) {
    // A rejected database download must not release the sign-in button while
    // its Google popup is still active. Let both independent operations settle.
    const [identityResult, databaseResult] = await Promise.allSettled([
      this.connection.signIn(interactive), this.connection.loadStore?.()
    ]);
    if (identityResult.status === 'rejected') throw identityResult.reason;
    if (databaseResult.status === 'rejected') throw databaseResult.reason;
    const identity = identityResult.value;
    if (!identity) throw new Problem(401, 'Sign in with Google.');
    this.store = this.connection.store;
    this.db = this.connection.db;
    if (readOnly) return register(this, identity, true);
    const admin = await digest('reviewer/' + identity.uid) === this.config.reviewerHash;
    // Check independent rules in parallel. Do not grant access until all succeed.
    const roles = this.store.getDoc(this.store.doc(this.db, 'deskCheck', 'roles'))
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
    this.connection.close().catch(() => {});
  }

  get canPublish() {
    return !this.#closed && !!(this.unified && this.user?.admin && this.publisherStatus?.ready);
  }

  async supports(check) {
    try {
      await this.store.getDoc(this.store.doc(this.db, 'deskCheck', check));
      return true;
    } catch (error) {
      if (error.code === 'permission-denied') return false;
      throw error;
    }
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
    author.mailEnabled = this.mailEnabled;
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
    const [{ submissionData, validate }, account] = await Promise.all([
      import('./contributor-data.js?v=profiles-2'), this.profile()
    ]);
    if (account?.status) throw new Problem(403, 'This account cannot submit work. Contact the editor.');
    if (item.kind === 'post' && !account) throw new Problem(403, 'An approved profile is required.');
    const s = this.store;
    const id = item.id || (item.kind === 'profile' ? 'profile-' + this.user.id : crypto.randomUUID());
    const ref = s.doc(this.db, submissions, id);
    const data = submit ? submissionData(item.kind, fields) : validate(item.kind, fields, false);
    const next = { uid: this.user.id, kind: item.kind, data,
      status: submit ? 'pending' : 'draft', feedback: '', version: (item.version || 0) + 1, updated: s.serverTimestamp() };
    // Firestore rules enforce version increments and freeze submitted snapshots.
    try {
      await withMail(this, mail => {
        if (!mail || !submit) return s.setDoc(ref, next);
        const batch = s.writeBatch(this.db);
        batch.set(ref, next);
        queueMail(this, batch, 'submitted', id, next);
        queueMail(this, batch, 'review', id, next);
        return batch.commit();
      });
    } catch (error) {
      if (data.details && error.code === 'permission-denied' && !await this.supports('authorProfiles')) {
        throw new Problem(403, 'Ask the owner to enable expanded author profiles in Settings → Account security. Your changes are still in this form; download a copy before leaving.');
      }
      if (data.domain && error.code === 'permission-denied' && !await this.supports('articleDomains')) {
        throw new Problem(403, 'Ask the editor to enable article domains in Firestore. Your changes are still in this form.');
      }
      if (data.photo && error.code === 'permission-denied' && !await this.supports('profilePhotos')) {
        throw new Problem(403, 'Ask the site owner to enable profile pictures in Manage authors. Your changes are still in this form.');
      }
      throw error;
    }
    return { ...next, updated: s.Timestamp.now(), id };
  }

  async review(item, action, feedback, taxonomy) {
    if (this.#closed || !this.unified || !this.user?.admin) throw new Problem(403, 'An editor must review submissions.');
    if (!['changes', 'declined', 'approved'].includes(action) || (action !== 'approved' && !feedback.trim())) {
      throw new Problem(400, 'Choose a decision and add feedback.');
    }
    return decide(this, item, action, feedback, taxonomy);
  }
}

let sharedConnection;
export async function sharedDesk(remember = true) {
  const config = configFromPage();
  sharedConnection ||= connectGoogle(config, remember).catch(error => { sharedConnection = null; throw error; });
  return new GoogleDesk(await sharedConnection, config);
}
