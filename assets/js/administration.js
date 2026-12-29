import { friendlyGoogleError, rulesForOwner } from './contributor-firebase.js?v=profiles-1';
import { changeAccess, enqueue, read, rows, saveSettings } from './desk-access.js?v=profiles-1';
import { publisherState, mayEditArticle } from './account-model.js?v=profiles-1';
import { mountAccount } from './account-session.js?v=navigation-1';
import { digest, parseTags, Problem, validate, validateDomains } from './contributor-data.js?v=profiles-1';
import { articleTopics } from './article-topics.js?v=profiles-1';
import { createAuthorProfileEditor, publishedAuthorArticles } from './author-profile-editor.js?v=navigation-1';
import { createSettingsNavigation } from './settings-navigation.js?v=navigation-1';

const $ = id => document.getElementById(id);
const view = $('workspace');
const repo = 'https://github.com/ilyasferozi121-svg/Ilyasferozi.me';
const folder = 'M3 5h7l3 3h8v12H3zM3 11h18';
const tabs = [
  ['overview','Overview','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
  ['write','Writing desk','M5 15 17 3l4 4L9 19l-6 2zM14 6l4 4','/write/'],
  ['articles','My Writing','M4 3h16v18H4zM8 8h8m-8 4h8m-8 4h4'],
  ['drafts','Drafts',folder,'/write/#drafts'],
  ['portfolio','Preview portfolio','M3 10l9-7 9 7v11H3zM9 21V12h6v9','https://ilyasferozi.me/'],
  ['applications','Profile requests','M15 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20a8 6 0 0 1 16 0M18 8h5m-2.5-2.5v5','/contribute/#applications'],
  ['review','Review inbox','M3 14l3-10h12l3 10v6H3zM3 14h5l2 3h4l2-3h5','/contribute/#review'],
  ['guest-articles','Guest articles','M4 3h16v18H4zM8 8h8m-8 4h8m-8 4h4'],
  ['authors','Authors','M15 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20a8 6 0 0 1 16 0M18 12l2 2 3-4'],
  ['queue','Publishing queue','M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2'],
  ['accounts','User accounts','M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20v-2q0-4 7-4t7 4v2m1-15q6 3 0 6m1 4q4 1 4 5'],
  ['admins','Administrators','M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM8 12l3 3 5-6'],
  ['activity','Activity log','M3 12h4l3-8 4 16 3-8h4'],
  ['settings','Settings','M3 6h7m4 0h7M3 12h2m4 0h12M3 18h12m4 0h2M10 4h4v4h-4zM5 10h4v4H5zM15 16h4v4h-4z']
];
let desk, section, generation = 0, profileEditor, profileDirty = false, settingsNavigation;
function discardProfileChanges() {
  return !profileDirty || window.confirm('Discard your unsaved profile changes? Download a copy first if you need to keep them.');
}
function el(tag,text='',cls='') {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
function link(text,href,cls='') {
  const a = el('a',text,cls);
  a.href = href;
  return a;
}
function status(text,error=false) {
  $('admin-status').className = error ? 'error' : '';
  $('admin-status').textContent = text;
}
function fail(error) { status(friendlyGoogleError(error),true); }
function button(text,task,cls='btn secondary') {
  const node = el('button',text,cls);
  node.type = 'button';
  node.onclick = async () => {
    node.disabled = true;
    try { status(''); await task(); } catch (error) { fail(error); }
    finally { node.disabled = false; }
  };
  return node;
}
function panel(title) {
  const box = el('section','','ed-panel');
  if (title) box.append(el('h2',title));
  return box;
}
function row(title,note,...actions) {
  const entry = el('div','','ed-row'), info = el('div'), controls = el('div','','ed-actions');
  info.append(el('strong',title),el('small',note));
  controls.append(...actions.filter(Boolean));
  entry.append(info,controls);
  return entry;
}
const badge = state => el('span',state,'ed-state '+state);
const date = value => value?.toDate?.().toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}) || '';
const newest = key => (a,b) => (b[key]?.toMillis() || 0) - (a[key]?.toMillis() || 0);
const again = () => button('Refresh',render,'quiet');
function searchable(title,items,placeholder) {
  const box = panel(title);
  const search = el('input');
  search.type = 'search';
  search.placeholder = placeholder;
  search.setAttribute('aria-label',placeholder);
  const list = el('div');
  function filter() {
    const query = search.value.toLowerCase().trim();
    const matches = items.filter(node => node.firstChild.textContent.toLowerCase().includes(query));
    list.replaceChildren(...(matches.length ? matches : [el('p',query ? 'No matches.' : 'Nothing here yet.')]));
  }
  search.oninput = filter;
  filter();
  box.append(search,list);
  return box;
}

