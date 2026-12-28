import { Schema } from 'prosemirror-model';
import { schema as base } from 'prosemirror-markdown';
import { createMarkdown } from './markdown.js';

// Preserve table cells, escaped pipes, whitespace and citation markup as editable
// text. Do not reconstruct them from the rendered table or footnotes HTML.
function markdownBlock(label) {
  return {
    content: 'text*', group: 'block', marks: '', code: true, isolating: true,
    toDOM: () => ['pre', { class: 'room-markdown-block', 'aria-label': label, spellcheck: false }, 0]
  };
}
export const schema = new Schema({
  marks: base.spec.marks,
  nodes: base.spec.nodes.update('heading', {
    ...base.nodes.heading.spec, content: '(text | image | footnote_ref)*'
  }).update('hard_break', {
    ...base.nodes.hard_break.spec, linebreakReplacement: true
  }).append({
    table: markdownBlock('Table Markdown'),
    footnote: markdownBlock('Footnote definition'),
    footnote_ref: {
      inline: true, group: 'inline', attrs: { label: {} },
      toDOM: node => ['sup', { class: 'room-note-ref' }, '[^' + node.attrs.label + ']']
    }
  })
});

function writeBlock(state, node) {
  state.text(node.textContent, false);
  state.closeBlock(node);
}
export const blockSerializer = {
  table: writeBlock,
  footnote: writeBlock,
  footnote_ref(state, node) { state.write('[^' + node.attrs.label + ']'); }
};

// Keep definitions at their original positions. The regular renderer collects
// them at the end, discarding unused definitions and duplicate labels.
const reader = createMarkdown().disable('footnote_tail');
export const tokenizer = {
  parse(source, env) {
    const tokens = reader.parse(source, env);
    const lines = source.split('\n');
    const output = [], labels = new Set();
    function requireSimple(ok) {
      if (!ok) throw new Error('Keep complex tables and footnotes in Markdown view.');
    }
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.type === 'table_open') {
        requireSimple(token.level === 0);
        const content = lines.slice(...token.map).join('\n');
        requireSimple(!content.includes('!['));
        output.push({type: 'table', content});
        while (tokens[i].type !== 'table_close') i++;
      } else if (token.type === 'footnote_reference_open') {
        const label = token.meta.label;
        requireSimple(token.level === 0 && /^[\w-]+$/.test(label) && !labels.has(label));
        requireSimple(tokens[i+1].type === 'paragraph_open' && tokens[i+4]?.type === 'footnote_reference_close');
        const [start, end] = tokens[i+1].map;
        const content = lines[start];
        requireSimple(end === start + 1 && content.startsWith('[^' + label + ']:') && !content.includes('!['));
        labels.add(label);
        output.push({type: 'footnote', content});
        i += 4;
      } else output.push(token);
    }
    return output;
  }
};
