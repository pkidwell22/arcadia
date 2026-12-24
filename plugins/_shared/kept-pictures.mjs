// Pictures of the things in Artifacts, taken where one has been drawn on screen and kept by the app on this computer
// (app electron/item-pictures.ts), so that a list, a hover or a new Browser tab shows them at once instead of opening each
// thing again. One keeper for the window, shared by the plugins that draw them. Without the app's part (Hermes as it
// ships, the web view) nothing is kept and everything is drawn as before.
//
// A thing is {kind, id, headVersion, updatedAt}: another version is another picture. A kept picture is shown as it is when
// it is `done`: settled, and large enough for the place. Otherwise the place draws the thing itself and calls keep().
const SLOT = Symbol.for('hermes.keptPictures.v1');
const EARLY = 700, SETTLED = 2600, AGAIN = 1500, TRIES = 8;
const IN_MEMORY = 160, ASK = 40, OLD = 3600_000, DOUBT = 600_000;
const SPLIT = '\u0001';
// What can lie over a picture without taking the pointer, so that the pointer cannot find it.
const OVER = '.pm-peek[data-open],.chat-peek[data-open],[data-radix-popper-content-wrapper],[role=dialog],[role=menu],[role=tooltip]';
const docKind = kind => (kind === 'canvas' || kind === 'document' || kind === 'publication' ? 'doc' : kind);

