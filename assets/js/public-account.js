// Public pages stay static unless this browser has previously signed in.
// Only Firebase and Firestore can establish identity and permissions.
const marker = 'ilyas.account.active';
const enter = document.querySelector('.account-enter');
// End public transitions before following a link into a private desk.
const motion = document.querySelector('#public-motion');
document.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (!link || link.origin !== location.origin || link.target === '_blank' || event.metaKey || event.ctrlKey) return;
  if (motion) motion.disabled = /^\/(profile|admin|contribute|write|recover)\//.test(link.pathname);
  if (link.pathname !== '/profile/') return;
  try { sessionStorage.setItem('ilyas.account.return', location.pathname); } catch {}
});
let started = false;
function restore() {
  if (!window.isSecureContext || started || !enter) return;
  try {
    if (!sessionStorage.getItem(marker) && !localStorage.getItem(marker)) {
      document.documentElement.removeAttribute('data-account-pending');
      return;
    }
  } catch { return; }
  document.documentElement.setAttribute('data-account-pending','');
  started = true;
  import('./account-session.js?v=navigation-1').then(({mountAccount}) => mountAccount()).catch(() => {
    document.documentElement.removeAttribute('data-account-pending');
    started = false;
  });
}
restore();
window.addEventListener('storage', event => {
  if (event.key === marker && event.newValue) restore();
});
window.addEventListener('pageshow', e => {
  if (motion) motion.disabled = false;
  if (e.persisted && started) location.reload();
  else if (e.persisted) restore();
});
