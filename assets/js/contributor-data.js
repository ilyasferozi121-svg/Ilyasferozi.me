// Only these fields cross from the reviewed submission to Jekyll. Never accept raw
// front matter, Markdown, HTML, Git paths or author IDs from the submitter.
export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fields = {
  profile: { name: 90, headline: 140, location: 90, institution: 150, bio: 3000,
    education: 1500, experience: 1500, interests: 600, website: 300, linkedin: 300, orcid: 300 },
  post: { title: 140, summary: 400, topics: 150, body: 40000 }
};

// A 15 KB JPEG leaves room for the other profile fields and encryption
// inside GitHub's issue body limit. Only inline, square photos are accepted.
export const photoLimit = 20000;
export function validPhoto(value) {
  if (typeof value !== 'string' || value.length > photoLimit || value.length % 4 !== 0 ||
      !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  let jpg;
  try { jpg = atob(value); } catch { return false; }
  const word = i => jpg.charCodeAt(i) * 256 + jpg.charCodeAt(i + 1);
  if (word(0) !== 0xffd8 || word(jpg.length - 2) !== 0xffd9) return false;
  let square = false;
  for (let i = 2; i + 4 < jpg.length;) {
    const marker = word(i);
    const size = word(i + 2);
    if (size < 2 || i + 2 + size > jpg.length) return false;
    if (marker === 0xffda) return square;
    if (marker === 0xffc0 || marker === 0xffc2) {
      const height = word(i + 5);
      if (square || size < 11 || height !== word(i + 7) || height < 128 || height > 384) return false;
      square = true;
    } else if (![0xffe0, 0xffe2, 0xffdb, 0xffc4, 0xffdd].includes(marker)) return false;
    i += size + 2;
  }
  return false;
}

// Existing approved profiles and unfinished drafts may predate photos.
export function submissionData(kind, input) {
  const data = validate(kind, input, true);
  if (kind === 'profile' && !data.photo) throw new Problem(400, 'Choose your own profile picture before submitting.');
  return data;
}

export function validate(kind, input, submit) {
  if (!['profile', 'post'].includes(kind) || !input || typeof input !== 'object') {
    throw new Problem(400, 'Choose a profile or an article.');
  }
  const data = {};
  for (const [key, limit] of Object.entries(fields[kind])) {
    const raw = input[key] ?? '';
    if (typeof raw !== 'string' || raw.length > limit || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(raw)) {
      throw new Problem(400, 'Check the ' + key + ' field and its length limit.');
    }
    data[key] = raw.trim().replace(/\r\n?/g, '\n');
  }
  if (kind === 'profile' && input.photo !== undefined && input.photo !== '') {
    if (!validPhoto(input.photo)) throw new Problem(400, 'Invalid profile picture. Choose a different image.');
    data.photo = input.photo;
  }
  if (submit) {
    const required = kind === 'profile' ? ['name', 'headline', 'bio'] : ['title', 'summary', 'body'];
    for (const key of required) if (!data[key]) throw new Problem(400, 'Please complete ' + key + '.');
  }
  for (const key of ['website', 'linkedin', 'orcid']) {
    if (!data[key]) continue;
    let url;
    try { url = new URL(data[key]); } catch {}
    if (!url || url.protocol !== 'https:' || url.username || url.password ||
        (key === 'linkedin' && !['linkedin.com', 'www.linkedin.com'].includes(url.hostname)) ||
        (key === 'orcid' && url.hostname !== 'orcid.org')) {
      throw new Problem(400, 'Enter a valid HTTPS link for ' + key + '.');
    }
    data[key] = url.href;
  }
  return data;
}

function frontMatter(fields) {
  const lines = Object.entries(fields).map(([key, value]) =>
    key + ': ' + JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029'));
  return ['---', ...lines, '---', ''].join('\n');
}

function articleBody(text) {
  // These are .html posts. Escape Liquid delimiters as well as HTML.
  return text.split(/\n\s*\n/).map(part => {
    const tag = part.startsWith('## ') ? 'h2' : 'p';
    const plain = tag === 'h2' ? part.slice(3) : part;
    const safe = plain.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      .replaceAll('{', '&#123;').replaceAll('}', '&#125;').replaceAll('\n', '<br>');
    return '<' + tag + '>' + safe + '</' + tag + '>';
  }).join('\n') + '\n';
}

export const validHandle = value => typeof value === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(value);

export function publication(item, profile) {
  const { handle, userId, number, kind, created } = item;
  if (!validHandle(handle) || !Number.isSafeInteger(userId) || userId <= 0 ||
      !Number.isSafeInteger(number) || number <= 0 || !/^\d{4}-\d\d-\d\d$/.test(created)) {
    throw new Problem(400, 'Invalid GitHub submission identity.');
  }
  if (profile && (profile.handle !== handle || profile.github_id !== userId)) {
    throw new Problem(409, 'This address belongs to another GitHub account.');
  }
  const data = submissionData(kind, item.data);
  if (kind === 'profile') {
    return profileFile({ handle, github_id: userId, sha: profile?.sha }, data);
  }
  if (!profile) throw new Problem(403, 'An approved profile is required.');
  // The issue number and creation day keep the path stable across retries.
  return {
    path: '_posts/' + created + '-guest-' + number + '.html',
    text: frontMatter({ layout: 'post', title: data.title, description: data.summary,
      author_handle: handle, tags: data.topics.split(',').map(t => t.trim()).filter(Boolean) })
      + articleBody(data.body)
  };
}

export function profileFile({ handle, github_id, sha }, fields) {
  if (!validHandle(handle)) throw new Problem(400, 'Invalid profile address.');
  const data = validate('profile', fields, true);
  return { handle, path: '_authors/' + handle + '.html', sha,
    text: frontMatter({ layout: 'author', page_id: 'blogs', title: data.name,
      description: data.headline, ...(github_id ? { github_id } : {}), handle, ...data }) };
}

export function parseProfile(file, userId, handle) {
  if (!file) return null;
  const text = decode(file.content.replace(/\s/g, ''));
  if (!text.startsWith('---\n') || !text.includes('\n---\n')) throw new Error('Unsupported profile format.');
  const lines = text.split('\n---\n')[0].split('\n').slice(1);
  const fields = Object.fromEntries(lines.map(line => {
    const split = line.indexOf(': ');
    return [line.slice(0, split), JSON.parse(line.slice(split + 2))];
  }));
  if (fields.github_id !== userId || fields.handle !== handle) throw new Error('This profile belongs to another account.');
  return { handle, github_id: userId, sha: file.sha, data: validate('profile', fields, true) };
}

const utf8 = new TextEncoder();
const string = bytes => new TextDecoder().decode(bytes);
function base64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
export const encode = text => base64(utf8.encode(text));
export const decode = data => string(bytes(data));

const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' };
const aes = { name: 'AES-GCM', length: 256 };
const subtle = globalThis.crypto?.subtle;
const rawKey = raw => subtle.importKey('raw', raw, aes, false, ['encrypt', 'decrypt']);
const publicKey = jwk => subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, rsa, false, ['encrypt']);

export async function makeReviewKey() {
  const pair = await subtle.generateKey({ ...rsa, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']);
  return subtle.exportKey('jwk', pair.privateKey);
}

export async function unlock(jwk, published) {
  const key = await subtle.importKey('jwk', jwk, rsa, false, ['decrypt']);
  // Verify the key pair before enabling the inbox or writing its public half.
  const challenge = crypto.randomUUID();
  const box = await subtle.encrypt(rsa, await publicKey(published), utf8.encode(challenge));
  if (string(await subtle.decrypt(rsa, key, box)) !== challenge) throw new Error('Key mismatch.');
  return key;
}

export async function localKey(token, userId) {
  return rawKey(await subtle.digest('SHA-256', utf8.encode('ilyas-draft-v1/' + userId + '/' + token)));
}

export async function encrypt(key, context, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(context) }, key, utf8.encode(JSON.stringify(data)));
  return base64(iv) + '.' + base64(new Uint8Array(sealed));
}

export async function decrypt(key, context, packet) {
  const [iv, sealed] = packet.split('.');
  return JSON.parse(string(await subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv), additionalData: utf8.encode(context) }, key, bytes(sealed))));
}

