// Keep only recognized desk locations. Never pass arbitrary query data or credentials.
const link = document.getElementById('new-desk');
const next = new URL(link.href);
const query = new URLSearchParams(location.search);
const paths = {
  '/profile/': /^(drafts|published|feedback|submissions)$/,
  '/admin/': /^(overview|articles|guest-articles|authors|accounts|admins|queue|activity|settings)$/,
  '/contribute/': /^(photo|profile|new|review|applications|submissions|authors|item-[a-f0-9-]{1,150})$/,
  '/write/': /^(drafts|new)$/
};
if (paths[next.pathname]?.test(location.hash.slice(1))) next.hash = location.hash;
if (next.pathname === '/admin/' && query.has('security')) next.search = '?security';
const article = query.get('article');
if (next.pathname === '/write/' && article && /^_posts\/\d{4}-\d{2}-\d{2}-[\p{L}\p{N}_-]+\.(?:md|markdown)$/u.test(article))
  next.searchParams.set('article',article);
link.href = next;
location.replace(next);
