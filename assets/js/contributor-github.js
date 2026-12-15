import {
  Problem, digest, validHandle, publication, parseProfile, encode, decode, localKey, encrypt,
  decrypt, seal, openTicket, ticketPattern, unlock, sealDecision, readDecision
} from './contributor-data.js?v=3';

const owner = 'ilyasferozi121-svg';
const ownerId = 231227306;
const repository = owner + '/Ilyasferozi.me';
const repo = '/repos/' + repository;
const publicPath = 'assets/contributor-public-key.json';
const editor = { name: 'Mohammad Ilyas', email: '231227306+ilyasferozi121-svg@users.noreply.github.com' };
const sha = value => /^[a-f0-9]{40}$/.test(value);
const api = 'https://api.github.com';
export const issueForm = 'https://github.com/' + repository + '/issues/new?title=Encrypted%20contributor%20submission';
export const issueLink = number => 'https://github.com/' + repository + '/issues/' + number;

export async function restrictionPath(id) {
  return '_data/author_access/' + await digest('github/' + id) + '.json';
}

export class Desk {
  #token;
  #draftKey;
  #reviewKey;
  #controller = new AbortController();

  constructor(token) {
    this.#token = token;
  }

  close() {
    this.#controller.abort();
    this.#token = this.#draftKey = this.#reviewKey = null;
  }

