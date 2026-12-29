import { articleBody, validJpeg } from './writing/markdown.js?v=3';
import { normalizeDetails, publicProfile, publicProfileSections } from './author-profile-data.js?v=profiles-1';

// Only approved fields cross from the reviewed submission to Jekyll. The
// renderer handles article formatting. Authors cannot set front matter, HTML,
// Git paths or author IDs.
export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fields = {
  profile: { name: 90, headline: 140, location: 90, institution: 150, bio: 3000,
    education: 1500, experience: 1500, interests: 600, website: 300, linkedin: 300, orcid: 300 },
  post: { title: 140, summary: 400, domain: 60, topics: 150, body: 40000 }
};

// Keep the existing comma-separated draft field. The first spelling wins so
// acronyms and proper names keep their case in the published tags array.
const label = value => value.normalize('NFC').trim().replace(/\s+/gu, ' ');
export function parseTags(value) {
  const tags = new Map();
  for (const part of (typeof value === 'string' ? value : '').split(',')) {
    const tag = label(part);
    const key = tag.toLowerCase();
    if (tag && !tags.has(key)) tags.set(key, tag);
  }
  return [...tags.values()];
}

function domainName(value) {
  const name = typeof value === 'string' ? label(value) : '';
  if (name.length > 60 || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} &.,'’()/:–-]*$/u.test(name))
    throw new Problem(400, 'Use a subject name of up to 60 characters for each domain.');
  return name;
}

export function validateDomains(values) {
  if (!Array.isArray(values) || !values.length || values.length > 40)
    throw new Problem(400, 'Keep between 1 and 40 article domains.');
  const domains = values.map(domainName);
  if (new Set(domains.map(name => name.toLowerCase())).size !== domains.length)
    throw new Problem(400, 'Each domain must have a different name.');
  return domains;
}

// Only inline, square photos are accepted.
export const photoLimit = 20000;
export function validPhoto(value) {
  return validJpeg(value, photoLimit, true);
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
  if (kind === 'profile' && input.details !== undefined) {
    try { data.details = normalizeDetails(input.details); }
    catch (error) { throw new Problem(400, error.message); }
  }
  if (submit) {
    const required = kind === 'profile' ? ['name', 'headline', 'bio'] : ['title', 'summary', 'body'];
    for (const key of required) if (!data[key]) throw new Problem(400, 'Please complete ' + key + '.');
    if (kind === 'profile' && data.details?.projects.some(project => project.image && !project.imageAlt))
      throw new Problem(400, 'Add an image description for each project image before submitting.');
  }
  if (kind === 'post') {
    if (data.domain) data.domain = domainName(data.domain);
    else if (submit) throw new Problem(400, 'Choose a domain before submitting.');
    else delete data.domain; // A draft can still be saved before a domain is chosen.
    const tags = parseTags(data.topics);
    if (submit && (!tags.length || tags.length > 5))
      throw new Problem(400, 'Add 1 to 5 different tags before submitting.');
    if (submit && tags.some(tag => !/[\p{L}\p{N}]/u.test(tag) || /[<>]/.test(tag)))
      throw new Problem(400, 'Each tag needs a word or number. Remove any angle brackets.');
    data.topics = tags.join(',');
    if (data.topics.length > fields.post.topics) throw new Problem(400, 'Shorten the tags to 150 characters in total.');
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

export const validHandle = value => typeof value === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(value);

export function profileFile({ handle, sha, updated }, fields) {
  if (!validHandle(handle)) throw new Problem(400, 'Invalid profile address.');
  const data = publicProfile(validate('profile', fields, true));
  return { handle, path: '_authors/' + handle + '.html', sha,
    text: frontMatter({ layout: 'author', page_id: 'blogs', title: data.name,
      ...(updated instanceof Date && Number.isFinite(updated.getTime()) && { last_modified_at: updated.toISOString() }),
      description: data.details?.identity?.searchDescription || data.headline, handle, ...data }),
    pages: publicProfileSections.map(section => ({
      path: 'author-pages/' + handle + '/' + section + '.html',
      text: frontMatter({ layout: 'author-section', page_id: 'blogs', author_handle: handle,
        author_profile_page: true, profile_section: section,
        title: section[0].toUpperCase() + section.slice(1) + ' · ' + data.name,
        permalink: '/authors/' + handle + '/' + section + '/' })
    })) };
}

const utf8 = new TextEncoder();

// Only the public pen name, approved profile fields and byline go into GitHub.
// Firebase account identifiers and email addresses stay out of the site.
export async function digest(text) {
  const hash = await crypto.subtle.digest('SHA-256', utf8.encode(text));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

export async function googlePublication(item, profile, updated) {
  const data = validate(item.kind, item.data, true);
  let handle = profile?.handle;
  if (!profile && item.kind === 'profile') {
    const slug = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 25).replace(/^-|-$/g, '') || 'writer';
    handle = slug + '-' + (await digest('author/' + item.uid)).slice(0, 12);
  }
  if (!validHandle(handle)) throw new Problem(403, 'An approved profile is required.');
  if (item.kind === 'profile') {
    return profileFile({ handle, sha: profile?.sha, updated }, data);
  }
  if (!/^[a-f0-9-]{36}$/.test(item.id)) throw new Problem(400, 'Invalid article reference.');
  const date = item.updated.toDate().toISOString().slice(0, 10);
  return { handle, path: '_posts/' + date + '-essay-' + item.id + '.html',
    text: frontMatter({ layout: 'post', title: data.title, description: data.summary,
      author_handle: handle, domain: data.domain, tags: parseTags(data.topics) })
      + articleBody(data.body) };
}
