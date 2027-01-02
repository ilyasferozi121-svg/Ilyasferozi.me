import { accountDestinations } from './account-model.js?v=guided-1';
import { bindAccountGestures } from './account-gestures.js?v=universal-1';

const preference = 'ilyas.account.menu.collapsed';
const paths = {
  close:'M6 6l12 12M6 18 18 6', collapse:'M9 6l6 6-6 6M19 4v16', expand:'M15 6l-6 6 6 6M5 4v16',
  chevron:'m6 9 6 6 6-6', public:'M6 18 18 6M7 6h11v11',
  profile:'M12 3a4 4 0 1 0 .01 0M4 21a8 7 0 0 1 16 0',
  'edit-profile':'M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M10 15l1-4 9-9 3 3-9 9z',
  new:'M5 12h14M12 5v14', application:'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
  submissions:'M3 4l18 8-18 8 3-8zM6 12h15',
  drafts:'M3 5h7l3 3h8v12H3zM3 11h18', library:'M4 4h4v16H4zM11 4v16M15 5l5-1 3 15-5 1z',
  out:'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
  'overview':'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  'write':'M5 15 17 3l4 4L9 19l-6 2zM14 6l4 4',
  'articles':'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  'applications':'M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M3 20a7 7 0 0 1 14 0M16 8h6m-3-3v6',
  'guest-articles':'M4 3h16v18H4zM8 8h8m-8 4h8m-8 4h4',
  'authors':'M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M3 20a7 7 0 0 1 14 0M15 10l2 2 5-5',
  'queue':'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
  'accounts':'M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20v-2q0-4 7-4t7 4v2m1-15q6 3 0 6m1 4q4 1 4 5',
  'admins':'M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM8 12l3 3 5-6',
  'activity':'M3 12h4l3-8 4 16 3-8h4',
  'settings':'M3 6h7m4 0h7M3 12h2m4 0h12M3 18h12m4 0h2M10 4h4v4h-4zM5 10h4v4H5zM15 16h4v4h-4z',
  'preferences':'M10 2h4l1 3 2 1 3-.5 2 3.5-2 2v2l2 2-2 3.5-3-.5-2 1-1 3h-4l-1-3-2-1-3 .5L2 15l2-2v-2L2 9l2-3.5 3 .5 2-1zM12 8a4 4 0 1 0 .01 8A4 4 0 0 0 12 8',
  'inbox':'M3 14l3-10h12l3 10v6H3zM3 14h5l2 3h4l2-3h5',
};

function node(tag, className, text = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  if (tag === 'button') element.type = 'button';
  return element;
}

function icon(path) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const shape = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

function control(button, label, path) {
  button.setAttribute('aria-label', label);
  button.title = label;
  button.replaceChildren(icon(path));
}

