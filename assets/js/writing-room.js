import { createEditor, visualDocument } from './writing/engine.js?v=2';
import { addPicture, articleBody, articleLength, packPictures, safeLink } from './writing/markdown.js?v=2';

const icons = {
  image: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 17l5-5 4 4 4-6 5 7M11 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  pen: 'M5 19l3.2-.7L20 6.5a1.9 1.9 0 0 0 0-2.7l-.8-.8a1.9 1.9 0 0 0-2.7 0L4.7 14.8 4 19zM14 6l4 4M12 21h9',
  preview: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  details: 'M3 6h4m4 0h10M3 18h10m4 0h4M3 12h11m4 0h3M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm7 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm-1 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  save: 'M4 3h12l5 5v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM8 3v6h7V3M7 21v-8h10v8',
  undo: 'M8 5 3 10l5 5M3 10h11a6 6 0 0 1 6 6v2',
  redo: 'm16 5 5 5-5 5m5-5H10a6 6 0 0 0-6 6v2',
  bold: 'M6 4h7a4 4 0 0 1 0 8H6zm0 8h8a4 4 0 0 1 0 8H6z',
  italic: 'M10 4h9M5 20h9M15 4 9 20',
  link: 'M10 13a5 5 0 0 0 7 .2l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.2l-3 3a5 5 0 0 0 7 7l2-2',
  bullets: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  numbers: 'M10 6h11M10 12h11M10 18h11M3 4l2-1v6M3 9h4M3 15a2 2 0 1 1 3 2l-3 3h4',
  quote: 'M4 7h6v6c0 4-3 6-6 6l3-6H4zm10 0h6v6c0 4-3 6-6 6l3-6h-3z',
  divider: 'M3 12h18M7 6h10M7 18h10',
  code: 'M7 7 2 12l5 5M17 7l5 5-5 5M14 4l-4 16',
  clear: 'M4 5h14M11 5 7 19m8-5 6 6m-6 0 6-6',
  more: 'M4 12h.1m7.9 0h.1m7.9 0h.1',
  expand: 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
  source: 'M3 5h18v14H3zM6 15V9l3 3 3-3v6M17 9v6m-2-2 2 2 2-2',
  close: 'm6 6 12 12M6 18 18 6'
};
function icon(target, key = target.dataset.icon) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  for (const [attr, value] of Object.entries({ viewBox:'0 0 24 24', fill:'none', stroke:'currentColor',
    'stroke-linecap':'round', 'stroke-linejoin':'round', 'stroke-width':key === 'bold' ? 2.8 : key === 'more' ? 3.5 : 1.85, 'aria-hidden':'true' })) svg.setAttribute(attr, value);
  path.setAttribute('d', icons[key]);
  svg.append(path);
  target.prepend(svg);
}

