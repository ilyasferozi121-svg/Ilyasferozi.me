import { friendlyGoogleError, readPage, recordsById, rulesForOwner } from './contributor-firebase.js?v=reliable-1';
import { changeAccess, enqueue, read, rows, saveSettings } from './desk-access.js?v=profiles-2';
import { publisherState, mayEditArticle } from './account-model.js?v=guided-1';
import { mountAccount } from './account-session.js?v=reliable-1';
import { digest, Problem, validate, validateDomains } from './contributor-data.js?v=reliable-1';
import { articleTopics } from './article-topics.js?v=profiles-2';

const $ = id => document.getElementById(id);
const view = $('workspace');
const repo = 'https://github.com/ilyasferozi121-svg/Ilyasferozi.me';
const folder = 'M3 5h7l3 3h8v12H3zM3 11h18';
let tabs, navigation;
let desk, section, generation = 0, profileEditor, profileDirty = false, profileRevision = 0, settingsEditor, approvedDeparture = false;
function discardProfileChanges() {
  return !profileDirty || window.confirm('Discard your unsaved profile changes? Download a copy first if you need to keep them.');
}
function discardChanges() {
  if (approvedDeparture) { approvedDeparture = false; return true; }
  if (!discardProfileChanges()) return false;
  if (settingsEditor?.busy) { settingsEditor.wait(); return false; }
  return !settingsEditor?.dirty || window.confirm('Discard your unsaved publication settings? Saved settings and queued requests will stay in place.');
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
function searchable(title,items,placeholder,load = null) {
  const box = panel(title);
  const search = el('input');
  search.type = 'search';
  search.placeholder = placeholder;
  search.setAttribute('aria-label',placeholder);
  const list = el('div');
  const progress = el('p');
  progress.setAttribute('role','status');
  const more = button('Load more',async () => {
    const query = search.value.trim().toLowerCase();
    // Never scan a large directory on each keystroke. An explicit search
    // advances at most five pages before asking whether to continue.
    let remaining = 5;
    do {
      const page = await load();
      if (!box.isConnected) return;
      items.push(...page.items);
      if (!page.next) load = null;
      filter();
    } while (--remaining && load && query && query === search.value.trim().toLowerCase() && !matches(query).length);
  });
  const matches = query => items.filter(node => node.firstChild.textContent.toLowerCase().includes(query));
  function filter() {
    const query = search.value.toLowerCase().trim();
    const found = matches(query);
    list.replaceChildren(...found);
    progress.textContent = load
      ? (query ? found.length + ' matches in the loaded entries.' : items.length + ' entries shown.')
      : found.length ? '' : query ? 'No matches.' : 'Nothing here yet.';
    progress.hidden = !progress.textContent;
    more.hidden = !load;
    more.textContent = query ? 'Search more entries' : 'Load more';
  }
  search.oninput = filter;
  filter();
  box.append(search,list,progress,more);
  return box;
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
async function ownerRules() {
  if (!desk.user.owner) throw new Problem(403,'Owner access required.');
  const uid = desk.user.id;
  const response = await fetch('/assets/desk.rules',{cache:'no-store'});
  if (!response.ok) throw new Problem(500,'Cannot load the rules. Refresh and try again.');
  return rulesForOwner(await response.text(),uid);
}

function settingsMessage(node, text, error = false) {
  node.textContent = text;
  node.classList.toggle('is-error', error);
  node.setAttribute('role', error ? 'alert' : 'status');
}
function externalLink(text, href, cls = 'btn secondary') {
  const node = link(text, href, cls);
  node.target = '_blank';
  node.rel = 'noopener noreferrer';
  return node;
}
function securitySettings() {
  const box = panel(desk.user.owner ? 'Security and access' : 'Protect your account');
  box.id = 'account-security';
  box.classList.add('publication-security');
  box.append(el('p','Google manages your password and two-step verification. Your personal sign-in and device preferences are in Account settings.'));
  const google = externalLink('Google 2-Step Verification','https://myaccount.google.com/signinoptions/two-step-verification');
  box.append(google);
  if (!desk.user.owner) return box;

  const email = el('section','','settings-technical-section');
  email.append(el('h3','Editorial email'),el('p',desk.mailEnabled
    ? 'Email requests are enabled. Check the publishing workflow history for delivery results.'
    : 'Email requests are not enabled. Follow the setup guide if you want editorial email notifications.'));
  const delivery = el('div','','ed-actions');
  delivery.append(externalLink('Email setup',repo+'/blob/main/docs/EMAIL.md'),externalLink('Delivery runs',repo+'/actions/workflows/publish.yml'));
  email.append(delivery);
  box.append(email);

  const compare = el('details','','settings-rule-check');
  const open = externalLink('Open Firestore rules','https://console.firebase.google.com/project/'+desk.config.projectId+'/firestore/rules');
  const label = el('label','Published rules from the default database');
  const input = el('textarea');
  input.rows = 6;
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.placeholder = 'Paste the full published rules here';
  input.setAttribute('aria-describedby','rules-comparison-help');
  label.append(input);
  const result = el('p','','settings-feedback');
  result.setAttribute('role','status');
  result.setAttribute('aria-live','polite');
  input.oninput = () => { result.textContent = ''; };
  const check = el('button','Compare rules','btn');
  check.type = 'button';
  check.onclick = async () => {
    const supplied = input.value.trim().replace(/\r\n/g,'\n');
    if (!supplied) { settingsMessage(result,'Paste the full published rules first.',true); input.focus(); return; }
    check.disabled = true;
    settingsMessage(result,'Comparing the pasted copy…');
    try {
      const expected = (await ownerRules()).trim().replace(/\r\n/g,'\n');
      settingsMessage(result,supplied === expected
        ? 'The pasted copy matches the tested template for your owner account. This does not check the live Firebase release.'
        : 'The pasted copy differs from the template. Review the published version and owner ID before making changes.');
    } catch (error) { settingsMessage(result,'Could not load the template. Your pasted copy is still here. '+friendlyGoogleError(error),true); }
    finally { check.disabled = false; }
  };
  const hint = el('p','Copy the current published rules from Firebase, paste them below, then compare. This check runs in your browser and changes nothing.','settings-help');
  hint.id = 'rules-comparison-help';
  const copy = el('button','Copy owner rules','btn secondary');
  copy.type = 'button';
  copy.onclick = async () => {
    copy.disabled = true;
    try {
      const rules = await ownerRules();
      try {
        await navigator.clipboard.writeText(rules);
        settingsMessage(result,'Owner rules copied. Back up the existing Firebase rules before you publish an update there.');
      } catch {
        const field = el('textarea');
        field.readOnly = true;
        field.setAttribute('aria-label','Owner rules to copy');
        field.value = rules;
        settingsMessage(result,'Copy the selected owner rules. Back up the existing Firebase rules before publishing.');
        result.append(field);
        field.select();
      }
    } catch (error) { settingsMessage(result,'Could not prepare the owner rules. '+friendlyGoogleError(error),true); }
    finally { copy.disabled = false; }
  };
  const actions = el('div','','ed-actions');
  actions.append(open,copy);
  compare.append(el('summary','Check Firestore rules'),hint,actions,label,check,result);
  if (desk.unified) {
    const state = el('p','Checking the publication’s database permissions…','settings-feedback');
    state.setAttribute('role','status');
    box.append(state);
    Promise.all(['independentReview','articleDomains','authorProfiles'].map(key => read(desk,'deskCheck',key))).then(() => {
      settingsMessage(state,'Profile, subject and independent-review capabilities responded. Use the full comparison below to check the complete rules.');
    }, error => {
      settingsMessage(state,error.code === 'permission-denied'
        ? 'Some required database permissions could not be confirmed. Compare the current rules below before preparing an update.'
        : 'The permissions check is unavailable. You can retry by reopening this page or compare the published copy below.',true);
    });
  }
  box.append(compare);
  return box;
}

function repositorySettings() {
  const box = panel('Publishing repository');
  box.classList.add('publication-security');
  box.append(el('p','Protect the main branch in GitHub while allowing the publisher to update articles. Download the setup file here and verify your settings in GitHub.'));
  const steps = el('ol','','settings-steps');
  for (const text of ['Download the ruleset below.','Open GitHub rulesets and import the downloaded file.','Confirm the target is main and the ruleset is Active, with branch deletion and force pushes blocked.']) steps.append(el('li',text));
  const download = link('Download ruleset','/assets/protect-main.json','btn secondary');
  download.download = 'protect-main.json';
  const actions = el('div','','ed-actions');
  actions.append(download,externalLink('Open rulesets',repo+'/settings/rules'));
  box.append(steps,actions);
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
  const current = desk, tab = section;
  const authors = tab === 'authors';
  let cursor;
  async function load() {
    const page = await readPage(current,authors ? 'deskProfiles' : 'deskAccounts',[],cursor,
      [authors ? 'data.name' : 'name','asc']);
    const related = await recordsById(current,authors ? 'deskAccounts' : 'deskProfiles',page.items.map(a=>a.id));
    const accounts = [];
    for (const item of page.items) {
      const other = related.get(item.id);
      if (authors && !other) continue;
      const owner = await digest('reviewer/'+item.id) === current.config.reviewerHash;
      accounts.push({...(authors ? other : item), owner, profile:authors ? item : other});
    }
    cursor = page.next;
    return {items:current===desk ? people(accounts,tab) : [],next:cursor};
  }
  const first = await load();
  return searchable(tab === 'admins' ? 'Administrators and eligible authors' : 'Directory',
    first.items,'Search by name or email',first.next ? load : null);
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
  if (data.mediaVersion) form.append(el('p','Keep the #picture references in the article to retain the author’s images. Removing a reference removes the image from the article.','settings-help'));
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
async function editProfile(account) {
  if (!discardProfileChanges()) return;
  const current = desk, version = generation, revision = profileRevision;
  const { createAuthorProfileEditor, publishedAuthorArticles } = await import('./author-profile-editor.js?v=guided-1');
  if (desk !== current || generation !== version || (profileRevision !== revision && !discardProfileChanges())) return;
  const {data,sha} = account.profile;
  profileEditor?.dispose();
  const box = panel('Profile details');
  box.append(el('p','Review the public preview before queuing these changes. The current profile remains online until publication.'));
  profileEditor = createAuthorProfileEditor({data,autosave:false,requirePhoto:false,photoEditable:false,
    publicationNotice:'Changes stay in this form until you queue them for publication.',
    publishedArticles:publishedAuthorArticles(account.profile.handle),onDirty(value) { profileDirty = value; if (value) profileRevision++; },
    navigation, editingAuthor:data.name || account.profile.handle, onBack:() => render()});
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
function people(accounts,tab) {
  const results = [];
  for (const a of accounts) {
    const p = a.profile;
    const staff = a.owner || a.role === 'admin';
    const closed = p?.status === 'removed';
    if (tab === 'authors' && !p?.handle) continue;
    if (tab === 'admins' && !staff && (!p?.handle || a.blocked)) continue;
    const name = p?.data?.name || a.name;
    const role = a.owner ? 'Owner' : staff ? 'Administrator' : p?.handle ? 'Author' : 'Member';
    const actions = [];
    if (p?.handle) actions.push(link('Profile','/authors/'+p.handle+'/','quiet'));
    if (closed || a.blocked) actions.push(badge(closed ? 'removed':'blocked'));
    if (!a.owner && !closed && a.id !== desk.user.id) {
      if (tab === 'admins' && desk.user.owner) {
        actions.push(button(staff ? 'Demote' : 'Appoint admin',()=>setRole(a,{role:staff?'member':'admin'})));
      } else if (tab === 'authors' && !staff) {
        actions.push(button('Edit',()=>editProfile(a)),button('Remove',()=>removeProfile(a),'btn danger'));
      }
      if (!staff || desk.user.owner) actions.push(button(a.blocked?'Reactivate':'Suspend',()=>setRole(a,{blocked:!a.blocked})));
    }
    results.push(row(name, [role,a.email].filter(Boolean).join(' · '),...actions));
  }
  return results;
}

const published = key => [...document.querySelectorAll('#article-index a')].filter(post => post.dataset.section === key);
async function articles() {
  const posts = published(section);
  const current = desk, version = generation;
  return searchable('Published articles',posts.map(post => {
    const path = post.dataset.path;
    const id = path.match(/-essay-([a-f0-9-]{36})\.html$/)?.[1];
    async function approvedArticle() {
      const s = current.store;
      const [item] = await rows(current,'deskSubmissions',s.where(s.documentId(),'==',id),s.where('status','==','approved'));
      if (item?.kind !== 'post' || !mayEditArticle(current,post.dataset.author,item.uid))
        throw new Problem(409,'This submission is unavailable for editing. Refresh the library.');
      return item;
    }
    const actions = [link('View',post.href,'quiet')];
    if (!mayEditArticle(desk,post.dataset.author)) {
      const note = post.dataset.author ? 'Another editor must manage your article.' : 'Only the owner can change this archived credit.';
      return row(post.textContent,note,...actions);
    }
    async function currentSHA() {
      const result = await fetch('https://api.github.com/repos/ilyasferozi121-svg/Ilyasferozi.me/contents/'+encodeURI(path)+'?ref=main');
      if (!result.ok) throw new Problem(409,'Refresh the library before changing this article.');
      return (await result.json()).sha;
    }
    if (id) actions.push(button('Edit',async()=>{
      const [sha,guest] = await Promise.all([currentSHA(),approvedArticle()]);
      if (current !== desk || generation !== version) return;
      editFields(post.textContent,guest.data,{title:'Title',summary:'Summary',topics:'Topics',body:'Article'},
        data=>enqueue(desk,'guest',{id:guest.id,version:guest.version,sha,data:validate('post',data,true)}));
    }));
    else if (!path.endsWith('.html')) actions.push(link('Edit','/write/?article='+encodeURIComponent(path),'btn secondary'));
    actions.push(button('Delete',async()=>{
      if (id && !current.user.owner) await approvedArticle();
      const sha = await currentSHA();
      if (current !== desk || generation !== version) return;
      if (prompt('Type the exact filename to delete this article.\n'+path.slice(7)) !== path.slice(7)) return;
      await enqueue(desk,'delete',{path,sha,confirm:path.slice(7)});
      location.hash='queue';
    },'btn danger'));
    return row(post.textContent,[post.dataset.credit,post.dataset.domain,post.dataset.tags].filter(Boolean).join(' · '),...actions);
  }),section === 'guest-articles' ? 'Search by title, author, domain or tag' : 'Search title or author');
}
function publicationSettings() {
  const currentDesk = desk;
  let disposed = false, availability, saving = false, loading = false, checking = false, queuing = false, pending = false;
  const {domains:publishedDomains} = JSON.parse($('article-taxonomy').textContent);
  const root = el('div','','publication-settings');
  root.append(el('p','Manage new submissions and the subject choices authors see. These controls apply to the whole publication.','publication-intro'));
  const shortcuts = el('nav','','publication-shortcuts');
  shortcuts.setAttribute('aria-label','Writing and personal settings');
  function shortcut(title,note,href,path) {
    const item = link('',href,'ed-panel settings-library');
    const label = el('span',title), description = el('small',note);
    description.id = title === 'Library' ? 'library-description' : 'account-settings-description';
    label.append(description);
    item.setAttribute('aria-label',title);
    item.setAttribute('aria-describedby',description.id);
    item.append(icon(path),label,icon('M9 5l7 7-7 7'));
    return item;
  }
  shortcuts.append(shortcut('Library',currentDesk.user.owner ? 'Drafts, articles and backups' : 'Editorial drafts and backups','/write/#drafts',folder),
    shortcut('Account settings','Sign-in, device, appearance and privacy','/profile/#settings','M12 8a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 22v-3a8 8 0 0 1 16 0v3'));
  root.append(shortcuts);
  const grid = el('div','','publication-settings-grid');
  const submissions = panel('Submissions');
  submissions.classList.add('publication-setting-card');
  submissions.id = 'submission-settings';
  const subState = el('span','Loading…','settings-state');
  submissions.prepend(subState);
  submissions.append(el('p','Open or pause new requests. Authors can keep saving drafts while submissions are paused.','settings-help'));
  const form = el('form','','settings-form');
  function toggle(key,title,note,accessible) {
    const label = el('label','','settings-toggle');
    const input = el('input');
    input.type = 'checkbox'; input.name = key; input.disabled = true;
    input.setAttribute('aria-label',accessible);
    const text = el('span'), description = el('small',note), state = el('span','','settings-toggle-state');
    description.id = 'submission-'+key+'-help';
    input.setAttribute('aria-describedby',description.id);
    state.setAttribute('aria-hidden','true');
    text.append(el('strong',title),description);
    label.append(input,text,state);
    input.onchange = updateAvailability;
    form.append(label);
    return {input,state};
  }
  const applications = toggle('applications','New author applications','Allow writers to send a profile for review.','Accept new author applications');
  const articles = toggle('articles','Guest articles','Allow approved authors to send articles for review.','Accept guest articles');
  const save = el('button','Save submission settings','btn');
  save.type = 'submit';
  const undo = el('button','Undo changes','btn secondary');
  undo.type = 'button'; undo.hidden = true;
  const subActions = el('div','','ed-actions'); subActions.append(save,undo);
  const subFeedback = el('p','','settings-feedback'); subFeedback.setAttribute('role','status'); subFeedback.setAttribute('aria-live','polite');
  const retryLoad = el('button','Try loading again','btn secondary');
  retryLoad.type = 'button'; retryLoad.hidden = true; retryLoad.onclick = loadAvailability;
  form.append(subActions,subFeedback,retryLoad); submissions.append(form);
  function availabilityDirty() {
    return !!availability && (applications.input.checked !== availability.applications || articles.input.checked !== availability.articles);
  }
  function updateAvailability() {
    const dirty = availabilityDirty();
    for (const field of [applications,articles]) {
      field.input.disabled = !availability || loading || saving;
      field.state.textContent = !availability ? '' : field.input.checked ? 'Open' : 'Paused';
      field.state.classList.toggle('is-paused',!field.input.checked);
    }
    save.disabled = !dirty || saving || loading;
    undo.hidden = !dirty; undo.disabled = saving;
    subState.textContent = saving ? 'Saving…' : dirty ? 'Unsaved changes' : availability ? 'Current' : loading ? 'Loading…' : 'Unavailable';
    subState.classList.toggle('is-pending',dirty);
    if (dirty && !saving) settingsMessage(subFeedback,'These changes are only in this form. Save them to apply them now.');
    else if (!saving) subFeedback.textContent = '';
  }
  async function loadAvailability() {
    loading = true; retryLoad.hidden = true; updateAvailability();
    try {
      const data = await read(currentDesk,'deskSystem','settings');
      if (disposed) return;
      availability = {applications:data?.applications ?? true, articles:data?.articles ?? true};
      applications.input.checked = availability.applications; articles.input.checked = availability.articles;
      loading = false; updateAvailability();
    } catch (error) {
      if (disposed) return;
      loading = false; updateAvailability(); retryLoad.hidden = false;
      settingsMessage(subFeedback,'Could not load submission settings. '+friendlyGoogleError(error),true);
    }
  }
  undo.onclick = () => {
    applications.input.checked = availability.applications; articles.input.checked = availability.articles;
    updateAvailability(); applications.input.focus();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (!availabilityDirty() || saving) return;
    const requested = {applications:applications.input.checked, articles:articles.input.checked};
    saving = true; submissions.setAttribute('aria-busy','true'); updateAvailability(); settingsMessage(subFeedback,'Saving submission settings…');
    try {
      await saveSettings(currentDesk,requested.applications,requested.articles);
      if (disposed) return;
      availability = requested; saving = false; updateAvailability(); subState.textContent = 'Saved';
      settingsMessage(subFeedback,'Submission settings saved. The change applies now.');
    } catch (error) {
      if (disposed) return;
      saving = false; updateAvailability(); settingsMessage(subFeedback,'Could not save. Your changes are still here. '+friendlyGoogleError(error),true);
    } finally { submissions.removeAttribute('aria-busy'); }
  };

  const subjects = panel('Article subjects');
  subjects.classList.add('publication-setting-card');
  const domainState = el('span','Published choices','settings-state'); subjects.prepend(domainState);
  subjects.append(el('p','Each article has one main subject, called a domain in the writing desk. Tags add more specific topics.','settings-help'));
  const choices = el('ul','','settings-subject-list');
  choices.setAttribute('aria-label','Published article subjects');
  for (const name of publishedDomains) choices.append(el('li',name));
  subjects.append(choices);
  const edit = el('details','','settings-subject-editor'); edit.append(el('summary','Edit subject choices'));
  const domainForm = el('form','','settings-form');
  const label = el('label','Available subjects, one per line');
  const input = el('textarea'); input.rows = 7; input.value = publishedDomains.join('\n'); input.disabled = true;
  input.setAttribute('aria-describedby','subject-settings-help subject-settings-feedback'); label.append(input);
  const help = el('p','Keep 1–40 different names, up to 60 characters each. Removing a choice keeps it on existing articles. Changes become available after publication.','settings-help'); help.id = 'subject-settings-help';
  const queue = el('button','Queue subject changes','btn'); queue.type = 'submit';
  const reset = el('button','Undo changes','btn secondary'); reset.type = 'button'; reset.hidden = true;
  const domainActions = el('div','','ed-actions'); domainActions.append(queue,reset);
  const domainFeedback = el('p','','settings-feedback'); domainFeedback.id = 'subject-settings-feedback'; domainFeedback.setAttribute('role','status'); domainFeedback.setAttribute('aria-live','polite');
  const retryJobs = el('button','Check requests again','btn secondary'); retryJobs.type = 'button'; retryJobs.hidden = true; retryJobs.onclick = checkRequests;
  domainForm.append(label,help,domainActions); edit.append(domainForm); subjects.append(edit,domainFeedback,retryJobs);
  let requestsReady = false;
  function proposed() { return input.value.split('\n').map(value => value.trim()).filter(Boolean); }
  function domainsDirty() { return !pending && JSON.stringify(proposed()) !== JSON.stringify(publishedDomains); }
  function updateDomains() {
    const dirty = domainsDirty();
    input.disabled = checking || queuing || !requestsReady;
    input.readOnly = pending || !currentDesk.publisherStatus?.ready;
    queue.disabled = checking || queuing || pending || !requestsReady || !dirty || !currentDesk.publisherStatus?.ready;
    reset.hidden = !dirty || pending; reset.disabled = queuing;
    domainState.textContent = queuing ? 'Queuing…' : pending ? 'Pending publication' : dirty ? 'Unsaved changes' : 'Published choices';
    domainState.classList.toggle('is-pending',dirty || pending);
  }
  input.oninput = () => {
    input.removeAttribute('aria-invalid'); updateDomains();
    settingsMessage(domainFeedback,domainsDirty() ? 'Your proposed choices are only in this form. Queue them when you are ready.' : '');
  };
  reset.onclick = () => { input.value = publishedDomains.join('\n'); input.removeAttribute('aria-invalid'); updateDomains(); settingsMessage(domainFeedback,'Changes undone. The published choices are unchanged.'); input.focus(); };
  async function checkRequests() {
    checking = true; retryJobs.hidden = true; updateDomains();
    settingsMessage(domainFeedback,'Checking your publication requests…');
    try {
      const {where} = currentDesk.store;
      const jobs = await rows(currentDesk,'deskJobs',where('actor','==',currentDesk.user.id),where('kind','==','domains'));
      if (disposed) return;
      const latest = jobs.filter(job => job.kind === 'domains' && ['queued','processing','committed','deployed'].includes(job.state))
        .sort(newest('created'))[0];
      const active = latest && latest.state !== 'deployed' &&
        JSON.stringify(latest.payload.domains) !== JSON.stringify(publishedDomains);
      requestsReady = true; checking = false;
      if (active) { pending = true; input.value = latest.payload.domains.join('\n'); }
      updateDomains();
      if (pending) showPending();
      else if (!currentDesk.publisherStatus?.ready) settingsMessage(domainFeedback,'Publishing is unavailable. Refresh to try again or ask the owner to check the editorial dashboard.');
      else settingsMessage(domainFeedback,'The choices above are published. Proposed changes go through the publishing queue.');
    } catch (error) {
      if (disposed) return;
      checking = false; updateDomains(); retryJobs.hidden = false;
      settingsMessage(domainFeedback,'Could not check pending requests. Try again before editing or queuing subject choices. '+friendlyGoogleError(error),true);
    }
  }
  function showPending() {
    settingsMessage(domainFeedback,'Your subject changes are queued and are not live yet. ');
    domainFeedback.append(link('View publishing queue','#queue','settings-inline-link'));
  }
  domainForm.onsubmit = async event => {
    event.preventDefault();
    if (queuing || checking || pending || !requestsReady || !currentDesk.publisherStatus?.ready) return;
    let domains;
    try { domains = validateDomains(proposed()); }
    catch (error) { input.setAttribute('aria-invalid','true'); settingsMessage(domainFeedback,friendlyGoogleError(error),true); input.focus(); return; }
    if (!domainsDirty()) return;
    const retired = publishedDomains.filter(name => !domains.includes(name));
    if (retired.length && !window.confirm('Remove these choices for new submissions? Existing articles keep their current subject.\n\n'+retired.join('\n'))) return;
    queuing = true; subjects.setAttribute('aria-busy','true'); updateDomains(); settingsMessage(domainFeedback,'Queuing your subject changes…');
    try {
      await enqueue(currentDesk,'domains',{previous:publishedDomains,domains});
      if (disposed) return;
      pending = true; queuing = false; input.value = domains.join('\n'); updateDomains(); showPending();
    } catch (error) {
      if (disposed) return;
      queuing = false; updateDomains(); settingsMessage(domainFeedback,'Could not queue the changes. Your proposed choices are still here. '+friendlyGoogleError(error),true);
    } finally { subjects.removeAttribute('aria-busy'); }
  };
  grid.append(submissions,subjects); root.append(grid);
  if (currentDesk.user.owner) {
    const advanced = el('details','','publication-advanced');
    const summary = el('summary'), text = el('span','Advanced publication settings');
    text.append(el('small','Owner tools for delivery, database access and repository protection'));
    summary.append(icon('M12 8v4m0 4h.01M4 4h16v16H4z'),text);
    advanced.append(summary,securitySettings(),repositorySettings()); root.append(advanced);
  } else root.append(securitySettings());
  loadAvailability(); checkRequests();
  return {
    node:root,
    get dirty() { return availabilityDirty() || domainsDirty(); },
    get busy() { return saving || queuing; },
    wait() {
      navigation.close({restoreFocus:false});
      const target = saving ? subFeedback : domainFeedback;
      settingsMessage(target,'Please wait for this save to finish before leaving.');
      target.tabIndex = -1; target.focus(); target.scrollIntoView({block:'nearest'});
    },
    dispose() { disposed = true; }
  };
}
function queuePanel(page, load) {
  const compact = !load;
  const box = panel(compact ? 'Publishing activity' : 'Publishing queue');
  const pulse = desk.publisherStatus;
  const state = publisherState(pulse);
  const attention = [];
  const visible = page.items;
  const pending = visible.filter(job => ['queued','processing','committed'].includes(job.state));
  const failed = visible.filter(job => job.state === 'failed').length;
  const delayed = pending.some(job => Date.now() - job.created?.toMillis() > 45*60000);
  const summary = visible.length ? ' · ' + pending.length + ' waiting out of ' + visible.length + ' shown' : '';
  box.append(el('p','Publisher · ' + state + ' · ' + (date(pulse?.checked) || 'No check yet') + summary));
  if (state === 'Overdue') attention.push(pulse.checked ? 'The publisher has not checked in for over 45 minutes.' : 'Waiting for the first publisher check.');
  if (pulse?.failures) attention.push(pulse.failures === 1 ? 'The last publishing check failed. An automatic retry is pending.' :
    pulse.failures + ' consecutive publishing checks failed.');
  if (pulse?.saturated) attention.push('The last check reached the batch limit. More requests may still be waiting.');
  if (pulse?.oldestPendingMinutes >= 30) attention.push('The oldest request had waited ' + pulse.oldestPendingMinutes + ' minutes when the last check started.');
  if (pulse?.failedJobs && !failed) attention.push('Some requests failed in the last publishing check.');
  if (delayed && !(pulse?.oldestPendingMinutes >= 30)) attention.push('Some work has been waiting over 45 minutes.');
  if (failed) attention.push(failed === 1 ? 'One displayed request failed.' : failed + ' displayed requests failed.');
  if (attention.length) {
    const alert = el('div','','publishing-notice');
    alert.setAttribute('role','status');
    alert.append(el('strong','Check publishing'),el('p',attention.join(' ')));
    if (compact) alert.append(link('Review publishing queue','#queue','quiet'));
    else if (!desk.user.owner) alert.append(el('p','Refresh after the next check. If a delay continues, contact the site owner.'));
    box.append(alert);
  }
  if (!compact) {
    box.append(el('p','GitHub schedules checks every 10 minutes. Committed work is saved in GitHub. Deployed means the public site has caught up.'));
    if (desk.user.owner) {
      const help = el('details');
      const actions = el('div','','ed-actions');
      actions.append(link('Editorial publishing',repo+'/actions/workflows/publish.yml'),
        link('Publish Perspectives','https://github.com/ilyasferozi121-svg/Perspectives/actions/workflows/publish.yml'),
        link('Backup timer setup',repo+'/blob/main/docs/BACKUP-TIMER.md'));
      help.open = attention.length > 0;
      help.append(el('summary','Delayed publication?'),
        el('p','For queued work, open Editorial publishing and choose Run workflow on main. If a guest article or profile is waiting for deployment, run Publish Perspectives. Refresh here after the next check.'),actions);
      box.append(help);
    }
  }
  if (!visible.length) box.append(el('p','No publication requests yet.'));
  if (!page.sorted && page.next) box.append(el('p','Dates are sorted within each page. Other pages may include newer requests.'));
  function jobRow(job) {
    const title = {article:'Article',review:'Approved submission',delete:'Article removal',picture:'Picture',
      profile:'Profile update',remove:'Profile removal',guest:'Contributor article',domains:'Article domains'}[job.kind];
    const p = job.payload || {};
    const label = p.values?.title || p.data?.title || p.data?.name || p.path?.split('/').pop();
    const retry = job.state === 'failed' && !['review','picture','domains'].includes(job.kind) &&
      job.actor === desk.user.id && (desk.user.owner || !['article','delete','guest'].includes(job.kind));
    return row(title+(label?' · '+label:''),[date(job.created),job.message].filter(Boolean).join(' · '),
      badge(job.state), job.commit && job.state !== 'processing' && link('Commit',repo+'/commit/'+job.commit,'quiet'),
      retry && button('Retry',async()=>{await enqueue(desk,job.kind,p); await render();}));
  }
  box.append(...visible.map(jobRow));
  const actions = el('div','','ed-actions');
  if (!compact && page.next) {
    let cursor = page.next;
    const more = button('Load more',async()=>{
      const results = await load(cursor);
      if (!box.isConnected) return;
      const entries = results.items.map(jobRow);
      actions.before(...entries);
      cursor = results.next;
      more.hidden = !cursor;
      if (entries.length) {
        entries[0].tabIndex = -1;
        entries[0].focus({preventScroll:true});
      }
    });
    actions.append(more);
  }
  actions.append(again());
  if (compact) actions.append(link('View queue','#queue'));
  box.append(actions);
  return box;
}
async function pageContent() {
  const s = desk.store;
  if (!desk.unified) return [await setup(),securitySettings()];
  const current = desk;
  async function latest(after) {
    const cap = section === 'overview' ? 5 : 50;
    const filters = current.user.owner ? [] : [s.where('actor','==',current.user.id)];
    const page = await readPage(current,'deskJobs',filters,after,['created','desc'],cap);
    if (!page.sorted) page.items.sort(newest('created'));
    return page;
  }
  if (section === 'articles' || section === 'guest-articles') return [await articles()];
  if (section === 'queue') return [queuePanel(await latest(),latest)];
  if (['accounts','authors','admins'].includes(section)) return [await directory()];
  if (section === 'activity') {
    const [events,jobs] = await Promise.all([rows(desk,'deskEvents',s.orderBy('time','desc'),s.limit(50)),latest()]);
    const feed = [...events,...jobs.items.map(job=>({...job,time:job.created,action:job.kind+' · '+job.state}))]
      .sort(newest('time')).slice(0,50);
    const accounts = await recordsById(desk,'deskAccounts',feed.flatMap(e => [e.actor,e.action.startsWith('member-') || e.action.startsWith('admin-') ? e.target : null]));
    const name = id => accounts.get(id)?.name || 'Account';
    const box = panel('Recent actions');
    if (!jobs.sorted && jobs.next) box.append(el('p','Open the publishing queue for more requests. This activity list shows a sample of your publishing history.'));
    for (const item of feed) {
      const target = item.action.startsWith('member-') || item.action.startsWith('admin-') ? ' · '+name(item.target) : '';
      box.append(row(item.action.replaceAll('-',' ')+target,name(item.actor)+' · '+date(item.time)));
    }
    if (!feed.length) box.append(el('p','No activity yet.'));
    return [box];
  }
  if (section === 'settings') {
    settingsEditor = publicationSettings();
    return [settingsEditor.node];
  }
  const count = (collection,filter) => s.getCount(s.query(s.collection(desk.db,collection),filter))
    .then(result=>result.data().count).catch(()=>null);
  const [profiles,pending,jobs] = await Promise.all([
    count('deskProfiles',s.where('handle','>','')),
    count('deskSubmissions',s.where('status','==','pending')),
    latest()
  ]);
  const cards = el('div','','metrics');
  for (const [label,count,url] of [
    ...(desk.user.owner ? [['My Writing',published('articles').length,'#articles']] : []),
    ['Guest articles',published('guest-articles').length,'#guest-articles'],
    ['Author profiles',profiles ?? '—','#authors'],
    ['Awaiting review',pending ?? '—','/contribute/#review']
  ]) {
    const metric = link(label,url);
    metric.append(el('strong',String(count)));
    cards.append(metric);
  }
  const reviews = panel('Review inbox');
  reviews.append(row(pending === null ? 'Open the inbox to check submissions' : pending ? pending+' waiting for a decision' : 'You’re up to date',
    'Review author profiles and guest articles.',link('Open inbox','/contribute/#review','btn secondary')));
  const result = [cards,reviews,queuePanel(jobs)];
  if (desk.user.owner && !desk.publisherStatus?.ready) result.unshift(await setup());
  return result;
}

async function render() {
  if (!desk?.user?.admin) return;
  if (!discardChanges()) {
    history.replaceState(null,'',location.pathname + location.search + '#' + section);
    return false;
  }
  profileEditor?.dispose();
  profileEditor = null;
  settingsEditor?.dispose();
  settingsEditor = null;
  navigation.close({restoreFocus:false});
  profileDirty = false;
  const current = ++generation;
  const tab = tabs.find(item => item.id === location.hash.slice(1)) || tabs.find(item => item.id === 'overview');
  section = tab.id;
  $('heading').textContent = tab.heading;
  const newArticle = document.querySelector('.editorial-heading a');
  newArticle.hidden = section === 'settings';
  const contextLabel = $('editorial-section-label');
  contextLabel.hidden = section !== 'settings';
  contextLabel.textContent = 'Publication controls';
  newArticle.textContent = desk.user.owner ? '+ Personal article' : '+ New submission';
  newArticle.href = desk.user.owner ? '/write/#new' : '/contribute/#new';
  navigation.setActive(section);
  status('');
  view.replaceChildren(el('p','Loading…'));
  try {
    if (desk.unified) {
      let publisher;
      try { publisher = await read(desk,'deskSystem','publisher'); }
      catch (error) { if (section !== 'settings') throw error; }
      if (generation !== current) return false;
      desk.publisherStatus = publisher;
    }
    const nodes = await pageContent();
    if (generation === current) {
      view.replaceChildren(...nodes);
      if (section === 'settings' && new URLSearchParams(location.search).has('security')) {
        const security = $('account-security');
        if (security) {
          const advanced = security.closest('details');
          if (advanced) advanced.open = true;
          const title = security.querySelector('h2');
          title.tabIndex = -1; title.focus({preventScroll:true});
          security.scrollIntoView({block:'start'});
        }
      }
    }
  } catch (error) {
    if (generation !== current) return;
    view.replaceChildren(again());
    fail(error);
  }
}
mountAccount({
  async ready(current, account, menu) {
    if (!account.admin) { location.replace('/contribute/'); return; }
    desk = current;
    navigation = menu;
    tabs = menu.destinations.filter(item => item.heading);
    $('welcome').hidden = true;
    $('dashboard').hidden = false;
    await render();
  },
  clear() {
    profileEditor?.dispose();
    profileEditor = null;
    settingsEditor?.dispose(); settingsEditor = null; approvedDeparture = false;
    navigation = tabs = null;
    profileDirty = false;
    generation++;
    desk = null;
    $('dashboard').hidden = true;
    $('welcome').hidden = false;
    view.replaceChildren();
  },
  beforeSignOut: discardChanges,
  canRefresh: () => !profileEditor && !settingsEditor?.dirty && !settingsEditor?.busy
});
window.addEventListener('hashchange',async()=> {
  const rendered = await render();
  if (rendered !== false && !(section === 'settings' && new URLSearchParams(location.search).has('security'))) $('heading').focus();
});
document.addEventListener('click',event => {
  if (!settingsEditor || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const anchor = event.target.closest('a[href]');
  if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return;
  if (new URL(anchor.href,location.href).href === location.href) return;
  if (!discardChanges()) { event.preventDefault(); event.stopImmediatePropagation(); return; }
  approvedDeparture = true;
},true);
window.addEventListener('beforeunload',event => {
  if (!approvedDeparture && (profileDirty || settingsEditor?.dirty || settingsEditor?.busy)) { event.preventDefault(); event.returnValue = ''; }
});
