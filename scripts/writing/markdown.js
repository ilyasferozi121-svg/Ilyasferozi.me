import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';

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

// Share the Kramdown-compatible subset between visual editing, review and
// publication. Named footnotes survive editing as plain [^id] references.
export function createMarkdown() {
  const md = new MarkdownIt('commonmark', { html: false, breaks: true, maxNesting: 32 })
    .enable('table')
    .use(footnote)
    .disable(['autolink', 'footnote_inline']);
  md.validateLink = safeLink;
  md.renderer.rules.th_open = (tokens, index, options, env, renderer) => {
    tokens[index].attrSet('scope', 'col');
    return renderer.renderToken(tokens, index, options);
  };
  // Repeated references share a number, with a distinct return link for each.
  md.renderer.rules.footnote_caption = (tokens, index) => String(tokens[index].meta.id + 1);
  md.renderer.rules.footnote_block_open = () =>
    '<section class="footnotes" aria-label="Footnotes">\n<h2>References</h2>\n<ol class="footnotes-list">\n';
  // Only validated, embedded JPEGs can become images in a guest post.
  const renderImage = md.renderer.rules.image;
  md.renderer.rules.image = (tokens, index, options, env, renderer) => {
    if (!env.pictures) return renderImage(tokens, index, options, env, renderer);
    const url = env.pictures.get(tokens[index].attrGet('src'));
    const alt = md.utils.escapeHtml(imageText(tokens[index]));
    return url ? '<img src="' + url + '" alt="' + alt + '">' : alt;
  };
  return md;
}

export const markdown = createMarkdown();

export function validJpeg(value, limit, squareOnly = false) {
  if (typeof value !== 'string' || value.length > limit || value.length % 4 !== 0 ||
      !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  let jpg;
  try { jpg = atob(value); } catch { return false; }
  const word = i => jpg.charCodeAt(i) * 256 + jpg.charCodeAt(i + 1);
  if (word(0) !== 0xffd8 || word(jpg.length - 2) !== 0xffd9) return false;
  let sized = false;
  for (let i = 2; i + 4 < jpg.length;) {
    const marker = word(i);
    const size = word(i + 2);
    if (size < 2 || i + 2 + size > jpg.length) return false;
    if (marker === 0xffda) return sized;
    if (marker === 0xffc0 || marker === 0xffc2) {
      const height = word(i + 5);
      if (sized || size < 11) return false;
      const width = word(i + 7);
      if (squareOnly ? height !== width || height < 128 || height > 384 :
          height < 1 || width < 1 || height > 1024 || width > 1024) return false;
      sized = true;
    } else if (![0xffe0, 0xffe2, 0xffdb, 0xffc4, 0xffdd].includes(marker)) return false;
    i += size + 2;
  }
  return false;
}

// Private article images travel inside the existing bounded draft and submission.
// Keep the long data URL out of the editable text. A reference only resolves
// against its own form's map and disappears from storage when removed.
export const jpegPrefix = 'data:image/jpeg;base64,';
export const pictureLimit = 18000;
const pictureRef = /(!\[(?:\\[^\n]|[^\]\\\n])*\]\()(#picture-[a-f0-9-]+)\)/g;
export function addPicture(pictures, url) {
  const key = '#picture-' + crypto.randomUUID();
  pictures.set(key, url);
  return key;
}
export function unpackPictures(body) {
  const pictures = new Map();
  const text = body.replace(/(!\[(?:\\[^\n]|[^\]\\\n])*\]\()data:image\/jpeg;base64,([a-zA-Z0-9+/=]+)\)/g,
    (match, prefix, bytes) => validJpeg(bytes, pictureLimit) ?
      prefix + addPicture(pictures, jpegPrefix + bytes) + ')' : match);
  return { text, pictures };
}
export function articleLength(text, pictures) {
  let length = text.length;
  if (pictures?.size) {
    for (const [, , ref] of text.matchAll(pictureRef)) length += (pictures.get(ref)?.length || ref.length) - ref.length;
  }
  return length;
}
export function packPictures(text, pictures) {
  if (articleLength(text, pictures) > 40000) throw new Error('This draft is too large. Shorten the article or remove an image.');
  return text.replace(pictureRef, (_, prefix, ref) => {
    if (!pictures.has(ref)) throw new Error('An image is missing. Remove it or insert it again.');
    return prefix + pictures.get(ref) + ')';
  });
}

export function imageText(token) {
  return markdown.renderer.renderInlineAsText(token.children || [], markdown.options, {});
}

// Guest posts are committed as .html. Escape Liquid on the final output too,
// including code blocks and links. The same renderer is used during review.
export function articleBody(source) {
  const { text, pictures } = unpackPictures(source);
  return markdown.render(text, { pictures }).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
}
