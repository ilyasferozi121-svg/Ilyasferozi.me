import { icons, node, buildControls, blockControls, tagInput } from './writing-controls.js?v=1';
import { toolPanel, internalLinks, escapeText } from './writing-tools.js?v=2';
import { createEditor, visualDocument } from './writing/engine.js?v=reliable-1';
import { addPicture, articleBody, articleLength, packPictures, safeLink } from './writing/markdown.js?v=reliable-1';

function selection(source) {
  return { from:source.selectionStart, to:source.selectionEnd, text:source.value.slice(source.selectionStart, source.selectionEnd) };
}
function insert(source, {from, to}, text) {
  if (source.value.length - (to - from) + text.length > source.maxLength) return false;
  source.focus();
  source.setSelectionRange(from, to);
  // Keep replacements in the native textarea undo stack where supported.
  if (document.activeElement !== source || !document.execCommand('insertText', false, text)) {
    source.setRangeText(text, from, to, 'end');
    source.dispatchEvent(new Event('input'));
  }
  return true;
}
function searchSource(source,kind,query,replacement,pictures,warn) {
  const matches = [];
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi');
  // A guest's #picture-UUID is the only connection to the private image
  // bytes. Never replace inside image markup, link destinations or note IDs.
  const text = source.value;
  const protectedText = text.matchAll(/!\[(?:\\.|[^\]\\\n])*\]\([^\n)]*\)|\]\([^\n)]*\)|#picture-[a-f0-9-]+|\[\^[\w-]+\]/gi);
  let skip = protectedText.next().value;
  for (const {index} of text.matchAll(pattern)) {
    while (skip && index >= skip.index + skip[0].length) skip = protectedText.next().value;
    if (!skip || index + query.length <= skip.index) matches.push(index);
  }
  const current = source.selectionEnd - source.selectionStart === query.length ? matches.indexOf(source.selectionStart) : -1;
  const result = (index=current,replaced=0) => {
    const from = matches[index], to = from + query.length;
    return {count:matches.length,index:index+1,replaced,context:index < 0 ? null : {
      before:text.slice(Math.max(0,from-55),from), match:text.slice(from,to), after:text.slice(to,to+55)
    }};
  };
  if (!matches.length || kind === 'count') return result();
  const next = matches.findIndex(pos => pos >= source.selectionEnd);
  const prev = matches.findLastIndex(pos => pos < source.selectionStart);
  const index = kind === 'prev' ? (prev<0?matches.length-1:prev) : (next<0?0:next);
  if (kind === 'all' || kind === 'replace') {
    const positions = kind === 'all' ? matches : [matches[current<0?index:current]];
    if (articleLength(text,pictures)+(replacement.length-query.length)*positions.length>source.maxLength) {
      warn('This change would exceed the article limit.');
      return result();
    }
    const from = positions[0];
    let to = from;
    const parts = [];
    for (const at of positions) {
      parts.push(text.slice(to,at),replacement);
      to = at+query.length;
    }
    const focused = document.activeElement;
    const scroller = source.closest('.room-scroller');
    // Give the textarea focus briefly to keep Replace all as one native undo.
    scroller.inert = false;
    try {
      return result(-1,insert(source,{from,to},parts.join('')) ? positions.length : 0);
    } finally {
      scroller.inert = true;
      focused?.focus({preventScroll:true});
    }
  }
  source.setSelectionRange(matches[index],matches[index]+query.length);
  return result(index);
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
  if (name === 'newParagraph') return insert(source, {from:range.to,to:range.to}, '\n\n');
  if (name === 'fence') return insert(source, range, '\n\n```\n'+range.text+'\n```\n\n');
  if (name === 'divider') return insert(source, range, '\n\n---\n\n');
  if (name === 'clear') return insert(source, range, range.text.replace(/(\*\*|\*|`)(.+?)\1/g,'$2'));
  range.from = source.value.lastIndexOf('\n', range.from - 1) + 1;
  const end = source.value.indexOf('\n', range.to);
  range.to = end === -1 ? source.value.length : end;
  const text = source.value.slice(range.from, range.to).split('\n').map((line, i) => {
    const prefix = { heading:'## ', subheading:'### ', heading4:'#### ', paragraph:'', quote:'> ', bullets:'- ', numbers:(i + 1) + '. ' }[name];
    return prefix + line.replace(/^(?:#{1,6}|>|[-*]|\d+\.)\s+/, '');
  }).join('\n');
  return insert(source, range, text);
}

// The two desks own authentication, storage, approval and publishing. This
// view only edits the current form and calls its existing save operation.
export function openWritingRoom({ fields, save, status, savedLabel, onClose, initialDirty,
  history, searchPreview, checkArticle, syncStatus, pictures, articlePicture, safeImageUrl, uploadImage, queuedPictures, publishedImage = src => src }) {
  if (document.querySelector('.writing-room[open]') || !fields.body.isConnected) return;
  const dialog = document.querySelector('#writing-room-template').content.firstElementChild.cloneNode(true);
  const find = selector => dialog.querySelector(selector);
  const action = id => find('[data-action="' + id + '"]');
  const title = find('.room-title'), source = find('.room-source'), mount = find('.room-document');
  const scroller = find('.room-scroller'), reader = find('.room-reader'), bar = find('.room-bar');
  const info = find('.room-state'), count = find('.room-count');
  const details = find('.room-details'), link = find('.room-link'), imageForm = find('.room-image');
  const left = find('.room-left'), right = find('.room-right'), setup = find('.room-setup');
  const outline = find('.room-outline'), blocks = find('.room-insert'), block = find('.room-block');
  const gutter = find('.room-gutter'), bubble = find('.room-selection'), shade = find('.room-shade');
  const address = link.elements.href, label = link.elements.label;
  const small = matchMedia('(max-width: 749px)');
  const compact = matchMedia('(max-width: 1020px)');
  const narrow = matchMedia('(max-width: 850px)');
  const lifecycle = new AbortController();
  const listen = (el, type, fn) => el?.addEventListener(type, fn, {signal:lifecycle.signal});
  const admin = !!fields.date;
  let editor, raw = false, reading = false, saving = false, range, scroll = 0;
  let changed = initialDirty;
  let enteredFullScreen = false;
  let panel = '', trail = [], lastState = {}, previousHeadings = '', frame;
  const style = buildControls(dialog,!!history);
  internalLinks(link);
  const all = selector => [...dialog.querySelectorAll(selector)];
  const press = (el, active) => el.setAttribute('aria-pressed', String(active));

  function message(text, warning = false) {
    info.textContent = text;
    info.title = text;
    info.classList.toggle('is-warning', warning);
    if (warning && panel && !setup.hidden) {
      let alert = setup.querySelector('[role=alert]');
      if (!alert) { alert = node('p','','is-warning'); alert.setAttribute('role','alert'); setup.append(alert); }
      alert.textContent = text;
      alert.scrollIntoView({block:'nearest'});
    }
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
    if (!reading) { size(title); if (raw) size(source); scheduleLayout(); }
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
    if (field === fields.title || field === fields.body) scheduleLayout();
    if (field !== fields.body || find('.room-seo').open || find('.room-cover')?.open) updateDetails();
  }
  function focusBody() { raw ? source.focus() : editor.focus(); }
  function headings() {
    if (!raw) return editor?.outline() || [];
    const rows = [];
    let fence = '';
    for (const match of source.value.matchAll(/^ *(?:(`{3,}|~{3,})|(#{1,6})\s+([^\n]+))/gm)) {
      if (match[1]) fence = fence ? (match[1][0] === fence ? '' : fence) : match[1][0];
      else if (!fence) rows.push({pos:match.index,level:match[2].length,text:match[3]});
    }
    return rows;
  }
  function jump(pos) {
    closePanels();
    if (raw) {
      source.focus();
      source.setSelectionRange(pos,pos);
      const before = source.value.slice(0,pos);
      const sample = node('div',before+'\u200b','room-source');
      sample.style.cssText='position:absolute;visibility:hidden;min-height:0;white-space:pre-wrap;overflow-wrap:anywhere';
      sample.style.width=source.clientWidth+'px';
      source.after(sample);
      scroller.scrollTop = source.offsetTop + sample.offsetHeight - 100;
      sample.remove();
    } else editor.jump(pos);
  }

  function renderOutline() {
    const rows = headings();
    const serial = JSON.stringify([title.value, rows]);
    if (previousHeadings === serial) return;
    previousHeadings = serial;
    const nav = outline.querySelector('nav');
    const start = node('button', title.value.trim() || 'Untitled article');
    start.prepend(node('span','T'));
    start.onclick = () => { closePanels(); scroller.scrollTop = 0; title.focus(); };
    nav.replaceChildren(start);
    for (const {pos,level,text} of rows) {
      const control = node('button', text || 'Untitled section');
      control.prepend(node('span','H' + level));
      control.style.paddingLeft = (10 + Math.min(2,Math.max(0,level-2))*13) + 'px';
      control.onclick = () => jump(pos);
      nav.append(control);
    }
    if (!rows.length) nav.append(node('p','Add headings to jump between sections.'));
  }

  function positionTools() {
    if (!dialog.open || reading) return;
    const bounds = scroller.getBoundingClientRect();
    const rect = !raw && !small.matches && editor?.blockRect();
    gutter.hidden = !rect || rect.top < bounds.top || rect.top + 29 > bounds.bottom;
    if (!gutter.hidden) {
      gutter.style.top = (rect.top - bounds.top + scroller.scrollTop) + 'px';
      gutter.style.left = (rect.left - bounds.left - gutter.offsetWidth - 4) + 'px';
    }
    const selected = !raw && !panel && lastState.selected && !lastState.image &&
      mount.contains(document.activeElement) && editor?.selectionRect();
    bubble.hidden = !selected || selected.top < bounds.top || selected.top >= bounds.bottom;
    if (!bubble.hidden) {
      const y = selected.top - bounds.top;
      bubble.style.top = (scroller.scrollTop + (y > 54 ? y - 50 : selected.bottom - bounds.top + 5)) + 'px';
      bubble.style.left = Math.max(3, Math.min(bounds.width - bubble.offsetWidth - 4,
        selected.left - bounds.left + (selected.width - bubble.offsetWidth)/2)) + 'px';
    }
    if (raw || left.hidden) return;
    const controls = outline.querySelectorAll('nav button');
    let at = 0;
    for (const head of mount.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
      if (head.getBoundingClientRect().top > bounds.top + 100) break;
      at++;
    }
    controls.forEach((el,i) => el.classList.toggle('current', i===at));
  }
  function scheduleLayout() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (!dialog.open) return;
      renderOutline();
      positionTools();
    });
  }
  function reflect(state) {
    lastState = state;
    style.value = state.block || 'paragraph';
    for (const el of all('[data-command]')) {
      const key = el.dataset.command;
      if (key === 'undo' || key === 'redo') el.disabled = !raw && !state[key];
      else if (el.hasAttribute('aria-pressed')) press(el,!!state[key]);
    }
    for (const el of all('[data-action=link]')) press(el,!!state.link);
    if (!block.hidden) blockControls(block,state,raw);
    scheduleLayout();
  }
  function setMode(markdown) {
    const doc = !markdown && visualDocument(fields.body.value, pictures);
    if (!markdown && !doc && raw) { warn('This draft uses advanced Markdown. Keep editing in source view to preserve it.'); return; }
    editor?.destroy();
    editor = null;
    raw = !doc;
    source.hidden = !raw;
    mount.hidden = raw;
    dialog.classList.toggle('is-markdown',raw);
    if (raw) {
      source.value = fields.body.value;
      size(source);
      reflect({});
      message(markdown ? 'Markdown view' : 'Markdown view preserves this draft’s advanced formatting.');
    } else {
      editor = createEditor(mount, doc, {
        pictures, previewImage, openImage, limit: fields.body.maxLength,
        change: value => sync(fields.body, value), update:reflect, link:openLink, warn,
        slash: () => { showSide('insert'); blocks.querySelector('input').focus(); }
      });
    }
  }

  function panelState(name) {
    panel = name;
    const floating = !setup.hidden || !link.hidden || !imageForm.hidden;
    const overlay = floating || left.classList.contains('is-open') || right.classList.contains('is-open');
    shade.hidden = !overlay;
    dialog.classList.toggle('has-sheet',overlay);
    const active = trail[0] || name;
    for (const el of all('.room-bottom button')) press(el,overlay && (el.dataset.action === active ||
      (active === 'block' && el.dataset.action === 'details')));
    for (const back of all('[data-action=back]')) back.hidden = !trail.length;
    for (const el of all('.room-side')) {
      el.inert = overlay && !el.classList.contains('is-open');
    }
    for (const el of [scroller, bar, find('.room-header')]) el.inert = overlay;
    scheduleLayout();
  }
  function closePanels() {
    imageForm.hidden = link.hidden = setup.hidden = true;
    selectedFile = preparedImage = null;
    imageFile.value = '';
    showThumbnail(null);
    left.classList.remove('is-open');
    right.classList.remove('is-open');
    trail = [];
    panelState('');
  }
  function layout() {
    if (saving) return;
    closePanels();
    for (const [el, media] of [[left,compact],[right,narrow]]) {
      el.hidden = false;
      press(action(el === left ? 'left':'right'), !media.matches);
    }
    viewport();
  }
  function focusMode(active) {
    dialog.classList.toggle('is-focus',active);
    press(action('focus'), active);
    action('focus').querySelector('span').textContent = active ? 'Show panels' : 'Focus';
    viewport();
  }
  function showSide(name, toggle = false) {
    const isLeft = name === 'outline' || name === 'insert';
    const side = isLeft ? left : right;
    const drawer = isLeft ? compact.matches : narrow.matches;
    const wasOpen = drawer ? side.classList.contains('is-open') : !side.hidden;
    const hide = toggle && wasOpen && !dialog.classList.contains('is-focus');
    closePanels();
    focusMode(false);
    side.hidden = hide;
    press(action(isLeft?'left':'right'), !hide);
    if (hide) { viewport(); return; }
    if (isLeft) {
      blocks.hidden = name !== 'insert';
      outline.hidden = !blocks.hidden;
      const input = blocks.querySelector('input');
      input.value = ''; input.oninput();
    } else {
      details.hidden = name !== 'details';
      block.hidden = !details.hidden;
      if (!block.hidden) blockControls(block,lastState,raw);
    }
    for (const tab of side.querySelectorAll('.room-tabs [aria-pressed]')) press(tab,tab.dataset.action === name);
    side.scrollTop = 0;
    if (drawer) {
      side.classList.add('is-open');
      panelState(name);
      side.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    }
    viewport();
  }
  function openNested(name) {
    const parents = panel && panel !== name ? [...trail,panel] : trail;
    closePanels();
    trail = parents;
  }
  function openLink(internal = false) {
    openNested('link');
    range = raw ? selection(source) : editor.selectedLink();
    address.value = range.href || '';
    label.value = range.text;
    link.elements.lookup.value = '';
    link.querySelector('.room-matches').replaceChildren();
    action('unlink').hidden = !range.href;
    address.setCustomValidity('');
    link.hidden = false;
    panelState('link');
    (internal ? link.elements.lookup : label.value ? address : label).focus();
  }
  function command(name) {
    closePanels();
    if (raw) {
      if (!formatSource(source, name)) warn('Article limit reached.');
    } else editor.command(name);
  }
  function addMarkdown(text, options = {}) {
    if (raw) {
      const {to} = selection(source);
      let at = to;
      if (options.end) {
        const sections = headings();
        const refs = sections.find(row => /^references$/i.test(row.text.trim()));
        const section = sections.find(row => refs && row.pos > refs.pos);
        const note = source.value.slice(refs?.pos || 0).search(/^\[\^[\w-]+\]:/m);
        at = Math.min(section?.pos ?? source.value.length, note < 0 ? source.value.length : (refs?.pos || 0) + note);
        if (!refs) text = '## References\n\n' + text;
      }
      const extra = options.inline ? text : '\n\n' + text + '\n\n';
      const tail = options.append ? '\n\n' + options.append : '';
      const next = source.value.slice(0,at) + extra + source.value.slice(at) + tail;
      if (articleLength(next,pictures) > source.maxLength) return warn('The article is too long for this addition.');
      closePanels();
      if (tail) insert(source,{from:at,to:source.value.length},next.slice(at));
      else insert(source,{from:at,to:at},extra);
      source.setSelectionRange(at+extra.length,at+extra.length);
    } else {
      if (!editor.insertMarkdown(text,options)) return warn('Place the cursor in a plain paragraph with enough space and try again. You can also use Markdown view.');
      closePanels();
      focusBody();
    }
  }
  function navigate(key, pos) {
    closePanels();
    if (pos != null) return jump(pos);
    if (key === 'body') return focusBody();
    if (key === 'title') { title.focus(); return; }
    showSide('details');
    const target = find('[data-field="'+key+'"]') || (key === 'topics' ? find('#article-tag') : fields[key]);
    if (!target) return;
    const section = target.closest('details');
    if (section) section.open = true;
    target.focus();
  }
  function openTool(name) {
    openNested(name);
    const [heading,...children] = toolPanel(name,{
      fields, raw, insert:addMarkdown, headings:headings(), history, checkArticle, navigate, open:openTool,
      search:(...args) => raw ? searchSource(source,...args,pictures,warn) : editor.search(...args)
    });
    setup.querySelector('h2').textContent = heading;
    setup.querySelector('[role=alert]')?.remove();
    setup.querySelector('.room-content').replaceChildren(...children);
    setup.hidden = false;
    setup.scrollTop = 0;
    panelState(name);
    setup.querySelector('[data-action=close]').focus({preventScroll:true});
    if (name === 'format') reflect(lastState);
    if (name === 'find') setup.querySelector('[name=query]').focus();
  }
  function preview() {
    closePanels();
    let html;
    if (!admin && !reading) {
      try { html = articleBody(packPictures(fields.body.value, pictures)); }
      catch (error) { warn(error.message); return; }
    }
    reading = !reading;
    dialog.classList.toggle('is-reading',reading);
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
          const url = localUploads.get(img.getAttribute('src')) || queuedPictures?.get(img.getAttribute('src'));
          if (url) img.src = url;
          else if (admin && img.hasAttribute('src')) img.src = publishedImage(img.getAttribute('src'));
        }
      } else body.innerHTML = html;
      if (!fields.body.value.trim()) body.textContent = 'Your article will appear here as you write.';
      for (const anchor of body.querySelectorAll('a:not([href^="#"])')) { anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; }
      reader.replaceChildren(heading, summary, body);
      if (admin && safeImageUrl(fields.cover_image.value)) {
        const image = node('img');
        image.alt = fields.cover_alt.value;
        image.src = previewImage(safeImageUrl(fields.cover_image.value));
        summary.after(image);
      }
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
    dialog.inert = true;
    message('Saving…');
    try {
      await save();
      changed = false;
      message(syncStatus?.textContent || savedLabel, syncStatus?.classList.contains('sync-error'));
    } catch (error) { warn(error.message || 'Unable to save your draft. Try again.'); }
    finally {
      saving = false;
      dialog.inert = false;
      if (dialog.open && focused?.isConnected) focused.focus({preventScroll:true});
    }
  }
  const observer = new MutationObserver(() => {
    if (syncStatus?.classList.contains('sync-error')) warn(syncStatus.textContent);
    else if (status.classList.contains('is-warning')) warn(status.textContent);
    else if (syncStatus && syncStatus.textContent !== 'Cloud autosave') {
      changed = false; message(syncStatus.textContent);
    } else if (status.textContent.startsWith('Draft saved')) { changed = false; message(savedLabel); }
  });
  function finish(next = false, leaving = false) {
    if (!dialog.isConnected || saving && !leaving) return;
    lifecycle.abort();
    observer.disconnect();
    editor?.destroy();
    dialog.close();
    dialog.remove();
    if (enteredFullScreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (!leaving) onClose?.(next, changed);
  }
  document.body.append(dialog);
  dialog.showModal();
  if (status) observer.observe(status, { childList:true, characterData:true, subtree:true });
  if (syncStatus) observer.observe(syncStatus, {childList:true,characterData:true,subtree:true});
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
    if (field.type === 'checkbox') input.checked = field.checked;
    else input.value = field.value;
    if (field.maxLength > 0) input.maxLength = field.maxLength;
    if (field === fields.summary) {
      const limit = node('span','','room-limit');
      input.parentElement.prepend(limit);
      const showLimit = () => { limit.textContent = input.value.length + ' / ' + input.maxLength; };
      listen(input,'input',showLimit);
      showLimit();
    }
    input.readOnly = field.readOnly;
    if (field.max) input.max = field.max;
    input.oninput = () => {
      if (field.type === 'checkbox') {
        field.checked = input.checked;
        field.dispatchEvent(new Event('input',{bubbles:true}));
        changed = true;
        message('Saving…');
      } else {
        if (field === fields.cover_image) for (const part of ['width','height','srcset','sizes']) fields['cover_'+part].value = '';
        sync(field,input.value);
        if (input.value !== field.value) input.value = field.value;
      }
    };
  }
  // Reuse the desk controls so the dialog preserves unfinished tag entries.
  // Keep the named fields linked to their original form for in-room saves.
  if (!admin && fields.domain) {
    const group = fields.domain.closest('.article-topics');
    const form = fields.domain.form;
    const marker = document.createComment('Article topics');
    group.before(marker);
    for (const field of [fields.domain, fields.topics]) field.setAttribute('form', form.id);
    find('.room-settings').before(group);
    listen(group, 'input', () => {
      form.dispatchEvent(new Event('input'));
      changed = true;
      message('Unsaved changes');
    });
    lifecycle.signal.addEventListener('abort', () => marker.replaceWith(group));
  }
  function updateDetails() {
    const snippet = find('.room-snippet');
    const seo = searchPreview?.();
    snippet.querySelector('small').textContent = seo?.site || 'Perspectives';
    snippet.querySelector('strong').textContent = seo?.title || title.value.trim() || 'Article title';
    snippet.querySelector('p').textContent = seo?.description || fields.summary.value.trim() || fields.body.value.slice(0,160) || 'Your introduction will appear here.';
    if (!admin) return;
    const selected = find('.room-covers');
    const url = safeImageUrl(fields.cover_image.value);
    const cover = find('.room-cover img');
    cover.hidden = !url;
    if (!url) cover.removeAttribute('src');
    else {
      const src = previewImage(url);
      if (cover.getAttribute('src') !== src) cover.src = src;
    }
    if (!find('.room-cover').open) return;
    selected.replaceChildren(new Option('Choose an image',''));
    const matches = fields.body.value.matchAll(/!\[((?:\\.|[^\]\\])*)\]\(([^)\s]+)\)/g);
    for (const [,alt,path] of matches) {
      const safe = safeImageUrl(path);
      if (!safe) continue;
      const option = new Option(alt || path,safe);
      option.dataset.alt = alt;
      selected.append(option);
    }
    selected.disabled = selected.options.length === 1;
    if (selected.disabled) selected.options[0].textContent = 'No article images yet';
  }
  if (admin) {
    tagInput(find('[data-field=topics]'),fields.topics,sync);
    find('.room-cover').ontoggle = updateDetails;
    find('.room-cover img').onerror = event => { event.currentTarget.hidden = true; };
    find('.room-covers').onchange = event => {
      const option = event.target.selectedOptions[0];
      if (!option?.value || option.value === fields.cover_image.value) return;
      for (const key of ['width','height','srcset','sizes']) fields['cover_'+key].value = '';
      for (const key of ['cover_caption','cover_credit']) {
        find('[data-field=' + key + ']').value = '';
        sync(fields[key],'');
      }
      find('[data-field=cover_alt]').value = option.dataset.alt.slice(0,fields.cover_alt.maxLength);
      sync(fields.cover_alt,find('[data-field=cover_alt]').value);
      find('[data-field=cover_image]').value = option.value;
      sync(fields.cover_image,option.value);
      updateDetails();
    };
  }
  find('.room-seo').ontoggle = updateDetails;
  style.onchange = () => command(style.value);
  function dismiss() {
    if (trail.length) {
      const from = trail.pop();
      const parents = trail;
      closePanels();
      trail = parents;
      if (['insert','outline','details','block'].includes(from)) showSide(from);
      else openTool(from);
    } else { closePanels(); focusBody(); }
  }
  function dispatch(key, el) {
    switch (key) {
      case 'close':
        if (panel) { closePanels(); focusBody(); }
        else if (el.closest('.room-left')) showSide('outline',true);
        else showSide('details',true);
        break;
      case 'back': dismiss(); break;
      case 'left': showSide(blocks.hidden?'outline':'insert',true); break;
      case 'right': showSide(details.hidden?'block':'details',true); break;
      case 'outline': case 'insert': case 'block': case 'details': showSide(key); break;
      case 'link': case 'internal': openLink(key === 'internal'); break;
      case 'image': openImage(); break;
      case 'next': finish(true); break;
      case 'cover-upload': finish('cover'); break;
      case 'done': finish(); break;
      case 'preview': preview(); break;
      case 'focus': focusMode(!dialog.classList.contains('is-focus')); break;
      case 'save': persist(); break;
      case 'source': closePanels(); setMode(!raw); focusBody(); break;
      case 'fullscreen':
        closePanels();
        (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().then(() => { enteredFullScreen = true; }))
          .catch(() => warn('Your browser could not hide its controls. The editor still fills the window.'));
        break;
      default: openTool(key);
    }
  }
  dialog.onmousedown = event => {
    if (event.target.closest('[data-command],.room-gutter button,.room-selection button,[data-action=save]')) event.preventDefault();
  };
  dialog.onclick = event => {
    const el = event.target.closest('button');
    if (saving || !el || el.disabled || el.onclick) return;
    if (el.dataset.command) return command(el.dataset.command);
    const key = el.dataset.action;
    if (!key) return;
    if (el.closest('.room-bottom')) {
      const same = panel === key;
      closePanels();
      if (same) { focusBody(); return; }
    }
    dispatch(key,el);
  };
  shade.onclick = () => { if (!saving) { closePanels(); focusBody(); } };
  reader.onclick = event => {
    const href = event.target.closest('a')?.getAttribute('href');
    if (!href?.startsWith('#')) return;
    event.preventDefault();
    reader.querySelector('#'+CSS.escape(href.slice(1)))?.scrollIntoView({block:'start'});
  };
  const imageFile = imageForm.elements.picture, description = imageForm.elements.description;
  const caption = imageForm.elements.caption;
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
    openNested('image');
    imageForm.reset();
    originalImage = raw ? null : editor.selectedImage();
    imageRange = raw ? selection(source) : null;
    selectedFile = preparedImage = null;
    description.value = originalImage?.alt || '';
    caption.value = originalImage?.caption || '';
    showThumbnail(originalImage && previewImage(originalImage.src));
    find('.room-image h2').textContent = originalImage ? 'Edit image' : 'Insert image';
    action('remove-image').hidden = !originalImage;
    submitImage.disabled = false;
    submitImage.textContent = originalImage ? 'Apply changes' : 'Insert image';
    imageMessage('');
    imageForm.hidden = false;
    imageForm.scrollTop = 0;
    panelState('image');
    imageFile.focus({ preventScroll:true });
  }
  function cancelImage() {
    closePanels();
    focusBody();
  }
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
        data = await articlePicture(file, pictures.separate ? 19000 : fields.body.maxLength - articleLength(fields.body.value, pictures) + replaced - 320);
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
    const markup = src => '\n\n![' + alt.replace(/[\\\[\]*_]/g, '\\$&') + '](' + src + ')\n\n' + (caption.value.trim() ? '*' + escapeText(caption.value) + '*\n\n' : '');
    const check = src => {
      if (!raw) return editor.checkImage({ src, alt, caption:caption.value.trim() });
      const next = source.value.slice(0, imageRange.from) + markup(src) + source.value.slice(imageRange.to);
      if (articleLength(next, pictures) > source.maxLength) throw new Error('Shorten the article before adding this image.');
    };
    let src = originalImage?.src;
    try {
      if (selectedFile && preparedImage) {
        if (admin) {
          saving = true;
          dialog.inert = true;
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
      } else editor.insertImage({ src, alt, caption:caption.value.trim(), title: originalImage?.title || null });
      closePanels();
    } catch (error) {
      imageMessage(error.message || 'The image could not be added. Try again.', true);
      imageStatus.scrollIntoView({block:'nearest'});
    } finally {
      saving = false;
      dialog.inert = false;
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
  function escape() {
    if (saving) return;
    if (panel) dismiss();
    else if (reading) preview();
    else if (dialog.classList.contains('is-focus')) focusMode(false);
    else finish();
  }
  dialog.onclose = () => { if (dialog.isConnected) finish(false, saving); };
  dialog.oncancel = event => {
    if (!event.cancelable) { finish(); return; }
    event.preventDefault();
    escape();
  };
  dialog.onkeydown = event => {
    // Native dialogs can stop honoring preventDefault on repeated cancel events.
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      if (!event.repeat) escape();
      return;
    }
    if (saving || event.isComposing || (!event.ctrlKey && !event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 's') { event.preventDefault(); if (!panel || [left,right].some(el=>el.contains(event.target))) persist(); return; }
    if (reading || panel) return;
    if (key === 'f' && event.shiftKey) { event.preventDefault(); openTool('find'); return; }
    if (raw && event.target === source && ['b','i','k'].includes(key)) {
      event.preventDefault();
      if (key === 'k') openLink();
      else command(key==='b'?'bold':'italic');
    }
  };
  listen(window, 'pagehide', () => finish(false, true));
  listen(window, 'resize', viewport);
  listen(window.visualViewport, 'resize', viewport);
  listen(window.visualViewport, 'scroll', viewport);
  listen(scroller,'scroll',scheduleLayout);
  listen(dialog,'focusin',scheduleLayout);
  listen(dialog,'focusout',scheduleLayout);
  for (const media of [small,compact,narrow]) listen(media,'change',layout);
  const resize = new ResizeObserver(viewport);
  resize.observe(scroller);
  lifecycle.signal.addEventListener('abort', () => { resize.disconnect(); cancelAnimationFrame(frame); });
  message(changed ? 'Unsaved changes' : admin ? 'Local draft' : 'Private draft');
  try {
    setMode(false);
    stats();
    updateDetails();
    layout();
    if (title.value) focusBody(); else title.focus();
  } catch (error) {
    finish(false, true);
    throw error;
  }
  return () => finish(false, true);
}
