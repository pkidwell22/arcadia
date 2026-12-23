// Go to a reference: "John 3:16", "Jn 3.16", "Ps 23", "1 Cor 13:4-7", "Genesis 1", "gen 1 14", and for any book a
// chapter by its number or title. Pure (no React, no DOM), so the unit tests import it directly.
//
// Book names come from the book's own contents first (so any translation, and any book whose chapters are named,
// works), with what the book itself says beside a name (a heading "(1 Samuel)" under "Kings I", "(Ecclesiasticus)"
// under "Sirach") as other names for it; then a table of the usual English names and abbreviations of the Protestant,
// Catholic and Orthodox (Septuagint) books, mapped onto whatever names the contents actually has. Names are compared
// loosely: case, accents, punctuation, "the"/"book of"/"gospel according to", singular and plural, and a number before
// or after ("1 Kings", "I Kings", "First Kings", "Kings I") all match.
import { outline } from './helpers.mjs';
import { ancestorsOf } from './paging.mjs';

const ROMAN = {i:1, ii:2, iii:3, iv:4};
const ORDINAL = {first:1, second:2, third:3, fourth:4, '1st':1, '2nd':2, '3rd':3, '4th':4};
const STOP = new Set(['the','book','of','gospel','according','to','saint','st','epistle','letter','apostle','paul','general','prophet','called','holy']);
const BARE = /^\s*(\d{1,4}|[ivxlc]{1,7})\s*$/i;

// A name as a key: lower case, accents and punctuation gone, a leading or trailing number (arabic, roman to IV, or an
// ordinal word) as an arabic number in front, filler words and a trailing plural "s" dropped.
export function nameKey(raw) {
  let words = String(raw ?? '').normalize('NFKD').replace(/\p{M}+/gu,'').toLowerCase().replace(/\([^)]*\)/g,' ').replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(' ').filter(Boolean);
  if (!words.length) return '';
  let number = null;
  const asNumber = word => (/^[1-4]$/.test(word) ? Number(word) : ROMAN[word] ?? ORDINAL[word] ?? null);
  // "1cor", "2kgs": a digit glued to the name.
  const glued = /^([1-4])(\p{L}{2,})$/u.exec(words[0]);
  if (glued) { number = Number(glued[1]); words[0] = glued[2] }
  else if (words.length > 1 && asNumber(words[0]) !== null && !(words[0] === 'i' && words.length === 1)) { number = asNumber(words[0]); words = words.slice(1) }
  if (number === null && words.length > 1 && /^(i|ii|iii|iv|[1-4])$/.test(words.at(-1))) { number = asNumber(words.at(-1)); words = words.slice(0,-1) }
  words = words.filter(word => !STOP.has(word)).map(word => (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0,-1) : word));
  if (!words.length) return '';
  return `${number !== null ? `${number} ` : ''}${words.join(' ')}`;
}

