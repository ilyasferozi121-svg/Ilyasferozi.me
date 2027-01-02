import { parseTags } from './contributor-data.js?v=reliable-1';

// Suggestions come from the public site, never other authors' drafts.
export function articleTopics(container, data) {
  const {domains, tags} = JSON.parse(document.getElementById('article-taxonomy').textContent);
  const names = new Map();
  for (const tag of tags) {
    if (tag.includes(',') || tag.length > 150) continue;
    const key = tag.toLowerCase();
    if (!names.has(key)) names.set(key, tag);
  }
  const group = document.createElement('div');
  group.className = 'article-topics';
  group.innerHTML = `
    <label>Primary domain *
      <select name="domain" required><option value="">Choose a domain</option></select>
      <span class="topic-retired" hidden></span>
    </label>
    <label for="article-tag">Tags *</label>
    <div class="topic-picked"></div>
    <div class="topic-entry">
      <input id="article-tag" type="text" placeholder="e.g. Water security" aria-describedby="topic-count" autocomplete="off" enterkeyhint="done">
      <button type="button">Add</button>
    </div>
    <input name="topics" type="hidden">
    <div id="topic-count" class="topic-count" role="status"></div>
    <div class="topic-options" role="group" aria-label="Suggested tags"></div>`;
  container.append(group);
  const find = selector => group.querySelector(selector);
  const domain = find('select'), topics = find('[name=topics]');
  const input = find('[type=text]'), add = find('.topic-entry button');
  const picked = find('.topic-picked'), options = find('.topic-options'), count = find('.topic-count');
  for (const name of domains) domain.add(new Option(name, name));
  if (domains.includes(data.domain)) domain.value = data.domain;
  else if (data.domain) {
    const note = find('.topic-retired');
    note.textContent = '“' + data.domain + '” is no longer available. Choose a current domain.';
    note.hidden = false;
    domain.onchange = () => { note.hidden = !!domain.value; };
  }

  const normalize = value => parseTags(value).map(tag => names.get(tag.toLowerCase()) || tag);
  let selected = normalize(data.topics || '');
  function tagButton(tag, remove) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = remove ? tag + ' ×' : '+ ' + tag;
    button.setAttribute('aria-label', (remove ? 'Remove ' : 'Add ') + tag);
    button.onclick = () => {
      if (remove) {
        selected = selected.filter(t => t !== tag);
        render();
      } else commit(tag);
      input.focus();
    };
    return button;
  }

  // Include the unfinished entry in FormData on every keystroke, even when
  // Save, Download or Continue is used without first clicking Add.
  function update() {
    const value = normalize([...selected, input.value].join(','));
    topics.value = value.join(',');
    const issue = value.length > 5 ? 'Use at most 5 tags.' :
      topics.value.length > 150 ? 'Shorten the tags to 150 characters in total.' : '';
    input.setCustomValidity(issue || (value.length ? '' : 'Add at least one tag.'));
    input.required = !selected.length;
    count.textContent = issue || value.length + ' of 5 tags · Press Enter or separate tags with commas.';
    count.classList.toggle('topic-error', !!issue);
    add.disabled = !!issue || !input.value.trim();
    const query = input.value.trim().toLowerCase();
    const suggestions = [];
    for (const [key, tag] of names) {
      if (selected.length >= 5 || suggestions.length === 5) break;
      if (!key.includes(query) || selected.includes(tag) || [...selected, tag].join(',').length > 150) continue;
      suggestions.push(tagButton(tag, false));
    }
    options.replaceChildren(...suggestions);
  }

  function render() {
    picked.replaceChildren(...selected.map(tag => tagButton(tag, true)));
    update();
    topics.dispatchEvent(new Event('input', {bubbles:true}));
  }
  function commit(value = input.value) {
    const next = normalize([...selected, value].join(','));
    if (next.length > 5 || next.join(',').length > 150) return;
    selected = next;
    input.value = '';
    render();
  }
  add.onclick = () => { commit(); input.focus(); };
  input.onkeydown = event => {
    if (event.isComposing || event.key !== 'Enter') return;
    event.preventDefault();
    commit();
  };
  input.oninput = event => {
    update();
    if (!event.isComposing && input.value.endsWith(',')) commit();
  };
  render();
  return {domain, topics};
}
