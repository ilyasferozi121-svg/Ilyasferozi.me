// The Library owns navigation within the list and its dialogs. The editor owns
// the signed-in session, saves, permissions and access to published files.
const itemTitle = values => values.title.trim() || 'Untitled draft';
const savedTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
function whenSaved(value) {
  const minutes = Math.floor((Date.now() - Date.parse(value)) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes + ' min ago';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
  const days = Math.floor(hours / 24);
  if (days < 7) return days === 1 ? '1 day ago' : days + ' days ago';
  return savedTime.format(new Date(value));
}
const publishDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>';
const dots = '<svg viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="3.5" d="M5 12h.1M12 12h.1M19 12h.1"/></svg>';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function action(label, handle, className = 'option') {
  const node = element(typeof handle === 'string' ? 'a' : 'button', label, className);
  if (node.tagName === 'A') {
    node.href = handle;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
  } else {
    node.type = 'button';
    node.addEventListener('click', handle);
  }
  return node;
}

export function writingLibrary(editor) {
  const byId = id => document.getElementById(id);
  const panel = byId('writer-library');
  const writing = byId('writer-editor');
  const sync = byId('cloud-status').parentElement;
  const syncHome = sync.parentElement;
  const draftsTab = byId('library-drafts');
  const publishedTab = byId('library-published');
  const search = byId('library-search');
  const list = byId('library-list');
  const refresh = byId('refresh-articles');
  const dialog = byId('library-dialog');
  const content = byId('library-content');
  const files = byId('library-files');
  const close = byId('library-close');
  let published = false;
  let scrollPosition = 0;
  let returnTarget;

  function message(text = '', warning = false) {
    const notice = byId('library-message');
    notice.textContent = text;
    notice.classList.toggle('is-error', warning);
  }

  function clearDialog() {
    files.hidden = true;
    dialog.before(files);
    content.replaceChildren();
  }

  function showDialog(category, title, ...children) {
    clearDialog();
    byId('library-category').textContent = category;
    byId('library-heading').textContent = title;
    content.append(...children);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    close.focus();
  }

  close.onclick = () => dialog.close();
  dialog.onclose = () => { if (!dialog.open) clearDialog(); };
  byId('library-backups').onclick = () => {
    showDialog('Library tools', 'Backups & recovery', files);
    files.hidden = false;
  };

  function reviewImport(name, items, confirm) {
    if (!dialog.open || files.hidden) return;
    const count = items.length;
    const label = count === 1 ? '1 draft' : count + ' drafts';
    showDialog('Review import', name,
      element('p', 'Add ' + label + ' as separate copies? Your existing drafts will stay in the library.'),
      element('pre', items.map(item => itemTitle(item.values)).join('\n'), 'version-preview'),
      action('Import ' + label, confirm, 'btn'),
      action('Cancel', () => dialog.close()));
  }

  function versions(item, saved = false) {
    const rows = item.revisions.slice().reverse().map(revision => {
      const time = savedTime.format(new Date(revision.savedAt));
      return action(time + ' · ' + itemTitle(revision.values), () => {
        const values = revision.values;
        showDialog('Saved ' + time, itemTitle(values),
          element('p', [values.domain, values.tags].filter(Boolean).join(' · ')),
          element('pre', [values.summary, values.body].filter(Boolean).join('\n\n') || 'No text yet.', 'version-preview'),
          action('Restore as a new draft', () => editor.copy(values, 'restored'), 'btn'),
          action('Back to version history', () => versions(item)));
      });
    });
    showDialog('Version history', itemTitle(item.values),
      element('p', (saved ? 'Version saved. ' : '') + (rows.length
        ? 'Choose a version to preview it. Restoring creates a separate draft.'
        : 'No earlier versions yet. Save a version to come back to it later.')),
      action('Save current version', () => {
        const updated = editor.snapshot(item);
        if (updated) versions(updated, true);
      }), ...rows);
  }

  function draftOptions(item) {
    const title = itemTitle(item.values);
    showDialog('Draft options', title,
      action('Version history', () => versions(item)),
      action('Make a copy', () => editor.copy(item.values, 'copy')),
      action('Delete draft', () => {
        showDialog('Confirmation', 'Delete this draft?',
          element('p', '“' + title + '” and its saved versions will be removed from your synced drafts. Any published article will stay online.'),
          action('Keep draft', () => dialog.close()),
          action('Delete draft', () => editor.remove(item), 'option danger'));
      }, 'option danger'));
  }

  function publishedOptions(article) {
    const links = [
      action('View published article', article.url),
      action('View published versions', article.history)
    ];
    if (article.html) links.push(action('Manage guest articles', '/admin/#guest-articles'));
    showDialog('Published article', article.title, ...links);
  }

  function record(title, info, badges, label, open, options) {
    const row = element('div', '', 'row');
    const details = element('div', '', 'record');
    const meta = element('div', info, 'meta');
    for (const badge of badges) if (badge) meta.append(element('span', badge, 'current'));
    details.append(action(title, open, ''), meta);
    const next = action(label, open, 'next');
    next.setAttribute('aria-label', label + ' ' + title);
    next.insertAdjacentHTML('beforeend', arrow);
    const more = action('', options, 'more');
    more.setAttribute('aria-label', 'More options for ' + title);
    more.setAttribute('aria-haspopup', 'dialog');
    more.insertAdjacentHTML('beforeend', dots);
    row.append(details, next, more);
    return row;
  }

  function render() {
    if (panel.hidden) return;
    const { drafts, activeId, articles, publishedCount } = editor.state();
    draftsTab.querySelector('span').textContent = drafts.length;
    publishedTab.querySelector('span').textContent = articles?.length ?? publishedCount;
    const query = search.value.trim().toLocaleLowerCase();
    const matches = title => title.toLocaleLowerCase().includes(query);
    const rows = [];
    if (published) {
      for (const article of articles || []) {
        if (!matches(article.title)) continue;
        const edits = editor.editsFor(article);
        const date = Number.isFinite(Date.parse(article.date)) ? publishDate.format(new Date(article.date)) : article.date;
        const label = article.html ? 'View' : edits ? 'Resume edits' : 'Edit';
        rows.push(record(article.title, article.publication + ' · ' + date,
          [edits && 'Private edits'], label, article.html ? article.url : () => editor.openArticle(article.path),
          () => publishedOptions(article)));
      }
    } else {
      for (const item of [...drafts].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))) {
        const title = itemTitle(item.values);
        if (!matches(title)) continue;
        const body = item.values.body.trim();
        const count = body ? body.split(/\s+/).length : 0;
        const info = 'Saved ' + whenSaved(item.updatedAt) + ' · ' + count.toLocaleString() + (count === 1 ? ' word' : ' words');
        const row = record(title, info, [item.id === activeId && 'Current draft', item.source && 'Changes to a published article'],
          'Continue', () => editor.resume(item), () => draftOptions(item));
        row.querySelector('.meta').title = savedTime.format(new Date(item.updatedAt));
        rows.push(row);
      }
    }
    list.replaceChildren(...rows);
    if (rows.length || (published && !articles)) return;
    const empty = element('div', '', 'empty');
    if (query) {
      empty.append(element('h2', 'No matching articles'), element('p', 'Try a different word from the title.'),
        action('Clear search', () => { search.value = ''; render(); search.focus(); }, ''));
    } else {
      empty.append(element('h2', published ? 'No published articles yet' : 'No saved drafts yet'));
      if (!published) empty.append(element('p', 'Your writing will appear here as you type.'));
    }
    list.append(empty);
  }

  function selectTab(isPublished, requested) {
    published = isPublished;
    search.value = '';
    message();
    draftsTab.setAttribute('aria-pressed', String(!published));
    publishedTab.setAttribute('aria-pressed', String(published));
    search.placeholder = published ? 'Search published articles by title' : 'Search drafts by title';
    byId('library-hint').textContent = published ? 'Most recently published first' : 'Most recently saved first';
    byId('article-library-status').hidden = refresh.hidden = !published;
    render();
    if (published) editor.refresh(requested);
    else editor.cancelRead();
  }

  draftsTab.onclick = () => selectTab(false);
  publishedTab.onclick = () => selectTab(true);
  refresh.onclick = () => editor.refresh();
  search.oninput = render;

  function show() {
    if (!panel.hidden) return;
    scrollPosition = window.scrollY;
    returnTarget = document.activeElement;
    writing.hidden = true;
    panel.hidden = false;
    byId('library-sync').append(sync);
    selectTab(false);
    byId('library-title').focus({preventScroll:true});
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function hide({ reset = false, switched = false } = {}) {
    if (panel.hidden) return;
    dialog.close();
    clearDialog();
    panel.hidden = true;
    syncHome.append(sync);
    writing.hidden = false;
    list.replaceChildren();
    search.value = '';
    message();
    if (!reset) {
      const target = switched ? byId('post-title') : writing.contains(returnTarget)
        ? returnTarget : writing.querySelector('.writing-step[aria-current="step"]');
      target.focus({preventScroll:true});
      window.scrollTo({ top: switched ? 0 : scrollPosition, behavior: 'instant' });
    }
    returnTarget = null;
  }

  return { show, hide, render, message, reviewImport, selectTab, dialog };
}
