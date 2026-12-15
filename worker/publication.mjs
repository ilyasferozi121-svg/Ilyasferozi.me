// Only these fields cross from the private desk to Jekyll. Never accept raw
// front matter, Markdown, HTML, Git paths or author IDs from the submitter.
export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const fields = {
  profile: { name: 90, headline: 140, location: 90, institution: 150, bio: 3000,
    education: 1500, experience: 1500, interests: 600, website: 300, linkedin: 300, orcid: 300 },
  post: { title: 140, summary: 400, topics: 150, body: 40000 }
};

export function validate(kind, input, submit) {
  if (!['profile', 'post'].includes(kind) || !input || typeof input !== 'object') {
    throw new Problem(400, 'Choose a profile or an article.');
  }
  const data = {};
  for (const [key, limit] of Object.entries(fields[kind])) {
    const raw = input[key] ?? '';
    if (typeof raw !== 'string' || raw.length > limit || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(raw)) {
      throw new Problem(400, 'Check the ' + key + ' field and its length limit.');
    }
    data[key] = raw.trim().replace(/\r\n?/g, '\n');
  }
  if (submit) {
    const required = kind === 'profile' ? ['name', 'headline', 'bio'] : ['title', 'summary', 'body'];
    for (const key of required) if (!data[key]) throw new Problem(400, 'Please complete ' + key + '.');
  }
  for (const key of ['website', 'linkedin', 'orcid']) {
    if (!data[key]) continue;
    let url;
    try { url = new URL(data[key]); } catch {}
    if (!url || url.protocol !== 'https:' || url.username || url.password ||
        (key === 'linkedin' && !['linkedin.com', 'www.linkedin.com'].includes(url.hostname)) ||
        (key === 'orcid' && url.hostname !== 'orcid.org')) {
      throw new Problem(400, 'Enter a valid HTTPS link for ' + key + '.');
    }
    data[key] = url.href;
  }
  return data;
}

function frontMatter(fields) {
  const lines = Object.entries(fields).map(([key, value]) =>
    key + ': ' + JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029'));
  return ['---', ...lines, '---', ''].join('\n');
}

function articleBody(text) {
  // These are .html posts. Escape Liquid delimiters as well as HTML.
  return text.split(/\n\s*\n/).map(part => {
    const tag = part.startsWith('## ') ? 'h2' : 'p';
    const plain = tag === 'h2' ? part.slice(3) : part;
    const safe = plain.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      .replaceAll('{', '&#123;').replaceAll('}', '&#125;').replaceAll('\n', '<br>');
    return '<' + tag + '>' + safe + '</' + tag + '>';
  }).join('\n') + '\n';
}

export function publication(row, profile) {
  const data = validate(row.kind, JSON.parse(row.data), true);
  if (row.kind === 'profile') {
    return {
      path: '_authors/' + row.handle + '.html',
      sha: profile?.sha,
      text: frontMatter({ layout: 'author', page_id: 'blogs', title: data.name,
        description: data.headline, github_id: row.user_id, handle: row.handle, ...data })
    };
  }
  if (!profile) throw new Problem(403, 'An approved profile is required.');
  const slug = data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '') || 'article';
  const file = row.publication_day + '-' + slug + '-' + row.id.slice(0, 12) + '.html';
  return {
    path: '_posts/' + file,
    text: frontMatter({ layout: 'post', title: data.title, description: data.summary,
      author_handle: profile.handle, tags: data.topics.split(',').map(t => t.trim()).filter(Boolean) })
      + articleBody(data.body)
  };
}
