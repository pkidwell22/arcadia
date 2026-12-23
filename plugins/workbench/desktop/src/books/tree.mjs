// A book chapter's cleaned block tree (CONTRACT.md 7.3) turned into elements. The backend already allowlists the
// tree; this treats it as untrusted all the same: only known block and mark types are drawn (anything else is
// skipped), attribute values come from a short allowlist and are checked, the only style is the alignment enum,
// a link is internal (resolved by the reader) or http/https (opened by the reader after a click) or plain text,
// an image is a SHA the reader fetches from this book's blob route, and nothing becomes markup or a handler.
//
// The DOM keeps the text-offset rule reproducible: each leaf (h, p, pre) carries data-leaf, data-i (its block
// index) and data-o (its start offset); its text nodes hold exactly the tree's strings; a br is one "\n"; and
// footnote markers and images sit in data-skip elements that the offset walker (offsets.mjs) and a selection skip.
//
// h is React.createElement (or anything with its shape). Children are passed positionally, so no keys are needed.
export const LEAVES = new Set(['h','p','pre']);
export const BLOCKS = new Set(['h','p','pre','quote','note','list','li','table','tr','td','figure','caption','hr','hs']);
const MARKS = {em:'em', strong:'strong', sup:'sup', sub:'sub', code:'code', span:'span'};
export const MAX_DEPTH = 32;
const SHA = /^[0-9a-f]{64}$/;
const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8}){0,6}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const ALIGN = {left:'left', right:'right', center:'center', justify:'justify', start:'start', end:'end'};
// The hints the backend reads from a book's CSS and contents (CONTRACT.md 7.3, `fx`), each drawn by a class of the
// reader's own (style.mjs); any other token is ignored. Blocks: first-line indent or none, block indent steps, a
// hanging indent (verse), bold, the author's italic, small capitals, smaller text, space before / after, a new page,
// an opener (a chapter's title), a drop label, a drop cap, a small-capital first line. Inline: small and raised (verse
// numbers), smaller, small capitals, the author's italic, a drop label.
const BLOCK_FX = {ni:'bk-ni', fi:'bk-fi', in1:'bk-in1', in2:'bk-in2', in3:'bk-in3', hang:'bk-hang', b:'bk-b', it:'bk-it', sc:'bk-sc', sm:'bk-sm',
  sb:'bk-sb', sa:'bk-sa', pb:'bk-pb', op:'bk-op', drop:'bk-drop', dc:'bk-dc', flsc:'bk-flsc', gap:'bk-gap'};
const INLINE_FX = {rs:'bk-rs', sm:'bk-sm', sc:'bk-sc', sca:'bk-sca', it:'bk-it', drop:'bk-drop'};
export function fxClasses(node, table = BLOCK_FX) {
  const raw = own(node,'fx');
  if (typeof raw !== 'string' || raw.length > 120) return '';
  const out = [];
  for (const token of raw.split(' ')) if (Object.prototype.hasOwnProperty.call(table,token) && !out.includes(table[token])) out.push(table[token]);
  return out.join(' ');
}
const withFx = (base, node, table) => { const extra = fxClasses(node,table); return extra ? (base ? `${base} ${extra}` : extra) : base };
const NUMBER = /^\s*\d{1,4}\s*$/;

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const kids = node => (Array.isArray(node?.c) ? node.c : []);
const index = value => (Number.isSafeInteger(value) && value >= 0 ? value : null);
const within = (value, low, high) => (Number.isSafeInteger(value) && value >= low && value <= high ? value : null);
const own = (node, key) => (Object.prototype.hasOwnProperty.call(node,key) ? node[key] : undefined);
const kind = node => (isObject(node) && typeof own(node,'t') === 'string' ? node.t : null);