// The usual English names of the books, each with its common abbreviations (Protestant, Catholic and Orthodox
// canons; the Septuagint's "Kingdoms"/"Reigns" and the Vulgate's "Paralipomenon" beside the familiar names).
export const BOOKS = [
  ['Genesis','gen','ge','gn'], ['Exodus','exod','exo','ex'], ['Leviticus','lev','le','lv'], ['Numbers','num','nu','nm','nb'],
  ['Deuteronomy','deut','dt','de'], ['Joshua','josh','jos','jsh','josue'], ['Judges','judg','jdg','jg','jdgs'], ['Ruth','rth','ru'],
  ['1 Samuel','1 sam','1 sa','1 sm','1 kingdoms','1 kgdms','1 reigns'], ['2 Samuel','2 sam','2 sa','2 sm','2 kingdoms','2 kgdms','2 reigns'],
  ['1 Kings','1 kgs','1 ki','1 kin','3 kingdoms','3 kgdms','3 reigns'], ['2 Kings','2 kgs','2 ki','2 kin','4 kingdoms','4 kgdms','4 reigns'],
  ['1 Chronicles','1 chron','1 chr','1 ch','1 paralipomenon','1 par'], ['2 Chronicles','2 chron','2 chr','2 ch','2 paralipomenon','2 par'],
  ['Ezra','ezr','1 esdras hebrew'], ['Nehemiah','neh','ne','2 esdras hebrew'], ['Esther','esth','est','es'], ['Job','jb'],
  ['Psalms','psalm','ps','psa','pss','psm'], ['Proverbs','prov','pro','prv','pr'], ['Ecclesiastes','eccl','eccles','ecc','ec','qoheleth','qoh'],
  ['Song of Solomon','song','song of songs','sos','canticles','canticle of canticles','cant','sg'], ['Isaiah','isa','is','isaias'],
  ['Jeremiah','jer','je','jr','jeremias'], ['Lamentations','lam','la'], ['Ezekiel','ezek','eze','ezk','ezechiel'], ['Daniel','dan','da','dn'],
  ['Hosea','hos','ho','osee'], ['Joel','jl'], ['Amos','am'], ['Obadiah','obad','ob','abdias'], ['Jonah','jon','jnh','jonas'], ['Micah','mic','mi','micheas'],
  ['Nahum','nah','na'], ['Habakkuk','hab','hb','habacuc'], ['Zephaniah','zeph','zep','zp','sophonias'], ['Haggai','hag','hg','aggeus'],
  ['Zechariah','zech','zec','zc','zacharias'], ['Malachi','mal','ml','malachias'],
  ['Tobit','tob','tb','tobias'], ['Judith','jdt','jdth'], ['Wisdom','wis','ws','wisdom of solomon'], ['Sirach','sir','ecclesiasticus','ecclus','ben sira'],
  ['Baruch','bar'], ['Epistle of Jeremiah','letter of jeremiah','ep jer','let jer','lje'], ['1 Maccabees','1 macc','1 mac','1 mc','1 ma'],
  ['2 Maccabees','2 macc','2 mac','2 mc','2 ma'], ['3 Maccabees','3 macc','3 mac','3 mc'], ['4 Maccabees','4 macc','4 mac','4 mc'],
  ['1 Esdras','1 esd','3 esdras'], ['2 Esdras','2 esd','4 esdras'], ['Prayer of Manasseh','pr man','prayer of manasses','manasseh'],
  ['Susanna','sus'], ['Bel and the Dragon','bel'], ['Prayer of Azariah','pr azar','song of the three'],
  ['Matthew','matt','mt','mat'], ['Mark','mk','mrk','mar'], ['Luke','lk','luk'], ['John','jn','jhn','joh'], ['Acts','ac','act','acts of the apostles'],
  ['Romans','rom','ro','rm'], ['1 Corinthians','1 cor','1 co'], ['2 Corinthians','2 cor','2 co'], ['Galatians','gal','ga'], ['Ephesians','eph','ephes'],
  ['Philippians','phil','php','pp'], ['Colossians','col','co'], ['1 Thessalonians','1 thess','1 thes','1 th'], ['2 Thessalonians','2 thess','2 thes','2 th'],
  ['1 Timothy','1 tim','1 ti','1 tm'], ['2 Timothy','2 tim','2 ti','2 tm'], ['Titus','tit','ti'], ['Philemon','philem','phm','pm'], ['Hebrews','heb'],
  ['James','jas','jm'], ['1 Peter','1 pet','1 pe','1 pt'], ['2 Peter','2 pet','2 pe','2 pt'], ['1 John','1 jn','1 jhn','1 jo'], ['2 John','2 jn','2 jhn','2 jo'],
  ['3 John','3 jn','3 jhn','3 jo'], ['Jude','jud','jde'], ['Revelation','rev','re','rv','apocalypse','apoc','revelations']
].map(names => ({name:names[0], keys:new Set(names.map(nameKey))}));

