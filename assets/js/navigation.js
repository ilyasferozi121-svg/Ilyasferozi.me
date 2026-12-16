(() => {
  'use strict';

  const toggle = document.querySelector('.nav-toggle');
  const navigation = document.querySelector('#main-navigation');
  const account = document.querySelector('.account-toggle');
  const panel = document.querySelector('#account-panel');
  if (!window.isSecureContext && location.protocol === 'http:') {
    for (const link of document.querySelectorAll('a[href="/profile/"]')) link.protocol = 'https:';
  }
  const mobile = window.matchMedia('(max-width: 1100px)');

  function setOpen(button) {
    const main = button === toggle;
    toggle.setAttribute('aria-expanded', String(main));
    navigation.classList.toggle('is-open', main);
    if (account) {
      panel.hidden = button !== account;
      account.setAttribute('aria-expanded', String(!panel.hidden));
    }
  }

  for (const button of [toggle,account].filter(Boolean)) {
    button.onclick = () => setOpen(button.getAttribute('aria-expanded') === 'true' ? null : button);
  }
  document.addEventListener('click', event => {
    if (!toggle.contains(event.target) && !account?.contains(event.target)) setOpen(null);
  });
  document.addEventListener('focusin', event => {
    if (panel && !panel.hidden && !panel.contains(event.target) && !account.contains(event.target)) setOpen(null);
    if (mobile.matches && navigation.classList.contains('is-open') &&
        !toggle.contains(event.target) && !navigation.contains(event.target)) setOpen(null);
  });
  document.addEventListener('keydown', event => {
    const open = document.querySelector('.nav button[aria-expanded="true"]');
    if (event.key === 'Escape' && open) {
      setOpen(null);
      open.focus();
    }
  });
  mobile.addEventListener('change', () => setOpen(null));
})();
