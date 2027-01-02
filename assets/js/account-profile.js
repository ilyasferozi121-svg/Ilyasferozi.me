import { mountAccount, avatar } from './account-session.js?v=reliable-1';
import { articleGroups, labels, publisherState } from './account-model.js?v=guided-1';
import { read } from './desk-access.js?v=profiles-2';
import { mountReadingSync } from './reading-sync.js?v=reading-1';

const welcome = document.querySelector('#profile-welcome');
const page = document.querySelector('#private-profile');
const home = document.querySelector('#profile-home');
const preferences = document.querySelector('#account-settings');
const title = document.title;
const settingsTitle = 'Account settings · Perspectives';
const paths = {
  pen:'m14 5 5 5M4 20l4-1L21 6l-4-4L4 15z',
  folder:'M2 6V4h7l2 3h11v13H2zM2 10h20',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  inbox:'M3 14l3-10h12l3 10v6H3zM3 14h5l2 3h4l2-3h5',
  queue:'M12 2a10 10 0 1 0 .01 0M12 7v5l4 2',
  team:'M9 4a4 4 0 1 0 .01 0M2 21a7 7 0 0 1 14 0M16 4q6 4 0 8m2 3q4 1 4 6',
  user:'M12 3a4.5 4.5 0 1 0 .01 0M4 21a8 7 0 0 1 16 0',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z',
  shield:'M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM8 12l3 3 5-6',
  dashboard:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  note:'M3 4h18v13H10l-6 4v-4H3zM8 9h8M8 13h4',
  camera:'M2 7h5l2-3h6l2 3h5v13H2zM12 9a4 4 0 1 0 .01 0',
  log:'M3 4h18v16H3zM7 9h10M7 13h7',
  send:'m3 4 19 8-19 8 3-8zM6 12h16'
};

function el(tag, text = '', cls = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  if (cls) element.className = cls;
  return element;
}
function link(text, href, cls = '') {
  const a = el('a',text,cls);
  a.href = href;
  return a;
}
function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path = document.createElementNS(svg.namespaceURI,'path');
  path.setAttribute('d',paths[key]);
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  svg.append(path);
  return svg;
}

function card(title, tools, description = '') {
  const box = el('section','','profile-card');
  box.append(el('h2',title));
  if (description) box.append(el('p',description,'profile-card-description'));
  for (const [label,url,symbol] of tools.filter(Boolean)) {
    const item = link('',url,'profile-tool');
    item.append(icon(symbol),el('span',label));
    box.append(item);
  }
  return box;
}
function metric(label, value, url) {
  const item = link('',url,'profile-count');
  if (label === 'Publisher') {
    item.classList.add('profile-count-status');
    item.dataset.state = String(value).toLowerCase().replaceAll(' ','-');
  }
  item.append(el('strong',String(value)),el('span',label));
  return item;
}
function identity(account) {
  const head = el('header','','profile-identity');
  const photo = el('div','','account-avatar');
  avatar(photo,account);
  const info = el('div','','profile-identity-copy');
  info.append(el('span',account.role,'profile-role'),el('h1',account.name));
  const data = account.profile?.data;
  const subtitle = [data?.headline,data?.institution].filter(Boolean).join(' · ');
  if (subtitle) info.append(el('p',subtitle));
  if (account.publicUrl) info.append(link('View public profile',account.publicUrl));
  if (data?.bio) {
    const bio = el('details');
    bio.append(el('summary','About me'),el('p',data.bio));
    info.append(bio);
  }
  const settings = link('', '/profile/#settings', 'profile-settings-link');
  settings.append(icon('settings'),el('span','Account settings'));
  info.append(settings);
  head.append(photo,info);
  if (account.ready && (account.author || account.owner))
    head.append(link(account.owner ? '+ Personal article' : '+ New article',
      account.owner ? '/write/#new' : '/contribute/#new','btn'));
  return head;
}

function staffCards(owner) {
  const writing = [
    ['Writing desk','/write/','pen'],['Drafts and backups','/write/#drafts','folder']
  ];
  return [
    owner && card('My Portfolio', [
      ...writing, ['My Writing','/admin/#articles','book'],
      ['Preview portfolio','https://ilyasferozi.me/','user']
    ],'Your personal writing and public website.'),
    card('Perspectives', [
      !owner && ['Editorial drafts and backups','/write/#drafts','folder'],
      ['Profile requests','/contribute/#applications','team'],['Review inbox','/contribute/#review','inbox'],
      ['Guest articles','/admin/#guest-articles','book'],['Authors','/admin/#authors','pen']
    ],'Review writing and support contributors.'),
    card('Administration', [
      ['Dashboard','/admin/','dashboard'],[owner ? 'Publishing queue' : 'My publishing queue','/admin/#queue','queue'],
      ['User accounts','/admin/#accounts','team'],owner && ['Administrators','/admin/#admins','shield'],
      ['Publication settings','/admin/#settings','settings'],['Activity log','/admin/#activity','log'],
      [owner ? 'Security and access' : 'Protect your account','/admin/?security#settings','shield']
    ],'Access, publishing and site settings.')
  ].filter(Boolean);
}