function available(key) {
  return desk.user.owner || !['articles','admins','portfolio'].includes(key);
}
function icon(path) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const shape = document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('viewBox','0 0 24 24');
  shape.setAttribute('d',path);
  svg.append(shape);
  return svg;
}
function dashboardNavigation() {
  settingsNavigation ||= createSettingsNavigation({
    host:$('editorial-nav'),shell:$('dashboard'),title:'Dashboard',storageKey:'ilyas.settings.dashboard.collapsed'
  });
  return settingsNavigation;
}
function navigation() {
  const navigation = dashboardNavigation();
  const items = [];
  let group = 'Workspace';
  const headings = desk.user.owner
    ? {write:'My Portfolio',applications:'Perspectives',queue:'Administration'}
    : {write:'Perspectives',queue:'Administration'};
  for (const [key,label,path,url] of tabs) {
    if (!available(key)) continue;
    if (!desk.unified && !['overview','review','write'].includes(key)) continue;
    const authorLinks = {
      write:['New submission','/contribute/#new'],
      drafts:['My drafts','/profile/#drafts'],
      queue:['My publishing queue','#queue']
    };
    const [title,href] = (!desk.user.owner && authorLinks[key]) || [label,url || '#'+key];
    if (headings[key]) group = headings[key];
    items.push({id:key,label:title,href,icon:path,group,onSelect() {
      if (!discardProfileChanges()) return false;
      if (href.startsWith('#')) {
        if (location.hash === href) render().then(() => $('heading').focus());
        else location.hash = href;
      } else location.assign(href);
      return false;
    }});
  }
  navigation.setTitle('Dashboard');
  navigation.setItems(items,section);
}

async function ownerRules() {
  if (!desk.user.owner) throw new Problem(403,'Owner access required.');
  const uid = desk.user.id;
  const response = await fetch('/assets/desk.rules',{cache:'no-store'});
  if (!response.ok) throw new Problem(500,'Cannot load the rules. Refresh and try again.');
  return rulesForOwner(await response.text(),uid);
}

