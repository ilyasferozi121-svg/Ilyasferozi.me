import { Desk, issueForm, issueLink } from './contributor-github.js?v=6';
import { makeReviewKey, Problem, validate, validPhoto } from './contributor-data.js?v=6';
import { sharedDesk, friendlyGoogleError } from './contributor-firebase.js?v=7';
import { watchAccess, read } from './desk-access.js';
import { setupPanel } from './contributor-setup.js?v=6';
import { manageAuthors } from './author-management.js?v=6';
import { articlePicture, pictureField, portrait } from './contributor-photo.js?v=6';
import { articleBody, unpackPictures, packPictures } from './writing/markdown.js?v=2';

const byId = id => document.getElementById(id);
const entry = byId('entry');
const session = byId('desk-session');
const login = byId('desk-login');
const signInPanel = byId('desk-signin');
const googleButton = byId('desk-google');
const googleConfig = googleButton && JSON.parse(byId('desk-firebase-config').textContent);
let closeSetup, stopWatching;
const archive = location.hash === '#legacy-inbox';
if (archive && byId('legacy-login')) {
  byId('legacy-login').hidden = false;
  byId('legacy-login').open = true;
}
const setupRequested = () => !googleConfig && location.hash === '#google-setup';
if (setupRequested()) byId('google-setup').open = true;
const key = byId('desk-token');
const work = byId('desk-work');
const status = byId('desk-status');
const labels = { draft: 'Private draft', changes: 'Changes requested', pending: 'In review', approved: 'Approved', declined: 'Declined', prepared: 'Ready to send', closed: 'Closed on GitHub', publishing: 'Publication in progress' };
const profileFields = [
  ['name', 'Full name', 90], ['headline', 'Headline', 140], ['bio', 'About you', 3000, 5],
  ['location', 'City or region', 90], ['institution', 'Affiliation', 150],
  ['interests', 'Research interests', 600, 3], ['education', 'Education', 1500, 4],
  ['experience', 'Experience', 1500, 4], ['website', 'Personal website', 300],
  ['linkedin', 'LinkedIn profile', 300], ['orcid', 'ORCID profile', 300]
];
const postFields = [
  ['title', 'Title', 140], ['summary', 'Summary', 400, 3],
  ['topics', 'Topics, separated by commas', 150], ['body', 'Article', 40000, 16]
];

const management = byId('desk-manage');
let managing = false;
const tools = byId('desk-tools');
const list = byId('desk-items');
let desk;
let state;
let busy = false;
let dirty = false;
let generatedKey;
let setupName;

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
  return !dirty || window.confirm('Discard your unsaved changes?');
}

function logout() {
  stopWatching?.();
  closeSetup?.();
  closeSetup = null;
  desk?.close();
  managing = false;
  management.hidden = true;
  desk = state = generatedKey = setupName = null;
  key.value = '';
  dirty = false;
  work.replaceChildren();
  list.replaceChildren();
  tools.replaceChildren();
  byId('desk-identity').textContent = byId('desk-title').textContent = '';
  session.hidden = true;
  entry.hidden = false;
  notify('Signed out.');
}

