import { digest, Problem, profileFile, validHandle, validate } from './contributor-data.js?v=5';
import { restrictionPath } from './contributor-github.js?v=5';

const unsupported = path => new Problem(409, 'Cannot safely manage ' + path + '. Check its front matter on GitHub.');

// Only rewrite the exact generated profile and guest post formats. A custom
// article with a byline needs manual review before destructive changes.
function metadata(text, path) {
  const end = text.indexOf('\n---\n', 4);
  if (!text.startsWith('---\n') || end < 0) throw unsupported(path);
  const fields = Object.create(null);
  for (const line of text.slice(4, end).split('\n')) {
    const parts = /^([a-z_]+): (.+)$/.exec(line);
    if (!parts || parts[1] in fields) throw unsupported(path);
    try { fields[parts[1]] = JSON.parse(parts[2]); } catch { throw unsupported(path); }
  }
  return fields;
}

function linkedPost(file, text) {
  if (!/^author_handle\s*:/m.test(text.split('\n---\n')[0])) return null;
  const fields = metadata(text, file.path);
  const match = /^_posts\/(\d{4}-\d\d-\d\d)-(guest-\d+|essay-[a-f0-9-]{36})\.html$/.exec(file.path);
  if (!match || !validHandle(fields.author_handle) || fields.layout !== 'post' ||
      typeof fields.title !== 'string' || 'author_credit' in fields) throw unsupported(file.path);
  return { path: file.path, title: fields.title, date: match[1], url: '/blogs/' + match[2] + '/',
    handle: fields.author_handle, text };
}

export class AuthorDirectory {
  constructor(desk) {
    if (!desk.user?.admin) throw new Problem(403, 'Owner access required.');
    this.google = desk.google ? desk : null;
    this.github = this.google ? desk.publishingDesk : desk;
  }

  async load() {
    const gh = this.github;
    const revision = await gh.revision();
    const files = await gh.directoryTree(revision);
    const profiles = [];
    const posts = [];
    const records = new Map();
    if (this.google) {
      try {
        for (const account of await this.google.accounts()) {
          const suffix = (await digest('author/' + account.uid)).slice(0, 12);
          if (records.has(account.handle) || !account.handle.endsWith('-' + suffix)) {
            throw new Problem(409, 'The author identity does not match its profile. Check the Firebase records.');
          }
          records.set(account.handle, account);
        }
      } catch (error) {
        if (error.code !== 'permission-denied') throw error;
        this.needsRules = true;
      }
    }
    for (const file of files) {
      if (/^_authors\/[^/]+\.html$/.test(file.path)) {
        const text = await gh.readBlob(file);
        const fields = metadata(text, file.path);
        const { github_id, handle } = fields;
        if (!validHandle(handle) || file.path !== '_authors/' + handle + '.html' ||
            (github_id !== undefined && (!Number.isSafeInteger(github_id) || github_id <= 0 || github_id === gh.user.id))) {
          throw unsupported(file.path);
        }
        const data = validate('profile', fields, true);
        const entry = { handle, github_id, sha: file.sha, data };
        if (profileFile(entry, data).text !== text) throw unsupported(file.path);
        if (github_id) {
          entry.status = await gh.restriction(github_id);
        } else {
          entry.account = records.get(handle);
          records.delete(handle);
          entry.status = entry.account?.status;
          entry.outOfSync = entry.account && file.sha !== entry.account.sha;
        }
        profiles.push(entry);
      } else if (/^_posts\/.*\.(html|md|markdown)$/i.test(file.path)) {
        const post = linkedPost(file, await gh.readBlob(file));
        if (post) posts.push(post);
      }
    }
    // A lost network response may leave the final Firestore step outstanding.
    for (const account of records.values()) {
      if (account.status === 'removing') profiles.push({ ...account, account, missing: true });
    }
    for (const profile of profiles) {
      profile.posts = posts.filter(post => post.handle === profile.handle).sort((a, b) => b.date.localeCompare(a.date));
    }
    this.revision = revision;
    this.profiles = profiles.sort((a, b) => a.data.name.localeCompare(b.data.name));
    return this.profiles;
  }

  async check(entry, checkPublishing = true) {
    if (!this.profiles?.includes(entry) || !(entry.github_id || entry.account)) {
      throw new Problem(403, 'Open this author from the verified owner directory.');
    }
    if ((await this.github.revision()).head !== this.revision.head) {
      throw new Problem(409, 'The site changed. Refresh the author list.');
    }
    if (checkPublishing && entry.account) await this.google.checkPublishing(entry.account.uid);
  }

  async edit(entry, fields) {
    await this.check(entry);
    if (entry.missing || entry.status === 'removing' || entry.outOfSync) throw new Problem(409, 'Resolve the pending update first.');
    const data = validate('profile', fields, true);
    const sha = await this.github.commit(profileFile(entry, data));
    if (entry.account) {
      try { await this.google.changeAccount(entry.account, { data, sha }); }
      catch { throw new Problem(409, 'GitHub saved the profile. Refresh and choose Sync profile to finish updating Firebase.'); }
    }
  }

  async sync(entry) {
    await this.check(entry);
    if (!entry.outOfSync || entry.missing) throw new Problem(409, 'No profile to synchronize.');
    await this.google.changeAccount(entry.account, { data: entry.data, sha: entry.sha });
  }

  async setSuspended(entry, suspended) {
    // Reactivation must stay possible if publication raced a suspension.
    await this.check(entry, suspended);
    if (entry.missing || entry.status === 'removed' || typeof suspended !== 'boolean') throw new Problem(409, 'Account unavailable.');
    if (entry.account) {
      await this.google.changeAccount(entry.account, { status: suspended ? 'suspended' : null });
    } else {
      const path = await restrictionPath(entry.github_id);
      const text = suspended ? JSON.stringify({ status: 'suspended' }) + '\n' : null;
      await this.github.updateDirectory(this.revision, [{ path, text }], 'Update contributor access');
    }
  }

  async remove(entry, choice, confirmation) {
    if (!['keep', 'remove'].includes(choice) || confirmation !== entry.handle) {
      throw new Problem(400, 'Confirm the author address and article choice.');
    }
    await this.check(entry);
    if (entry.outOfSync || (entry.missing && entry.posts.length)) throw new Problem(409, 'Review the unresolved profile change first.');
    const changes = [{ path: '_authors/' + entry.handle + '.html' }];
    for (const post of entry.posts) {
      const change = { path: post.path };
      if (choice === 'keep') {
        // Use a fixed credit so a future user of this address cannot inherit the byline.
        change.text = post.text.replace(/^author_handle: .+$/m, () => 'author_credit: ' + JSON.stringify(entry.data.name));
      }
      changes.push(change);
    }
    let account = entry.account;
    if (account) {
      // Deny submissions before changing GitHub. A failed write leaves an
      // explicit retryable state instead of silently reopening the account.
      if (account.status !== 'removing') account = await this.google.changeAccount(account, { status: 'removing' });
    } else {
      changes.push({ path: await restrictionPath(entry.github_id), text: '{"status":"removed"}\n' });
    }
    // No additional publication can start once the removing flag is set.
    // Recheck for an approval that started between the initial read and lock.
    if (account) await this.google.checkPublishing(account.uid);
    try {
      if (!entry.missing) await this.github.updateDirectory(this.revision, changes, 'Remove author profile and update article credits');
      if (account) await this.google.changeAccount(account, { status: 'removed' });
    } catch (error) {
      if (!account) throw error;
      throw new Problem(409, 'Removal was interrupted. Access is blocked. Refresh the author list and finish the removal.');
    }
  }
}
