import {createReadingStore,publicReadingPath,readingKey} from './reading-store.js?v=reliable-1';

const node = (tag,text = '',className = '') => {
  const item = document.createElement(tag);
  item.textContent = text;
  if (className) item.className = className;
  return item;
};
const button = (label,action) => {
  const item = node('button',label);
  item.type = 'button';
  item.addEventListener('click',action);
  return item;
};
const link = (label,url) => {const item = node('a',label);item.href = url;return item;};
function articleData(element) {
  return {url:element.dataset.readerUrl,title:element.dataset.readerTitle,handle:element.dataset.readerHandle || '',
    author:element.dataset.readerName || '',date:element.dataset.readerDate || ''};
}
export function articleCitation({title,author,date,url},origin) {
  let published = '';
  if (/^\d{4}-\d{2}-\d{2}/.test(date || '')) {
    const day = new Date(date.slice(0,10) + 'T12:00:00Z');
    if (Number.isFinite(day.getTime())) published = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(day);
  }
  const byline = author ? author + (author.endsWith('.') ? '' : '.') : '';
  const headline = title ? '“' + title + (/[.?!…]$/.test(title) ? '' : '.') + '”' : '';
  return [byline,headline,'Perspectives' + (published ? ', ' + published : '') + '.',new URL(url,origin).href].filter(Boolean).join(' ');
}

