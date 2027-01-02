import {createReadingStore, publicReadingPath, readingKey} from './reading-store.js?v=reliable-1';

// Reuse the rendered title, link and date instead of duplicating them in a long archive.
function articleFor(host) {
  const card = host.closest('.story, .lead');
  const link = card?.querySelector('.story-title a, h1 a');
  const url = publicReadingPath(link?.href, location.origin);
  const title = link?.textContent.trim();
  if (!title || !url) return null;
  return {url, title, handle:host.dataset.handle, author:host.dataset.author,
    date:card.querySelector('.byline time')?.dateTime || ''};
}

function setup() {
  const archive = document.getElementById('archive-list');
  if (!document.querySelector('.story-save') && !archive) return;
  let storage;
  try { storage = window.localStorage; } catch { /* Show the store's message on an attempted save. */ }
  const store = createReadingStore({storage, origin:location.origin});

  function refresh() {
    let saved;
    try { saved = new Set(store.read().articles.map(item => item.url)); }
    catch { saved = new Set(); }
    for (const host of document.querySelectorAll('.story-save')) {
      const article = articleFor(host);
      if (!article) continue;
      const button = host.querySelector('button');
      const pressed = saved.has(article.url);
      if (button.getAttribute('aria-pressed') === String(pressed)) continue;
      button.setAttribute('aria-pressed', String(pressed));
      button.setAttribute('aria-label', (pressed ? 'Remove saved article: ' : 'Save article: ') + article.title);
      button.querySelector('span').textContent = pressed ? 'Saved' : 'Save';
      host.querySelector('[aria-live]').textContent = '';
      host.hidden = false;
    }
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('.story-save button');
    if (!button) return;
    const host = button.closest('.story-save');
    const article = articleFor(host);
    if (!article) return;
    const message = host.querySelector('[aria-live]');
    const remove = button.getAttribute('aria-pressed') === 'true';
    try {
      if (remove) store.removeArticle(article.url);
      else store.addArticle(article);
      refresh();
      message.textContent = remove ? 'Removed from your reading list.' : 'Saved in this browser.';
    } catch (error) { message.textContent = error.message; }
  });

  // The archive mounts only the current page, including after Back and Forward.
  archive?.addEventListener('archive:render', refresh);
  window.addEventListener('storage', event => {
    if (event.key === readingKey || event.key === null) refresh();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  refresh();
}

setup();
