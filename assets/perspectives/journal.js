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
