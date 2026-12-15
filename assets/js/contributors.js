(() => {
  'use strict';
  const endpoint = 'https://desk.ilyasferozi.me/v1';
  const byId = id => document.getElementById(id);
  const entry = byId('entry');
  const session = byId('desk-session');
  const login = byId('desk-login');
  const key = byId('desk-token');
  const work = byId('desk-work');
  const status = byId('desk-status');
  const labels = { draft: 'Private draft', changes: 'Changes requested', pending: 'In review', approved: 'Approved', declined: 'Declined', publishing: 'Confirming publication' };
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
  let token = '';
  let state;
  let busy = false;
  let dirty = false;
  let controller;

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
    (state ? session : login).prepend(status);
    if (error) status.scrollIntoView({ block: 'nearest' });
  }

  function discard() {
    return !dirty || window.confirm('Discard your unsaved changes?');
  }

  function logout() {
    controller?.abort();
    token = key.value = '';
    dirty = false;
    state = null;
    work.replaceChildren();
    for (const id of ['desk-items', 'desk-tools', 'desk-identity', 'desk-title']) byId(id).replaceChildren();
    session.hidden = true;
    entry.hidden = false;
    notify('Signed out.');
  }

  async function request(payload, message) {
    if (busy) return;
    busy = true;
    controller = new AbortController();
    const signal = controller.signal;
    const timeout = setTimeout(() => controller.abort(), 55000);
    notify('Contacting the contributor desk…');
    login.inert = true;
    session.querySelector('.desk-columns').inert = true;
    try {
      const res = await fetch(endpoint, {
        method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', signal,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await res.json();
      if (signal.aborted) return;
      if (!res.ok) {
        if (res.status === 401) logout();
        notify(result.error || 'The request was declined.', true);
        return;
      }
      state = result;
      dirty = false;
      render();
      notify(message);
    } catch {
      if (token) notify('Unable to confirm the request. Check your connection and refresh the desk before retrying.', true);
    } finally {
      if (!state) token = '';
      clearTimeout(timeout);
      login.inert = false;
      session.querySelector('.desk-columns').inert = false;
      busy = false;
    }
  }

  function show(item) {
    if (!discard()) return;
    dirty = false;
    work.replaceChildren();
    const profile = item.kind === 'profile';
    const fields = profile ? profileFields : postFields;
    const heading = profile ? 'Author profile' : 'Article';
    const editable = !state.user.admin && (!item.id || ['draft', 'changes'].includes(item.status));
    work.append(node('h2', heading));
    if (item.id) work.append(node('p', labels[item.status] + ' · @' + item.handle + ' · GitHub ID ' + item.user_id, 'desk-note'));
    if (item.feedback) work.append(node('p', 'Editor feedback — ' + item.feedback, 'desk-feedback'));
    if (profile) {
      const handle = item.handle || state.profile?.handle || state.user.login;
      const hint = state.user.admin
        ? 'After approval, connect by-' + handle + '.ilyasferozi.me as a custom domain on the contributor Worker.'
        : 'Approved details and your GitHub avatar will be public. Share only what you want readers to see. Your page will be at /authors/' + handle + '/.';
      work.append(node('p', hint, 'desk-note'));
    }
    const form = node('form', '', 'desk-form');
    form.method = 'post';
    form.addEventListener('submit', e => e.preventDefault());
    for (const [name, label, max, rows] of fields) {
      if (!editable) {
        if (item.data[name]) work.append(node('h3', label), node('p', item.data[name], 'desk-reading'));
        continue;
      }
      const required = ['name', 'headline', 'bio', 'title', 'summary', 'body'].includes(name);
      const field = node('label', label + (required ? ' *' : ''));
      const input = node(rows ? 'textarea' : 'input');
      input.name = name;
      input.maxLength = max;
      input.required = required;
      input.value = item.data[name] || '';
      if (rows) input.rows = rows;
      if (['linkedin', 'website', 'orcid'].includes(name)) {
        input.type = 'url';
        input.placeholder = 'https://';
      }
      if (name === 'body') field.append(node('span', 'Use a blank line between paragraphs. Start a separate paragraph with ## for a section heading. Other text is published literally.', 'desk-note'));
      field.append(input);
      form.append(field);
    }
    const version = { id: item.id, version: item.version };
    const actions = node('div', '', 'actions');
    if (editable) {
      form.addEventListener('input', () => { dirty = true; });
      const send = action => {
        if (action === 'submit' && !form.reportValidity()) return;
        const data = Object.fromEntries(new FormData(form));
        request({ ...version, action, data, kind: item.kind }, action === 'save' ? 'Private draft saved.' : 'Submitted for review. Check back here for a decision.');
      };
      actions.append(button('Save draft', () => send('save')), button('Submit for review', () => send('submit'), 'btn'));
      work.append(node('p', 'Fields marked * are required for review.', 'desk-note'), form);
    } else if (state.user.admin) {
      const feedback = node('textarea');
      feedback.maxLength = 800;
      feedback.rows = 3;
      if (item.status === 'pending') {
        const note = node('label', 'Feedback for the author');
        note.append(feedback);
        work.append(note);
        const respond = action => {
          if (!feedback.value.trim()) return notify('Add feedback for the author first.', true);
          if (action === 'decline' && !window.confirm('Decline this submission and send your feedback?')) return;
          request({ ...version, action, feedback: feedback.value }, action === 'decline' ? 'Submission declined.' : 'Returned for changes.');
        };
        actions.append(button('Request changes', () => respond('return')), button('Decline', () => respond('decline')));
      } else work.append(node('p', 'If publication was interrupted, wait a minute before verifying it again.'));
      actions.append(button(item.status === 'pending' ? 'Approve and publish' : 'Retry publication', () => {
        if (window.confirm('Publish this exact ' + heading.toLowerCase() + ' for @' + item.handle + ' to the public website?')) {
          request({ ...version, action: 'approve' }, 'GitHub confirmed the publication. The site will update after the Pages build.');
        }
      }, 'btn'));
    }
    work.append(actions);
  }

  function render() {
    const { user, profile, items } = state;
    entry.hidden = true;
    session.hidden = false;
    byId('desk-identity').textContent = '@' + user.login;
    byId('desk-title').textContent = user.admin ? 'Review submissions' : 'Your writing desk';
    const tools = byId('desk-tools');
    const list = byId('desk-items');
    tools.replaceChildren();
    list.replaceChildren();
    const active = items.find(item => item.kind === 'profile' && !['approved', 'declined'].includes(item.status));
    const editProfile = () => show(active || { kind: 'profile', data: profile?.data || {} });
    if (!user.admin) {
      if (profile) {
        const link = node('a', 'View your profile ↗');
        link.href = '/authors/' + profile.handle + '/';
        link.target = '_blank';
        link.rel = 'noopener';
        tools.append(button('New article', () => show({ kind: 'post', data: {} }), 'btn'), link,
          node('p', 'Your personal address will be by-' + profile.handle + '.ilyasferozi.me once the editor connects it.', 'desk-note'));
      }
      tools.append(button(active ? 'Open profile request' : profile ? 'Update profile' : 'Create profile', editProfile));
    }
    for (const item of items) {
      const title = item.data.title || item.data.name || 'Untitled ' + item.kind;
      const choice = button('', () => show(item), 'desk-item');
      choice.append(node('span', labels[item.status] + ' · ' + item.kind), node('strong', title), node('span', '@' + item.handle));
      list.append(choice);
    }
    if (items.length) show(items[0]);
    else if (user.admin) work.replaceChildren(node('h2', 'All caught up.'), node('p', 'New profiles and essays will appear here for your review.'));
    else editProfile();
  }

  login.addEventListener('submit', event => {
    event.preventDefault();
    if (!key.value.trim() || busy) return;
    token = key.value.trim();
    key.value = '';
    request({ action: 'list' }, 'Signed in.');
  });
  byId('desk-refresh').onclick = () => { if (!busy && discard()) request({ action: 'list' }, 'Up to date.'); };
  byId('desk-out').onclick = () => { if (discard()) logout(); };
  window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('pagehide', logout);
  fetch(endpoint, { credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) })
    .then(async res => {
      if (!res.ok || (await res.json()).ready !== true) throw new Error();
      key.disabled = login.querySelector('button').disabled = false;
      status.textContent = '';
    }).catch(() => notify('Contributor sign-in is unavailable. Please try again later.', true));
})();
