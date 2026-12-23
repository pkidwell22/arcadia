// Chapter parts as the reader fetches them, kept for a while so turning a page into the next or previous chapter
// draws at once: the neighbours of the chapter being read are asked for ahead of time (a book of 1,365 small spine
// items turns through them quickly), and a part already here is never asked for again. Keyed by the owner
// (connection, profile and its epoch), the book, the chapter and the part; the oldest go first past LIMIT. An
// owner change empties it at once, so one gateway's chapters are never drawn for another.
const cache = new Map(), watched = new WeakSet();
export const LIMIT = 60;

const keyOf = (api, bookId, spineIdx, part) => {
  if (!watched.has(api) && api.onOwnerChange) { watched.add(api); api.onOwnerChange(() => cache.clear()) }
  return `${api.cacheKey?.() ?? api.epoch?.() ?? 0}/${bookId}/${spineIdx}/${part}`;
};
// The part, from the cache or the backend (a failure is not kept, so it is asked for again next time).
export function partOf(api, bookId, spineIdx, part) {
  const key = keyOf(api,bookId,spineIdx,part);
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key,hit); return hit.job }
  const entry = {value:null, job:null};
  entry.job = api.get(`/books/${bookId}/spine/${spineIdx}/parts/${part}`).then(out => { entry.value = out; return out });
  entry.job.catch(() => { if (cache.get(key) === entry) cache.delete(key) });
  cache.set(key,entry);
  while (cache.size > LIMIT) cache.delete(cache.keys().next().value);
  return entry.job;
}
// The part if it is already here (to draw a chapter in the same frame), else null.
export const partNow = (api, bookId, spineIdx, part) => cache.get(keyOf(api,bookId,spineIdx,part))?.value ?? null;
// Every part of a chapter, one after another, quietly (a failure is left for when the chapter is opened).
export async function prefetch(api, book, spineIdx) {
  const item = book?.spine?.[spineIdx];
  if (!item?.available) return;
  for (let k = 0; k < Math.max(1,item.parts?.length ?? 1); k++) {
    try { await partOf(api,book.id,spineIdx,k) } catch { return }
  }
}
export const forget = () => cache.clear();
