import { photoLimit, validPhoto } from './contributor-data.js?v=profiles-1';
import { jpegPrefix as jpeg, pictureLimit, validJpeg } from './writing/markdown.js?v=3';

const maxBytes = 12 * 1024 * 1024;

export function portrait(data, alt = '') {
  if (!validPhoto(data.photo)) return null;
  const image = document.createElement('img');
  image.className = 'desk-portrait';
  image.alt = alt;
  image.src = jpeg + data.photo;
  return image;
}

async function readPhoto(file, profile = true) {
  if (!file.size || file.size > maxBytes) throw new Error('Choose a picture up to 12 MB.');
  // Accept only raster image signatures, regardless of the name or MIME type.
  const head = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!head.startsWith('\xff\xd8\xff') && !head.startsWith('\x89PNG\r\n\x1a\n') &&
      !(head.startsWith('RIFF') && head.slice(8) === 'WEBP')) {
    throw new Error('Choose a JPG, PNG or WebP picture.');
  }
  let image;
  try { image = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error('Could not open this picture. Try a different JPG, PNG or WebP file.'); }
  try {
    if (profile && Math.min(image.width, image.height) < 128) throw new Error('Choose a picture at least 128 pixels wide and tall.');
    const source = document.createElement('canvas');
    const scale = Math.min(1, 2048 / Math.max(image.width, image.height));
    source.width = Math.round(image.width * scale);
    source.height = Math.round(image.height * scale);
    if (Math.min(source.width, source.height) < (profile ? 64 : 1)) throw new Error('Choose a less panoramic picture.');
    const context = source.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, source.width, source.height);
    context.drawImage(image, 0, 0, source.width, source.height);
    return source;
  } finally { image.close(); }
}

// Re-encode locally to remove metadata. Keep the entire picture and adjust
// quality and dimensions to fit the same private channel as the article.
export async function articlePicture(file, remaining) {
  const budget = Math.min(pictureLimit, remaining - jpeg.length);
  const source = await readPhoto(file, false);
  const canvas = document.createElement('canvas');
  for (const edge of [1024, 800, 640, 512, 384, 288, 192]) {
    const scale = Math.min(1, edge / Math.max(source.width, source.height));
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.84, 0.69, 0.55]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.startsWith(jpeg) && validJpeg(url.slice(jpeg.length), budget)) return url;
    }
  }
  throw new Error('There is too little draft space for this image. Shorten the article or remove another image.');
}

function cropPhoto(source, zoom, horizontal, vertical) {
  const side = Math.min(source.width, source.height) / zoom;
  const left = (source.width - side) * horizontal;
  const top = (source.height - side) * vertical;
  const canvas = document.createElement('canvas');
  // Re-encode only the visible square. Neither the original file nor its
  // EXIF metadata is included in the draft, review or published profile.
  for (const size of [384, 320, 256, 192, 128]) {
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, left, top, side, side, 0, 0, size, size);
    for (const quality of [0.87, 0.73]) {
      const base64 = canvas.toDataURL('image/jpeg', quality).slice(jpeg.length);
      if (base64.length <= photoLimit && validPhoto(base64)) return base64;
    }
  }
  throw new Error('Could not prepare a small enough picture. Try a different photo.');
}

// Only the processed JPEG is a named form field. Profile edits by the site
// owner preserve it, while the author controls the uploaded image and crop.
export function pictureField(form, data, editable, { node, button }) {
  const original = data.photo || '';
  const result = node('input');
  result.type = 'hidden';
  result.name = 'photo';
  result.value = original;
  form.append(result);
  if (!editable) {
    const image = portrait(data, 'Current profile picture');
    if (image) form.append(image);
    return;
  }

  const group = node('fieldset', '', 'desk-picture');
  group.append(node('legend', 'Profile picture *'));
  const row = node('div', '', 'desk-picture-row');
  const preview = node('div', '', 'desk-picture-preview');
  const controls = node('div');
  const file = node('input');
  file.type = 'file';
  file.accept = 'image/jpeg,image/png,image/webp';
  file.hidden = true;
  file.setAttribute('aria-label', 'Upload profile picture');
  const choose = button('', () => file.click());
  const undo = button('Undo', () => {
    source = null;
    render(original);
    form.dispatchEvent(new Event('input'));
  }, 'desk-picture-undo');
  const hint = node('p', 'Use your own photo. JPG, PNG or WebP, up to 12 MB.', 'desk-note');
  const message = node('p', '', 'desk-note');
  message.setAttribute('role', 'status');
  controls.append(file, choose, undo, hint);
  row.append(preview, controls);
  const adjustments = node('div', '', 'desk-picture-adjust');
  function range(title, min, max, start) {
    const label = node('label', title);
    const input = node('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    input.value = start;
    label.append(input);
    adjustments.append(label);
    return input;
  }
  const zoom = range('Zoom', 100, 300, 100);
  const x = range('Horizontal position', 0, 100, 50);
  const y = range('Vertical position', 0, 100, 50);
  group.append(row, adjustments, message);
  form.append(group);
  let source = null;
  function render(value) {
    result.value = value;
    preview.replaceChildren(portrait({ photo: value }, 'Profile picture preview') || node('span', 'No photo'));
    choose.textContent = value ? 'Change picture' : 'Choose picture';
    undo.hidden = adjustments.hidden = !source;
    message.classList.remove('desk-photo-error');
    message.textContent = source ? 'Only the cropped picture will be submitted. It becomes public after approval.' : '';
  }

  function adjust() {
    if (!source) return;
    const scale = zoom.valueAsNumber / 100;
    x.disabled = scale === 1 && source.width <= source.height;
    y.disabled = scale === 1 && source.height <= source.width;
    render(cropPhoto(source, scale, x.valueAsNumber / 100, y.valueAsNumber / 100));
  }

  function failed(error) {
    message.classList.add('desk-photo-error');
    message.textContent = error.message;
  }

  adjustments.oninput = () => {
    try { adjust(); } catch (error) { failed(error); }
  };
  file.onchange = async () => {
    const picked = file.files[0];
    file.value = '';
    if (!picked) return;
    group.disabled = true;
    form.setAttribute('aria-busy', 'true');
    message.textContent = 'Preparing picture…';
    try {
      const next = await readPhoto(picked);
      if (!form.isConnected) return;
      const previous = source;
      source = next;
      zoom.value = 100;
      x.value = y.value = 50;
      try { adjust(); } catch (error) { source = previous; throw error; }
    } catch (error) { failed(error); }
    finally {
      group.disabled = false;
      form.removeAttribute('aria-busy');
    }
  };
  render(original);
}
