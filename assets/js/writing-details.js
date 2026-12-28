// The form remains the source of truth for autosave, export and publication.
// Files stay in this tab until the writer explicitly confirms a public upload.
export function writingDetails({ fields, content, safeImageUrl, imageSource, uploadPicture, canChangeDraft }) {
  const byId = id => document.getElementById(id);
  const changed = field => field.dispatchEvent(new Event('input', { bubbles: true }));
  const toggle = (button, open) => {
    byId(button.getAttribute('aria-controls')).hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  function error(field, id, message) {
    field.setCustomValidity(message);
    if (message) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
    byId(id).textContent = message;
  }

  const file = byId('cover-file');
  const drop = byId('cover-drop');
  const preview = byId('cover-preview');
  const choices = byId('cover-choices');
  const status = byId('cover-status');
  const attributes = ['width', 'height', 'srcset', 'sizes'];
  let pending = null;
  let mode = '';
  let previous = null;
  let displayedSrc = null;

  function report(message, failure = false) {
    status.textContent = message;
    status.classList.toggle('is-error', failure);
  }

  function discardFile() {
    if (pending) URL.revokeObjectURL(pending.url);
    pending = null;
    file.value = '';
  }

  function renderCover() {
    const raw = fields.cover_image.value.trim();
    const src = safeImageUrl(raw);
    displayedSrc = src;
    const invalid = raw && !src;
    const link = mode === 'link' || !!invalid;
    const showPicker = !pending && (!src || !!mode);
    const photo = pending?.url || (src && imageSource(src));
    byId('cover-state').textContent = pending ? 'Confirm upload' : invalid ? 'Check link' : src ? 'View cover' : '+ Add cover';
    byId('cover-picker').hidden = !showPicker;
    drop.hidden = link;
    byId('cover-cancel').hidden = !previous && !link;
    byId('cover-article').hidden = link || !fields.body.value.includes('![');
    byId('cover-link').textContent = link ? 'Done' : 'Paste image link';
    toggle(byId('cover-article'), mode === 'article');
    toggle(byId('cover-link'), link);
    byId('cover-photo').hidden = !photo || (showPicker && !link);
    byId('cover-confirm').hidden = !pending;
    byId('cover-actions').hidden = !!pending;
    byId('cover-replace').hidden = showPicker;
    byId('cover-info').hidden = !src || !!pending || (showPicker && !link);
    fields.cover_alt.required = !!src;
    if (preview.getAttribute('src') !== photo) {
      preview.hidden = false;
      byId('cover-unavailable').hidden = true;
      if (photo) preview.src = photo;
      else preview.removeAttribute('src');
    }
    preview.alt = pending ? 'Selected cover' : fields.cover_alt.value;
  }
  preview.addEventListener('error', () => {
    if (!preview.hasAttribute('src')) return;
    preview.hidden = true;
    byId('cover-unavailable').hidden = false;
  });

  function selectCover(image = {}) {
    discardFile();
    previous = null;
    mode = '';
    choices.replaceChildren();
    fields.cover_image.value = image.src || '';
    fields.cover_alt.value = (image.alt || '').slice(0, fields.cover_alt.maxLength);
    fields.cover_caption.value = fields.cover_credit.value = '';
    byId('cover-notes').open = false;
    for (const key of attributes) fields['cover_' + key].value = image[key] || '';
    changed(fields.cover_image);
    (image.src ? fields.cover_alt : drop).focus();
  }

  function cancelSelection() {
    discardFile();
    const editingLink = !byId('cover-address').hidden;
    mode = '';
    report('');
    if (previous) {
      for (const [name, value] of Object.entries(previous)) fields[name].value = value;
      previous = null;
      changed(fields.cover_image);
    } else if (editingLink) selectCover();
    else renderCover();
    (byId('cover-picker').hidden ? byId('cover-replace') : drop).focus();
  }
  byId('cover-cancel').addEventListener('click', cancelSelection);
  byId('cover-discard').addEventListener('click', cancelSelection);
  byId('cover-replace').addEventListener('click', () => {
    previous = Object.fromEntries(Object.entries(fields).filter(([key]) => key.startsWith('cover_'))
      .map(([key, field]) => [key, field.value]));
    mode = 'replace';
    report('');
    renderCover();
    drop.focus();
  });
  byId('cover-remove').addEventListener('click', () => {
    selectCover();
    report('Cover removed from this draft. Uploaded files stay online.');
  });
  byId('cover-link').addEventListener('click', () => {
    const opening = byId('cover-address').hidden;
    if (!opening && !checkAddress()) {
      fields.cover_image.focus();
      return;
    }
    if (!opening) previous = null;
    mode = opening ? 'link' : '';
    report('');
    renderCover();
    if (opening) {
      fields.cover_image.focus();
      fields.cover_image.select();
    } else (byId('cover-picker').hidden ? byId('cover-replace') : drop).focus();
  });
  fields.cover_image.addEventListener('input', event => {
    if (event.isTrusted && safeImageUrl(fields.cover_image.value) !== displayedSrc) {
      for (const key of attributes) fields['cover_' + key].value = '';
      fields.cover_alt.value = fields.cover_caption.value = fields.cover_credit.value = '';
      report('');
    }
    error(fields.cover_image, 'cover-error', '');
    error(fields.cover_alt, 'cover-alt-error', '');
  });
  fields.cover_alt.addEventListener('input', () => error(fields.cover_alt, 'cover-alt-error', ''));
  function checkAddress() {
    const raw = fields.cover_image.value.trim();
    const invalid = raw && !safeImageUrl(raw);
    error(fields.cover_image, 'cover-error', invalid ? 'Use an HTTPS image link or a site path starting with /.' : '');
    return !invalid;
  }
  fields.cover_image.addEventListener('blur', checkAddress);
  fields.body.addEventListener('input', () => {
    choices.replaceChildren();
    if (mode === 'article') {
      mode = previous ? 'replace' : '';
      report('');
    }
  });

  byId('cover-article').addEventListener('click', () => {
    mode = mode === 'article' ? '' : 'article';
    report('');
    choices.replaceChildren();
    renderCover();
    if (mode !== 'article') return;
    // Reuse the preview parser to skip examples in code blocks and keep safe image attributes.
    const body = document.createDocumentFragment();
    content.renderMarkdown(fields.body.value, body);
    const seen = new Set();
    for (const img of body.querySelectorAll('img')) {
      const src = safeImageUrl(img.getAttribute('src'));
      if (!src || seen.has(src) || src.length > fields.cover_image.maxLength) continue;
      seen.add(src);
      const option = document.createElement('button');
      option.type = 'button';
      const image = { src, alt: img.alt };
      for (const key of attributes) image[key] = img.getAttribute(key);
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
      img.src = imageSource(src);
      img.alt = '';
      option.append(img, image.alt || 'Image ' + seen.size);
      option.addEventListener('click', () => selectCover(image));
      choices.append(option);
    }
    if (!seen.size) report('Add an image to the article first or choose an image here.');
    else choices.firstElementChild.focus();
  });

  function chooseFile(selected) {
    if (!selected || !canChangeDraft()) return;
    if (!selected.size || selected.size > 3 * 1024 * 1024 || !/^image\/(jpeg|png|gif|webp)$/.test(selected.type)) {
      file.value = '';
      report('Choose a JPEG, PNG, WebP or GIF up to 3 MB.', true);
      return;
    }
    discardFile();
    pending = { file: selected, url: URL.createObjectURL(selected) };
    report('');
    renderCover();
    byId('cover-upload').focus();
  }
  drop.addEventListener('click', () => file.click());
  file.addEventListener('change', () => chooseFile(file.files[0]));
  drop.addEventListener('dragover', event => {
    event.preventDefault();
    drop.classList.add('dragging');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
  drop.addEventListener('drop', event => {
    event.preventDefault();
    drop.classList.remove('dragging');
    chooseFile(event.dataTransfer.files[0]);
  });
  byId('cover-upload').addEventListener('click', async () => {
    if (!pending || !canChangeDraft()) return;
    const selection = pending;
    try {
      const uploaded = await uploadPicture({ file: selection.file, progress: report });
      if (!uploaded || selection !== pending) return;
      selectCover(uploaded.attributes);
      report('Cover queued. It may take a few minutes to appear online.');
    } catch (err) {
      if (selection === pending) report(err.message, true);
    }
  });

  const customize = byId('search-customize');
  const edit = byId('link-edit');
  const address = byId('search-url');
  const linkStatus = byId('link-status');
  function showSearch(open) {
    toggle(customize, open);
    customize.textContent = open ? 'Hide search settings' : 'Customize search preview';
  }
  function showLink(open) {
    toggle(edit, open);
    edit.textContent = open ? 'Done' : 'Edit';
  }
  customize.addEventListener('click', () => {
    showSearch(byId('search-fields').hidden);
    if (!byId('search-fields').hidden) fields.seo_title.focus();
  });
  byId('search-reset').addEventListener('click', () => {
    fields.seo_title.value = fields.seo_description.value = '';
    changed(fields.seo_title);
    showSearch(false);
    customize.focus();
  });
  edit.addEventListener('click', () => {
    showLink(byId('link-fields').hidden);
    if (!byId('link-fields').hidden) fields.slug.select();
  });
  fields.slug.addEventListener('input', () => error(fields.slug, 'slug-error', ''));
  fields.slug.addEventListener('blur', () => {
    if (fields.slug.readOnly || !fields.slug.value) return;
    const slug = fields.slug.value.trim() ? content.slugify(fields.slug.value) : '';
    if (fields.slug.value === slug) return;
    fields.slug.value = slug;
    changed(fields.slug);
  });
  byId('link-reset').addEventListener('click', () => {
    fields.slug.value = '';
    changed(fields.slug);
    showLink(false);
    edit.focus();
  });
  byId('link-copy').addEventListener('click', async () => {
    const url = address.textContent;
    try {
      await navigator.clipboard.writeText(url);
      if (address.textContent === url) linkStatus.textContent = 'Link copied.';
    } catch {
      if (address.textContent !== url) return;
      const range = document.createRange();
      range.selectNodeContents(address);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      linkStatus.textContent = 'Link selected. Use your device’s Copy command.';
    }
  });

  function render({ url, guest, locked, summary, review, linkError }) {
    renderCover();
    if (url !== address.textContent) linkStatus.textContent = '';
    address.textContent = url;
    const title = fields.seo_title.value.trim();
    const description = fields.seo_description.value.trim();
    const custom = title || description || (!locked && fields.slug.value.trim());
    byId('search-state').textContent = custom ? 'Custom' : 'Automatic';
    byId('search-hint').textContent = custom ? 'Includes your changes' : 'Based on your article';
    byId('search-site').textContent = new URL(url).hostname;
    const brand = guest ? ' · Perspectives' : ' | ' + byId('seo-settings').querySelector('.search-preview').dataset.portfolioTitle;
    byId('search-title').textContent = (title || fields.title.value.trim() || 'Your article title') + brand;
    byId('search-description').textContent = description || summary || 'Your introduction or an excerpt will appear here.';
    fields.slug.placeholder = content.slugify(fields.title.value || 'your-article');
    edit.hidden = locked || review;
    byId('link-copy').hidden = review || !!linkError || (!locked && !fields.title.value.trim() && !fields.slug.value.trim());
    if (edit.hidden) showLink(false);
    byId('link-help').textContent = review ? 'This is a sample link. Your article gets its final link after review.'
      : locked ? 'Published links stay the same.' : linkError || 'This link will work once the article is published.';
    byId('link-help').classList.toggle('detail-error', !!linkError);
  }

  function validate(linkError) {
    const valid = checkAddress();
    error(fields.cover_alt, 'cover-alt-error', valid && fields.cover_image.value.trim() && !fields.cover_alt.value.trim() ? 'Please describe the cover image.' : '');
    error(fields.slug, 'slug-error', linkError);
  }

  function reveal(field) {
    if (field === fields.slug) showLink(true);
    if (field === fields.cover_alt || field === fields.cover_image) {
      mode = field === fields.cover_image ? 'link' : '';
      renderCover();
    }
    for (let parent = field.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS') parent.open = true;
    }
  }

  function reset() {
    discardFile();
    mode = '';
    previous = null;
    choices.replaceChildren();
    report('');
    linkStatus.textContent = '';
    showSearch(false);
    showLink(false);
    for (const [field, id] of [[fields.cover_image, 'cover-error'], [fields.cover_alt, 'cover-alt-error'], [fields.slug, 'slug-error']]) {
      error(field, id, '');
    }
  }
  return { render, reset, validate, reveal, get pendingUpload() { return !!pending; } };
}
