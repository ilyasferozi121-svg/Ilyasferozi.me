import { AuthorDirectory } from './author-directory.js?v=5';
import { portrait } from './contributor-photo.js?v=5';
import { rulesForOwner } from './contributor-firebase.js?v=5';
import { Problem } from './contributor-data.js?v=5';

const statusName = entry => {
  if (!entry.github_id && !entry.account) return 'View only';
  if (entry.status === 'removing') return 'Removal pending';
  return entry.status === 'suspended' ? 'Suspended' : 'Active';
};
const count = n => n + (n === 1 ? ' article' : ' articles');

async function updateRules(desk, ui) {
  const { node, button, link, reload, work, current } = ui;
  const response = await fetch('/assets/contributor-firestore.rules?v=4', { cache: 'no-store' });
  if (!response.ok) throw new Problem(502, 'Unable to load the new Firestore rules.');
  const rules = rulesForOwner(await response.text(), desk.user.id);
  if (!current()) return;
  const text = node('textarea');
  text.readOnly = true;
  text.value = rules;
  text.rows = 6;
  text.setAttribute('aria-label', 'Updated Firestore rules');
  const copy = button('Copy rules', async () => {
    try { await navigator.clipboard.writeText(rules); copy.textContent = 'Copied'; }
    catch { text.select(); copy.textContent = 'Copy selected text'; }
  }, 'btn');
  const panel = node('section', '', 'desk-upgrade');
  const actions = node('div', '', 'actions');
  actions.append(copy, link('Open Firestore rules', 'https://console.firebase.google.com/project/' + desk.config.projectId + '/firestore/rules'),
    button('Check again', reload));
  panel.append(node('h2', 'Update Firestore rules'),
    node('p', 'Enable profile pictures for Google authors. The updated rules also keep draft access private and allow you to manage author profiles.'),
    node('p', 'Copy the rules below. In your dedicated Firebase project ' + desk.config.projectId + ', replace the contents of Firestore Database → Rules and select Publish. Wait a minute, then choose Check again.'),
    text, actions);
  work.replaceChildren(panel);
}

