// Identity and access checks must not load the article editor or Markdown parser.
// Keep these shared primitives identical in the browser and publisher.
export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const validHandle = value => typeof value === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(value);
export const photoLimit = 20000;
export const jpegPrefix = 'data:image/jpeg;base64,';
export const pictureLimit = 18000;
export function validPhoto(value) {
  return validJpeg(value, photoLimit, true);
}

const utf8 = new TextEncoder();
export async function digest(text) {
  const hash = await crypto.subtle.digest('SHA-256', utf8.encode(text));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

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