function securitySettings() {
  const box = panel('Account security');
  box.id = 'account-security';
  const google = link('Google 2-Step Verification','https://myaccount.google.com/signinoptions/two-step-verification');
  box.append(row('Google account','Review two-step verification and keep recovery codes offline.',google));
  if (!desk.user.owner) return box;

  box.append(row('Editorial email',desk.mailEnabled
    ? 'Email queue enabled. Check GitHub Actions for delivery results.'
    : 'Email queue inactive. Check your published rules and delivery settings.',
    link('Email setup',repo+'/blob/main/docs/EMAIL.md'),
    link('Delivery runs',repo+'/actions/workflows/publish.yml')));

  const compare = el('details');
  const open = link('Open Firestore rules','https://console.firebase.google.com/project/'+desk.config.projectId+'/firestore/rules');
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  const label = el('label','Published rules from the default database');
  const input = el('textarea');
  input.rows = 5;
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = 'Paste the published rules here';
  label.append(input);
  const result = el('p');
  result.setAttribute('role','status');
  input.oninput = () => { result.textContent = ''; };
  const check = button('Compare rules',async()=>{
    const supplied = input.value.trim().replace(/\r\n/g,'\n');
    if (!supplied) { result.textContent = 'Paste the full published rules first.'; return; }
    input.value = '';
    result.textContent = '';
    const expected = (await ownerRules()).trim().replace(/\r\n/g,'\n');
    result.textContent = supplied === expected
      ? 'The pasted rules match the tested template for your owner account.'
      : 'The pasted rules differ. Review the published version and owner ID before making changes.';
  });
  const hint = el('p','Copy the current published version from Firebase. This comparison stays in your browser and makes no changes. ');
  hint.append(open);
  const copy = button('Copy owner rules', async () => {
    const rules = await ownerRules();
    try {
      await navigator.clipboard.writeText(rules);
      result.textContent = 'Copied your owner rules. Back up the current rules in Firebase before publishing.';
    } catch {
      const field = el('textarea');
      field.readOnly = true;
      field.setAttribute('aria-label','Owner rules to copy');
      field.value = rules;
      result.replaceChildren('Copy the selected rules. Back up the current rules in Firebase before publishing.',field);
      field.select();
    }
  });
  compare.append(el('summary','Check Firestore rules'),hint,copy,label,check,result);
  if (desk.unified) {
    // A named permission indicates the rules version. Only a full comparison
    // can confirm that every rule and the owner ID match the template.
    const status = el('p','Checking profile, article domain and independent review rules…');
    status.setAttribute('role','status');
    box.append(status);
    Promise.all(['independentReview','articleDomains','authorProfiles'].map(key => read(desk,'deskCheck',key))).then(() => {
      status.textContent = 'Expanded author profile, article domain and independent review rules detected. Compare the full rules below to verify them.';
    }, error => {
      status.textContent = error.code === 'permission-denied'
        ? 'Update Firestore for expanded author profiles, article domains and independent review. Back up your published rules, then open Check Firestore rules below and copy the owner rules into Firebase.'
        : 'Could not check the rules version. Compare your published rules below.';
    });
  }
  box.append(compare);
  return box;
}

function repositorySettings() {
  const box = panel('Publishing repository');
  const download = link('Download ruleset','/assets/protect-main.json');
  download.download = 'protect-main.json';
  box.append(row('Protect main','Import this ruleset to block branch deletion and force pushes. The publisher can still update articles.',
      download,link('Open rulesets',repo+'/settings/rules')));
  return box;
}