function authorCards(account, request) {
  const locked = ['pending','publishing'].includes(request?.status);
  return [
    card(account.admin ? 'My contributions' : 'My writing at Perspectives', [
      ['My drafts','#drafts','folder'],['Submitted articles','#submissions','send'],
      ['Published articles','#published','book'],['Editorial feedback','#feedback','note']
    ],'Drafts, published work and editorial feedback.'),
    card('Author profile', [
      [locked ? 'View profile request' : 'Edit profile','/contribute/#profile','user'],
      !locked && ['Change profile picture','/contribute/#photo','camera'],
      account.admin ? ['New submission','/contribute/#new','pen'] :
        ['Google account security','https://myaccount.google.com/security','shield']
    ],'Your introduction to readers and editors.')
  ];
}

function applicationBox(request, settings) {
  const box = el('section','','profile-card application-card');
  const locked = ['pending','publishing'].includes(request?.status);
  box.append(el('h2','Author application'),el('span',labels[request?.status] || 'Not started','profile-role'));
  const description = locked ? 'Your profile is with the editors. Check here for a decision.' :
    settings?.applications === false ? 'Applications are paused. You can still save a draft.' :
    'Start with a picture and a short introduction. Save a private draft, then send it for review when you’re ready. Approval lets you submit articles.';
  box.append(el('p',description));
  if (request?.feedback) box.append(el('p','Editor feedback — ' + request.feedback,'profile-feedback'));
  box.append(link(locked ? 'View application' : request ? 'Continue application' : 'Complete your profile',
    '/contribute/#profile','btn'));
  return box;
}

// Approved submissions and deployed articles are distinct. Published writing
// comes from Jekyll's current post index, scoped to the approved author handle.
function writingList(group, groups, published, hasMore) {
  const views = {
    drafts:['My drafts',groups.drafts,'No drafts yet.'],
    submissions:['Submitted articles',groups.submissions,'No submitted articles yet.'],
    feedback:['Editorial feedback',groups.feedback,'No feedback yet.'],
    published:['Published articles',published,'No published articles yet.']
  };
  const section = el('section','','profile-card writing-list');
  section.id = group;
  section.tabIndex = -1;
  const [title,items,empty] = views[group];
  section.append(el('h2',title));
  if (!items.length && hasMore) section.append(el('p','No feedback in the loaded entries. Check more entries below.'));
  else if (!items.length) {
    const messages = {
      drafts:'Start an article and save a draft to return to it here.',
      submissions:'Articles you send to the editors will appear here.',
      published:'Your articles will appear here after publication.',
      feedback:'An editor’s comments and decisions will appear here.'
    };
    const state = el('div','','profile-empty');
    state.append(icon(group === 'drafts' ? 'folder' : group === 'published' ? 'book' : 'inbox'),
      el('strong',empty),el('p',messages[group]));
    if (group === 'drafts') state.append(link('New article','/contribute/#new','btn secondary'));
    section.append(state);
  }
  for (const item of items) {
    if (group === 'published') {
      section.append(link(item.textContent,item.href,'profile-tool'));
      continue;
    }
    const url = item.kind === 'profile' ? '/contribute/#profile' : '/contribute/#item-' + encodeURIComponent(item.id);
    const row = link('',url,'profile-tool');
    const main = el('span',item.data.title || item.data.name || 'Untitled draft');
    if (item.feedback) main.append(el('small',item.feedback));
    row.append(main,el('span',labels[item.status] || 'Submitted','profile-role'));
    section.append(row);
  }
  return section;
}

