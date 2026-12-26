// Which draft of a site is shown, waits or loads (site-draft.mjs draws them). No React here, so the tests import it directly.
export const NOT_SAVED = "This is a draft, so that wasn't saved.";
const SLOW = 8000, LINGER = 500;      // a draft that has not drawn by then is left; how long the last one covers the reload of a published page

// The address part a page says it is at, as far as it is believed.
export const readAddress = value => (typeof value === 'string' && /^#[^\s<>"'`]{0,200}$/.test(value) ? value : '');

// What is on screen, without React: which draft is shown, which one waits, which one loads. `changed` is called after each change.
//   start() → {path, search, hash, y}: where the published page is. inUse(): whether the person is working in that page.
export function createDrafts({read, start, inUse, changed, later = (fn, ms) => setTimeout(fn,ms), cancel = id => clearTimeout(id)}) {
  let known = false, stamp = null, count = 0, slow = 0, lingering = 0, going = null;      // going: a page that was asked for, until it shows
  const now = {shown:null, waiting:null, next:null, gone:null, left:false, before:false, refused:false};
  const set = more => { Object.assign(now,more); changed() };
  const stopNext = () => { cancel(slow); now.next = null };
  // page: {path, search, hash, y, kept, trail}. Only the latest one asked for is ever shown. One that could not be read, or was
  // never drawn, is not taken as seen: the next look tries it again (was: what had been seen before it).
  async function load(page, was = stamp) {
    const mine = count += 1;
    stopNext();
    const again = () => { if (mine === count) stamp = was };
    const out = await read(page.path).catch(() => null);
    if (mine !== count || stamp === null) return;
    if (typeof out?.text !== 'string') { again(); return }
    if (!out.text.trim()) return;
    slow = later(() => { again(); settled(mine,false) },SLOW);
    set({next:{...page, key:mine, text:out.text}});
  }
  function reveal(layer) { cancel(slow); going = null; set({shown:layer, waiting:null, next:null, left:false, refused:false}) }
  function settled(key, good) {
    if (now.next?.key !== key) return;
    cancel(slow);
    if (!good) { going = null; set({next:null}) }
    else if (now.left || !now.shown && inUse()) set({waiting:now.next, next:null});
    else reveal(now.next);
  }
  function drop(linger = false) {
    cancel(slow); cancel(lingering);
    count += 1; going = null;
    if (linger && now.shown && !now.before) lingering = later(() => set({gone:null}),LINGER);
    set({gone:linger && !now.before ? now.shown : null, shown:null, waiting:null, next:null, left:false, before:false, refused:false});
  }
  const here = () => { const at = now.shown ?? now.waiting; return at && {...at, kept:true} };
  return {
    now,
    // An answer of the backend. The first one is only remembered: a draft left over from another day is not shown by itself.
    // stamp false: a step is half done and nothing can be told, so what is shown stays.
    take(answer) {
      if (answer?.stamp === false) { known = true; return }
      const next = typeof answer?.stamp === 'string' ? answer.stamp : null, was = stamp;
      stamp = next;
      if (!known) { known = true; return }
      if (next === was) return;
      if (next === null) { if (here() || now.next) drop(); return }
      const at = going ?? here() ?? start();
      void load({path:at.path, search:at.search, hash:at.hash, y:at.y, kept:at.kept ?? true, trail:at.trail ?? []},was);
    },
    published(answer) { known = true; stamp = typeof answer?.stamp === 'string' ? answer.stamp : null; drop(true) },
    forget() { known = false; stamp = null; drop() },
    drop, settled,
    show() { if (now.waiting) reveal(now.waiting) },
    leave() { if (now.shown) set({waiting:now.shown, shown:null, left:true, before:false, refused:false}) },
    hold(on) { if (now.before !== on && (now.shown || !on)) set({before:on}) },
    refused() { if (now.shown && !now.refused) set({refused:true}) },
    go(page) { const at = now.shown; if (at) void load(going = {...page, y:0, kept:false, trail:[...at.trail,{path:at.path, search:at.search, hash:at.hash, y:at.y}].slice(-50)}) },
    back() { const at = now.shown, page = at?.trail.at(-1); if (page) void load(going = {...page, kept:true, trail:at.trail.slice(0,-1)}) },
    // Oldest first, and never put in another order: moving a frame in the page loads it again.
    layers:() => [now.gone,now.shown,now.waiting,now.next].filter(Boolean).sort((a, b) => a.key - b.key),
    stop() { cancel(slow); cancel(lingering) }
  };
}
