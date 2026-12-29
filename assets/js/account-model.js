import { validHandle, validPhoto } from './contributor-data.js?v=profiles-1';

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

export function quickLinks(account) {
  const links = [['My profile','/profile/']];
  if (!account.ready) {
    if (account.owner) links.push(['Owner setup','/admin/']);
  } else {
    if (account.admin) links.push(['Editorial dashboard','/admin/']);
    if (account.owner) {
      links.push(['New personal article','/write/#new'], ['My drafts','/write/#drafts'], ['My Writing','/admin/#articles']);
    } else if (account.author) {
      links.push(['New article','/contribute/#new'],['My drafts','/profile/#drafts'],
        ['My submissions','/profile/#submissions'],['Edit profile','/contribute/#profile']);
    } else links.push(['My application','/contribute/#profile']);
    if (account.admin) links.push(['Review inbox','/contribute/#review'],['Settings','/admin/#settings']);
  }
  if (account.publicUrl) links.push(['View public profile',account.publicUrl]);
  return links;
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