let current;
async function buildHome(desk, account) {
  const articles = [...document.querySelector('#published-index').content.children];
  let showList;
  const cards = el('div','','profile-grid');
  const stats = el('div','','profile-stats');
  const content = [identity(account),stats,cards];
  if (!account.ready) {
    cards.append(account.owner ? card('Get started',[['Finish Google setup','/admin/','settings']]) :
      el('p','The owner needs to finish setting up the writing desk.'));
  } else {
    const personal = account.admin && account.author ? desk.authorView() : desk;
    const [application,settings] = await Promise.all([
      personal.user.admin ? null : personal.itemPage('profile'),
      personal.user.admin ? null : read(desk,'deskSystem','settings')
    ]);
    if (current !== desk) return;
    const request = application?.items[0];
    let editorialCards = [];
    if (account.admin) {
      if (account.owner) cards.classList.add('owner-tools');
      editorialCards = staffCards(account.owner);
      stats.append(metric('Guest articles',articles.filter(a=>a.dataset.section === 'guest-articles').length,'/admin/#guest-articles'));
      const pending = desk.store.query(desk.store.collection(desk.db,'deskSubmissions'), desk.store.where('status','==','pending'));
      const inbox = metric('Awaiting review','…','/contribute/#review');
      stats.append(inbox);
      desk.store.getCount(pending).then(result => {
        inbox.firstChild.textContent = result.data().count;
      }).catch(()=>{ inbox.firstChild.textContent = '—'; });
      stats.append(metric('Publisher',publisherState(desk.publisherStatus),'/admin/#queue'));
    }
    if (account.author) {
      if (account.admin) content.splice(2,0,el('p','Your own articles and profile changes go to another editor for review.','profile-context-note'));
      const published = articles.filter(a => a.dataset.author === account.profile.handle);
      if (!account.admin) {
        for (const [label,group,href] of [['Drafts','drafts','#drafts'],['In review','review','#submissions']]) {
          const total = metric(label,'…',href);
          stats.append(total);
          personal.itemCount(group).then(value => { total.firstChild.textContent = value; })
            .catch(() => { total.firstChild.textContent = '—'; });
        }
        stats.append(metric('Published',published.length,'#published'));
      }
      cards.append(...authorCards(account,request));
      if (settings?.articles === false) content.push(el('p','Article submissions are paused. You can still save drafts.'));
      const lists = el('div');
      content.push(lists);
      showList = () => {
        if (current !== desk) return;
        lists.replaceChildren();
        const key = location.hash.slice(1);
        if (!['drafts','submissions','feedback','published'].includes(key)) return;
        const entries = new Map();
        const more = el('button','Loading…','btn secondary');
        more.type = 'button';
        const load = async cursor => {
          more.disabled = true;
          more.textContent = 'Loading…';
          try {
            const page = key === 'published' ? {items:[]} : await personal.itemPage(key,cursor);
            if (current !== desk || !more.isConnected || location.hash.slice(1) !== key) return;
            for (const item of page.items) entries.set(item.id,item);
            const section = writingList(key,articleGroups([...entries.values()]),published,page.next);
            const offset = lists.querySelectorAll('.profile-tool').length;
            lists.replaceChildren(section);
            if (page.next) {
              more.textContent = 'Load more';
              more.onclick = () => load(page.next);
              section.append(more);
            }
            more.disabled = false;
            const first = section.querySelectorAll('.profile-tool')[offset];
            if (!cursor) {
              section.focus({preventScroll:true});
              section.scrollIntoView({block:'start'});
            } else (first || (page.next ? more : section)).focus();
          } catch {
            more.textContent = 'Could not load entries. Try again';
            more.onclick = () => load(cursor);
            more.disabled = false;
            if (!cursor) more.focus();
          }
        };
        lists.append(more);
        load();
      };
    } else if (!account.admin) {
      cards.append(applicationBox(request,settings),card('Account',[
        ['Google account security','https://myaccount.google.com/security','shield'],
        ['Contact the editor','https://ilyasferozi.me/contact/','note']
      ]));
    }
    cards.append(...editorialCards);
  }
  home.replaceChildren(...content);
  return showList;
}

function describeProfile(account) {
  const box = preferences.querySelector('.profile-preferences');
  box.hidden = !account.ready;
  if (!account.ready) return;
  const heading = box.querySelector('h2');
  const description = box.querySelector('#public-info-description');
  const actions = box.querySelector('.preference-actions');
  actions.replaceChildren();
  if (account.owner) {
    heading.textContent = 'Your portfolio';
    description.textContent = 'Your public profile is on your portfolio. Manage submissions and article topics separately for Perspectives.';
    actions.append(link('View portfolio',account.publicUrl,'btn secondary'));
  } else {
    heading.textContent = account.author ? 'Public author profile' : 'Become an author';
    description.textContent = account.author
      ? 'Review your public details, update your photo or edit your biography. Changes go to an editor before publication.'
      : 'Create a profile to apply to write. You can save a draft and check what readers will see before sending it to the editors.';
    actions.append(link(account.author ? 'Manage author profile' : 'Open author application','/contribute/#profile','btn'));
    if (account.publicUrl) actions.append(link('View public profile',account.publicUrl,'preference-link'));
  }
  if (account.admin) actions.append(link('Publication settings','/admin/#settings','preference-link'));
}