// http and https only, with a host, no spaces or control characters: anything else is not a link.
export function externalUrl(value) {
  if (typeof value !== 'string' || !value || value.length > 2048 || CONTROL.test(value) || /\s/.test(value) || !/^https?:\/\/[^/?#]/i.test(value)) return null;
  let url;
  try { url = new URL(value) } catch { return null }
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname ? url.href : null;
}
// A chapter of this book (the reader resolves it against the spine) and an optional element id in it.
export function internalTarget(value) {
  if (!isObject(value)) return null;
  const spine = own(value,'spine'), id = own(value,'id');
  if (typeof spine !== 'string' || !spine || spine.length > 1024 || CONTROL.test(spine)) return null;
  if (id !== undefined && (typeof id !== 'string' || !id || id.length > 200 || CONTROL.test(id))) return {spine};
  return id === undefined ? {spine} : {spine, id};
}
export function linkTarget(href) {
  if (!isObject(href)) return null;
  if (own(href,'url') !== undefined) { const url = externalUrl(own(href,'url')); return url ? {kind:'external', url} : null }
  const target = internalTarget(href);
  return target ? {kind:'internal', ...target} : null;
}
// lang and dir only; everything else a node carries (style, on*, class, id, role) is never an attribute.
export function common(node) {
  const props = {}, lang = own(node,'lang'), dir = own(node,'dir');
  if (typeof lang === 'string' && LANG.test(lang)) props.lang = lang;
  if (dir === 'ltr' || dir === 'rtl') props.dir = dir;
  return props;
}

// Code points, as the backend counts them (a surrogate pair is one).
export function cpLength(text) {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) { const d = text.charCodeAt(i + 1); if (d >= 0xdc00 && d <= 0xdfff) i++ }
    n++;
  }
  return n;
}
// A leaf's text by the offset rule: strings in order, one "\n" per br, markers and images count nothing.
export function leafText(node, depth = 0) {
  let out = '';
  if (depth > MAX_DEPTH) return out;
  for (const item of kids(node)) {
    if (typeof item === 'string') out += item;
    else if (kind(item) === 'br') out += '\n';
    else if (MARKS[kind(item)] || kind(item) === 'a') out += leafText(item,depth + 1);
  }
  return out;
}

// A paragraph that is emphasised throughout (a letter, an epigraph): every bit of its text is inside an em.
function emphasisOnly(items, inside, depth) {
  let text = false;
  if (depth > MAX_DEPTH) return {ok:false, text};
  for (const item of items) {
    if (typeof item === 'string') { if (item.trim()) { if (!inside) return {ok:false, text}; text = true } continue }
    const t = kind(item);
    if (t === 'br' || t === 'nref' || t === 'img' || t === null) continue;
    if (t === 'em' || MARKS[t] || t === 'a') {
      const inner = emphasisOnly(kids(item),inside || t === 'em',depth + 1);
      if (!inner.ok) return inner;
      text = text || inner.text;
    }
  }
  return {ok:true, text};
}
export function allEmphasis(node) { const out = emphasisOnly(kids(node),false,0); return out.ok && out.text }

// Every block, depth first, with a visitor; bounded so a hostile tree cannot exhaust the stack.
export function eachBlock(blocks, visit, depth = 0) {
  if (!Array.isArray(blocks) || depth > MAX_DEPTH) return;
  for (const node of blocks) {
    const t = kind(node);
    if (!t || !BLOCKS.has(t)) continue;
    visit(node,depth);
    if (!LEAVES.has(t)) eachBlock(kids(node),visit,depth + 1);
  }
}
function eachInline(items, visit, depth = 0) {
  if (depth > MAX_DEPTH) return;
  for (const item of items) { const t = kind(item); if (!t) continue; visit(item); if (MARKS[t] || t === 'a') eachInline(kids(item),visit,depth + 1) }
}
export const leafIndices = node => { const out = []; if (LEAVES.has(kind(node))) { if (index(node.i) !== null) out.push(node.i) } else eachBlock(kids(node),leaf => { if (LEAVES.has(kind(leaf)) && index(leaf.i) !== null) out.push(leaf.i) }); return out };

// The leaf indices this chapter's own footnote markers point at (through the chapter's anchors). A note block
// holding one of them is shown only when its marker is opened, not in the running text.
export function noteTargets(blocks, href, anchors) {
  const out = new Set();
  if (!isObject(anchors)) return out;
  eachBlock(blocks,node => {
    if (!LEAVES.has(kind(node))) return;
    eachInline(kids(node),item => {
      if (kind(item) !== 'nref') return;
      const to = internalTarget(item.to);
      if (to && to.spine === href && to.id && Object.prototype.hasOwnProperty.call(anchors,to.id) && index(anchors[to.id]) !== null) out.add(anchors[to.id]);
    });
  });
  return out;
}
// What a footnote marker opens: the note block holding that leaf, else the leaf alone (an EPUB 2 endnote is
// often a plain paragraph with an id).
// A whole "endnotes" section is one note block; then the item (li) holding the leaf is the note.
const COLLECTION = /(^|\s)(footnotes|endnotes|rearnotes)(\s|$)/;
export function noteFor(blocks, leafIndex) {
  let found = null;
  const choose = (path, leaf) => {
    for (let k = path.length - 1; k >= 0; k--) if (kind(path[k]) === 'note' && !COLLECTION.test(String(own(path[k],'role') ?? ''))) return [path[k]];
    const inNote = path.some(node => kind(node) === 'note');
    for (let k = path.length - 1; k >= 0 && inNote; k--) if (kind(path[k]) === 'li') return kids(path[k]);
    return [leaf];
  };
  const search = (items, depth, path) => {
    if (!Array.isArray(items) || depth > MAX_DEPTH || found) return;
    for (const node of items) {
      const t = kind(node);
      if (!t || !BLOCKS.has(t) || found) continue;
      if (LEAVES.has(t)) { if (node.i === leafIndex) found = choose(path,node); continue }
      search(kids(node),depth + 1,[...path,node]);
    }
  };
  search(blocks,0,[]);
  return found;
}