export async function manageAuthors(desk, ui, selected) {
  const { node, button, link, work, tools, list, run, current, reload, discard, setDirty, profileForm } = ui;
  if (!desk.user.admin) throw new Problem(403, 'Owner access required.');
  work.replaceChildren(node('p', 'Loading authors…'));
  if (desk.google && !desk.canPublish) {
    ui.publishingPanel();
    if (!await desk.supportsPhotos()) return updateRules(desk, ui);
    try { await desk.accounts(); }
    catch (error) {
      if (error.code === 'permission-denied') return updateRules(desk, ui);
      throw error;
    }
    if (current()) work.replaceChildren(node('h2', 'Connect GitHub to manage authors'),
      node('p', 'Use your owner token with Contents read and write access. You can then review published articles, edit profiles and manage contributor access.'));
    return;
  }
  const directory = new AuthorDirectory(desk);
  const authors = await directory.load();
  if (!current()) return;

  function save(entry, task, message) {
    run(async () => {
      await task();
      if (!current()) return '';
      setDirty(false);
      try { await ui.load(entry.handle); }
      catch { throw new Problem(409, message + ' Refresh to reload your author list.'); }
      return message;
    });
  }

  function edit(entry) {
    const form = profileForm(entry.data);
    form.addEventListener('input', () => setDirty(true));
    const actions = node('div', '', 'actions');
    actions.append(button('Save and publish', () => {
      if (!form.reportValidity()) return;
      const data = Object.fromEntries(new FormData(form));
      save(entry, () => directory.edit(entry, data), 'Profile saved. GitHub Pages is rebuilding.');
    }, 'btn'), button('Cancel', () => show(entry)));
    work.replaceChildren(node('h2', 'Edit profile'),
      node('p', 'The profile address stays the same. Changes will appear on the public website.'), form, actions);
    work.scrollIntoView({ block: 'start' });
  }

  function remove(entry) {
    const input = node('input');
    input.autocomplete = 'off';
    input.spellcheck = false;
    const label = node('label', 'Type ' + entry.handle + ' to confirm');
    input.autocapitalize = 'none';
    label.append(input);
    const choices = node('fieldset', '', 'desk-removal');
    choices.append(node('legend', 'Published articles'));
    for (const [value, title] of [['keep', 'Keep articles with the author’s name'], ['remove', 'Remove all ' + count(entry.posts.length) + ' from the site']]) {
      const radio = node('input');
      radio.type = 'radio';
      radio.name = 'articleChoice';
      radio.value = value;
      radio.checked = value === 'keep';
      const option = node('label', title);
      option.prepend(radio);
      choices.append(option);
    }
    const submit = button(entry.missing ? 'Finish removal' : 'Confirm deletion', () => {
      const choice = choices.querySelector('input:checked').value;
      if (choice === 'remove' && !confirm('Remove the profile and all ' + count(entry.posts.length) + ' by ' + entry.data.name + '?')) return;
      save(entry, () => directory.remove(entry, choice, input.value), 'Author removed. GitHub Pages may take a few minutes to update.');
    }, 'btn desk-danger');
    submit.disabled = true;
    input.oninput = () => { submit.disabled = input.value !== entry.handle; };
    const actions = node('div', '', 'actions');
    actions.append(button('Cancel', () => show(entry)), submit);
    work.replaceChildren(node('h2', 'Remove ' + entry.data.name + '?'),
      node('p', 'This removes the public profile and blocks this account from contributing again. It cannot be undone from this dashboard.'),
      node('p', 'The sign-in account, private drafts, submission history and Git history are retained.', 'desk-note'));
    if (entry.posts.length) work.append(choices);
    work.append(label, actions);
    work.scrollIntoView({ block: 'start' });
  }

  function show(entry) {
    if (!discard()) return;
    setDirty(false);
    for (const row of list.children) row.setAttribute('aria-pressed', String(row.dataset.handle === entry.handle));
    const heading = node('div', '', 'desk-author-heading');
    const title = node('div');
    title.append(node('span', (entry.github_id ? 'GitHub' : 'Google') + ' · ' + statusName(entry), 'eyebrow'),
      node('h2', entry.data.name), node('p', entry.data.headline));
    heading.append(portrait(entry.data) || node('span', entry.data.name.slice(0, 1).toUpperCase(), 'author-initial'), title);
    work.replaceChildren(heading);
    if (!entry.missing) work.append(link('View public profile', '/authors/' + entry.handle + '/'));
    const actions = node('div', '', 'actions');
    const suspend = suspended => save(entry, () => directory.setSuspended(entry, suspended),
      suspended ? 'Author suspended. Published work remains visible.' : 'Author reactivated.');
    if (!entry.github_id && !entry.account) {
      work.append(node('p', directory.needsRules ? 'Update the rules to manage this Google profile.' :
        desk.google ? 'No matching Firebase record. Check this profile in Firebase.' : 'Use your Google reviewer account to manage this profile.', 'desk-feedback'));
      if (directory.needsRules) actions.append(button('Update Firestore rules', () => run(async () => {
        await updateRules(desk, ui);
        return 'Publish the updated rules and check again.';
      })));
    } else if (entry.outOfSync) {
      work.append(node('p', 'GitHub has a newer version. Review the public profile, then sync its details to Firebase.', 'desk-feedback'));
      actions.append(button('Sync profile', () => save(entry, () => directory.sync(entry), 'Firebase profile updated.')));
    } else if (entry.status === 'removing') {
      work.append(node('p', 'Removal was interrupted. This account is blocked until you finish or cancel the removal.', 'desk-feedback'));
      actions.append(button('Resume removal', () => remove(entry), 'btn desk-danger'));
      if (!entry.missing) actions.append(button('Cancel removal and reactivate', () => suspend(false)));
    } else {
      const suspended = entry.status === 'suspended';
      actions.append(button('Edit profile', () => edit(entry), 'btn'),
        button(suspended ? 'Reactivate' : 'Suspend', () => {
          if (suspended || confirm('Suspend ' + entry.data.name + '? Their public profile and articles will remain visible.')) suspend(!suspended);
        }), button('Delete author', () => remove(entry), 'btn secondary desk-danger'));
    }
    work.append(actions, node('h3', 'Published articles (' + entry.posts.length + ')'));
    for (const post of entry.posts) {
      const article = link('', post.url);
      article.className = 'author-publication';
      article.append(node('time', post.date), node('strong', post.title));
      work.append(article);
    }
    if (!entry.posts.length) work.append(node('p', 'No articles published yet.'));
  }

  const search = node('input');
  search.type = 'search';
  search.placeholder = 'Name or profile address';
  const label = node('label', 'Find an author');
  label.append(search);
  const total = node('p', '', 'desk-note');
  tools.append(label, total);
  for (const entry of authors) {
    const row = button('', () => {
      show(entry);
      work.scrollIntoView({ block: 'start' });
    }, 'desk-item');
    row.dataset.handle = entry.handle;
    row.append(node('span', statusName(entry)), node('strong', entry.data.name),
      node('span', (entry.github_id ? 'GitHub' : 'Google') + ' · ' + count(entry.posts.length)));
    list.append(row);
  }
  search.oninput = () => {
    let shown = 0;
    const query = search.value.trim().toLowerCase();
    for (const row of list.children) {
      row.hidden = !(row.textContent + ' ' + row.dataset.handle).toLowerCase().includes(query);
      if (!row.hidden) shown++;
    }
    total.textContent = shown + ' of ' + authors.length + (authors.length === 1 ? ' author' : ' authors');
  };
  search.oninput();
  if (directory.needsRules || (desk.google && !await desk.supportsPhotos())) return updateRules(desk, ui);
  if (authors.length) show(authors.find(author => author.handle === selected) || authors[0]);
  else work.replaceChildren(node('h2', 'No authors yet'), node('p', 'Approved contributor profiles will appear here.'));
}
