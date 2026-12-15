// Exercise the same bundled modules served to browsers, with no sign-in or network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { googlePublication, publication } from '../assets/js/contributor-data.js';
import { articleBody, safeLink } from '../assets/js/writing/markdown.js';
import { visualDocument } from '../assets/js/writing/engine.js';

const body = [
  '## Field notes', 'A **bold** choice with *emphasis* and a [source](https://example.org/notes).',
  '* One\n* Two', '1. First\n2. Second', '> A quotation', '---', 'A short `example`'
].join('\n\n');

test('the visual editor reopens formatted articles and single line breaks', () => {
  assert.ok(visualDocument(''));
  const document = visualDocument(body);
  assert.equal(document.firstChild.type.name, 'heading');
  assert.equal(document.firstChild.attrs.level, 2);
  assert.equal(document.child(2).type.name, 'bullet_list');
  assert.equal(document.child(3).type.name, 'ordered_list');
  assert.equal(document.child(4).type.name, 'blockquote');
  assert.equal(visualDocument('First line\nNext line').firstChild.child(1).type.name, 'hard_break');
});

test('existing advanced articles stay in source view to retain their original syntax', () => {
  for (const source of [
    '![Picture](/img.jpg){: width="240"}', 'A note[^1]\n\n[^1]: Citation',
    '| A | B |\n| --- | --- |\n| 1 | 2 |', 'Heading\n{: .custom}',
    '[Email](mailto:name@example.org)', '[Neighbour](../article/)',
    '<figure>Caption</figure>', '[Text][ref]\n\n[ref]: https://example.org',
    '{% include note.html %}', '{{ site.title }}'
  ]) assert.equal(visualDocument(source), null, source);
});

test('review, Google approval and GitHub approval produce the same formatted article', async () => {
  const item = { kind: 'post', data: { title: 'A field study', summary: 'Notes', body } };
  const profile = { handle: 'writer', github_id: 17 };
  const git = publication({ ...item, handle: 'writer', userId: 17, number: 3, created: '2026-01-02' }, profile);
  const google = await googlePublication({
    ...item, id: crypto.randomUUID(), updated: { toDate: () => new Date('2026-01-02') }
  }, profile);
  const preview = articleBody(body);
  assert.ok(git.text.endsWith(preview));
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