// options: {Image(props), onInternal(target), onExternal(url), onNote(to, leafIndex, element), noteOpen(leafIndex) → bool,
//           hidden: Set of leaf indices whose note block is left out, after(leafIndex) → element(s) drawn after that leaf}
export function renderBlocks(blocks, h, options = {}) {
  const {onInternal, onExternal, onNote, noteOpen, hidden, after} = options;
  const Image = options.Image ?? (props => h('span',{className:'bk-img', 'data-skip':'', 'data-sha':props.sha},
    h('img',{alt:props.alt, width:props.width ?? undefined, height:props.height ?? undefined, loading:'lazy', decoding:'async'})));
  const activate = run => ({onClick:event => { event.preventDefault(); run() }, onKeyDown:event => { if (event.key === 'Enter') { event.preventDefault(); run() } }});

  function inlines(items, depth, leaf) {
    const out = [];
    if (depth > MAX_DEPTH) return out;
    for (const item of items) {
      if (typeof item === 'string') { out.push(item); continue }
      const t = kind(item);
      if (t === 'br') out.push(h('br',null));
      else if (MARKS[t]) {
        const props = common(item);
        let name = t === 'em' ? 'bk-em' : t === 'code' ? 'bk-code' : t === 'span' && own(item,'role') === 'math' ? 'bk-math' : '';
        name = withFx(name,item,INLINE_FX);
        if (name) props.className = name;
        out.push(h(MARKS[t],props,...inlines(kids(item),depth + 1,leaf)));
      } else if (t === 'a') {
        const target = linkTarget(own(item,'href')), children = inlines(kids(item),depth + 1,leaf), props = common(item);
        if (target?.kind === 'external') out.push(h('a',{...props, className:'bk-link bk-link--out', role:'link', tabIndex:0, title:target.url, 'data-url':target.url,
          ...(onExternal ? activate(() => onExternal(target.url)) : {})},...children));
        else if (target?.kind === 'internal') out.push(h('a',{...props, className:'bk-link', role:'link', tabIndex:0, 'data-internal':'',
          ...(onInternal ? activate(() => onInternal({spine:target.spine, id:target.id})) : {})},...children));
        else out.push(h('span',props,...children));
      } else if (t === 'nref') {
        const to = internalTarget(own(item,'to')), raw = own(item,'x');
        const marker = typeof raw === 'string' ? raw.replace(CONTROL,'').slice(0,16) : '';
        const usable = Boolean(to && onNote);
        out.push(h('button',{type:'button', className:'bk-nref', 'data-skip':'', 'aria-label':marker ? `Footnote ${marker}` : 'Footnote', disabled:!usable,
          'aria-expanded':usable ? Boolean(noteOpen?.(leaf,to)) : undefined, onClick:usable ? event => onNote(to,leaf,event.currentTarget) : undefined},
          h('sup',null,marker || '*')));
      } else if (t === 'img') {
        const sha = own(item,'src');
        if (typeof sha !== 'string' || !SHA.test(sha)) continue;
        const alt = typeof own(item,'alt') === 'string' ? item.alt.replace(CONTROL,' ').slice(0,500) : '';
        out.push(h(Image,{sha, alt, width:within(own(item,'w'),1,20000), height:within(own(item,'h'),1,20000)}));
      }
    }
    return out;
  }

  function leaf(node, out) {
    const i = index(own(node,'i')), o = index(own(node,'o'));
    if (i === null || o === null) return;
    const props = {...common(node), 'data-leaf':'', 'data-i':i, 'data-o':o};
    const align = ALIGN[own(node,'align')];
    if (align) props.style = {textAlign:align};
    const content = inlines(kids(node),0,i);
    if (node.t === 'h') {
      const level = within(own(node,'l'),1,6) ?? 2;
      // A heading that is only a number (a Bible's chapter, a numbered chapter) is set as a quieter label.
      out.push(h(`h${Math.min(6,level + 1)}`,{...props, className:withFx(`bk-h bk-h${level}${NUMBER.test(leafText(node)) ? ' bk-h--num' : ''}`,node,BLOCK_FX)},...content));
    } else if (node.t === 'pre') out.push(h('pre',{...props, className:withFx('bk-pre',node,BLOCK_FX)},...content));
    else {
      // A chapter's opening paragraph (typeset.mjs, options.openings): a class only, for its drop capital.
      const opening = options.openings?.get?.(i), open = opening ? (opening.lead ? ' bk-open bk-open--lead' : ' bk-open') : '';
      out.push(h('p',{...props, className:withFx(allEmphasis(node) ? 'bk-p bk-allem' : 'bk-p',node,BLOCK_FX) + open},...content));
    }
    const extra = after?.(i);
    if (Array.isArray(extra)) out.push(...extra.filter(Boolean));
    else if (extra) out.push(extra);
  }

  function children(node, depth) { const out = []; for (const kid of kids(node)) block(kid,depth + 1,out); return out }

  function block(node, depth, out) {
    const t = kind(node);
    if (!t || depth > MAX_DEPTH) return;
    if (LEAVES.has(t)) return leaf(node,out);
    if (t === 'hr') return void out.push(h('hr',{className:'bk-hr'}));
    // A heading made from the contents where the text has none: shown, never text (no data-leaf, not selectable).
    if (t === 'hs') {
      const label = typeof own(node,'x') === 'string' ? node.x.replace(CONTROL,' ').trim().slice(0,300) : '';
      const level = within(own(node,'l'),1,6) ?? 2;
      const align = ALIGN[own(node,'align')];
      if (label) out.push(h(`h${Math.min(6,level + 1)}`,{className:withFx(`bk-h bk-h${level} bk-hs`,node,BLOCK_FX), 'data-skip':'', 'data-made':'', style:align ? {textAlign:align} : undefined},label));
      return;
    }
    if (t === 'quote') return void out.push(h('blockquote',{...common(node), className:withFx('bk-quote',node,BLOCK_FX)},...children(node,depth)));
    if (t === 'note') {
      if (hidden && leafIndices(node).some(i => hidden.has(i))) return;
      return void out.push(h('aside',{...common(node), className:withFx('bk-note',node,BLOCK_FX), 'aria-label':'Footnote'},...children(node,depth)));
    }
    if (t === 'list') {
      const ordered = own(node,'ord') === true, start = ordered ? within(own(node,'start'),-999999,999999) : null, items = [];
      for (const kid of kids(node)) if (kind(kid) === 'li') items.push(h('li',{...common(kid), className:'bk-li'},...children(kid,depth + 1)));
      else block(kid,depth + 1,items);
      return void out.push(h(ordered ? 'ol' : 'ul',{...common(node), className:withFx('bk-list',node,BLOCK_FX), start:start ?? undefined},...items));
    }
    if (t === 'table') {
      const caption = [], rows = [];
      for (const kid of kids(node)) {
        const k = kind(kid);
        if (k === 'caption') caption.push(h('caption',{...common(kid), className:'bk-caption'},...children(kid,depth + 1)));
        else if (k === 'tr') rows.push(h('tr',common(kid),...kids(kid).filter(cell => kind(cell) === 'td').map(cell =>
          h(own(cell,'hd') === true ? 'th' : 'td',{...common(cell), colSpan:within(own(cell,'cs'),2,100) ?? undefined, rowSpan:within(own(cell,'rs'),2,100) ?? undefined},...children(cell,depth + 2)))));
      }
      if (!rows.length && !caption.length) return;
      return void out.push(h('div',{className:withFx('bk-table',node,BLOCK_FX), role:'group', 'aria-label':'Table', tabIndex:0},h('table',common(node),...caption,h('tbody',null,...rows))));
    }
    if (t === 'figure') {
      const parts = [];
      for (const kid of kids(node)) if (kind(kid) === 'caption') parts.push(h('figcaption',{...common(kid), className:'bk-caption'},...children(kid,depth + 1)));
      else block(kid,depth + 1,parts);
      return void out.push(h('figure',{...common(node), className:withFx('bk-figure',node,BLOCK_FX)},...parts));
    }
    if (t === 'caption') return void out.push(h('div',{...common(node), className:'bk-caption'},...children(node,depth)));
    // A row, cell or item met outside its container: its blocks are kept, the structure is not.
    if (t === 'li' || t === 'tr' || t === 'td') for (const kid of kids(node)) block(kid,depth + 1,out);
  }

  const out = [];
  if (Array.isArray(blocks)) for (const node of blocks) block(node,0,out);
  return out;
}
