// Only fetch the public catalogue on demand. Queries stay in this tab.
(() => {
  const dialog = document.getElementById('journal-search');
  const trigger = document.querySelector('.pub-find');
  if (!trigger || !dialog?.showModal) return;

  const query = dialog.querySelector('#find-query');
  const status = dialog.querySelector('.find-status');
  const list = dialog.querySelector('#find-results');
  const retry = dialog.querySelector('.find-retry');
  const more = dialog.querySelector('.find-more');
  const base = dialog.dataset.index.replace(/\/search\.json$/, '');
  const normalize = text => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
  let catalogue, loading = false, matches = [], shown = 0;

  function build({articles, topics, authors, tags}) {
    const entries = [];
    function add(type, path, title, detail = '', extra = '') {
      if (!path.startsWith('/') || new URL(path, location.href).origin !== location.origin) return;
      entries.push({type, path, title, detail, heading:normalize(title),
        terms:normalize([title, type, detail, extra].join(' '))});
    }
    add('Guide', base + '/topics/ports-and-coastal-livelihoods/', 'Ports and coastal livelihoods', 'Our first collection', 'Makran fishing Balochistan harbour trade maritime security');
    add('Write', base + '/publish/#pitch-builder', 'Draft a pitch', 'Prepare an idea for the editor', 'submit submission proposal');
    add('Journal', base + '/about/', 'About Perspectives', 'Editorial approach, rights and corrections', 'Mohammad Ilyas Pakistan Balochistan');
    add('Write', base + '/publish/', 'Contributor guidelines', 'Length, language, fees and editorial review', 'payment submit publish');
    add('Library', base + '/reading-list/', 'Reading list', 'Saved articles and authors you follow');
    add('Journal', base + '/feed.xml', 'RSS feed', 'Follow new articles in a feed reader');
    for (const item of articles) {
      const detail = [item.author, item.domain, item.date.slice(0, 4)].filter(Boolean).join(' · ');
      add('Article', item.url, item.title, detail, [item.summary, ...(item.tags || [])].join(' '));
    }
    for (const person of authors) add('Author', person.url, person.name, person.headline);
    for (const topic of topics) add('Topic', base + '/topics/#domain-' + topic.slug, topic.name, topic.text, topic.question);
    for (const tag of tags) add('Tag', base + '/articles/?tag=' + encodeURIComponent(tag), tag);
    return entries;
  }

  function showMore(focus = false) {
    const start = shown;
    for (const item of matches.slice(start, start + 8)) {
      const li = document.createElement('li');
      const link = document.createElement('a');
      link.href = item.path;
      const type = document.createElement('span');
      type.textContent = item.type;
      const text = document.createElement('strong');
      text.textContent = item.title;
      if (item.detail) {
        const sub = document.createElement('small');
        sub.textContent = item.detail;
        text.append(sub);
      }
      link.append(type, text);
      li.append(link);
      list.append(li);
      shown++;
    }
    more.hidden = shown === matches.length;
    if (focus) list.children[start]?.firstElementChild.focus();
  }

  function render() {
    if (!catalogue) return;
    const input = normalize(query.value);
    const words = input.split(/\s+/);
    const rank = entry => entry.heading === input ? 0 : entry.heading.startsWith(input) ? 1 : entry.heading.includes(input) ? 2 : 3;
    matches = input ? catalogue.filter(entry => words.every(word => entry.terms.includes(word)))
      .sort((a,b) => rank(a) - rank(b)) : catalogue.slice(0, 3);
    status.textContent = !input ? 'Start here' : !matches.length ? 'No matches. Try a shorter phrase or browse below.'
      : matches.length + (matches.length === 1 ? ' result' : ' results');
    list.replaceChildren();
    shown = 0;
    showMore();
  }

  async function load() {
    if (loading || catalogue) return;
    loading = true;
    retry.hidden = true;
    status.textContent = 'Loading the journal index…';
    try {
      const response = await fetch(dialog.dataset.index, {credentials:'omit'});
      if (!response.ok) throw new Error();
      catalogue = build(await response.json());
      render();
    } catch {
      status.textContent = 'Search is unavailable. You can still browse the journal below.';
      retry.hidden = false;
    } finally {
      loading = false;
    }
  }

  function open() {
    dialog.showModal();
    query.focus();
    query.select();
    load();
  }
  trigger.hidden = false;
  trigger.addEventListener('click', open);
  dialog.querySelector('.find-close').addEventListener('click', () => dialog.close());
  retry.addEventListener('click', () => { query.focus(); load(); });
  more.addEventListener('click', () => showMore(true));
  query.addEventListener('input', render);
  dialog.addEventListener('click', event => {
    if (event.target.closest('a')) dialog.close();
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
  dialog.addEventListener('keydown', event => {
    if (event.isComposing) return;
    // Search inputs otherwise consume the first Escape just to clear their value.
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
      return;
    }
    const links = Array.from(list.querySelectorAll('a'));
    const current = links.indexOf(event.target);
    if (event.target === query && event.key === 'Enter' && query.value.trim()) {
      event.preventDefault();
      links[0]?.click();
    } else if ((event.target === query || current >= 0) && ['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const next = current + (event.key === 'ArrowDown' ? 1 : -1);
      (links[next] || query).focus();
    }
  });
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || event.altKey ||
        event.target.closest('input,textarea,select,[contenteditable]') || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    open();
  });
})();