async function run(fn) {
  if (busy) return;
  busy = true;
  const current = desk;
  signInPanel.inert = true;
  session.querySelector('.desk-columns').inert = true;
  notify('Working…');
  try {
    const message = await fn();
    if (current === desk && current) notify(message + (desk.unreadable ? ' Some entries could not be opened with this key.' : ''));
  } catch (error) {
    if (current !== desk) return;
    if (!state) logout();
    const message = current?.google || closeSetup ? friendlyGoogleError(error)
      : error instanceof Problem ? error.message : 'Unable to complete this action. Check your key and connection before retrying.';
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

function keyPanel() {
  const setup = !desk.publicKey;
  work.replaceChildren(node('h2', setup ? 'Open your review inbox' : 'Unlock your review inbox'));
  if (setup) {
    work.append(node('p', 'Create a private key on this device. Keep a secure backup. If you lose it, earlier submissions cannot be decrypted. Never share or commit this file.'));
    work.append(button(generatedKey ? 'Download key again' : 'Create and download review key', () => run(async () => {
      const jwk = generatedKey || await makeReviewKey();
      if (!desk) return '';
      generatedKey = jwk;
      setupName = 'ilyas-private-review-key.json';
      download(setupName, jwk);
      keyPanel();
      return 'Save a backup, then select the downloaded file to verify it.';
    }), 'btn'));
    if (!generatedKey) return;
  }
  work.append(node('p', setup
    ? 'Confirm your backup below. Only the public half will be saved to GitHub.'
    : 'Choose your private review key file. This browser decrypts submissions locally. The file never leaves your device.'));
  const input = node('input');
  input.type = 'file';
  input.accept = '.json';
  const field = node('label', setup ? 'Verify ' + setupName : 'Private review key');
  field.append(input);
  work.append(field, button(setup ? 'Verify and publish public key' : 'Unlock inbox', () => run(async () => {
    const file = input.files[0];
    if (!file || file.size > 16000) throw new Problem(400, 'Choose your downloaded review key file.');
    let jwk;
    try { jwk = JSON.parse(await file.text()); } catch {}
    if (!jwk?.d || (setup && jwk.n !== generatedKey.n)) throw new Problem(400, 'Choose the matching private review key file.');
    await desk.unlockInbox(jwk, setup);
    generatedKey = null;
    await refresh();
    return setup ? 'Your public key is on GitHub. The inbox is open.' : 'Inbox unlocked.';
  }), 'btn'));
}

function ticketPanel(item) {
  const panel = node('section', '', 'desk-feedback');
  panel.append(node('h3', 'Finish sending on GitHub'),
    node('p', 'GitHub issues are public. Readers can see your account and an encrypted message. Only send the code below. Never paste your original draft or access token.'));
  const code = node('textarea');
  code.readOnly = true;
  code.rows = 3;
  code.value = item.ticket.text;
  code.setAttribute('aria-label', 'Encrypted submission');
  const actions = node('div', '', 'actions');
  actions.append(button('Copy encrypted text', async () => {
    try { await navigator.clipboard.writeText(code.value); notify('Copied. Paste into the issue description on GitHub.'); }
    catch { code.focus(); code.select(); notify('Copy the selected text and paste it into the GitHub issue description.'); }
  }), link('Open GitHub issue', issueForm));
  panel.append(code, actions, node('p', 'Paste into the issue description, keep the suggested title, and create the issue using @' + state.user.login + '. Then come back and select Refresh. Keep this browser data and token for feedback.'));
  work.append(panel);
}

function fieldForm(fields, data, editable) {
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
    if (!editable) {
      if (name === 'body' && data.body) {
        const preview = node('article', '', 'room-prose guest-reading');
        preview.innerHTML = articleBody(data.body);
        for (const a of preview.querySelectorAll('a')) { a.rel = 'noopener noreferrer'; a.target = '_blank'; }
        work.append(node('h3', label), preview);
      } else if (data[name]) work.append(node('h3', label), node('p', data[name], 'desk-reading'));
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
    if (name === 'body') field.append(node('span', 'Use the full-screen editor for visual formatting, or write Markdown here.', 'desk-note'));
    field.append(input);
    form.append(field);
  }
  return form;
}

function show(item) {
  if (!discard()) return;
  dirty = false;
  const admin = state.user.admin;
  const profile = item.kind === 'profile';
  const fields = profile ? profileFields : postFields;
  const heading = profile ? 'Author profile' : 'Article';
  const editable = !admin && (!item.id || ['draft', 'changes'].includes(item.status));
  work.replaceChildren(node('h2', heading));
  if (item.number) work.append(link('GitHub issue #' + item.number, issueLink(item.number)));
  if (admin && !desk.google) work.append(node('p', 'Submitted by @' + item.handle + ' · GitHub ID ' + item.userId, 'desk-note'));
  else if (item.id) work.append(node('p', labels[item.status], 'desk-note'));
  if (item.author) work.append(node('p', 'By ' + item.author, 'desk-note'));
  if (item.feedback) work.append(node('p', 'Editor feedback — ' + item.feedback, 'desk-feedback'));
  if (!admin && item.status === 'prepared') ticketPanel(item);
  if (profile) work.append(node('p', admin ? 'Check the picture and profile details before publishing.' :
    'Your picture and profile details will be public after approval. Leave out private information.', 'desk-note'));

  const article = editable && !profile ? unpackPictures(item.data.body || '') : null;
  const form = fieldForm(fields, article ? { ...item.data, body: article.text } : item.data, editable);
  function formData() {
    const data = Object.fromEntries(new FormData(form));
    if (article) {
      try { data.body = packPictures(data.body, article.pictures); }
      catch (error) { throw new Problem(400, error.message); }
    }
    return data;
  }
  const actions = node('div', '', 'actions');
  if (editable) {
    form.addEventListener('input', () => { dirty = true; });
    const saveItem = async submit => {
      const current = desk;
      const data = validate(item.kind, formData(), submit);
      const saved = await current.prepare(item, data, submit);
      if (desk !== current) return;
      dirty = false;
      // Keep the new ID and Firestore version when saving repeatedly without
      // leaving the editor. Subsequent edits must update the same draft.
      item = saved;
      state.items = [saved, ...state.items.filter(row => row.id !== saved.id)];
    };
    if (!profile) {
      const launcher = button('Full-screen editor', async () => {
        if (busy || !desk) return;
        const current = desk;
        try {
          const { openWritingRoom } = await import('./writing-room.js?v=2');
          if (desk !== current || !form.isConnected || busy) return;
          const savedLabel = desk.google ? 'Saved to your account' : 'Saved in this browser';
          let saved = false;
          openWritingRoom({
            fields: Object.fromEntries(['title','summary','topics','body'].map(name => [name, form.elements.namedItem(name)])),
            savedLabel, initialDirty: dirty, pictures: article.pictures, articlePicture,
            async save() {
              try { await saveItem(false); }
              catch (error) {
                throw new Error(current.google ? friendlyGoogleError(error) :
                  error instanceof Problem ? error.message : 'Save failed. Check your connection and try again.');
              }
              saved = true;
              renderItems();
            },
            onClose(next) {
              if (dirty) notify('Changes are in this form. Save a draft or send it for review before leaving.');
              else if (saved) notify(savedLabel + '.');
              if (next) {
                const missing = form.querySelector(':invalid');
                (missing || actions).scrollIntoView({ block: 'center' });
                missing?.focus({ preventScroll:true });
              }
            }
          });
        } catch { notify('Could not open the full-screen editor. You can still write in the form below.', true); }
      }, 'btn open-room');
      const heading = work.querySelector('h2');
      const row = node('div', '', 'desk-article-head');
      heading.replaceWith(row);
      row.append(heading, launcher);
    }
    const send = submit => {
      if (form.hasAttribute('aria-busy')) return notify('Wait for your picture to finish processing.', true);
      if (submit && profile && !form.elements.photo.value) {
        form.querySelector('.desk-picture button').focus();
        return notify('Choose your own profile picture before submitting.', true);
      }
      if (submit && !form.reportValidity()) return;
      run(async () => {
        await saveItem(submit);
        if (!state) return '';
        render();
        work.scrollIntoView({ block: 'start' });
        if (desk.google) return submit ? 'Sent to the editor. Refresh the desk to see feedback.' : 'Private draft saved to your account.';
        return submit ? 'Your encrypted submission is ready. Complete the GitHub step below.' : 'Draft saved in this browser.';
      });
    };
    actions.append(button('Save draft', () => send(false)));
    if (desk.google) {
      const submit = button('Submit for review', () => send(true), 'btn');
      submit.disabled = desk.unified && desk.settings && (profile ? !state.profile && !desk.settings.applications : !desk.settings.articles);
      actions.append(submit);
    }
    else if (desk.publicKey) actions.append(button('Prepare submission', () => send(true), 'btn'));
    else work.append(node('p', 'The editor has not opened the review inbox yet. You can save your draft and check back later.', 'desk-feedback'));
    work.append(node('p', 'Fields marked * are required for review.', 'desk-note'), form);
  } else if (admin) {
    const note = node('label', 'Private feedback');
    const feedback = node('textarea');
    feedback.maxLength = 800;
    feedback.rows = 3;
    note.append(feedback);
    if (desk.unified && item.status === 'publishing') {
      work.append(node('p', 'This version is locked in the publishing queue.'), link('Check publication status', '/admin/#queue'));
      return;
    }
    if (item.status === 'publishing') {
      work.append(node('p', 'This version is locked. If GitHub did not confirm publication, reconnect your publishing token and retry.'));
    } else work.append(note);
    const decide = action => {
      if (action !== 'approved' && !feedback.value.trim()) return notify('Add feedback first.', true);
      if (action === 'approved' && !confirm('Approve and publish this ' + heading.toLowerCase() + (desk.google ? '' : ' for @' + item.handle) + '?')) return;
      if (action === 'declined' && !confirm('Decline this submission?')) return;
      run(async () => {
        const current = desk;
        if (profile && action === 'approved' && item.data.photo) {
          try { await work.querySelector('.desk-portrait').decode(); }
          catch { throw new Problem(400, 'This picture cannot be displayed. Request a new picture from the author.'); }
        }
        if (!profile && action === 'approved') {
          try { await Promise.all([...work.querySelectorAll('.guest-reading img')].map(img => img.decode())); }
          catch { throw new Problem(400, 'An article image cannot be displayed. Request a replacement before approving.'); }
        }
        if (current !== desk) return '';
        await current.review(item, action, feedback.value);
        if (current !== desk) return '';
        state.items = state.items.filter(row => row !== item);
        render();
        return action === 'approved' ? (current.unified ? 'Approved and queued. Follow progress in the dashboard.' : 'GitHub confirmed publication. Pages is rebuilding.') : (desk.google ? 'Decision sent to the author.' : 'Encrypted feedback sent. Issue closed.');
      });
    };
    if (item.status !== 'publishing') {
      actions.append(button('Request changes', () => decide('changes')), button('Decline', () => decide('declined')));
    }
    const publish = button(item.status === 'publishing' ? 'Retry publication' : 'Approve and publish', () => decide('approved'), 'btn');
    publish.dataset.publish = '';
    if (item.restricted) work.append(node('p', 'This author is suspended or removed. Publication is blocked.', 'desk-feedback'));
    const missingPhoto = profile && item.status !== 'publishing' && !validPhoto(item.data.photo);
    if (missingPhoto) work.append(node('p', 'Request a profile picture before approving this submission.', 'desk-feedback'));
    publish.disabled = (desk.unified && item.uid === state.user.id) || !!item.restricted || missingPhoto || (desk.google && !desk.canPublish);
    if (item.restricted || missingPhoto) delete publish.dataset.publish;
    actions.append(publish);
  } else if (item.status === 'prepared') {
    actions.append(button('Edit a copy', () => show({ kind: item.kind, data: item.data })));
  }
  if (!admin && (item.id || !profile)) actions.append(button('Download readable copy', () => {
    try { download('my-' + item.kind + '.json', editable ? formData() : item.data); }
    catch (error) { notify(error.message, true); }
  }));
  work.append(actions);
  return true;
}

function publishingPanel() {
  const password = node('input');
  password.type = 'password';
  password.autocomplete = 'off';
  const label = node('label', 'Owner GitHub token');
  label.append(password);
  tools.append(label, node('p', 'Required to publish. Use Contents read and write access for this repository. Sent only to GitHub.', 'desk-note'),
    button('Connect publishing', () => run(async () => {
      const credential = password.value.trim();
      password.value = '';
      if (!credential) throw new Problem(400, 'Enter your GitHub publishing token.');
      const current = desk;
      await current.publisher(credential);
      if (current !== desk) return '';
      if (managing) {
        await loadAuthors();
        return 'GitHub publishing connected for this session.';
      }
      // Keep the selected submission and any feedback the reviewer typed.
      tools.replaceChildren();
      const publish = work.querySelector('[data-publish]');
      if (publish) publish.disabled = false;
      return 'GitHub publishing connected for this session.';
    })));
}

function openSetup() {
  closeSetup?.();
  closeSetup = setupPanel(desk, work, { node, button, link, run });
  work.scrollIntoView({ block: 'start' });
}

async function loadAuthors(selected) {
  const current = desk;
  if (!current?.user.admin) throw new Problem(403, 'Owner access required.');
  closeSetup?.();
  closeSetup = null;
  managing = true;
  dirty = false;
  byId('desk-title').textContent = 'Manage authors';
  management.textContent = 'Review submissions';
  tools.replaceChildren();
  list.replaceChildren();
  await manageAuthors(current, {
    node, button, link, run, tools, work, list, publishingPanel, discard,
    load: loadAuthors, current: () => current === desk,
    profileForm: data => fieldForm(profileFields, data, true),
    setDirty: value => { dirty = value; },
    reload: () => run(async () => {
      await loadAuthors();
      return work.querySelector('.desk-upgrade') ? 'Updated rules are not active yet. Wait a minute and check again.'
        : 'Author settings checked. Profile pictures are enabled.';
    })
  }, selected);
}

function render() {
  closeSetup?.();
  closeSetup = null;
  const { user, profile, items } = state;
  managing = false;
  management.hidden = !user.admin;
  management.textContent = 'Manage authors';
  entry.hidden = true;
  session.hidden = false;
  byId('desk-identity').textContent = (desk.google ? 'Google · ' : '@') + user.login;
  byId('desk-title').textContent = user.admin ? 'Review submissions' : 'Your writing desk';
  tools.replaceChildren();
  list.replaceChildren();
  const restriction = user.status || profile?.status;
  if (!user.admin && restriction) {
    work.replaceChildren(node('h2', restriction === 'suspended' ? 'Contributions suspended' : 'Contributor access closed'),
      node('p', 'You cannot submit articles or update your profile. Contact the editor for help.'), link('Contact the editor', '/contact/'));
    return;
  }
  const editProfile = () => show({ kind: 'profile', data: profile?.data || {} });
  if (desk.unified && (user.admin || user.staff)) {
    const home = node('a', 'Dashboard', 'btn secondary');
    home.href = '/admin/';
    tools.append(home);
    if (user.admin && !desk.canPublish) tools.append(node('p', 'Publishing setup is pending. You can still send feedback.'));
  }
  if (user.admin && desk.google && !desk.unified && !desk.canPublish) publishingPanel();
  if (desk.unified && !user.admin && desk.settings) {
    if (!profile && !desk.settings.applications) tools.append(node('p','New applications are paused. You can still save drafts.'));
    if (profile && !desk.settings.articles) tools.append(node('p','Article submissions are paused. You can still save drafts.'));
  }
  if (user.admin && !desk.google && !googleConfig) {
    tools.append(button('Set up Google sign-in', openSetup, 'btn'));
  }
  if (user.admin && !desk.google && !desk.unlocked) {
    tools.append(node('p', 'Only the site owner can review submissions and publish to GitHub Pages.', 'desk-note'));
    keyPanel();
    return;
  }
  if (!user.admin) {
    if (profile) tools.append(button('New article', () => {
      if (show({ kind: 'post', data: {} })) work.scrollIntoView({block:'start'});
    }, 'btn'),
      link('View your profile', '/authors/' + profile.handle + '/'));
    const application = desk.google && items.find(row => row.kind === 'profile');
    const locked = application && ['pending', 'publishing'].includes(application.status);
    const openProfile = application ? () => show(locked ? application :
      { ...application, status: 'draft', data: application.status === 'approved' && profile ? profile.data : application.data }) : editProfile;
    const profileLabel = locked ? 'View profile request' : profile || application ? 'Edit profile' : 'Create profile';
    tools.append(button(profileLabel, openProfile));
    if (profile && !locked) {
      const image = portrait(profile.data, 'Published profile picture');
      if (image) tools.append(image);
      tools.append(button(image ? 'Change profile picture' : 'Add profile picture', () => {
        if (!work.querySelector('.desk-picture') && !openProfile()) return;
        const choose = work.querySelector('.desk-picture button');
        choose.scrollIntoView({ block: 'center' });
        choose.focus({ preventScroll: true });
        choose.click();
      }));
    }
    if (desk.google) tools.append(node('p', 'Your saved drafts are private to your account. The editor can read submitted versions.', 'desk-note'));
    else tools.append(node('p', 'Drafts and feedback need this browser and the same token. Download a copy before clearing site data or replacing your key.', 'desk-note'));
  }
  renderItems();
  if (items.length) show(items[0]);
  else if (user.admin) work.replaceChildren(node('h2', 'All caught up.'), node('p', 'New submissions will appear here for review.'));
  else editProfile();
}

function renderItems() {
  list.replaceChildren();
  for (const item of state.items) {
    const title = item.data.title || item.data.name || 'Untitled ' + item.kind;
    const choice = button('', () => show(item), 'desk-item');
    choice.append(node('span', (labels[item.status] || 'In review') + ' · ' + item.kind), node('strong', title));
    if (item.author) choice.append(node('span', item.author));
    if (item.handle) choice.append(node('span', '@' + item.handle));
    list.append(choice);
  }
}

async function refresh() {
  const current = desk;
  const { user } = current;
  if (!current.google) {
    await current.loadPublicKey();
    if (!user.admin) user.status = await current.restriction(user.id);
  }
  const profile = user.admin || user.status ? null : current.google ? await current.profile() : await current.profile(user.login, user.id);
  const items = user.status || profile?.status ? [] : current.google ? await current.items()
    : user.admin ? (current.unlocked ? await current.inbox() : []) : await current.drafts();
  if (current !== desk) return;
  dirty = false;
  state = { user, profile, items };
  render();
}

login.addEventListener('submit', event => {
  event.preventDefault();
  if (!key.value.trim() || busy || key.disabled) return;
  desk = new Desk(key.value.trim());
  key.value = '';
  run(async () => {
    await desk.signIn();
    if (googleConfig && (!archive || !desk.user.admin)) throw new Problem(403, 'Use Google for new work. GitHub drafts can be exported from the recovery page.');
    await refresh();
    if (state?.user.admin && setupRequested()) openSetup();
    if (state?.user.admin && location.hash === '#authors') await loadAuthors();
    return 'Signed in.';
  });
});
management.onclick = () => {
  if (!state?.user.admin || busy || !discard()) return;
  if (desk.unified) { location.assign('/admin/#authors'); return; }
  run(async () => {
    if (managing) await refresh();
    else await loadAuthors();
    return managing ? 'Manage approved contributor profiles and articles.' : 'Review inbox updated.';
  });
};
byId('desk-refresh').onclick = () => {
  if (discard()) run(async () => {
    if (managing) await loadAuthors();
    else await refresh();
    return 'Up to date.';
  });
};
byId('desk-out').onclick = () => { if (discard()) logout(); };
window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('pagehide', () => { if (!desk?.google) logout(); });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
if (!window.isSecureContext || !window.crypto?.subtle || !AbortSignal.any) {
  notify('Open the HTTPS version of this site in a current browser to sign in.', true);
} else {
  key.disabled = login.querySelector('button').disabled = false;
  status.textContent = '';
  if (googleButton) {
    const start = async auto => {
      if (busy || desk) return;
      signInPanel.inert = true;
      try {
        const current = await sharedDesk();
        if (auto && !current.connection.hasSession()) return;
        desk = current;
        await run(async () => {
          await current.signIn();
          if (current.unified) {
            if (current.user.admin && location.hash === '#authors') { location.replace('/admin/#authors'); return ''; }
            if (current.user.admin && location.hash === '#profile' && !current.user.owner) {
              current.user.staff = true;
              current.user.admin = false;
            }
            current.settings = await read(current,'deskSystem','settings');
            stopWatching = watchAccess(current, logout);
          }
          await refresh();
          if (state?.user.admin && location.hash === '#authors') await loadAuthors();
          return 'Signed in with Google.';
        });
      } catch (error) {
        if (!auto) notify(friendlyGoogleError(error), true);
      } finally {
        signInPanel.inert = false;
        googleButton.disabled = false;
      }
    };
    googleButton.onclick = () => start(false);
    if (!archive) start(true);
    else googleButton.disabled = false;
  }
}