// Public GitHub issues contain a random reference and ciphertext. Binding the
// authenticated issue creator prevents forwarding another user's submission.
export const ticketPattern = /^ILYAS1\.([a-f0-9-]{36})\.([A-Za-z0-9+/=]+)\.([A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+)$/;
export async function seal(jwk, userId, kind, data) {
  const ref = crypto.randomUUID();
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const reply = base64(crypto.getRandomValues(new Uint8Array(32)));
  const wrapped = await subtle.encrypt(rsa, await publicKey(jwk), secret);
  const cipher = await encrypt(await rawKey(secret), userId + '/' + ref, { kind, data: submissionData(kind, data), reply });
  const text = ['ILYAS1', ref, base64(new Uint8Array(wrapped)), cipher].join('.');
  if (text.length > 64500) throw new Problem(400, 'This submission exceeds the GitHub issue size limit after encryption. Shorten the text before sending.');
  return { ref, reply, text };
}

export async function openTicket(key, issue) {
  const match = issue.body?.trim().match(ticketPattern);
  const userId = issue.user?.id;
  const handle = issue.user?.login?.toLowerCase();
  if (!match || issue.pull_request || !validHandle(handle) || !Number.isSafeInteger(userId)) throw new Error('Invalid issue.');
  const [, ref, wrapped, packet] = match;
  const raw = await subtle.decrypt(rsa, key, bytes(wrapped));
  const { kind, data, reply } = await decrypt(await rawKey(raw), userId + '/' + ref, packet);
  if (typeof reply !== 'string' || bytes(reply).length !== 32) throw new Error('Missing reply key.');
  return { kind, data: validate(kind, data, true), handle, userId, ref, reply, number: issue.number,
    created: issue.created_at.slice(0, 10), original: issue.body };
}

export const sealDecision = async (item, decision) =>
  'ILYAS-REPLY1.' + item.ref + '.' + await encrypt(await rawKey(bytes(item.reply)), item.ref, decision);

export async function readDecision(item, body) {
  const prefix = 'ILYAS-REPLY1.' + item.ref + '.';
  if (!body.startsWith(prefix)) return null;
  return decrypt(await rawKey(bytes(item.reply)), item.ref, body.slice(prefix.length));
}

// Only the public pen name, approved profile fields and byline go into GitHub.
// Firebase account identifiers and email addresses stay out of the site.
export async function digest(text) {
  const hash = await crypto.subtle.digest('SHA-256', utf8.encode(text));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

export async function googlePublication(item, profile) {
  const data = validate(item.kind, item.data, true);
  let handle = profile?.handle;
  if (!profile && item.kind === 'profile') {
    const slug = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 25).replace(/^-|-$/g, '') || 'writer';
    handle = slug + '-' + (await digest('author/' + item.uid)).slice(0, 12);
  }
  if (!validHandle(handle)) throw new Problem(403, 'An approved profile is required.');
  if (item.kind === 'profile') {
    return profileFile({ handle, sha: profile?.sha }, data);
  }
  if (!/^[a-f0-9-]{36}$/.test(item.id)) throw new Problem(400, 'Invalid article reference.');
  const date = item.updated.toDate().toISOString().slice(0, 10);
  return { handle, path: '_posts/' + date + '-essay-' + item.id + '.html',
    text: frontMatter({ layout: 'post', title: data.title, description: data.summary,
      author_handle: handle, tags: data.topics.split(',').map(t => t.trim()).filter(Boolean) })
      + articleBody(data.body) };
}
