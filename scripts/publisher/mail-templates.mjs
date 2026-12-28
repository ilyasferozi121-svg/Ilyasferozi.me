const site = 'https://perspectives.ilyasferozi.me';
const escapeHTML = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');

// Subjects and destinations never include a contributor's name, title or draft.
function message(type, kind, url) {
  if (type === 'welcome') return [
    'Welcome to Perspectives',
    'Thank you for joining our community of readers and writers. If you’d like to contribute, our publishing guide explains how to create an author profile and submit your first article.',
    'Read the publishing guide', site + '/publish/'
  ];
  if (!['profile','post'].includes(kind)) throw new Error('Invalid email submission kind');
  const profile = kind === 'profile';
  const item = profile ? 'author profile' : 'article';
  const desk = site + (profile ? '/contribute/#profile' : '/profile/#submissions');
  switch (type) {
    case 'submitted': return [
      'We received your ' + item,
      'Thank you for sending your ' + item + ' to Perspectives. You can follow its progress in your writing desk.',
      'View your submission', desk
    ];
    case 'review': return [
      profile ? 'An author profile is ready for review' : 'An article is ready for review',
      'Open the editorial inbox to read the submission and record your decision.',
      'Open the review inbox', site + '/contribute/#review'
    ];
    case 'changes': return [
      'Please revise your ' + item,
      'Our editors would like to see a revised version. Please review their feedback, update your ' + item + ' and submit it again when you’re ready.',
      'Review your submission', desk
    ];
    case 'declined': return [
      'Your ' + item + ' was declined',
      'Thank you for taking the time to submit your ' + item + '. We’re unable to accept this submission. We appreciate your interest in Perspectives.',
      'View your submission', desk
    ];
    case 'approved': return [
      'Your ' + item + ' was approved',
      profile ? 'Your author profile is approved. You can now submit articles for editorial review.'
        : 'Our editors have accepted your article for publication. We’ll send you a link when it goes live.',
      profile ? 'Open your writing desk' : 'View your submission', profile ? site + '/contribute/#new' : desk
    ];
    case 'published':
      if (profile || typeof url !== 'string' || !/^https:\/\/perspectives\.ilyasferozi\.me\/blogs\/[a-z0-9][a-z0-9-]*\/$/.test(url))
        throw new Error('Invalid publication link');
      return [
        'Your article is live',
        'Congratulations! Your article is now available on Perspectives. You can share the link with your readers.',
        'Read your article', url
      ];
    default: throw new Error('Unknown email type');
  }
}

export function renderMail({type, kind, feedback, url}) {
  const [heading, body, action, href] = message(type, kind, url);
  let note = '';
  if (type === 'changes' || type === 'declined') {
    if (typeof feedback !== 'string' || !feedback.trim() || [...feedback].length > 800)
      throw new Error('Invalid editorial feedback');
    note = feedback.trim().replace(/\r\n?/g, '\n');
  }
  const subject = type === 'welcome' ? heading : 'Perspectives · ' + heading;
  const text = [heading, body, ...(note ? ['Editorial feedback\n' + note] : []),
    action + '\n' + href, 'The Perspectives editorial team'].join('\n\n');
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHTML(subject)}</title></head>
<body style="margin:0;background:#fbf9f2;color:#142d36;font:16px/1.6 Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;margin:0 auto">
<tr><td style="padding:30px 24px">
<p style="margin:0 0 28px;padding-bottom:12px;border-bottom:2px solid #ad4027;font:bold 26px Georgia,serif">Perspectives</p>
<h1 style="margin:0 0 16px;font:normal 30px/1.2 Georgia,serif">${escapeHTML(heading)}</h1>
<p style="margin:0 0 24px">${escapeHTML(body)}</p>${note ? `
<div style="margin:0 0 24px;border-left:3px solid #ad4027;padding-left:16px;overflow-wrap:anywhere;word-break:break-word">
<strong>Editorial feedback</strong><br>${escapeHTML(note).replaceAll('\n','<br>')}</div>` : ''}
<a href="${escapeHTML(href)}" style="display:inline-block;padding:12px 18px;background:#142d36;color:#ffffff;text-decoration:none;font-weight:bold">${escapeHTML(action)}</a>
<p style="margin:32px 0 0;color:#526269;font-size:14px">The Perspectives editorial team</p>
</td></tr></table></body></html>`;
  return {subject, text, html};
}
