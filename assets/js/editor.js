import { publishedIndex } from './library-index.js?v=1';
import { writingLibrary } from './writing-library.js?v=2';
import { writingDetails } from './writing-details.js?v=1';
import { writingSteps } from './writing-steps.js?v=1';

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
  const fields = Object.fromEntries(['title', 'date', 'summary', 'domain', 'tags', 'body', 'cover_image', 'cover_alt', 'cover_caption', 'cover_credit', 'cover_width', 'cover_height', 'cover_srcset', 'cover_sizes', 'seo_title', 'seo_description', 'slug', 'toc', 'last_modified_at'].map(name => [name, form.elements.namedItem(name)]));
  const imageSource = src => queuedPictures.get(src) || publishedImage(src);
  const details = writingDetails({ fields, content, safeImageUrl, imageSource, uploadPicture, canChangeDraft });
  const domains = new Set(Array.from(fields.domain.options, option => option.value).filter(Boolean));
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
  let publishedCurrentDraft = false;
  let pendingDraft = null;
  let pendingDraftUnsaved = false;
  let draftLibrary = { version: 2, activeId: '', drafts: [] };
  let libraryLoaded = false;
  let currentSource = null;
  const publicPosts = publishedIndex();
  let articleEntries = null;
  let libraryBusy = false;
  let libraryController = null;
  let libraryGeneration = 0;
  let draftGeneration = 0;
  const seenDraftVersions = new Map();
  const libraryView = writingLibrary({
    state: () => ({
      activeId: draftLibrary.activeId,
      drafts: draftLibrary.drafts.filter(item => item.id !== draftLibrary.activeId || !blankDraft(item)),
      articles: articleEntries,
      publishedCount: [...publicPosts.keys()].filter(canEdit).length
    }),
    refresh: refreshArticles, cancelRead, editsFor, openArticle: openPublishedArticle,
    resume: resumeDraft, snapshot: saveVersion, copy: copyDraft, remove: removeDraft
  });
  const takenSlugs = new Set();
  function rememberLink(path, url) {
    takenSlugs.add(content.slugify(path.slice(18).replace(/\.[^.]+$/, '')));
    const ending = new URL(url).pathname.match(/^\/blogs\/([^/]+)\/?$/)?.[1];
    if (ending) {
      try { takenSlugs.add(content.slugify(decodeURIComponent(ending))); }
      catch { /* A legacy permalink can contain a literal percent sign. */ }
    }
  }
  for (const [path, post] of publicPosts) rememberLink(path, post.url);
  const pages = [
    { label: 'Write', panel: document.querySelector('#writer-compose') },
    { label: 'Details', panel: document.querySelector('#writer-details') },
    { label: 'Preview', panel: document.querySelector('#writer-preview') },
    { label: 'Publish', panel: document.querySelector('#publish-checks') }
  ];
  const flow = writingSteps({
    container: form,
    steps: pages,
    onStep(index) {
      if (index > 0) renderPreview();
      if (index === 3) {
        document.querySelector('#publish-title').textContent = fields.title.value.trim() || 'Untitled article';
        document.querySelector('#publish-meta').textContent = [
          fields.domain.value, document.querySelector('#preview-date').textContent, document.querySelector('#writing-stats').textContent
        ].filter(Boolean).join(' · ');
        runPublishChecks();
      }
    }
  });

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
    return ['title', 'summary', 'domain', 'tags', 'body', 'cover_image', 'cover_alt', 'seo_title', 'seo_description'].some(name => fields[name].value.trim());
  }

  function setStatus(message, warning = false) {
    status.textContent = message;
    status.classList.toggle('is-warning', warning);
    if (warning && !libraryPanel.hidden) libraryView.message(message, true);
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

  // Backups from before the selector stored the domain only in the Markdown header.
  function previousDomain(lines) {
    if (!lines.some(line => line.startsWith('domain:'))) return '';
    try { return content.parsePost(['---', ...lines, '---', ''].join('\n')).values.domain; }
    catch { return ''; }
  }

  function cleanSource(source) {
    if (!source || !validPostPath(source.path) || !validSha(source.sha) || !Array.isArray(source.frontmatterLines) || source.frontmatterLines.some(line => typeof line !== 'string') || source.frontmatterLines.join('\n').length > 100000) return null;
    const originalValues = cleanValues(source.originalValues);
    if (source.originalValues?.domain == null) originalValues.domain = previousDomain(source.frontmatterLines);
    return { path: source.path, sha: source.sha, frontmatterLines: [...source.frontmatterLines], originalValues, url: typeof source.url === 'string' && source.url.startsWith('/') && !source.url.startsWith('//') ? source.url : '' };
  }

  function activeDraft() {
    return draftLibrary.drafts.find(draft => draft.id === draftLibrary.activeId);
  }

  function newDraftRecord(values = {}) {
    return { id: crypto.randomUUID(), placeholder: !Object.keys(values).length, values: cleanValues(values), updatedAt: new Date().toISOString(), revisions: [], source: null, frontmatterLines: [] };
  }

  function parseDraftBackup(raw) {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!data || data.version !== 2 || !Array.isArray(data.drafts) || data.drafts.length > 100) throw new Error('This is not a supported draft backup.');
    return {
      version: 2,
      activeId: typeof data.activeId === 'string' ? data.activeId : '',
      drafts: data.drafts.map(item => {
        if (!item || typeof item.id !== 'string' || !/^[\w-]{1,80}$/.test(item.id) || !item.values) throw new Error('A draft in this backup is invalid.');
        const source = cleanSource(item.source);
        const frontmatterLines = Array.isArray(item.frontmatterLines) && item.frontmatterLines.every(line => typeof line === 'string') &&
          item.frontmatterLines.join('\n').length < 100000 ? item.frontmatterLines : [];
        const originalDomain = source?.originalValues.domain ?? previousDomain(frontmatterLines);
        const restore = values => cleanValues({domain: originalDomain, ...values});
        const revisions = Array.isArray(item.revisions) ? item.revisions.slice(-20)
          .filter(revision => revision && revision.values && Number.isFinite(Date.parse(revision.savedAt)))
          .map(revision => ({ savedAt: revision.savedAt, values: restore(revision.values) })) : [];
        return {
          id: item.id, placeholder: item.placeholder === true, values: restore(item.values), source, frontmatterLines, revisions,
          updatedAt: typeof item.updatedAt === 'string' && Number.isFinite(Date.parse(item.updatedAt)) ? item.updatedAt : new Date().toISOString()
        };
      })
    };
  }

  function loadDraftLibrary() {
    if (!authenticated || libraryLoaded) return;
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      draftLibrary = parseDraftBackup(raw);
      draftLibrary.drafts.forEach(item => seenDraftVersions.set(item.id, item.updatedAt));
    }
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
    libraryLoaded = true;
  }

  // Merge only the records this action changes. Other tabs can add, update or
  // remove unrelated drafts without this tab undoing those changes.
  function persistDraftLibrary({ items = [activeDraft()], activeId = draftLibrary.activeId, removeId } = {}) {
    const diskRaw = localStorage.getItem(storageKey);
    const disk = diskRaw ? parseDraftBackup(diskRaw) : { drafts: [] };
    const merged = new Map(disk.drafts.map(item => [item.id, item]));
    for (const id of [draftLibrary.activeId, activeId, removeId, ...items.map(item => item.id)]) {
      if (id && seenDraftVersions.has(id) && merged.get(id)?.updatedAt !== seenDraftVersions.get(id)) {
        throw new Error('Another tab changed this draft. Download your writing before reopening the saved version.');
      }
    }
    if (removeId) merged.delete(removeId);
    for (const item of items) merged.set(item.id, item);
    // A blank placeholder left by New draft should never fill a library slot.
    if (draftLibrary.activeId !== activeId && blankDraft(activeDraft())) merged.delete(draftLibrary.activeId);
    if (!merged.has(activeId)) throw new Error('This draft is no longer available. Reload to see your current library.');
    if (merged.size > 100) throw new Error('The draft library is full. Download a backup and remove drafts you no longer need.');
    const next = { version: 2, activeId, drafts: [...merged.values()] };
    const raw = JSON.stringify(next);
    localStorage.setItem(storageKey, raw);
    draftLibrary = next;
    seenDraftVersions.clear();
    draftLibrary.drafts.forEach(item => seenDraftVersions.set(item.id, item.updatedAt));
    // A failed sync marker must not leave the old form editing a new draft ID.
    try { cloud?.schedule(raw); }
    catch {
      syncStatus.textContent = 'Saved on this device. Sync failed. Download a backup before leaving.';
      syncStatus.classList.add('sync-error');
    }
  }

  function renderDraftLibrary() {
    libraryView.render();
    const mode = document.querySelector('#editor-mode');
    mode.replaceChildren(document.createTextNode(currentSource ? 'Editing a private copy. The published address stays fixed. ' : 'Unpublished draft'));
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
    currentSource = cleanSource(item.source);
    // Keep an existing selection visible even if the editorial list has changed.
    fields.domain.querySelector('[data-retired]')?.remove();
    if (values.domain && !domains.has(values.domain)) {
      const retired = new Option(values.domain + ' (retired)', values.domain);
      retired.dataset.retired = '';
      fields.domain.add(retired);
    }
    fields.domain.required = !currentSource || Boolean(currentSource.originalValues.domain);
    document.querySelector('#domain-optional').hidden = fields.domain.required;
    for (const [key, field] of Object.entries(fields)) {
      if (field.type === 'checkbox') field.checked = values[key];
      else field.value = values[key];
    }
    unsavedChanges = false;
    renderDraftLibrary();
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
      if (!blankDraft(item) && previous !== JSON.stringify(values) && (snapshot || !item.revisions.length || Date.now() - Date.parse(item.revisions.at(-1).savedAt) > 60000)) item.revisions.push({ savedAt: item.updatedAt, values: { ...item.values } });
      item.revisions = item.revisions.slice(-20);
      item.placeholder = false;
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

  window.addEventListener('beforeprint', () => renderPreview(true));
  function renderPreview(printing = false) {
    document.querySelector('#preview-title').textContent = fields.title.value.trim() || 'Your article title';
    const date = fields.date.value;
    const dateLabel = document.querySelector('#preview-date');
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00+05:00`) : null;
    dateLabel.textContent = parsedDate && Number.isFinite(parsedDate.getTime()) ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'long', year: 'numeric' }).format(parsedDate) : '';
    // Avoid parsing a long manuscript for every keystroke on the Write step.
    const summary = document.querySelector('#preview-summary');
    summary.textContent = flow.index === 0 && !printing ? fields.summary.value.trim()
      : content.articleSummary({ summary: fields.summary.value, body: fields.body.value });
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
      const src = imageSource(coverUrl);
      if (coverImage.getAttribute('src') !== src) coverImage.src = src;
      coverImage.alt = fields.cover_alt.value.trim();
    } else coverImage.removeAttribute('src');
    let caption = document.querySelector('#preview-cover-caption');
    if (!caption) { caption = document.createElement('figcaption'); caption.id = 'preview-cover-caption'; cover.append(caption); }
    caption.textContent = [fields.cover_caption.value.trim(), fields.cover_credit.value.trim() ? `Credit: ${fields.cover_credit.value.trim()}` : ''].filter(Boolean).join(' — ');
    caption.hidden = !caption.textContent;
    const indexed = publicPosts.get(currentSource?.path);
    const guest = indexed ? indexed.publication === 'Perspectives' : currentSource
      ? currentSource.frontmatterLines.some(line => /^author_(handle|credit):/.test(line))
      : desk && !desk.user.owner;
    const destination = document.querySelector('#article-destination');
    const publication = guest ? 'Perspectives' : 'My Writing';
    destination.textContent = desk && !canEdit(currentSource?.path) ? 'Private draft · Review required' : 'Publishing to ' + publication;
    document.querySelector('#preview-publication').textContent = [publication, fields.domain.value].filter(Boolean).join(' · ');
    const origin = guest ? journal : portfolio;
    const url = indexed?.url || origin + (currentSource?.url || articleUrl(null, [], draftValues()));
    details.render({ url, guest, locked: !!currentSource, summary: summary.textContent,
      review: !!desk && !canEdit(currentSource?.path), linkError: linkProblem() });
    const words = fields.body.value.trim() ? fields.body.value.trim().split(/\s+/).length : 0;
    document.querySelector('#writing-stats').textContent = `${words.toLocaleString()} words · ${words ? Math.max(1, Math.ceil(words / 200)) : 0} min read`;
    if (flow.index !== 2 && !printing) return;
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
      const headings = [...previewBody.querySelectorAll('h2, h3')].filter(item => !item.closest('.footnotes'));
      if (headings.length > 1) {
        const nav = document.createElement('nav'); nav.className = 'preview-toc'; nav.setAttribute('aria-label', 'Article contents');
        const heading = document.createElement('strong'); heading.textContent = 'In this article'; nav.append(heading);
        const links = document.createElement('ul');
        headings.forEach(item => { const li = document.createElement('li'); const link = document.createElement('a'); link.href = `#${item.id}`; link.textContent = item.textContent; li.append(link); links.append(li); });
        nav.append(links); previewBody.prepend(nav);
      }
    }
  }

  function domainProblem() {
    const name = fields.domain.value;
    if (!name) return fields.domain.required ? 'Choose a primary domain in Details.' : '';
    if (domains.has(name) || name === currentSource?.originalValues.domain) return '';
    return 'This domain has been retired. Choose a current domain in Details.';
  }

  function validate() {
    fields.date.max = currentSource ? currentSource.originalValues.date : todayInPakistan();
    fields.domain.setCustomValidity(domainProblem());
    fields.title.setCustomValidity(fields.title.value.trim() ? '' : 'Please give your article a title.');
    fields.body.setCustomValidity(fields.body.value.trim() ? '' : 'Please write your article before continuing.');
    if (details.pendingUpload) {
      flow.go(1, false);
      const button = document.querySelector('#cover-upload');
      details.reveal(button);
      button.focus();
      document.querySelector('#cover-status').textContent = 'Upload or cancel this image before publishing.';
      return false;
    }
    details.validate(linkProblem());
    // Reveal the relevant page and any collapsed settings before browser validation.
    const first = [...form.elements].find(field => field.willValidate && !field.validity.valid);
    if (!first) return true;
    flow.go(pages.findIndex(({ panel }) => panel.contains(first)), false);
    details.reveal(first);
    first.scrollIntoView({ block: 'center', behavior: 'instant' });
    first.reportValidity();
    return false;
  }

  function yamlString(value) {
    return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  }

  // Mirror the publisher’s normalization. Keep generated endings out of the
  // saved draft so changing the title keeps updating the link.
  function draftSlug({ slug, title }) {
    if (slug?.trim()) return content.slugify(slug);
    const base = content.slugify(title || 'your-article');
    let candidate = base;
    for (let i = 2; takenSlugs.has(candidate); i++) {
      const suffix = '-' + i;
      candidate = Array.from(base).slice(0, 80 - suffix.length).join('').replace(/-$/, '') + suffix;
    }
    return candidate;
  }

  function linkProblem() {
    if (currentSource || !fields.slug.value.trim()) return '';
    return takenSlugs.has(content.slugify(fields.slug.value)) ? 'This link is already in use. Choose another ending or use the article title.' : '';
  }

  function articleUrl(path, frontmatter = [], values = {}) {
    const explicit = frontmatter.find(line => /^permalink\s*:/.test(line));
    if (explicit) {
      let value = explicit.replace(/^permalink\s*:\s*/, '').trim();
      try { if (value.startsWith('"')) value = JSON.parse(value); else if (value.startsWith("'")) value = value.slice(1, -1).replace(/''/g, "'"); } catch { value = ''; }
      if (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !/[\\\u0000-\u001f]/.test(value)) return value;
    }
    const slug = path ? values.slug || path.slice(18).replace(/\.[^.]+$/, '') : draftSlug(values);
    return `/blogs/${slug}/`;
  }

  function preparedPost(lastModifiedAt) {
    const draft = draftValues();
    const slug = draftSlug(draft);
    draft.slug = currentSource ? currentSource.originalValues.slug || currentSource.path.split('/').at(-1).replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.(?:md|markdown)$/i, '') : slug;
    if (currentSource) draft.date = currentSource.originalValues.date;
    draft.summary = content.articleSummary(draft);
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
    const problem = domainProblem();
    const duplicate = linkProblem();
    if (duplicate) checks.push({ severity: 'error', message: duplicate });
    if (problem) checks.push({ severity: 'error', message: problem });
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
    const allowed = authenticated && canEdit(currentSource?.path);
    publishButton.hidden = !allowed;
    publishButton.disabled = busy || !allowed || publishedCurrentDraft;
    copySubmission.hidden = !authenticated || allowed || !!currentSource;
    copySubmission.disabled = busy || copySubmission.hidden;
    publishLabel.textContent = publishBusy ? 'Publishing…' : publishedCurrentDraft ? 'Queued' : 'Publish article';
    document.querySelector('#library-new').disabled = busy || !authenticated;
    document.querySelector('#library-list').inert = busy || !authenticated;
    document.querySelector('#library-backups').disabled = busy || !authenticated;
    document.querySelector('#cloud-sync').disabled = busy || !authenticated;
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
    return !unsavedChanges || saveDraft();
  }

  function articleDetails({ path, sha }) {
    const slug = path.slice(18).replace(/\.(?:md|markdown)$/i, '').replace(/[-_]/g, ' ');
    return {
      path, sha, html: /\.html$/i.test(path),
      history: githubBase + '/commits/main/' + path.split('/').map(encodeURIComponent).join('/'),
      ...(publicPosts.get(path) || {
        title: slug.charAt(0).toUpperCase() + slug.slice(1),
        date: path.slice(7, 17), url: publicArticle(path),
        publication: guestPaths.has(path) ? 'Perspectives' : 'My Writing'
      })
    };
  }

  function fillArticleChoices() {
    const internal = document.querySelector('#internal-link-select');
    internal.querySelectorAll('[data-remote]').forEach(option => option.remove());
    const existing = new Set([...internal.options].map(option => option.value));
    for (const item of articleEntries) {
      if (existing.has(item.url)) continue;
      const option = new Option(item.title, item.url);
      option.dataset.remote = 'true';
      internal.append(option);
      existing.add(item.url);
    }
  }

  function cancelRead() {
    libraryGeneration++;
    libraryController?.abort();
    libraryController = null;
    document.querySelector('#refresh-articles').disabled = false;
    if (libraryBusy) {
      libraryBusy = false;
      updateEditorControls();
    }
  }

  async function refreshArticles(requested) {
    if (!canChangeDraft()) return;
    cancelRead();
    const requestGeneration = libraryGeneration;
    const controller = new AbortController();
    libraryController = controller;
    document.querySelector('#refresh-articles').disabled = true;
    const notice = document.querySelector('#article-library-status');
    notice.textContent = 'Loading published articles…';
    notice.className = 'media-status';
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await readArticleFile(`/repos/${repository}/git/trees/main?recursive=1`, controller.signal);
      if (!response.ok) throw new GitHubError('Published articles could not be loaded. Choose Refresh articles to try again.', response.status);
      const tree = await responseJson(response);
      if (requestGeneration !== libraryGeneration) return;
      if (!Array.isArray(tree.tree) || tree.truncated) throw new GitHubError('GitHub returned an incomplete list. Choose Refresh articles to try again.');
      articleEntries = tree.tree.filter(item => item.type === 'blob' && validSha(item.sha) &&
        (validPostPath(item.path) || (publicPosts.has(item.path) && /\.html$/i.test(item.path))) && canEdit(item.path))
        .map(articleDetails).sort((a, b) => b.date.localeCompare(a.date));
      for (const item of articleEntries) rememberLink(item.path, item.url);
      renderPreview();
      fillArticleChoices();
      notice.textContent = '';
      libraryView.render();
      if (requested) openPublishedArticle(requested);
    } catch (error) {
      if (requestGeneration !== libraryGeneration) return;
      notice.className = 'media-status is-error';
      notice.textContent = error instanceof GitHubError ? error.message : 'Could not reach GitHub. Choose Refresh articles to try again. Your drafts are still available.';
    } finally {
      clearTimeout(timeout);
      if (libraryController === controller) cancelRead();
    }
  }

  function editsFor(article) {
    return draftLibrary.drafts.find(item => item.source?.path === article.path && item.source.sha === article.sha);
  }

  async function openPublishedArticle(path) {
    if (!canChangeDraft() || !safeToLeaveDraft()) return;
    const article = articleEntries?.find(item => item.path === path);
    const notice = document.querySelector('#article-library-status');
    if (!article || !validPostPath(path) || !canEdit(path)) {
      notice.textContent = 'This article is no longer available here. Refresh articles and try again.';
      return;
    }
    const edits = editsFor(article);
    if (edits) return resumeDraft(edits);
    cancelRead();
    const requestGeneration = libraryGeneration;
    const generation = sessionGeneration;
    const draftVersion = draftGeneration;
    const controller = new AbortController();
    libraryController = controller;
    libraryBusy = true;
    updateEditorControls();
    document.querySelector('#refresh-articles').disabled = true;
    const timeout = setTimeout(() => controller.abort(), 30000);
    notice.className = 'media-status';
    notice.textContent = 'Opening your article…';
    try {
      const response = await readArticleFile(`/repos/${repository}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=main`, controller.signal);
      if (!response.ok) throw new GitHubError('GitHub could not open this article. Refresh articles and try again.', response.status);
      const file = await responseJson(response);
      if (generation !== sessionGeneration || draftVersion !== draftGeneration || requestGeneration !== libraryGeneration) return;
      if (file.path !== path || !validSha(file.sha) || file.encoding !== 'base64' || typeof file.content !== 'string' || file.content.length > 1600000) throw new GitHubError('GitHub returned an unsupported article file. Edit it directly in GitHub instead.');
      if (file.sha !== article.sha) throw new GitHubError('This article changed since the list loaded. Refresh articles to open the latest version.');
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
      const existing = draftLibrary.drafts.find(item => item.source?.path === path &&
        JSON.stringify(item.values) === JSON.stringify(item.source.originalValues));
      const item = newDraftRecord(values);
      item.source = { path, sha: file.sha, frontmatterLines: parsed.frontmatterLines, originalValues: { ...values }, url: articleUrl(path, parsed.frontmatterLines, values) };
      if (existing) {
        item.id = existing.id;
        item.revisions = existing.revisions;
      }
      notice.textContent = '';
      if (!commitLibrary({ items: [item], activeId: item.id })) return;
      const internal = document.querySelector('#internal-link-select');
      const publishedUrl = publicArticle(path, item.source.url);
      if (![...internal.options].some(option => option.value === publishedUrl)) internal.append(new Option(values.title || path, publishedUrl));
      leaveLibrary(true);
      setStatus('Editing a private copy. Readers will see your changes after you update the article and it is published.');
    } catch (error) {
      if (generation !== sessionGeneration || requestGeneration !== libraryGeneration) return;
      notice.className = 'media-status is-error';
      notice.textContent = error instanceof GitHubError ? error.message : 'The article could not be read. Your current draft is unchanged.';
    } finally {
      clearTimeout(timeout);
      if (libraryController === controller) cancelRead();
    }
  }

  function downloadFile(filename, value, type) {
    const url = URL.createObjectURL(new Blob([value], { type }));
    const link = document.createElement('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // A fresh writing desk starts with a blank form, not a saved article.
  function blankDraft(item) {
    return item.placeholder && !item.source && !item.revisions.length && !item.frontmatterLines.length &&
      !Object.entries(item.values).some(([key, value]) => !['date', 'toc'].includes(key) && value.trim());
  }

  function libraryError(error) {
    libraryView.dialog.close();
    setStatus(error.message || 'The change could not be saved. Download a backup and try again.', true);
  }

  function commitLibrary(change) {
    try {
      const switched = change.activeId && (change.activeId !== draftLibrary.activeId ||
        change.items.some(item => item.id === change.activeId));
      persistDraftLibrary(change);
      if (switched) applyDraft(activeDraft());
      else libraryView.render();
      return true;
    } catch (error) {
      libraryError(error);
      return false;
    }
  }

  function openCopies(items) {
    if (!canChangeDraft() || !safeToLeaveDraft()) return;
    if (!commitLibrary({ items, activeId: items[0].id })) return;
    leaveLibrary(true);
    return true;
  }

  function newDraft() {
    if (!desk?.user.owner) return;
    openCopies([newDraftRecord()]);
  }

  function resumeDraft(item) {
    if (!canChangeDraft() || !safeToLeaveDraft()) return;
    const switched = item.id !== draftLibrary.activeId;
    if (switched && !commitLibrary({ items: [], activeId: item.id })) return;
    leaveLibrary(switched);
  }

  function copyDraft(values, label) {
    const suffix = ' (' + label + ')';
    const title = (values.title.trim() || 'Untitled').slice(0, fields.title.maxLength - suffix.length) + suffix;
    openCopies([newDraftRecord({ ...values, title, date: todayInPakistan(), slug: '', last_modified_at: '' })]);
  }

  function removeDraft(item) {
    if (!canChangeDraft() || !safeToLeaveDraft()) return;
    const remaining = draftLibrary.drafts.filter(draft => draft.id !== item.id);
    const next = remaining.find(draft => draft.id === draftLibrary.activeId) || remaining[0] || newDraftRecord();
    const items = remaining.length ? [] : [next];
    if (!commitLibrary({ removeId: item.id, items, activeId: next.id })) return;
    libraryView.dialog.close();
    libraryView.message('Draft deleted. Published articles are unchanged.');
    document.querySelector('#library-search').focus();
  }

  function saveVersion(item) {
    if (!canChangeDraft() || !safeToLeaveDraft()) return;
    const savedAt = new Date(Math.max(Date.now(), Date.parse(item.updatedAt) + 1)).toISOString();
    const version = { savedAt, values: { ...item.values } };
    const updated = { ...item, updatedAt: savedAt, revisions: [...item.revisions, version].slice(-20) };
    if (commitLibrary({ items: [updated] })) return updated;
  }

  document.querySelector('#run-checks').addEventListener('click', () => { if (canChangeDraft()) runPublishChecks(); });
  document.querySelector('#export-drafts').addEventListener('click', () => {
    if (!canChangeDraft()) return;
    if (unsavedChanges) saveDraft();
    downloadFile(`ilyas-drafts-${todayInPakistan()}.json`, JSON.stringify(draftLibrary, null, 2), 'application/json');
  });
  let importGeneration = 0;
  libraryView.dialog.addEventListener('close', () => { importGeneration++; });
  document.querySelector('#import-post').addEventListener('change', async event => {
    if (!canChangeDraft() || !safeToLeaveDraft()) return;
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    const backupFile = /\.json$/i.test(file.name);
    const generation = sessionGeneration;
    const draftVersion = draftGeneration;
    const sequence = ++importGeneration;
    const current = () => sequence === importGeneration && generation === sessionGeneration &&
      draftVersion === draftGeneration && libraryView.dialog.open;
    try {
      if (file.size > (backupFile ? 20 : 1) * 1024 * 1024) throw new Error('Choose a Markdown file up to 1 MB or a JSON backup up to 20 MB.');
      const raw = await file.text();
      if (!current()) return;
      let items;
      if (backupFile) {
        const backup = parseDraftBackup(raw);
        items = backup.drafts.filter(item => !blankDraft(item)).map(item => ({ ...item, id: crypto.randomUUID(), updatedAt: new Date().toISOString() }));
      } else {
        const parsed = content.parsePost(raw);
        const item = newDraftRecord(parsed.values);
        item.frontmatterLines = parsed.frontmatterLines;
        items = [item];
      }
      if (!items.length) throw new Error('There are no drafts in this backup.');
      libraryView.reviewImport(file.name, items, () => {
        if (!current()) return;
        if (openCopies(items)) setStatus(`${items.length} ${items.length === 1 ? 'draft imported' : 'drafts imported'} as separate copies. Existing drafts were kept.`);
      });
    } catch (error) {
      if (!current()) return;
      libraryError(error instanceof SyntaxError ? new Error('Choose a valid Markdown article or JSON draft backup. Your existing drafts were kept.') : error);
    }
  });

  function resetEditorView() {
    clearTimeout(saveTimer);
    form.reset();
    fields.date.value = todayInPakistan();
    fields.date.max = todayInPakistan();
    fields.domain.setCustomValidity('');
    fields.title.setCustomValidity('');
    fields.body.setCustomValidity('');
    details.reset();
    editorSelection = { start: 0, end: 0 };
    showInsertPanel();
    document.querySelector('#insert-status').textContent = '';
    checkList.replaceChildren(checkHint);
    showExtraTools(false);
    for (const drawer of form.querySelectorAll('details')) drawer.open = false;
    flow.go(0, false);
    previewBody.replaceChildren();
    document.querySelector('#publish-title').textContent = '';
    document.querySelector('#publish-meta').textContent = '';
    unsavedChanges = false;
    publishedCurrentDraft = false;
    pendingDeletion = null;
    deleteReturnTarget = null;
    document.querySelector('#delete-article-panel').hidden = true;
    document.querySelector('#delete-article-panel').removeAttribute('aria-busy');
    document.querySelector('#delete-published').setAttribute('aria-expanded', 'false');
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
    cancelRead();
    libraryView.hide({ reset: true });
    articleEntries = null;
    document.querySelector('#recovery-copy').hidden = true;
    document.querySelector('#recovery-copy').onclick = null;
    document.querySelectorAll('[data-draft-recovery]').forEach(button => button.remove());
    workspace.hidden = true;
    signInView.hidden = false;
    form.inert = true;
    authenticated = false;
    sessionGeneration++;
    uploadController?.abort();
    details.reset();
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
    document.querySelector('#delete-article-title').textContent = '';
    document.querySelector('#delete-article-path').textContent = '';
    document.querySelector('#delete-article-filename-hint').textContent = '';
    document.querySelector('#delete-article-status').textContent = '';
    document.querySelector('#delete-article-status').removeAttribute('data-state');
    updateEditorControls();
    if (!restoreFocus) return;
    if (returnTarget?.isConnected && !returnTarget.hidden && !returnTarget.disabled) returnTarget.focus();
    else if (currentSource) document.querySelector('#delete-published').focus();
    else fields.title.focus();
  }

  function openDeletePanel(origin) {
    if (!canChangeDraft() || !currentSource || !canEdit(currentSource.path)) return;
    const source = cleanSource(currentSource);
    if (!source) return;
    if (!saveDraft(true)) {
      const message = 'Your browser could not save the recovery draft. Download your writing before deleting the published article.';
      setPublishMessage(message, true);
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
  async function openRoom() {
    if (!canChangeDraft()) return;
    const generation = sessionGeneration;
    const id = draftGeneration;
    try {
      const { openWritingRoom } = await import('./writing-room.js?v=reliable-1');
      if (generation !== sessionGeneration || id !== draftGeneration || !canChangeDraft()) return;
      closeRoom = openWritingRoom({
        fields: { ...fields, topics: fields.tags }, status, syncStatus, initialDirty: unsavedChanges,
        searchPreview() {
          const title = fields.seo_title.value.trim() || fields.title.value.trim() || 'Your article title';
          const description = fields.seo_description.value.trim() || content.articleSummary(draftValues());
          const record = publicPosts.get(currentSource?.path);
          const guest = record ? record.publication === 'Perspectives' :
            currentSource ? currentSource.frontmatterLines.some(line => /^author_(handle|credit):/.test(line)) : !desk.user.owner;
          return { title, description, site: record?.url || (guest ? journal : portfolio) + (currentSource?.url || articleUrl(null,[],draftValues())) };
        },
        checkArticle: runPublishChecks,
        history: {
          list: () => activeDraft().revisions,
          save: () => safeToLeaveDraft() && saveVersion(activeDraft()),
          restore(values) {
            if (!safeToLeaveDraft()) return;
            closeRoom?.();
            closeRoom = null;
            copyDraft(values,'restored');
          }
        },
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
          if (next) flow.go(1);
          if (next === 'cover') {
            document.querySelector('#cover-settings').open = true;
            document.querySelector('#cover-settings summary').focus();
          }
        }
      });
    } catch {
      setStatus('The full-screen editor could not load. You can keep writing in Markdown below.', true);
    }
  }
  roomButton.addEventListener('click', openRoom);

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

  // Check the full-screen editor's insertion point before queuing the picture.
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
      plan?.(attributes, uploads);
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

  // Keep the original library and its snapshots. The contributor desk checks
  // field lengths and will only submit the private copy on explicit request.
  copySubmission.addEventListener('click', async () => {
    if (!canChangeDraft() || !desk || desk.user.owner || currentSource) return;
    if (!hasWriting()) {
      setPublishMessage('Open a saved draft or add some text before copying.',true);
      return;
    }
    if (!confirm('Copy the title, summary, domain, tags and article text to a private contributor draft? Check pictures there before submitting. Your original and its settings will stay here.')) return;
    const session = desk;
    const {title,summary,domain,tags,body} = draftValues();
    setPublishingBusy(true);
    try {
      if (!saveDraft()) throw new Error('Save a local backup before copying this draft.');
      await cloud.flush();
      const saved = await session.authorView().prepare({kind:'post'}, {title,summary,domain,topics:tags,body}, false);
      if (desk === session) location.assign('/contribute/#item-' + saved.id);
    } catch (error) {
      if (desk === session) setPublishMessage(error.message,true);
    } finally { if (desk === session) setPublishingBusy(false); }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (flow.index !== pages.length - 1 || event.submitter !== publishButton) return;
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
  document.querySelector('#new-draft').addEventListener('click', newDraft);
  document.querySelector('#library-new').addEventListener('click', newDraft);
  document.querySelector('#library-back').addEventListener('click', () => leaveLibrary());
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
    ({mayEditArticle} = await import('./account-model.js?v=guided-1'));
    access = await import('./desk-access.js?v=profiles-2');
    const { DraftCloud, recoveryKeys } = await import('./draft-cloud.js?v=drafts-1');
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
    const copies = recoveryKeys(localStorage,storageKey);
    copies.forEach((key,index) => {
      const button = index ? document.createElement('button') : recovery;
      if (index) {
        button.type = 'button';
        button.className = recovery.className;
        button.dataset.draftRecovery = '';
        document.querySelector('#export-drafts').before(button);
      }
      const number = copies.length > 1 ? index+1 : '';
      button.hidden = false;
      button.textContent = 'Download recovery copy' + (number ? ' ' + number : '');
      button.onclick = () => downloadFile('draft-recovery' + (number ? '-'+number : '') + '.json',localStorage.getItem(key),'application/json');
    });
    desk = candidate;
    document.querySelector('#submission-hint').hidden = candidate.user.owner;
    document.querySelector('#new-draft').hidden = !candidate.user.owner;
    document.querySelector('#library-new').hidden = !candidate.user.owner;
    cloud = library;
    authenticated = true;
    libraryLoaded = pendingDraftUnsaved = false;
    draftLibrary = {version:2,activeId:'',drafts:[]};
    pendingDraft = null;
    seenDraftVersions.clear();
    signInView.hidden = true;
    workspace.hidden = false;
    form.inert = false;
    document.querySelector('#cloud-sync').onclick = () => { if (unsavedChanges) saveDraft(); cloud.flush(); };
    document.querySelector('.publishing-hint').textContent = 'GitHub schedules a check every 10 minutes. Follow publication in the dashboard queue.';
    setPublishingBusy(false);
    restoreDraft();
    if (!library.revision && hasWriting() && !seenDraftVersions.has(draftLibrary.activeId)) saveDraft();
    if (location.hash === '#drafts' || location.hash === '#new') {
      routeWriter();
    } else if (requested && validPostPath(requested)) {
      if (!canEdit(requested)) {
        setPublishMessage('You can only edit other authors’ Perspectives articles.', true);
        return;
      }
      history.replaceState(null, '', location.pathname + '#drafts');
      libraryView.show();
      libraryView.selectTab(true, requested);
    }
  }

  function leaveLibrary(switched = false) {
    cancelRead();
    if (location.hash === '#drafts') history.replaceState(null, '', location.pathname);
    libraryView.hide({ switched });
    if (switched) fields.title.focus({ preventScroll: true });
  }

  // Account links and browser history use the same in-page view as Library.
  function routeWriter() {
    if (!authenticated) return;
    if (location.hash === '#drafts') {
      if (!canChangeDraft() || !safeToLeaveDraft()) {
        history.replaceState(null, '', location.pathname);
        return;
      }
      libraryView.show();
    } else {
      leaveLibrary();
      if (location.hash !== '#new') return;
      if (!desk.user.owner) { location.replace('/contribute/#new'); return; }
      history.replaceState(null, '', location.pathname);
      if (hasWriting()) newDraft();
    }
  }
  window.addEventListener('hashchange', routeWriter);
  document.addEventListener('visibilitychange',()=>{ if (document.hidden && cloud) cloud.flush(); });
  window.addEventListener('online',()=>{ if (cloud?.pending) cloud.flush(); });
  workspace.hidden = true;
  form.inert = true;
  setPublishingBusy(false);
  import('./account-session.js?v=reliable-1').then(({mountAccount}) => mountAccount({
    ready:openWriter, beforeSignOut, clear:clearWriter,
    canRefresh: () => !unsavedChanges && !cloud?.pending && !cloud?.running && !closeRoom && canChangeDraft()
  })).catch(()=>{
    document.documentElement.removeAttribute('data-account-pending');
    setSignInStatus('Could not load Google sign-in. Refresh and try again.',true);
  });
})();
