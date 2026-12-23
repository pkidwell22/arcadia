// The bookcase's plain logic (no React): how books are grouped onto shelves, a spine's size and its labels.
import { authorsText } from './helpers.mjs';
import { progressText } from './position.mjs';

export const ARRANGE_KEY = 'books.shelf.arrange';
export const ARRANGEMENTS = [{id:'progress', label:'Progress'}, {id:'author', label:'Author'}, {id:'title', label:'Title'}];
const SHELF = 9;   // books to a shelf before the next one starts

export function hashOf(text) {
  let value = 2166136261;
  for (const char of String(text)) { value ^= char.codePointAt(0); value = Math.imul(value,16777619) }
  return value >>> 0;
}
// A book is as thick as it is long: its stored character count, on a square-root scale so a romance is slim and a
// Bible is a volume without one filling the shelf. Height and the lying width still come from the id, so a book
// keeps its shape wherever it is shelved. `deep` is the cover's width: how far the book reaches into the shelf.
export const THIN = 32, THICK = 104;
export function spineOf(book) {
  const seed = hashOf(book.id), chars = Number(book.textChars), h = 236 + (seed >>> 8) % 47;
  const w = Number.isFinite(chars) && chars > 0 ? Math.round(Math.min(THICK,Math.max(THIN,19 + Math.sqrt(chars) * .035))) : 36 + seed % 21;
  return {w, h, deep:Math.round(h * .69), flatW:176 + (seed >>> 16) % 25, flatH:Math.round(Math.min(44,Math.max(22,w * .62)))};
}
// How far the last book on a shelf leans on its neighbour, in degrees: a slim one more than a heavy one. `gap` is
// the room its foot needs so that its top edge (or the shorter neighbour's) is what touches.
export function leanOf(size, neighbour) {
  const deg = Math.round((7.5 - 4.5 * (size.w - THIN) / (THICK - THIN)) * 10) / 10, rad = deg * Math.PI / 180;
  return {deg, gap:Math.round(neighbour.h < size.h * Math.cos(rad) ? neighbour.h * Math.tan(rad) : size.h * Math.sin(rad))};
}
// The largest lettering that sets a title along a spine: up to three lines (`across` px of room), each `along` px
// long. Letters average half an em; a line loses a little to word breaks once there is more than one.
// `fits` is false when even the smallest lettering would be cut.
export function fitTitle(text, along, across, max = 18, min = 11) {
  const length = [...String(text ?? '')].length, longest = Math.max(0,...String(text ?? '').split(/\s+/).map(word => [...word].length));
  for (let size = max; size >= min; size -= .5) {
    const em = size * .5, run = length * em;
    for (let lines = 1; lines <= 3; lines += 1) {
      if (lines * size * 1.1 > across) break;
      if (run <= along * lines * (lines > 1 ? .84 : 1) && longest * em <= along) return {size, lines, fits:true};
    }
  }
  return {size:min, lines:Math.max(1,Math.min(3,Math.floor(across / (min * 1.1)))), fits:false};
}
// The name at a spine's foot: the first author's surname, or nothing for a book without a named one.
export function spineAuthor(book) {
  const first = authorsText(book.authors).split(',')[0].trim();
  return /^(anonymous|unknown|various|anon\.?|)$/i.test(first) ? '' : first.split(/\s+/).pop();
}
export const spineTitle = title => { const short = String(title ?? '').split(/[:;(]/)[0].trim(); return short || String(title ?? '') };
export const shelfState = book => { const text = progressText(book.progress); return text === 'Finished' ? 'finished' : text === 'Not started' ? 'unread' : 'reading' };
export const readLabel = book => { const text = progressText(book.progress); return /%$/.test(text) ? `${text} read` : text };
export const actionFor = book => ({reading:'Continue reading', unread:'Start reading', finished:'Read again'})[shelfState(book)];
const authorKey = book => (authorsText(book.authors).split(',')[0].trim().split(/\s+/).pop() ?? '').toLowerCase();
const titleKey = book => String(book.title ?? '').replace(/^(the|an|a)\s+/i,'').toLowerCase();
const initial = key => (key.charAt(0) || '#').toUpperCase();

// Shelves for an arrangement: by reading progress (a shelf per state), or in runs of nine by author or title.
// On a shelf of four or more, a few books (chosen by their id) lie flat in a stack at the end.
export function arrangeShelves(books, arrange = 'progress') {
  const list = (books ?? []).filter(book => book && typeof book.id === 'string');
  const runs = (name, items) => { const out = []; for (let at = 0; at < items.length; at += SHELF) out.push({name, items:items.slice(at,at + SHELF)}); return out };
  let groups;
  if (arrange === 'author' || arrange === 'title') {
    const key = arrange === 'author' ? authorKey : titleKey;
    const sorted = [...list].sort((a,b) => key(a).localeCompare(key(b)) || a.id.localeCompare(b.id));
    groups = runs('',sorted).map(group => ({items:group.items, name:`${initial(key(group.items[0]))} to ${initial(key(group.items.at(-1)))}`}));
  } else {
    groups = [['Reading','reading'],['Not started','unread'],['Finished','finished']].flatMap(([name,which]) => runs(name,list.filter(book => shelfState(book) === which)));
  }
  return groups.map((group,at) => {
    const lying = group.items.length >= 4 ? group.items.filter(book => hashOf(book.id) % 4 === 0).slice(0,3) : [];
    return {key:`${arrange}:${at}`, name:group.name, count:group.items.length, books:group.items.filter(book => !lying.includes(book)), flats:lying};
  });
}
