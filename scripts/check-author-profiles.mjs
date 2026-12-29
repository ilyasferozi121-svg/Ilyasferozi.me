import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDetails, publicProfile, scalarGroups, collectionSpecs } from '../assets/js/author-profile-data.js';
import { profileFile, validate } from '../assets/js/contributor-data.js';

const legacy = { name: 'Sara Khan', headline: 'Writer', bio: 'Coastal governance',
  education: 'Earlier education', experience: 'Earlier experience', website: 'https://example.org/' };
const details = () => ({ schemaVersion: 2,
  identity: { shortBio: 'Researcher and writer', nativeName: 'سارہ خان', searchDescription: 'Notes from the coast' },
  contact: { professionalEmail: 'private@example.org', professionalPhone: '+92 555 0100', availability: 'Open to collaboration' },
  expertise: { topics: 'Water, cities' },
  education: [{ degree: 'MPhil', institution: 'Example University' }],
  projects: [{ title: 'Coast', url: 'https://example.org/coast', description: 'Public project' },
    { title: 'Unannounced project', visibility: 'private' }],
  featuredArticles: ['/blogs/coast/'], visibility: { website: 'private', 'identity.nativeName': 'private' }
});

test('the optional catalog preserves old profile fields and normalizes every collection', () => {
  const data = validate('profile', { ...legacy, details: details() }, true);
  assert.equal(data.education, legacy.education);
  assert.equal(data.experience, legacy.experience);
  assert.equal(data.details.identity.nativeName, 'سارہ خان');
  assert.equal(data.details.projects[0].visibility, 'public');
  for (const group of scalarGroups) for (const field of group.fields)
    assert.equal(typeof data.details[group.key][field.key], 'string');
  for (const collection of collectionSpecs) assert.ok(Array.isArray(data.details[collection.key]));
  assert.equal(validate('profile', legacy, true).details, undefined);
  assert.equal(normalizeDetails().schemaVersion, 2);
});

test('private scalars, groups, entries and account data never enter a public file', () => {
  const input = { ...legacy, details: details(), email: 'account@example.org', uid: 'private-uid', role: 'admin' };
  const approved = validate('profile', input, true);
  const visible = publicProfile(approved);
  assert.equal(visible.website, undefined);
  assert.equal(visible.details.contact.professionalEmail, undefined);
  assert.equal(visible.details.identity.nativeName, undefined);
  assert.equal(visible.details.visibility, undefined);
  assert.deepEqual(visible.details.projects, [{ title: 'Coast', url: 'https://example.org/coast', description: 'Public project' }]);
  const file = profileFile({ handle: 'sara' }, input);
  const allFiles = [file, ...file.pages].map(file => file.text).join('\n');
  assert.doesNotMatch(allFiles, /private@example|account@example|private-uid|Unannounced|سارہ|visibility|role:/);
  assert.match(allFiles, /Public project/);
  assert.equal(approved.details.contact.professionalEmail, 'private@example.org');
  approved.details.visibility.contact = 'private';
  assert.equal(publicProfile(approved).details.contact, undefined);
  approved.details.visibility.projects = 'private';
  assert.equal(publicProfile(approved).details.projects, undefined);
});

test('contact disclosure requires explicit publication and can be revoked', () => {
  const input = { ...legacy, details: details() };
  assert.doesNotMatch(profileFile({ handle: 'sara' }, input).text, /private@example/);
  input.details.visibility['contact.professionalEmail'] = 'public';
  assert.match(profileFile({ handle: 'sara' }, input).text, /private@example/);
  input.details.visibility['contact.professionalEmail'] = 'private';
  assert.doesNotMatch(profileFile({ handle: 'sara' }, input).text, /private@example/);
});