export function createKeeper(win = globalThis) {
  const bridge = () => { const it = win.hermesPersonal?.itemPictures; return typeof it?.get === 'function' && typeof it.take === 'function' ? it : null };
  const memory = new Map(), asking = new Map(), versions = new Map(), checked = new Map(), checks = new Set();
  let owner = null, queue = [], chain = Promise.resolve(), listed = 0, relist = null, relisting = null;
  const split = key => { const [subject, version] = key.split(SPLIT); return {subject, version} };
  const remember = (key, picture) => { memory.delete(key); memory.set(key,picture); if (memory.size > IN_MEMORY) memory.delete(memory.keys().next().value) };
  const scheme = () => (win.document?.documentElement.classList.contains('dark') ? 'dark' : 'light');
  const ratio = () => win.devicePixelRatio || 1;

  function keyOf(item, from) {
    if (!bridge() || !item?.id || !from || !(item.headVersion || item.updatedAt)) return null;
    return [[from,docKind(item.kind),item.id].join('|'),[item.headVersion ?? '',item.updatedAt ?? '',item.look ?? '',scheme()].join('|')].join(SPLIT);
  }
  // Everything asked for in one turn goes in one request.
  function flush() {
    const jobs = queue; queue = [];
    for (let at = 0; at < jobs.length; at += ASK) {
      const part = jobs.slice(at,at + ASK);
      Promise.resolve().then(() => bridge().get(part.map(job => split(job.key)))).catch(() => []).then(found => part.forEach((job, i) => {
        asking.delete(job.key);
        // One taken while this was on its way is newer.
        if (!memory.get(job.key)) remember(job.key,found?.[i] ?? null);
        job.done(memory.get(job.key));
      }));
    }
  }
  function find(key) {
    if (!key || !bridge()) return Promise.resolve(null);
    if (memory.has(key)) { const it = memory.get(key); remember(key,it); return Promise.resolve(it) }
    if (!asking.has(key)) asking.set(key,new Promise(done => { if (!queue.length) queueMicrotask(flush); queue.push({key, done}) }));
    return asking.get(key);
  }
  const fits = (picture, box) => Boolean(picture?.settled && box?.width > 0 && picture.width >= box.width * ratio() * .9 && picture.height / picture.width >= box.height / box.width * .96);

  // Some things change without a new version (a site that fetches its data by itself). They say so when their picture is
  // an hour old, once an hour: onOld(fn), fn(item, at) → true when what it shows has changed since.
  async function old(item, picture) {
    const key = `${docKind(item.kind)}|${item.id}`, now = Date.now();
    if (!checks.size || now - picture.at < OLD || now - (checked.get(key) ?? 0) < OLD) return false;
    checked.set(key,now);
    for (const check of checks) { if (await Promise.resolve().then(() => check(item,picture.at)).catch(() => false)) return true }
    return false;
  }

  // In sight, whole, and with nothing over it.
  function standing(el) {
    const doc = win.document, box = el.getBoundingClientRect();
    const rect = {x:box.left + el.clientLeft, y:box.top + el.clientTop, width:el.clientWidth, height:el.clientHeight};
    const right = rect.x + rect.width, bottom = rect.y + rect.height;
    if (!el.isConnected || doc.hidden || rect.width < 16 || rect.height < 16 || rect.x < 0 || rect.y < 0 || right > win.innerWidth || bottom > win.innerHeight) return null;
    if (!el.checkVisibility?.({opacityProperty:true, visibilityProperty:true})) return null;
    for (const other of doc.querySelectorAll(OVER)) {
      if (other.contains(el)) continue;
      const it = other.getBoundingClientRect();
      if (it.right > rect.x && it.left < right && it.bottom > rect.y && it.top < bottom) return null;
    }
    // A preview never takes the pointer; for this one look it does, so that whatever is over it is found.
    const was = el.style.pointerEvents; el.style.pointerEvents = 'auto';
    try {
      for (const [across, down] of [[.5,.5],[.06,.08],[.94,.08],[.06,.92],[.94,.92]]) {
        const top = doc.elementFromPoint(rect.x + rect.width * across,rect.y + rect.height * down);
        if (!top || !(el.contains(top) || top.contains(el))) return null;
      }
    } finally { el.style.pointerEvents = was }
    return rect;
  }
  const same = (a, b) => Boolean(a && b) && ['x','y','width','height'].every(side => Math.abs(a[side] - b[side]) < .5);

  // el shows the thing, drawn. It is pictured soon, and again once it has had time to settle; kept(picture) is told of the
  // second. quick: it does not change once it is drawn, so the first is enough. Returns stop().
  function keep(key, el, kept = () => {}, quick = false) {
    if (!key || !el || !bridge()) return () => {};
    let over = false, tries = 0, timer = 0;
    const look = settled => {
      chain = chain.then(async () => {
        const rect = !over && standing(el);
        if (!rect) return null;
        const picture = await bridge().take({...split(key), rect, settled});
        // It moved, or something came over it, meanwhile: that is a picture of something else.
        if (picture && !same(rect,standing(el))) { memory.delete(key); await bridge().drop?.([split(key).subject]); return null }
        return picture;
      }).catch(() => null).then(picture => {
        if (picture) remember(key,picture);
        if (over) return;
        if (settled && picture?.settled) { kept(picture); return }
        if (settled && (tries += 1) > TRIES) return;
        timer = setTimeout(() => look(true),settled ? AGAIN : SETTLED - EARLY);
      });
    };
    timer = setTimeout(() => look(quick),EARLY);
    return () => { over = true; clearTimeout(timer) };
  }

  return {
    keyOf, find, fits, keep,
    // What is kept now, without waiting: undefined when it has not been asked for yet.
    peek:key => (key && bridge() ? memory.get(key) : null),
    // The kept picture where it can stand for the thing in a box of this size, else null.
    async ready(item, key, box) { const picture = await find(key); return fits(picture,box) && !(await old(item,picture)) ? picture : null },
    onOld(fn) { checks.add(fn); return () => checks.delete(fn) },
    // Lists say which version of everything is the current one, for a place that only knows a thing's name (the sidebar).
    // whole: a list of everything there is.
    note(items, from, whole = false) {
      if (from !== owner) { versions.clear(); owner = from; listed = 0 }
      for (const {kind, id, headVersion, updatedAt, filename, mime, subtype} of items ?? []) if (id) versions.set(`${docKind(kind)}|${id}`,{kind, id, headVersion, updatedAt, filename, mime, subtype});
      if (whole) listed = Date.now();
    },
    // Something may have been saved: the next one who asks for a version has the list read again first.
    doubt() { listed = 0 },
    onDoubt(fn) { relist = fn; return () => { if (relist === fn) relist = null } },
    async current(kind, id, from) {
      if (!bridge()) return null;
      if (relist && Date.now() - listed > DOUBT) await (relisting ??= Promise.resolve().then(relist).catch(() => {}).finally(() => { relisting = null }));
      return from === owner ? versions.get(`${docKind(kind)}|${id}`) ?? null : null;
    }
  };
}
export const keptPictures = globalThis[SLOT] ??= createKeeper();