// Keep the public byline intact. Readers may use a pen name or a group credit.
function citationDownloads({author,title,date},url) {
  const day = date.slice(0,10).replaceAll('-','/');
  const year = day.slice(0,4);
  const key = 'perspectives-' + year + '-' + new URL(url).pathname.split('/')[2].replace(/[^a-z0-9-]/gi,'');
  const singleLine = text => text.replace(/\s+/g,' ').trim();
  const tex = text => singleLine(text).replace(/[\\{}%&#_$~^]/g,char =>
    ({'\\':'\\textbackslash{}','~':'\\textasciitilde{}','^':'\\textasciicircum{}'})[char] || '\\' + char);
  const ris = ['TY  - JOUR','TI  - ' + singleLine(title),'AU  - ' + singleLine(author),
    'T2  - Perspectives','PY  - ' + year,'DA  - ' + day,'UR  - ' + url,'ER  - ',''].join('\r\n');
  const bib = ['@article{' + key + ',', '  title = {{' + tex(title) + '}},', '  author = {{' + tex(author) + '}},',
    '  journal = {Perspectives},','  year = {' + year + '},','  url = {' + url + '}','}',''].join('\n');
  function file(label,type,extension,contents) {
    const anchor = link('Download ' + label,'data:' + type + ';charset=utf-8,' + encodeURIComponent(contents));
    anchor.download = key + extension;
    return anchor;
  }
  return [file('RIS','application/x-research-info-systems','.ris',ris),file('BibTeX','application/x-bibtex','.bib',bib)];
}

export function enhanceReading(doc = document) {
  if (doc.documentElement.dataset.readingReady) return;
  doc.documentElement.dataset.readingReady = 'true';
  const origin = doc.defaultView.location.origin;
  let storage;
  try {storage = doc.defaultView.localStorage;} catch {}
  const store = createReadingStore({storage,origin});
  let state = {articles:[],authors:[]}, storageError = '';
  let renderList = () => {};
  function refresh() {
    try {state = store.read();storageError = '';}
    catch (error) {storageError = error.message;}
    syncControls();
    renderList();
  }
  function notice(container,text,undo) {
    container.replaceChildren(node('span',text));
    if (undo) container.append(button('Undo',() => {
      try {undo();refresh();notice(container,'Restored.');}
      catch (error) {notice(container,error.message);}
    }));
  }
  function act(container,task,text,undo) {
    try {
      const result = task();
      refresh();
      notice(container,text,undo ? () => undo(result.result) : null);
      return true;
    } catch (error) {notice(container,error.message);return false;}
  }
  function syncControls() {
    for (const control of doc.querySelectorAll('[data-reader-save-control]')) {
      const saved = state.articles.some(item => item.url === control.dataset.readerSaveControl);
      control.textContent = saved ? 'Saved' : 'Save for later';
      control.setAttribute('aria-pressed',String(saved));
      control.setAttribute('aria-label',(saved ? 'Remove saved article: ' : 'Save article: ') + control.dataset.readerLabel);
      control.disabled = !!storageError;
    }
    for (const control of doc.querySelectorAll('[data-reader-follow-control]')) {
      const followed = state.authors.some(item => item.handle === control.dataset.readerFollowControl);
      control.textContent = followed ? 'Following' : 'Follow author';
      control.setAttribute('aria-pressed',String(followed));
      control.setAttribute('aria-label',(followed ? 'Unfollow ' : 'Follow ') + control.dataset.readerLabel);
      control.disabled = !!storageError;
    }
  }
  function saveControl(record,message) {
    const path = publicReadingPath(record.url,origin);
    if (!path) return null;
    record = {...record,url:path};
    const save = button('Save for later',() => {
      const existing = storeStateArticle(path);
      if (existing) act(message,() => store.removeArticle(path),'Removed from saved articles.',removed => store.addArticle(removed));
      else act(message,() => store.addArticle(record),'Saved in this browser on this device.');
    });
    save.dataset.readerSaveControl = path;
    save.dataset.readerLabel = record.title;
    return save;
  }
  function storeStateArticle(path) {
    try {return store.read().articles.find(item => item.url === path);} catch {return null;}
  }
  async function copy(text,message,label) {
    try {
      if (!doc.defaultView.navigator.clipboard?.writeText) throw new Error();
      await doc.defaultView.navigator.clipboard.writeText(text);
      notice(message,label + ' copied.');
    } catch {
      notice(message,'Select and copy this ' + label.toLowerCase() + ':');
      const input = node('textarea');
      input.readOnly = true;
      input.rows = 3;
      input.value = text;
      input.setAttribute('aria-label',label + ' to copy');
      message.append(input);
      input.focus();
      input.select();
    }
  }
  refresh();
  for (const host of doc.querySelectorAll('[data-reader-save],[data-reader-article]')) {
    const record = articleData(host),path = publicReadingPath(record.url,origin);
    if (!path || !record.title) continue;
    const message = node('p','','reader-message');
    message.setAttribute('role','status');
    const controls = node('div','','reader-actions');
    controls.append(saveControl(record,message));
    if (host.hasAttribute('data-reader-article')) {
      let publishedOrigin = origin;
      try {
        const canonical = new URL(doc.querySelector('link[rel=canonical]')?.href);
        if (canonical.protocol === 'https:' && canonical.pathname === path) publishedOrigin = canonical.origin;
      } catch {}
      const url = new URL(path,publishedOrigin).href;
      const citation = doc.querySelector('[data-reader-citation]')?.textContent || articleCitation(record,publishedOrigin);
      controls.append(button('Copy citation',() => copy(citation,message,'Citation')));
      const downloads = doc.querySelector('[data-reader-exports]');
      if (downloads) {
        const print = button('Print',() => doc.defaultView.print());
        print.setAttribute('aria-label','Print article');
        downloads.append(...citationDownloads(record,url),print);
        downloads.hidden = false;
      }
      controls.append(button('Share article',async () => {
        if (doc.defaultView.navigator.share) {
          try {await doc.defaultView.navigator.share({title:record.title,url});notice(message,'Sharing opened.');}
          catch (error) {if (error.name !== 'AbortError') await copy(url,message,'Article link');}
        } else await copy(url,message,'Article link');
      }));
      controls.append(link('Reading list','/reading-list/'));
      host.append(controls);
      if (!storageError) host.append(node('p','Save to this browser without an account.','reader-scope'));
      host.append(message);
    } else host.append(controls,message);
    if (storageError) notice(message,storageError);
    host.hidden = false;
  }
  for (const host of doc.querySelectorAll('[data-reader-follow]')) {
    const record = {handle:host.dataset.readerHandle,name:host.dataset.readerName,url:host.dataset.readerUrl};
    if (!publicReadingPath(record.url,origin,'author')) continue;
    const message = node('p','','reader-message');
    message.setAttribute('role','status');
    const follow = button('Follow author',() => {
      let existing;
      try {existing = store.read().authors.find(item => item.handle === record.handle);} catch {}
      if (existing) act(message,() => store.removeAuthor(record.handle),'Author unfollowed.',removed => store.addAuthor(removed));
      else act(message,() => store.addAuthor(record),'Following on this device. New articles appear in your reading list; no email alerts.');
    });
    follow.dataset.readerFollowControl = record.handle;
    follow.dataset.readerLabel = record.name;
    const controls = node('div','','reader-actions');
    controls.append(follow,link('Your reading list','/reading-list/'));
    host.append(controls,node('p','Follow on this device. No account or email alerts.','reader-scope'),message);
    if (storageError) notice(message,storageError);
    host.hidden = false;
  }

  const root = doc.querySelector('[data-reading-list]');
  if (root) {
    let index = {articles:[],authors:[]}, indexAvailable = false;
    try {
      const value = JSON.parse(doc.getElementById('reading-index')?.textContent || '');
      if (Array.isArray(value.articles) && Array.isArray(value.authors)) {
        index = value;indexAvailable = true;
      }
    } catch {}
    const articleIndex = new Map(index.articles.filter(item => publicReadingPath(item.url,origin)).map(item => [publicReadingPath(item.url,origin),item]));
    const authorIndex = new Map(index.authors.filter(item => publicReadingPath(item.url,origin,'author')).map(item => [item.handle,item]));
    const message = root.querySelector('[data-reading-status]');
    const tabs = [...root.querySelectorAll('[role=tab]')];
    const savedPanel = root.querySelector('[data-reading-saved]');
    const followingPanel = root.querySelector('[data-reading-following]');
    const tools = root.querySelector('.reading-tools');
    const filter = node('label','Search saved articles','reading-filter');
    const query = node('input');query.type = 'search';query.placeholder = 'Title or author';filter.append(query);
    const savedCards = node('div','','reading-records');savedPanel.append(filter,savedCards);
    let selected = 0;
    function activate(index,focus = false) {
      selected = index;
      tabs.forEach((tab,i) => {tab.setAttribute('aria-selected',String(i === selected));tab.tabIndex = i === selected ? 0 : -1;});
      savedPanel.hidden = selected !== 0;followingPanel.hidden = selected !== 1;
      if (focus) tabs[selected].focus();
    }
    tabs.forEach((tab,i) => {
      tab.addEventListener('click',() => activate(i));
      tab.addEventListener('keydown',event => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        event.preventDefault();
        activate(event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - selected,true);
      });
    });
    root.querySelector('.reading-tabs').hidden = false;
    function emptyState(container,title,body,url,label) {
      const box = node('div','','reading-empty');
      box.append(node('h2',title),node('p',body));
      if (url) box.append(link(label,url));
      container.append(box);
    }
    function articleCard(item,{saved = false,unavailable = false} = {}) {
      const card = node('article','','reading-record');
      const heading = node('h3');
      heading.append(unavailable ? node('span',item.title) : link(item.title,item.url));
      card.append(heading);
      const meta = [item.author,item.date?.slice(0,10)].filter(Boolean).join(' · ');
      if (meta) card.append(node('p',meta,'reader-meta'));
      if (unavailable) card.append(node('p','This article is no longer publicly listed. Your saved reference is kept until you remove it.','reader-unavailable'));
      else if (item.summary) card.append(node('p',item.summary));
      if (saved) card.append(button('Remove saved article',() => {
        if (act(message,() => store.removeArticle(item.url),'Article removed.',removed => store.addArticle(removed))) message.querySelector('button')?.focus();
      }));
      else {const control = saveControl(item,message);if (control) card.append(control);}
      return card;
    }
    renderList = () => {
      if (storageError) {
        message.dataset.storageError = 'true';
        notice(message,storageError);
        const retry = button('Try browser storage again',refresh);
        message.append(retry);tools.hidden = true;savedCards.replaceChildren();followingPanel.replaceChildren();filter.hidden = true;
        return;
      }
      if (message.dataset.storageError) {message.replaceChildren();delete message.dataset.storageError;}
      tools.hidden = false;
      root.querySelector('[data-saved-count]').textContent = state.articles.length;
      root.querySelector('[data-following-count]').textContent = state.authors.length;
      savedCards.replaceChildren();
      filter.hidden = state.articles.length === 0;
      const terms = query.value.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
      const matches = state.articles.filter(item => terms.every(term => (item.title + ' ' + item.author).toLocaleLowerCase().includes(term)));
      if (!state.articles.length) emptyState(savedCards,'A place for your next read.','Choose “Save for later” on an article to keep it here.','/articles/','Find an article →');
      else if (!matches.length) emptyState(savedCards,'No saved articles match.','Try a different title or author.');
      for (const item of matches) savedCards.append(articleCard({...item,...articleIndex.get(item.url)},{saved:true,unavailable:indexAvailable && !articleIndex.has(item.url)}));
      followingPanel.replaceChildren();
      if (!state.authors.length) emptyState(followingPanel,'Find a voice to return to.','Follow an author from their profile. Their latest writing will appear here on this device.','/authors/','Meet the authors →');
      else {
        const list = node('ul','','reading-authors');
        for (const item of state.authors) {
          const current = authorIndex.get(item.handle),row = node('li');
          const name = current?.name || item.name;
          row.append(current || !indexAvailable ? link(name,current?.url || item.url) : node('strong',name));
          if (!current && indexAvailable) row.append(node('span','Profile no longer listed','reader-unavailable'));
          row.append(button('Unfollow ' + name,() => {
            if (act(message,() => store.removeAuthor(item.handle),'Author unfollowed.',removed => store.addAuthor(removed))) message.querySelector('button')?.focus();
          }));
          list.append(row);
        }
        followingPanel.append(list,node('h2','Latest from followed authors'));
        const handles = new Set(state.authors.map(item => item.handle));
        const latest = [...articleIndex.values()].filter(item => handles.has(item.handle)).sort((a,b) => (b.date || '').localeCompare(a.date || '')).slice(0,12);
        if (!latest.length) followingPanel.append(node('p',indexAvailable ? 'No published articles from these authors yet. Come back here after they publish new writing.' : 'The published article index is unavailable. Reload this page to try again.','reading-empty'));
        for (const item of latest) followingPanel.append(articleCard(item));
      }
      root.querySelector('[data-reading-clear]').disabled = !state.articles.length;
      activate(selected);
      syncControls();
    };
    query.addEventListener('input',renderList);
    root.querySelector('[data-reading-clear]').addEventListener('click',() => {
      if (!doc.defaultView.confirm('Clear saved articles in this browser? Authors you follow will stay.')) return;
      act(message,() => store.clearArticles(),'Saved articles cleared.',removed => store.restoreArticles(removed));
    });
    renderList();
  }
  syncControls();
  doc.defaultView.addEventListener('storage',event => {if (event.key === readingKey || event.key === null) refresh();});
}

if (typeof document !== 'undefined') enhanceReading(document);
