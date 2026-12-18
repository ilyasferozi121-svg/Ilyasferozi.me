// Keep the native Topics disclosure usable even if account restoration is slow.
const topics = document.querySelector('.pub-topics');
const accountButton = document.querySelector('.account-toggle');
const panel = document.querySelector('#account-panel');

function setAccount(open) {
  panel.hidden = !open;
  accountButton.setAttribute('aria-expanded', String(open));
}

accountButton.addEventListener('click', () => setAccount(panel.hidden));
for (const type of ['click', 'focusin']) {
  document.addEventListener(type, event => {
    const followedLink = type === 'click' && event.target.closest('a');
    if (followedLink || !topics.contains(event.target)) topics.open = false;
    if (followedLink || !event.target.closest('.account-nav')) setAccount(false);
  });
}
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (topics.open) {
    topics.open = false;
    topics.querySelector('summary').focus();
  } else if (!panel.hidden) {
    setAccount(false);
    accountButton.focus();
  }
});

if (!isSecureContext && location.protocol === 'http:') {
  for (const link of document.querySelectorAll('a[href^="/profile/"],a[href^="/contribute/"]')) link.protocol = 'https:';
}
