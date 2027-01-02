// Public article references only. Nothing here identifies a signed-in account.
export const readingKey = 'perspectives.reading.v1';
const handles = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/;
const clean = (value, limit) => typeof value === 'string' ? value.trim().slice(0,limit) : '';
const empty = () => ({version:1,articles:[],authors:[]});
const failure = (message, code = 'storage-unavailable') => Object.assign(new Error(message),{code});

export function publicReadingPath(value, origin, type = 'article') {
  if (typeof value !== 'string' || /[\\\x00-\x20]/.test(value)) return '';
  try {
    const url = new URL(value,origin);
    if (url.origin !== origin || url.username || url.password || /%2e|%2f|%5c/i.test(url.pathname)) return '';
    const pattern = type === 'author' ? /^\/authors\/[a-z0-9-]+\/$/ : /^\/blogs\/[\w%.-]+\/$/;
    return pattern.test(url.pathname) && !url.pathname.includes('..') ? url.pathname : '';
  } catch { return ''; }
}

function article(input, origin) {
  const url = publicReadingPath(input?.url,origin);
  const title = clean(input?.title,300);
  if (!url || !title) return null;
  return {url,title,handle:typeof input.handle === 'string' && handles.test(input.handle) ? input.handle : '',author:clean(input.author,120),
    date:clean(input.date,40),savedAt:clean(input.savedAt,40)};
}
function author(input, origin) {
  const url = publicReadingPath(input?.url,origin,'author');
  const name = clean(input?.name,120), handle = clean(input?.handle,40);
  if (!url || !name || !handles.test(handle) || url !== '/authors/' + handle + '/') return null;
  return {handle,name,url,followedAt:clean(input.followedAt,40)};
}
function unique(values,key) { return [...new Map(values.filter(Boolean).map(value => [value[key],value])).values()]; }

function parseList(raw,origin,strict = false) {
  let value;
  try { if (typeof raw === 'string' && raw.length <= 400000) value = JSON.parse(raw); } catch {}
  if (!value || value.version !== 1 || !Array.isArray(value.articles) || !Array.isArray(value.authors))
    throw failure('Your reading list could not be read. Existing browser data has not been changed.','invalid-data');
  const state = {version:1,articles:unique(value.articles.slice(0,200).map(item => article(item,origin)),'url'),
    authors:unique(value.authors.slice(0,100).map(item => author(item,origin)),'handle')};
  // Public pages can display valid references even when a record is corrupt.
  // A merge must never overwrite either copy with a truncated subset.
  if (strict && (state.articles.length !== value.articles.length || state.authors.length !== value.authors.length))
    throw failure('A reading list contains invalid or repeated entries.','invalid-data');
  return state;
}

export function mergeReadingLists(browser,account,origin) {
  const local = browser === null ? empty() : parseList(browser,origin,true);
  const remote = account === null ? empty() : parseList(account,origin,true);
  const articles = unique([...remote.articles,...local.articles],'url');
  const authors = unique([...remote.authors,...local.authors],'handle');
  if (articles.length > 200 || authors.length > 100)
    throw failure('The combined reading list is too large.','list-full');
  return {version:1,articles,authors};
}

export function createReadingStore({storage,origin} = {}) {
  function read() {
    let raw;
    try { raw = storage?.getItem(readingKey); }
    catch { throw failure('Browser storage is unavailable. Enable local storage to save reading on this device.'); }
    if (!storage) throw failure('Browser storage is unavailable. Enable local storage to save reading on this device.');
    return raw ? parseList(raw,origin) : empty();
  }
  function change(edit) {
    const state = read();
    const result = edit(state);
    try { storage.setItem(readingKey,JSON.stringify(state)); }
    catch { throw failure('Could not save in this browser. Your previous reading list has not been changed. Check browser storage or available space.'); }
    return {state,result};
  }
  function addArticle(input) {
    const record = article(input,origin);
    if (!record) throw failure('This article cannot be saved.','invalid-reference');
    return change(state => {
      if (state.articles.some(item => item.url === record.url)) return record;
      if (state.articles.length >= 200) throw failure('Your list holds 200 articles. Remove an article before saving another.','list-full');
      record.savedAt ||= new Date().toISOString();
      state.articles.unshift(record);
      return record;
    });
  }
  function addAuthor(input) {
    const record = author(input,origin);
    if (!record) throw failure('This author cannot be followed.','invalid-reference');
    return change(state => {
      if (state.authors.some(item => item.handle === record.handle)) return record;
      if (state.authors.length >= 100) throw failure('You follow 100 authors. Unfollow an author before adding another.','list-full');
      record.followedAt ||= new Date().toISOString();
      state.authors.unshift(record);
      return record;
    });
  }
  return {read,addArticle,addAuthor,
    removeArticle(url) {return change(state => {const item = state.articles.find(item => item.url === url);state.articles = state.articles.filter(item => item.url !== url);return item;});},
    removeAuthor(handle) {return change(state => {const item = state.authors.find(item => item.handle === handle);state.authors = state.authors.filter(item => item.handle !== handle);return item;});},
    clearArticles() {return change(state => {const previous = state.articles;state.articles = [];return previous;});},
    restoreArticles(records) {return change(state => {
      const merged = unique([...records.map(value => article(value,origin)),...state.articles],'url');
      if (merged.length > 200) throw failure('There is not enough room to restore all articles.','list-full');
      state.articles = merged;
    });}
  };
}
