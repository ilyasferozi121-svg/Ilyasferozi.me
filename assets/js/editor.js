(() => {
  'use strict';

  const form = document.querySelector('#blog-writer');
  if (!form) return;
  const content = window.IlyasEditorContent;
  const media = window.EditorMedia;
  if (!content || !media) {
    document.documentElement.removeAttribute('data-account-pending');
    document.querySelector('#signin-status').textContent = 'The writing tools could not load. Refresh the page before signing in.';
    return;
  }

  const ownerStorage = 'ilyasferozi.blog-drafts.v2';
  let storageKey = ownerStorage;
  let cloud, desk, access;
  const queuedPictures = new Map();
  const guestPaths = new Map([...document.querySelector('#guest-writing-index').content.children]
    .map(el=>[el.dataset.path,el.dataset.author]));
  const portfolio = 'https://ilyasferozi.me';
  const journal = document.querySelector('#article-destination').dataset.journal;
  const onJournal = document.documentElement.hasAttribute('data-perspectives-desk');
  const publishedImage = src => onJournal && src?.startsWith('/source-assets/blog/') ? portfolio + src : src;
  let mayEditArticle;
  const canEdit = path => !!desk && mayEditArticle(desk, guestPaths.get(path));
  const copySubmission = document.querySelector('#copy-submission');
  const publicArticle = (path, url = articleUrl(path)) => (guestPaths.has(path) ? journal : portfolio) + url;
  const syncStatus = document.querySelector('#cloud-status');
  const libraryPanel = document.querySelector('#writer-library');
  const legacyStorageKey = 'ilyasferozi.blog-draft.v1';
  const repository = 'ilyasferozi121-svg/Ilyasferozi.me';
  const githubBase = `https://github.com/${repository}`;
  const apiOrigin = 'https://api.github.com';
  const fields = Object.fromEntries(['title', 'date', 'summary', 'tags', 'body', 'cover_image', 'cover_alt', 'cover_caption', 'cover_credit', 'cover_width', 'cover_height', 'cover_srcset', 'cover_sizes', 'seo_title', 'seo_description', 'slug', 'toc', 'last_modified_at'].map(name => [name, form.elements.namedItem(name)]));
  const status = document.querySelector('#draft-status');
  const publishNotice = document.querySelector('#publish-notice');
  const publishButton = document.querySelector('#publish-post');
  const publishLabel = publishButton.querySelector('span');
  const checkList = document.querySelector('#publish-check-list');
  const checkHint = checkList.firstElementChild;
  const toolToggle = document.querySelector('#toggle-tools');
  const extraTools = document.querySelector('#extra-tools');
  const signInView = document.querySelector('#administrator-signin');
  const signInStatus = document.querySelector('#signin-status');
  const workspace = document.querySelector('#administrator-workspace');
  const previewBody = document.querySelector('#preview-body');
  let uploadBusy = false;
  let uploadController = null;
  let saveTimer;
  let unsavedChanges = false;
  let authenticated = false;
  let sessionGeneration = 0;
  let publishBusy = false;
  let deleteBusy = false;
  let pendingDeletion = null;
  let deleteReturnTarget = null;
  let articleSelectionGeneration = 0;
  let publishedCurrentDraft = false;
  let pendingDraft = null;
  let pendingDraftUnsaved = false;
  let draftLibrary = { version: 2, activeId: '', drafts: [] };
  let libraryLoaded = false;
  let currentSource = null;
  let articleEntries = [];
  let libraryBusy = false;
  let libraryController = null;
  let libraryGeneration = 0;
  let draftGeneration = 0;
  const seenDraftVersions = new Map();
  const deletedDraftIds = new Set();
  const validPostPath = path => typeof path === 'string' && /^_posts\/\d{4}-\d{2}-\d{2}-[^/\\\u0000-\u001f]+\.(?:md|markdown)$/i.test(path) && !path.includes('..');
  const validSha = value => typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value);

  function todayInPakistan() {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  const today = todayInPakistan();
  fields.date.value = today;
  fields.date.max = today;

  function draftValues() {
    return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.type === 'checkbox' ? field.checked : field.value]));
  }

  function hasWriting() {
    return ['title', 'summary', 'tags', 'body', 'cover_image', 'cover_alt', 'seo_title', 'seo_description'].some(name => fields[name].value.trim());
  }

  function setStatus(message, warning = false) {
    status.textContent = message;
    status.classList.toggle('is-warning', warning);
  }

  function cleanValues(input = {}) {
    const values = {};
    for (const [key, field] of Object.entries(fields)) {
      if (field.type === 'checkbox') values[key] = input[key] === undefined ? true : input[key] === true || input[key] === 'true';
      else if (['cover_width', 'cover_height'].includes(key) && Number.isFinite(input[key]) && input[key] > 0) values[key] = String(input[key]);
      else {
        const limit = field.maxLength > 0 ? field.maxLength : key === 'cover_srcset' ? 12000 : 4000;
        if (typeof input[key] === 'string' && input[key].length > limit) throw new Error(`The ${key.replace(/_/g, ' ')} field exceeds this editor’s ${limit.toLocaleString()} character limit. Keep the original file and edit it in GitHub.`);
        values[key] = typeof input[key] === 'string' ? input[key] : '';
      }
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) values.date = todayInPakistan();
    return values;
  }

  function cleanSource(source) {
    if (!source || !validPostPath(source.path) || !validSha(source.sha) || !Array.isArray(source.frontmatterLines) || source.frontmatterLines.some(line => typeof line !== 'string') || source.frontmatterLines.join('\n').length > 100000) return null;
    return { path: source.path, sha: source.sha, frontmatterLines: [...source.frontmatterLines], originalValues: cleanValues(source.originalValues), url: typeof source.url === 'string' && source.url.startsWith('/') && !source.url.startsWith('//') ? source.url : '' };
  }

  function activeDraft() {
    return draftLibrary.drafts.find(draft => draft.id === draftLibrary.activeId);
  }

  function newDraftRecord(values = {}) {
    return { id: crypto.randomUUID(), values: cleanValues(values), updatedAt: new Date().toISOString(), revisions: [], source: null, frontmatterLines: [] };
  }

  function parseDraftBackup(raw) {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!data || data.version !== 2 || !Array.isArray(data.drafts) || data.drafts.length > 100) throw new Error('This is not a supported draft backup.');
    return {
      version: 2,
      activeId: typeof data.activeId === 'string' ? data.activeId : '',
      drafts: data.drafts.map(item => {
        if (!item || typeof item.id !== 'string' || !/^[\w-]{1,80}$/.test(item.id) || !item.values) throw new Error('A draft in this backup is invalid.');
        return { id: item.id, values: cleanValues(item.values), updatedAt: typeof item.updatedAt === 'string' && Number.isFinite(Date.parse(item.updatedAt)) ? item.updatedAt : new Date().toISOString(), source: cleanSource(item.source), frontmatterLines: Array.isArray(item.frontmatterLines) && item.frontmatterLines.every(line => typeof line === 'string') && item.frontmatterLines.join('\n').length < 100000 ? item.frontmatterLines : [], revisions: Array.isArray(item.revisions) ? item.revisions.slice(-20).filter(revision => revision && revision.values && Number.isFinite(Date.parse(revision.savedAt))).map(revision => ({ savedAt: revision.savedAt, values: cleanValues(revision.values) })) : [] };
      })
    };
  }

  function loadDraftLibrary() {
    if (!authenticated || libraryLoaded) return;
    const raw = localStorage.getItem(storageKey);
    if (raw) draftLibrary = parseDraftBackup(raw);
    else {
      const legacy = desk?.user.owner ? localStorage.getItem(legacyStorageKey) : null;
      if (legacy) {
        const item = newDraftRecord(JSON.parse(legacy));
        draftLibrary = { version: 2, activeId: item.id, drafts: [item] };
      }
    }
    if (!draftLibrary.drafts.length) {
      const item = newDraftRecord();
      draftLibrary.drafts.push(item);
      draftLibrary.activeId = item.id;
    }
    if (!activeDraft()) draftLibrary.activeId = draftLibrary.drafts[0].id;
    draftLibrary.drafts.forEach(item => seenDraftVersions.set(item.id, item.updatedAt));
    libraryLoaded = true;
  }

  function persistDraftLibrary() {
    const diskRaw = localStorage.getItem(storageKey);
    const disk = diskRaw ? parseDraftBackup(diskRaw) : { drafts: [] };
    const active = activeDraft();
    const remote = disk.drafts.find(item => item.id === draftLibrary.activeId);
    if (remote && seenDraftVersions.has(remote.id) && remote.updatedAt !== seenDraftVersions.get(remote.id)) throw new Error('Another tab changed this draft. Download your writing before reopening the saved version.');
    const merged = new Map(disk.drafts.filter(item => !deletedDraftIds.has(item.id)).map(item => [item.id, item]));
    for (const item of draftLibrary.drafts) {
      if (deletedDraftIds.has(item.id)) continue;
      const previous = merged.get(item.id);
      if (item === active || !previous || item.updatedAt >= previous.updatedAt) merged.set(item.id, item);
    }
    if (merged.size > 100) throw new Error('The draft library is full. Download a backup and remove drafts you no longer need.');
    const next = { version: 2, activeId: draftLibrary.activeId, drafts: [...merged.values()] };
    const raw = JSON.stringify(next);
    localStorage.setItem(storageKey, raw);
    cloud?.schedule(raw);
    draftLibrary = next;
    deletedDraftIds.clear();
    draftLibrary.drafts.forEach(item => seenDraftVersions.set(item.id, item.updatedAt));
  }

  function renderDraftLibrary(selectActive = false) {
    const list = document.querySelector('#saved-drafts');
    const selected = selectActive ? draftLibrary.activeId : list.value || draftLibrary.activeId;
    list.replaceChildren(...draftLibrary.drafts.map(item => {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = `${item.values.title.trim() || 'Untitled draft'}${item.source ? ' · published article' : ''}`;
      return option;
    }));
    list.value = draftLibrary.drafts.some(item => item.id === selected) ? selected : draftLibrary.activeId;
    const revisions = document.querySelector('#draft-revisions');
    const old = revisions.value;
    revisions.replaceChildren(new Option('Choose a snapshot', ''), ...(activeDraft()?.revisions || []).map((revision, index) => new Option(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(revision.savedAt)), String(index))));
    if ([...revisions.options].some(option => option.value === old)) revisions.value = old;
    const mode = document.querySelector('#editor-mode');
    mode.replaceChildren(document.createTextNode(currentSource ? `Editing ${currentSource.path}. The address stays fixed. ` : 'Unpublished draft'));
    if (currentSource) {
      const history = document.createElement('a');
      history.id = 'published-history';
      history.href = `${githubBase}/commits/main/${currentSource.path.split('/').map(encodeURIComponent).join('/')}`;
      history.target = '_blank'; history.rel = 'noopener noreferrer'; history.textContent = 'View published versions';
      mode.append(history);
    }
    fields.slug.readOnly = Boolean(currentSource);
    fields.date.readOnly = Boolean(currentSource);
  }

  function applyDraft(item) {
    draftGeneration++;
    resetEditorView();
    const values = cleanValues(item.values);
    for (const [key, field] of Object.entries(fields)) {
      if (field.type === 'checkbox') field.checked = values[key];
      else field.value = values[key];
    }
    currentSource = cleanSource(item.source);
    unsavedChanges = false;
    renderDraftLibrary(true);
    renderPreview();
    updateEditorControls();
  }

  function saveDraft(snapshot = false) {
    clearTimeout(saveTimer);
    if (!authenticated) return false;
    try {
      if (!libraryLoaded) loadDraftLibrary();
      let item = activeDraft();
      if (!item) { item = newDraftRecord(); draftLibrary.drafts.push(item); draftLibrary.activeId = item.id; }
      const values = cleanValues(draftValues());
      const previous = JSON.stringify(item.values);
      if (previous !== JSON.stringify(values) && (snapshot || !item.revisions.length || Date.now() - Date.parse(item.revisions.at(-1).savedAt) > 60000)) item.revisions.push({ savedAt: item.updatedAt, values: { ...item.values } });
      item.revisions = item.revisions.slice(-20);
      item.values = values;
      item.source = cleanSource(currentSource);
      item.updatedAt = new Date(Math.max(Date.now(), Date.parse(item.updatedAt || 0) + 1 || 0)).toISOString();
      persistDraftLibrary();
      unsavedChanges = false;
      pendingDraftUnsaved = false;
      renderDraftLibrary();
      setStatus(cloud ? '' : 'Draft saved in this browser.');
      return true;
    } catch (error) {
      unsavedChanges = true;
      pendingDraftUnsaved = hasWriting();
      setStatus(`${error?.message || 'This browser could not save your draft.'} Keep this tab open and download your writing before leaving.`, true);
      return false;
    }
  }

  function restoreDraft() {
    if (!authenticated) return;
    try {
      loadDraftLibrary();
      const item = activeDraft();
      const needsSaving = Boolean(pendingDraft && pendingDraftUnsaved);
      if (needsSaving) item.values = cleanValues(pendingDraft);
      applyDraft(item);
      pendingDraft = null;
      pendingDraftUnsaved = false;
      if (needsSaving) { unsavedChanges = true; if (!saveDraft()) return; }
      setStatus(cloud ? '' : 'Autosave on this device');
    } catch {
      libraryLoaded = true;
      const item = newDraftRecord(pendingDraft || draftValues());
      draftLibrary = { version: 2, activeId: item.id, drafts: [item] };
      applyDraft(item);
      unsavedChanges = hasWriting();
      pendingDraftUnsaved = hasWriting();
      setStatus('Saved drafts could not be read. They have not been overwritten. Download your writing before clearing browser data.', true);
    }
  }

  function safeImageUrl(value) {
    if (typeof value !== 'string' || !value.trim() || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
    const source = value.trim();
    const local = source.startsWith('/') && !source.startsWith('//');
    try {
      const url = new URL(source, window.location.origin);
      if (url.username || url.password || (!local && url.protocol !== 'https:')) return null;
      if (!local && !/^https:\/\//i.test(source)) return null;
      const result = local ? `${url.pathname}${url.search}${url.hash}` : url.href;
      return result.replace(/\(/g, '%28').replace(/\)/g, '%29');
    } catch { return null; }
  }

  function renderMarkdown(source, parent) {
    content.renderMarkdown(source, parent);
  }

  function tagsFrom(value) {
    return [...new Set(value.split(',').map(tag => tag.trim()).filter(Boolean))];
  }

  function renderPreview() {
    document.querySelector('#preview-title').textContent = fields.title.value.trim() || 'Your article title';
    const date = fields.date.value;
    const dateLabel = document.querySelector('#preview-date');
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00+05:00`) : null;
    dateLabel.textContent = parsedDate && Number.isFinite(parsedDate.getTime()) ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'long', year: 'numeric' }).format(parsedDate) : '';
    const summary = document.querySelector('#preview-summary');
    summary.textContent = fields.summary.value.trim();
    summary.hidden = !summary.textContent;
    const tags = document.querySelector('#preview-tags');
    tags.replaceChildren(...tagsFrom(fields.tags.value).map(value => {
      const tag = document.createElement('span');
      tag.textContent = value;
      return tag;
    }));
    tags.hidden = !tags.childElementCount;
    const cover = document.querySelector('#preview-cover');
    const coverImage = document.querySelector('#preview-cover-image');
    const coverUrl = safeImageUrl(fields.cover_image.value);
    cover.hidden = !coverUrl;
    if (coverUrl) {
      coverImage.src = queuedPictures.get(coverUrl) || publishedImage(coverUrl);
      coverImage.alt = fields.cover_alt.value.trim();
    } else coverImage.removeAttribute('src');
    let caption = document.querySelector('#preview-cover-caption');
    if (!caption) { caption = document.createElement('figcaption'); caption.id = 'preview-cover-caption'; cover.append(caption); }
    caption.textContent = [fields.cover_caption.value.trim(), fields.cover_credit.value.trim() ? `Credit: ${fields.cover_credit.value.trim()}` : ''].filter(Boolean).join(' — ');
    caption.hidden = !caption.textContent;
    document.querySelector('#search-title').textContent = fields.seo_title.value.trim() || fields.title.value.trim() || 'Your article title';
    document.querySelector('#search-description').textContent = fields.seo_description.value.trim() || fields.summary.value.trim() || 'Add a clear description of what your article covers.';
    const guest = currentSource ? currentSource.frontmatterLines.some(line => /^author_(handle|credit):/.test(line)) : desk && !desk.user.owner;
    const destination = document.querySelector('#article-destination');
    const publication = guest ? 'Perspectives' : 'My Writing';
    destination.textContent = desk && !canEdit(currentSource?.path) ? 'Private draft · Review required' : 'Publishing to ' + publication;
    document.querySelector('#preview-publication').textContent = publication;
    const origin = guest ? journal : portfolio;
    document.querySelector('#search-url').textContent = origin + (currentSource?.url || articleUrl(null, [], draftValues()));
    const words = fields.body.value.trim() ? fields.body.value.trim().split(/\s+/).length : 0;
    document.querySelector('#writing-stats').textContent = `${words.toLocaleString()} words · ${words ? Math.max(1, Math.ceil(words / 200)) : 0} min read`;
    if (fields.body.value.trim()) {
      renderMarkdown(fields.body.value, previewBody);
      for (const image of previewBody.querySelectorAll('img')) {
        const preview = queuedPictures.get(image.getAttribute('src'));
        if (preview) image.src = preview;
        else if (onJournal) image.src = publishedImage(image.getAttribute('src'));
      }
    } else {
      const placeholder = document.createElement('p');
      placeholder.className = 'preview-placeholder';
      placeholder.textContent = 'Your article will take shape here as you write.';
      previewBody.replaceChildren(placeholder);
    }
    if (fields.toc.checked) {
      const headings = [...previewBody.querySelectorAll('h2, h3')];
      if (headings.length > 1) {
        const nav = document.createElement('nav'); nav.className = 'preview-toc'; nav.setAttribute('aria-label', 'Article contents');
        const heading = document.createElement('strong'); heading.textContent = 'In this article'; nav.append(heading);
        const links = document.createElement('ul');
        headings.forEach(item => { const li = document.createElement('li'); const link = document.createElement('a'); link.href = `#${item.id}`; link.textContent = item.textContent; li.append(link); links.append(li); });
        nav.append(links); previewBody.prepend(nav);
      }
    }
  }

  function validate() {
    fields.date.max = currentSource ? currentSource.originalValues.date : todayInPakistan();
    fields.title.setCustomValidity(fields.title.value.trim() ? '' : 'Please give your article a title.');
    fields.body.setCustomValidity(fields.body.value.trim() ? '' : 'Please write your article before continuing.');
    fields.cover_image.setCustomValidity(!fields.cover_image.value.trim() || safeImageUrl(fields.cover_image.value) ? '' : 'Use an HTTPS image URL or a site path beginning with /.');
    fields.cover_alt.setCustomValidity(!fields.cover_image.value.trim() || fields.cover_alt.value.trim() ? '' : 'Please describe the cover picture.');
    fields.slug.setCustomValidity(currentSource || !fields.slug.value.trim() || /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(fields.slug.value.trim()) ? '' : 'Use letters, numbers, and single hyphens for the URL ending.');
    if (!fields.slug.checkValidity()) fields.slug.closest('details').open = true;
    if (!fields.cover_image.checkValidity() || !fields.cover_alt.checkValidity()) fields.cover_image.closest('details').open = true;
    return form.reportValidity();
  }

  function yamlString(value) {
    return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  }

  function articleUrl(path, frontmatter = [], values = {}) {
    const explicit = frontmatter.find(line => /^permalink\s*:/.test(line));
    if (explicit) {
      let value = explicit.replace(/^permalink\s*:\s*/, '').trim();
      try { if (value.startsWith('"')) value = JSON.parse(value); else if (value.startsWith("'")) value = value.slice(1, -1).replace(/''/g, "'"); } catch { value = ''; }
      if (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !/[\\\u0000-\u001f]/.test(value)) return value;
    }
    const slug = values.slug || path?.split('/').at(-1)?.replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.(?:md|markdown)$/i, '') || content.slugify(values.title || 'your-article');
    return `/blogs/${slug}/`;
  }

  function preparedPost(lastModifiedAt) {
    const draft = draftValues();
    const slug = fields.slug.value.trim() || content.slugify(draft.title);
    draft.slug = currentSource ? currentSource.originalValues.slug || currentSource.path.split('/').at(-1).replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.(?:md|markdown)$/i, '') : slug;
    if (currentSource) draft.date = currentSource.originalValues.date;
    if (!draft.summary.trim()) draft.summary = draft.body.replace(/```[\s\S]*?```/g, '').replace(/!\[(?:\\.|[^\]\\])*\]\([^)]+\)/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[#>*_`~]/g, '').replace(/\s+/g, ' ').trim().slice(0, 180);
    const originalFrontmatter = currentSource?.frontmatterLines || activeDraft()?.frontmatterLines || [];
    const markdown = content.serializePost(draft, { originalFrontmatter, ...(lastModifiedAt ? { lastModifiedAt } : {}) });
    return { filename: currentSource ? currentSource.path.split('/').at(-1) : `${draft.date}-${slug}.md`, markdown, values: draft };
  }

  function substantiveChanges() {
    if (!currentSource) return true;
    const current = cleanValues(draftValues());
    const original = cleanValues(currentSource.originalValues);
    return Object.keys(fields).some(key => !['last_modified_at', 'slug', 'date'].includes(key) && current[key] !== original[key]);
  }

  function runPublishChecks() {
    const knownPaths = new Set([...document.querySelector('#internal-link-select').options].map(option => option.value));
    knownPaths.add(currentSource?.url || articleUrl(null, [], draftValues()));
    const checks = content.checkContent(draftValues(), { knownPaths, baseUrl: document.querySelector('#search-url').textContent });
    checkList.replaceChildren(...checks.map(check => {
      const item = document.createElement('li');
      item.className = `is-${check.severity === 'error' ? 'error' : 'warning'}`;
      item.textContent = `${check.severity === 'error' ? 'Fix' : 'Review'}: ${check.message}`;
      return item;
    }));
    if (!checks.length) { const item = document.createElement('li'); item.className = 'is-pass'; item.textContent = 'Automated checks passed.'; checkList.append(item); }
    const reminder = document.createElement('li');
    reminder.textContent = 'Verify facts, citations and external links yourself.';
    checkList.append(reminder);
    return checks;
  }

  function downloadPost() {
    if (!canChangeDraft()) return;
    saveDraft();
    const originalDate = fields.date.value;
    try {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.date.value)) fields.date.value = todayInPakistan();
      const post = preparedPost();
      downloadFile(post.filename.replace(/[\\/]/g, '-'), post.markdown, 'text/markdown;charset=utf-8');
      setStatus('Markdown copy downloaded. Unfinished fields are kept; check the article before publishing.');
    } catch {
      setStatus('This draft could not be exported safely as Markdown. Use Download all drafts to keep a complete JSON backup, or copy the article text before leaving.', true);
    } finally { fields.date.value = originalDate; }
  }

  class GitHubError extends Error {
    constructor(message, statusCode = 0) {
      super(message);
      this.statusCode = statusCode;
    }
  }

  function setSignInStatus(message, error = false) {
    signInStatus.textContent = message;
    signInStatus.classList.toggle('is-error', error);
  }

  function setPublishMessage(message, error = false) {
    const paragraph = document.createElement('p');
    paragraph.textContent = message;
    publishNotice.replaceChildren(paragraph);
    publishNotice.hidden = false;
    publishNotice.classList.toggle('is-error', error);
    publishNotice.dataset.state = error ? 'error' : 'pending';
  }

  function setPublishingBusy(busy) {
    publishBusy = busy;
    updateEditorControls();
  }

  function updateEditorControls() {
    const busy = publishBusy || uploadBusy || libraryBusy || deleteBusy;
    form.setAttribute('aria-busy', String(busy));
    for (const control of form.querySelectorAll('input, textarea, select, button')) control.disabled = busy || !authenticated;
    document.querySelector('#new-draft').disabled = busy || !authenticated;
    document.querySelector('#writer-view').disabled = busy || !authenticated;
    document.querySelector('#open-writing-room').disabled = busy || !authenticated;
    document.querySelector('#download-post').disabled = busy || !authenticated;
    const allowed = authenticated && canEdit(currentSource?.path);
    publishButton.hidden = !allowed;
    publishButton.disabled = busy || !allowed || publishedCurrentDraft;
    copySubmission.hidden = !authenticated || allowed || !!currentSource;
    copySubmission.disabled = busy || copySubmission.hidden;
    publishLabel.textContent = publishBusy ? 'Publishing…' : publishedCurrentDraft ? 'Queued' : 'Publish article';
    document.querySelector('#upload-image').textContent = uploadBusy ? 'Uploading picture…' : 'Upload & insert';
    document.querySelectorAll('.writer-dashboard button, .writer-dashboard select, .writer-dashboard input').forEach(control => { control.disabled = busy || !authenticated; });
    const selectedPath = document.querySelector('#published-articles').value;
    const hasSelectedArticle = validPostPath(selectedPath) && articleEntries.some(item => item.path === selectedPath);
    document.querySelector('#open-article').disabled = busy || !authenticated || !hasSelectedArticle;
    document.querySelector('#delete-selected-article').disabled = busy || !authenticated || !hasSelectedArticle;
    fields.slug.readOnly = Boolean(currentSource);
    fields.date.readOnly = Boolean(currentSource);
    if (!busy && authenticated && !publishedCurrentDraft) publishLabel.textContent = currentSource ? 'Update article' : 'Publish article';
    const deleteButton = document.querySelector('#delete-published');
    deleteButton.hidden = !allowed || !currentSource;
    deleteButton.disabled = busy || !allowed || !currentSource;
    const confirmation = document.querySelector('#delete-article-confirmation');
    confirmation.disabled = busy || !authenticated || !pendingDeletion;
    document.querySelector('#confirm-delete-article').disabled = busy || !authenticated || !pendingDeletion || !currentSource || currentSource.path !== pendingDeletion.path || currentSource.sha !== pendingDeletion.sha || confirmation.value !== pendingDeletion.filename;
    document.querySelector('#confirm-delete-article').textContent = deleteBusy ? 'Deleting…' : 'Delete published article';
    document.querySelector('#cancel-delete-article').disabled = busy || !authenticated;
  }

  // Public article reads only. All writes go through the approved publishing queue.
  async function readArticleFile(path, signal) {
    const url = new URL(path, apiOrigin);
    if (!desk || !authenticated || url.origin !== apiOrigin || !url.pathname.startsWith('/repos/' + repository + '/'))
      throw new GitHubError('Administrator sign-in is required.');
    return fetch(url, { signal, credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer' });
  }

  async function responseJson(response) {
    try {
      return await response.json();
    } catch {
      throw new GitHubError('GitHub returned an unreadable response. Check your repository before retrying a publish request.');
    }
  }

  function canChangeDraft() {
    return authenticated && !publishBusy && !uploadBusy && !libraryBusy && !deleteBusy;
  }

  function safeToLeaveDraft() {
    return !hasWriting() || saveDraft();
  }

  function fillArticleChoices() {
    const select = document.querySelector('#published-articles');
    select.replaceChildren(new Option(articleEntries.length ? 'Choose an article' : 'No article files found', ''), ...articleEntries.map(item => new Option(item.path.split('/').at(-1).replace(/\.(?:md|markdown)$/i, ''), item.path)));
    const internal = document.querySelector('#internal-link-select');
    const existing = new Set([...internal.options].map(option => option.value));
    for (const item of articleEntries) {
      const url = publicArticle(item.path);
      if (existing.has(url)) continue;
      const option = new Option(item.path.split('/').at(-1).replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.(?:md|markdown)$/i, '').replace(/-/g, ' '), url);
      option.dataset.remote = 'true'; internal.append(option); existing.add(url);
    }
  }

  async function refreshArticles() {
    if (!canChangeDraft()) return;
    articleSelectionGeneration++;
    closeDeletePanel({ restoreFocus: false });
    const generation = sessionGeneration;
    const requestGeneration = ++libraryGeneration;
    const controller = new AbortController();
    libraryController = controller; libraryBusy = true; updateEditorControls();
    const notice = document.querySelector('#article-library-status');
    notice.textContent = 'Loading article files from GitHub…'; notice.className = 'media-status';
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await readArticleFile(`/repos/${repository}/git/trees/main?recursive=1`, controller.signal);
      if (!response.ok) throw new GitHubError('The article library could not be loaded. Check your repository access and try again.', response.status);
      const tree = await responseJson(response);
      if (generation !== sessionGeneration || requestGeneration !== libraryGeneration || controller.signal.aborted) return;
      if (!Array.isArray(tree.tree) || tree.truncated) throw new GitHubError('GitHub returned an incomplete article index. Open the repository to find articles; this editor will not show a partial list.');
      articleEntries = tree.tree.filter(item => item.type === 'blob' && validPostPath(item.path) && canEdit(item.path) && validSha(item.sha)).sort((a, b) => b.path.localeCompare(a.path));
      fillArticleChoices();
      notice.textContent = `${articleEntries.length} article ${articleEntries.length === 1 ? 'file' : 'files'} available. Dates and filenames identify each article.`;
    } catch (error) {
      if (generation !== sessionGeneration || requestGeneration !== libraryGeneration) return;
      notice.className = 'media-status is-error';
      notice.textContent = error instanceof GitHubError ? error.message : 'The article library could not be reached. Try again; your draft is unchanged.';
    } finally {
      clearTimeout(timeout);
      if (libraryController === controller) { libraryController = null; libraryBusy = false; updateEditorControls(); }
    }
  }

  async function openPublishedArticle(options = {}) {
    if (!canChangeDraft()) return null;
    const path = document.querySelector('#published-articles').value;
    if (!validPostPath(path) || !articleEntries.some(item => item.path === path) || (options.expectedPath && options.expectedPath !== path)) { document.querySelector('#article-library-status').textContent = 'Choose an article first.'; return null; }
    if (!safeToLeaveDraft()) return null;
    closeDeletePanel({ restoreFocus: false });
    const generation = sessionGeneration;
    const draftVersion = draftGeneration;
    const selectionVersion = articleSelectionGeneration;
    const controller = new AbortController();
    libraryController = controller; libraryBusy = true; updateEditorControls();
    const timeout = setTimeout(() => controller.abort(), 30000);
    const notice = document.querySelector('#article-library-status'); notice.textContent = 'Opening your article…';
    try {
      const response = await readArticleFile(`/repos/${repository}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=main`, controller.signal);
      if (!response.ok) throw new GitHubError('GitHub could not open this article. Refresh the article library and try again.', response.status);
      const file = await responseJson(response);
      if (generation !== sessionGeneration || draftVersion !== draftGeneration || controller.signal.aborted) return;
      if (selectionVersion !== articleSelectionGeneration || document.querySelector('#published-articles').value !== path) { notice.textContent = 'The article selection changed. Choose the article again before opening it.'; return null; }
      if (file.path !== path || !validSha(file.sha) || file.encoding !== 'base64' || typeof file.content !== 'string' || file.content.length > 1600000) throw new GitHubError('GitHub returned an unsupported article file. Edit it directly in GitHub instead.');
      const binary = atob(file.content.replace(/\s/g, ''));
      const markdown = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, character => character.charCodeAt(0)));
      let parsed;
      try { parsed = content.parsePost(markdown); } catch { throw new GitHubError('This article uses metadata the editor cannot safely change. Download or edit it in GitHub so no fields are lost.'); }
      if (!desk.user.owner && (!canEdit(path) ||
          !parsed.frontmatterLines.includes('author_handle: ' + JSON.stringify(guestPaths.get(path))))) {
        throw new GitHubError('The article byline changed. Refresh the library before editing.');
      }
      const values = cleanValues({ ...parsed.values, date: parsed.values.date || path.slice(7, 17) });
      values.slug ||= path.split('/').at(-1).replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.(?:md|markdown)$/i, '');
      const existing = draftLibrary.drafts.find(item => item.source?.path === path);
      const item = newDraftRecord(values);
      item.source = { path, sha: file.sha, frontmatterLines: parsed.frontmatterLines, originalValues: { ...values }, url: articleUrl(path, parsed.frontmatterLines, values) };
      if (existing && JSON.stringify(existing.values) === JSON.stringify(existing.source?.originalValues)) {
        item.id = existing.id; item.revisions = existing.revisions; draftLibrary.drafts = draftLibrary.drafts.filter(draft => draft.id !== existing.id);
      }
      if (draftLibrary.drafts.length >= 100) throw new GitHubError('Your draft library is full. Export a backup and remove an unused draft before opening another article.');
      draftLibrary.drafts.push(item); draftLibrary.activeId = item.id;
      applyDraft(item);
      const recoverySaved = saveDraft();
      notice.textContent = recoverySaved ? 'Article opened. Draft changes sync privately until you choose Update article.' : 'Article opened, but its browser draft could not be saved. Download your writing before deleting it.';
      const internal = document.querySelector('#internal-link-select');
      const publishedUrl = publicArticle(path, item.source.url);
      if (![...internal.options].some(option => option.value === publishedUrl)) internal.append(new Option(values.title || path, publishedUrl));
      return recoverySaved ? cleanSource(currentSource) : null;
    } catch (error) {
      if (generation !== sessionGeneration || draftVersion !== draftGeneration) return;
      notice.className = 'media-status is-error'; notice.textContent = error instanceof GitHubError ? error.message : 'The article could not be read. Your current draft is unchanged.';
    } finally {
      clearTimeout(timeout);
      if (libraryController === controller) { libraryController = null; libraryBusy = false; updateEditorControls(); }
    }
  }

  function downloadFile(filename, value, type) {
    const url = URL.createObjectURL(new Blob([value], { type }));
    const link = document.createElement('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  document.querySelector('#refresh-articles').addEventListener('click', refreshArticles);
  document.querySelector('#open-article').addEventListener('click', openPublishedArticle);
  document.querySelector('#published-articles').addEventListener('change', () => {
    articleSelectionGeneration++;
    if (!deleteBusy) closeDeletePanel({ restoreFocus: false });
    updateEditorControls();
  });
  document.querySelector('#delete-selected-article').addEventListener('click', async () => {
    if (!canChangeDraft() || !desk) return;
    const path = document.querySelector('#published-articles').value;
    if (!validPostPath(path) || !articleEntries.some(item => item.path === path)) return;
    const generation = sessionGeneration;
    const selectionVersion = articleSelectionGeneration;
    const source = await openPublishedArticle({ expectedPath: path });
    if (!source || !canChangeDraft() || generation !== sessionGeneration || selectionVersion !== articleSelectionGeneration || document.querySelector('#published-articles').value !== path || currentSource?.path !== path || currentSource?.sha !== source.sha) return;
    openDeletePanel(document.querySelector('#delete-selected-article'));
  });
  document.querySelector('#run-checks').addEventListener('click', () => { if (canChangeDraft()) runPublishChecks(); });
  document.querySelector('#open-draft').addEventListener('click', () => {
    if (!canChangeDraft() || !safeToLeaveDraft()) return;
    const item = draftLibrary.drafts.find(draft => draft.id === document.querySelector('#saved-drafts').value);
    if (!item) return;
    draftLibrary.activeId = item.id; applyDraft(item); saveDraft();
    libraryPanel.open = false;
    fields.title.focus({preventScroll:true});
  });
  document.querySelector('#duplicate-draft').addEventListener('click', () => {
    if (!canChangeDraft() || !safeToLeaveDraft()) return;
    const selected = draftLibrary.drafts.find(draft => draft.id === document.querySelector('#saved-drafts').value);
    if (!selected || draftLibrary.drafts.length >= 100) { setStatus('Choose a draft to duplicate, or remove a draft if the library is full.', true); return; }
    const item = newDraftRecord({ ...selected.values, title: `${selected.values.title || 'Untitled'} (copy)`.slice(0, 180), date: todayInPakistan(), slug: '', last_modified_at: '' });
    draftLibrary.drafts.push(item); draftLibrary.activeId = item.id; applyDraft(item); saveDraft();
  });
  document.querySelector('#delete-draft').addEventListener('click', () => {
    if (!canChangeDraft()) return;
    const id = document.querySelector('#saved-drafts').value;
    const item = draftLibrary.drafts.find(draft => draft.id === id);
    if (!item || !window.confirm('Delete this browser draft and its snapshots? Published articles are kept on GitHub.')) return;
    if (!safeToLeaveDraft()) return;
    deletedDraftIds.add(id); draftLibrary.drafts = draftLibrary.drafts.filter(draft => draft.id !== id);
    if (!draftLibrary.drafts.length) draftLibrary.drafts.push(newDraftRecord());
    if (draftLibrary.activeId === id) draftLibrary.activeId = draftLibrary.drafts[0].id;
    try { persistDraftLibrary(); applyDraft(activeDraft()); setStatus('Browser draft deleted. Published articles were not changed.'); } catch { setStatus('The draft could not be deleted from browser storage. Download a backup before continuing.', true); }
  });
  document.querySelector('#snapshot-draft').addEventListener('click', () => {
    if (!canChangeDraft() || !saveDraft()) return;
    const item = activeDraft();
    item.revisions.push({ savedAt: new Date().toISOString(), values: cleanValues(draftValues()) }); item.revisions = item.revisions.slice(-20);
    try { persistDraftLibrary(); renderDraftLibrary(); setStatus('Snapshot saved. You can restore it from the revision list.'); } catch { setStatus('The snapshot could not be saved. Download a copy of your writing.', true); }
  });
  document.querySelector('#restore-revision').addEventListener('click', () => {
    if (!canChangeDraft()) return;
    const index = document.querySelector('#draft-revisions').value;
    const revision = index !== '' ? activeDraft()?.revisions[Number(index)] : null;
    if (!revision || !saveDraft(true)) return;
    const item = activeDraft(); item.values = cleanValues(revision.values); applyDraft(item); unsavedChanges = true; saveDraft();
  });
  document.querySelector('#export-drafts').addEventListener('click', () => {
    if (!canChangeDraft()) return;
    saveDraft(); downloadFile(`ilyas-drafts-${todayInPakistan()}.json`, JSON.stringify(draftLibrary, null, 2), 'application/json');
  });
  document.querySelector('#import-post').addEventListener('change', async event => {
    if (!canChangeDraft() || !safeToLeaveDraft()) return;
    const file = event.target.files[0];
    if (!file) return;
    const backupFile = /\.json$/i.test(file.name);
    if (file.size > (backupFile ? 20 : 1) * 1024 * 1024) { setStatus(backupFile ? 'Choose a draft backup up to 20 MB.' : 'Choose a Markdown file up to 1 MB.', true); event.target.value = ''; return; }
    const generation = sessionGeneration; const draftVersion = draftGeneration;
    libraryBusy = true; updateEditorControls();
    try {
      const raw = await file.text();
      if (generation !== sessionGeneration || draftVersion !== draftGeneration) return;
      let items;
      if (backupFile) {
        const backup = parseDraftBackup(raw);
        items = backup.drafts.map(item => ({ ...item, id: crypto.randomUUID(), updatedAt: new Date().toISOString() }));
      } else {
        const parsed = content.parsePost(raw); const item = newDraftRecord(parsed.values); item.frontmatterLines = parsed.frontmatterLines; items = [item];
      }
      if (!items.length || draftLibrary.drafts.length + items.length > 100) throw new Error('This import would exceed the 100-draft library limit.');
      draftLibrary.drafts.push(...items); draftLibrary.activeId = items[0].id; applyDraft(items[0]); saveDraft();
      setStatus(`${items.length} ${items.length === 1 ? 'draft imported' : 'drafts imported'} as separate copies. Existing drafts were kept.`);
    } catch { if (generation === sessionGeneration) setStatus('This file could not be imported safely. Existing drafts were kept; use a Markdown file or an exported draft backup.', true); }
    finally { if (generation === sessionGeneration) { libraryBusy = false; updateEditorControls(); event.target.value = ''; } }
  });

  function resetEditorView() {
    clearTimeout(saveTimer);
    form.reset();
    fields.date.value = todayInPakistan();
    fields.date.max = todayInPakistan();
    fields.title.setCustomValidity('');
    fields.body.setCustomValidity('');
    fields.cover_image.setCustomValidity('');
    fields.cover_alt.setCustomValidity('');
    editorSelection = { start: 0, end: 0 };
    showInsertPanel();
    document.querySelector('#insert-status').textContent = '';
    document.querySelector('#upload-status').textContent = '';
    checkList.replaceChildren(checkHint);
    showExtraTools(false);
    document.querySelector('#writer-view').value = 'split';
    document.querySelector('#writer-grid').dataset.view = 'split';
    unsavedChanges = false;
    publishedCurrentDraft = false;
    pendingDeletion = null;
    deleteReturnTarget = null;
    document.querySelector('#delete-article-panel').hidden = true;
    document.querySelector('#delete-article-panel').removeAttribute('aria-busy');
    document.querySelector('#delete-published').setAttribute('aria-expanded', 'false');
    document.querySelector('#delete-selected-article').setAttribute('aria-expanded', 'false');
    document.querySelector('#delete-article-confirmation').value = '';
    document.querySelector('#delete-article-title').textContent = '';
    document.querySelector('#delete-article-path').textContent = '';
    document.querySelector('#delete-article-filename-hint').textContent = '';
    document.querySelector('#delete-article-status').textContent = '';
    document.querySelector('#delete-article-status').removeAttribute('data-state');
    publishNotice.hidden = true;
    publishNotice.replaceChildren();
    setStatus('Drafts are saved in this browser as you write.');
    renderPreview();
  }

  let closeRoom;
  function clearWriter() {
    closeRoom?.();
    closeRoom = null;
    if (authenticated && unsavedChanges) saveDraft();
    cloud?.close();
    workspace.hidden = true;
    signInView.hidden = false;
    form.inert = true;
    authenticated = false;
    sessionGeneration++;
    libraryController?.abort();
    uploadController?.abort();
    for (const url of queuedPictures.values()) URL.revokeObjectURL(url);
    queuedPictures.clear();
    syncStatus.textContent = 'Cloud autosave';
    syncStatus.classList.remove('sync-error');
    desk = cloud = null;
  }

  async function beforeSignOut() {
    if (publishBusy || uploadBusy || deleteBusy) {
      setStatus('Wait for the current operation to finish before signing out.',true);
      return false;
    }
    if (unsavedChanges && !saveDraft()) return false;
    await cloud?.flush();
    return !cloud?.pending || confirm('Cloud sync is pending. Your copy stays on this device. Sign out?');
  }

  function showDeleteStatus(message, state) {
    const notice = document.querySelector('#delete-article-status');
    notice.className = `media-status${state === 'error' ? ' is-error' : state === 'success' ? ' is-success' : ''}`;
    notice.textContent = message;
    notice.dataset.state = state;
  }

  function closeDeletePanel({ restoreFocus = true } = {}) {
    if (deleteBusy) return;
    const returnTarget = deleteReturnTarget;
    deleteReturnTarget = null;
    pendingDeletion = null;
    document.querySelector('#delete-article-panel').hidden = true;
    document.querySelector('#delete-article-confirmation').value = '';
    document.querySelector('#delete-published').setAttribute('aria-expanded', 'false');
    document.querySelector('#delete-selected-article').setAttribute('aria-expanded', 'false');
    document.querySelector('#delete-article-title').textContent = '';
    document.querySelector('#delete-article-path').textContent = '';
    document.querySelector('#delete-article-filename-hint').textContent = '';
    document.querySelector('#delete-article-status').textContent = '';
    document.querySelector('#delete-article-status').removeAttribute('data-state');
    updateEditorControls();
    if (!restoreFocus) return;
    if (returnTarget?.isConnected && !returnTarget.hidden && !returnTarget.disabled) returnTarget.focus();
    else if (returnTarget?.id === 'delete-selected-article' && authenticated) document.querySelector('#published-articles').focus();
    else if (currentSource) document.querySelector('#delete-published').focus();
    else fields.title.focus();
  }

  function openDeletePanel(origin) {
    if (!canChangeDraft() || !currentSource || !canEdit(currentSource.path)) return;
    const source = cleanSource(currentSource);
    if (!source) return;
    if (!saveDraft(true)) {
      const message = 'Your browser could not save the recovery draft. Download your writing before deleting the published article.';
      if (origin?.id === 'delete-selected-article') { document.querySelector('#article-library-status').className = 'media-status is-error'; document.querySelector('#article-library-status').textContent = message; }
      else setPublishMessage(message, true);
      return;
    }
    deleteReturnTarget = origin;
    pendingDeletion = { ...source, filename: source.path.split('/').at(-1), title: source.originalValues.title || fields.title.value || source.path, session: sessionGeneration, draftVersion: draftGeneration, draftId: draftLibrary.activeId };
    document.querySelector('#delete-article-heading').textContent = 'Delete this published article?';
    document.querySelector('#delete-article-title').textContent = pendingDeletion.title;
    document.querySelector('#delete-article-path').textContent = source.path;
    document.querySelector('#delete-article-filename-hint').textContent = pendingDeletion.filename;
    document.querySelector('#delete-article-confirmation').value = '';
    document.querySelector('#cancel-delete-article').textContent = 'Cancel';
    document.querySelector('#delete-article-status').textContent = '';
    document.querySelector('#delete-article-status').removeAttribute('data-state');
    document.querySelector('#delete-article-panel').hidden = false;
    document.querySelector('#delete-published').setAttribute('aria-expanded', 'true');
    document.querySelector('#delete-selected-article').setAttribute('aria-expanded', 'true');
    updateEditorControls();
    document.querySelector('#delete-article-panel').scrollIntoView({ block: 'start', behavior: 'auto' });
    document.querySelector('#delete-article-confirmation').focus({ preventScroll: true });
  }
  document.querySelector('#delete-published').addEventListener('click', event => openDeletePanel(event.currentTarget));
  document.querySelector('#cancel-delete-article').addEventListener('click', closeDeletePanel);
  document.querySelector('#delete-article-confirmation').addEventListener('input', updateEditorControls);
  document.querySelector('#delete-article-confirmation').addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); if (!document.querySelector('#confirm-delete-article').disabled) document.querySelector('#confirm-delete-article').focus(); }
  });
  document.querySelector('#delete-article-panel').addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeDeletePanel(); }
  });
  document.querySelector('#confirm-delete-article').addEventListener('click', async () => {
    if (!canChangeDraft() || !currentSource || !pendingDeletion || !desk) return;
    const source = pendingDeletion;
    if (!canEdit(source.path)) return;
    if (source.session !== sessionGeneration || source.draftVersion !== draftGeneration || source.draftId !== draftLibrary.activeId || source.path !== currentSource.path || source.sha !== currentSource.sha) { showDeleteStatus('This article selection changed. Close this confirmation and open it again for the current article.', 'error'); return; }
    if (document.querySelector('#delete-article-confirmation').value !== source.filename) { showDeleteStatus('Type the exact filename shown above before deleting.', 'error'); return; }
    if (!saveDraft(true)) { showDeleteStatus('Your recovery draft could not be saved in this browser. Download it before deleting the published article.', 'error'); return; }
    deleteBusy = true;
    updateEditorControls();
    try {
      await access.enqueue(desk,'delete',{ path:source.path,sha:source.sha,confirm:source.filename });
      closeDeletePanel({restoreFocus:false});
      queueNotice('Article removal queued. Your local recovery draft is retained.');
    } catch (error) { showDeleteStatus(error.message,'error'); }
    finally { deleteBusy = false; updateEditorControls(); }
  });

  let editorSelection = { start: 0, end: 0 };
  let insertionKind = 'link';
  let citationKind = 'footnote';

  function rememberSelection() {
    editorSelection = { start: fields.body.selectionStart, end: fields.body.selectionEnd };
  }

  function editBody(text, start = editorSelection.start, end = editorSelection.end) {
    if (!canChangeDraft()) return false;
    if (fields.body.value.length - (end - start) + text.length > fields.body.maxLength) {
      setStatus('The article has reached the editor’s length limit. Shorten it before adding more content.', true);
      return false;
    }
    fields.body.focus();
    fields.body.setRangeText(text, start, end, 'select');
    rememberSelection();
    fields.body.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  function markdownLabel(value) {
    return value.trim().replace(/\r?\n/g, ' ').replace(/[\\\[\]]/g, '\\$&');
  }

  function showInsertPanel(id) {
    form.querySelectorAll('.writer-insert-panel').forEach(panel => { panel.hidden = panel.id !== id; });
  }

  function openInsertPanel(kind) {
    insertionKind = kind;
    const image = kind === 'image';
    const selected = fields.body.value.slice(editorSelection.start, editorSelection.end);
    document.querySelector('#insert-heading').textContent = image ? 'Insert a picture' : 'Insert a link';
    document.querySelector('#insert-label-heading').textContent = image ? 'Picture description' : 'Link text';
    document.querySelector('#insert-url').value = '';
    document.querySelector('#insert-label').value = selected;
    document.querySelector('#insert-status').textContent = '';
    document.querySelector('#picture-hint').hidden = !image;
    showInsertPanel('writer-insert-panel');
    document.querySelector('#insert-url').focus();
  }

  function formatArticle(command) {
    if (!canChangeDraft()) return;
    const { start, end } = editorSelection;
    const selected = fields.body.value.slice(start, end);
    if (command === 'link' || command === 'image') return openInsertPanel(command);
    if (command === 'internal') { showInsertPanel('internal-link-panel'); document.querySelector('#internal-link-select').focus(); return; }
    if (command === 'footnote' || command === 'reference') {
      citationKind = command;
      showInsertPanel('academic-tools');
      document.querySelector('#citation-title').value = selected;
      document.querySelector('#citation-status').textContent = '';
      document.querySelector('#citation-title').focus(); return;
    }
    if (command === 'table') { editBody('\n\n| Column one | Column two |\n| --- | --- |\n| First value | Second value |\n\n'); return; }
    if (command === 'caption') { editBody(`\n\n*${escapeMarkdownText(selected || 'Describe the picture — Credit: Source')}*\n\n`); return; }
    if (command === 'bold' || command === 'italic') {
      const marker = command === 'bold' ? '**' : '*';
      editBody(`${marker}${selected || (command === 'bold' ? 'bold text' : 'italic text')}${marker}`);
    } else if (command === 'code') {
      editBody(`\n\n\`\`\`\n${selected || 'Your code here'}\n\`\`\`\n\n`);
    } else if (command === 'divider') {
      editBody('\n\n---\n\n');
    } else {
      const value = fields.body.value;
      const lineStart = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
      const nextBreak = value.indexOf('\n', end);
      const lineEnd = nextBreak === -1 ? value.length : nextBreak;
      const lines = value.slice(lineStart, lineEnd).split('\n');
      const transformed = lines.map((line, index) => {
        if (command === 'heading2' || command === 'heading3') return `${command === 'heading2' ? '##' : '###'} ${line.replace(/^\s*#{1,6}\s+/, '') || 'Section heading'}`;
        if (command === 'quote') return `> ${line.replace(/^\s*>\s?/, '') || 'Your quotation'}`;
        const content = line.replace(/^\s*(?:[-+*]|\d+[.)])\s+/, '') || 'List item';
        return `${command === 'numbers' ? `${index + 1}.` : '-'} ${content}`;
      }).join('\n');
      editBody(transformed, lineStart, lineEnd);
    }
  }

  ['select', 'keyup', 'click', 'blur'].forEach(type => fields.body.addEventListener(type, rememberSelection));
  function showExtraTools(open) {
    extraTools.hidden = !open;
    toolToggle.setAttribute('aria-expanded', String(open));
  }
  toolToggle.addEventListener('click', () => showExtraTools(extraTools.hidden));
  toolToggle.closest('.editor-toolbar').addEventListener('keydown', event => {
    if (event.key === 'Escape' && !extraTools.hidden) {
      showExtraTools(false);
      toolToggle.focus();
    }
  });
  document.querySelectorAll('[data-editor-command]').forEach(control => {
    control.addEventListener('mousedown', event => event.preventDefault());
    control.addEventListener('click', () => {
      showExtraTools(false);
      formatArticle(control.dataset.editorCommand);
    });
  });
  fields.body.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const command = { b: 'bold', i: 'italic', k: 'link' }[event.key.toLowerCase()];
    if (!command) return;
    event.preventDefault();
    rememberSelection();
    formatArticle(command);
  });
  document.querySelector('#insert-cancel').addEventListener('click', () => {
    document.querySelector('#writer-insert-panel').hidden = true;
    fields.body.focus();
  });
  document.querySelector('#insert-confirm').addEventListener('click', () => {
    if (!authenticated || publishBusy || uploadBusy) return;
    const rawUrl = document.querySelector('#insert-url').value.trim();
    const label = document.querySelector('#insert-label').value.trim();
    let destination = insertionKind === 'image' ? safeImageUrl(rawUrl) : null;
    if (insertionKind === 'link') {
      try {
        const url = new URL(rawUrl, window.location.origin);
        if (rawUrl && !/[\\\u0000-\u001f\u007f]/.test(rawUrl) && !url.username && !url.password && ['https:', 'http:', 'mailto:'].includes(url.protocol)) destination = url.href.replace(/\(/g, '%28').replace(/\)/g, '%29');
      } catch { /* The panel shows a useful validation message. */ }
    }
    if (!destination || !label) {
      const target = document.querySelector('#insert-status');
      target.className = 'media-status is-error';
      target.textContent = insertionKind === 'image' ? 'Enter an HTTPS image URL or a site path beginning with /, and a picture description.' : 'Enter a valid web or email link and its text.';
      return;
    }
    const markdown = `${insertionKind === 'image' ? '!' : ''}[${markdownLabel(label)}](${destination})`;
    if (editBody(insertionKind === 'image' ? `\n\n${markdown}\n\n` : markdown)) document.querySelector('#writer-insert-panel').hidden = true;
  });
  document.querySelector('#writer-insert-panel').addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input')) { event.preventDefault(); document.querySelector('#insert-confirm').click(); }
    if (event.key === 'Escape') { event.preventDefault(); document.querySelector('#insert-cancel').click(); }
  });
  const roomButton = document.querySelector('#open-writing-room');
  const viewPicker = document.querySelector('#writer-view');
  const grid = document.querySelector('#writer-grid');
  async function openRoom() {
    if (!canChangeDraft()) return;
    const generation = sessionGeneration;
    const id = draftGeneration;
    try {
      const { openWritingRoom } = await import('./writing-room.js?v=4');
      if (generation !== sessionGeneration || id !== draftGeneration || !canChangeDraft()) return;
      closeRoom = openWritingRoom({
        fields: { ...fields, topics: fields.tags }, status, initialDirty: unsavedChanges,
        savedLabel: 'Saved in this browser', safeImageUrl, queuedPictures, publishedImage,
        async uploadImage(file, check, progress) {
          const result = await uploadPicture({ file, progress, responsive: false, plan: image => check(image.src) });
          return result?.attributes.src;
        },
        save() {
          if (!canChangeDraft() || !saveDraft()) throw new Error(status.textContent);
          return cloud?.flush();
        },
        onClose(next) {
          closeRoom = null;
          renderPreview();
          if (next) {
            if (grid.dataset.view === 'preview') grid.dataset.view = viewPicker.value = 'write';
            document.querySelector('#writer-details').open = true;
            runPublishChecks();
            document.querySelector('#publish-checks').scrollIntoView({block:'center'});
          }
        }
      });
    } catch {
      setStatus('The full-screen editor could not load. You can keep writing in Markdown below.', true);
    }
  }
  roomButton.addEventListener('click', openRoom);
  viewPicker.addEventListener('change', event => {
    if (!canChangeDraft()) return;
    if (event.target.value === 'fullscreen') {
      viewPicker.value = grid.dataset.view;
      openRoom();
    } else grid.dataset.view = event.target.value;
  });
  form.addEventListener('invalid', event => {
    const drawer = event.target.closest('details');
    if (drawer) drawer.open = true;
  }, true);

  function escapeMarkdownText(value) {
    return String(value).trim().replace(/[\r\n]+/g, ' ').replace(/[\\`*_\[\]<>]/g, '\\$&');
  }

  document.querySelector('#citation-cancel').addEventListener('click', () => { document.querySelector('#academic-tools').hidden = true; fields.body.focus(); });
  document.querySelector('#citation-insert').addEventListener('click', () => {
    if (!canChangeDraft()) return;
    const title = document.querySelector('#citation-title').value.trim();
    const rawUrl = document.querySelector('#citation-url').value.trim();
    const author = document.querySelector('#citation-author').value.trim();
    const year = document.querySelector('#citation-year').value.trim();
    const url = safeImageUrl(rawUrl);
    if (!title || !url || !/^https:\/\//i.test(url)) { document.querySelector('#citation-status').textContent = 'Add the source title and its HTTPS web address.'; return; }
    const reference = [escapeMarkdownText(author), year ? `(${escapeMarkdownText(year)})` : '', `[${markdownLabel(title)}](${url})`].filter(Boolean).join('. ');
    if (citationKind === 'footnote') {
      let number = 1; while (fields.body.value.includes(`[^source-${number}]`)) number++;
      const id = `source-${number}`;
      const old = fields.body.value;
      const { start, end } = editorSelection;
      editBody(`${old.slice(0, start)}${old.slice(start, end)}[^${id}]${old.slice(end).trimEnd()}\n\n[^${id}]: ${reference}\n`, 0, old.length);
    } else {
      const old = fields.body.value.trimEnd();
      const heading = /^#{2,3}\s+References\s*$/im.test(old) ? '' : '\n\n## References';
      editBody(`${heading}\n\n- ${reference}\n`, fields.body.value.length, fields.body.value.length);
    }
    document.querySelector('#academic-tools').hidden = true;
  });
  document.querySelector('#academic-tools').addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input')) { event.preventDefault(); document.querySelector('#citation-insert').click(); }
    if (event.key === 'Escape') { event.preventDefault(); document.querySelector('#citation-cancel').click(); }
  });
  document.querySelector('#insert-internal-link').addEventListener('click', () => {
    if (!canChangeDraft()) return;
    const select = document.querySelector('#internal-link-select');
    const url = select.value;
    if (!url || /[\\\u0000-\u001f]/.test(url) || url.startsWith('//')) return;
    if (!url.startsWith('/') && ![portfolio,journal].some(host => url.startsWith(host + '/'))) return;
    const label = fields.body.value.slice(editorSelection.start, editorSelection.end) || select.selectedOptions[0]?.textContent || 'Read more';
    if (editBody(`[${markdownLabel(label)}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})`)) document.querySelector('#internal-link-panel').hidden = true;
  });
  document.querySelector('#cancel-internal-link').addEventListener('click', () => { document.querySelector('#internal-link-panel').hidden = true; fields.body.focus(); });

  // Verify the entire plan before the first public write. Both editing
  // views insert the result only after every file is confirmed by GitHub.
  async function uploadPicture({ file, optimize = true, responsive = true, plan, progress }) {
    if (!canChangeDraft() || !desk) throw new GitHubError('Sign in again to upload an image.');
    const originalBody = fields.body.value;
    const generation = sessionGeneration;
    const draftVersion = draftGeneration;
    const draftId = draftLibrary.activeId;
    const controller = new AbortController();
    uploadController = controller;
    uploadBusy = true;
    updateEditorControls();
    progress(optimize ? 'Preparing your picture…' : 'Checking your picture…');
    const timeout = setTimeout(() => controller.abort(), 90000);
    let queuedCount = 0;
    const currentSession = () => {
      if (generation !== sessionGeneration || draftVersion !== draftGeneration || draftId !== draftLibrary.activeId || !authenticated) return false;
      if (controller.signal.aborted) throw new GitHubError('The upload timed out.');
      return true;
    };
    try {
      const prepared = await media.prepare(file, { signal: controller.signal, optimize, responsive });
      if (!currentSession()) return;
      const folder = todayInPakistan().slice(0, 7).replace('-', '/');
      const basePath = `source-assets/blog/${folder}/${crypto.randomUUID()}`;
      const uploads = prepared.files.map(item => {
        const path = `${basePath}${item.suffix}.${item.extension}`;
        return { ...item, path, url: `/${path}` };
      });
      const attributes = media.attributes(uploads);
      plan(attributes, uploads);
      for (let index = 0; index < uploads.length; index++) {
        if (!currentSession()) return;
        const image = uploads[index];
        const chunks = [];
        for (let offset = 0; offset < image.bytes.length; offset += 8192) chunks.push(String.fromCharCode(...image.bytes.subarray(offset, offset + 8192)));
        progress(uploads.length > 1 ? `Queuing picture size ${index + 1} of ${uploads.length}…` : 'Queuing picture…');
        await access.stagePicture(desk,image.path,btoa(chunks.join('')));
        if (!currentSession()) return;
        queuedPictures.set(image.url,URL.createObjectURL(new Blob([image.bytes],{type:image.mime})));
        queuedCount++;
      }
      if (!currentSession()) return;
      if (fields.body.value !== originalBody) throw new GitHubError('The article changed during the upload. Choose its insertion point again.');
      return { attributes, uploads, prepared };
    } catch (error) {
      if (generation !== sessionGeneration || draftVersion !== draftGeneration || draftId !== draftLibrary.activeId) return;
      const partial = queuedCount ? ' Some picture sizes are already queued. Check the dashboard before retrying.' : '';
      const message = controller.signal.aborted ? 'The upload timed out.' : error instanceof Error ? error.message : 'The picture could not be prepared or uploaded.';
      throw new GitHubError(`${message}${partial}`);
    } finally {
      clearTimeout(timeout);
      if (uploadController === controller) {
        uploadController = null;
        uploadBusy = false;
        updateEditorControls();
      }
    }
  }

  document.querySelector('#upload-image').addEventListener('click', async () => {
    if (!canChangeDraft() || !desk) return;
    const notice = document.querySelector('#upload-status');
    const fileInput = document.querySelector('#article-image-file');
    const file = fileInput.files[0];
    const description = document.querySelector('#upload-alt').value.trim();
    const caption = document.querySelector('#upload-caption').value.trim();
    const credit = document.querySelector('#upload-credit').value.trim();
    const optimize = document.querySelector('#optimize-image').checked;
    const placement = document.querySelector('#image-placement').value;
    const selection = { ...editorSelection };
    const originalBody = fields.body.value;
    const fail = message => { notice.className = 'media-status is-error'; notice.textContent = message; };
    if (!file || !description) { fail('Choose a picture and add its description first.'); return; }
    if (!file.size || file.size > 3 * 1024 * 1024) { fail('Choose a picture up to 3 MB.'); return; }
    notice.className = 'media-status';
    let imageMarkdown;
    try {
      const result = await uploadPicture({
        file, optimize,
        progress: text => { notice.textContent = text; },
        plan(attributes, uploads) {
          const imageAttributes = [`width="${attributes.width}"`, `height="${attributes.height}"`];
          if (uploads.length > 1) imageAttributes.push(`srcset="${attributes.srcset}"`, `sizes="${attributes.sizes}"`);
          const captionText = [caption, credit ? `Credit: ${credit}` : ''].filter(Boolean).join(' — ');
          const captionMarkdown = captionText ? `\n\n*${captionText.replace(/\r?\n/g, ' ').replace(/[\\*_`\[\]<>]/g, '\\$&')}*` : '';
          // kramdown requires inline IAL here; a new line would attach attrs to <p>.
          imageMarkdown = `\n\n![${markdownLabel(description)}](${attributes.src}){: ${imageAttributes.join(' ')} }${captionMarkdown}\n\n`;
          if (placement !== 'cover' && originalBody.length - (selection.end - selection.start) + imageMarkdown.length > fields.body.maxLength) throw new GitHubError('The article has reached the editor’s length limit. Shorten it before uploading a picture.');
        }
      });
      if (!result) return;
      const { attributes, uploads, prepared } = result;
      if (placement === 'cover') {
        fields.cover_image.value = attributes.src;
        fields.cover_alt.value = description;
        fields.cover_caption.value = caption;
        fields.cover_credit.value = credit;
        fields.cover_width.value = String(attributes.width);
        fields.cover_height.value = String(attributes.height);
        fields.cover_srcset.value = uploads.length > 1 ? attributes.srcset : '';
        fields.cover_sizes.value = uploads.length > 1 ? '(max-width: 920px) calc(100vw - 40px), 880px' : '';
        fields.cover_image.closest('details').open = true;
        fields.cover_image.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (!editBody(imageMarkdown, selection.start, selection.end)) throw new GitHubError('The pictures were queued. Insert them again from the dashboard after publication.');
      fileInput.value = '';
      notice.className = 'media-status is-success';
      const savings = prepared.compressed && prepared.originalBytes > prepared.outputBytes ? Math.round((1 - prepared.outputBytes / prepared.originalBytes) * 100) : 0;
      const detail = prepared.animated ? ' Animation was preserved.' : uploads.length > 1 ? ` ${uploads.length} responsive sizes were created.` : '';
      notice.textContent = `Picture queued for publication.${detail}${savings ? ` The main picture is ${savings}% smaller.` : ''} GitHub Pages will make it available after deployment finishes.`;
    } catch (error) { fail(error.message); }
  });

  // Keep the original library and its snapshots. The contributor desk checks
  // field lengths and will only submit the private copy on explicit request.
  copySubmission.addEventListener('click', async () => {
    if (!canChangeDraft() || !desk || desk.user.owner || currentSource) return;
    if (!hasWriting()) {
      setPublishMessage('Open a saved draft or add some text before copying.',true);
      return;
    }
    if (!confirm('Copy the title, summary, tags and article text to a private contributor draft? Check pictures there before submitting. Your original and its settings will stay here.')) return;
    const session = desk;
    const {title,summary,tags,body} = draftValues();
    setPublishingBusy(true);
    try {
      if (!saveDraft()) throw new Error('Save a local backup before copying this draft.');
      await cloud.flush();
      const saved = await session.authorView().prepare({kind:'post'}, {title,summary,topics:tags,body}, false);
      if (desk === session) location.assign('/contribute/#item-' + saved.id);
    } catch (error) {
      if (desk === session) setPublishMessage(error.message,true);
    } finally { if (desk === session) setPublishingBusy(false); }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!authenticated || !desk) { setSignInStatus('Sign in as the administrator before publishing.', true); return; }
    if (!canEdit(currentSource?.path)) {
      setPublishMessage('Your work needs another editor. Use your contributor drafts to submit for review.',true);
      return;
    }
    if (!canChangeDraft() || publishedCurrentDraft || !validate()) return;
    if (runPublishChecks().some(check => check.severity === 'error')) { setPublishMessage('Resolve the issues marked Fix before publishing. Your draft is kept here.', true); document.querySelector('#publish-checks').scrollIntoView({ block: 'center' }); return; }
    if (currentSource && !substantiveChanges()) { setPublishMessage('This article has no changes to save. Its publication and updated dates have been kept.'); return; }
    saveDraft();
    const source = currentSource ? cleanSource(currentSource) : null;
    const modifiedAt = source ? new Date().toISOString() : '';
    let post;
    try { post = preparedPost(modifiedAt); } catch { setPublishMessage('This article’s metadata cannot be saved safely in this editor. Download your draft or edit the original file in GitHub.', true); return; }
    const postPath = source ? source.path : `_posts/${post.filename}`;
    if (!validPostPath(postPath)) { setPublishMessage('Choose a valid title, date, and article URL before publishing.', true); return; }
    setPublishingBusy(true);
    try {
      await access.enqueue(desk,'article',{path:postPath,sha:source?.sha || null,values:post.values});
      publishedCurrentDraft = true;
      queueNotice('Article queued. Reopen it from Published articles after deployment to make further updates.');
    } catch (error) { setPublishMessage(error.message,true); }
    finally { setPublishingBusy(false); }
  });

  form.addEventListener('input', event => {
    if (!canChangeDraft()) return;
    if (Object.values(fields).includes(event.target)) event.target.setCustomValidity('');
    else return;
    if (event.target === fields.cover_image || event.target === fields.cover_alt) {
      fields.cover_image.setCustomValidity('');
      fields.cover_alt.setCustomValidity('');
    }
    if (event.target === fields.cover_image && event.isTrusted) ['cover_width', 'cover_height', 'cover_srcset', 'cover_sizes'].forEach(key => { fields[key].value = ''; });
    if (!checkHint.isConnected) checkList.replaceChildren(checkHint);
    unsavedChanges = true;
    publishedCurrentDraft = false;
    publishButton.disabled = false;
    publishLabel.textContent = currentSource ? 'Update article' : 'Publish article';
    publishNotice.hidden = true;
    if (!document.querySelector('.writing-room[open]')) renderPreview();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveDraft, 400);
  });

  document.querySelector('#download-post').addEventListener('click', downloadPost);
  document.querySelector('#new-draft').addEventListener('click', () => {
    if (!canChangeDraft() || !safeToLeaveDraft()) return;
    if (draftLibrary.drafts.length >= 100) { setStatus('Your draft library is full. Download a backup and remove an unused draft first.', true); return; }
    const item = newDraftRecord(); draftLibrary.drafts.push(item); draftLibrary.activeId = item.id;
    pendingDraft = null; pendingDraftUnsaved = false; applyDraft(item); saveDraft();
    libraryPanel.open = false;
    fields.title.focus();
  });
  window.addEventListener('storage', event => {
    if (!authenticated || event.key !== storageKey) return;
    setStatus('The draft library changed in another tab. Keep this tab open and download your writing before switching drafts if both tabs edited the same article.', true);
  });

  window.addEventListener('pagehide', () => {
    if (authenticated && unsavedChanges) saveDraft();
  });
  window.addEventListener('beforeunload', event => {
    const unsavedWriting = authenticated && unsavedChanges && hasWriting() && !saveDraft();
    if (authenticated && (publishBusy || uploadBusy || deleteBusy || unsavedWriting || pendingDraftUnsaved)) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  function queueNotice(message) {
    setPublishMessage(message);
    const link = document.createElement('a');
    link.href = '/admin/#queue';
    link.textContent = 'Follow publishing progress';
    publishNotice.append(link);
    publishNotice.scrollIntoView({block:'center'});
  }

  async function openWriter(candidate) {
    if (!candidate.user.admin) { location.replace('/contribute/'); return; }
    if (!candidate.unified) { location.replace('/admin/'); return; }
    const requested = new URLSearchParams(location.search).get('article');
    if (!candidate.user.owner && !requested && location.hash !== '#drafts') {
      location.replace('/contribute/#new');
      return;
    }
    ({mayEditArticle} = await import('./account-model.js?v=3'));
    access = await import('./desk-access.js?v=4');
    const { DraftCloud } = await import('./draft-cloud.js');
    const library = new DraftCloud(candidate,(message,error=false)=>{
      syncStatus.textContent = message;
      syncStatus.classList.toggle('sync-error',error);
    });
    const generation = sessionGeneration;
    await library.restore(parseDraftBackup);
    if (generation !== sessionGeneration) { library.close(); return; }
    storageKey = library.key;
    if (candidate.user.owner && !localStorage.getItem(storageKey) && localStorage.getItem(ownerStorage)) {
      const previous = localStorage.getItem(ownerStorage);
      parseDraftBackup(previous);
      localStorage.setItem(storageKey,previous);
      library.schedule(previous);
    }
    const recovery = document.querySelector('#recovery-copy');
    if (localStorage.getItem(storageKey+'.conflict')) {
      recovery.hidden = false;
      recovery.onclick = () => downloadFile('draft-recovery.json',localStorage.getItem(storageKey+'.conflict'),'application/json');
    }
    desk = candidate;
    document.querySelector('#submission-hint').hidden = candidate.user.owner;
    document.querySelector('#new-draft').hidden = !candidate.user.owner;
    cloud = library;
    authenticated = true;
    libraryLoaded = pendingDraftUnsaved = false;
    draftLibrary = {version:2,activeId:'',drafts:[]};
    pendingDraft = null;
    seenDraftVersions.clear();
    deletedDraftIds.clear();
    signInView.hidden = true;
    workspace.hidden = false;
    form.inert = false;
    document.querySelector('#cloud-sync').onclick = () => { if (unsavedChanges) saveDraft(); cloud.flush(); };
    document.querySelector('.library-note').firstChild.textContent = 'Your drafts and snapshots sync to your private account. ';
    document.querySelector('[for="saved-drafts"]').textContent = 'My drafts';
    document.querySelector('#article-upload .field-hint').textContent = 'PNG, JPEG, GIF or WebP up to 3 MB. Images are queued for public release even if the article is still a draft.';
    document.querySelector('.publishing-hint').textContent = 'GitHub schedules a check every 10 minutes. Follow publication in the dashboard queue.';
    setPublishingBusy(false);
    restoreDraft();
    if (!library.revision && hasWriting()) saveDraft();
    if (location.hash === '#new') startNewArticle();
    libraryPanel.open = location.hash === '#drafts';
    const path = new URLSearchParams(location.search).get('article');
    if (path && validPostPath(path) && !canEdit(path)) {
      setPublishMessage('You can only edit other authors’ Perspectives articles.', true);
    } else if (path && validPostPath(path)) {
      libraryPanel.open = true;
      await refreshArticles();
      document.querySelector('#published-articles').value = path;
      await openPublishedArticle({ expectedPath:path });
    }
  }

  function startNewArticle() {
    if (!desk.user.owner) { location.replace('/contribute/#new'); return; }
    // A new draft is an action. Back from Drafts must restore this editor, not create another draft.
    history.replaceState(null, '', location.pathname + location.search);
    if (hasWriting()) document.querySelector('#new-draft').click();
  }

  // Keep the account menu's My drafts link and browser history in step with the library.
  libraryPanel.addEventListener('toggle', () => {
    if (authenticated && !libraryPanel.open && location.hash === '#drafts') location.replace('#editor');
  });
  window.addEventListener('hashchange', () => {
    if (!authenticated) return;
    if (location.hash === '#new') startNewArticle();
    libraryPanel.open = location.hash === '#drafts';
    if (['#drafts','#editor',''].includes(location.hash)) {
      const target = libraryPanel.open ? libraryPanel : workspace;
      target.scrollIntoView({block:'start'});
    }
  });
  document.addEventListener('visibilitychange',()=>{ if (document.hidden && cloud) cloud.flush(); });
  workspace.hidden = true;
  form.inert = true;
  setPublishingBusy(false);
  import('./account-session.js?v=7').then(({mountAccount}) => mountAccount({
    ready:openWriter, beforeSignOut, clear:clearWriter,
    canRefresh: () => !unsavedChanges && !cloud?.pending && !closeRoom && canChangeDraft()
  })).catch(()=>{
    document.documentElement.removeAttribute('data-account-pending');
    setSignInStatus('Could not load Google sign-in. Refresh and try again.',true);
  });
})();
