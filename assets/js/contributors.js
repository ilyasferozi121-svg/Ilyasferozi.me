import { Problem, parseTags, validate, validPhoto } from './contributor-data.js?v=reliable-1';
import { friendlyGoogleError } from './contributor-firebase.js?v=reliable-1';
import { read } from './desk-access.js?v=profiles-2';
import { mountAccount } from './account-session.js?v=reliable-1';
import { writingSteps } from './writing-steps.js?v=1';
import { articleTopics } from './article-topics.js?v=profiles-2';
import { labels } from './account-model.js?v=guided-1';
import { mediaPictures, embedMedia, mediaPayload } from './article-media.js?v=1';
import { articlePicture, pictureField, portrait } from './contributor-photo.js?v=profiles-2';

const byId = id => document.getElementById(id);
const entry = byId('entry');
const session = byId('desk-session');
const signInPanel = byId('desk-signin');
const work = byId('desk-work');
const status = byId('desk-status');
const profileFields = [
  ['name', 'Full name', 90], ['headline', 'Headline', 140], ['bio', 'About you', 3000, 5],
  ['location', 'City or region', 90], ['institution', 'Affiliation', 150],
  ['interests', 'Research interests', 600, 3], ['education', 'Education', 1500, 4],
  ['experience', 'Experience', 1500, 4], ['website', 'Personal website', 300],
  ['linkedin', 'LinkedIn profile', 300], ['orcid', 'ORCID profile', 300]
];
const postFields = [
  ['title', 'Title', 140], ['summary', 'Summary', 400, 3],
  ['domain', 'Primary domain'], ['topics', 'Tags'], ['body', 'Article', 40000, 16]
];

const management = byId('desk-manage');
const tools = byId('desk-tools');
const list = byId('desk-items');
const library = tools.closest('aside');
library.id = 'desk-library';
const libraryToggle = button('Drafts & profile', () => {
  library.hidden = !library.hidden;
  libraryToggle.setAttribute('aria-expanded', String(!library.hidden));
}, 'desk-action');
libraryToggle.setAttribute('aria-controls', library.id);
libraryToggle.hidden = true;
byId('desk-refresh').before(libraryToggle);

function composing(active) {
  session.classList.toggle('desk-composing', active);
  session.querySelector('.desk-copy')?.remove();
  library.hidden = active;
  libraryToggle.hidden = !active;
  libraryToggle.setAttribute('aria-expanded', 'false');
}

let desk, signedInDesk, personalDesk, previousHash;
let state;
let busy = false;
let dirty = false;
let closeRoom;
let profileEditor, navigation;
let articleBody, unpackPictures, packPictures;
let createAuthorProfileEditor, renderAuthorProfileReview, renderAuthorProfileComparison, publishedAuthorArticles;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(label, onClick, style = 'btn secondary') {
  const control = node('button', label, style);
  control.type = 'button';
  control.addEventListener('click', onClick);
  return control;
}

function notify(text, error = false) {
  status.textContent = text;
  status.classList.toggle('desk-error', error);
  (state ? session : signInPanel).prepend(status);
  if (error) status.scrollIntoView({ block: 'nearest' });
}

function discard() {
  if (profileEditor?.saving) {
    notify('Wait for the current profile save to finish before leaving this page.');
    return false;
  }
  return !dirty || window.confirm('Discard your unsaved changes?');
}

function clearDesk() {
  profileEditor?.dispose();
  profileEditor = null;
  closeRoom?.();
  closeRoom = null;
  composing(false);
  session.classList.remove('desk-profile-settings');
  management.hidden = true;
  navigation = signedInDesk = personalDesk = desk = state = null;
  dirty = false;
  work.replaceChildren();
  list.replaceChildren();
  tools.replaceChildren();
  byId('desk-title').textContent = '';
  session.hidden = true;
  entry.hidden = false;
}

async function run(fn, {freeze = true} = {}) {
  if (busy) return;
  busy = true;
  const current = desk;
  signInPanel.inert = true;
  session.querySelector('.desk-columns').inert = freeze;
  notify('Working…');
  try {
    const message = await fn();
    if (current === desk && current) notify(message);
  } catch (error) {
    if (current !== desk) return;
    if (!state) clearDesk();
    const message = friendlyGoogleError(error);
    notify(message, true);
  } finally {
    busy = false;
    signInPanel.inert = false;
    session.querySelector('.desk-columns').inert = false;
  }
}