// A query read as a reference: {name, chapter, verse, chapterEnd, verseEnd}, or null. `name` is '' for a bare
// "3" or "3:16" (the book the reader is in). "1 Cor 13:4-7", "Jn 3.16", "gen 1 14", "Genesis 1:31–2:3", "Ps 23–24".
const REFERENCE = /^(.*?)\s*(\d{1,3})(?:\s*[:.,]\s*(\d{1,3})|\s+(\d{1,3}))?(?:\s*[-–—]\s*(\d{1,3})(?:\s*[:.]\s*(\d{1,3}))?)?\s*$/u;
export function parseReference(text) {
  const s = String(text ?? '').normalize('NFKC').replace(/\s+/g,' ').trim();
  if (!s || s.length > 60) return null;
  const m = REFERENCE.exec(s);
  if (!m) return null;
  const name = m[1].replace(/[\s.,:;]+$/,'').trim();
  if (name && (!/\p{L}/u.test(name) || name.length > 40)) return null;
  const chapter = Number(m[2]), verse = m[3] ?? m[4] ? Number(m[3] ?? m[4]) : null;
  let chapterEnd = null, verseEnd = null;
  if (m[5] !== undefined) {
    if (m[6] !== undefined) { chapterEnd = Number(m[5]); verseEnd = Number(m[6]) }
    else if (verse !== null) verseEnd = Number(m[5]);
    else chapterEnd = Number(m[5]);
  }
  if (!chapter || verse === 0) return null;
  if (verse !== null && verseEnd !== null && chapterEnd === null && verseEnd < verse) verseEnd = null;
  if (chapterEnd !== null && (chapterEnd < chapter || (chapterEnd === chapter && verseEnd === null))) { chapterEnd = null; if (verse === null) verseEnd = null }
  if (chapterEnd === chapter) chapterEnd = null;
  return {name, chapter, verse, chapterEnd, verseEnd};
}

// The book's sections that a reference can name: each contents entry (not a heading found in the text), with the other
// names the book gives it and its numbered chapters (the headings or contents entries under it that are a number:
// "1", "Chapter 1", "Psalm 23"). {label, key, aliases:[key], spineIdx, blockIdx, depth, chapters:Map(n → {spineIdx, blockIdx, label})}
const NUMBERED = /^(?:(?:chapter|chap\.?|ch\.?|psalm|ps\.?|part|book|section)\s+)?(\d{1,3})(?:[\s.:·–-].*)?$/i;
const TAIL = /^.{1,40}?\s(\d{1,3})$/;
const sections = new WeakMap();
export function bookSections(book) {
  if (!book || typeof book !== 'object') return [];
  if (sections.has(book)) return sections.get(book);
  const items = outline(book), out = [];
  items.forEach((entry, k) => {
    if (entry.heading || typeof entry.spineIdx !== 'number' || typeof entry.label !== 'string' || !entry.label.trim()) return;
    const depth = Number.isSafeInteger(entry.depth) ? entry.depth : 0, chapters = new Map(), aliases = new Set();
    for (let j = k + 1; j < items.length; j++) {
      const row = items[j];
      if (!row.heading && (row.depth ?? 0) <= depth) break;
      if (typeof row.spineIdx !== 'number' || !ancestorsOf(items,row).includes(entry)) continue;
      const label = String(row.label ?? '').trim();
      const numbered = NUMBERED.exec(label) ?? TAIL.exec(label);
      if (numbered && !chapters.has(Number(numbered[1]))) chapters.set(Number(numbered[1]),{spineIdx:row.spineIdx, blockIdx:typeof row.blockIdx === 'number' ? row.blockIdx : null, label});
      else if (row.heading && /^\(.+\)$/.test(label)) aliases.add(nameKey(label.slice(1,-1)));
    }
    // What the book calls itself where it starts ("The Proverbs of Solomon" under "Proverbs"), and its notes in brackets.
    for (const head of book.spine?.[entry.spineIdx]?.headings ?? []) {
      if (!head || typeof head.label !== 'string') continue;
      if (typeof entry.blockIdx === 'number' && head.blockIdx < entry.blockIdx) continue;
      if (/^\(.+\)$/.test(head.label.trim())) aliases.add(nameKey(head.label.trim().slice(1,-1)));
      else if (head.blockIdx <= (entry.blockIdx ?? 0) + 2 && !BARE.test(head.label)) aliases.add(nameKey(head.label));
      if (aliases.size > 6) break;
    }
    const key = nameKey(entry.label);
    aliases.delete(key); aliases.delete('');
    out.push({label:entry.label.trim(), key, aliases:[...aliases], spineIdx:entry.spineIdx, blockIdx:typeof entry.blockIdx === 'number' ? entry.blockIdx : null, depth, chapters, ord:k});
  });
  sections.set(book,out);
  return out;
}

