// DOM points and ranges in the reader to and from chapter offsets (CONTRACT.md 7.3), in code points. Stage 4
// anchors highlights with these; the reader uses them now to open at `at=<spine>:<offset>`.
//
// The DOM the tree renderer draws (tree.mjs): a chapter root carries data-spine (its spine href); each leaf
// carries data-leaf, data-i and data-o; inside a leaf, text nodes hold the stored strings, a <br> counts one
// "\n", and anything under a data-skip element (a footnote marker, an image) counts nothing.
import { cpLength } from './tree.mjs';

const ELEMENT = 1, TEXT = 3;
const isLeaf = node => node?.nodeType === ELEMENT && node.hasAttribute('data-leaf');
export const leafOf = node => { for (let n = node; n; n = n.parentNode) if (isLeaf(n)) return n; return null };
export const chapterOf = node => { for (let n = node; n; n = n.parentNode) if (n.nodeType === ELEMENT && n.hasAttribute('data-spine')) return n; return null };
const startOf = leaf => Number(leaf.getAttribute('data-o'));

// Text nodes and <br>s of one leaf, in document order, leaving out every data-skip subtree.
function walk(root, visit) {
  for (let n = root.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === TEXT) visit(n);
    else if (n.nodeType === ELEMENT && !n.hasAttribute('data-skip')) { if (n.tagName === 'BR') visit(n); else walk(n,visit) }
  }
}
export function leafTextOf(leaf) { let out = ''; walk(leaf,node => { out += node.nodeType === TEXT ? node.data : '\n' }); return out }
export const leafLength = leaf => cpLength(leafTextOf(leaf));
// The leaves of one chapter root (not those of a note shown from another chapter inside it).
export const leavesOf = root => [...root.querySelectorAll('[data-leaf]')].filter(leaf => chapterOf(leaf) === root);

// Code points of `text` before UTF-16 index `unit`; a split surrogate pair counts as not reached.
function cpBefore(text, unit) {
  let n = cpLength(text.slice(0,unit));
  const c = text.charCodeAt(unit - 1), d = text.charCodeAt(unit);
  if (unit > 0 && c >= 0xd800 && c <= 0xdbff && d >= 0xdc00 && d <= 0xdfff) n -= 1;
  return n;
}
// The UTF-16 index of code point `cp` in `text` (clamped to its end).
function unitAt(text, cp) {
  let unit = 0;
  for (let n = 0; n < cp && unit < text.length; n++) { const c = text.charCodeAt(unit); unit += c >= 0xd800 && c <= 0xdbff && unit + 1 < text.length ? 2 : 1 }
  return unit;
}

// Code points from the start of `leaf` to the DOM point (container, offset). A point inside a skipped element
// is taken as the point just before it.
export function pointOffset(leaf, container, offset) {
  for (let n = container; n && n !== leaf; n = n.parentNode) if (n.nodeType === ELEMENT && n.hasAttribute('data-skip')) { container = n.parentNode; offset = Array.prototype.indexOf.call(container.childNodes,n) }
  const range = leaf.ownerDocument.createRange();
  range.setStart(leaf,0);
  range.setEnd(container,offset);
  let count = 0;
  walk(leaf,node => {
    if (node === range.endContainer && node.nodeType === TEXT) count += cpBefore(node.data,range.endOffset);
    else if (range.intersectsNode(node)) count += node.nodeType === TEXT ? cpLength(node.data) : 1;
  });
  return count;
}

