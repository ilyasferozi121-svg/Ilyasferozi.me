// The full directory and article list are rendered by Jekyll. JavaScript adds
// filters and pagination without making the public profile depend on it.
const text = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase();

export function matchingRecords(records, {query = '', domain = '', tag = ''} = {}) {
  const words = text(query).trim().split(/\s+/u).filter(Boolean);
  return records.filter(record => words.every(word => text(record.search).includes(word)) &&
    (!domain || record.domain === domain) && (!tag || record.tags.includes(tag)));
}

export function orderedRecords(records, order = 'newest') {
  return [...records].sort((a, b) => (order === 'oldest' ? 1 : -1) * a.date.localeCompare(b.date));
}

export function recordsPage(records, page = 1, size = 9) {
  const count = Math.max(1, Math.ceil(records.length / size));
  const current = Math.max(1, Math.min(count, page));
  return {items: records.slice((current - 1) * size, current * size), page: current, count};
}

function options(select, values) {
  for (const value of [...new Set(values)].filter(Boolean).sort((a, b) => a.localeCompare(b))) {
    const option = document.createElement('option');
    option.value = option.textContent = value;
    select.append(option);
  }
}

function tags(node) {
  try {
    const values = JSON.parse(node.dataset.tags || '[]');
    return Array.isArray(values) ? values.filter(value => typeof value === 'string') : [];
  } catch { return []; }
}

export function enhanceWriting(root) {
  const form = root.querySelector('[data-author-filters]');
  const list = root.querySelector('[data-author-list]');
  if (!form || !list) return;
  const records = [...list.querySelectorAll('[data-author-article]')].map(node => ({
    node, search: [node.dataset.search || node.dataset.title, ...tags(node)].join(' '), date: node.dataset.date || '',
    domain: node.dataset.domain || '', tags: tags(node)
  }));
  if (!records.length) return;
  const status = root.querySelector('[data-author-results]');
  const empty = root.querySelector('[data-author-empty]');
  const paging = root.querySelector('[data-author-paging]');
  const previous = root.querySelector('[data-author-previous]');
  const next = root.querySelector('[data-author-next]');
  const position = root.querySelector('[data-author-position]');
  const query = form.elements.namedItem('query');
  const domain = form.elements.namedItem('domain');
  const tag = form.elements.namedItem('tag');
  const order = form.elements.namedItem('order');
  options(domain, records.map(record => record.domain));
  options(tag, records.flatMap(record => record.tags));
  domain.closest('label').hidden = domain.options.length < 3;
  tag.closest('label').hidden = tag.options.length < 3;
  const params = new URL(location.href).searchParams;
  query.value = (params.get('q') || '').slice(0,200);
  domain.value = [...domain.options].some(option => option.value === params.get('domain')) ? params.get('domain') : '';
  tag.value = [...tag.options].some(option => option.value === params.get('tag')) ? params.get('tag') : '';
  order.value = params.get('order') === 'oldest' ? 'oldest' : 'newest';
  let page = Math.max(1,Math.min(10000,Number.parseInt(params.get('page'),10) || 1));
  function retainFilters() {
    const url = new URL(location.href);
    for (const [key,value] of Object.entries({q:query.value.trim(),domain:domain.value,tag:tag.value,order:order.value === 'oldest' ? 'oldest' : '',page:page > 1 ? String(page) : ''})) {
      if (value) url.searchParams.set(key,value); else url.searchParams.delete(key);
    }
    history.replaceState(null,'',url.pathname + url.search + url.hash);
  }
  function render() {
    const matches = orderedRecords(matchingRecords(records, {
      query: query.value, domain: domain.value, tag: tag.value
    }), order.value);
    const result = recordsPage(matches, page);
    page = result.page;
    const visible = new Set(result.items);
    for (const record of orderedRecords(records, order.value)) {
      record.node.hidden = !visible.has(record);
      list.append(record.node);
    }
    status.textContent = `${matches.length} ${matches.length === 1 ? 'article' : 'articles'}${matches.length > 9 ? ` · Page ${page} of ${result.count}` : ''}`;
    empty.hidden = matches.length !== 0;
    paging.hidden = result.count < 2;
    previous.disabled = page === 1;
    next.disabled = page === result.count;
    position.textContent = `Page ${page} of ${result.count}`;
    retainFilters();
  }
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', () => { page = 1; render(); });
  form.addEventListener('change', () => { page = 1; render(); });
  form.addEventListener('reset', event => {
    event.preventDefault();
    query.value = '';
    domain.value = tag.value = '';
    order.value = 'newest';
    page = 1;
    render();
  });
  function changePage(direction) {
    page += direction;
    render();
    // Move keyboard/screen-reader reading order to the new content as well as
    // the viewport; keeping focus on the old paging button skips that content.
    list.querySelector('[data-author-article]:not([hidden]) h3 a')?.focus({preventScroll:true});
    list.scrollIntoView({block:'start'});
  }
  previous.addEventListener('click', () => changePage(-1));
  next.addEventListener('click', () => changePage(1));
  form.hidden = false;
  render();
}

export function enhanceDirectory(root) {
  const form = root.querySelector('[data-directory-filters]');
  const list = root.querySelector('[data-directory-list]');
  if (!form || !list) return;
  const cards = [...list.querySelectorAll('[data-author-card]')];
  if (!cards.length) return;
  const query = form.elements.namedItem('query');
  const subject = form.elements.namedItem('subject');
  const status = root.querySelector('[data-directory-results]');
  const empty = root.querySelector('[data-directory-empty]');
  options(subject, cards.flatMap(tags));
  subject.closest('label').hidden = subject.options.length < 3;
  function render() {
    let count = 0;
    const words = text(query.value).trim().split(/\s+/u).filter(Boolean);
    for (const card of cards) {
      card.hidden = !(words.every(word => text(card.dataset.search).includes(word)) &&
        (!subject.value || tags(card).includes(subject.value)));
      if (!card.hidden) count++;
    }
    status.textContent = `${count} ${count === 1 ? 'author' : 'authors'}`;
    empty.hidden = count !== 0;
  }
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('input', render);
  form.addEventListener('change', render);
  form.addEventListener('reset', event => {
    event.preventDefault();
    query.value = subject.value = '';
    render();
  });
  form.hidden = false;
  render();
}

export function enhanceProfileNavigation(nav) {
  const active = nav.querySelector('[aria-current="page"]');
  if (!active) return;
  function showCurrent() {
    if (nav.scrollWidth <= nav.clientWidth) return;
    const bounds = nav.getBoundingClientRect();
    const selected = active.getBoundingClientRect();
    if (selected.left < bounds.left) nav.scrollLeft += selected.left - bounds.left - 8;
    else if (selected.right > bounds.right) nav.scrollLeft += selected.right - bounds.right + 8;
  }
  // Adjust only the local tab strip; scrollIntoView would move the entire
  // profile past its introduction on first arrival.
  requestAnimationFrame(showCurrent);
  document.fonts?.ready.then(showCurrent);
  window.addEventListener('resize', showCurrent, {passive:true});
}

if (typeof document !== 'undefined') {
  document.querySelectorAll('.author-tabs').forEach(enhanceProfileNavigation);
  document.querySelectorAll('[data-author-writing]').forEach(enhanceWriting);
  document.querySelectorAll('[data-author-directory]').forEach(enhanceDirectory);
}
