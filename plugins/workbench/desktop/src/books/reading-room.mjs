// A book takes the window: while one is on screen the app's sidebar is put away, with the app's own button (so it
// slides as it always does and the button brings it back), and it returns when the last book leaves the screen.
//   - It was closed already: nothing is touched, now or later.
//   - The reader opens it again beside a book: it stays, for that book, until the book is closed.
//   - The app quit while it was put away: it is brought back at the next start (recover).
// No sidebar button (another shell, a test): nothing happens.
export const HELD_KEY = 'books.sidebarHeld';
export const SLIDE = 380;      // the app's slide and a little more, ms
const button = doc => [...doc.querySelectorAll('[data-titlebar-cluster="left"] button[aria-label]')].find(el => /^(?:Hide|Show) sidebar\b/u.test(el.getAttribute('aria-label'))) ?? null;
const isOpen = el => /^Hide/u.test(el?.getAttribute('aria-label') ?? '');

export function createReadingRoom({doc = globalThis.document, storage = null, wait = 140, now = () => Date.now()} = {}) {
  const inside = new Set(), kept = new Set();
  let held = false, timer = 0, moving = 0, gone = false;
  const wasHeld = () => { try { return storage?.get?.(HELD_KEY,false) === true } catch { return false } };
  const hold = on => { held = on; try { storage?.set?.(HELD_KEY,on) } catch { /* only for the next start */ } };
  const press = el => { moving = now() + SLIDE; el.click() };
  return {
    // A book came on screen. True when the sidebar is on its way out (the text waits for its final width).
    enter(book) {
      clearTimeout(timer);
      inside.add(book);
      const el = button(doc);
      // Closed by the copy of the plugin before this one (a reload with a book open): this one brings it back.
      if (el && !isOpen(el) && !held && wasHeld()) held = true;
      if (!el || !isOpen(el)) return false;
      if (held) { hold(false); kept.add(book) }        // put away before, open now: the reader wants it here
      if (kept.has(book)) return false;
      hold(true); press(el);
      return true;
    },
    // It left the screen (another tab, another page, closed). Going from one book to another keeps the room.
    leave(book, {closed = false} = {}) {
      if (!inside.delete(book)) { if (closed) kept.delete(book); return }
      const open = isOpen(button(doc));
      if (held && open) { hold(false); kept.add(book) }
      if (closed) kept.delete(book);
      clearTimeout(timer);
      if (gone) return;
      timer = setTimeout(() => { if (inside.size || !held) return; const el = button(doc); hold(false); if (el && !isOpen(el)) press(el) },wait);
    },
    recover() {
      if (!wasHeld() || held) return undefined;
      const later = setTimeout(() => { if (held || inside.size) return; hold(false); const el = button(doc); if (el && !isOpen(el)) press(el) },2500);
      return () => clearTimeout(later);
    },
    // The plugin is going (a reload): the next copy takes over from what is stored.
    dispose() { gone = true; clearTimeout(timer) },
    // How long the window's width is still changing, ms.
    settling:() => Math.max(0,moving - now())
  };
}
let shared = null;
export const readingRoom = storage => (shared ??= createReadingRoom({storage}));