test('legacy summaries and structured collections have independent visibility with safe old-draft fallback', () => {
  for (const key of ['education', 'experience']) {
    const input = { ...legacy, details: { schemaVersion: 2,
      [key]: [{ ...(key === 'education' ? { degree: 'MPhil' } : { role: 'Researcher' }) }],
      visibility: { [key]: 'private' } } };
    assert.equal(publicProfile(input)[key], undefined);
    assert.equal(publicProfile(input).details[key], undefined);
    input.details.visibility['legacy.' + key] = 'private';
    input.details.visibility[key] = 'public';
    assert.equal(publicProfile(input)[key], undefined);
    assert.equal(publicProfile(input).details[key].length, 1);
    assert.doesNotMatch(profileFile({ handle: 'sara' }, input).text,
      new RegExp(legacy[key]));
    input.details.visibility['legacy.' + key] = 'public';
    input.details.visibility[key] = 'private';
    assert.equal(publicProfile(input)[key], legacy[key]);
    assert.equal(publicProfile(input).details[key], undefined);
  }
  const input = { ...legacy, details: { schemaVersion: 2,
    identity: { shortBio: 'Private introduction' }, visibility: { identity: 'private', 'identity.shortBio': 'public' } } };
  assert.equal(publicProfile(input).details.identity, undefined);
});

test('profile paths and section identities never come from submitted values', () => {
  const file = profileFile({ handle: 'sara' }, { ...legacy, handle: '../other', pages: ['bad'], details: details() });
  assert.equal(file.path, '_authors/sara.html');
  assert.deepEqual(file.pages.map(file => file.path), ['writing', 'background', 'work', 'connect'].map(section =>
    'author-pages/sara/' + section + '.html'));
  for (const page of file.pages) {
    assert.match(page.text, /layout: "author-section"/);
    assert.match(page.text, /author_handle: "sara"/);
    assert.match(page.text, /permalink: "\/authors\/sara\//);
  }
  assert.throws(() => profileFile({ handle: '../other' }, legacy), /address/);
  assert.doesNotMatch(file.text, /last_modified_at:/);
  const updated = new Date('2026-05-01T09:30:00Z');
  assert.match(profileFile({ handle: 'sara', updated }, { ...legacy, last_modified_at: 'fake' }).text,
    /last_modified_at: "2026-05-01T09:30:00.000Z"/);
});

test('catalog validation rejects unsafe links, wrong types, oversized fields and collections', () => {
  for (const input of [null, [], { schemaVersion: 3 }, { identity: [] }, { projects: {} },
    { projects: [{ title: 42 }] }, { identity: { shortBio: 'x'.repeat(501) } },
    { projects: Array.from({ length: 13 }, () => ({ title: 'Project' })) },
    { projects: [{ url: 'javascript:alert(1)' }] }, { projects: [{ url: 'https://name:secret@example.org/' }] },
    { talks: [{ recording: 'http://example.org/' }] }, { contact: { professionalEmail: 'bad\nemail@example.org' } },
    { identity: { nativeName: '\u0000' } }, { visibility: { contact: 'hidden' } },
    { projects: [{ title: 'Project', visibility: 'hidden' }] },
    { featuredArticles: ['/authors/other/'] }, { featuredArticles: ['/blogs/../private/'] },
    { featuredArticles: ['/blogs/%2e%2e/'] }, { featuredArticles: Array(4).fill('/blogs/coast/') }]) {
    assert.throws(() => normalizeDetails(input));
    assert.throws(() => validate('profile', { ...legacy, details: input }, true));
  }
  const normalized = normalizeDetails({ identity: { role: 'admin', shortBio: '  Hello\r\nworld  ' },
    projects: [{ title: 'Coast', handle: 'other' }], account: 'secret', visibility: { injected: 'public' } });
  assert.equal(normalized.identity.shortBio, 'Hello\nworld');
  assert.equal(normalized.identity.role, undefined);
  assert.equal(normalized.projects[0].handle, undefined);
  assert.equal(normalized.account, undefined);
  assert.equal(normalized.visibility.injected, undefined);
});

test('project images can be drafted before an accessible description is supplied', () => {
  const input = { ...legacy, details: { schemaVersion: 2,
    projects: [{ title: 'Coast', image: 'https://example.org/coast.jpg' }] } };
  assert.equal(validate('profile', input, false).details.projects[0].imageAlt, '');
  assert.throws(() => validate('profile', input, true), /image description/);
  assert.throws(() => profileFile({ handle: 'sara' }, input), /image description/);
  input.details.projects[0].imageAlt = 'A coastal survey map';
  assert.match(profileFile({ handle: 'sara' }, input).text, /A coastal survey map/);
});
