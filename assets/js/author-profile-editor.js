import { validate } from './contributor-data.js?v=profiles-2';
import { pictureField, portrait } from './contributor-photo.js?v=profiles-2';
import { profileSections, scalarGroups, collectionSpecs, normalizeDetails, publicProfile, isProfileFieldPublic } from './author-profile-data.js?v=profiles-1';

const legacyFields = [
  { key:'name', label:'Public name', limit:90, section:'basics', required:true, help:'Use the name you want readers to see beside your writing.' },
  { key:'headline', label:'Professional headline', limit:140, section:'basics', required:true, placeholder:'For example, Researcher in climate policy', help:'A short line about your work or the subjects you write about.' },
  { key:'bio', label:'Biography', limit:3000, type:'textarea', section:'about', required:true, placeholder:'Introduce yourself, your work and what you hope to share with readers.', help:'A few clear sentences are enough to begin. You can add more detail later.' },
  { key:'location', label:'City or region', limit:90, section:'about' },
  { key:'institution', label:'Primary affiliation', limit:150, section:'about' },
  { key:'interests', label:'Research interests', limit:600, type:'textarea', section:'about' },
  { key:'education', label:'Existing education summary', limit:1500, type:'textarea', section:'background' },
  { key:'experience', label:'Existing experience summary', limit:1500, type:'textarea', section:'background' },
  { key:'website', label:'Personal website', limit:300, type:'url', section:'connect' },
  { key:'linkedin', label:'LinkedIn profile', limit:300, type:'url', section:'connect' },
  { key:'orcid', label:'ORCID profile', limit:300, type:'url', section:'connect' }
];
const clone = value => JSON.parse(JSON.stringify(value));
const element = (tag, text = '', className = '') => {
  const result = document.createElement(tag);
  result.textContent = text;
  if (className) result.className = className;
  return result;
};
const control = (label, action, className = 'btn secondary') => {
  const result = element('button', label, className);
  result.type = 'button';
  result.addEventListener('click', action);
  return result;
};
const hasText = value => typeof value === 'string' && value.trim();
const entryTitle = (entry, spec) => spec.fields.map(field => entry[field.key]).find(hasText) || 'New entry';
const sectionDescriptions = {
  basics:'',
  about:'A short introduction is all you need here. Everything below your biography is optional.',
  background:'Optional. Add the education and experience you want readers to know about, or go straight to review.',
  work:'Optional. Share publications, projects and activities that help readers understand your work.',
  recognition:'Optional. Add awards, qualifications and professional service when relevant to your writing.',
  connect:'Optional. Choose the professional links and contact details you want readers to see.',
  review:'Preview your public profile and check the details before sending it to the editor.'
};
const sectionIcons = {
  basics:'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  about:'M12 8h.01M11 12h1v5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  background:'m3 7 9-4 9 4-9 4-9-4m3 2v6c4 3 8 3 12 0V9M21 7v8',
  work:'M4 4h6a2 2 0 0 1 2 2v15a3 3 0 0 0-3-3H4V4m16 0h-6a2 2 0 0 0-2 2v15a3 3 0 0 1 3-3h5V4',
  recognition:'m12 3 3 6 6 1-4.5 4.5 1 6.5-5.5-3-5.5 3 1-6.5L3 10l6-1 3-6',
  connect:'M10 13a5 5 0 0 0 7 .4l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.4l-3 3a5 5 0 0 0 7 7l2-2',
  review:'m8 12 3 3 5-6M5 3h14v18H5V3'
};

function visible(details, key) {
  return isProfileFieldPublic(details, key);
}

function addValue(container, label, value) {
  if (!hasText(value)) return;
  const row = element('div', '', 'author-preview-row');
  row.append(element('dt', label), element('dd', value));
  container.append(row);
}