function selection(source) {
  return { from:source.selectionStart, to:source.selectionEnd, text:source.value.slice(source.selectionStart, source.selectionEnd) };
}
function insert(source, {from, to}, text) {
  if (source.value.length - (to - from) + text.length > source.maxLength) return false;
  source.focus();
  source.setSelectionRange(from, to);
  // Keep replacements in the native textarea undo stack where supported.
  if (!document.execCommand('insertText', false, text)) {
    source.setRangeText(text, from, to, 'end');
    source.dispatchEvent(new Event('input'));
  }
  return true;
}
function formatSource(source, name) {
  source.focus();
  if (['undo','redo'].includes(name)) { document.execCommand(name); return true; }
  const range = selection(source);
  const wrap = { bold:'**', italic:'*', code:'`' }[name];
  if (wrap) {
    const value = range.text || 'text';
    if (!insert(source, range, wrap + value + wrap)) return false;
    source.setSelectionRange(range.from + wrap.length, range.from + wrap.length + value.length);
    return true;
  }
  if (name === 'divider') return insert(source, range, '\n\n---\n\n');
  if (name === 'clear') return insert(source, range, range.text.replace(/(\*\*|\*|`)(.+?)\1/g,'$2'));
  range.from = source.value.lastIndexOf('\n', range.from - 1) + 1;
  const end = source.value.indexOf('\n', range.to);
  range.to = end === -1 ? source.value.length : end;
  const text = source.value.slice(range.from, range.to).split('\n').map((line, i) => {
    const prefix = { heading:'## ', subheading:'### ', paragraph:'', quote:'> ', bullets:'- ', numbers:(i + 1) + '. ' }[name];
    return prefix + line.replace(/^(?:#{1,6}|>|[-*]|\d+\.)\s+/, '');
  }).join('\n');
  return insert(source, range, text);
}

// The two desks own authentication, storage, approval and publishing. This
// view only edits the current form and calls its existing save operation.
export function openWritingRoom({ fields, save, status, savedLabel, onClose, initialDirty,
  pictures, articlePicture, safeImageUrl, uploadImage, queuedPictures, publishedImage = src => src }) {
  if (document.querySelector('.writing-room[open]') || !fields.body.isConnected) return;
  const dialog = document.querySelector('#writing-room-template').content.firstElementChild.cloneNode(true);
  const find = selector => dialog.querySelector(selector);
  const action = id => find('[data-action="' + id + '"]');
  const title = find('.room-title'), source = find('.room-source'), mount = find('.room-document');
  const scroller = find('.room-scroller'), reader = find('.room-reader'), bar = find('.room-bar');
  const info = find('.room-state'), count = find('.room-count'), style = find('select');
  const details = find('.room-details'), more = find('.room-more'), link = find('.room-link');
  const imageForm = find('.room-image');
  const address = link.elements.href, label = link.elements.label;
  const small = matchMedia('(max-width: 740px)');
  const lifecycle = new AbortController();
  const listen = (el, type, fn) => el?.addEventListener(type, fn, {signal:lifecycle.signal});
  const admin = !!fields.date;
  let editor, raw = false, reading = false, saving = false, range, scroll = 0;
  let changed = initialDirty;
  let enteredFullScreen = false;
  const buttons = [...dialog.querySelectorAll('[data-command]')];
  for (const control of dialog.querySelectorAll('[data-icon]')) icon(control);
  const lists = [['bullets','Bullet list'],['numbers','Numbered list'],['quote','Quotation']].map(([name, text]) => {
    const item = document.createElement('button');
    item.title = text;
    item.dataset.command = name;
    item.setAttribute('aria-label', text);
    item.setAttribute('aria-pressed', 'false');
    icon(item, name);
    item.append(document.createTextNode(text));
    buttons.push(item);
    return item;
  });
  function layout() {
    const target = find(small.matches ? '[data-group=compact]' : '[data-group=lists]');
    for (const item of lists) {
      item.lastChild.nodeValue = small.matches ? item.title : '';
      target.append(item);
    }
  }
  function message(text, warning = false) {
    info.textContent = text;
    info.classList.toggle('is-warning', warning);
  }
  const warn = text => message(text, true);
  function size(input) {
    const previous = scroller.scrollTop;
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 'px';
    scroller.scrollTop = previous;
  }
  function viewport() {
    const vp = window.visualViewport;
    dialog.style.setProperty('--room-height', (vp?.height || innerHeight) + 'px');
    dialog.style.setProperty('--room-top', (vp?.offsetTop || 0) + 'px');
    if (!reading) { size(title); if (raw) size(source); }
  }
  function stats() {
    const body = fields.body.value;
    const words = body.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)?.length || 0;
    const left = fields.body.maxLength - articleLength(body, pictures);
    count.textContent = left < 1000 ? left + ' characters left' :
      words.toLocaleString() + (words === 1 ? ' word' : ' words') + ' · ' + Math.ceil(words / 200) + ' min read';
  }
  function sync(field, value) {
    if (field.value === value) return;
    field.value = value;
    field.dispatchEvent(new Event('input', {bubbles:true}));
    changed = true;
    message(admin ? 'Saving…' : 'Unsaved changes');
    if (field === fields.body) stats();
  }
  function focusBody() { raw ? source.focus() : editor.focus(); }
  function reflect(state) {
    style.value = state.block || 'paragraph';
    for (const button of buttons) {
      const name = button.dataset.command;
      if (name === 'undo' || name === 'redo') button.disabled = !raw && !state[name];
      else if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', String(!!state[name]));
    }
  }
  function setMode(markdown) {
    const doc = !markdown && visualDocument(fields.body.value, pictures);
    if (!markdown && !doc && raw) { warn('This draft uses advanced Markdown. Keep editing in source view to preserve it.'); return; }
    editor?.destroy();
    raw = !doc;
    source.hidden = !raw;
    mount.hidden = raw;
    action('source').querySelector('span').textContent = raw ? 'Visual editor' : 'Edit Markdown';
    if (raw) {
      source.value = fields.body.value;
      size(source);
      reflect({});
      if (!markdown) message('Markdown view preserves this draft’s advanced formatting.');
    } else {
      editor = createEditor(mount, doc, {
        pictures, previewImage, openImage,
        limit: fields.body.maxLength, change: value => sync(fields.body, value), update:reflect, link:openLink, warn
      });
    }
  }
  function closePanels() {
    imageForm.hidden = link.hidden = more.hidden = details.hidden = true;
    selectedFile = preparedImage = null;
    imageFile.value = '';
    showThumbnail(null);
    action('image').setAttribute('aria-expanded', 'false');
    action('more').setAttribute('aria-expanded', 'false');
    action('details').setAttribute('aria-expanded', 'false');
  }
  function togglePanel(panel, name) {
    const opening = panel.hidden;
    closePanels();
    if (opening) {
      panel.hidden = false;
      action(name).setAttribute('aria-expanded', 'true');
      panel.querySelector(name === 'details' ? 'textarea' : 'button').focus();
    }
  }
  function openLink() {
    closePanels();
    range = raw ? selection(source) : editor.selectedLink();
    address.value = range.href || '';
    label.value = range.text;
    action('unlink').hidden = !range.href;
    address.setCustomValidity('');
    link.hidden = false;
    (label.value ? address : label).focus();
  }
  function command(name) {
    closePanels();
    if (name === 'link') return openLink();
    if (raw) {
      if (!formatSource(source, name)) warn('Article limit reached.');
    } else editor.command(name);
  }
  function preview() {
    closePanels();
    let html;
    if (!admin && !reading) {
      try { html = articleBody(packPictures(fields.body.value, pictures)); }
      catch (error) { warn(error.message); return; }
    }
    reading = !reading;
    action('preview').querySelector('path').setAttribute('d', reading ? icons.pen : icons.preview);
    action('preview').setAttribute('aria-pressed', String(reading));
    action('preview').querySelector('span').textContent = reading ? 'Edit' : 'Preview';
    action('preview').setAttribute('aria-label', reading ? 'Edit article' : 'Preview');
    action('preview').title = reading ? 'Edit article' : 'Preview';
    if (reading) scroll = scroller.scrollTop;
    bar.hidden = reading;
    reader.hidden = !reading;
    title.hidden = reading;
    source.hidden = reading || !raw;
    mount.hidden = reading || raw;
    if (reading) {
      const heading = document.createElement('h1');
      heading.textContent = title.value || 'Untitled article';
      const summary = document.createElement('p');
      summary.className = 'room-description';
      summary.textContent = fields.summary.value;
      summary.hidden = !summary.textContent;
      const body = document.createElement('div');
      if (admin) {
        window.IlyasEditorContent.renderMarkdown(fields.body.value, body);
        for (const img of body.querySelectorAll('img')) {
          const url = localUploads.get(img.getAttribute('src'));
          if (url) img.src = url;
          else if (admin && img.hasAttribute('src')) img.src = publishedImage(img.getAttribute('src'));
        }
      } else body.innerHTML = html;
      if (!fields.body.value.trim()) body.textContent = 'Your article will appear here as you write.';
      for (const anchor of body.querySelectorAll('a')) { anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; }
      reader.replaceChildren(heading, summary, body);
      if (fields.domain) {
        const topics = document.createElement('p');
        topics.className = 'room-topics';
        topics.textContent = [fields.domain.value, ...fields.topics.value.split(',')].filter(Boolean).join(' · ');
        if (topics.textContent) heading.after(topics);
      }
      scroller.scrollTop = 0;
    } else {
      reader.replaceChildren();
      viewport();
      focusBody();
      scroller.scrollTop = scroll;
    }
  }
  async function persist() {
    if (saving) return;
    closePanels();
    const focused = document.activeElement;
    saving = true;
    for (const part of [scroller, bar, find('.room-header')]) part.inert = true;
    message('Saving…');
    try {
      await save();
      changed = false;
      message(savedLabel);
    } catch (error) { warn(error.message || 'Unable to save your draft. Try again.'); }
    finally {
      saving = false;
      for (const part of [scroller, bar, find('.room-header')]) part.inert = false;
      if (dialog.open && focused?.isConnected) focused.focus({preventScroll:true});
    }
  }
  const observer = new MutationObserver(() => {
    if (status.classList.contains('is-warning')) warn(status.textContent);
    else if (status.textContent.startsWith('Draft saved')) { changed = false; message(savedLabel); }
  });
  function finish(next = false, leaving = false) {
    if (!dialog.open || saving && !leaving) return;
    lifecycle.abort();
    observer.disconnect();
    editor?.destroy();
    dialog.close();
    dialog.remove();
    if (enteredFullScreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (!leaving) onClose?.(next, changed);
  }
  layout();
  document.body.append(dialog);
  dialog.showModal();
  if (status) observer.observe(status, { childList:true, characterData:true, subtree:true });
  title.maxLength = fields.title.maxLength;
  title.value = fields.title.value;
  source.maxLength = fields.body.maxLength;
  title.oninput = () => { size(title); sync(fields.title, title.value.replace(/\n/g, ' ')); };
  title.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); focusBody(); }
  };
  source.oninput = () => { size(source); sync(fields.body, source.value); };
  for (const input of details.querySelectorAll('[data-field]')) {
    const field = fields[input.dataset.field];
    if (!field) { input.parentNode.hidden = true; continue; }
    if (input.dataset.field === 'domain') {
      input.replaceChildren(...Array.from(field.options, option => option.cloneNode(true)));
      input.required = field.required;
    }
    input.value = field.value;
    if (field.maxLength > 0) input.maxLength = field.maxLength;
    input.readOnly = field.readOnly;
    if (field.max) input.max = field.max;
    input.oninput = () => sync(field, input.value);
  }
  // Reuse the desk controls so the dialog preserves unfinished tag entries.
  // Keep the named fields linked to their original form for in-room saves.
  if (!admin && fields.domain) {
    const group = fields.domain.closest('.article-topics');
    const form = fields.domain.form;
    const marker = document.createComment('Article topics');
    group.before(marker);
    for (const field of [fields.domain, fields.topics]) field.setAttribute('form', form.id);
    action('next').before(group);
    listen(group, 'input', () => {
      form.dispatchEvent(new Event('input'));
      changed = true;
      message('Unsaved changes');
    });
    lifecycle.signal.addEventListener('abort', () => marker.replaceWith(group));
  }
  action('next').textContent = 'Continue to details';
  find('.room-next-note').textContent = 'Review your article details on the writing desk.';
  for (const button of buttons) {
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => command(button.dataset.command);
  }
  style.onchange = () => command(style.value);
  action('details').onclick = () => {
    if (reading) preview();
    togglePanel(details, 'details');
  };
  action('close-details').onclick = () => { closePanels(); focusBody(); };
  action('more').onclick = () => togglePanel(more, 'more');
  action('save').onmousedown = event => event.preventDefault();
  action('save').onclick = persist;
  action('done').onclick = () => finish();
  action('next').onclick = () => finish(true);
  action('preview').onclick = preview;
  action('source').onclick = () => { closePanels(); setMode(!raw); focusBody(); };
  action('fullscreen').hidden = !document.fullscreenEnabled;
  action('fullscreen').onclick = async () => {
    closePanels();
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else { await document.documentElement.requestFullscreen(); enteredFullScreen = true; }
    } catch { warn('Your browser could not hide its controls. The editor still fills the window.'); }
  };
  listen(document, 'fullscreenchange', () => {
    action('fullscreen').querySelector('span').textContent = document.fullscreenElement ? 'Exit browser full screen' : 'Browser full screen';
  });
  const imageFile = imageForm.elements.picture, description = imageForm.elements.description;
  const imageUrl = imageForm.elements.url, thumbnail = find('.room-image-choice img');
  const imageStatus = find('.room-image-status'), submitImage = find('.room-image [type=submit]');
  const localUploads = new Map();
  const previewImage = src => admin ? localUploads.get(src) || queuedPictures?.get(src) || publishedImage(safeImageUrl(src)) : pictures.get(src);
  let originalImage, selectedFile, preparedImage, imageRange;
  if (admin) {
    imageUrl.parentNode.hidden = false;
    imageFile.accept += ',image/gif';
  }
  find('.room-image-note').textContent = queuedPictures ?
    'JPG, PNG, WebP or GIF up to 3 MB. Images are queued for public release even while the article is a draft.' : admin ?
    'JPG, PNG, WebP or GIF up to 3 MB. Uploading makes the file public on GitHub immediately, even while the article is a draft.' :
    'JPG, PNG or WebP up to 12 MB. A compressed copy stays with your article and becomes public only after approval.';

  function imageMessage(text, error = false) {
    imageStatus.textContent = text;
    imageStatus.classList.toggle('is-warning', error);
  }
  function showThumbnail(src) {
    thumbnail.hidden = !src;
    if (src) thumbnail.src = src;
    else thumbnail.removeAttribute('src');
  }
  function openImage() {
    closePanels();
    imageForm.reset();
    originalImage = raw ? null : editor.selectedImage();
    imageRange = raw ? selection(source) : null;
    selectedFile = preparedImage = null;
    description.value = originalImage?.alt || '';
    showThumbnail(originalImage && previewImage(originalImage.src));
    find('.room-image h2').textContent = originalImage ? 'Edit image' : 'Insert image';
    action('remove-image').hidden = !originalImage;
    submitImage.disabled = false;
    submitImage.textContent = originalImage ? 'Apply changes' : 'Insert image';
    imageMessage('');
    imageForm.hidden = false;
    imageForm.scrollTop = 0;
    action('image').setAttribute('aria-expanded', 'true');
    imageFile.focus({ preventScroll:true });
  }
  function cancelImage() {
    closePanels();
    focusBody();
  }
  action('image').onmousedown = event => event.preventDefault();
  action('image').onclick = () => imageForm.hidden ? openImage() : cancelImage();
  action('cancel-image').onclick = action('close-image').onclick = cancelImage;
  action('remove-image').onclick = () => {
    editor.removeImage();
    cancelImage();
  };
  imageUrl.oninput = () => {
    selectedFile = preparedImage = null;
    imageFile.value = '';
    showThumbnail(null);
    imageMessage('');
    submitImage.disabled = false;
    submitImage.textContent = 'Insert image';
  };
  imageFile.onchange = async () => {
    const file = imageFile.files[0];
    selectedFile = file;
    preparedImage = null;
    imageUrl.value = '';
    showThumbnail(null);
    submitImage.disabled = true;
    if (!file) { imageMessage('Choose an image.'); return; }
    imageMessage('Preparing preview…');
    try {
      let data;
      if (admin) {
        if (!imageFile.accept.split(',').includes(file.type) || !file.size || file.size > 3 * 1024 * 1024) {
          throw new Error('Choose a JPG, PNG, WebP or GIF up to 3 MB.');
        }
        data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Cannot read this file.'));
          reader.readAsDataURL(file);
        });
      } else {
        const replaced = pictures.get(originalImage?.src)?.length || 0;
        data = await articlePicture(file, fields.body.maxLength - articleLength(fields.body.value, pictures) + replaced - 320);
      }
      if (selectedFile !== file || !dialog.open) return;
      showThumbnail(data);
      await thumbnail.decode();
      if (selectedFile !== file || !dialog.open) return;
      preparedImage = data;
      imageMessage('');
      submitImage.textContent = admin ? 'Upload & insert' : 'Insert image';
      submitImage.disabled = false;
    } catch (error) {
      if (selectedFile !== file) return;
      showThumbnail(null);
      imageMessage(error.name === 'EncodingError' ? 'Cannot open this image. Choose another file.' : error.message, true);
    }
  };
  imageForm.onsubmit = async event => {
    event.preventDefault();
    if (saving || submitImage.disabled) return;
    const alt = description.value.trim();
    if (!alt) { imageMessage('Describe the picture first.', true); description.focus(); return; }
    const markup = src => '\n\n![' + alt.replace(/[\\\[\]*_]/g, '\\$&') + '](' + src + ')\n\n';
    const check = src => {
      if (!raw) return editor.checkImage({ src, alt });
      const next = source.value.slice(0, imageRange.from) + markup(src) + source.value.slice(imageRange.to);
      if (articleLength(next, pictures) > source.maxLength) throw new Error('Shorten the article before adding this image.');
    };
    let src = originalImage?.src;
    try {
      if (selectedFile && preparedImage) {
        if (admin) {
          saving = true;
          for (const part of [scroller, bar, find('.room-header')]) part.inert = true;
          src = await uploadImage(selectedFile, check, imageMessage);
          if (!src || !dialog.open) return;
          localUploads.set(src, preparedImage);
        } else src = addPicture(pictures, preparedImage);
      } else if (admin && imageUrl.value.trim()) {
        src = safeImageUrl(imageUrl.value);
        if (!src) throw new Error('Use an HTTPS image address or a site path beginning with /.');
      }
      if (!src) throw new Error('Choose an image first.');
      if (raw) {
        check(src);
        if (!insert(source, imageRange, markup(src))) throw new Error('Article limit reached.');
      } else editor.insertImage({ src, alt, title: originalImage?.title || null });
      closePanels();
    } catch (error) {
      imageMessage(error.message || 'The image could not be added. Try again.', true);
      imageStatus.scrollIntoView({block:'nearest'});
    } finally {
      saving = false;
      for (const part of [scroller, bar, find('.room-header')]) part.inert = false;
      if (dialog.open && imageForm.hidden) focusBody();
    }
  };
  action('cancel').onclick = () => { closePanels(); focusBody(); };
  action('unlink').onclick = () => { closePanels(); editor.applyLink(range, '', ''); };
  address.oninput = () => address.setCustomValidity('');
  link.onsubmit = event => {
    event.preventDefault();
    const url = address.value.trim(), text = label.value.trim() || url;
    if (!safeLink(url)) {
      address.setCustomValidity('Use https://, http://, a site path beginning with / or a #section.');
      address.reportValidity();
      return;
    }
    closePanels();
    if (raw) {
      const value = '[' + text.replace(/[\[\]]/g,'\\$&') + '](' + url.replaceAll('(', '%28').replaceAll(')', '%29') + ')';
      if (!insert(source, range, value)) warn('Article limit reached.');
    } else editor.applyLink(range, text, url);
  };
  dialog.onpointerdown = event => {
    if (saving) return;
    if (!event.target.closest('.room-float, [data-action="image"], [data-action="more"], [data-action="details"]')) closePanels();
  };
  dialog.oncancel = event => {
    event.preventDefault();
    if (saving) return;
    if (!imageForm.hidden || !link.hidden || !more.hidden || !details.hidden) { closePanels(); focusBody(); }
    else if (reading) preview();
    else finish();
  };
  dialog.onkeydown = event => {
    if (!event.ctrlKey && !event.metaKey) return;
    const key = event.key.toLowerCase();
    if (key === 's') { event.preventDefault(); persist(); return; }
    if (raw && event.target === source && ['b','i','k'].includes(key)) {
      event.preventDefault();
      command({b:'bold', i:'italic', k:'link'}[key]);
    }
  };
  listen(window, 'pagehide', () => finish(false, true));
  listen(window, 'resize', viewport);
  listen(window.visualViewport, 'resize', viewport);
  listen(window.visualViewport, 'scroll', viewport);
  listen(small, 'change', layout);
  message(changed ? 'Unsaved changes' : admin ? 'Local draft' : 'Private draft');
  try {
    setMode(false);
    stats();
    viewport();
    if (title.value) focusBody(); else title.focus();
  } catch (error) {
    finish(false, true);
    throw error;
  }
  return () => finish(false, true);
}
