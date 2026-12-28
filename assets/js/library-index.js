// Optional labels for the editor's permission-filtered file list. If the page
// is stale or the index is unavailable, the editor can still use filenames.
export function publishedIndex(source = document.getElementById('library-index')) {
  const index = new Map();
  if (!source) return index;
  let rows;
  try { rows = JSON.parse(source.textContent); }
  catch { return index; }
  if (!Array.isArray(rows)) return index;
  for (const row of rows) {
    if (!row || typeof row.path !== 'string' || typeof row.title !== 'string' || !row.title.trim()) continue;
    const {path, title, date, url, publication} = row;
    if (!/^_posts\/\d{4}-\d{2}-\d{2}-[^/\\\u0000-\u001f]+\.(md|markdown|html)$/i.test(path) || path.includes('..')) continue;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof url !== 'string') continue;
    if (publication !== 'Perspectives' && publication !== 'My Writing') continue;
    const origin = publication === 'Perspectives' ? source.dataset?.journal : source.dataset?.portfolio;
    let target;
    try { target = new URL(url); }
    catch { continue; }
    if (target.protocol !== 'https:' || target.origin !== origin || target.username || target.password) continue;
    index.set(path, {title: title.trim(), date, url: target.href, publication});
  }
  return index;
}