// Reader previews use exactly the same public projection as publication. The
// editor/reviewer views deliberately use text nodes, never profile HTML.
export function renderAuthorProfilePreview(container, input, { privateDetails = false } = {}) {
  let data;
  try { data = privateDetails ? clone(input) : publicProfile(input); }
  catch {
    container.replaceChildren(element('p', 'Complete or clear invalid fields to update the public preview.', 'desk-note'));
    return;
  }
  const fragment = document.createDocumentFragment();
  const identity = element('header', '', 'author-profile-preview-head');
  const image = portrait(data, 'Profile preview');
  if (image) identity.append(image);
  const introduction = element('div');
  introduction.append(element('h3', data.name || 'Your public name'));
  if (data.headline) introduction.append(element('p', data.headline));
  identity.append(introduction);
  fragment.append(identity);
  const legacy = element('dl', '', 'author-profile-preview-fields');
  for (const field of legacyFields.filter(field => !['name', 'headline'].includes(field.key)))
    addValue(legacy, field.label, data[field.key]);
  fragment.append(legacy);
  const details = data.details || {};
  if (details.featuredArticles?.length) {
    const featured = element('section');
    featured.append(element('h4', 'Featured writing'));
    const list = element('ul');
    for (const url of details.featuredArticles) {
      const row = element('li');
      const article = [...(document.getElementById('profile-article-index')?.content || document.createDocumentFragment()).querySelectorAll('[data-url]')]
        .find(link => link.dataset.url === url);
      const link = element('a', article?.textContent.trim() || url);
      // Public projection validates paths. A private review may include raw
      // data, so apply the same conservative site-path rule before linking.
      if (/^\/blogs\/[a-zA-Z0-9_/%.-]+\/$/.test(url) && !url.includes('..') && !/%2e|%2f|%5c/i.test(url)) link.href = url;
      row.append(link);
      list.append(row);
    }
    featured.append(list);
    fragment.append(featured);
  }
  for (const group of scalarGroups) {
    const fields = element('dl', '', 'author-profile-preview-fields');
    for (const field of group.fields) addValue(fields, field.label, details[group.key]?.[field.key]);
    if (fields.childElementCount) {
      const section = element('section');
      section.append(element('h4', group.label), fields);
      fragment.append(section);
    }
  }
  for (const spec of collectionSpecs) {
    if (!details[spec.key]?.length) continue;
    const section = element('section');
    section.append(element('h4', spec.label));
    for (const entry of details[spec.key]) {
      const card = element('div', '', 'author-preview-entry');
      if (privateDetails && (entry.visibility === 'private' || !visible(details, spec.key)))
        card.append(element('span', 'Private — excluded from the public profile', 'author-profile-privacy-note'));
      const fields = element('dl', '', 'author-profile-preview-fields');
      for (const field of spec.fields) addValue(fields, field.label, entry[field.key]);
      card.append(fields);
      section.append(card);
    }
    fragment.append(section);
  }
  container.replaceChildren(fragment);
}

function comparisonRows(data) {
  const result = new Map();
  for (const field of legacyFields) result.set(field.label, data?.[field.key] || '');
  result.set('Profile picture', data?.photo || '');
  const details = data?.details || {};
  result.set('Featured articles', (details.featuredArticles || []).join('\n'));
  for (const group of scalarGroups) {
    for (const field of group.fields)
      result.set(group.label + ' · ' + field.label, details[group.key]?.[field.key] || '');
  }
  for (const spec of collectionSpecs) {
    const entries = details[spec.key] || [];
    result.set(spec.label, entries.map((entry, index) => (index + 1) + '. ' +
      spec.fields.filter(field => entry[field.key]).map(field => field.label + ': ' + entry[field.key]).join('\n') +
      (entry.visibility === 'private' ? '\nPrivate entry' : '')).join('\n\n'));
  }
  const keys = new Set(Object.keys(details.visibility || {}));
  for (const key of keys) result.set('Visibility · ' + key, details.visibility[key]);
  return result;
}

export function renderAuthorProfileComparison(container, approved, proposed) {
  const before = comparisonRows(approved || {}), after = comparisonRows(proposed);
  const section = element('details', '', 'author-profile-comparison');
  const changes = element('div');
  let count = 0;
  for (const label of new Set([...before.keys(), ...after.keys()])) {
    if ((before.get(label) || '') === (after.get(label) || '')) continue;
    count++;
    const row = element('section');
    row.append(element('h4', label));
    if (label === 'Profile picture') row.append(element('p', 'The profile picture has changed. Compare the portraits below.'));
    else {
      row.append(element('p', 'Approved', 'author-profile-diff-label'), element('p', before.get(label) || 'Not provided'),
        element('p', 'Proposed', 'author-profile-diff-label'), element('p', after.get(label) || 'Removed'));
    }
    changes.append(row);
  }
  section.append(element('summary', count ? count + ' changed profile ' + (count === 1 ? 'detail' : 'details') : 'No changes to the approved profile'), changes);
  container.replaceChildren(section);
  if (approved?.photo && approved.photo !== proposed.photo) {
    const photo = portrait(approved, 'Previously approved profile picture');
    if (photo) container.append(element('p', 'Previously approved picture', 'desk-note'), photo);
  }
}

