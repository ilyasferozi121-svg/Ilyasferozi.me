import { EditorState, NodeSelection, Plugin } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { closeHistory, history, undo, redo, undoDepth, redoDepth } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, toggleMark, setBlockType, wrapIn, lift, chainCommands, exitCode } from 'prosemirror-commands';
import { liftListItem, wrapInList, splitListItem, sinkListItem } from 'prosemirror-schema-list';
import { inputRules, wrappingInputRule, textblockTypeInputRule, undoInputRule } from 'prosemirror-inputrules';
import { defaultMarkdownParser, defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer, schema } from 'prosemirror-markdown';
import { markdown, safeLink, imageText, articleLength } from './markdown.js';

const { nodes, marks } = schema;
const parser = new MarkdownParser(schema, markdown, {
  ...defaultMarkdownParser.tokens,
  image: {node: 'image', getAttrs: token => ({
    src: token.attrGet('src'), title: token.attrGet('title') || null, alt: imageText(token)
  })},
  softbreak: { node: 'hard_break' }
});
const serializer = new MarkdownSerializer({
  ...defaultMarkdownSerializer.nodes,
  hard_break(state) { state.write('  '); state.write('\n'); }
}, {
  ...defaultMarkdownSerializer.marks,
  // A literal URL used as a label must stay clickable when autolinks are off.
  link: { open: '[', close: (_, mark) => '](' + mark.attrs.href.replace(/[()"]/g, encodeURLChar) + ')', mixable: true }
});
const encodeURLChar = c => '%' + c.charCodeAt(0).toString(16).toUpperCase();
const serialize = doc => serializer.serialize(doc, { tightLists: true });

// Keep Kramdown extensions, media, references and custom blocks intact.
// A failed round trip always keeps the original Markdown in the source editor.
export function visualDocument(source, pictures) {
  if (/\{[:{%]|\[\^|^ {0,3}\[[^\n\]]+\]:|<\/?[a-z!][^>]*>|^\s*\|?\s*:?-{3,}:?\s*\|/im.test(source)) return null;
  // The administrator's original editor also accepts relative paths and
  // mailto links. Keep those out of the stricter shared visual link parser.
  for (const match of source.matchAll(/\]\(([^\s)]*)/g)) {
    if (!safeLink(match[1])) return null;
  }
  try {
    const doc = parser.parse(source);
    let usable = true;
    doc.descendants(node => {
      if (node.type !== nodes.image) return;
      const src = node.attrs.src;
      if (pictures ? !pictures.has(src) : !safeLink(src) || !/^(?:https:\/\/|\/)/i.test(src)) usable = false;
    });
    if (!usable) return null;
    return markdown.render(source) === markdown.render(serialize(doc)) ? doc : null;
  } catch { return null; }
}

function ancestor(state, type) {
  const pos = state.selection.$from;
  for (let i = pos.depth; i > 0; i--) if (pos.node(i).type === type) return i;
  return 0;
}
function list(type) {
  return (state, dispatch) => {
    for (const kind of [nodes.bullet_list, nodes.ordered_list]) {
      const depth = ancestor(state, kind);
      if (!depth) continue;
      if (type === kind) return liftListItem(nodes.list_item)(state, dispatch);
      dispatch(state.tr.setNodeMarkup(state.selection.$from.before(depth), type, { tight: true }));
      return true;
    }
    return wrapInList(type, { tight: true })(state, dispatch);
  };
}
function markAt(state, type) {
  const { from, to, empty, $from } = state.selection;
  return empty ? !!type.isInSet(state.storedMarks || $from.marks()) : state.doc.rangeHasMark(from, to, type);
}
function linkRange(state) {
  const { from, to, $from, empty } = state.selection;
  const child = $from.parent.childAfter($from.parentOffset);
  const found = child.node && marks.link.isInSet(child.node.marks);
  if (!found || !empty) return { from, to, href: found?.attrs.href || '' };
  let start = child.index, end = start + 1;
  let left = $from.start() + child.offset, right = left + child.node.nodeSize;
  while (start > 0 && found.isInSet($from.parent.child(start - 1).marks)) left -= $from.parent.child(--start).nodeSize;
  while (end < $from.parent.childCount && found.isInSet($from.parent.child(end).marks)) right += $from.parent.child(end++).nodeSize;
  return { from: left, to: right, href: found.attrs.href };
}

export function createEditor(mount, doc, { change, update, link, limit, warn, pictures, previewImage, openImage }) {
  const commands = {
    undo, redo, bold: toggleMark(marks.strong), italic: toggleMark(marks.em), code: toggleMark(marks.code),
    paragraph: setBlockType(nodes.paragraph), heading: setBlockType(nodes.heading, { level: 2 }),
    subheading: setBlockType(nodes.heading, { level: 3 }),
    bullets: list(nodes.bullet_list), numbers: list(nodes.ordered_list),
    quote: (state, dispatch) => (ancestor(state, nodes.blockquote) ? lift : wrapIn(nodes.blockquote))(state, dispatch),
    divider(state, dispatch) {
      dispatch(state.tr.replaceSelectionWith(nodes.horizontal_rule.create()).scrollIntoView());
      return true;
    },
    clear(state, dispatch) {
      const { from, to, empty } = state.selection;
      dispatch(empty ? state.tr.setStoredMarks([]) : state.tr.removeMark(from, to));
      return true;
    }
  };
  const shortcuts = {
    'Mod-b': commands.bold, 'Mod-i': commands.italic, 'Mod-k': () => { link(); return true; },
    'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo, Backspace: undoInputRule,
    'Mod-Alt-2': commands.heading, 'Mod-Alt-3': commands.subheading, 'Mod-Alt-0': commands.paragraph,
    Enter: splitListItem(nodes.list_item), Tab: sinkListItem(nodes.list_item), 'Shift-Tab': liftListItem(nodes.list_item),
    'Shift-Enter': chainCommands(exitCode, (state, dispatch) => {
      dispatch(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
      return true;
    })
  };
  const rules = [
    wrappingInputRule(/^\s*([-+*])\s$/, nodes.bullet_list, { tight:true }),
    wrappingInputRule(/^1\.\s$/, nodes.ordered_list, { tight:true }),
    wrappingInputRule(/^>\s$/, nodes.blockquote),
    textblockTypeInputRule(/^(#{2,3})\s$/, nodes.heading, match => ({ level: match[1].length }))
  ];
  const sizes = new WeakMap();
  const guard = new Plugin({
    filterTransaction(tr) {
      if (!tr.docChanged) return true;
      const source = serialize(tr.doc);
      if (articleLength(source, pictures) > limit) { warn('Article limit reached. Shorten your text or paste a smaller section.'); return false; }
      sizes.set(tr.doc, source);
      return true;
    }
  });
  const view = new EditorView(mount, {
    state: EditorState.create({ doc, plugins: [guard, history(), inputRules({rules}), keymap(shortcuts), keymap(baseKeymap)] }),
    attributes: { role:'textbox', 'aria-label':'Article text', 'aria-multiline':'true', spellcheck:'true', autocapitalize:'sentences' },
    handleClickOn(view, pos, node, nodePos, event, direct) {
      if (!direct || node.type !== nodes.image) return false;
      view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)));
      openImage();
      return true;
    },
    nodeViews: {
      image(node) {
        const dom = document.createElement('img');
        dom.alt = node.attrs.alt || '';
        dom.title = node.attrs.title || dom.alt;
        const src = previewImage(node.attrs.src);
        if (src) dom.src = src;
        return { dom };
      }
    },
    // Paste plain text from external applications. Never import arbitrary
    // HTML, remote images or executable links into an authenticated page.
    handleDOMEvents: {
      paste(view, event) {
        if (!event.clipboardData) return false;
        event.preventDefault();
        const text = event.clipboardData.getData('text/plain');
        if (text) view.pasteText(text, event);
        return true;
      },
      drop(view, event) {
        if (view.dragging) return false;
        event.preventDefault();
        return true;
      }
    },
    dispatchTransaction(tr) {
      const before = view.state;
      const state = before.apply(tr);
      view.updateState(state);
      if (before.doc !== state.doc) change(sizes.get(state.doc) ?? serialize(state.doc));
      reflect();
    }
  });
  function reflect() {
    const state = view.state;
    const parent = state.selection.$from.parent;
    const level = parent.type === nodes.heading ? parent.attrs.level : 0;
    view.dom.classList.toggle('is-empty', state.doc.childCount === 1 && !state.doc.firstChild.content.size && parent.type === nodes.paragraph);
    update({
      block: level === 2 ? 'heading' : level === 3 ? 'subheading' : 'paragraph',
      bold: markAt(state, marks.strong), italic: markAt(state, marks.em), code: markAt(state, marks.code),
      link: markAt(state, marks.link), quote: !!ancestor(state, nodes.blockquote),
      bullets: !!ancestor(state, nodes.bullet_list), numbers: !!ancestor(state, nodes.ordered_list),
      undo: undoDepth(state) > 0, redo: redoDepth(state) > 0
    });
  }
  function imageTransaction(attrs) {
    const { state } = view;
    if (state.selection.$from.parent.type.spec.code) throw new Error('Place the cursor outside the code block to add an image.');
    const tr = state.tr.replaceSelectionWith(nodes.image.create(attrs), false);
    if (!tr.docChanged || articleLength(serialize(tr.doc), pictures) > limit) {
      throw new Error('There is too little space for this image. Shorten your article first.');
    }
    return tr;
  }
  reflect();
  return {
    selectedImage() {
      const node = view.state.selection.node;
      return node?.type === nodes.image ? node.attrs : null;
    },
    checkImage: imageTransaction,
    insertImage(attrs) {
      view.dispatch(closeHistory(imageTransaction(attrs)).scrollIntoView());
    },
    removeImage() {
      if (view.state.selection.node?.type === nodes.image) view.dispatch(closeHistory(view.state.tr.deleteSelection()).scrollIntoView());
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
    command(name) {
      const applied = commands[name]?.(view.state, view.dispatch);
      view.focus();
      if (!applied) warn('Place the cursor in a paragraph to use this format.');
    },
    selectedLink() {
      const range = linkRange(view.state);
      return { ...range, text:view.state.doc.textBetween(range.from, range.to, ' ') };
    },
    applyLink({from,to}, label, href) {
      const { state } = view;
      if (href && !safeLink(href)) return;
      const tr = state.tr;
      if (!href) tr.removeMark(from, to, marks.link);
      else if (label !== state.doc.textBetween(from, to, ' ')) {
        tr.replaceWith(from, to, schema.text(label, [marks.link.create({href})]));
      } else tr.addMark(from, to, marks.link.create({href}));
      view.dispatch(tr.scrollIntoView());
      view.focus();
    }
  };
}