async function setup() {
  const box = panel('Connect the publishing workflow');
  box.append(el('p','Complete these steps with your existing reviewer account to enable Google publishing.'));
  const steps = el('ol');
  const guide = el('li','Configure the GitHub App and Google workload identity using the ');
  guide.append(link('owner setup guide',repo+'/blob/main/docs/ADMIN.md'));
  const rules = el('li','Finish any interrupted reviews. Back up your current Firestore rules, then copy these personalized rules into the dedicated project. ');
  rules.append(link('Open Firestore rules','https://console.firebase.google.com/project/'+desk.config.projectId+'/firestore/rules'));
  const activate = el('li','Enable the publisher in GitHub Actions, run it once and refresh this page.');
  steps.append(guide,rules,activate);
  const field = el('textarea');
  field.readOnly = true;
  field.rows = 6;
  field.setAttribute('aria-label','Personalized Firestore rules');
  field.value = await ownerRules();
  box.append(steps,field,button('Copy rules',async () => {
    field.select();
    await navigator.clipboard.writeText(field.value);
    status('Rules copied. Check the Firebase project name before publishing.');
  }),button('Check connection',()=>location.reload()));
  return box;
}
async function directory() {
  const [accounts,profiles] = await Promise.all([rows(desk,'deskAccounts'),rows(desk,'deskProfiles')]);
  const byId = new Map(profiles.map(p=>[p.id,p]));
  return Promise.all(accounts.map(async a => ({
    ...a, profile:byId.get(a.id), owner:await digest('reviewer/'+a.id) === desk.config.reviewerHash
  })));
}
async function setRole(account, change) {
  const action = change.role ? (change.role === 'admin' ? 'Appoint as administrator' : 'Remove administrator privileges')
    : change.blocked ? 'Block website access' : 'Restore website access';
  if (!confirm(action+' for '+(account.email || account.name)+'?')) return;
  await changeAccess(desk,account,change);
  await render();
  status('Account updated.');
}
function editFields(title,data,fields,save) {
  const form = panel(title);
  const inputs = {};
  for (const [key,label] of Object.entries(fields)) {
    if (key === 'topics') {
      Object.assign(inputs, articleTopics(form, data));
      continue;
    }
    const input = el(['body','bio','summary','education','experience'].includes(key) ? 'textarea' : 'input');
    input.value = data[key] || '';
    if (input.tagName === 'TEXTAREA') input.rows = key === 'body' ? 14 : 4;
    const field = el('label',label);
    field.append(input);
    form.append(field);
    inputs[key]=input;
  }
  const controls = el('div','','ed-actions');
  controls.append(button('Queue changes',async () => {
    const values = {...data};
    for (const [key,input] of Object.entries(inputs)) values[key] = input.value;
    await save(values);
    location.hash = 'queue';
  },'btn'),button('Cancel',render));
  form.append(controls);
  view.replaceChildren(form);
  $('heading').focus();
}
function editProfile(account) {
  if (!discardProfileChanges()) return;
  const {data,sha} = account.profile;
  profileEditor?.dispose();
  const box = panel('Edit author profile');
  box.append(el('p','Review the public preview before queuing these changes. The current profile remains online until publication.'));
  profileEditor = createAuthorProfileEditor({data,autosave:false,requirePhoto:false,photoEditable:false,
    publishedArticles:publishedAuthorArticles(account.profile.handle),onDirty(value) { profileDirty = value; },
    navigation:dashboardNavigation(),onBack:() => render()});
  profileDirty = false;
  const editor = profileEditor;
  const controls = el('div','','ed-actions');
  controls.append(button('Queue profile changes',async () => {
    const fields = editor.collect(true);
    await enqueue(desk,'profile',{uid:account.id,sha,data:validate('profile',fields,true)});
    profileDirty = false;
    editor.dispose();
    profileEditor = null;
    location.hash = 'queue';
  },'btn'),button('Download copy',async () => editor.download()),button('Cancel',render));
  box.append(editor.form,controls);
  view.replaceChildren(box);
  $('heading').textContent = 'Edit author profile';
  document.querySelector('.editorial-heading a').hidden = true;
  $('heading').focus();
}
async function removeProfile(account) {
  const {handle,sha} = account.profile;
  if (prompt('Remove this profile and close contributor access? Type '+handle+' to confirm.') !== handle) return;
  const choice = prompt('Type KEEP to retain published articles with a fixed credit, or DELETE to remove the articles too.','KEEP');
  if (!['KEEP','DELETE'].includes(choice)) return;
  if (choice==='DELETE' && !confirm('Delete all articles linked to '+handle+'?')) return;
  await enqueue(desk,'remove',{uid:account.id,sha,confirm:handle,removePosts:choice==='DELETE'});
  location.hash='queue';
}
function people(accounts) {
  const results = [];
  for (const a of accounts.sort((a,b)=>a.name.localeCompare(b.name))) {
    const p = a.profile;
    const staff = a.owner || a.role === 'admin';
    const closed = p?.status === 'removed';
    if (section === 'authors' && !p?.handle) continue;
    if (section === 'admins' && !staff && (!p?.handle || a.blocked)) continue;
    const name = p?.data?.name || a.name;
    const role = a.owner ? 'Owner' : staff ? 'Administrator' : p?.handle ? 'Author' : 'Member';
    const actions = [];
    if (p?.handle) actions.push(link('Profile','/authors/'+p.handle+'/','quiet'));
    if (closed || a.blocked) actions.push(badge(closed ? 'removed':'blocked'));
    if (!a.owner && !closed && a.id !== desk.user.id) {
      if (section === 'admins' && desk.user.owner) {
        actions.push(button(staff ? 'Demote' : 'Appoint admin',()=>setRole(a,{role:staff?'member':'admin'})));
      } else if (section === 'authors' && !staff) {
        actions.push(button('Edit',()=>editProfile(a)),button('Remove',()=>removeProfile(a),'btn danger'));
      }
      if (!staff || desk.user.owner) actions.push(button(a.blocked?'Reactivate':'Suspend',()=>setRole(a,{blocked:!a.blocked})));
    }
    results.push(row(name, [role,a.email].filter(Boolean).join(' · '),...actions));
  }
  return searchable(section==='admins'?'Administrators and eligible authors':'Directory',results,'Search by name or email');
}

