import { mountAccount, avatar } from './account-session.js?v=universal-2';
import { articleGroups, labels, publisherState } from './account-model.js?v=universal-2';
import { read } from './desk-access.js?v=profiles-2';

const welcome = document.querySelector('#profile-welcome');
const page = document.querySelector('#private-profile');
const articles = [...document.querySelector('#published-index').content.children];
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
      ['Settings','/admin/#settings','settings'],['Activity log','/admin/#activity','log'],
      ['Account security','/admin/?security#settings','shield']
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
        ['Account security','https://myaccount.google.com/security','shield']
    ],'Your introduction to readers and editors.')
  ];
}

function applicationBox(request, settings) {
  const box = el('section','','profile-card application-card');
  const locked = ['pending','publishing'].includes(request?.status);
  box.append(el('h2','Author application'),el('span',labels[request?.status] || 'Not started','profile-role'));
  const description = locked ? 'Your profile is with the editors. Check here for a decision.' :
    settings?.applications === false ? 'Applications are paused. You can still save a draft.' :
    'Add your photo, introduction and affiliation. Once approved, you can submit articles under your own name.';
  box.append(el('p',description));
  if (request?.feedback) box.append(el('p','Editor feedback — ' + request.feedback,'profile-feedback'));
  box.append(link(locked ? 'View application' : request ? 'Continue application' : 'Complete your profile',
    '/contribute/#profile','btn'));
  return box;
}

// Approved submissions and deployed articles are distinct. Published writing
// comes from Jekyll's current post index, scoped to the approved author handle.
function writingList(group, groups, published) {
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
  if (!items.length) {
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
async function render(desk, account) {
  current = desk;
  const cards = el('div','','profile-grid');
  const stats = el('div','','profile-stats');
  const content = [identity(account),stats,cards];
  if (!account.ready) {
    cards.append(account.owner ? card('Get started',[['Finish Google setup','/admin/','settings']]) :
      el('p','The owner needs to finish setting up the writing desk.'));
  } else {
    const personal = account.admin && account.author ? desk.authorView() : desk;
    const [items,settings] = await Promise.all([
      personal.user.admin ? [] : personal.items(),
      personal.user.admin ? null : read(desk,'deskSystem','settings')
    ]);
    if (current !== desk) return;
    const request = items.find(row => row.kind === 'profile');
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
      const groups = articleGroups(items);
      if (!account.admin) stats.append(metric('Drafts',groups.drafts.length,'#drafts'),
        metric('In review',groups.submissions.filter(i=>['pending','publishing'].includes(i.status)).length,'#submissions'),
        metric('Published',published.length,'#published'));
      cards.append(...authorCards(account,request));
      if (settings?.articles === false) content.push(el('p','Article submissions are paused. You can still save drafts.'));
      const lists = el('div');
      content.push(lists);
      function openList() {
        if (current !== desk) return;
        lists.replaceChildren();
        const key = location.hash.slice(1);
        if (!['drafts','submissions','feedback','published'].includes(key)) return;
        const section = writingList(key,groups,published);
        lists.append(section);
        section.focus({preventScroll:true});
        section.scrollIntoView({block:'start'});
      }
      window.addEventListener('hashchange',openList);
      requestAnimationFrame(openList);
    } else if (!account.admin) {
      cards.append(applicationBox(request,settings),card('Account',[
        ['Account security','https://myaccount.google.com/security','shield'],
        ['Contact the editor','https://ilyasferozi.me/contact/','note']
      ]));
    }
    cards.append(...editorialCards);
  }
  page.replaceChildren(...content);
  page.hidden = false;
  welcome.hidden = true;
}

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
    page.replaceChildren();
    welcome.hidden = false;
  }
});
