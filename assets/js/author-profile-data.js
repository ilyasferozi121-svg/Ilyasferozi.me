// Shared, versioned catalog for the private profile editor and the publisher.
// Values remain plain text; public templates escape them rather than render HTML.
const field = (key, label, limit = 180, type = 'text') => ({ key, label, limit, type });
const text = (key, label, limit = 1500) => field(key, label, limit, 'textarea');
const url = (key, label) => field(key, label, 500, 'url');
export const profileSections = [
  ['basics', 'The basics'], ['about', 'About you'], ['background', 'Background'],
  ['work', 'Work & writing'], ['recognition', 'Recognition'], ['connect', 'Links & contact'], ['review', 'Review']
].map(([id, label]) => ({ id, label }));
export const scalarGroups = [
  { key: 'identity', label: 'Your introduction', section: 'about', fields: [
    field('title', 'Professional title'), text('shortBio', 'Short biography', 500),
    field('byline', 'Preferred byline'), field('nativeName', 'Name in another script'),
    field('pronunciation', 'Name pronunciation'), field('currentRole', 'Current role'),
    text('additionalAffiliations', 'Other affiliations', 800), text('writingApproach', 'Writing approach'),
    text('highlights', 'Selected highlights', 600),
    field('photoCredit', 'Photo credit', 300), text('disclosures', 'Interests and disclosures'),
    text('funding', 'Funding disclosure', 800), text('corrections', 'Corrections policy', 800),
    text('searchDescription', 'Search description', 300)
  ] },
  { key: 'expertise', label: 'Expertise & interests', section: 'about', fields: [
    text('domains', 'Subject areas', 600), text('topics', 'Topics', 800), text('regions', 'Regions', 500),
    text('methods', 'Methods', 600), text('skills', 'Skills', 800), text('languages', 'Languages', 500)
  ] },
  { key: 'contact', label: 'Professional contact', section: 'connect', fields: [
    field('professionalEmail', 'Public professional email', 254, 'email'),
    field('professionalPhone', 'Professional phone', 90), text('institutionContact', 'Institution contact', 500),
    text('availability', 'Availability', 600), text('collaboration', 'Collaboration interests', 800),
    field('timezone', 'Time zone', 90), field('preferredContact', 'Preferred contact method', 180),
    url('booking', 'Booking link'), url('pressKit', 'Press kit'), url('cv', 'CV or résumé')
  ] }
];
const description = text('description', 'Description');
const dates = [field('start', 'Start', 40), field('end', 'End or present', 40)];
const link = url('url', 'Related link');
const collection = (key, label, section, fields, max = 12) => ({ key, label, section, fields, max });
export const collectionSpecs = [
  collection('education', 'Education', 'background', [field('degree', 'Degree or qualification'), field('institution', 'Institution'), field('field', 'Field of study'), field('specialization', 'Specialization'), field('thesis', 'Thesis or dissertation', 300), field('location', 'Location'), ...dates, description, link]),
  collection('experience', 'Experience', 'background', [field('role', 'Role'), field('organization', 'Organization'), field('type', 'Type of experience', 90), field('location', 'Location'), ...dates, description, link]),
  collection('projects', 'Projects', 'work', [field('title', 'Project'), field('role', 'Your role'), field('organization', 'Organization'), field('type', 'Type', 90), field('status', 'Status', 90), field('collaborators', 'Collaborators', 600), text('outcomes', 'Outcomes', 1000), ...dates, description, link, url('image', 'Project image'), field('imageAlt', 'Image description', 300), field('imageCredit', 'Image credit', 300), field('imageCaption', 'Image caption', 500)]),
  collection('publications', 'Selected publications', 'work', [field('title', 'Title', 300), field('type', 'Publication type', 90), field('venue', 'Journal or publisher'), field('year', 'Year', 20), field('authors', 'Authors', 600), field('doi', 'DOI', 180), description, link], 30),
  collection('teaching', 'Teaching & mentoring', 'work', [field('title', 'Course or activity'), field('institution', 'Institution'), field('audience', 'Audience'), ...dates, description, link]),
  collection('talks', 'Talks & presentations', 'work', [field('title', 'Title', 300), field('event', 'Event'), field('location', 'Location'), field('date', 'Date', 40), field('type', 'Type', 90), description, link, url('recording', 'Recording'), url('slides', 'Slides')]),
  collection('media', 'Media & interviews', 'work', [field('title', 'Title', 300), field('outlet', 'Outlet'), field('type', 'Type', 90), field('date', 'Date', 40), description, link]),
  collection('awards', 'Awards & honours', 'recognition', [field('title', 'Award'), field('organization', 'Awarding organization'), field('year', 'Year', 20), description, link]),
  collection('certifications', 'Certifications', 'recognition', [field('title', 'Certification'), field('organization', 'Issuing organization'), field('year', 'Year', 20), field('expires', 'Expiry', 40), field('credentialId', 'Credential identifier'), description, link]),
  collection('grants', 'Grants & fellowships', 'recognition', [field('title', 'Grant or fellowship'), field('organization', 'Organization'), field('type', 'Type', 90), field('year', 'Year', 20), field('amount', 'Amount', 90), field('role', 'Your role'), description, link]),
  collection('memberships', 'Memberships & editorial service', 'recognition', [field('title', 'Membership or service'), field('organization', 'Organization'), field('role', 'Your role'), ...dates, description, link]),
  collection('volunteering', 'Volunteering & community', 'recognition', [field('role', 'Role'), field('organization', 'Organization'), ...dates, description, link]),
  collection('links', 'Other professional links', 'connect', [field('label', 'Link label', 120), link, text('description', 'Description', 400)])
];
const legacyKeys = ['name', 'headline', 'bio', 'photo', 'location', 'institution', 'education', 'experience', 'interests', 'website', 'linkedin', 'orcid'];
const visibilityKeys = new Set([...legacyKeys.filter(key => !['name', 'headline', 'bio'].includes(key)),
  'legacy.education', 'legacy.experience', 'featuredArticles', ...scalarGroups.map(group => group.key), ...collectionSpecs.map(spec => spec.key),
  ...scalarGroups.flatMap(group => group.fields.map(spec => group.key + '.' + spec.key))]);
