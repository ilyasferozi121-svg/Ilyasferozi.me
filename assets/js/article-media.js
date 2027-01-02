// Referenced images belong to a single private submission. Do not persist the
// entire editor map, which may also include removed or replaced pictures.
import { jpegPrefix, validJpeg, pictureLimit, Problem } from './account-data.js?v=auth-1';

const refs = /(!\[(?:\\[^\n]|[^\]\\\n])*\]\()(#picture-[a-f0-9-]+)\)/g;
export const maxPictures = 8;
const missing = () => new Problem(400,'An article picture is unavailable. Reopen the draft or insert that picture again.');

export function mediaPayload(body, pictures) {
  const selected = new Map();
  for (const [,,key] of body.matchAll(refs)) {
    if (selected.has(key)) continue;
    const value = pictures.get(key);
    if (key.length > 64 || typeof value !== 'string' || !value.startsWith(jpegPrefix) ||
        !validJpeg(value.slice(jpegPrefix.length),pictureLimit)) throw missing();
    selected.set(key,value);
    if (selected.size > maxPictures)
      throw new Problem(400,'Keep up to eight pictures per article. Remove a picture before saving.');
  }
  return selected.size ? JSON.stringify([...selected]) : null;
}

export function mediaPictures(data, record) {
  if (!data.mediaVersion || record?.version !== data.mediaVersion) throw missing();
  let photos;
  try { photos = new Map(JSON.parse(record.photos)); }
  catch { throw missing(); }
  // Validate again before using any URL in a preview or a published article.
  const used = mediaPayload(data.body, photos);
  return new Map(used ? JSON.parse(used) : []);
}

export function embedMedia(body, photos) {
  return body.replace(refs, (_,prefix,key) => {
    if (!photos.has(key)) throw missing();
    return prefix + photos.get(key) + ')';
  });
}
