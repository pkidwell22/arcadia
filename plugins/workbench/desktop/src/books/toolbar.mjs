// Where the selection's toolbar goes on the pages (selection.mjs): in clear space, over no line of text. Lines of type
// are set solid, so there is no room between them; the toolbar never squeezes into a line's place. The rule, nearest
// first:
//   1. above the selection's first line shown, when that space is clear (a column top, the space after a heading);
//   2. beside it, in the page's outer margin, when the margin is wide enough (one page in a wide window);
//   3. below its last line shown, when that space is clear (the end of a paragraph before a heading or a page end);
//   4. in the band above the page's text block (the top margin under the header) or the band below it (beside the
//      page count), over the selection's column: the nearer of the two;
//   5. else wherever it covers the least text (never seen at the reader's sizes; kept so it always shows).
// Each place keeps CLEAR px from every line and stays inside the reading area. Rects are viewport boxes.
export const CLEAR = 8;          // the least room between the toolbar and any line of text
export const SIDE_GAP = 56;      // from the text block to a toolbar beside it: clear of the note marks and the chevrons

const overlap = (a, b) => Math.max(0,Math.min(a.right,b.right) - Math.max(a.left,b.left)) * Math.max(0,Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top));
const grown = (r, by) => ({left:r.left - by, right:r.right + by, top:r.top - by, bottom:r.bottom + by});
const boxAt = (x, y, width, room) => ({left:x, right:x + width, top:y, bottom:y + room});

// sel: the selection's line boxes shown, in order; lines: every text box shown (paragraph and heading fragments, pictures,
// the foot line's words); bounds: the reading area the toolbar must stay in; page: the text block of the page holding the
// selection's first line shown {left, right, top, bottom, outer:'left'|'right'}; width/room: the toolbar's size.
// Returns {x, y, where}: x the toolbar's centre, y its top.
export function placeClear({sel, lines, bounds, page, width, room, clear = CLEAR, side = SIDE_GAP}) {
  const shown = (sel ?? []).filter(r => r.width > 0 && r.height > 0);
  if (!shown.length || !page) return null;
  const first = shown[0], last = shown.at(-1), mid = r => r.left + r.width / 2;
  const fitX = centre => Math.max(bounds.left + 8,Math.min(bounds.right - 8 - width,centre - width / 2));
  const inside = box => box.left >= bounds.left && box.right <= bounds.right && box.top >= bounds.top && box.bottom <= bounds.bottom;
  // Text boxes are line boxes (with the line's leading above and below the letters): a few px more keeps them clear.
  const cost = box => [...(lines ?? []),...shown].reduce((sum, r) => sum + overlap(grown(r,clear / 2 - 1),box),0);
  const place = (where, left, top) => { const box = boxAt(left,top,width,room); return inside(box) ? {where, box, cost:cost(box)} : null };
  const sideY = Math.max(bounds.top + clear,Math.min(bounds.bottom - clear - room,first.top + first.height / 2 - room / 2));
  const near = [place('above',fitX(mid(first)),first.top - clear - room),
    place('margin',page.outer === 'left' ? page.left - side - width : page.right + side,sideY),
    place('below',fitX(mid(last)),last.bottom + clear)].filter(Boolean);
  const clean = near.find(item => item.cost === 0);
  if (clean) return {x:clean.box.left + width / 2, y:clean.box.top, where:clean.where};
  // The bands above and below the text block: the one nearer the selection, when both are clear.
  const bands = [place('top',fitX(mid(first)),Math.max(bounds.top + 2,page.top - clear / 2 - room)), place('bottom',fitX(mid(last)),page.bottom + clear / 2)].filter(Boolean);
  const away = item => (item.where === 'top' ? first.top - item.box.bottom : item.box.top - last.bottom);
  const band = bands.filter(item => item.cost === 0).sort((a, b) => away(a) - away(b))[0];
  if (band) return {x:band.box.left + width / 2, y:band.box.top, where:band.where};
  const best = [...near,...bands].sort((a, b) => a.cost - b.cost)[0];
  if (!best) return {x:mid(first), y:Math.max(bounds.top,first.top - clear - room), where:'pinned'};
  return {x:best.box.left + width / 2, y:best.box.top, where:'pinned'};
}

// ---- reading the page ------------------------------------------------------------------------------------------------
const TEXT = '[data-leaf], .bk-hs, .bk-img, .bk-figure, .bk-table, .bk-hr, .bk-hlcard, .bk-noteopen, .bk-state';
const within = (r, c) => r.width > 0 && r.height > 0 && r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < c.bottom;

// The text block of each page shown: from the article's own layout (its column width, gap and offset in the clip).
export function pagesShown(article, clip) {
  const c = clip.getBoundingClientRect(), style = getComputedStyle(article), count = Math.max(1,Number(article.dataset.pages) || 1);
  const gap = parseFloat(style.columnGap) || 0, measure = ((parseFloat(article.style.width) || c.width) - gap * (count - 1)) / count;
  const rtl = style.direction === 'rtl', out = [];
  for (let k = 0; k < count; k++) {
    const left = rtl ? c.right - (parseFloat(article.style.right) || 0) - (k + 1) * measure - k * gap : c.left + (parseFloat(article.style.left) || 0) + k * (measure + gap);
    out.push({left, right:left + measure, top:c.top, bottom:c.bottom});
  }
  return out.sort((a, b) => a.left - b.left);
}
// Everything a toolbar on the pages must not cover, and where it can go: the selection's boxes on the pages shown, the
// text boxes shown, the reading area, and the text block of the page holding the selection's first line shown.
export function pageScene(range, article, clip, area, foot = null) {
  const c = clip.getBoundingClientRect(), pages = pagesShown(article,clip);
  const sel = [...range.getClientRects()].filter(r => within(r,c) && r.left + r.width / 2 > c.left && r.left + r.width / 2 < c.right);
  const lines = [];
  for (const node of article.querySelectorAll(TEXT)) for (const r of node.getClientRects()) if (within(r,c)) lines.push(r);
  // The foot line's words (the page count, a running head); its progress hairline may be covered while a selection is open.
  if (foot) for (const node of foot.querySelectorAll('.bk-pagefoot__where, .bk-pagefoot__running')) for (const r of node.getClientRects()) if (r.width > 0 && r.height > 0) lines.push(r);
  const first = sel[0];
  let page = pages[0] ?? null;
  if (first) page = pages.reduce((best, p) => (Math.abs(first.left - p.left) < Math.abs(first.left - best.left) ? p : best),pages[0]);
  // The outer margin: the left page's left, the right page's right; one page, its line-end side.
  const at = page ? pages.indexOf(page) : 0, rtl = getComputedStyle(article).direction === 'rtl';
  const outer = pages.length > 1 ? (at === 0 ? 'left' : 'right') : rtl ? 'left' : 'right';
  return {sel, lines, bounds:area.getBoundingClientRect(), page:page && {...page, outer}};
}
