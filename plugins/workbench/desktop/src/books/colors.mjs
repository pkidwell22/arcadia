// Highlight colours: four quiet tints chosen to read on the black page (amber, the default and every older
// highlight's; green; blue; rose). A highlight keeps its colour in the book store (schema 3, `books.colors.v1`); the
// last colour chosen is a plugin preference (`books.color`), applied by Highlight and by H. Pure, so the unit tests
// import it directly; the tints themselves are CSS (style.mjs), painted by name (anchors.mjs).
export const CAN_COLOR = 'books.colors.v1';
export const COLOR_KEY = 'books.color';
export const COLORS = Object.freeze([
  {id:'amber', label:'Amber'},
  {id:'green', label:'Green'},
  {id:'blue', label:'Blue'},
  {id:'rose', label:'Rose'}
]);
export const DEFAULT_COLOR = 'amber';
export const cleanColor = value => (COLORS.some(color => color.id === value) ? value : DEFAULT_COLOR);
export const colorLabel = value => COLORS.find(color => color.id === cleanColor(value)).label;
export function readColor(storage) { try { return cleanColor(storage?.get?.(COLOR_KEY,null)) } catch { return DEFAULT_COLOR } }
export function writeColor(storage, value) { const clean = cleanColor(value); try { storage?.set?.(COLOR_KEY,clean) } catch { /* storage unavailable: kept for this session */ } return clean }
// The Custom Highlight names a colour is painted under (amber keeps the names highlights always had).
export const paintNames = color => (cleanColor(color) === DEFAULT_COLOR ? {mark:'bk-mark', active:'bk-mark-active'} : {mark:`bk-mark-${color}`, active:`bk-mark-active-${color}`});
