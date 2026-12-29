// Keep the native Topics disclosure usable even if account restoration is slow.
const topics = document.querySelector('.pub-topics');

for (const type of ['click', 'focusin']) {
  document.addEventListener(type, event => {
    const followedLink = type === 'click' && event.target.closest('a');
    if (followedLink || !topics.contains(event.target)) topics.open = false;
  });
}
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (topics.open) {
    topics.open = false;
    topics.querySelector('summary').focus();
  }
});

if (!isSecureContext && location.protocol === 'http:') {
  for (const link of document.querySelectorAll('a[href^="/profile/"],a[href^="/contribute/"]')) link.protocol = 'https:';
}