export function renderAuthorProfileReview(container, data) {
  const note = element('p', 'Review all submitted details below. Fields marked private are retained in the account and excluded from the published profile.', 'desk-note');
  const privateValues = element('div', '', 'author-profile-private-values');
  const details = data.details || {};
  for (const field of legacyFields) {
    const visibilityKey = ['education','experience'].includes(field.key) ? 'legacy.' + field.key : field.key;
    if (data[field.key] && !visible(details, visibilityKey)) privateValues.append(element('p', field.label + ' is private.'));
  }
  for (const group of scalarGroups) for (const field of group.fields) {
    const path = group.key + '.' + field.key;
    if (details[group.key]?.[field.key] && (!visible(details, group.key) || !visible(details, path)))
      privateValues.append(element('p', group.label + ' · ' + field.label + ' is private.'));
  }
  const values = element('div', '', 'author-profile-review-values');
  renderAuthorProfilePreview(values, data, {privateDetails:true});
  const publicView = element('details', '', 'author-profile-comparison');
  publicView.append(element('summary', 'Preview public profile'));
  const preview = element('div', '', 'author-profile-preview');
  renderAuthorProfilePreview(preview, data);
  publicView.append(preview);
  container.append(note, privateValues, values, publicView);
}

export function publishedAuthorArticles(handle) {
  if (!handle) return [];
  const index = document.getElementById('profile-article-index');
  return [...(index?.content || index || document.createDocumentFragment()).querySelectorAll('[data-author][data-url]')]
    .filter(link => link.dataset.author === handle)
    .map(link => ({url:link.dataset.url, title:link.textContent.trim()}));
}