// The section a typed name means, or null: the contents' own name, a name the book gives it, the same name once
// spelled the usual way ("1 Cor" for "1 Corinthians", "Jn" for "John", "1 Sam" for a "(1 Samuel)" the book notes), or
// the start of a name (at least two letters; the first in reading order). matchSection says how sure (3 to 1).
export function findSection(sections, typed) { return matchSection(sections,typed)?.section ?? null }
export function matchSection(sections, typed) {
  const key = nameKey(typed);
  if (!key) return null;
  let best = null, score = 0;
  const offer = (section, value) => { if (value > score) { best = section; score = value } };
  const known = BOOKS.filter(entry => entry.keys.has(key));
  const literal = titleKey(typed);
  for (const section of sections) {
    // The contents' name as typed, then a name the book gives it, then the contents' name with its number moved
    // ("1 Kings" is the "(1 Kings)" the book notes under "Kings III" before it is "Kings I"), then the usual spellings.
    if (titleKey(section.label) === literal) offer(section,3);
    else if (section.aliases.includes(key)) offer(section,2.6);
    else if (section.key === key) offer(section,2.5);
    else if (known.some(entry => section.aliases.some(alias => entry.keys.has(alias)))) offer(section,2.1);
    else if (known.some(entry => entry.keys.has(section.key))) offer(section,2);
    else if (key.replace(/^\d /,'').length >= 2 && (section.key.startsWith(key) || section.aliases.some(alias => alias.startsWith(key)))) offer(section,1);
  }
  return best ? {section:best, score} : null;
}

const range = ref => (ref.verse === null ? `${ref.chapter}${ref.chapterEnd ? `–${ref.chapterEnd}` : ''}`
  : `${ref.chapter}:${ref.verse}${ref.chapterEnd ? `–${ref.chapterEnd}:${ref.verseEnd}` : ref.verseEnd ? `–${ref.verseEnd}` : ''}`);
