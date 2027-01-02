// Only carry recognized sections and public article paths through sign-in and migration.
const sections = {
  '/profile/': /^(drafts|published|feedback|submissions|settings)$/,
  '/admin/': /^(overview|articles|guest-articles|authors|accounts|admins|queue|activity|settings)$/,
  '/contribute/': /^(desk|photo|profile(?:\/(?:basics|about|background|work|recognition|connect|review))?|new|review|applications|submissions|authors|item-[a-f0-9-]{1,150})$/,
  '/write/': /^(drafts|new)$/
};

export function deskPath(value) {
  if (typeof value !== 'string' || !/^\/(profile|admin|contribute|write)\/(?:[?#]|$)/.test(value)) return '';
  const url = new URL(value, 'https://desk.invalid');
  const {pathname,searchParams,hash} = url;
  const fragment = sections[pathname].test(hash.slice(1)) ? hash : '';
  const article = searchParams.get('article');
  let query = '';
  if (pathname === '/admin/' && searchParams.has('security')) query = '?security';
  if (pathname === '/write/' && article && /^_posts\/\d{4}-\d{2}-\d{2}-[\p{L}\p{N}_-]+\.(?:md|markdown)$/u.test(article))
    query = '?article=' + encodeURIComponent(article);
  return pathname + query + fragment;
}

export function afterSignIn(request, account) {
  const path = deskPath(request);
  if (!path || path.startsWith('/profile/') || !account.ready) return '';
  if (path.startsWith('/admin/')) {
    if (!account.admin) return '';
    if (!account.owner && /#(articles|admins)$/.test(path)) return '/admin/';
  }
  if (path.startsWith('/write/')) {
    if (!account.admin) return '';
    if (!account.owner && (path === '/write/' || path === '/write/#new')) return '/contribute/#new';
  }
  if (path.startsWith('/contribute/')) {
    if (!account.admin && /#(review|applications|submissions|authors)$/.test(path)) return '';
    if (!account.author && /#(photo|new|item-)/.test(path)) return account.owner ? '' : '/contribute/#profile';
  }
  return path;
}