// Public pages share this browser preference. The private desk always uses its own palette.
function readingPreferences(signal) {
  const key = 'ilyas.appearance';
  const group = preferences.querySelector('.preference-appearance');
  const notice = document.querySelector('#appearance-status');
  const inputs = [...group.querySelectorAll('input')];
  function select(value) {
    for (const input of inputs) input.checked = input.value === value;
  }
  function load() {
    try {
      select(localStorage.getItem(key) === 'dark' ? 'dark' : 'light');
      group.disabled = false;
      notice.textContent = '';
      notice.removeAttribute('data-error');
    } catch {
      select('light');
      group.disabled = true;
      notice.dataset.error = 'true';
      notice.textContent = 'Browser storage is off. You can still switch colors on individual articles.';
    }
  }
  load();
  group.addEventListener('change', event => {
    const input = event.target;
    if (!inputs.includes(input)) return;
    try {
      localStorage.setItem(key, input.value);
      notice.removeAttribute('data-error');
      notice.textContent = (input.value === 'dark' ? 'Dark' : 'Light') + ' appearance saved in this browser.';
    } catch {
      load();
      notice.dataset.error = 'true';
      notice.textContent = 'Could not save the appearance. Check browser storage and try again.';
    }
  }, {signal});
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) load();
  }, {signal});
}

let view;
async function render(desk, account) {
  current = desk;
  view = new AbortController();
  const {signal} = view;
  const picture = preferences.querySelector('.account-avatar');
  avatar(picture,account);
  document.querySelector('#settings-name').textContent = account.name;
  document.querySelector('#settings-role').textContent = account.role;
  describeProfile(account);
  readingPreferences(signal);
  if (account.ready) mountReadingSync(desk,account.name,signal);

  // A direct settings visit needs no private draft list or publication counters.
  let dashboard;
  let revision = 0;
  async function showSection() {
    const turn = ++revision;
    const hash = location.hash;
    const active = hash === '#settings';
    const wasActive = !preferences.hidden;
    document.title = active ? settingsTitle : title;
    preferences.hidden = !active;
    home.hidden = active;
    if (active) {
      page.hidden = false;
      welcome.hidden = true;
      window.scrollTo({top:0,behavior:'instant'});
      document.querySelector('#settings-heading').focus({preventScroll:true});
      return;
    }
    if (!dashboard) {
      home.replaceChildren(el('p','Opening your profile…','profile-loading'));
      dashboard = buildHome(desk,account);
    }
    let showList;
    try { showList = await dashboard; }
    catch (error) {
      if (turn !== revision || signal.aborted) return;
      throw error;
    }
    if (turn !== revision || signal.aborted) return;
    page.hidden = false;
    welcome.hidden = true;
    if (wasActive) {
      window.scrollTo({top:0,behavior:'instant'});
      home.querySelector('.profile-settings-link')?.focus({preventScroll:true});
    }
    showList?.();
  }
  window.addEventListener('hashchange', () => {
    showSection().catch(() => {
      if (signal.aborted || home.hidden) return;
      dashboard = null;
      const retry = el('button','Try again','btn secondary');
      retry.type = 'button';
      retry.onclick = () => location.reload();
      home.replaceChildren(el('p','Could not load your profile. Check your connection.'),retry);
    });
  }, {signal});
  await showSection();
}

const loginHeading = welcome.querySelector('h1');
const loginIntro = welcome.querySelector('.profile-introduction');
const defaultHeading = loginHeading.textContent;
const defaultIntro = loginIntro.textContent;
function describeSignIn() {
  const settings = location.hash === '#settings';
  if (!page.hidden) return;
  document.title = settings ? settingsTitle : title;
  loginHeading.textContent = settings ? 'Account settings' : defaultHeading;
  loginIntro.textContent = settings
    ? 'Sign in to manage this device, reading appearance and your author profile.'
    : defaultIntro;
}
describeSignIn();
window.addEventListener('hashchange',describeSignIn);

try {
  const path = sessionStorage.getItem('ilyas.account.return');
  if (path && /^\/(?![\/\\])/.test(path) && new URL(path,location.origin).origin === location.origin) {
    const back = document.querySelector('#reading-return');
    back.href = path;
    back.hidden = false;
  }
} catch { /* The return link is optional. */ }

mountAccount({
  ready:render,
  clear() {
    current = null;
    page.hidden = true;
    view?.abort();
    view = null;
    describeSignIn();
    home.replaceChildren();
    preferences.hidden = true;
    preferences.querySelector('.account-avatar').replaceChildren();
    document.querySelector('#settings-name').textContent = '';
    document.querySelector('#settings-role').textContent = '';
    preferences.querySelector('.preference-actions').replaceChildren();
    welcome.hidden = false;
  }
});