const titleKey = raw => String(raw ?? '').normalize('NFKD').replace(/\p{M}+/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const ROMANS = {i:1, v:5, x:10, l:50, c:100};
const romanValue = text => { let total = 0, prev = 0; for (const ch of [...text.toLowerCase()].reverse()) { const n = ROMANS[ch]; if (!n) return null; total += n < prev ? -n : n; prev = Math.max(prev,n) } return total };
const numberOf = label => {
  const m = /^\s*(?:(?:chapter|chap\.?|ch\.?|part|book|section|letter|canto|act)\s+)?(\d{1,4}|[ivxlc]{1,7})(?=$|[\s.:·–—-])/i.exec(String(label ?? ''));
  return m ? (/^\d/.test(m[1]) ? Number(m[1]) : romanValue(m[1])) : null;
};

// The one "Go to" a query offers, or null: {label:'Go to John 3:16', spineIdx, blockIdx, chapter, verse, verseEnd,
// chapterEnd, inText}. `inText`: the chapter has no numbered entry, so its start (and any verse) is found in the
// chapter's text when the jump is made. `here`: the section the reader is in ({spineIdx, blockIdx}), for a bare "3:16".
export function goToOf(book, text, here = null) {
  const query = String(text ?? '').trim();
  if (!query || query.length > 80) return null;
  const all = bookSections(book), ref = parseReference(query);
  if (ref) {
    // A named book: its numbered chapter; a book the contents gives no numbered chapters (they are marked in its text)
    // only when the name is clearly its name, not just the start of one. A bare "3:16": the book the reader is in.
    const found = ref.name ? matchSection(all,ref.name) : null;
    const section = ref.name ? found?.section ?? null
      : here ? [...all].reverse().find(row => row.spineIdx < here.spineIdx || (row.spineIdx === here.spineIdx && (row.blockIdx ?? 0) <= (here.blockIdx ?? 0))) ?? null : null;
    const target = section?.chapters.get(ref.chapter) ?? null;
    if (section && (target || (!section.chapters.size && ref.name && found.score >= 2))) {
      return {label:`Go to ${section.label} ${range(ref)}`, spineIdx:target?.spineIdx ?? section.spineIdx, blockIdx:target ? target.blockIdx : section.blockIdx,
        chapter:ref.chapter, verse:ref.verse, verseEnd:ref.verseEnd, chapterEnd:ref.chapterEnd, inText:!target};
    }
  }
  // Any book: a chapter by its number ("3", "Chapter 3", "III") or its title ("The Storm"), or a section by name.
  const items = outline(book).filter(entry => typeof entry.spineIdx === 'number' && entry.spineIdx < (book.spine?.length ?? 0) && typeof entry.label === 'string');
  const wanted = numberOf(query), key = titleKey(query);
  let found = null;
  if (wanted !== null && titleKey(query.replace(/^\s*(?:(?:chapter|chap\.?|ch\.?|part|book|section|letter|canto|act)\s+)?(\d{1,4}|[ivxlc]{1,7})\s*$/i,'')) === '') {
    found = items.find(entry => numberOf(entry.label) === wanted && !entry.heading) ?? items.find(entry => numberOf(entry.label) === wanted) ?? null;
  }
  if (!found && key.length >= 2) {
    const strip = label => titleKey(String(label).replace(/^\s*(?:(?:chapter|chap\.?|ch\.?|part|book|section)\s+)?(?:\d{1,4}|[ivxlc]{1,7})(?:\s*[.:·–—-]\s*|\s+)/i,''));
    found = items.find(entry => titleKey(entry.label) === key) ?? items.find(entry => strip(entry.label) === key)
      ?? (key.length >= 3 ? items.find(entry => titleKey(entry.label).startsWith(key) || strip(entry.label).startsWith(key)) : null) ?? null;
    if (!found) { const named = matchSection(all,query); if (named && named.score >= 2) found = outline(book)[named.section.ord] }
  }
  if (!found) return null;
  const parent = found.heading ? ancestorsOf(outline(book),found).find(row => !row.heading) : null;
  const name = parent && BARE.test(found.label) ? `${parent.label} ${found.label.trim()}` : found.label.trim();
  return {label:`Go to ${name}`, spineIdx:found.spineIdx, blockIdx:typeof found.blockIdx === 'number' ? found.blockIdx : null, chapter:null, verse:null, verseEnd:null, chapterEnd:null, inText:false};
}

// Where a reference lands in its chapter's verse index (verses.mjs): the verse (or the first of the range) and the
// range to mark, as chapter offsets, or null when that verse is not in the text. `fromOffset`: the chapter's
// numbered entry starts there (its heading), so a chapter mark before it is not this chapter.
export function landing(index, go, fromBlock = null) {
  const verses = index?.verses ?? [];
  if (go.verse === null) {
    if (!go.inText) return null;
    const mark = index?.chapters?.find(row => row.chapter === go.chapter && (fromBlock === null || row.block >= fromBlock));
    return mark ? {start:mark.start, end:mark.start, block:mark.block} : null;
  }
  const inChapter = v => (fromBlock === null || v.block >= fromBlock) && (v.chapter === go.chapter || (v.chapter === null && !go.inText) || (v.chapter === null && go.chapter === 1));
  const first = verses.find(v => inChapter(v) && v.verse === go.verse);
  if (!first) return null;
  let last = first;
  if (go.verseEnd !== null) {
    const endChapter = go.chapterEnd ?? go.chapter;
    last = verses.find(v => v.start >= first.start && v.verse === go.verseEnd && (go.chapterEnd === null ? v.chapter === first.chapter : v.chapter === endChapter)) ?? first;
  }
  return {start:first.start, end:Math.max(last.end,last.numEnd), block:first.block};
}
