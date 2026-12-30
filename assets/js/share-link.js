(() => {
  const controls = document.querySelector('.share-link');
  const url = document.querySelector('link[rel="canonical"]')?.href;
  if (!controls || !url) return;
  const status = controls.querySelector('[role=status]');
  const share = controls.querySelector('button');
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = 'Link copied.';
    } catch {
      const input = document.createElement('input');
      input.readOnly = true;
      input.value = url;
      input.setAttribute('aria-label', 'Page link');
      status.replaceChildren('Copy this link ', input);
      input.select();
    }
  }
  if (navigator.share) {
    share.addEventListener('click', async () => {
      try { await navigator.share({title:document.title,url}); }
      catch (error) { if (error.name !== 'AbortError') await copy(); }
    });
  } else share.remove();
  controls.querySelector('[data-copy]').addEventListener('click', copy);
  controls.hidden = false;
})();
