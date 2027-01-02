import { validHandle, validPhoto } from './account-data.js?v=auth-1';

export const labels = {
  draft:'Private draft', changes:'Changes requested', pending:'In review',
  approved:'Approved', declined:'Declined', publishing:'Publishing'
};

export function accountFor(desk, portfolio = '/') {
  const {user, approvedProfile} = desk;
  const profile = !user.owner && validHandle(approvedProfile?.handle) ? approvedProfile : null;
  const author = !!profile;
  const role = user.owner ? 'Owner' : user.admin ? 'Administrator' : author ? 'Contributing author' : 'Applicant';
  const name = user.owner ? 'Mohammad Ilyas' : profile?.data?.name || user.login || 'Google account';
  const photos = [];
  if (user.owner) photos.push('/source-assets/portrait/mohammad-ilyas-profile-96.webp');
  else if (validPhoto(profile?.data?.photo)) photos.push('data:image/jpeg;base64,' + profile.data.photo);
  if (typeof user.photo === 'string' && /^https:\/\/[\w.-]+\.googleusercontent\.com\//i.test(user.photo)) photos.push(user.photo);
  return {
    role,name,photos,author,profile,owner:user.owner,admin:user.admin,ready:!!desk.unified,
    publicUrl:user.owner ? portfolio : author ? '/authors/' + profile.handle + '/' : ''
  };
}

// A missing or detached byline requires the owner. The publisher rechecks Git.
export function mayEditArticle(desk, handle, authorId) {
  return desk.user.owner || !!(desk.user.admin && desk.approvedProfile?.handle &&
    validHandle(handle) && handle !== desk.approvedProfile.handle && authorId !== desk.user.id);
}

// The universal menu and the dashboard router share one set of role-filtered
// destinations. Only local /admin/ sections have a dashboard heading.
export function accountDestinations({admin, owner, author, ready, publicUrl}) {
  const items = [];
  function add(group, id, label, href, heading) {
    items.push({group, id, label, href, heading});
  }
  function dashboard(group, id, label, heading = label) {
    add(group, id, label, id === 'overview' ? '/admin/' : '/admin/#' + id, heading);
  }
  const accountGroup = admin || author ? 'Account' : 'Getting started';
  add(accountGroup, 'profile', 'My profile', '/profile/');
  add('Account', 'preferences', 'Account settings', '/profile/#settings');
  if (!ready) {
    if (owner) dashboard('Account', 'overview', 'Owner setup');
  } else {
    if (owner) {
      add('', 'new', 'New personal article', '/write/#new');
      add('Writing', 'write', 'Writing desk', '/write/');
      add('Writing', 'drafts', 'My drafts', '/write/#drafts');
      dashboard('Writing', 'articles', 'My Writing');
    } else if (author) {
      add('Account', 'edit-profile', 'Edit profile', '/contribute/#profile');
      add('', 'new', 'New article', '/contribute/#new');
      add('Writing', 'write', 'Writing desk', '/contribute/#desk');
      add('Writing', 'drafts', 'My drafts', '/profile/#drafts');
      add('Writing', 'submissions', 'My submissions', '/profile/#submissions');
      if (admin) add('Writing', 'library', 'Writing library', '/write/#drafts');
    } else {
      add(accountGroup, 'application', 'Author application', '/contribute/#profile');
    }
    if (admin) {
      dashboard('Perspectives', 'overview', 'Editorial dashboard', 'Overview');
      add('Perspectives', 'applications', 'Profile requests', '/contribute/#applications');
      add('Perspectives', 'inbox', 'Review inbox', '/contribute/#review');
      dashboard('Perspectives', 'guest-articles', 'Guest articles');
      dashboard('Perspectives', 'authors', 'Authors');
      dashboard('Administration', 'queue', owner ? 'Publishing queue' : 'My publishing queue', 'Publishing queue');
      dashboard('Administration', 'accounts', 'User accounts');
      if (owner) dashboard('Administration', 'admins', 'Administrators');
      dashboard('Administration', 'activity', 'Activity log');
      dashboard('Administration', 'settings', 'Publication settings');
    }
  }
  // The owner's public profile doubles as the portfolio preview.
  if (publicUrl) add('', 'public', 'View public profile', publicUrl);
  return items;
}

export function publisherState(pulse) {
  if (!pulse?.ready) return 'Setup pending';
  if (!pulse.checked || Date.now() - pulse.checked.toMillis() > 45*60000) return 'Overdue';
  return pulse.failures ? 'Retry pending' : 'Connected';
}

export function articleGroups(items) {
  const posts = items.filter(item => item.kind === 'post');
  return {
    drafts: posts.filter(item => ['draft','changes'].includes(item.status)),
    submissions: posts.filter(item => item.status !== 'draft'),
    feedback: items.filter(item => item.feedback)
  };
}