const published = key => [...document.querySelectorAll('#article-index a')].filter(post => post.dataset.section === key);
async function articles() {
  const posts = published(section);
  const guests = posts.some(p=>p.dataset.path.endsWith('.html')) ?
    await rows(desk,'deskSubmissions',desk.store.where('status','==','approved')) : [];
  return searchable('Published articles',posts.map(post => {
    const path = post.dataset.path;
    const guest = guests.find(g=>g.kind==='post' && path.endsWith('-essay-'+g.id+'.html'));
    const actions = [link('View',post.href,'quiet')];
    if (!mayEditArticle(desk,post.dataset.author,guest?.uid)) {
      const note = post.dataset.author ? 'Another editor must manage your article.' : 'Only the owner can change this archived credit.';
      return row(post.textContent,note,...actions);
    }
    async function currentSHA() {
      const result = await fetch('https://api.github.com/repos/ilyasferozi121-svg/Ilyasferozi.me/contents/'+encodeURI(path)+'?ref=main');
      if (!result.ok) throw new Problem(409,'Refresh the library before changing this article.');
      return (await result.json()).sha;
    }
    if (guest) actions.push(button('Edit',async()=>{
      const sha = await currentSHA();
      editFields(post.textContent,guest.data,{title:'Title',summary:'Summary',topics:'Topics',body:'Article'},
        data=>enqueue(desk,'guest',{id:guest.id,version:guest.version,sha,data:validate('post',data,true)}));
    }));
    else if (!path.endsWith('.html')) actions.push(link('Edit','/write/?article='+encodeURIComponent(path),'btn secondary'));
    actions.push(button('Delete',async()=>{
      const sha = await currentSHA();
      if (prompt('Type the exact filename to delete this article.\n'+path.slice(7)) !== path.slice(7)) return;
      await enqueue(desk,'delete',{path,sha,confirm:path.slice(7)});
      location.hash='queue';
    },'btn danger'));
    return row(post.textContent,[post.dataset.credit,guest?.data.domain,parseTags(guest?.data.topics).join(', ')].filter(Boolean).join(' · '),...actions);
  }),section === 'guest-articles' ? 'Search by title, author, domain or tag' : 'Search title or author');
}
function domainSettings() {
  const box = panel('Article domains');
  const {domains:previous} = JSON.parse($('article-taxonomy').textContent);
  const label = el('label','Available domains, one per line');
  const input = el('textarea');
  input.rows = Math.min(10, previous.length + 1);
  input.value = previous.join('\n');
  label.append(input);
  box.append(el('p','Authors choose one domain. Removing a domain keeps it on existing articles. Changes appear after publication.'),
    label, button('Queue domain changes',async () => {
      const domains = validateDomains(input.value.split('\n').filter(name => name.trim()));
      if (JSON.stringify(domains) === JSON.stringify(previous)) return status('No domain changes to publish.');
      const retired = previous.filter(name => !domains.includes(name));
      if (retired.length && !confirm('Remove these choices for new submissions?\n\n'+retired.join('\n'))) return;
      await enqueue(desk,'domains',{previous,domains});
      location.hash = 'queue';
    },'btn'));
  return box;
}
function queuePanel(jobs, compact = false) {
  const box = panel(compact?'Recent publications':'Publishing queue');
  const pulse = desk.publisherStatus;
  const state = 'Publisher · ' + publisherState(pulse);
  box.append(el('p',state+' · '+(date(pulse?.checked) || 'No check yet')));
  if (!compact) {
    box.append(el('p','GitHub schedules checks every 10 minutes. Committed work is saved in GitHub. Deployed means the public site has caught up.'));
    if (desk.user.owner) {
      const help = el('details');
      const actions = el('div','','ed-actions');
      actions.append(link('Editorial publishing',repo+'/actions/workflows/publish.yml'),
        link('Publish Perspectives','https://github.com/ilyasferozi121-svg/Perspectives/actions/workflows/publish.yml'),
        link('Backup timer setup',repo+'/blob/main/docs/BACKUP-TIMER.md'));
      help.open = ['Overdue','Retry pending'].includes(publisherState(pulse));
      help.append(el('summary','Delayed publication?'),
        el('p','For queued work, open Editorial publishing and choose Run workflow on main. If a guest article or profile is waiting for deployment, run Publish Perspectives. Refresh here after the next check.'),actions);
      box.append(help);
    }
  }
  if (!jobs.length) box.append(el('p','No publication requests yet.'));
  for (const job of jobs.slice(0,compact?5:50)) {
    const title = {article:'Article',review:'Approved submission',delete:'Article removal',picture:'Picture',
      profile:'Profile update',remove:'Profile removal',guest:'Contributor article',domains:'Article domains'}[job.kind];
    const p = job.payload;
    const label = p.values?.title || p.data?.title || p.data?.name || p.path?.split('/').pop();
    const retry = job.state === 'failed' && !['review','picture','domains'].includes(job.kind) &&
      job.actor === desk.user.id && (desk.user.owner || !['article','delete','guest'].includes(job.kind));
    box.append(row(title+(label?' · '+label:''),[date(job.created),job.message].filter(Boolean).join(' · '),
      badge(job.state), job.commit && job.state !== 'processing' && link('Commit',repo+'/commit/'+job.commit,'quiet'),
      retry && button('Retry',async()=>{await enqueue(desk,job.kind,p); await render();})));
  }
  const actions = el('div','','ed-actions');
  actions.append(again());
  if (compact) actions.append(link('View queue','#queue'));
  box.append(actions);
  return box;
}
async function pageContent() {
  const s = desk.store;
  if (!desk.unified) return [await setup(),securitySettings()];
  async function latest() {
    const cap = section === 'overview' ? 5 : 50;
    if (desk.user.owner) return rows(desk,'deskJobs',s.orderBy('created','desc'),s.limit(cap));
    // A single equality filter also works without installing a composite index.
    const own = await rows(desk,'deskJobs',s.where('actor','==',desk.user.id));
    return own.sort(newest('created')).slice(0,cap);
  }
  if (section === 'articles' || section === 'guest-articles') return [await articles()];
  if (section === 'queue') return [queuePanel(await latest())];
  if (['accounts','authors','admins'].includes(section)) return [people(await directory())];
  if (section === 'activity') {
    const [events,jobs,accounts] = await Promise.all([rows(desk,'deskEvents',s.orderBy('time','desc'),s.limit(50)),latest(),directory()]);
    const name = id => accounts.find(a=>a.id===id)?.name || 'Account';
    const feed = [...events,...jobs.map(job=>({...job,time:job.created,action:job.kind+' · '+job.state}))];
    const box = panel('Recent actions');
    for (const item of feed.sort(newest('time')).slice(0,50)) {
      const target = item.action.startsWith('member-') || item.action.startsWith('admin-') ? ' · '+name(item.target) : '';
      box.append(row(item.action.replaceAll('-',' ')+target,name(item.actor)+' · '+date(item.time)));
    }
    if (!feed.length) box.append(el('p','No activity yet.'));
    return [box];
  }
  if (section === 'settings') {
    const data = await read(desk,'deskSystem','settings');
    const box = panel('Submissions');
    function toggle(key,text) {
      const label = el('label',text), input = el('input');
      input.type = 'checkbox';
      input.checked = data?.[key] ?? true;
      label.prepend(input);
      box.append(label);
      return input;
    }
    const applications = toggle('applications','Accept new author applications');
    const articles = toggle('articles','Accept guest articles');
    box.append(el('p','Authors can still save drafts while submissions are paused.'),button('Save settings',async()=>{
      await saveSettings(desk,applications.checked,articles.checked);
      status('Settings saved.');
    },'btn'));
    const library = link('','/write/#drafts','ed-panel settings-library');
    const label = el('span','Library');
    const note = el('small',desk.user.owner ? 'Drafts, published articles and backups' : 'Editorial drafts, article edits and backups');
    note.id = 'library-description';
    label.append(note);
    library.setAttribute('aria-label','Library');
    library.setAttribute('aria-describedby',note.id);
    library.append(icon(folder),label,icon('M9 5l7 7-7 7'));
    const panels = [library, box, domainSettings(), securitySettings()];
    if (desk.user.owner) panels.push(repositorySettings());
    return panels;
  }
  const [accounts,items,jobs] = await Promise.all([directory(),desk.items(),latest()]);
  const cards = el('div','','metrics');
  const pending = items.filter(row=>row.status==='pending');
  for (const [label,count,url] of [
    ...(desk.user.owner ? [['My Writing',published('articles').length,'#articles']] : []),
    ['Guest articles',published('guest-articles').length,'#guest-articles'],
    ['Active authors',accounts.filter(a=>a.profile?.handle && !a.blocked).length,'#authors'],
    ['Awaiting review',pending.length,'/contribute/#review']
  ]) {
    const metric = link(label,url);
    metric.append(el('strong',String(count)));
    cards.append(metric);
  }
  const reviews = panel('Review inbox');
  reviews.append(row(pending.length ? pending.length+' waiting for a decision' : 'You’re up to date',
    'Review author profiles and guest articles.',link('Open inbox','/contribute/#review','btn secondary')));
  const result = [cards,reviews,queuePanel(jobs,true)];
  if (desk.user.owner && !desk.publisherStatus?.ready) result.unshift(await setup());
  return result;
}

