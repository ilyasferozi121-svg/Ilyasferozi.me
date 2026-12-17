const toggle = document.querySelector('.toggle');
const menu = document.querySelector('#pub-nav');
const small = matchMedia('(max-width: 740px)');
function setMenu(open) {
  toggle.hidden = !small.matches;
  toggle.setAttribute('aria-expanded', String(open));
  menu.hidden = small.matches && !open;
}
toggle.addEventListener('click', () => setMenu(menu.hidden));
small.addEventListener('change', () => setMenu(false));
menu.addEventListener('click', () => setMenu(false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && small.matches && !menu.hidden) {
    setMenu(false);
    toggle.focus();
  }
});
setMenu(false);

// Share the account controls with the writing desk without opening both menus.
const accountButton = document.querySelector('.account-toggle');
const panel = document.querySelector('#account-panel');
if (accountButton && panel) {
  const closeAccount = () => {
    accountButton.setAttribute('aria-expanded','false');
    panel.hidden = true;
  };
  accountButton.addEventListener('click', () => {
    setMenu(false);
    panel.hidden = !panel.hidden;
    accountButton.setAttribute('aria-expanded',String(!panel.hidden));
  });
  for (const type of ['click','focusin']) {
    document.addEventListener(type, event => {
      if (!event.target.closest('.account-nav')) closeAccount();
    });
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      closeAccount();
      accountButton.focus();
    }
  });
  small.addEventListener('change',closeAccount);
  if (!isSecureContext && location.protocol === 'http:') {
    for (const link of document.querySelectorAll('a[href^="/profile/"],a[href^="/contribute/"]')) link.protocol = 'https:';
  }
}