function link(label, href) {
  const anchor = node('a', label);
  anchor.href = href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  return anchor;
}

function download(filename, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = node('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function articlePreview(body) {
  const preview = node('div', '', 'room-prose guest-reading');
  preview.innerHTML = articleBody(body);
  for (const a of preview.querySelectorAll('a:not([href^="#"])')) { a.rel = 'noopener noreferrer'; a.target = '_blank'; }
  return preview;
}

function articleGuide(form, formData, launcher, save, submit, downloadCopy) {
  // Move the original controls, including embedded picture references. All
  // three views and the full-screen editor share one draft and one FormData.
  const write = node('section', '', 'desk-write');
  const details = node('section', '', 'desk-details');
  const review = node('section', '', 'desk-review');
  const {title, body, summary} = form.elements;
  form.noValidate = true;
  title.placeholder = 'Give your article a title';
  body.placeholder = 'Start writing here…';
  summary.placeholder = 'Introduce your main idea in two or three sentences.';
  const head = node('div', '', 'desk-article-head');
  const count = node('span', '', 'desk-word-count');
  function updateCount() {
    const words = body.value.trim().match(/\S+/g)?.length || 0;
    count.textContent = words.toLocaleString() + (words === 1 ? ' word' : ' words');
  }
  body.addEventListener('input', updateCount);
  updateCount();
  head.append(count, launcher);
  write.append(head, title.closest('label'), body.closest('label'));
  details.append(summary.closest('label'), form.querySelector('.article-topics'));

  const preview = node('article', '', 'desk-preview');
  const submission = node('div', '', 'desk-submission');
  submission.append(node('p', 'You retain the rights to your writing. An editor will review your article before publication.', 'desk-note'));
  if (desk.mailEnabled) submission.append(node('p', 'We’ll email decisions and feedback to your Google account. Reply to reach the editorial team.', 'desk-note'));
  if (submit.disabled) submission.append(node('p', 'Submissions are paused. You can still save your draft.', 'desk-feedback'));
  submission.append(submit);
  review.append(preview, submission);

  function showPreview() {
    preview.replaceChildren();
    if (form.elements.domain.value) preview.append(node('span', form.elements.domain.value, 'desk-domain'));
    preview.append(node('h2', title.value.trim() || 'Untitled article'));
    if (summary.value.trim()) preview.append(node('p', summary.value.trim(), 'desk-abstract'));
    if (state.profile?.data?.name) preview.append(node('p', 'By ' + state.profile.data.name, 'desk-byline'));
    try {
      const text = formData(true).body.trim();
      preview.append(text ? articlePreview(text) : node('p', 'Your article will appear here as you write.', 'desk-note'));
    } catch (error) {
      preview.append(node('p', error.message, 'desk-feedback'));
    }
    const tags = node('div', '', 'desk-preview-tags');
    for (const tag of parseTags(form.elements.topics.value)) tags.append(node('span', tag));
    if (tags.childElementCount) preview.append(tags);
  }

  form.append(write, details, review);
  const steps = writingSteps({
    container:form,
    steps:[{label:'Write', panel:write}, {label:'Details', panel:details}, {label:'Review', panel:review}],
    onStep(index) {
      if (index === 2) showPreview();
      else preview.replaceChildren();
    }
  });
  steps.actions.append(save);
  downloadCopy.textContent = 'Download';
  downloadCopy.setAttribute('aria-label', 'Download readable copy');
  downloadCopy.classList.add('desk-copy');
  libraryToggle.after(downloadCopy);

  // Browser validation cannot focus an input on a hidden step. Show the
  // relevant view first, and allow incomplete drafts on every step.
  function reveal(field, message) {
    steps.go(write.contains(field) ? 0 : 1, false);
    if (message) {
      field.setCustomValidity(message);
      field.addEventListener('input', () => field.setCustomValidity(''), {once:true, capture:true});
    }
    field.scrollIntoView({block:'center', behavior:'instant'});
    field.focus();
    field.reportValidity();
    return false;
  }
  function collect(submitting) {
    if (submitting) {
      for (const field of form.elements) {
        if (!field.willValidate) continue;
        if (!field.validity.valid) return reveal(field);
        if (field.required && !field.value.trim()) return reveal(field, 'Complete this field before submitting.');
      }
    }
    let data;
    try { data = formData(); }
    catch (error) { return reveal(body, error.message); }
    try { return validate('post', data, submitting); }
    catch (error) {
      const input = [title, body, summary].find(field => field.value.length > field.maxLength ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(field.value));
      return reveal(input || form.querySelector('#article-tag'), error.message);
    }
  }
  return { steps, collect };
}

function fieldForm(fields, data, editable, reviewTopics) {
  const form = node('form', '', 'desk-form');
  form.method = 'post';
  form.addEventListener('submit', e => e.preventDefault());
  if (fields === profileFields) {
    if (editable) pictureField(form, data, !state.user.admin, { node, button });
    else {
      const photo = portrait(data, 'Submitted profile picture');
      if (photo) work.append(photo);
    }
  }
  for (const [name, label, max, rows] of fields) {
    if ((editable || reviewTopics) && name === 'domain') {
      form.id = 'article-form';
      articleTopics(form, data);
      if (reviewTopics) work.append(form, node('p', 'Changes to the domain and tags apply only when you approve this article.', 'desk-note'));
      continue;
    }
    if ((editable || reviewTopics) && name === 'topics') continue;
    if (!editable) {
      if (name === 'body' && data.body) {
        work.append(node('h3', label), articlePreview(data.body));
      } else if (data[name]) {
        const value = name === 'topics' ? parseTags(data[name]).join(', ') : data[name];
        work.append(node('h3', label), node('p', value, 'desk-reading'));
      }
      continue;
    }
    const required = ['name', 'headline', 'bio', 'title', 'summary', 'body'].includes(name);
    const field = node('label', label + (required ? ' *' : ''));
    const input = node(rows ? 'textarea' : 'input');
    input.name = name;
    input.maxLength = max;
    input.required = required;
    input.value = data[name] || '';
    if (rows) input.rows = rows;
    if (['linkedin', 'website', 'orcid'].includes(name)) {
      input.type = 'url';
      input.placeholder = 'https://';
    }
    field.append(input);
    if (name === 'body') field.append(node('span', desk.separateMedia
      ? 'Use Markdown or open the editor. Up to eight pictures are stored separately from your text.'
      : 'Use Markdown here or open the editor for formatting and images.', 'desk-note'));
    form.append(field);
  }
  return form;
}

function show(item, photos) {
  if (!discard()) return;
  profileEditor?.dispose();
  profileEditor = null;
  dirty = false;
  const admin = state.user.admin;
  const profile = item.kind === 'profile';
  const fields = profile ? profileFields : postFields;
  const heading = profile ? 'Author profile' : 'Article';
  const editable = !admin && (!item.id || ['draft', 'changes'].includes(item.status));
  composing(editable && !profile);
  session.classList.toggle('desk-profile-settings', editable && profile);
  work.replaceChildren();
  if (!editable || profile) work.append(node('h2', heading));
  if (item.id && (!editable || profile)) work.append(node('p', labels[item.status], 'desk-note'));
  if (item.author) work.append(node('p', 'By ' + item.author, 'desk-note'));
  if (item.feedback) work.append(node('p', 'Editor feedback — ' + item.feedback, 'desk-feedback'));
  if (profile && !editable) work.append(node('p', admin ? 'Check the picture and profile details before publishing.' :
    'Your picture and profile details will be public after approval. Leave out private information.', 'desk-note'));

  // Keep queues text-only. Load private media just for the opened revision.
  if (!profile && item.data.mediaVersion && !photos) {
    const waiting = node('p','Opening article pictures…','desk-note');
    work.append(waiting);
    read(desk,'deskSubmissions',item.id,'media','current').then(record => {
      if (waiting.isConnected) show(item,mediaPictures(item.data,record));
    }).catch(() => {
      if (!waiting.isConnected) return;
      waiting.textContent = 'Could not load the pictures for this version. Refresh the desk before reviewing or editing.';
      work.append(button('Try again',() => show(item),'btn secondary'));
    });
    return true;
  }
  const article = editable && !profile
    ? photos ? {text:item.data.body,pictures:photos} : unpackPictures(item.data.body || '') : null;
  if (article) article.pictures.separate = !!photos || desk.separateMedia;
  const readable = photos ? {...item.data,body:embedMedia(item.data.body,photos)} : item.data;
  const reviewTopics = admin && !profile && item.status === 'pending' && item.uid !== state.user.id &&
    !item.restricted && desk.canPublish;
  let activeProfileEditor;
  const form = profile ? editable ? (activeProfileEditor = profileEditor = createAuthorProfileEditor({
    data:item.data, navigation,
    publishedArticles:publishedAuthorArticles(state.profile?.handle),
    onBack() {
      if (!discard()) return;
      dirty = false;
      const hash = '#desk';
      history.replaceState(null, '', location.pathname + location.search + hash);
      previousHash = hash;
      render(hash);
      const title = work.querySelector('h2');
      if (title) { title.tabIndex = -1; title.focus(); }
    },
    onDirty(value) { if (activeProfileEditor?.form.isConnected) dirty = value; },
    async onSave(data, submit) {
      await saveProfile(data, submit);
      if (activeProfileEditor?.form.isConnected) renderItems();
    },
    onSection(section) {
      const hash = '#profile/' + section;
      history.replaceState(null, '', location.pathname + location.search + hash);
      previousHash = hash;
    }
  })).form : node('div') : fieldForm(fields, article ? { ...item.data, body: article.text } : readable, editable, reviewTopics);
  if (profile && !editable) {
    work.append(form);
    renderAuthorProfileReview(form, item.data);
    if (admin && item.uid) {
      const comparison = node('div');
      comparison.append(node('p', 'Loading the approved profile for comparison…', 'desk-note'));
      form.prepend(comparison);
      const current = desk;
      current.profile(item.uid).then(approved => {
        if (desk !== current || !comparison.isConnected) return;
        if (approved?.data) renderAuthorProfileComparison(comparison, approved.data, item.data);
        else comparison.replaceChildren(node('p', 'This is a new author profile.', 'desk-note'));
      }).catch(() => {
        if (comparison.isConnected) comparison.replaceChildren(node('p', 'Could not load the approved profile. Refresh before making a decision.', 'desk-feedback'));
      });
    }
  }
  if (!profile && (editable || reviewTopics)) form.addEventListener('input', () => { dirty = true; });
  function formData(embedded = false) {
    if (activeProfileEditor) return activeProfileEditor.collect(false);
    const data = Object.fromEntries(new FormData(form));
    if (article) {
      try {
        if (article.pictures.separate) mediaPayload(data.body,article.pictures);
        if (embedded || !article.pictures.separate) data.body = packPictures(data.body,article.pictures);
      }
      catch (error) { throw new Problem(400, error.message); }
    }
    return data;
  }
  async function saveProfile(data, submit) {
    const current = desk;
    let saved;
    try { saved = await current.prepare(item, data, submit); }
    catch (error) {
      if (error.code === 'permission-denied' && item.id) {
        try {
          const latest = await read(current, 'deskSubmissions', item.id);
          if (latest && (latest.version !== item.version || !['draft','changes','approved','declined'].includes(latest.status)))
            throw new Problem(409, 'Another tab changed this profile. Download your changes before refreshing.');
        } catch (latestError) { if (latestError.status === 409) throw latestError; }
      }
      throw error;
    }
    if (desk !== current) return;
    item = saved;
    state.items = [saved, ...state.items.filter(row => row.id !== saved.id)];
  }
  const actions = node('div', '', 'actions');
  const downloadCopy = button('Download readable copy', () => {
    try { download('my-' + item.kind + '.json', editable ? formData(true) : readable); }
    catch (error) { notify(error.message, true); }
  }, article ? 'desk-action' : 'btn secondary');
  if (editable) {
    let guide, launcher;
    const saveItem = async (submit, data = validate(item.kind, formData(), submit)) => {
      const current = desk;
      const saved = await current.prepare(item, data, submit,
        article?.pictures.separate ? article.pictures : undefined);
      if (desk !== current) return;
      dirty = false;
      // Keep the new ID and Firestore version when saving repeatedly without
      // leaving the editor. Subsequent edits must update the same draft.
      item = saved;
      state.items = [saved, ...state.items.filter(row => row.id !== saved.id)];
    };
    if (!profile) {
      launcher = button('Full-screen editor', async () => {
        if (busy || !desk) return;
        const current = desk;
        try {
          const { openWritingRoom } = await import('./writing-room.js?v=reliable-1');
          if (desk !== current || !form.isConnected || busy) return;
          const savedLabel = 'Saved to your account';
          let saved = false;
          closeRoom = openWritingRoom({
            fields: Object.fromEntries(postFields.map(([name]) => [name, form.elements.namedItem(name)])),
            checkArticle() {
              try { validate('post',formData(),true); return []; }
              catch (error) { return [{severity:'error',message:error.message}]; }
            },
            savedLabel, initialDirty: dirty, pictures: article.pictures, articlePicture,
            async save() {
              try { await saveItem(false); }
              catch (error) {
                throw new Error(friendlyGoogleError(error));
              }
              saved = true;
              renderItems();
            },
            onClose(next) {
              closeRoom = null;
              if (dirty) notify('Changes are in this form. Save a draft or send it for review before leaving.');
              else if (saved) notify(savedLabel + '.');
              if (next) guide.steps.go(1);
            }
          });
        } catch { notify('Could not open the full-screen editor. You can still write in the form below.', true); }
      }, 'btn open-room');
    }
    const send = submit => {
      if (activeProfileEditor) {
        if (!submit) return activeProfileEditor.save(false);
        return run(async () => {
          const saved = await activeProfileEditor.save(true);
          if (!saved || !state) return 'Profile has not been submitted. Check the highlighted details.';
          render();
          work.scrollIntoView({block:'start'});
          return 'Sent to the editor. Refresh the desk to see feedback.';
        }, {freeze:false});
      }
      if (form.hasAttribute('aria-busy')) return notify('Wait for your picture to finish processing.', true);
      if (submit && profile && !form.elements.photo.value) {
        form.querySelector('.desk-picture button').focus();
        return notify('Choose your own profile picture before submitting.', true);
      }
      const data = guide?.collect(submit);
      if (guide ? !data : submit && !form.reportValidity()) return;
      run(async () => {
        await saveItem(submit, data);
        if (!state) return '';
        if (guide && !submit) {
          renderItems();
          save.textContent = 'Draft saved';
          return 'Private draft saved to your account.';
        }
        render();
        work.scrollIntoView({ block: 'start' });
        return submit ? 'Sent to the editor. Refresh the desk to see feedback.' : 'Private draft saved to your account.';
      });
    };
    const save = button('Save draft', () => send(false));
    const submit = button('Submit for review', () => send(true), 'btn');
    submit.disabled = desk.settings && (profile ? !state.profile && !desk.settings.applications : !desk.settings.articles);
    if (article) {
      work.append(form);
      guide = articleGuide(form, formData, launcher, save, submit, downloadCopy);
      form.addEventListener('input', () => {
        save.textContent = 'Save draft';
        status.textContent = '';
      });
      return true;
    }
    if (activeProfileEditor) activeProfileEditor.setSubmitControl(submit);
    else actions.append(save, submit);
    if (profile) {
      work.append(form);
      if (submit.disabled) form.append(node('p','New applications are paused. You can still save your private draft.','desk-note'));
    } else work.append(node('p', 'Fields marked * are required for review.', 'desk-note'), form);
    if (desk.mailEnabled) work.append(node('p', 'We’ll email submission updates and feedback to your Google account. Reply to reach the editorial team.', 'desk-note'));
  } else if (admin) {
    const note = node('label', 'Private feedback');
    const feedback = node('textarea');
    feedback.maxLength = 800;
    feedback.rows = 3;
    note.append(feedback);
    if (desk.mailEnabled) note.append(node('span', 'If you request changes or decline, the author will also receive this feedback by email.', 'desk-note'));
    if (item.status === 'publishing') {
      work.append(node('p', 'This version is locked in the publishing queue.'), link('Check publication status', '/admin/#queue'));
      return;
    }
    const own = item.uid === state.user.id;
    if (own) work.append(node('p', 'Another administrator must review your submission.', 'desk-feedback'));
    else work.append(note);
    const decide = action => {
      if (action !== 'approved' && !feedback.value.trim()) return notify('Add feedback first.', true);
      if (action === 'approved' && reviewTopics && !form.reportValidity()) return;
      if (action === 'approved' && !confirm('Approve and publish this ' + heading.toLowerCase() + '?')) return;
      if (action === 'declined' && !confirm('Decline this submission?')) return;
      run(async () => {
        const current = desk;
        if (profile && action === 'approved' && item.data.photo) {
          try { await work.querySelector('.author-profile-review-values .desk-portrait').decode(); }
          catch { throw new Problem(400, 'This picture cannot be displayed. Request a new picture from the author.'); }
        }
        if (!profile && action === 'approved') {
          try { await Promise.all([...work.querySelectorAll('.guest-reading img')].map(img => img.decode())); }
          catch { throw new Problem(400, 'An article image cannot be displayed. Request a replacement before approving.'); }
        }
        if (current !== desk) return '';
        if (action === 'approved' && reviewTopics) await current.review(item, action, feedback.value, formData());
        else await current.review(item, action, feedback.value);
        if (current !== desk) return '';
        dirty = false;
        state.items = state.items.filter(row => row !== item);
        render();
        return action === 'approved' ? 'Approved and queued. Follow progress in the dashboard.' : 'Decision sent to the author.';
      });
    };
    if (!own) actions.append(button('Request changes', () => decide('changes')), button('Decline', () => decide('declined')));
    const publish = button('Approve and publish', () => decide('approved'), 'btn');
    if (item.restricted) work.append(node('p', 'This author is suspended or removed. Publication is blocked.', 'desk-feedback'));
    const missingPhoto = profile && !validPhoto(item.data.photo);
    if (missingPhoto) work.append(node('p', 'Request a profile picture before approving this submission.', 'desk-feedback'));
    publish.disabled = own || !!item.restricted || missingPhoto || !desk.canPublish;
    actions.append(publish);
  }
  if (!admin && (item.id || !profile)) actions.append(downloadCopy);
  work.append(actions);
  return true;
}

function render(target = '') {
  profileEditor?.dispose();
  profileEditor = null;
  composing(false);
  session.classList.remove('desk-profile-settings');
  const { user, profile } = state;
  const reviewKind = user.admin && ({'#applications':'profile','#submissions':'post'})[location.hash];
  const items = reviewKind ? state.items.filter(item => item.kind === reviewKind) : state.items;
  management.hidden = !user.admin;
  management.textContent = 'Manage authors';
  entry.hidden = true;
  session.hidden = false;
  byId('desk-title').textContent = user.admin ? 'Review submissions' : profile ? 'Your writing desk' : 'Your application';
  tools.replaceChildren();
  list.replaceChildren();
  const restriction = user.status || profile?.status;
  if (!user.admin && restriction) {
    work.replaceChildren(node('h2', restriction === 'suspended' ? 'Contributions suspended' : 'Contributor access closed'),
      node('p', 'You cannot submit articles or update your profile. Contact the editor for help.'), link('Contact the editor', 'https://ilyasferozi.me/contact/'));
    return;
  }
  const editProfile = () => show({ kind: 'profile', data: profile?.data || {} });
  if (user.admin || user.staff) {
    if (user.staff) tools.append(node('p','Another editor will review your submissions before publication.', 'desk-note'));
    if (user.admin && !desk.canPublish) tools.append(node('p', 'Publishing setup is pending. You can still send feedback.'));
  }
  if (user.admin) {
    const filter = node('select');
    filter.setAttribute('aria-label', 'Review inbox');
    for (const [hash, label] of [['#review','All submissions'],['#applications','Profile requests'],['#submissions','Article submissions']]) {
      filter.add(new Option(label, hash, false, location.hash === hash));
    }
    filter.onchange = () => {
      const next = filter.value;
      filter.value = reviewKind ? location.hash : '#review';
      location.hash = next;
    };
    tools.append(filter);
  }
  if (!user.admin && desk.settings) {
    if (!profile && !desk.settings.applications) tools.append(node('p','New applications are paused. You can still save drafts.'));
    if (profile && !desk.settings.articles) tools.append(node('p','Article submissions are paused. You can still save drafts.'));
  }
  let openRequested;
  if (!user.admin) {
    if (profile) tools.append(button('New article', () => {
      if (show({ kind: 'post', data: {} })) work.scrollIntoView({block:'start'});
    }, 'btn'),
      link('View your profile', '/authors/' + profile.handle + '/'));
    const application = items.find(row => row.kind === 'profile');
    const locked = application && ['pending', 'publishing'].includes(application.status);
    const openProfile = () => {
      // Autosave replaces the saved submission object. Resolve it at click
      // time so the toolbar never reopens an earlier draft or version.
      const latest = state.items.find(row => row.kind === 'profile');
      if (!latest) return editProfile();
      const frozen = ['pending', 'publishing'].includes(latest.status);
      return show(frozen ? latest : {...latest,status:'draft',
        data:latest.status === 'approved' && state.profile ? state.profile.data : latest.data});
    };
    const profileLabel = locked ? 'View profile request' : profile || application ? 'Edit profile' : 'Create profile';
    tools.append(button(profileLabel, openProfile));
    if (target === '#desk') {
      openRequested = () => work.replaceChildren(node('h2', profile ? 'Your writing desk' : 'Your contributor desk'),
        node('p', profile ? 'Choose an article draft, start a new article, or open your profile settings from the desk menu.' :
          'Open your profile settings to continue your application. Your saved draft stays private until you submit it.'));
    } else if (target === '#profile' || target === '#photo' || target.startsWith('#profile/')) {
      openRequested = () => {
        openProfile();
        if (target.startsWith('#profile/')) profileEditor?.setSection(target.slice(9));
        if (target === '#photo' && !locked) work.querySelector('.desk-picture button')?.focus();
      };
    } else if (profile && target === '#new') {
      openRequested = () => show({kind:'post', data:{}});
    } else if (target.startsWith('#item-')) {
      const item = items.find(row => row.kind === 'post' && row.id === target.slice(6));
      openRequested = () => item ? show(item) : work.replaceChildren(node('p','This article is unavailable.'));
    }
    if (profile && !locked) {
      const image = portrait(profile.data, 'Published profile picture');
      if (image) tools.append(image);
      tools.append(button(image ? 'Change profile picture' : 'Add profile picture', () => {
        if (!work.querySelector('.desk-picture') && !openProfile()) return;
        profileEditor?.setSection('basics');
        const choose = work.querySelector('.desk-picture button');
        if (!choose) return;
        choose.scrollIntoView({ block: 'center' });
        choose.focus({ preventScroll: true });
        choose.click();
      }));
    }
    tools.append(node('p', 'Your saved drafts are private to your account. The editor can read submitted versions.', 'desk-note'));
  }
  renderItems(items);
  if (openRequested) {
    openRequested();
    (session.classList.contains('desk-composing') ? session : work).scrollIntoView({block:'start'});
  } else if (items.length) show(items[0]);
  else if (user.admin && state.next) work.replaceChildren(node('h2', 'More to review'), node('p', 'Choose Load more to continue through the inbox.'));
  else if (user.admin) work.replaceChildren(node('h2', 'All caught up.'), node('p', 'New submissions will appear here for review.'));
  else editProfile();
}

function renderItems(items = state.items) {
  list.replaceChildren();
  for (const item of items) {
    const title = item.data.title || item.data.name || 'Untitled ' + item.kind;
    const choice = button('', () => show(item), 'desk-item');
    choice.append(node('span', (labels[item.status] || 'In review') + ' · ' + item.kind), node('strong', title));
    if (item.author) choice.append(node('span', item.author));
    if (item.handle) choice.append(node('span', '@' + item.handle));
    list.append(choice);
  }
  if (state.next || state.lazy) {
    const more = button(state.lazy ? 'Load articles' : 'Load more', async () => {
      let first;
      await run(async () => {
        const before = state;
        const page = await desk.itemPage(before.view,before.next);
        if (before !== state) return '';
        const known = new Set(state.items.map(item=>item.id));
        const extra = page.items.filter(item=>!known.has(item.id));
        const start = state.items.length;
        state.items.push(...extra);
        state.next = page.next;
        state.lazy = false;
        renderItems();
        first = list.querySelectorAll('.desk-item')[start];
        return extra.length ? 'More entries loaded.' : 'All entries loaded.';
      });
      first?.focus();
    }, 'desk-action');
    list.append(more);
  }
}

// Direct links fetch the requested document and the profile state. The rest
// of an author's article history is optional while writing or applying.
async function initialItems(current,target) {
  if (current.user.admin) {
    const view = target.slice(1);
    return {...await current.itemPage(view),view};
  }
  const view = 'articles';
  const requested = /^#item-[a-f0-9-]{36}$/.test(target) ? target.slice(1) : '';
  const lazy = !!current.approvedProfile && !!target && target !== '#desk';
  const [application,articles] = await Promise.all([
    current.itemPage('profile'),
    requested ? current.itemPage(requested) : current.approvedProfile && !lazy ? current.itemPage(view) : {items:[]}
  ]);
  const items = [...application.items,...articles.items].sort((a,b) => b.updated.toMillis() - a.updated.toMillis());
  return {items,view,lazy,next:requested ? null : articles.next};
}

async function refresh(target = location.hash) {
  const current = desk;
  const { user } = current;
  const profile = user.admin || user.status ? null : await current.profile();
  const page = user.status || profile?.status ? {items:[]} : await initialItems(current,target);
  if (current !== desk) return;
  dirty = false;
  state = { user, profile, ...page };
  render(target);
}

management.onclick = () => {
  if (state?.user.admin && !busy && discard()) location.assign('/admin/#authors');
};
byId('desk-refresh').onclick = () => {
  if (discard()) run(async () => { await refresh(); return 'Up to date.'; });
};
window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
function deskFor(target) {
  return /^#(desk|profile(?:\/[a-z]+)?|photo|new|item-[a-f0-9-]+)$/.test(target) ? personalDesk : signedInDesk;
}

function showDesk(next, page, target) {
  desk = next;
  previousHash = target;
  state = { user:desk.user, profile:desk.user.admin ? null : desk.approvedProfile, ...page };
  render(target);
  notify('');
}

window.addEventListener('hashchange', async () => {
  if (!state) return;
  if (busy || closeRoom || !discard()) {
    history.replaceState(null, '', location.pathname + location.search + previousHash);
    return;
  }
  dirty = false;
  const target = location.hash;
  if (signedInDesk.user.admin && target === '#authors') { location.replace('/admin/#authors'); return; }
  // Keep loaded drafts when changing tools, except for bookmarks outside
  // the current page. Inbox filters always start their own scoped query.
  const next = deskFor(target);
  const missing = target.startsWith('#item-') && !state.items.some(item => item.id === target.slice(6));
  if (next === desk && !desk.user.admin && !missing && !(target === '#desk' && state.lazy)) {
    previousHash = target;
    render(target);
    return;
  }
  // An administrator's own drafts and the editorial inbox use different queries.
  const current = desk;
  await run(async () => {
    try {
      const items = await initialItems(next,target);
      if (current !== desk) return;
      showDesk(next,items,target);
    } catch (error) {
      history.replaceState(null, '', location.pathname + location.search + previousHash);
      throw error;
    }
  });
});
mountAccount({
  async ready(current, account, menu) {
    if (!current.unified) {
      if (current.user.owner) { location.replace('/admin/'); return; }
      throw new Problem(503,'The site owner needs to finish Google setup before you can use the desk.');
    }
    if (account.admin && location.hash === '#authors') { location.replace('/admin/#authors'); return; }
    navigation = menu;
    signedInDesk = current;
    personalDesk = account.admin && account.author ? current.authorView() : current;
    const target = location.hash;
    const next = deskFor(target);
    const [settings, items, articleTools, profileTools, separateMedia] = await Promise.all([
      read(current,'deskSystem','settings'), initialItems(next,target), import('./writing/markdown.js?v=reliable-1'),
      import('./author-profile-editor.js?v=guided-1'),
      current.supports('articleMedia').catch(() => false)
    ]);
    ({articleBody, unpackPictures, packPictures} = articleTools);
    ({createAuthorProfileEditor, renderAuthorProfileReview, renderAuthorProfileComparison, publishedAuthorArticles} = profileTools);
    if (current !== signedInDesk) return;
    personalDesk.settings = current.settings = settings;
    personalDesk.separateMedia = current.separateMedia = separateMedia;
    showDesk(next,items,target);
  },
  beforeSignOut() {
    if (busy) notify('Wait for the current operation to finish before signing out.');
    return !busy && discard();
  },
  clear: clearDesk,
  canRefresh: () => !busy && !dirty && !closeRoom && !profileEditor?.saving
});
