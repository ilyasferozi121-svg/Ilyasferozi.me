import { EditorState, NodeSelection, Plugin, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { closeHistory, history, undo, redo, undoDepth, redoDepth } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, toggleMark, setBlockType, wrapIn, lift, chainCommands, exitCode } from 'prosemirror-commands';
import { liftListItem, wrapInList, splitListItem, sinkListItem } from 'prosemirror-schema-list';
import { inputRules, wrappingInputRule, textblockTypeInputRule, undoInputRule } from 'prosemirror-inputrules';
import { defaultMarkdownParser, defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer } from 'prosemirror-markdown';
import { markdown, safeLink, imageText, articleLength } from './markdown.js';
import { schema, tokenizer, blockSerializer } from './markdown-blocks.js';
import { activeBlock, blockAction, imageChange, place } from './blocks.js';
import { searchText } from './search.js';

const { nodes, marks } = schema;
const parser = new MarkdownParser(schema, tokenizer, {
  ...defaultMarkdownParser.tokens,
  table: { block: 'table', noCloseToken: true },
  footnote: { block: 'footnote', noCloseToken: true },
  footnote_ref: { node: 'footnote_ref', getAttrs: token => ({ label: token.meta.label }) },
  image: {node: 'image', getAttrs: token => ({
    src: token.attrGet('src'), title: token.attrGet('title') || null, alt: imageText(token)
  })},
  softbreak: { node: 'hard_break' }
});
const serializer = new MarkdownSerializer({
  ...defaultMarkdownSerializer.nodes,
  ...blockSerializer,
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
  if (/\{[:{%]|^ {0,3}\[(?!\^)[^\n\]]+\]:|<\/?[a-z!][^>]*>/im.test(source)) return null;
  // The administrator's original editor also accepts relative paths and
  // mailto links. Keep those out of the stricter shared visual link parser.
  for (const match of source.matchAll(/\]\(([^\s)]*)/g)) {
    if (!safeLink(match[1])) return null;
  }
  try {
    const doc = parser.parse(source);
    doc.check();
    let usable = true;
    doc.descendants(node => {
      if (node.type !== nodes.image) return;
      const src = node.attrs.src;
      if (pictures ? !pictures.has(src) : !safeLink(src) || !/^(?:https:\/\/|\/)/i.test(src)) usable = false;
    });
    if (!usable) return null;
    const next = serialize(doc);
    // An unresolved note can render identically as escaped plain text. Keep
    // the original marker intact so its definition can still be supplied.
    const markers = text => text.match(/\[\^[\w-]+\]/g)?.join() || '';
    if (source.includes('[^') && markers(source) !== markers(next)) return null;
    return markdown.render(source) === markdown.render(next) ? doc : null;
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
// Refuse lossy conversions. ProseMirror otherwise drops children that the
// new node type cannot contain, e.g. line breaks when making a heading.
function textStyle(type, attrs) {
  const apply = setBlockType(type, attrs);
  return (state, dispatch) => {
    const {from, to} = state.selection;
    let valid = true;
    state.doc.nodesBetween(from, to, node => {
      if (!node.isTextblock) return;
      if (node.type === nodes.footnote || node.type === nodes.table || !type.validContent(node.content) ||
          type === nodes.heading && node.textContent.includes('\n')) valid = false;
      return false;
    });
    return valid && apply(state, dispatch);
  };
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

export function createEditor(mount, doc, { change, update, link, limit, warn, pictures, previewImage, openImage, slash }) {
  const commands = {
    undo, redo, bold: toggleMark(marks.strong), italic: toggleMark(marks.em), code: toggleMark(marks.code),
    paragraph: textStyle(nodes.paragraph), heading: textStyle(nodes.heading, { level: 2 }),
    subheading: textStyle(nodes.heading, { level: 3 }),
    heading4: textStyle(nodes.heading, { level: 4 }),
    fence(state, dispatch) {
      const { $from, $to } = state.selection;
      const block = $from.parent;
      if (!$from.sameParent($to) || !block.isTextblock || block.type.spec.code) return false;
      // setBlockType would silently strip embedded images and formatting.
      if (!nodes.code_block.validContent(block.content)) return false;
      return setBlockType(nodes.code_block)(state, dispatch);
    },
    indent: sinkListItem(nodes.list_item), outdent: liftListItem(nodes.list_item),
    up: blockAction('up'), lower: blockAction('lower'), copy: blockAction('copy'),
    remove: blockAction('remove'), newParagraph: blockAction('newParagraph'),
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
    'Mod-Alt-2': commands.heading, 'Mod-Alt-3': commands.subheading, 'Mod-Alt-4': commands.heading4, 'Mod-Alt-0': commands.paragraph,
    Enter: splitListItem(nodes.list_item), Tab: commands.indent, 'Shift-Tab': commands.outdent,
    'Shift-Enter': chainCommands(exitCode, (state, dispatch) => {
      dispatch(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
      return true;
    })
  };
  const rules = [
    wrappingInputRule(/^\s*([-+*])\s$/, nodes.bullet_list, { tight:true }),
    wrappingInputRule(/^1\.\s$/, nodes.ordered_list, { tight:true }),
    wrappingInputRule(/^>\s$/, nodes.blockquote),
    textblockTypeInputRule(/^(#{2,4})\s$/, nodes.heading, match => ({ level: match[1].length }))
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
    handleTextInput(view, from, to, text) {
      if (!slash || text !== '/' || from !== to || view.composing) return false;
      const parent = view.state.doc.resolve(from).parent;
      if (parent.type !== nodes.paragraph || parent.content.size) return false;
      slash();
      return true;
    },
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
    const block = activeBlock(state);
    view.dom.classList.toggle('is-empty', state.doc.childCount === 1 && !state.doc.firstChild.content.size && parent.type === nodes.paragraph);
    update({
      block: level === 2 ? 'heading' : level === 3 ? 'subheading' : level === 4 ? 'heading4' :
        parent.type === nodes.code_block ? 'fence' : 'paragraph',
      selected: state.selection instanceof TextSelection && !state.selection.empty &&
        !!state.doc.textBetween(state.selection.from, state.selection.to).trim(),
      image: state.selection.node?.type === nodes.image,
      index:block.index, total:block.list.length, kind:block.image ? 'image' : block.node.type.name,
      bold: markAt(state, marks.strong), italic: markAt(state, marks.em), code: markAt(state, marks.code),
      link: markAt(state, marks.link), quote: !!ancestor(state, nodes.blockquote),
      bullets: !!ancestor(state, nodes.bullet_list), numbers: !!ancestor(state, nodes.ordered_list),
      undo: undoDepth(state) > 0, redo: redoDepth(state) > 0
    });
  }
  function imageTransaction(attrs) {
    const tr = imageChange(view.state, attrs);
    if (!tr.docChanged || articleLength(serialize(tr.doc), pictures) > limit) {
      throw new Error('There is too little space for this image. Shorten your article first.');
    }
    return tr;
  }
  reflect();
  return {
    search: (action, query, replacement = '') => searchText(view, action, query, replacement, limit, warn),
    blockRect() {
      return view.nodeDOM(activeBlock(view.state).from)?.getBoundingClientRect() || null;
    },
    selectionRect() {
      const {from, to} = view.state.selection;
      const start = view.domAtPos(from), end = view.domAtPos(to);
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      return range.getBoundingClientRect();
    },
    outline() {
      const result = [];
      view.state.doc.descendants((node, pos) => {
        if (node.type === nodes.heading) result.push({pos, level:node.attrs.level, text:node.textContent});
      });
      return result;
    },
    jump(pos) {
      if (!Number.isInteger(pos) || pos < 0 || pos > view.state.doc.content.size) return false;
      view.dispatch(place(view.state.tr, pos));
      view.focus();
      return true;
    },
    insertMarkdown(text, {inline = false, append = '', end = false} = {}) {
      const added = visualDocument([text, append].filter(Boolean).join('\n\n'), pictures);
      if (!added || !text.trim()) return false;
      const {state} = view;
      const {tr, selection} = state;
      const block = activeBlock(state);
      if (inline) {
        const at = selection.$to;
        const ref = added.firstChild.firstChild;
        if (added.childCount !== 2 || added.firstChild.childCount !== 1 || ref?.type !== nodes.footnote_ref ||
            added.lastChild.type !== nodes.footnote || at.parent.type !== nodes.paragraph ||
            marks.code.isInSet(at.marks()) || marks.link.isInSet(at.marks())) return false;
        if (block.list.some(item => item.node.type === nodes.footnote &&
          item.node.textContent.startsWith('[^' + ref.attrs.label + ']:'))) return false;
        tr.insert(at.pos, ref);
        tr.insert(tr.doc.content.size, added.lastChild);
        place(tr, at.pos + 1);
      } else if (end) {
        const references = block.list.find(item =>
          item.node.type === nodes.heading && /^references$/i.test(item.node.textContent.trim()));
        const next = block.list.find(item => item.from >= (references?.to || 0) &&
          (item.node.type === nodes.footnote || references && item.node.type === nodes.heading));
        const start = next?.from ?? state.doc.content.size;
        const section = references ? added.content : added.content.addToStart(
          nodes.heading.create({level:2}, schema.text('References')));
        tr.insert(start, section);
        place(tr, start + section.size - 1);
      } else {
        const empty = block.node.type === nodes.paragraph && !block.node.content.size;
        const start = empty ? block.from : block.to;
        tr.replaceWith(start, block.to, added.content);
        place(tr, start);
      }
      view.dispatch(closeHistory(tr));
      view.focus();
      return view.state.doc !== state.doc;
    },
    selectedImage() {
      const node = view.state.selection.node;
      return node?.type === nodes.image ? { ...node.attrs, caption:activeBlock(view.state).caption || '' } : null;
    },
    checkImage: imageTransaction,
    insertImage(attrs) {
      view.dispatch(closeHistory(imageTransaction(attrs)).scrollIntoView());
    },
    removeImage() {
      if (view.state.selection.node?.type !== nodes.image) return;
      if (activeBlock(view.state).image) commands.remove(view.state, view.dispatch);
      else view.dispatch(closeHistory(view.state.tr.deleteSelection()).scrollIntoView());
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
    command(name) {
      const applied = commands[name]?.(view.state, view.dispatch);
      view.focus();
      if (!applied) warn(name === 'fence' ? 'Choose an empty paragraph or plain text for a code block.' :
        'This action is unavailable here. Select a different block.');
      return !!applied;
    },
    selectedLink() {
      const range = linkRange(view.state);
      return { ...range, text:view.state.doc.textBetween(range.from, range.to, ' ') };
    },
    applyLink({from,to}, label, href) {
      const { state } = view;
      if (href && !safeLink(href)) return;
      const start = state.doc.resolve(from);
      if (!start.sameParent(state.doc.resolve(to)) || start.parent.type.spec.code ||
          state.doc.textBetween(from, to).length !== to - from) {
        warn('Choose plain text within one paragraph to add a link.');
        return;
      }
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