// The session owns this dialog. Profile editors add temporary sections without
// copying form values or creating another navigation surface.
export function createAccountNavigation({toggle, panel, account, avatar}) {
  const destinations = accountDestinations(account);
  const media = matchMedia('(max-width: 1023px)');
  const lifetime = new AbortController();
  const {signal} = lifetime;
  const home = panel.parentNode;
  const folded = new Set(['Administration']);
  const items = new Map();
  let collapsed = false, contextActive = false, current;
  try { collapsed = localStorage.getItem(preference) === 'collapsed'; } catch {}

  // Keep the panel out of the sticky masthead's stacking context.
  document.body.append(panel);
  const header = node('div', 'account-menu-header');
  const picture = node('span', 'account-avatar');
  picture.setAttribute('aria-hidden', 'true');
  avatar?.(picture, account);
  const identity = node('div', 'account-menu-identity');
  identity.append(node('strong', 'account-menu-name', account.name), node('span', 'account-menu-role', account.role));
  const minimize = node('button', 'account-menu-size');
  const dismiss = node('button', 'account-menu-close');
  control(dismiss, 'Close account menu', paths.close);
  header.append(picture, identity, minimize, dismiss);

  const scroll = node('nav', 'account-menu-scroll');
  scroll.setAttribute('aria-label', 'Account and workspace');
  const footer = node('div', 'account-menu-footer');
  panel.replaceChildren(header, scroll, footer);

  function row(item) {
    const link = node(item.href ? 'a' : 'button', 'settings-nav-item');
    link.dataset.settingsId = item.id;
    link.setAttribute('aria-label', item.label);
    if (item.href) link.href = item.href;
    const label = node('span', 'settings-nav-label', item.label);
    if (item.id === 'drafts' && account.owner) label.append(node('small', '', 'Writing library'));
    const tip = node('span', 'settings-nav-tooltip', item.label);
    tip.setAttribute('aria-hidden', 'true');
    link.append(icon(item.icon || paths[item.id] || paths.overview), label, tip);
    link.addEventListener('click', event => {
      if (item.href && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return;
      close({restoreFocus:!item.onSelect});
      if (item.onSelect) {
        event.preventDefault();
        item.onSelect();
      }
    });
    items.set(item.id, link);
    return link;
  }

  const profile = destinations.find(item => item.id === 'public');
  if (profile) identity.append(row(profile));
  const preferences = destinations.find(item => item.id === 'preferences');
  const settings = destinations.find(item => item.id === 'settings');
  const settingsLinks = node('nav', 'account-menu-settings');
  settingsLinks.setAttribute('aria-label', 'Settings');
  if (preferences) settingsLinks.append(row(preferences));
  if (settings) settingsLinks.append(row(settings));
  footer.append(settingsLinks);
  const signOut = row({id:'out', label:'Sign out'});
  signOut.dataset.signOut = '';
  footer.append(signOut);

  function setExpanded(group, expanded) {
    const button = group.firstElementChild;
    button.setAttribute('aria-expanded', String(expanded));
    button.nextElementSibling.hidden = !expanded && !panel.classList.contains('is-settings-collapsed');
  }

  function addGroup(title, entries) {
    const group = node('section', 'account-menu-group');
    group.dataset.group = title;
    const button = node('button', 'account-group-toggle', title);
    const list = node('div', 'account-group-items');
    list.id = 'account-group-' + entries[0].id;
    button.setAttribute('aria-controls', list.id);
    button.append(icon(paths.chevron));
    button.addEventListener('click', () => {
      if (folded.has(title)) folded.delete(title);
      else folded.add(title);
      setExpanded(group, !folded.has(title));
    });
    for (const entry of entries) list.append(row(entry));
    group.append(button, list);
    scroll.append(group);
    setExpanded(group, !folded.has(title));
  }

  // A profile editor can replace shortcuts that would reopen the same form
  // or duplicate its Back action. The signed-in identity never changes.
  function setItems(sections, activeId, {title = 'Profile settings', omit = []} = {}) {
    if (signal.aborted) return;
    const focused = document.activeElement?.dataset.settingsId;
    for (const link of scroll.querySelectorAll('[data-settings-id]')) items.delete(link.dataset.settingsId);
    scroll.replaceChildren();
    if (sections.length) addGroup(title, sections);
    const groups = new Map();
    for (const item of destinations) {
      if (item === profile || item === preferences || item === settings || omit.includes(item.id)) continue;
      if (item.id === 'new') {
        scroll.append(row(item));
        continue;
      }
      if (!groups.has(item.group)) groups.set(item.group, []);
      groups.get(item.group).push(item);
    }
    for (const [title, entries] of groups) addGroup(title, entries);
    contextActive = sections.length > 0;
    setActive(activeId || routeId());
    if (panel.open) (items.get(focused) || dismiss).focus({preventScroll:true});
  }

  function routeId() {
    const {pathname, hash} = location;
    const match = path => destinations.find(item => item.href === path)?.id;
    return match(pathname + hash) || match(pathname);
  }

  function setActive(id) {
    items.get(current)?.removeAttribute('aria-current');
    current = id;
    const selected = items.get(id);
    if (!selected) return;
    selected.setAttribute('aria-current', 'page');
    const group = selected.closest('.account-menu-group');
    if (group) {
      folded.delete(group.dataset.group);
      setExpanded(group, true);
    }
    reveal();
  }

  // Do not scroll the underlying writing surface when showing the current row.
  function reveal() {
    const selected = items.get(current);
    if (!panel.open || !selected || !scroll.contains(selected) || !selected.offsetHeight) return;
    const row = selected.getBoundingClientRect();
    const box = scroll.getBoundingClientRect();
    if (row.top < box.top) scroll.scrollTop += row.top - box.top - 4;
    if (row.bottom > box.bottom) scroll.scrollTop += row.bottom - box.bottom + 4;
  }

  function applySize() {
    const compact = collapsed && !media.matches;
    panel.classList.toggle('is-settings-collapsed', compact);
    minimize.setAttribute('aria-expanded', String(!compact));
    control(minimize, compact ? 'Expand sidebar' : 'Collapse sidebar', compact ? paths.expand : paths.collapse);
    for (const group of scroll.querySelectorAll('.account-menu-group')) {
      setExpanded(group, !folded.has(group.dataset.group));
    }
    reveal();
  }

  function open() {
    if (signal.aborted || panel.open) return;
    if (media.matches) panel.showModal();
    else panel.show();
    toggle.setAttribute('aria-expanded', 'true');
    scroll.scrollTop = 0;
    setActive(contextActive ? current : routeId());
    (items.get(current) || items.get('profile') || dismiss).focus({preventScroll:true});
  }

  function close({restoreFocus = true} = {}) {
    if (toggle.getAttribute('aria-expanded') !== 'true') return;
    toggle.setAttribute('aria-expanded', 'false');
    if (panel.open) panel.close();
    resetGestures();
    if (restoreFocus) toggle.focus({preventScroll:true});
  }

  const resetGestures = bindAccountGestures({toggle, header, panel, media, open, close, signal});
  toggle.addEventListener('click', () => panel.open ? close() : open(), {signal});
  dismiss.addEventListener('click', () => close(), {signal});
  minimize.addEventListener('click', () => {
    collapsed = !collapsed;
    try { localStorage.setItem(preference, collapsed ? 'collapsed' : 'expanded'); } catch {}
    applySize();
  }, {signal});

  panel.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  }, {signal});
  // A native close event can arrive after a new open.
  panel.addEventListener('close', () => { if (!panel.open) close(); }, {signal});
  panel.addEventListener('click', event => {
    if (event.target === panel && event.clientX < panel.getBoundingClientRect().left) close();
  }, {signal});
  // The resize button replaces its SVG during a click. Check the original
  // path because its target may no longer be a child of the dialog.
  function outside(event) {
    if (media.matches || !panel.open) return;
    const path = event.composedPath();
    if (!path.includes(panel) && !path.includes(toggle)) close({restoreFocus:false});
  }
  document.addEventListener('click', outside, {signal});
  document.addEventListener('focusin', outside, {signal});
  document.addEventListener('keydown', event => {
    if (!panel.open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (media.matches && event.key === 'Tab') {
      const controls = [...panel.querySelectorAll('button,a[href]')].filter(el => el.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
  }, {signal});

  function positionTip(link) {
    if (!link || !collapsed || media.matches) return;
    const tip = link.querySelector('.settings-nav-tooltip');
    const box = link.getBoundingClientRect();
    const bounds = scroll.contains(link) ? scroll.getBoundingClientRect() : panel.getBoundingClientRect();
    tip.style.visibility = box.bottom < bounds.top || box.top > bounds.bottom ? 'hidden' : '';
    tip.style.top = box.top + box.height / 2 + 'px';
    tip.style.right = innerWidth - panel.getBoundingClientRect().left + 10 + 'px';
  }
  for (const event of ['mouseover', 'focusin']) {
    panel.addEventListener(event, e => positionTip(e.target.closest('.settings-nav-item')), {signal});
  }
  function updateTips() {
    for (const link of panel.querySelectorAll('.settings-nav-item:is(:hover,:focus)')) positionTip(link);
  }
  scroll.addEventListener('scroll', updateTips, {signal});
  window.addEventListener('resize', () => { reveal(); updateTips(); }, {signal});
  media.addEventListener('change', () => { close(); applySize(); }, {signal});
  function dispose() {
    close({restoreFocus:false});
    lifetime.abort();
    items.clear();
    panel.replaceChildren();
    panel.classList.remove('is-settings-collapsed');
    home.append(panel);
  }

  applySize();
  setItems([]);
  return {
    open, close, dispose, destinations, setActive, setItems,
    get isOpen() { return panel.open; },
    get isCollapsed() { return collapsed && !media.matches; }
  };
}