const probeAt = (doc, container, offset) => { const r = doc.createRange(); r.setStart(container,offset); r.collapse(true); return r };
// {spineHref, start, end} for a range inside one chapter root, or null. A boundary between leaves moves to the
// nearest leaf inside the range (the start forward, the end back); a range that holds no leaf text is null.
export function rangeToOffsets(range) {
  if (!range) return null;
  const root = chapterOf(range.commonAncestorContainer) ?? chapterOf(leafOf(range.startContainer));
  const startRoot = chapterOf(range.startContainer), endRoot = chapterOf(range.endContainer);
  if (!root || startRoot !== root || endRoot !== root) return null;
  const doc = root.ownerDocument, leaves = leavesOf(root);
  let startLeaf = leafOf(range.startContainer), endLeaf = leafOf(range.endContainer), start, end;
  if (startLeaf && chapterOf(startLeaf) === root) start = startOf(startLeaf) + pointOffset(startLeaf,range.startContainer,range.startOffset);
  else {
    const probe = probeAt(doc,range.startContainer,range.startOffset);
    startLeaf = leaves.find(leaf => probe.comparePoint(leaf,0) >= 0);
    if (!startLeaf) return null;
    start = startOf(startLeaf);
  }
  if (endLeaf && chapterOf(endLeaf) === root) end = startOf(endLeaf) + pointOffset(endLeaf,range.endContainer,range.endOffset);
  else {
    const probe = probeAt(doc,range.endContainer,range.endOffset);
    endLeaf = leaves.findLast(leaf => probe.comparePoint(leaf,leaf.childNodes.length) <= 0);
    if (!endLeaf) return null;
    end = startOf(endLeaf) + leafLength(endLeaf);
  }
  if (end < start) return null;
  return {spineHref:root.getAttribute('data-spine'), start, end};
}

// The DOM point `left` code points into `leaf` (see pointAt for `side`).
function pointInLeaf(chosen, left, side) {
  let point = null;
  walk(chosen,node => {
    if (point) return;
    if (node.nodeType === TEXT) {
      const length = cpLength(node.data);
      if (left < length || (left === length && side === 'end')) point = {node, offset:unitAt(node.data,left)};
      else left -= length;
    } else if (left === 0) point = {node:node.parentNode, offset:Array.prototype.indexOf.call(node.parentNode.childNodes,node)};
    else left -= 1;
  });
  return point ?? {node:chosen, offset:chosen.childNodes.length};
}

// The last leaf whose start offset is <= `cp`, or -1 when `leaves` is empty or starts past `cp`.
function lastLeafAtOrBefore(leaves, cp) {
  let low = 0, high = leaves.length - 1, found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (startOf(leaves[mid]) <= cp) { found = mid; low = mid + 1 } else high = mid - 1;
  }
  return found;
}

// The DOM point of chapter offset `cp`. At a separator between two leaves, `side` picks the end of the earlier
// leaf ('end') or the start of the later one ('start'). Null when no rendered leaf holds that offset.
export function pointAt(root, cp, side = 'start') {
  const leaves = leavesOf(root), idx = lastLeafAtOrBefore(leaves,cp);
  if (idx < 0) return null;
  if (side === 'end' && idx > 0 && cp === startOf(leaves[idx])) {
    const prev = leaves[idx - 1], prevO = startOf(prev);
    if (cp <= prevO + leafLength(prev)) return pointInLeaf(prev,cp - prevO,side);
  }
  const leaf = leaves[idx], o = startOf(leaf), length = leafLength(leaf);
  if (cp > o + length) return null;
  return pointInLeaf(leaf,cp - o,side);
}

