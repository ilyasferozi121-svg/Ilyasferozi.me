// Exercise the same bundled modules served to browsers, with no sign-in or network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { googlePublication } from '../assets/js/contributor-data.js';
import { articleBody, articleLength, jpegPrefix, packPictures, safeLink, unpackPictures } from '../assets/js/writing/markdown.js';
import { photo } from './photo-fixture.mjs';
import { visualDocument } from '../assets/js/writing/engine.js';

const image = '![Fieldwork & research](' + jpegPrefix + photo + ')';
const body = [
  '## Field notes', 'A **bold** choice with *emphasis* and a [source](https://example.org/notes).',
  image, '* One\n* Two', '1. First\n2. Second', '> A quotation', '---', 'A short `example`'
].join('\n\n');

test('the visual editor reopens formatted articles and single line breaks', () => {
  assert.ok(visualDocument(''));
  const { text, pictures } = unpackPictures(body);
  const document = visualDocument(text, pictures);
  assert.equal(document.firstChild.type.name, 'heading');
  assert.equal(document.firstChild.attrs.level, 2);
  assert.equal(document.child(2).firstChild.type.name, 'image');
  assert.equal(document.child(2).firstChild.attrs.alt, 'Fieldwork & research');
  assert.equal(document.child(3).type.name, 'bullet_list');
  assert.equal(document.child(4).type.name, 'ordered_list');
  assert.equal(document.child(5).type.name, 'blockquote');
  assert.equal(visualDocument('First line\nNext line').firstChild.child(1).type.name, 'hard_break');
});

test('tables and footnotes reopen with editable Markdown and their original labels', () => {
  const table = '| A | B |\n| --- | --- |\n| 1 | 2 |';
  const definition = '[^source-1]: Citation with a [link](https://example.com).';
  const doc = visualDocument(['A note[^source-1].', table, definition].join('\n\n'));
  assert.equal(doc.firstChild.child(1).type.name, 'footnote_ref');
  assert.equal(doc.firstChild.child(1).attrs.label, 'source-1');
  assert.equal(doc.child(1).type.name, 'table');
  assert.equal(doc.child(1).textContent, table);
  assert.equal(doc.lastChild.type.name, 'footnote');
  assert.equal(doc.lastChild.textContent, definition);
  assert.equal(visualDocument('#### Heading').firstChild.attrs.level, 4);
  assert.equal(visualDocument('~~~\ncode\n~~~').firstChild.type.name, 'code_block');
});

test('existing advanced articles stay in source view to retain their original syntax', () => {
  for (const source of [
    '![Picture](/img.jpg){: width="240"}', 'A note[^1]\n\n[^1]: Citation\n    extended',
    'A note[^1] without a definition.', 'A note[^1]\n\n[^1]: Citation\n\n[^1]: Other citation',
    '> | A | B |\n> | --- | --- |\n> | 1 | 2 |', 'Heading\n{: .custom}',
    '[Email](mailto:name@example.org)', '[Neighbour](../article/)',
    '<figure>Caption</figure>', '[Text][ref]\n\n[ref]: https://example.org',
    '{% include note.html %}', '{{ site.title }}'
  ]) assert.ok(visualDocument(source) === null, source);
});

test('the Google review preview matches published formatting', async () => {
  const item = { kind: 'post', data: { title: 'A field study', summary: 'Notes', domain:'Society & Culture', topics:'Fieldwork', body } };
  const profile = { handle: 'writer' };
  const google = await googlePublication({
    ...item, id: crypto.randomUUID(), updated: { toDate: () => new Date('2026-01-02') }
  }, profile);
  const preview = articleBody(body);
  assert.ok(preview.includes('<img src="' + jpegPrefix + photo + '" alt="Fieldwork &amp; research">'));
  assert.ok(google.text.endsWith(preview));
  for (const tag of ['h2', 'strong', 'em', 'ul', 'ol', 'blockquote', 'code']) assert.ok(preview.includes('<' + tag + '>'), tag);
  assert.ok(preview.includes('<a href="https://example.org/notes">source</a>'));
});

test('contributor content cannot embed HTML, Liquid directives, external media or unsafe links', () => {
  const source = [
    '<script>alert(1)</script>', '<img src=x onerror="alert(1)">', '{{ site.title }}',
    '{% include file.html %}', '![image](https://example.org/photo.jpg)', '[bad](javascript:alert(1))',
    '[bad](data:text/html;base64,WA==)', '[bad](//example.org)', '[bad](javascript&#58;alert(1))'
  ].join('\n\n');
  const html = articleBody(source);
  assert.doesNotMatch(html, /<(?:img|script)\b|[{}]|href="(?:javascript:|data:|\/\/)/i);
  assert.match(html, /&lt;script&gt;/);
  for (const value of ['https://example.org', 'http://example.org/', '/blogs/', '#context']) assert.ok(safeLink(value));
  for (const value of ['https://someone@example.org', 'javascript:alert(1)', '//example.org', '/\\evil', 'data:,hi', 'file:///tmp/x']) {
    assert.equal(safeLink(value), false);
  }
});

test('image data is scoped to a single contributor draft and counts toward the saved size', () => {
  const { text, pictures } = unpackPictures(body);
  assert.equal(pictures.size, 1);
  assert.doesNotMatch(text, /base64/);
  assert.equal(packPictures(text, pictures), body);
  assert.equal(articleLength(text, pictures), body.length);
  assert.throws(() => packPictures(text, new Map()), /missing/);
  assert.throws(() => packPictures(text + 'a'.repeat(40001 - body.length), pictures), /too large/);
  assert.equal(packPictures('Image removed', pictures), 'Image removed');
  const edited = text.replace('Fieldwork & research', 'After revision');
  assert.match(articleBody(packPictures(edited, pictures)), /alt="After revision"/);
});

test('admin images reopen visually while guests can only display validated pictures in their draft', () => {
  for (const url of ['/source-assets/blog/image.png', 'https://example.org/photo.jpg']) {
    const text = '![Map](' + url + ')';
    assert.equal(visualDocument(text).firstChild.firstChild.attrs.src, url);
    assert.equal(visualDocument(text, new Map()), null);
    assert.doesNotMatch(articleBody(text), /<img/);
  }
  for (const url of [jpegPrefix + 'ZmFrZQ==', jpegPrefix + photo.repeat(18), 'data:image/svg+xml;base64,PHN2Zz4=', '//example.org/photo.jpg']) {
    const text = '![Invalid](' + url + ')';
    assert.equal(unpackPictures(text).pictures.size, 0);
    assert.doesNotMatch(articleBody(text), /<img/);
  }
  const alt = articleBody(image.replace('Fieldwork & research', '" quoted {{ site.title }} <b>'));
  assert.doesNotMatch(alt, /alt=""|[{}]|<b>/);
  assert.match(alt, /&quot; quoted/);
});
