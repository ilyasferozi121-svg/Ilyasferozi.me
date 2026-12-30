(() => {
  const root = document.documentElement;
  const buttons = document.querySelectorAll('.theme-switch');
  const key = 'ilyas.appearance';
  function apply(dark) {
    if (dark) root.dataset.appearance = 'dark';
    else delete root.dataset.appearance;
    for (const button of buttons) button.setAttribute('aria-pressed', String(dark));
  }
  function restore() {
    try { apply(localStorage.getItem(key) === 'dark'); }
    catch { apply(root.dataset.appearance === 'dark'); }
  }
  restore();
  for (const button of buttons) {
    button.hidden = false;
    button.addEventListener('click', () => {
      apply(root.dataset.appearance !== 'dark');
      try { localStorage.setItem(key, root.dataset.appearance || 'light'); }
      catch { /* Keep the visitor’s choice for this page. */ }
    });
  }
  window.addEventListener('storage', event => { if (!event.key || event.key === key) restore(); });
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
})();
