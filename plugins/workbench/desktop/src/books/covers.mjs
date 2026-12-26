// Painted covers for the bookcase. The pictures are the user's own catalogue of public-domain paintings, copied
// into this plugin's data folder (`covers-v1/`: `index.json` and one small `<id>.webp` each). Without those, the ones of
// Arcadia's collection, asked of the backend (`coversFrom`). None come with this plugin. This file is plain logic (no React), so its tests run under node. Nothing here reaches the network, and a missing folder only means a book shows
// its own cover (or a typographic one). Which painting a book wears is one plugin preference, `books.covers`.

export const COVERS_DIR = 'covers-v1';
export const COVERS_KEY = 'books.covers';
// A book's own cover, kept as a choice beside the paintings.
export const OWN = 'own';
// Fired on window when the choices change, so every open view of them (the bookcase, the Paintings site) follows.
export const COVERS_EVENT = 'hermes-book-covers';
const ID = /^[a-z0-9][a-z0-9-]{0,119}$/, BOOK = /^bk_[0-9a-f]{32}$/;
const unit = value => (typeof value === 'number' && value >= 0 && value <= 1 ? value : .5);

// The index as stored: anything malformed is dropped rather than trusted.
export function cleanIndex(raw) {
  const works = Array.isArray(raw?.works) ? raw.works : [];
  const seen = new Set(), out = [];
  for (const work of works) {
    if (!work || typeof work.id !== 'string' || !ID.test(work.id) || seen.has(work.id)) continue;
    seen.add(work.id);
    out.push({id:work.id, title:String(work.title ?? '').slice(0,200), artist:String(work.artist ?? '').slice(0,120),
      x:unit(work.x), y:unit(work.y), text:String(work.text ?? '').toLowerCase().slice(0,1200)});
  }
  return out;
}

// A few well-known books get a hand-picked painting; `also` adds words to look for in the catalogue.
const SEEDS = [
  {when:/moby[- ]?dick/, id:'aivazovsky-the-ninth-wave', also:'sea storm ship wave whale ocean sailor'},
  {when:/gawain.*(retold|modern prose)|weston.*gawain/, id:'friedrich-winter-landscape-church', also:'winter snow knight forest'},
  {when:/gawain|green knight/, id:'durer-knight-death-and-the-devil', also:'knight armour horse forest'},
  {when:/septuagint/, id:'antonello-st-jerome-in-his-study', also:'jerome scholar study prophet scribe'},
  {when:/\bbible\b|king james|new testament|old testament/, id:'friedrich-cross-in-the-mountains', also:'christ cross crucifixion resurrection prophet'},
  {when:/odyssey|iliad|\bhomer\b/, id:'ingres-the-apotheosis-of-homer', also:'homer ulysses greek voyage mythology'},
  {when:/divine comedy|inferno|purgatorio|paradiso|\bdante\b/, id:'delacroix-the-barque-of-dante', also:'dante hell charon underworld'},
  {when:/paradise lost|\bmilton\b/, id:'cabanel-the-fallen-angel', also:'angel eden satan expulsion'},
  {when:/republic|\bplato\b|socrates|aristotle/, id:'raphael-the-school-of-athens', also:'athens philosopher socrates greek'},
  {when:/quixote|cervantes/, id:'ruisdael-windmill-at-wijk-bij-duurstede', also:'windmill knight spain horse'},
  {when:/frankenstein/, id:'friedrich-the-sea-of-ice', also:'ice arctic storm sublime'},
  {when:/meditations|marcus aurelius/, id:'rembrandt-philosopher-in-meditation', also:'philosopher meditation solitude roman'},
  {when:/beowulf/, id:'uccello-saint-george-and-the-dragon', also:'dragon monster warrior hero'},
  {when:/walden|thoreau/, id:'martin-in-the-housatonic-valley', also:'lake pond woods forest solitude'},
  {when:/secret garden/, id:'sargent-carnation-lily-lily-rose', also:'garden flowers children lilies roses'},
  {when:/\balice\b.*(wonderland|adventures|looking)/, id:'monet-woman-with-a-parasol', also:'meadow garden summer'},
  {when:/pride and prejudice|jane austen/, id:'fragonard-young-girl-reading', also:'reading young woman letter book'},
  {when:/dracula|stoker/, id:'friedrich-abbey-in-the-oakwood', also:'abbey ruin graveyard night'}
];
const STOP = new Set(['the','and','for','with','from','into','that','this','their','your','book','books','volume','edition','version','updated','complete','works',
  'english','modern','prose','retold','translated','translation','introduction','notes','anonymous','unknown','sir','saint','new','old']);
const words = text => String(text ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g,' ').split(/\s+/).filter(word => word.length > 3 && !STOP.has(word));
const about = book => `${book?.title ?? ''} ${Array.isArray(book?.authors) ? book.authors.join(' ') : ''}`.toLowerCase();

