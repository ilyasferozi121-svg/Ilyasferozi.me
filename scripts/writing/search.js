import { Fragment } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import { closeHistory } from 'prosemirror-history';

// Join adjacent text across emphasis boundaries, but never span a link, code,
// an image, a line break or a paragraph boundary.
function find(doc, query) {
  const runs = [], matches = [];
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  doc.descendants((node, pos) => {
    if (node.type.spec.code) return false;
    if (!node.isText || node.marks.some(mark => mark.type.name === 'link' || mark.type.spec.code)) return;
    let run = runs.at(-1);
    if (!run || run.to !== pos) {
      run = { from:pos, nodes:[], text:'' };
      runs.push(run);
    }
    run.to = pos + node.nodeSize;
    run.nodes.push(node);
    run.text += node.text;
  });
  for (const run of runs) {
    for (const match of run.text.matchAll(pattern)) {
      const from = run.from + match.index;
      matches.push({from, to:from + match[0].length, run});
    }
  }
  return matches;
}

function contextFor({from, to, run}) {
  const start = from - run.from, end = to - run.from;
  const {text} = run;
  // Read at most two UTF-16 units per character before trimming by code point.
  const size = 55;
  return {
    before: Array.from(text.slice(Math.max(0, start - 2 * size), start)).slice(-size).join(''),
    match: text.slice(start, end),
    after: Array.from(text.slice(end, end + 2 * size)).slice(0, size).join('')
  };
}

// Replace each run once, even for thousands of matches. Unchanged text keeps
// all of its marks. A replacement inherits the first matched character's style.
function replaceRun(tr, run, matches, replacement) {
  const content = Fragment.fromArray(run.nodes);
  const output = [];
  let start = 0;
  for (const match of matches) {
    const at = match.from - run.from;
    content.cut(start, at).forEach(node => output.push(node));
    if (replacement) {
      const original = content.child(content.findIndex(at).index);
      output.push(tr.doc.type.schema.text(replacement, original.marks));
    }
    start = match.to - run.from;
  }
  content.cut(start).forEach(node => output.push(node));
  tr.replaceWith(run.from, run.to, output);
}

export function searchText(view, action, query, replacement, limit, warn) {
  let {doc, selection} = view.state;
  let matches = query ? find(doc, query) : [];
  const current = matches.findIndex(m => m.from === selection.from && m.to === selection.to);
  const result = (index = current, replaced = 0) => ({
    count:matches.length, index:index + 1, replaced,
    context:matches[index] ? contextFor(matches[index]) : null
  });
  if (!matches.length || action === 'count') return result();
  let start = selection.from;
  let replaced = 0;
  if (action === 'prev' || action === 'next') {
    start = action === 'prev' ? selection.from : selection.to;
  } else if (action === 'replace' || action === 'all') {
    const target = action === 'all' ? matches : [matches[current] || matches.find(m => m.from >= start) || matches[0]];
    if ((replacement.length - query.length) * target.length > limit || /[\r\n]/.test(replacement)) {
      warn('Use a shorter, single-line replacement.');
      return result();
    }
    const tr = view.state.tr;
    for (let end = target.length; end > 0;) {
      const run = target[end-1].run;
      let first = end - 1;
      while (first && target[first-1].run === run) first--;
      replaceRun(tr, run, target.slice(first, end), replacement);
      end = first;
    }
    view.dispatch(closeHistory(tr));
    if (view.state.doc === doc) return result(); // rejected by the article size guard
    replaced = target.length;
    start = target[0].from + replacement.length;
    matches = find(view.state.doc, query);
    if (action === 'all' || !matches.length) return result(-1, replaced);
  }
  const index = action === 'prev'
    ? matches.findLastIndex(m => m.to <= start)
    : matches.findIndex(m => m.from >= start);
  const next = index < 0 ? action === 'prev' ? matches.length - 1 : 0 : index;
  const {from, to} = matches[next];
  const tr = view.state.tr;
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from, to)).scrollIntoView());
  return result(next, replaced);
}