async function render() {
  if (!desk?.user?.admin) return;
  if (!discardProfileChanges()) {
    history.replaceState(null,'',location.pathname + location.search + '#' + section);
    return;
  }
  profileEditor?.dispose();
  profileEditor = null;
  settingsNavigation?.close({restoreFocus:false});
  profileDirty = false;
  const current = ++generation;
  const tab = tabs.find(([id,,,url])=>!url && id === location.hash.slice(1) && available(id)) || tabs[0];
  section = tab[0];
  $('heading').textContent = desk.unified ? tab[1] : 'Owner setup';
  const newArticle = document.querySelector('.editorial-heading a');
  newArticle.hidden = false;
  newArticle.textContent = desk.user.owner ? '+ Personal article' : '+ New submission';
  newArticle.href = desk.user.owner ? '/write/#new' : '/contribute/#new';
  navigation();
  status('');
  view.replaceChildren(el('p','Loading…'));
  try {
    if (desk.unified) desk.publisherStatus = await read(desk,'deskSystem','publisher');
    const nodes = await pageContent();
    if (generation === current) {
      view.replaceChildren(...nodes);
      if (section === 'settings' && new URLSearchParams(location.search).has('security'))
        $('account-security')?.scrollIntoView({block:'start'});
    }
  } catch (error) {
    if (generation !== current) return;
    view.replaceChildren(again());
    fail(error);
  }
}
mountAccount({
  async ready(current, account) {
    if (!account.admin) { location.replace('/contribute/'); return; }
    desk = current;
    $('welcome').hidden = true;
    $('dashboard').hidden = false;
    await render();
  },
  clear() {
    profileEditor?.dispose();
    profileEditor = null;
    settingsNavigation?.dispose();
    settingsNavigation = null;
    profileDirty = false;
    generation++;
    desk = null;
    $('dashboard').hidden = true;
    $('welcome').hidden = false;
    view.replaceChildren();
  },
  beforeSignOut: discardProfileChanges,
  canRefresh: () => !profileEditor
});
window.addEventListener('hashchange',()=>{ render(); $('heading').focus(); });
window.addEventListener('beforeunload',event => {
  if (profileDirty) { event.preventDefault(); event.returnValue = ''; }
});