// The paintings that suit a book, best first: the hand pick, then the catalogue ranked by how many of the
// book's words (and the pick's extra words) a painting's title, subjects and description hold. A weak, single
// stray word is not a match, so an unknown book gets nothing rather than a random picture.
export function suggestCovers(book, works, limit = 4) {
  if (!Array.isArray(works) || !works.length) return [];
  const text = about(book), seed = SEEDS.find(entry => entry.when.test(text));
  const terms = [...new Set([...words(text),...(seed ? seed.also.split(' ') : [])])];
  const scored = [];
  for (const work of works) {
    const title = work.title.toLowerCase();
    let score = 0;
    for (const term of terms) { if (title.includes(term)) score += 3; else if (work.text.includes(term)) score += 1 }
    if (score >= 2) scored.push({id:work.id, score});
  }
  scored.sort((a,b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  const known = new Set(works.map(work => work.id)), out = seed && known.has(seed.id) ? [seed.id] : [];
  for (const entry of scored) { if (out.length >= limit) break; if (!out.includes(entry.id)) out.push(entry.id) }
  return out.slice(0,limit);
}

export function cleanChosen(raw) {
  const out = {};
  if (raw && typeof raw === 'object') for (const [book,id] of Object.entries(raw)) if (BOOK.test(book) && typeof id === 'string' && (id === OWN || ID.test(id))) out[book] = id;
  return out;
}
export function readChosen(storage) { try { return cleanChosen(storage?.get?.(COVERS_KEY,null)) } catch { return {} } }
export function writeChosen(storage, chosen) {
  const clean = cleanChosen(chosen);
  try { storage?.set?.(COVERS_KEY,clean) } catch { /* lasts this session */ }
  try { globalThis.dispatchEvent?.(new Event(COVERS_EVENT)) } catch { /* no window (tests) */ }
  return clean;
}
// Paintings for a search box: every word must appear in the title, artist or subject text.
export function searchCovers(works, query, limit = 60) {
  const terms = String(query ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g,' ').split(/\s+/).filter(Boolean);
  const out = [];
  for (const work of works ?? []) {
    const hay = `${work.title} ${work.artist} ${work.text}`.toLowerCase().normalize('NFKD');
    if (terms.every(term => hay.includes(term))) { out.push(work); if (out.length >= limit) break }
  }
  return out;
}

// What a book wears: {kind:'painting', work} | {kind:'own'} | {kind:'type'}. A choice that names a painting no
// longer in the catalogue falls back to the suggestion, never to a broken picture.
export function coverFor(book, byId, chosen, suggested) {
  const pick = chosen?.[book.id];
  if (pick === OWN && book.coverBlob) return {kind:'own'};
  if (pick && pick !== OWN && byId.has(pick)) return {kind:'painting', work:byId.get(pick)};
  const first = suggested?.find(id => byId.has(id));
  if (first) return {kind:'painting', work:byId.get(first)};
  return book.coverBlob ? {kind:'own'} : {kind:'type'};
}
// The other covers offered for a book: its suggestions and its own cover, without the one it wears.
export function otherCovers(book, byId, cover, suggested, limit = 3) {
  const out = [];
  for (const id of suggested ?? []) if (byId.has(id) && !(cover.kind === 'painting' && cover.work.id === id)) out.push({kind:'painting', work:byId.get(id)});
  if (book.coverBlob && cover.kind !== 'own') out.push({kind:'own'});
  return out.slice(0,limit);
}
export const focalPosition = work => `${Math.round(unit(work?.x) * 100)}% ${Math.round(unit(work?.y) * 100)}%`;

let backend = null;
export const coversFrom = api => { backend = api };
const unseen = () => null;

// The catalogue index, read once per plugin files handle. `works` is [] while loading and when there is none.
const indexes = new WeakMap();
export function loadIndex(files) {
  if (!files?.readText) return Promise.resolve([]);
  if (!indexes.has(files)) indexes.set(files,Promise.resolve().then(() => files.readText('data',`${COVERS_DIR}/index.json`))
    .then(result => (result?.ok ? result.text : null),unseen).then(text => text ?? backend?.get('/books/covers/index').then(out => out.text,unseen))
    .then(text => (text ? cleanIndex(JSON.parse(text)) : [])).catch(() => []));
  return indexes.get(files);
}
// Painting pictures as data: URLs, a few reads at a time, remembered up to a byte budget.
const stores = new WeakMap(), IMAGE = /^data:image\/(webp|jpeg|png);base64,/;
export function paintingStore(files) {
  if (stores.has(files)) return stores.get(files);
  const cache = new Map(), queue = [];
  let active = 0, bytes = 0;
  const pump = () => {
    while (active < 4 && queue.length) {
      const job = queue.shift();
      active += 1;
      Promise.resolve().then(() => files.readDataUrl('data',`${COVERS_DIR}/${job.id}.webp`))
        .then(result => (result?.ok ? result.url : null),unseen).then(url => url ?? backend?.get(`/books/covers/${job.id}`).then(out => out.url,unseen))
        .then(url => (IMAGE.test(url ?? '') ? url : null))
        .then(url => {
          if (!url) cache.delete(job.id);
          else { bytes += url.length; for (const [id,entry] of cache) { if (bytes <= 48 * 1024 * 1024) break; if (entry.size && id !== job.id) { bytes -= entry.size; cache.delete(id) } } job.entry.size = url.length }
          job.resolve(url);
        }).finally(() => { active -= 1; pump() });
    }
  };
  const read = id => {
    if (!ID.test(String(id)) || !files?.readDataUrl) return Promise.resolve(null);
    let entry = cache.get(id);
    if (entry) { cache.delete(id); cache.set(id,entry); return entry.ready }
    entry = {size:0};
    entry.ready = new Promise(resolve => queue.push({id, entry, resolve}));
    cache.set(id,entry);
    pump();
    return entry.ready;
  };
  stores.set(files,read);
  return read;
}