export function createAuthorProfileEditor({ data = {}, onDirty = () => {}, onSave, onSection = () => {}, photoEditable = true,
  autosave = true, requirePhoto = true, publishedArticles = [], navigation, editingAuthor, onBack,
  publicationNotice = 'Changes stay private until you submit them for review.' }) {
  const form = element('form', '', 'desk-form author-profile-editor');
  form.method = 'post';
  form.noValidate = true;
  form.addEventListener('submit', event => event.preventDefault());
  const details = normalizeDetails(data.details || {});
  const source = clone(data);
  let active = 'basics', revision = 0, savedRevision = 0, timer, inFlight, disposed = false, blocked = false;
  const heading = element('div', '', 'author-profile-editor-heading');
  const guide = element('section', '', 'author-profile-guide');
  guide.setAttribute('aria-label', 'Profile setup progress');
  const stepLabel = element('p', '', 'author-profile-step-label');
  const journey = element('ol', '', 'author-profile-journey');
  const journeyItems = new Map();
  for (const [index, id] of ['basics','about','review'].entries()) {
    const row = element('li');
    const jump = control('', () => setSection(id, true), 'author-profile-step');
    jump.append(element('span', String(index + 1), 'author-profile-step-number'),
      element('span', id === 'basics' ? 'Basics' : id === 'about' ? 'About' : 'Review'));
    row.append(jump);journey.append(row);journeyItems.set(id,jump);
  }
  const essentials = element('div', '', 'author-profile-essentials');
  const essentialsText = element('p');
  const essentialMeter = element('progress');
  essentialMeter.setAttribute('aria-label', 'Required profile details added');
  essentials.append(essentialsText,essentialMeter);
  guide.append(stepLabel,journey,essentials,
    element('p', requirePhoto ? 'Picture, public name, headline and biography. Everything else is optional.' :
      'Public name, headline and biography. Everything else is optional.', 'author-profile-guide-note'));
  const saveStatus = element('p', publicationNotice, 'author-profile-save-status');
  saveStatus.setAttribute('role', 'status');
  saveStatus.setAttribute('aria-live', 'polite');
  const previewToggle = control('Preview profile', () => {
    preview.hidden = !preview.hidden;
    previewToggle.setAttribute('aria-expanded', String(!preview.hidden));
    if (!preview.hidden) updatePreview();
  });
  previewToggle.setAttribute('aria-label','Preview public profile');
  previewToggle.setAttribute('aria-controls', 'author-live-preview');
  previewToggle.setAttribute('aria-expanded', 'false');
  heading.append(saveStatus, previewToggle);
  const body = element('div', '', 'author-profile-editor-body');
  const panels = new Map();
  const preview = element('aside', '', 'author-profile-preview');
  preview.id = 'author-live-preview';
  preview.hidden = true;
  preview.setAttribute('aria-label', 'Public profile preview');
  const previewBody = element('div');
  preview.append(element('h3', 'Public profile preview'), element('p', 'Only details marked public appear here.', 'desk-note'), previewBody);
  const feedback = element('p', '', 'author-profile-error');
  feedback.setAttribute('role', 'alert');
  feedback.hidden = true;
  const recovery = control('Download unsaved profile', () => downloadProfile());
  recovery.hidden = true;
  const footer = element('div', '', 'author-profile-footer');
  const back = control('Back', () => step(-1));
  const next = control('Next', () => step(1), 'btn');
  const saveButton = control('Save draft', () => save(false));
  const reviewPreview = element('div', '', 'author-profile-preview');
  const confirmation = element('input');
  confirmation.type = 'checkbox';
  confirmation.id = 'author-profile-confirm';
  confirmation.name = 'profile_public_confirmation';
  const consent = element('label', '', 'author-profile-confirmation');
  consent.append(confirmation, element('span', 'I confirm these details are accurate and I agree to publish the information marked public after editorial approval.'));
  const inputFields = new Map();
  const fieldRegistry = [];
  const requiredReview = element('section', '', 'author-profile-required-review');
  const requiredReviewTitle = element('h4');
  const requiredReviewList = element('ul');
  requiredReview.append(requiredReviewTitle,requiredReviewList);
  let submissionControl;

  function requiredDetails() {
    const value = rawData();
    return [
      ...(requirePhoto ? [{key:'photo',label:'Profile picture',complete:!!value.photo,section:'basics'}] : []),
      {key:'name',label:'Public name',complete:!!value.name.trim(),section:'basics'},
      {key:'headline',label:'Professional headline',complete:!!value.headline.trim(),section:'basics'},
      {key:'bio',label:'Biography',complete:!!value.bio.trim(),section:'about'}
    ];
  }
  function updateProgress() {
    const required = requiredDetails(), complete = required.filter(item => item.complete).length;
    essentialsText.textContent = complete === required.length ? 'Your essential details are ready.' : complete + ' of ' + required.length + ' essential details added';
    essentialMeter.max = required.length;essentialMeter.value = complete;
    requiredReviewTitle.textContent = complete === required.length ? 'Your essentials are ready to review' : 'A few details to add before submitting';
    requiredReviewList.replaceChildren();
    for (const item of required) {
      const row = element('li', '', item.complete ? 'is-complete' : '');
      row.append(element('span', item.complete ? '✓' : '○', 'author-profile-check-mark'));
      const jump = control((item.complete ? 'Review ' : 'Add ') + item.label.toLowerCase(), () => {
        setSection(item.section, true);
        const input = item.key === 'photo' ? form.querySelector('.desk-picture button') : inputFields.get(item.key);
        input?.focus();
      }, 'author-profile-check-link');
      row.append(jump,element('span',item.complete ? 'Added' : 'Needed','author-profile-check-state'));
      requiredReviewList.append(row);
    }
  }

  function status(message, error = false) {
    saveStatus.textContent = message;
    saveStatus.classList.toggle('author-profile-error', error);
  }
  function rawData() {
    const value = {...source, details:clone(details)};
    for (const field of legacyFields) value[field.key] = inputFields.get(field.key).value;
    value.photo = form.elements.namedItem('photo')?.value || '';
    return value;
  }
  function updatePreview() {
    const value = rawData();
    if (!preview.hidden) renderAuthorProfilePreview(previewBody, value);
    if (active === 'review') renderAuthorProfilePreview(reviewPreview, value);
    updateProgress();
  }
  function changed() {
    revision++;
    confirmation.checked = false;
    onDirty(true);
    clearTimeout(timer);
    feedback.hidden = true;
    if (!blocked) {
      status(autosave && onSave ? 'Unsaved changes — saving shortly…' : 'Unsaved profile changes.');
      // A save already in flight schedules its own follow-up for a newer
      // revision. A second timer could fire after submission or a conflict.
      if (autosave && onSave && !inFlight) timer = setTimeout(() => save(false), 1400);
    } else status('Autosave is paused. Download your changes before refreshing.', true);
    updatePreview();
  }
  function visibilityToggle(path, label = 'Show on public profile') {
    const wrapper = element('label', '', 'author-profile-visibility');
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.checked = visible(details, path);
    checkbox.setAttribute('aria-label', label + ': ' + path);
    checkbox.addEventListener('change', () => { details.visibility[path] = checkbox.checked ? 'public' : 'private'; changed(); });
    wrapper.append(checkbox, element('span', label));
    return wrapper;
  }
  function field(spec, value, path, setValue, {required = false, privacy = true, privacyPath = path} = {}) {
    const wrapper = element('div', '', 'author-profile-field');
    const label = element('label', spec.label + (required ? ' *' : ''));
    const input = element(spec.type === 'textarea' ? 'textarea' : 'input');
    input.name = path;
    input.id = 'author-' + path.replaceAll('.', '-');
    if (input.tagName === 'TEXTAREA') input.rows = spec.key === 'bio' ? 5 : 3;
    else input.type = ['url','email'].includes(spec.type) ? spec.type : 'text';
    input.maxLength = spec.limit || 300;
    input.required = required;
    input.value = value || '';
    if (spec.type === 'url') input.placeholder = 'https://';
    if (['start','end','year','date','expires'].includes(spec.key)) input.placeholder = spec.key === 'end' ? '2025 or Present' : '2025 (an approximate year is fine)';
    if (spec.placeholder) input.placeholder = spec.placeholder;
    const error = element('p', '', 'author-profile-field-error');
    error.id = input.id + '-error';error.hidden = true;
    input.addEventListener('input', () => {
      setValue(input.value);
      input.removeAttribute('aria-invalid');error.hidden = true;
    });
    label.append(input);
    wrapper.append(label);
    if (spec.help) {
      const hint = element('p', spec.help, 'author-profile-field-hint');
      hint.id = input.id + '-hint';wrapper.append(hint);
      input.setAttribute('aria-describedby', hint.id + ' ' + error.id);
    } else input.setAttribute('aria-describedby',error.id);
    wrapper.append(error);
    if (privacy) wrapper.append(visibilityToggle(privacyPath));
    fieldRegistry.push({input,spec,path,error});
    return {wrapper, input};
  }
  for (const spec of profileSections) {
    const panel = element('section', '', 'author-profile-section');
    panel.id = 'author-profile-' + spec.id;
    panel.hidden = spec.id !== active;
    panel.append(element('h3', spec.label));
    if (sectionDescriptions[spec.id]) panel.append(element('p', sectionDescriptions[spec.id], 'desk-note'));
    panels.set(spec.id, panel);
    body.append(panel);
  }
  const basics = panels.get('basics');
  pictureField(form, data, photoEditable, {node:element, button:control});
  const picture = form.querySelector('.desk-picture') || form.querySelector('.desk-portrait');
  if (picture) basics.append(picture);
  const aboutOptional = element('details', '', 'author-profile-optional-group');
  aboutOptional.append(element('summary','Location, affiliation & interests (optional)'));
  for (const spec of legacyFields) {
    const result = field(spec, data[spec.key], spec.key, () => {}, {required:spec.required,privacy:!spec.required,
      privacyPath:['education','experience'].includes(spec.key) ? 'legacy.' + spec.key : spec.key});
    inputFields.set(spec.key, result.input);
    if (['education','experience'].includes(spec.key) && !data[spec.key]) {
      const extra = element('details', '', 'author-profile-legacy');
      extra.append(element('summary', 'Add an ' + spec.key + ' summary (optional)'), result.wrapper);
      panels.get(spec.section).append(extra);
    } else if (['location','institution','interests'].includes(spec.key)) aboutOptional.append(result.wrapper);
    else panels.get(spec.section).append(result.wrapper);
  }
  panels.get('about').append(aboutOptional);
  for (const group of scalarGroups) {
    const disclosure = element('details', '', 'author-profile-optional-group');
    const filled = group.fields.filter(field => details[group.key]?.[field.key]).length;
    const summary = element('summary', group.label + ' · ' + filled + ' added');
    disclosure.append(summary);
    const section = element('fieldset', '', 'author-profile-group');
    section.append(element('legend', group.label), visibilityToggle(group.key, 'Show these details on my public profile'));
    details[group.key] ||= {};
    for (const spec of group.fields) {
      const path = group.key + '.' + spec.key;
      const result = field(spec, details[group.key][spec.key], path, value => {details[group.key][spec.key] = value;});
      result.input.addEventListener('input', () => {
        summary.textContent = group.label + ' · ' + group.fields.filter(field => details[group.key][field.key]?.trim()).length + ' added';
      });
      section.append(result.wrapper);
    }
    if (group.key === 'contact') section.prepend(element('p', 'Professional email, phone and institution contact are private by default. Check their public visibility only if you want readers to see them. Your Google sign-in email is never added here.', 'desk-note'));
    disclosure.append(section);
    panels.get(group.section)?.append(disclosure);
  }
  const featured = element('details', '', 'author-profile-optional-group');
  featured.append(element('summary', 'Featured articles · choose up to three'));
  featured.append(element('p', publishedArticles.length ? 'Choose up to three of your published articles to highlight on your profile.' :
    'Your published articles will appear here after publication. Existing selections are retained below.', 'desk-note'),
    visibilityToggle('featuredArticles', 'Show featured articles on my public profile'));
  const selectedArticles = [...(details.featuredArticles || []), '', '', ''].slice(0,3);
  selectedArticles.forEach((value,index) => {
    if (!publishedArticles.length && !value) return;
    const wrapper = element('label', 'Featured article ' + (index + 1));
    const select = element('select');
    select.name = 'featured-' + index;
    select.setAttribute('aria-label', 'Featured article ' + (index + 1));
    select.add(new Option('No featured article', ''));
    for (const article of publishedArticles) select.add(new Option(article.title, article.url));
    if (value && !publishedArticles.some(article => article.url === value)) select.add(new Option(value + ' (original selection)', value));
    select.value = value;
    select.addEventListener('change', () => {
      selectedArticles[index] = select.value;
      details.featuredArticles = selectedArticles.filter(Boolean);
      changed();
    });
    wrapper.append(select);
    featured.append(wrapper);
  });
  panels.get('work').append(featured);
  for (const spec of collectionSpecs) {
    const section = element('section', '', 'author-profile-collection');
    const list = element('div', '', 'author-profile-entries');
    const count = element('p', '', 'desk-note');
    details[spec.key] ||= [];
    const add = control('Add ' + (spec.singular || spec.label.toLowerCase()), () => {
      const entry = Object.fromEntries(spec.fields.map(field => [field.key, '']));
      entry.visibility = 'public';
      details[spec.key].push(entry);
      renderEntries(entry);
      changed();
      list.lastElementChild?.querySelector('input,textarea')?.focus();
    });
    function renderEntries(openEntry) {
      list.replaceChildren();
      section.dataset.empty = String(details[spec.key].length === 0);
      count.textContent = details[spec.key].length ? details[spec.key].length + (details[spec.key].length === 1 ? ' entry added' : ' entries added') + ' · up to ' + spec.max : 'Add only what is relevant to your writing.';
      add.disabled = details[spec.key].length >= spec.max;
      for (const entry of details[spec.key]) {
        const card = element('details', '', 'author-profile-entry');
        card.open = entry === openEntry;
        const summary = element('summary', entryTitle(entry, spec));
        card.append(summary);
        for (const itemField of spec.fields) {
          const result = field(itemField, entry[itemField.key], spec.key + '.' + details[spec.key].indexOf(entry) + '.' + itemField.key,
            value => {entry[itemField.key] = value; summary.textContent = entryTitle(entry, spec);}, {privacy:false});
          card.append(result.wrapper);
        }
        const visibility = element('label', '', 'author-profile-visibility');
        const check = element('input');
        check.type = 'checkbox';
        check.checked = entry.visibility !== 'private';
        check.addEventListener('change', () => {entry.visibility = check.checked ? 'public' : 'private'; changed();});
        visibility.append(check, element('span', 'Show this entry on my public profile'));
        card.append(visibility);
        const actions = element('div', '', 'author-profile-entry-actions');
        const move = direction => {
          const entries = details[spec.key], index = entries.indexOf(entry), target = index + direction;
          if (target < 0 || target >= entries.length) return;
          [entries[index], entries[target]] = [entries[target], entries[index]];
          renderEntries(entry);
          changed();
          list.children[target].querySelector('summary')?.focus();
        };
        const up = control('Move up', () => move(-1));
        const down = control('Move down', () => move(1));
        up.disabled = details[spec.key].indexOf(entry) === 0;
        down.disabled = details[spec.key].indexOf(entry) === details[spec.key].length - 1;
        const remove = control('Remove', () => {
          if (spec.fields.some(field => entry[field.key]) && !window.confirm('Remove this ' + spec.label.toLowerCase() + ' entry?')) return;
          details[spec.key].splice(details[spec.key].indexOf(entry), 1);
          renderEntries();
          changed();
          add.focus();
        });
        actions.append(up, down, remove);
        card.append(actions);
        list.append(card);
      }
    }
    section.append(element('h4', spec.label), visibilityToggle(spec.key, 'Show this section on my public profile'), count, list, add);
    renderEntries();
    panels.get(spec.section)?.append(section);
  }
  const enrich = element('details', '', 'author-profile-enrichment');
  enrich.append(element('summary','Add more to your profile (optional)'),
    element('p','You can submit with just the essentials. These sections are here whenever you want to tell readers more.','desk-note'));
  const enrichActions = element('div', '', 'author-profile-enrichment-actions');
  for (const [id,label,description] of [
    ['background','Background','Education and experience'],['work','Work & writing','Projects, publications and activities'],
    ['recognition','Recognition','Awards, qualifications and service'],['connect','Links & contact','Professional links and ways to connect']
  ]) {
    const jump = control('', () => setSection(id, true), 'author-profile-section-link');
    jump.append(element('strong',label),element('span',description),element('span','→','author-profile-link-arrow'));
    enrichActions.append(jump);
  }
  enrich.append(enrichActions);
  panels.get('about').append(enrich);
  const review = panels.get('review');
  const accuracy = element('ul', '', 'author-profile-review-checklist');
  for (const text of [
    'Check that your public name, headline and biography accurately describe you and your work.',
    'Use a current photograph and check that your professional links open the right profiles.',
    'Review which details are public and leave out information you want to keep private.',
    'Confirm your affiliations, qualifications and disclosures are accurate.'
  ]) accuracy.append(element('li',text));
  review.append(requiredReview,element('h4', 'Before you submit'), accuracy, element('h4', 'What readers will see'), reviewPreview, consent,
    element('p','An editor will review your profile before it becomes public. You can return to your account to check the decision and feedback.','author-profile-review-note'));
  footer.append(back, saveButton, next);
  form.append(guide, heading, body, preview, feedback, recovery, footer);
  form.addEventListener('input', event => {
    if (event.target === confirmation) return;
    changed();
  });
  let processingPicture = false;
  const pictureObserver = new MutationObserver(() => {
    if (form.hasAttribute('aria-busy')) processingPicture = true;
    else if (processingPicture) { processingPicture = false; changed(); }
  });
  pictureObserver.observe(form, {attributes:true, attributeFilter:['aria-busy']});

  function setSection(id, route = false) {
    if (!panels.has(id)) id = 'basics';
    active = id;
    for (const [key, panel] of panels) panel.hidden = key !== id;
    navigation.setActive(id);
    back.disabled = id === profileSections[0].id;
    next.hidden = id === 'review';
    next.textContent = id === 'basics' ? 'Continue to About you' : ['about','connect'].includes(id) ? 'Review profile' : 'Continue';
    if (submissionControl) submissionControl.hidden = id !== 'review';
    const requiredIndex = ['basics','about','review'].indexOf(id);
    stepLabel.textContent = requiredIndex === -1 ? 'Optional details · ' + profileSections.find(section => section.id === id).label : 'Step ' + (requiredIndex + 1) + ' of 3 · ' + (id === 'review' ? 'Check and submit' : 'The essentials');
    for (const [key,jump] of journeyItems) {
      if (key === id) jump.setAttribute('aria-current','step');
      else jump.removeAttribute('aria-current');
    }
    updatePreview();
    if (route) {
      onSection(id);
      const title = panels.get(id).querySelector('h3');
      title.tabIndex = -1;
      title.focus({preventScroll:true});
      guide.scrollIntoView({block:'start', behavior:'instant'});
      const bounds = title.getBoundingClientRect();
      if (bounds.bottom > window.innerHeight - 24) window.scrollBy({top:bounds.bottom - window.innerHeight + 24,behavior:'instant'});
    }
  }
  function step(direction) {
    if (direction > 0 && active === 'about') return setSection('review', true);
    if (direction < 0 && active === 'review') return setSection('about', true);
    const index = profileSections.findIndex(section => section.id === active);
    setSection(profileSections[index + direction]?.id || active, true);
  }
  function markInvalid(input, message) {
    const record = fieldRegistry.find(record => record.input === input);
    if (record) {record.error.textContent = message;record.error.hidden = false;}
    input?.setAttribute('aria-invalid','true');
  }
  function reveal(input, message) {
    const panel = input?.closest('.author-profile-section');
    setSection([...panels].find(([,value]) => value === panel)?.[0] || 'review', true);
    for (let ancestor = input?.parentElement; ancestor && ancestor !== form; ancestor = ancestor.parentElement)
      if (ancestor.tagName === 'DETAILS') ancestor.open = true;
    if (input) {
      markInvalid(input,message);
      input.setCustomValidity(message || 'Check this field.');
      input.addEventListener('input', () => input.setCustomValidity(''), {once:true});
      input.focus();
      input.reportValidity();
    }
    throw Object.assign(new Error(message || 'Check the highlighted field.'),{field:input});
  }
  function collect(submit = false) {
    if (form.hasAttribute('aria-busy')) throw new Error('Wait for your picture to finish processing.');
    const value = rawData();
    if (submit) {
      for (const key of ['name','headline','bio']) if (!value[key].trim())
        return reveal(inputFields.get(key), 'Add your ' + ({name:'public name',headline:'professional headline',bio:'biography'})[key] + ' before submitting.');
      if (requirePhoto && !value.photo) return reveal(form.querySelector('.desk-picture button'), 'Choose your own profile picture before submitting.');
      if (!confirmation.checked) return reveal(confirmation, 'Confirm the public information before submitting.');
    }
    try {return validate('profile', value, submit);}
    catch (error) {
      let message = error.message;
      for (const spec of legacyFields)
        message = message.replace('for ' + spec.key + '.', 'for ' + spec.label.toLowerCase() + '.')
          .replace('the ' + spec.key + ' field', 'the ' + spec.label.toLowerCase() + ' field');
      error.message = message;
      const fields = fieldRegistry.filter(record => form.contains(record.input));
      let invalid = fields.filter(record => record.input.value.trim()).find(({input,path}) => {
        if (input.type === 'email') return input.validity.typeMismatch;
        if (input.type !== 'url') return false;
        try {
          const url = new URL(input.value);
          return url.protocol !== 'https:' || !!url.username || !!url.password ||
            (path === 'linkedin' && !['linkedin.com','www.linkedin.com'].includes(url.hostname)) ||
            (path === 'orcid' && url.hostname !== 'orcid.org');
        } catch {return true;}
      });
      if (!invalid && message.includes('image description')) {
        const index = value.details.projects.findIndex(project => project.image && !project.imageAlt);
        invalid = fields.find(record => record.path === 'projects.' + index + '.imageAlt');
      }
      invalid ||= fields.filter(record => record.input.value.trim()).find(record => {
        const {input,spec,path} = record;
        if (message.toLowerCase().includes(spec.label.toLowerCase())) return true;
        return !path.includes('.') && (message.includes('for ' + path + '.') || message.includes('the ' + path + ' field'));
      });
      if (submit && invalid) return reveal(invalid.input,message);
      if (invalid) {markInvalid(invalid.input,message);error.field = invalid.input;}
      throw error;
    }
  }
  function downloadProfile() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(rawData(), null, 2)], {type:'application/json'}));
    const anchor = element('a');
    anchor.href = url;
    anchor.download = 'my-author-profile.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function save(submit = false) {
    clearTimeout(timer);
    if (disposed || !form.isConnected || !onSave) return false;
    if (blocked) {
      feedback.textContent = 'A newer version may exist. Download your changes, refresh the desk and compare before saving again.';
      feedback.hidden = false;
      recovery.hidden = false;
      return false;
    }
    if (inFlight) {
      try { await inFlight; } catch {}
      if (disposed) return false;
      return save(submit);
    }
    let value;
    try { value = collect(submit); }
    catch (error) {
      feedback.textContent = error.message;
      if (error.field && !submit) feedback.append(control('Check this field', () => {
        const panel = error.field.closest('.author-profile-section');
        setSection([...panels].find(([,value]) => value === panel)?.[0] || active,true);
        for (let parent = error.field.parentElement; parent && parent !== form; parent = parent.parentElement)
          if (parent.tagName === 'DETAILS') parent.open = true;
        error.field.focus();
      },'author-profile-error-link'));
      feedback.hidden = false;
      status('Draft not saved yet. Your changes remain in this form.', true);
      recovery.hidden = false;
      return false;
    }
    const snapshotRevision = revision;
    status(submit ? 'Sending profile for review…' : 'Saving private draft…');
    // Submission freezes the reviewed snapshot. Draft autosave deliberately
    // leaves the form editable and tracks any newer revision separately.
    if (submit) form.inert = true;
    saveButton.disabled = true;
    inFlight = Promise.resolve().then(() => onSave(value, submit));
    try {
      await inFlight;
      if (disposed) return true;
      savedRevision = snapshotRevision;
      if (savedRevision === revision) {
        onDirty(false);
        status(submit ? 'Sent for editorial review.' : 'Saved to your account at ' + new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) + '.');
        recovery.hidden = true;
      } else {
        status('More changes to save…');
        if (autosave) timer = setTimeout(() => save(false), 500);
      }
      feedback.hidden = true;
      return true;
    } catch (error) {
      if (disposed) return false;
      blocked = error.status === 409 || error.code === 'permission-denied';
      const message = blocked ? 'Another version or access change stopped this save. Your changes are still in this form. Download them before refreshing.' :
        'Could not save to your account. Your changes remain in this form. ' + error.message;
      status(message, true);
      feedback.textContent = message;
      feedback.hidden = false;
      recovery.hidden = false;
      clearTimeout(timer);
      return false;
    } finally {
      inFlight = null;
      if (submit) form.inert = false;
      saveButton.disabled = false;
    }
  }
  saveButton.hidden = !onSave;
  const items = profileSections.map(spec => ({id:spec.id,label:spec.label,icon:sectionIcons[spec.id],
    onSelect:() => setSection(spec.id, true)}));
  if (onBack) items.unshift({id:'profile-back',label:editingAuthor ? 'Back to Authors' : 'Back to writing desk',
    icon:'m12 19-7-7 7-7M5 12h15',onSelect:() => {
      onBack();
      if (!disposed && form.isConnected) {
        const title = panels.get(active).querySelector('h3');
        title.tabIndex = -1;
        title.focus({preventScroll:true});
      }
    }});
  navigation.setItems(items, active, {
    title:editingAuthor ? 'Editing ' + editingAuthor : 'Author profile',
    omit:editingAuthor ? ['authors'] : ['edit-profile', 'application', 'write']
  });
  setSection(active);
  return {form, collect, save, setSection, navigation, download:downloadProfile,
    setSubmitControl(control) {
      submissionControl = control;
      control.classList.add('author-profile-submit');
      control.hidden = active !== 'review';
      footer.append(control);
    },
    dispose() { disposed = true; clearTimeout(timer); pictureObserver.disconnect(); navigation.setItems([]); },
    get saving() { return !!inFlight; }
  };
}
