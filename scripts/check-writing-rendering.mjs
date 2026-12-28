// Run against the same JS modules loaded by the writing desk and publisher.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../assets/js/editor-content.js';
import { googlePublication } from '../assets/js/contributor-data.js';
import { articleBody, jpegPrefix } from '../assets/js/writing/markdown.js';
import { photo } from './photo-fixture.mjs';

const content = globalThis.IlyasEditorContent;
const body = [
  '| Place | Result |',
  '| :--- | ---: |',
  '| Coast \\| Inland | **Two**[^source-1] |',
  '| River | *Three* |',
  '',
  'Another mention.[^source-1] Further reading.[^source-2]',
  '',
  '[^source-1]: [Study](https://example.org/study)',
  '',
  '[^source-2]: See **Appendix A**.'
].join('\n');

test('owner checks and Markdown export preserve tables and named notes for Kramdown', () => {
  const values = {title: 'Field study', date: '2025-01-02', body};
  assert.deepEqual(content.checkContent(values).filter(issue => issue.severity === 'error'), []);
  const markdown = content.serializePost(values);
  assert.equal(content.parsePost(markdown).values.body.trim(), body);
  const missing = content.checkContent({...values, body: body.split('\n\n')[0]});
  assert.ok(missing.some(issue => issue.code === 'footnote' && issue.severity === 'error'));
});

test('guest articles publish the preview, including table cells and repeated footnotes', async () => {
  const html = articleBody(body);
  assert.match(html, /<table>[\s\S]*<thead>[\s\S]*<th [^>]*scope="col">Place<\/th>/);
  assert.match(html, /<td [^>]*>Coast \| Inland<\/td>/);
  assert.match(html, /<td style="text-align:right"><strong>Two<\/strong><sup/);
  assert.match(html, /<td [^>]*><em>Three<\/em><\/td>/);
  assert.equal((html.match(/href="#fn1"/g) || []).length, 2);
  assert.equal((html.match(/id="fn1"/g) || []).length, 1);
  assert.match(html, /<a href="https:\/\/example.org\/study">Study<\/a>/);
  assert.match(html, /See <strong>Appendix A<\/strong>/);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, 5, 'each note and each reference have distinct IDs');
  for (const id of ids) assert.ok(html.includes('href="#' + id + '"'));
  const result = await googlePublication({
    id: crypto.randomUUID(), kind: 'post', updated: {toDate: () => new Date('2025-01-02')},
    data: {title: 'Field study', summary: 'Results', domain: 'Society & Culture', topics: 'Fieldwork', body}
  }, {handle: 'writer'});
  assert.ok(result.text.endsWith(html));
});

test('table and note content cannot introduce HTML, Liquid, unsafe links or remote images', () => {
  const attack = '<script>alert(1)</script> {{ page.title }} {% include x %} ' +
    '![remote](https://example.org/track.png) [bad](javascript:alert) [bad](//evil.test)';
  const html = articleBody('| Case | Result |\n| --- | --- |\n| ' + attack + ' | Note[^n] |\n\n[^n]: ' + attack);
  assert.match(html, /<table>/);
  assert.match(html, /class="footnotes"/);
  assert.doesNotMatch(html, /<script|<img|[{}]|href="(?!#fn)/i);
  assert.equal((html.match(/&lt;script&gt;/g) || []).length, 2);
  assert.equal((html.match(/&#123;&#123; page.title &#125;&#125;/g) || []).length, 2);
  const local = articleBody('| Image |\n| --- |\n| ![Fieldwork](' + jpegPrefix + photo + ') |');
  assert.ok(local.includes('<img src="' + jpegPrefix + photo + '" alt="Fieldwork">'));
});

test('code examples and unresolved markers stay literal, with no state leaking across renders', () => {
  const html = articleBody('~~~markdown\n' + body + '\n~~~\n\nUnknown.[^source-1]');
  assert.match(html, /<pre><code/);
  assert.match(html, /Unknown\.\[\^source-1\]/);
  assert.doesNotMatch(html, /<table>|<sup|class="footnotes"/);
  assert.equal(articleBody('One[^new]\n\n[^new]: Citation.').includes('id="fn1"'), true);
});