// A sorted index of the chapter leaves under `scope` (a rendered part, or the whole chapter root): what ranges
// for many highlights are built from, so each costs a binary search instead of a walk over every leaf. Leaves of a
// footnote shown from elsewhere (under another data-spine element) are left out.
export function leafIndex(scope, root = chapterOf(scope)) {
  const leaves = [...scope.querySelectorAll('[data-leaf]')].filter(leaf => chapterOf(leaf) === root);
  const rows = leaves.map(leaf => ({leaf, o:startOf(leaf), length:leafLength(leaf)}));
  const start = rows.length ? rows[0].o : 0, last = rows.at(-1);
  return {rows, start, end:last ? last.o + last.length : 0};
}
// The row holding `cp` (for 'start', a cp on the separator after a leaf belongs to the next one), or null.
function rowAt(index, cp, side) {
  const {rows} = index;
  let low = 0, high = rows.length - 1, found = -1;
  while (low <= high) { const mid = (low + high) >> 1; if (rows[mid].o <= cp) { found = mid; low = mid + 1 } else high = mid - 1 }
  if (found < 0) return side === 'start' && rows.length ? rows[0] : null;
  const row = rows[found];
  if (cp <= row.o + row.length && !(side === 'start' && cp === row.o + row.length && row.length > 0 && rows[found + 1])) return row;
  return side === 'start' ? rows[found + 1] ?? null : row;
}
// The range for chapter offsets [start, end) clipped to the leaves of `index`, or null when they do not meet.
export function rangeIn(index, start, end) {
  if (!index.rows.length || end <= index.start || start >= index.end) return null;
  const from = Math.max(start,index.start), to = Math.min(end,index.end);
  const a = rowAt(index,from,'start'), b = rowAt(index,to,'end');
  if (!a || !b) return null;
  const p = pointInLeaf(a.leaf,Math.max(0,from - a.o),'start'), q = pointInLeaf(b.leaf,Math.min(b.length,to - b.o),'end');
  const range = a.leaf.ownerDocument.createRange();
  range.setStart(p.node,p.offset);
  range.setEnd(q.node,q.offset);
  return range.collapsed ? null : range;
}
// The chapter text between two offsets, read from the rendered leaves (leaves joined by "\n", as stored).
export function chapterSlice(root, start, end) {
  const leaves = leavesOf(root);
  if (!leaves.length || end < start) return '';
  const out = [];
  for (let k = Math.max(0,lastLeafAtOrBefore(leaves,start)); k < leaves.length; k++) {
    const leaf = leaves[k], o = startOf(leaf);
    if (o > end) break;
    const chars = [...leafTextOf(leaf)];
    if (o + chars.length < start) continue;
    if (out.length) out.push('\n');
    out.push(chars.slice(Math.max(0,start - o),Math.max(0,end - o)).join(''));
  }
  return out.join('');
}
// The chapter offset under a viewport point (a click), or null when it is not over this chapter's text.
export function offsetAtPoint(root, x, y) {
  const doc = root.ownerDocument;
  let node = null, offset = 0;
  if (typeof doc.caretPositionFromPoint === 'function') { const at = doc.caretPositionFromPoint(x,y); if (at) { node = at.offsetNode; offset = at.offset } }
  else if (typeof doc.caretRangeFromPoint === 'function') { const at = doc.caretRangeFromPoint(x,y); if (at) { node = at.startContainer; offset = at.startOffset } }
  const leaf = node && leafOf(node);
  if (!leaf || chapterOf(leaf) !== root) return null;
  // Below the last line of a page (in pages, CSS columns), hit testing answers the top of the next page: a point
  // whose character is not where the point is, is not over the text.
  if (node.nodeType === TEXT && node.data.length) {
    const probe = doc.createRange(), at = Math.min(offset,node.data.length - 1);
    probe.setStart(node,at); probe.setEnd(node,at + 1);
    const box = probe.getBoundingClientRect();
    if (box.height && (Math.abs(box.top + box.height / 2 - y) > box.height * 1.5 || Math.abs(box.left - x) > 80)) return null;
  }
  return startOf(leaf) + pointOffset(leaf,node,offset);
}
export function offsetsToRange(root, start, end) {
  const from = pointAt(root,start,'start'), to = pointAt(root,end,end === start ? 'start' : 'end');
  if (!from || !to) return null;
  const range = root.ownerDocument.createRange();
  range.setStart(from.node,from.offset);
  range.setEnd(to.node,to.offset);
  return range;
}

// The leaf holding chapter offset `cp` (or the last leaf before it), for opening the reader at a position.
export function leafAtOffset(root, cp) {
  const leaves = leavesOf(root);
  if (!leaves.length) return null;
  const idx = lastLeafAtOrBefore(leaves,cp);
  return leaves[idx >= 0 ? idx : 0];
}
// The first leaf whose box reaches below `top` (viewport px): where the reader is, for the URL and, later, the saved position.
export function firstVisibleLeaf(root, top) {
  for (const leaf of leavesOf(root)) if (leaf.getBoundingClientRect().bottom > top + 1) return leaf;
  return null;
}
