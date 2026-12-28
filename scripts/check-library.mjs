import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publishedIndex } from '../assets/js/library-index.js';

const portfolio = 'https://ilyasferozi.me';
const journal = 'https://perspectives.ilyasferozi.me';
const source = rows => ({dataset: {portfolio, journal}, textContent: JSON.stringify(rows)});
const personal = {
  path: '_posts/2024-01-02-coast.markdown', title: 'Trade & "security" </script>',
  date: '2024-01-02', url: portfolio + '/blogs/coast/', publication: 'My Writing'
};
const guest = {
  path: '_posts/2024-01-03-guest.html', title: 'Coastal policy',
  date: '2024-01-03', url: journal + '/blogs/guest/', publication: 'Perspectives'
};

test('published labels are keyed by exact source path and expose only display fields', () => {
  const index = publishedIndex(source([personal, {...guest, body: 'Article text', sha: 'old'}]));
  assert.equal(index.size, 2);
  for (const {path, ...display} of [personal, guest]) assert.deepEqual(index.get(path), display);
  assert.equal(index.has(personal.path.replace('.markdown', '.md')), false);
});

test('single-site builds keep guest labels with portfolio links', () => {
  const fallback = source([{...guest, url: portfolio + '/blogs/guest/'}]);
  fallback.dataset.journal = portfolio;
  const item = publishedIndex(fallback).get(guest.path);
  assert.equal(item.publication, 'Perspectives');
  assert.equal(item.url, portfolio + '/blogs/guest/');
});

test('missing or malformed optional metadata leaves the file browser usable', () => {
  for (const data of [null, {textContent: 'incomplete'}, source({}), source([])]) {
    assert.equal(publishedIndex(data).size, 0);
  }
  const invalid = [
    {path: '_drafts/2024-01-02-coast.md'}, {path: '_posts/2024-01-02-../other.md'},
    {title: ' '}, {date: 'Jan 2024'}, {publication: 'Private'},
    {url: 'javascript:void(0)'}, {url: 'https://ilyasferozi.me.example.org/blogs/coast/'},
    {url: 'https://someone@ilyasferozi.me/blogs/coast/'}, {url: journal + '/blogs/coast/'}
  ];
  const index = publishedIndex(source([null, ...invalid.map(row => ({...personal, ...row})), guest]));
  assert.deepEqual([...index.keys()], [guest.path]);
});
