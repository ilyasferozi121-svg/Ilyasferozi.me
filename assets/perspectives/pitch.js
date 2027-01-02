(() => {
  const workspace = document.querySelector('#pitch-workspace');
  if (!workspace) return;

  const topic = workspace.querySelector('#pitch-topic');
  const title = workspace.querySelector('#pitch-title');
  const idea = workspace.querySelector('#pitch-idea');
  const sources = workspace.querySelector('#pitch-sources');
  const format = workspace.querySelector('#pitch-format');
  const preview = workspace.querySelector('#pitch-preview');
  const count = workspace.querySelector('#pitch-count');
  const copy = workspace.querySelector('#pitch-copy');
  const download = workspace.querySelector('#pitch-download');
  const status = workspace.querySelector('#pitch-status');

  // Only the public subject slug travels between pages.
  const slug = new URLSearchParams(location.search).get('topic');
  if (slug && Array.from(topic.options).some(option => option.value === slug)) {
    topic.value = slug;
  }

  function showQuestion() {
    workspace.querySelector('#pitch-question').textContent = topic.selectedOptions[0]?.dataset.question || '';
  }

  function update() {
    const paragraphs = [title, idea, sources, format].map(field => field.value.trim()).filter(Boolean);
    const empty = paragraphs.length === 0;
    if (!empty && topic.value) paragraphs.unshift(topic.selectedOptions[0].text);
    preview.value = paragraphs.join('\n\n');
    const words = preview.value.match(/\S+/g)?.length || 0;
    count.textContent = words + (words === 1 ? ' word' : ' words');
    copy.disabled = download.disabled = empty;
    status.textContent = '';
  }

  topic.addEventListener('input', showQuestion);
  workspace.querySelector('.pitch-fields').addEventListener('input', update);
  copy.addEventListener('click', async () => {
    const text = preview.value;
    try {
      await navigator.clipboard.writeText(text);
      if (text === preview.value) status.textContent = 'Pitch copied. Paste it into the contact form when ready.';
    } catch {
      preview.focus();
      preview.select();
      status.textContent = 'Use Copy on the selected text or download the file.';
    }
  });

  download.addEventListener('click', () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([preview.value], {type: 'text/plain;charset=utf-8'}));
    link.download = 'perspectives-pitch.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    status.textContent = 'Download requested. Check your downloads for perspectives-pitch.txt.';
  });

  showQuestion();
  update();
  document.querySelector('#pitch-outline').hidden = true;
  workspace.hidden = false;
})();