const privateDefaults = new Set(['contact.professionalEmail', 'contact.professionalPhone', 'contact.institutionContact']);
const controls = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function valueFor(value, spec) {
  value ??= '';
  if (typeof value !== 'string' || value.length > spec.limit || controls.test(value))
    throw new Error('Check ' + spec.label + ' and its ' + spec.limit + '-character limit.');
  value = value.trim().replace(/\r\n?/g, '\n');
  if (value && spec.type === 'url') {
    let parsed;
    try { parsed = new URL(value); } catch { /* Return the same readable validation error. */ }
    if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password)
      throw new Error('Enter a valid HTTPS link for ' + spec.label + '.');
    value = parsed.href;
    if (value.length > spec.limit) throw new Error('Shorten the link for ' + spec.label + '.');
  }
  if (value && spec.type === 'email' && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value))
    throw new Error('Enter a valid email address for ' + spec.label + '.');
  return value;
}
export function normalizeDetails(input = {}) {
  if (!isMap(input) || (input.schemaVersion !== undefined && input.schemaVersion !== 2))
    throw new Error('This profile uses an unsupported format.');
  const result = { schemaVersion: 2 };
  const featuredArticles = input.featuredArticles ?? [];
  if (!Array.isArray(featuredArticles) || featuredArticles.length > 3 || featuredArticles.some(value =>
    typeof value !== 'string' || value.length > 300 || !/^\/blogs\/[a-zA-Z0-9_/%.-]+\/$/.test(value)
    || value.includes('..') || /%2e|%2f|%5c/i.test(value)))
    throw new Error('Choose up to three article addresses from your published writing.');
  result.featuredArticles = [...new Set(featuredArticles)];
  for (const group of scalarGroups) {
    const source = input[group.key] ?? {};
    if (!isMap(source)) throw new Error('Check the ' + group.label + ' section.');
    result[group.key] = Object.fromEntries(group.fields.map(spec => [spec.key, valueFor(source[spec.key], spec)]));
  }
  for (const spec of collectionSpecs) {
    const entries = input[spec.key] ?? [];
    if (!Array.isArray(entries) || entries.length > spec.max)
      throw new Error('Keep up to ' + spec.max + ' entries in ' + spec.label + '.');
    result[spec.key] = entries.map(entry => {
      if (!isMap(entry) || (entry.visibility !== undefined && !['public', 'private'].includes(entry.visibility)))
        throw new Error('Check an entry in ' + spec.label + '.');
      return { ...Object.fromEntries(spec.fields.map(field => [field.key, valueFor(entry[field.key], field)])),
        visibility: entry.visibility || 'public' };
    }).filter(entry => spec.fields.some(field => entry[field.key]));
  }
  const visibility = input.visibility ?? {};
  if (!isMap(visibility)) throw new Error('Check the profile visibility settings.');
  result.visibility = {};
  for (const [key, value] of Object.entries(visibility)) {
    if (!visibilityKeys.has(key)) continue;
    if (!['public', 'private'].includes(value)) throw new Error('Choose public or private for profile fields.');
    result.visibility[key] = value;
  }
  if (JSON.stringify(result).length > 180000) throw new Error('Shorten this profile to save it.');
  return result;
}
export function isProfileFieldPublic(details, key) {
  const visibility = details?.visibility || {};
  // Early drafts used the same key for a legacy summary and its new list.
  // Respect that older choice until the author explicitly separates them.
  if (key === 'legacy.education' || key === 'legacy.experience')
    return (visibility[key] || visibility[key.slice(7)] || 'public') === 'public';
  const group = key.includes('.') ? key.split('.')[0] : '';
  if (group && visibility[group] === 'private') return false;
  return (visibility[key] || (privateDefaults.has(key) ? 'private' : 'public')) === 'public';
}
// The private draft is retained in Firebase. Only this explicit projection is
// ever serialized to Git, including on pages that are hidden from navigation.
export function publicProfile(data) {
  const details = data.details === undefined ? undefined : normalizeDetails(data.details);
  const result = Object.fromEntries(legacyKeys.filter(key => Object.hasOwn(data, key)
    && (!details || isProfileFieldPublic(details,
      ['education', 'experience'].includes(key) ? 'legacy.' + key : key))).map(key => [key, data[key]]));
  if (!details) return result;
  const visible = { schemaVersion: 2 };
  if (details.featuredArticles.length && isProfileFieldPublic(details, 'featuredArticles'))
    visible.featuredArticles = details.featuredArticles;
  for (const group of scalarGroups) {
    if (!isProfileFieldPublic(details, group.key)) continue;
    const values = Object.fromEntries(group.fields.filter(field => details[group.key][field.key]
      && isProfileFieldPublic(details, group.key + '.' + field.key)).map(field => [field.key, details[group.key][field.key]]));
    if (Object.keys(values).length) visible[group.key] = values;
  }
  for (const spec of collectionSpecs) {
    if (!isProfileFieldPublic(details, spec.key)) continue;
    const entries = details[spec.key].filter(entry => entry.visibility !== 'private').map(({ visibility, ...entry }) =>
      Object.fromEntries(Object.entries(entry).filter(([, value]) => value)));
    if (entries.length) visible[spec.key] = entries;
  }
  result.details = visible;
  return result;
}
export const publicProfileSections = ['writing', 'background', 'work', 'connect'];
