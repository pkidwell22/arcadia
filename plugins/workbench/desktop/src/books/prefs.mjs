// The reader's text settings: one plugin preference (`books.text`, plugin storage), never the app's theme or
// shared settings. Anything unknown in what is stored falls back to the default for that setting, so a value saved
// before a setting existed reads as its default (the layout and the pages came with the paged reader).
export const PREFS_KEY = 'books.text';
export const SIZES = [{id:'small', label:'Small', px:17}, {id:'medium', label:'Medium', px:19}, {id:'large', label:'Large', px:22}];
// Line widths in em of the reading face: Medium is about 66 characters a line.
export const WIDTHS = [{id:'narrow', label:'Narrow', em:23}, {id:'medium', label:'Medium', em:27}, {id:'wide', label:'Wide', em:32}];
// Pages (the text laid out to fill the view, turned like a book) or one scrolling column.
export const LAYOUTS = [{id:'pages', label:'Pages'}, {id:'scroll', label:'Scroll'}];
// With pages: two side by side when they fit (Auto), or always one.
export const SPREADS = [{id:'auto', label:'Auto'}, {id:'one', label:'One'}];
export const DEFAULT_PREFS = Object.freeze({size:'medium', width:'medium', italics:false, layout:'pages', spread:'auto', breaks:true, justify:true, dropcaps:true});

const pick = (list, value, fallback) => (list.some(item => item.id === value) ? value : fallback);
export function cleanPrefs(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  return {
    size:pick(SIZES,value.size,DEFAULT_PREFS.size),
    width:pick(WIDTHS,value.width,DEFAULT_PREFS.width),
    italics:value.italics === true,
    layout:pick(LAYOUTS,value.layout,DEFAULT_PREFS.layout),
    spread:pick(SPREADS,value.spread,DEFAULT_PREFS.spread),
    // Sections the book's contents (or its CSS) open on a new page start one in Pages; off, they run on.
    breaks:value.breaks !== false,
    // Body paragraphs set justified and hyphenated, as a printed book (lines too short for it stay ragged); off, ragged right.
    justify:value.justify !== false,
    // A drop capital opens the first paragraph of a chapter.
    dropcaps:value.dropcaps !== false
  };
}
export function readPrefs(storage) { try { return cleanPrefs(storage?.get?.(PREFS_KEY,null)) } catch { return {...DEFAULT_PREFS} } }
export function writePrefs(storage, prefs) { const clean = cleanPrefs(prefs); try { storage?.set?.(PREFS_KEY,clean) } catch { /* storage unavailable: the setting lasts this session */ } return clean }
export const sizePx = prefs => SIZES.find(item => item.id === prefs.size)?.px ?? 19;
export const widthEm = prefs => WIDTHS.find(item => item.id === prefs.width)?.em ?? 27;
