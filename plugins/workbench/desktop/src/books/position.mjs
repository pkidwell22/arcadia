// Saving the reading position (CONTRACT.md 7.7). The reader tells the saver where it is; the saver writes to the
// backend only when the place differs from the one last saved, about 1.5 s after scrolling settles (`later`), at
// once on a chapter change or when the reader is hidden or left (`flush`), and never blocks reading: a failed
// write is kept and retried quietly with a growing delay. At unload, when a request may not finish, the pending
// place is also stashed synchronously in plugin storage; the next opening of that book sends it (`takeStash`).
// Plugin storage is this device's, shared by every connection, so the stash holds one slot per owner (connection
// and profile, `ownerKey`): a place kept for one gateway is only ever taken, and sent, on that gateway.
import { ownerKey } from '../api.mjs';

export const SETTLE_MS = 1500;
export const RETRY_MS = [4000, 15000, 60000];
export const STASH_KEY = 'books.position.pending';
// A stash written before it had slots could only have come from the local default owner.
const LEGACY_OWNER = ownerKey({connectionId:'local', profile:'default'});

// {owner → {bookId, spineIdx, offset, atEnd, at}} from storage (throws when storage does).
function readSlots(storage) {
  const raw = storage?.get?.(STASH_KEY,null);
  if (!raw || typeof raw !== 'object') return {};
  if (typeof raw.bookId === 'string') return {[LEGACY_OWNER]:raw};
  return raw.byOwner && typeof raw.byOwner === 'object' ? {...raw.byOwner} : {};
}
const writeSlots = (storage, slots) => storage.set(STASH_KEY,Object.keys(slots).length ? {byOwner:slots} : null);

// Answers a retry cannot change: the request itself, the book, the store or the owner. Anything else (busy, a
// connection that dropped) is tried again after RETRY_MS[0], [1], [2], then left until the next change.
const FINAL = new Set(['invalid_input','unavailable','read_only','owner_changed','unsupported_owner','missing_backend']);
const same = (a, b) => Boolean(a && b) && a.spineIdx === b.spineIdx && a.offset === b.offset && Boolean(a.atEnd) === Boolean(b.atEnd);
const valid = place => place && Number.isSafeInteger(place.spineIdx) && place.spineIdx >= 0 && Number.isSafeInteger(place.offset) && place.offset >= 0;

// send(place) → Promise (resolves when stored; a rejection with a FINAL code stops retrying until the next change).
// owner: ownerKey() of the connection and profile this reader reads from (its stash slot).
export function createPositionSaver({send, storage = null, bookId, owner = LEGACY_OWNER, settle = SETTLE_MS, retry = RETRY_MS, timers = globalThis, now = () => Date.now() / 1000}) {
  let saved = null, pending = null, read = null, timer = null, retryTimer = null, attempt = 0, flight = null, stopped = false;
  // A failed transport may have committed before losing its reply. Until a
  // later write succeeds, saved is historical and cannot suppress a final flush.
  let uncertain = false;
  const clear = () => { if (timer) { timers.clearTimeout(timer); timer = null } };
  const clearRetry = () => { if (retryTimer) { timers.clearTimeout(retryTimer); retryTimer = null } };
  function want(place) {
    if (!valid(place)) return false;
    const clean = {spineIdx:place.spineIdx, offset:place.offset, atEnd:Boolean(place.atEnd)};
    // Returning to the old saved place must undo the write still on its way.
    if (flight ? same(clean,flight) : !uncertain && same(clean,saved)) { pending = null; return false }
    pending = clean;
    return true;
  }
  async function write(final = false) {
    clear(); clearRetry();
    if ((stopped && !final) || !pending || flight) return;
    const place = pending;
    flight = place; pending = null;
    let ok = false;
    try {
      await send(place);
      saved = place; uncertain = false; attempt = 0; ok = true;
      dropStash(place);
    } catch (problem) {
      if (!FINAL.has(problem?.code)) uncertain = true;
      if (stopped && FINAL.has(problem?.code)) {
        pending = null;
        return;
      }
      if (!stopped) {
        if (!pending) pending = place;      // a newer place, if any, wins
        if (!FINAL.has(problem?.code) && attempt < retry.length) retryTimer = timers.setTimeout(() => void write(),retry[attempt++]);
      }
    } finally {
      flight = null;
    }
    // A tab's last flush can be waiting behind a write. Finish that last
    // request even after dispose, without starting a new retry timer.
    // A lost answer can mean the first position reached storage. Sending
    // the return trip is necessary even when it matches our last receipt.
    if (pending && (ok || stopped)) void write(stopped);
  }
  function dropStash(place) {
    try {
      const slots = readSlots(storage), stash = slots[owner];
      if (stash?.bookId === bookId && same(stash,place)) { delete slots[owner]; writeSlots(storage,slots) }
    } catch { /* storage unavailable */ }
  }
  return {
    // Where the reader already is when it opens (the stored place, or the start): nothing is written for it.
    known(place) { if (valid(place)) saved = {spineIdx:place.spineIdx, offset:place.offset, atEnd:Boolean(place.atEnd)} },
    // Scrolling: ask where the reader is once it has been still for `settle` ms.
    later(where) { if (stopped) return; read = where; clear(); timer = timers.setTimeout(() => { timer = null; if (want(read?.())) void write() },settle) },
    // A chapter change, the reader hidden or left: now, at the place given (null: only what is still pending).
    flush(place) { if (stopped) return; clear(); if (want(place)) void write(); else if (pending) void write() },
    // Unload: the request may not finish, so the place is also kept where the next opening finds it.
    stash(place) {
      clear();
      want(place);
      const keep = pending ?? flight;      // not yet confirmed by the backend, whether sent or not
      if (!keep) return;
      try { if (storage?.set) writeSlots(storage,{...readSlots(storage), [owner]:{bookId, ...keep, at:now()}}) } catch { /* storage unavailable */ }
      if (pending) void write();
    },
    pending:() => pending, saved:() => saved,
    dispose() { stopped = true; clear(); clearRetry() }
  };
}

// The stashed place for this book on this owner, if it is newer than the one the backend has; it is removed
// either way. Another owner's slot is never read here and stays for that owner.
export function takeStash(storage, bookId, storedAt, owner = LEGACY_OWNER) {
  let slots = null;
  try { slots = readSlots(storage) } catch { return null }
  const stash = slots[owner];
  if (!stash || stash.bookId !== bookId) return null;
  delete slots[owner];
  try { writeSlots(storage,slots) } catch { /* storage unavailable */ }
  return valid(stash) && typeof stash.at === 'number' && stash.at > (storedAt ?? 0) ? {spineIdx:stash.spineIdx, offset:stash.offset, atEnd:Boolean(stash.atEnd)} : null;
}

// "Chapter 7 of 31 · 42%": the fraction of the book's text before the first leaf on screen (as the backend counts it).
export function fractionOf(book, place) {
  if (!book || !place) return null;
  if (place.atEnd) return 1;
  const chapter = book.spine?.[place.spineIdx], total = book.textChars;
  if (!chapter || !(total > 0)) return 0;
  return Math.min(1,Math.max(0,(chapter.startChar + place.offset) / total));
}
export function progressText(fraction) {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction <= 0) return 'Not started';
  if (fraction >= 0.995) return 'Finished';
  return `${Math.max(1,Math.min(99,Math.round(fraction * 100)))}%`;
}