  async github(path, method = 'GET', payload) {
    this.#controller.signal.throwIfAborted();
    const response = await fetch(api + path, {
      method, cache: 'no-store', redirect: 'error', credentials: 'omit',
      signal: AbortSignal.any([this.#controller.signal, AbortSignal.timeout(25000)]),
      headers: { Authorization: 'Bearer ' + this.#token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined
    });
    if (response.status === 404 && method === 'GET' && path.startsWith(repo + '/contents/')) return null;
    if (response.status === 401) throw new Problem(401, 'GitHub rejected the access token. Check that it has not expired.');
    if ([409, 422].includes(response.status)) throw new Problem(409, 'GitHub reported a conflict. Refresh before trying again.');
    if (!response.ok) throw new Problem(response.status, 'GitHub declined the request. Check your token permissions and rate limits.');
    return response.json();
  }

  contents(path) {
    return this.github(repo + '/contents/' + path + '?ref=main');
  }

  async signIn() {
    const { id, login, type } = await this.github('/user');
    const handle = login?.toLowerCase();
    if (!Number.isSafeInteger(id) || id < 1 || type !== 'User' || !validHandle(handle)) {
      throw new Problem(403, 'Use a personal GitHub account.');
    }
    const admin = id === ownerId && handle === owner;
    if (admin) {
      const site = await this.github(repo);
      if (site.owner?.id !== id || site.permissions?.admin !== true) throw new Problem(403, 'Repository administrator permission is required.');
    }
    this.user = { id, login: handle, admin };
    this.#draftKey = await localKey(this.#token, id);
    await this.loadPublicKey();
  }

  async restriction(id) {
    const file = await this.contents(await restrictionPath(id));
    if (!file) return null;
    const { status } = JSON.parse(decode(file.content));
    if (!['suspended', 'removed'].includes(status)) throw new Problem(409, 'Invalid author access record.');
    return status;
  }

  async loadPublicKey() {
    const file = await this.contents(publicPath);
    this.publicKey = file ? JSON.parse(decode(file.content)) : null;
    return this.publicKey;
  }

  async unlockInbox(jwk, setup) {
    if (!this.user.admin) throw new Problem(403, 'Owner access required.');
    const pub = setup ? { kty: 'RSA', n: jwk.n, e: jwk.e } : this.publicKey;
    const privateKey = await unlock(jwk, pub);
    if (setup) {
      await this.commit({ path: publicPath, text: JSON.stringify(pub) + '\n' });
      this.publicKey = pub;
    }
    this.#reviewKey = privateKey;
  }

  get unlocked() { return !!this.#reviewKey; }

  async commit(file) {
    if (!this.user.admin) throw new Problem(403, 'Only the owner can publish.');
    const content = encode(file.text);
    const current = await this.contents(file.path);
    if (current && current.content?.replace(/\s/g, '') === content && sha(current.sha)) return current.sha;
    if ((current && (!file.sha || current.sha !== file.sha)) || (!current && file.sha)) {
      throw new Problem(409, 'The file has changed. Refresh and review it again.');
    }
    const result = await this.github(repo + '/contents/' + file.path, 'PUT', {
      message: 'Publish ' + file.path, branch: 'main', content, author: editor, committer: editor,
      ...(file.sha ? { sha: file.sha } : {})
    });
    if (!sha(result.commit?.sha) || result.content?.path !== file.path || !sha(result.content?.sha)) {
      throw new Problem(502, 'No commit confirmation. Check GitHub before retrying.');
    }
    return result.content.sha;
  }

  // Read a single revision, then publish multi-file changes as one fast-forward
  // commit. Never advance the branch over someone else's intervening changes.
  async revision() {
    if (!this.user?.admin) throw new Problem(403, 'Owner access required.');
    const head = await this.github(repo + '/commits/main');
    if (!sha(head.sha) || !sha(head.commit?.tree?.sha)) throw new Problem(502, 'Unable to read the site revision.');
    return { head: head.sha, tree: head.commit.tree.sha };
  }

  async directoryTree(revision) {
    if (!this.user?.admin || !sha(revision.tree)) throw new Problem(403, 'Owner access required.');
    const data = await this.github(repo + '/git/trees/' + revision.tree + '?recursive=1');
    if (data.truncated || data.sha !== revision.tree || !Array.isArray(data.tree)) {
      throw new Problem(409, 'The site file list is incomplete. No files were changed.');
    }
    return data.tree.filter(file => file.type === 'blob');
  }

  async readBlob(file) {
    if (!this.user?.admin || !sha(file.sha) || file.mode !== '100644') throw new Problem(409, 'Unsupported site file.');
    const blob = await this.github(repo + '/git/blobs/' + file.sha);
    if (blob.sha !== file.sha || blob.encoding !== 'base64') throw new Problem(409, 'Could not verify site file.');
    return decode(blob.content);
  }

  async updateDirectory(revision, changes, message) {
    if (!this.user?.admin) throw new Problem(403, 'Owner access required.');
    const current = await this.revision();
    if (revision.head !== current.head || revision.tree !== current.tree) {
      throw new Problem(409, 'The site changed. Refresh the author list before trying again.');
    }
    const tree = changes.map(({ path, text }) => ({
      path, type: 'blob', mode: '100644', ...(text == null ? { sha: null } : { content: text })
    }));
    const base = await this.github(repo + '/git/trees', 'POST', { base_tree: revision.tree, tree });
    if (!sha(base.sha)) throw new Problem(502, 'Unable to prepare this change.');
    const next = await this.github(repo + '/git/commits', 'POST', {
      message, tree: base.sha, parents: [revision.head], author: editor, committer: editor
    });
    if (!sha(next.sha)) throw new Problem(502, 'Unable to prepare this commit.');
    const result = await this.github(repo + '/git/refs/heads/main', 'PATCH', { sha: next.sha, force: false });
    if (result.object?.sha !== next.sha) throw new Problem(502, 'Check GitHub and refresh before retrying.');
  }

  async profile(handle, id) {
    if (!validHandle(handle)) throw new Problem(400, 'Invalid GitHub username.');
    return parseProfile(await this.contents('_authors/' + handle + '.html'), id, handle);
  }

  get prefix() { return 'ilyas.contributor.v1.' + this.user.id + '.'; }

  async save(entry) {
    const name = this.prefix + entry.id;
    const cipher = await encrypt(this.#draftKey, name, entry);
    this.#controller.signal.throwIfAborted();
    try { localStorage.setItem(name, cipher); }
    catch { throw new Problem(400, 'Browser storage is unavailable or full. Keep a copy of your writing.'); }
  }

  async prepare(item, data, send) {
    const { admin, login, id } = this.user;
    if (admin) throw new Problem(403, 'Use the owner editor to write your own posts.');
    if (await this.restriction(id)) throw new Problem(403, 'This account cannot submit work. Contact the editor.');
    if (item.kind === 'post' && !await this.profile(login, id)) throw new Problem(403, 'An approved profile is required.');
    const draft = { id: item.id || crypto.randomUUID(), kind: item.kind, data, updated: Date.now(), status: 'draft' };
    if (send) {
      const pub = await this.loadPublicKey();
      if (!pub) throw new Problem(409, 'The owner has not opened the inbox yet. You can still save this draft.');
      const ticket = await seal(pub, id, item.kind, data);
      draft.ticket = ticket;
      draft.status = 'prepared';
    }
    await this.save(draft);
    return draft;
  }

  async issues() {
    const admin = this.user.admin;
    const query = admin ? 'state=open' : 'state=all&creator=' + encodeURIComponent(this.user.login);
    const tickets = [];
    for (let page = 1; page <= 10; page++) {
      const results = await this.github(repo + '/issues?' + query + '&per_page=100&page=' + page);
      for (const issue of results) {
        if (issue.pull_request || (!admin && issue.user.id !== this.user.id)) continue;
        const match = issue.body?.trim().match(ticketPattern);
        if (match) tickets.push({ issue, ref: match[1] });
      }
      if (results.length < 100) break;
    }
    return tickets;
  }

  async drafts() {
    const list = [];
    this.unreadable = 0;
    for (const name of Object.keys(localStorage).filter(key => key.startsWith(this.prefix))) {
      try { list.push(await decrypt(this.#draftKey, name, localStorage.getItem(name))); }
      catch { this.unreadable++; }
    }
    const outstanding = list.filter(entry => entry.ticket && !['approved', 'changes', 'declined'].includes(entry.status));
    if (outstanding.length) {
      const tickets = await this.issues();
      for (const item of outstanding) {
        const found = tickets.find(({ issue }) => issue.body.trim() === item.ticket.text);
        if (!found) continue;
        const { issue } = found;
        item.number = issue.number;
        item.status = issue.state === 'closed' ? 'closed' : 'pending';
        if (issue.comments) {
          const comments = await this.github(repo + '/issues/' + issue.number + '/comments?per_page=100');
          for (const comment of comments) {
            if (comment.user?.id !== ownerId) continue;
            const result = await readDecision(item.ticket, comment.body.trim());
            if (result) {
              item.status = result.status;
              item.feedback = result.feedback;
              await this.save(item);
              break;
            }
          }
        }
      }
    }
    return list.sort((a, b) => b.updated - a.updated);
  }

  async inbox() {
    if (!this.user.admin || !this.unlocked) throw new Problem(403, 'Unlock your review inbox first.');
    const items = [];
    this.unreadable = 0;
    for (const { issue } of await this.issues()) {
      try {
        const item = await openTicket(this.#reviewKey, issue);
        items.push(item);
      } catch { this.unreadable++; }
    }
    return items;
  }

  async review(item, action, feedback) {
    if (!this.user.admin || !this.unlocked) throw new Problem(403, 'Owner access required.');
    if (!['approved','changes','declined'].includes(action) || (action !== 'approved' && !feedback.trim())) {
      throw new Problem(400, 'Choose an editorial decision and add feedback.');
    }
    const path = repo + '/issues/' + item.number;
    const issue = await this.github(path);
    if (issue.state !== 'open' || issue.body !== item.original || issue.user.id !== item.userId ||
        issue.user.login.toLowerCase() !== item.handle || issue.number !== item.number) {
      throw new Problem(409, 'This submission changed. Refresh and review the current version.');
    }
    const verified = await openTicket(this.#reviewKey, issue);
    if (action === 'approved') {
      if (await this.restriction(verified.userId)) throw new Problem(403, 'This author is suspended or removed.');
      const profile = await this.profile(verified.handle, verified.userId);
      await this.commit(publication(verified, profile));
    }
    try {
      const body = await sealDecision(verified, { status: action, feedback: feedback.trim() });
      await this.github(path + '/comments', 'POST', { body });
      await this.github(path, 'PATCH', { state: 'closed' });
    } catch {
      throw new Problem(502, action === 'approved'
        ? 'Published to GitHub. The issue could not be updated. Check Issues write permission and close the issue on GitHub.'
        : 'Could not confirm feedback and closure. Check the issue and your Issues write permission.');
    }
  }
}
