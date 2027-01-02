// Index the public Jekyll cards once. Without JS the entire archive stays readable.
(() => {
  const filters = document.getElementById('archive-filters');
  if (!filters) return;
  const query = document.getElementById('archive-query');
  const domain = document.getElementById('archive-domain');
  const picker = document.getElementById('archive-tag');
  const active = document.getElementById('archive-active');
  const clear = document.getElementById('archive-clear');
  const count = document.getElementById('archive-count');
  const list = document.getElementById('archive-list');
  const empty = document.getElementById('archive-empty');
  const pages = document.getElementById('archive-pages');
  const previous = pages.querySelector('[rel=prev]');
  const next = pages.querySelector('[rel=next]');
  const pageNumber = pages.querySelector('span');
  const pageSize = 20;
  const key = value => value.trim().replace(/\s+/g, ' ').toLowerCase();
  const choices = select => new Map([...select.options].slice(1).map(({value}) => [key(value), value]));
  const domains = choices(domain);
  const tags = choices(picker);
  const entries = [...list.querySelectorAll('.story')].map(story => {
    const month = story.closest('[data-archive-month]');
    const links = [...story.querySelectorAll('.story-domain, .story-tag')].map(link => ({
      link, value:key(link.textContent), primary:link.classList.contains('story-domain')
    }));
    return {
      story, month, links,
      search:key([...story.querySelectorAll('h3, p, .byline, .story-domain, .story-tag')].map(item => item.textContent).join(' ')),
      domain:links.find(item => item.primary)?.value,
      tags:new Set(links.filter(item => !item.primary).map(item => item.value))
    };
  });

  let selected = new Set();
  let selectedKey;
  let controlsOpened = entries.length > 1;
  let visible = entries;
  function showCards(cards, primary) {
    // Keep the same nodes (and keyboard focus) while a query has the same results.
    if (cards.length !== visible.length || cards.some((card,i) => visible[i] !== card)) {
      const groups = new Map();
      const focused = list.contains(document.activeElement) && document.activeElement;
      for (const {month,story} of cards) {
        if (!groups.has(month)) groups.set(month, [month.firstElementChild]);
        groups.get(month).push(story);
      }
      for (const [month,children] of groups) month.replaceChildren(...children);
      list.replaceChildren(...groups.keys());
      visible = cards;
      list.dispatchEvent(new Event('archive:render'));
      if (focused) (focused.isConnected ? focused : count).focus({preventScroll:true});
    }
    for (const entry of visible) {
      for (const {link,value,primary:isDomain} of entry.links) {
        const chosen = isDomain ? value === primary : selected.has(value);
        const label = (chosen ? 'Remove filter ' : 'Filter by ') + link.textContent;
        if (link.getAttribute('aria-label') === label) continue;
        link.classList.toggle('is-selected', chosen);
        link.setAttribute('aria-label', label);
      }
    }
  }

  function showRefinements(primary, required) {
    const signature = JSON.stringify([primary,required]);
    if (selectedKey === signature) return;
    selectedKey = signature;
    const remaining = [...tags].filter(([id]) => !selected.has(id));
    const prompt = !tags.size ? 'No tags yet' : !remaining.length ? 'All selected' :
      selected.size ? 'Add tag' : 'All tags';
    picker.replaceChildren(new Option(prompt, ''), ...remaining.map(([, label]) => new Option(label, label)));
    picker.disabled = !remaining.length;
    picker.closest('label').hidden = !tags.size;
    domain.closest('label').hidden = !domains.size;
    active.replaceChildren();
    function chip(label, name, reset, fallback) {
      const index = active.children.length;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.setAttribute('aria-label', name + label);
      remove.textContent = label + ' ×';
      remove.addEventListener('click', () => {
        reset();
        update();
        (active.children[index] || active.lastElementChild || fallback).focus();
      });
      active.append(remove);
    }
    if (primary) chip(domain.value, 'Remove domain ', () => { domain.value = ''; }, domain);
    for (const id of required) chip(tags.get(id), 'Remove filter ', () => selected.delete(id), picker);
  }

  function pageLink(link, number, last) {
    if (number < 1 || number > last) {
      link.removeAttribute('href');
      link.setAttribute('aria-disabled','true');
      return;
    }
    const url = new URL(location.href);
    if (number === 1) url.searchParams.delete('page');
    else url.searchParams.set('page',number);
    url.hash = '';
    link.href = url;
    link.removeAttribute('aria-disabled');
  }

  function render(requested = 1) {
    const primary = key(domain.value);
    const required = [...selected];
    const phrase = key(query.value);
    const words = phrase.split(' ').filter(Boolean);
    const matches = entries.filter(entry => (!primary || entry.domain === primary)
      && required.every(tag => entry.tags.has(tag)) && words.every(word => entry.search.includes(word)));
    const total = matches.length;
    const last = Math.max(1,Math.ceil(total / pageSize));
    if (location.hash.startsWith('#month-')) {
      const monthStart = matches.findIndex(item => item.month.firstElementChild.id === location.hash.slice(1));
      if (monthStart >= 0) requested = Math.floor(monthStart/pageSize) + 1;
    }
    const page = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested,last) : 1;
    const start = (page-1) * pageSize;
    showCards(matches.slice(start,start+pageSize),primary);
    showRefinements(primary,required);
    if (primary || selected.size || phrase) controlsOpened = true;
    filters.hidden = !controlsOpened;
    clear.disabled = !primary && !selected.size && !phrase;
    empty.hidden = !entries.length || total > 0;
    pages.hidden = last === 1;
    if (last > 1) {
      pageLink(previous,page-1,last);
      pageLink(next,page+1,last);
      pageNumber.textContent = 'Page ' + page + ' of ' + last;
    }
    count.textContent = total + ' of ' + entries.length + (entries.length === 1 ? ' article' : ' articles') +
      (last > 1 ? ' · Showing ' + (start+1) + '–' + (start+visible.length) : '');
  }

  function update(replace = false) {
    const url = new URL(location.href);
    if (url.hash.startsWith('#month-')) url.hash = '';
    for (const param of ['page','q','domain','tag']) url.searchParams.delete(param);
    if (query.value.trim()) url.searchParams.set('q', query.value.trim());
    if (domain.value) url.searchParams.set('domain', domain.value);
    for (const id of selected) url.searchParams.append('tag', tags.get(id));
    if (url.href !== location.href) history[replace ? 'replaceState' : 'pushState'](null, '', url);
    render();
  }

  function restore() {
    const params = new URLSearchParams(location.search);
    query.value = (params.get('q') || '').slice(0, 200);
    domain.value = domains.get(key(params.get('domain') || '')) || '';
    selected = new Set(params.getAll('tag').map(key).filter(tag => tags.has(tag)));
    render(Number(params.get('page')));
  }

  domain.addEventListener('change', () => update());
  query.addEventListener('input', () => update(true));
  query.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      count.focus();
    }
  });
  picker.addEventListener('change', () => {
    if (!picker.value) return;
    selected.add(key(picker.value));
    update();
    if (picker.disabled) active.lastElementChild.focus();
  });
  clear.addEventListener('click', () => {
    query.value = '';
    domain.value = '';
    selected.clear();
    update();
    query.focus();
  });
  // Ordinary links still work for a new tab, a bookmark and no-script readers.
  const modified = event => event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0;
  pages.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || modified(event)) return;
    event.preventDefault();
    history.pushState(null, '', link.href);
    restore();
    count.focus({preventScroll:true});
    count.scrollIntoView({block:'start'});
  });
  list.addEventListener('click', event => {
    const link = event.target.closest('.story-domain, .story-tag');
    if (!link || modified(event)) return;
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
})();
