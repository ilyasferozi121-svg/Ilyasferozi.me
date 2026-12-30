(() => {
  'use strict';
  const toggle = document.querySelector('.nav-toggle');
  const navigation = document.querySelector('#main-navigation');
  const scrim = document.querySelector('.nav-scrim');
  if (!window.isSecureContext && location.protocol === 'http:') {
    for (const link of document.querySelectorAll('a[href="/profile/"]')) link.protocol = 'https:';
  }
  if (!toggle || !navigation || !scrim) return;
  let compact = toggle.getClientRects().length > 0;
  const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';

  function show(open) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.querySelector('span').textContent = open ? 'Close' : 'Menu';
    navigation.classList.toggle('is-open', open);
    scrim.hidden = !open;
  }

  function dismiss() {
    show(false);
    toggle.focus({preventScroll:true});
  }

  toggle.addEventListener('click', () => show(!isOpen()));
  // WebKit needs a listener on the backdrop itself to emit a click after a tap.
  scrim.addEventListener('click', dismiss);
  document.addEventListener('click', event => {
    if (isOpen() && !toggle.contains(event.target)) show(false);
  });
  document.addEventListener('focusin', event => {
    if (isOpen() && !toggle.contains(event.target) && !navigation.contains(event.target)) show(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && isOpen()) dismiss();
  });
  function syncLayout() {
    const next = toggle.getClientRects().length > 0;
    if (compact === next) return;
    compact = next;
    const focused = document.activeElement;
    show(false);
    if (compact && navigation.contains(focused)) toggle.focus({preventScroll:true});
    if (!compact && focused === toggle) navigation.querySelector('a').focus({preventScroll:true});
  }
  if ('ResizeObserver' in window) new ResizeObserver(syncLayout).observe(toggle);
  else window.addEventListener('resize', syncLayout);
  window.addEventListener('pageshow', () => show(false));
})();
