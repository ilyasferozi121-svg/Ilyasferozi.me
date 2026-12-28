// The Jekyll list is the source of truth. Only enhance the public archive.
(() => {
  const filters = document.getElementById('archive-filters');
  if (!filters) return;
  const domain = document.getElementById('archive-domain');
  const picker = document.getElementById('archive-tag');
  const active = document.getElementById('archive-active');
  const clear = document.getElementById('archive-clear');
  const count = document.getElementById('archive-count');
  const list = document.getElementById('archive-list');
  const empty = document.getElementById('archive-empty');
  const key = value => value.trim().replace(/\s+/g, ' ').toLowerCase();
  const choices = select => new Map([...select.options].slice(1).map(({value}) => [key(value), value]));
  const domains = choices(domain);
  const tags = choices(picker);
  const entries = [...list.querySelectorAll('.story')].map(story => ({
    story,
    domain: key(story.querySelector('.story-domain')?.textContent || ''),
    tags: new Set([...story.querySelectorAll('.story-tag')].map(link => key(link.textContent)))
  }));

  let selected = new Set();
  function render() {
    const primary = key(domain.value);
    const required = [...selected];
    let total = 0;
    for (const entry of entries) {
      const visible = (!primary || entry.domain === primary) && required.every(tag => entry.tags.has(tag));
      entry.story.hidden = !visible;
      if (visible) total++;
    }
    for (const link of list.querySelectorAll('.story-domain, .story-tag')) {
      const value = key(link.textContent);
      const chosen = link.matches('.story-domain') ? value === primary : selected.has(value);
      link.classList.toggle('is-selected', chosen);
      link.setAttribute('aria-label', (chosen ? 'Remove filter ' : 'Filter by ') + link.textContent);
    }
    const remaining = [...tags].filter(([id]) => !selected.has(id));
    const prompt = !tags.size ? 'No tags yet' : !remaining.length ? 'All tags selected' :
      selected.size ? 'Add another tag' : 'All tags';
    picker.replaceChildren(new Option(prompt, ''), ...remaining.map(([, label]) => new Option(label, label)));
    picker.disabled = !remaining.length;
    active.replaceChildren();
    for (const id of selected) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove filter ' + tags.get(id));
      remove.textContent = tags.get(id) + ' ×';
      remove.addEventListener('click', () => {
        const index = required.indexOf(id);
        selected.delete(id);
        update();
        (active.children[index] || active.lastElementChild || picker).focus();
      });
      active.append(remove);
    }
    clear.disabled = !primary && !selected.size;
    empty.hidden = !entries.length || total > 0;
    count.textContent = entries.length
      ? total + ' of ' + entries.length + (entries.length === 1 ? ' article' : ' articles')
      : 'No published articles yet';
  }

  function update() {
    const url = new URL(location.href);
    url.searchParams.delete('domain');
    url.searchParams.delete('tag');
    if (domain.value) url.searchParams.set('domain', domain.value);
    for (const id of selected) url.searchParams.append('tag', tags.get(id));
    if (url.href !== location.href) history.pushState(null, '', url);
    render();
  }

  function restore() {
    const params = new URLSearchParams(location.search);
    domain.value = domains.get(key(params.get('domain') || '')) || '';
    selected = new Set(params.getAll('tag').map(key).filter(tag => tags.has(tag)));
    render();
  }

  domain.addEventListener('change', update);
  picker.addEventListener('change', () => {
    if (!picker.value) return;
    selected.add(key(picker.value));
    update();
    if (picker.disabled) active.lastElementChild.focus();
  });
  clear.addEventListener('click', () => {
    domain.value = '';
    selected.clear();
    update();
    domain.focus();
  });
  // Keep ordinary links for no-script readers and opening a topic in another tab.
  list.addEventListener('click', event => {
    const link = event.target.closest('.story-domain, .story-tag');
    if (!link || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    const id = key(link.textContent);
    if (link.matches('.story-domain')) domain.value = key(domain.value) === id ? '' : domains.get(id);
    else if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    update();
  });
  window.addEventListener('popstate', restore);
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
  restore();
  filters.hidden = false;
})();
