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

for (const copy of document.querySelectorAll('.feed-copy')) {
  const address = copy.parentElement.querySelector('a').href;
  const result = copy.closest('.reader-follow').querySelector('.feed-result');
  copy.hidden = false;
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(address);
      result.textContent = 'RSS link copied. Paste it into your feed reader.';
    } catch {
      result.textContent = 'Copy this link for your feed reader — ' + address;
    }
  });
}
