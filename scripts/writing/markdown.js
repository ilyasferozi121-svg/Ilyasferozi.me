import MarkdownIt from 'markdown-it';

// Only allow web links, local site paths and anchors in contributor content.
// Disable raw HTML, remote image embedding and automatically detected links.
export function safeLink(value) {
  if (!value || /[\s\\\x00-\x1f\x7f]/.test(value)) return false;
  if (/^(?:\/(?!\/)|#)/.test(value)) return true;
  try {
    const url = new URL(value);
    return /^https?:\/\//i.test(value) && !url.username && !url.password;
  } catch { return false; }
}

export const markdown = new MarkdownIt('commonmark', { html: false, breaks: true, maxNesting: 32 })
  .disable(['image', 'autolink']);
markdown.validateLink = safeLink;

// Guest posts are committed as .html. Escape Liquid on the final output too,
// including code blocks and links. The same renderer is used during review.
export function articleBody(source) {
  return markdown.render(source).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
}
