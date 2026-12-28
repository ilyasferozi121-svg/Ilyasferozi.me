import { NodeSelection, Selection } from 'prosemirror-state';
import { closeHistory } from 'prosemirror-history';
import { schema } from './markdown-blocks.js';

const {nodes, marks} = schema;
const blocksByDoc = new WeakMap();

// An image paragraph and its plain italic caption travel as one block.
// Never treat a paragraph containing a link or other markup as an editable caption.
function captionText(node) {
  const text = node?.firstChild;
  return node?.type === nodes.paragraph && node.childCount === 1 && text.isText &&
    text.marks.length === 1 && text.marks[0].type === marks.em ? text.text : '';
}
function blocks(doc) {
  if (blocksByDoc.has(doc)) return blocksByDoc.get(doc);
  const result = [];
  doc.forEach((node, from) => {
    const previous = result.at(-1);
    if (previous?.image && !previous.caption && captionText(node)) {
      previous.caption = captionText(node);
      previous.nodes.push(node);
      previous.to += node.nodeSize;
      return;
    }
    const image = node.type === nodes.paragraph && node.childCount === 1 && node.firstChild.type === nodes.image;
    result.push({node, nodes:[node], image, from, to:from + node.nodeSize});
  });
  blocksByDoc.set(doc, result);
  return result;
}

export function activeBlock(state) {
  const list = blocks(state.doc);
  const index = Math.max(0, list.findLastIndex(block => block.from <= state.selection.from));
  return { ...list[index], index, list };
}

export function place(tr, pos) {
  return tr.setSelection(Selection.near(tr.doc.resolve(pos))).scrollIntoView();
}

export function blockAction(action) {
  return (state, dispatch) => {
    const block = activeBlock(state);
    const {list, index, from, to} = block;
    const tr = state.tr;
    let pos = from;
    if (action === 'newParagraph') {
      tr.insert(to, nodes.paragraph.create());
      pos = to + 1;
    } else if (action === 'remove') {
      tr.delete(from, to);
      pos = Math.min(from, tr.doc.content.size);
    } else {
      if (action === 'copy') {
        if (block.node.type === nodes.footnote) return false;
        tr.insert(to, block.nodes);
        pos = to;
      } else if (action === 'up' && index > 0) {
        const prev = list[index-1];
        tr.replaceWith(prev.from, to, [...block.nodes, ...prev.nodes]);
        pos = prev.from;
      } else if (action === 'lower' && index < list.length - 1) {
        const next = list[index+1];
        tr.replaceWith(from, next.to, [...next.nodes, ...block.nodes]);
        pos = from + next.to - next.from;
      } else return false;
      pos += state.selection.from - from;
      if (state.selection instanceof NodeSelection) {
        dispatch(closeHistory(tr).setSelection(NodeSelection.create(tr.doc, pos)).scrollIntoView());
        return true;
      }
    }
    dispatch(place(closeHistory(tr), pos));
    return true;
  };
}

export function imageChange(state, {caption, ...attrs}) {
  const {tr, selection} = state;
  if (selection.$from.parent.type.spec.code) throw new Error('Place the cursor in a paragraph to add an image.');
  const block = activeBlock(state);
  const editing = selection.node?.type === nodes.image;
  const standalone = editing && block.image;
  const text = (caption ?? (standalone && block.caption || '')).trim();
  if (/[\r\n]/.test(text)) throw new Error('Use one line for the caption.');
  const image = nodes.image.create(attrs, null, editing ? selection.node.marks : []);
  if (!text && !standalone) return tr.replaceSelectionWith(image, false);

  const figure = [nodes.paragraph.create(null, image)];
  if (text) figure.push(nodes.paragraph.create(null, schema.text(text, [marks.em.create()])));
  if (standalone || block.node.type === nodes.paragraph && !block.node.content.size) {
    tr.replaceWith(block.from, block.to, figure);
  } else {
    if (editing) tr.deleteSelection();
    tr.insert(tr.mapping.map(block.to), figure);
  }
  return tr;
}
