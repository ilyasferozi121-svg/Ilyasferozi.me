import { node, button, group, formatGroups } from './writing-controls.js?v=1';
import { safeLink } from './writing/markdown.js?v=reliable-1';
import { publishedIndex } from './library-index.js?v=1';

const action = (label, fn) => {
  const el = node('button',label);
  el.type = 'button';
  el.onclick = fn;
  return el;
};

export function escapeText(value) {
  return value.trim().replace(/[\r\n]+/g,' ').replace(/[\\`*_\[\]<>|]/g,'\\$&');
}

export function internalLinks(link) {
  const input = link.elements.lookup;
  const list = link.querySelector('.room-matches');
  const pages = new Map([...publishedIndex().values()].map(item => [item.url,item.title]));
  for (const option of document.querySelectorAll('#internal-link-select option')) {
    if (safeLink(option.value) && !pages.has(option.value)) pages.set(option.value,option.textContent);
  }
  input.oninput = () => {
    const query = input.value.trim().toLocaleLowerCase();
    list.replaceChildren();
    for (const [url,title] of pages) {
      if (!title.toLocaleLowerCase().includes(query)) continue;
      list.append(action(title, () => {
        link.elements.href.value = url;
        link.elements.href.setCustomValidity('');
        if (!link.elements.label.value.trim()) link.elements.label.value = title;
        list.replaceChildren();
        link.elements.label.focus();
      }));
      if (list.childElementCount === 8) break;
    }
    if (!list.childElementCount) list.textContent = 'No matches. You can paste a link below.';
  };
  input.onfocus = input.oninput;
}

function tableTool(insert) {
  const form = node('form');
  form.innerHTML = '<div class="room-pair"><label>Columns<input name="columns" type="number" min="1" max="8" value="2" required></label>' +
    '<label>Data rows<input name="rows" type="number" min="1" max="20" value="2" required></label></div>' +
    '<p>Give each column a heading. Edit rows in Markdown after inserting. Choose Preview to see the formatted table.</p><div class="room-cells"></div>' +
    '<button class="room-save" type="submit">Insert table</button>';
  const { columns, rows } = form.elements;
  const cells = form.querySelector('.room-cells');
  const values = new Map();
  function draw() {
    if (!columns.validity.valid || !rows.validity.valid) return;
    cells.replaceChildren();
    cells.style.gridTemplateColumns = 'repeat(' + columns.valueAsNumber + ', minmax(100px,1fr))';
    for (let r=0; r<=rows.valueAsNumber; r++) {
      for (let c=1; c<=columns.valueAsNumber; c++) {
        const input = node('input');
        const id = r + '-' + c;
        input.dataset.cell = id;
        input.placeholder = r ? 'Row ' + r : 'Heading ' + c;
        input.setAttribute('aria-label', r ? 'Row ' + r + ', column ' + c : 'Heading ' + c);
        input.maxLength = 300;
        input.required = !r;
        input.value = values.get(id) || '';
        input.oninput = () => {
          values.set(id,input.value);
          input.setCustomValidity(!r && !input.value.trim() ? 'Add a heading.' : '');
        };
        cells.append(input);
      }
    }
  }
  columns.oninput = rows.oninput = draw;
  draw();
  form.onsubmit = event => {
    event.preventDefault();
    const lines = [];
    const row = values => '| ' + values.join(' | ') + ' |';
    for (let i=0; i<=rows.valueAsNumber; i++) {
      lines.push(row(Array.from({length:columns.valueAsNumber}, (_,j) => escapeText(values.get(i+'-'+(j+1)) || ''))));
      if (!i) lines.push(row(Array(columns.valueAsNumber).fill('---')));
    }
    insert(lines.join('\n'));
  };
  return form;
}

function citationTool(body, insert, footnote) {
  const form = node('form');
  form.innerHTML = '<label>Source title or note<input name="title" maxlength="300" required></label>' +
    '<label>Source URL (optional)<input name="url" inputmode="url" placeholder="https://…" maxlength="2000"></label>' +
    '<div class="room-pair"><label>Author or organisation<input name="author" maxlength="180"></label>' +
    '<label>Year or date<input name="year" maxlength="60"></label></div>' +
    '<button class="room-save" type="submit">' + (footnote ? 'Insert footnote' : 'Add reference') + '</button>';
  const { title, url, author, year } = form.elements;
  title.oninput = () => title.setCustomValidity(title.value.trim() ? '' : 'Enter a source title or note.');
  url.oninput = () => url.setCustomValidity('');
  function add(text) {
    if (!footnote) return insert(text, { end:true });
    let n=1;
    while (body.includes('[^source-'+n+']')) n++;
    const id = '[^source-'+n+']';
    insert(id, {inline:true, append:id + ': ' + text});
  }
  form.onsubmit = event => {
    event.preventDefault();
    const href = url.value.trim();
    if (href && (!/^https:\/\//i.test(href) || !safeLink(href))) {
      url.setCustomValidity('Use a valid HTTPS source address.');
      url.reportValidity();
      return;
    }
    const label = escapeText(title.value);
    const source = href ? '[' + label + '](' + href.replaceAll('(', '%28').replaceAll(')', '%29') + ')' : label;
    add([escapeText(author.value),year.value.trim() && '('+escapeText(year.value)+')',source].filter(Boolean).join('. '));
  };
  const seen = new Set();
  for (const match of body.matchAll(/^\[\^[\w-]+\]: (.+)$/gm)) {
    const value = match[1];
    if (seen.has(value)) continue;
    if (!seen.size) form.append(node('h3','Reuse a source'));
    seen.add(value);
    form.append(action(value, () => add(value)));
  }
  return form;
}

function findTool(search, raw) {
  const form = node('form');
  form.innerHTML = '<label>Find<input name="query" maxlength="512" type="search" autocomplete="off" required></label>' +
    '<label>Replace with<input name="replacement" autocomplete="off"></label><p role="status"></p>' +
    '<div class="room-find-actions"><button type="button" data-find="prev">Previous</button>' +
    '<button type="submit" data-find="next" class="room-save">Next</button>' +
    '<button type="button" data-find="replace">Replace</button><button type="button" data-find="all">Replace all</button></div>';
  const {query, replacement} = form.elements;
  const report = form.querySelector('p');
  const sample = node('div','','room-found');
  report.after(sample);
  function run(kind) {
    sample.replaceChildren();
    if (!query.value) { report.textContent = ''; return; }
    if (kind === 'all' && !confirm('Replace all matches for “' + query.value + '”?')) return;
    const result = search(kind,query.value,replacement.value);
    if (result.context) {
      const {before,match,after} = result.context;
      sample.append(before,node('mark',match),after);
    }
    report.textContent = result.replaced ? 'Replaced ' + result.replaced + '.' :
      result.count ? (result.index ? result.index + ' of ' : '') + result.count + ' matches' : 'No matches';
  }
  query.oninput = () => run('count');
  form.onsubmit = e => { e.preventDefault(); run('next'); };
  for (const el of form.querySelectorAll('button[type=button]')) el.onclick = () => run(el.dataset.find);
  form.append(node('p', raw ? 'Searches Markdown, including code and formatting. Image markup, inline link addresses and note IDs are skipped.' : 'Searches article text. Code, links, tables and footnote definitions are skipped.'));
  return form;
}

function checks({fields, headings, checkArticle, navigate}) {
  const box = node('div','', 'room-list');
  const report = (message,key,pos,severity = 'error') => {
    const control = action(message, () => navigate(key,pos));
    control.prepend(node('span',severity === 'error' ? 'Fix' : 'Review', 'room-' + severity));
    box.append(control);
  };
  const guest = !fields.date;
  if (guest) {
    if (!fields.title.value.trim()) report('Add a title.','title');
    if (!fields.body.value.trim()) report('Start writing your article.','body');
    if (!fields.summary.value.trim()) report('Add a short introduction.','summary');
    if (!fields.domain.value) report('Choose a primary domain.','domain');
    if (!fields.topics.value.trim()) report('Add at least one tag.','topics');
    if (/!\[\s*\]\(/.test(fields.body.value)) report('Describe each picture.','body',null,'warning');
    for (const match of fields.body.value.matchAll(/\]\(([^)\n]+)\)/g)) {
      if (!safeLink(match[1])) { report('Check the link to '+match[1].slice(0,60),'body',null,'warning'); break; }
    }
  }
  let level=1;
  for (const heading of headings) {
    if (heading.level > level+1 || heading.level < 2) report('Check the heading level of “'+heading.text+'”.','body',heading.pos,'warning');
    level = heading.level;
  }
  const fieldByCode = {title:'title',description:'seo_description','cover-url':'cover_image','cover-alt':'cover_alt'};
  if (!guest || !box.querySelector('.room-error')) {
    for (const check of checkArticle?.() || []) {
      if (check.code?.startsWith('heading-')) continue;
      const msg = check.message;
      const key = fieldByCode[check.code] || (/domain/i.test(msg)?'domain':/tag/i.test(msg)?'topics':/slug|address/i.test(msg)?'slug':'body');
      report(msg,key,null,check.severity);
    }
  }
  if (!box.childElementCount) box.append(node('p','No issues found in these checks.'));
  box.append(node('p','Verify sources, facts and external links before submitting.'));
  return box;
}

function versions({history, open}) {
  const box = node('div','', 'room-list');
  const rows = history.list();
  box.append(action('Save current version', () => {
    if (history.save()) open('history');
  }));
  if (!rows.length) box.append(node('p','Earlier versions will appear here as you write.'));
  for (const version of rows.slice().reverse()) {
    const date = new Date(version.savedAt).toLocaleString();
    box.append(action(date + ' · ' + (version.values.title || 'Untitled draft'), () => {
      box.replaceChildren(node('h3',date),node('strong',version.values.title),
        node('pre',version.values.body),action('Restore as a new draft',() => history.restore(version.values)),
        action('Back to versions', () => open('history')));
    }));
  }
  return box;
}

export function toolPanel(type, context) {
  const {raw, insert, fields, search} = context;
  switch (type) {
    case 'format': return ['Format', ...formatGroups(raw)];
    case 'table': return ['Insert table',tableTool(insert)];
    case 'sources': return ['Sources',group('Add a source',['reference','footnote','internal']),group('More tools',['link','checks'],false)];
    case 'reference': case 'footnote': return [type==='footnote'?'Insert footnote':'Add a reference',citationTool(fields.body.value,insert,type==='footnote')];
    case 'find': return ['Find & replace',findTool(search,raw)];
    case 'history': return ['Version history',versions(context)];
    case 'checks': return ['Article checks',checks(context)];
    case 'keys': return ['Shortcuts',node('p','Use Ctrl on Windows and Linux, or ⌘ on Mac.'),
      node('pre','Ctrl + B     Bold\nCtrl + I     Italic\nCtrl + K     Link\nCtrl + S     Save draft\nCtrl + Z     Undo\nCtrl + Shift + Z     Redo\nCtrl + Shift + F     Find & replace\nEsc          Close current tool'),
      node('p','Type / in a blank paragraph to find a block. Tab and Shift + Tab change list indentation in the visual editor.')];
    case 'more': return ['Writing tools',group('', ['find','clear','code','divider','table','keys'],false),
      button('source',raw?'Try visual editor':'Edit Markdown'),
      ...(document.fullscreenEnabled?[button('fullscreen',document.fullscreenElement?'Exit browser full screen':'Browser full screen')]:[])];
    default: throw new Error('Unknown writing tool');
  }
}
