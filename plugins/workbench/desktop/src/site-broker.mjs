// The host side of a folder site: answers one page's `window.site` calls (site-script.mjs) for one artifact, through
// the plugin's own backend door. The page names a path inside its folder and nothing else; which folder that is, the
// backend decides from the file (CONTRACT.md section 10). No React here, so the tests drive it directly.
export const SITE_HOME = 'index.html';
const MAX_ACTIVE = 8, MAX_ASK = 20_000;
const refuse = (code, message) => Object.assign(Error(message),{code});

// 'rooms/snow.html?at=3#top' → {path, search, hash}, or null when it is not a page of the folder.
export function pageOf(value) {
  const match = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(String(value ?? ''));
  const path = match?.[1] || SITE_HOME;
  if (!match || path.length > 1024 || !/\.html?$/i.test(path) || path.split('/').some(part => !part || part.startsWith('.'))) return null;
  return {path, search:match[2] ?? '', hash:match[3] ?? ''};
}

// The colour a page says it is (<meta name="theme-color" content="#…">), so its frame is that colour before it draws.
export function pageColor(text) {
  const tag = /<meta\b[^>]*\bname=["']?theme-color["']?[^>]*>/i.exec(String(text ?? '').slice(0,20_000))?.[0];
  return /\bcontent=["']?(#[0-9a-f]{3,8})\b/i.exec(tag ?? '')?.[1] ?? null;
}

// Where a link of a site that reads accounts may go without asking first: the owner's own mail and calendar. An address can carry data out.
const OWN = new Set(['mail.google.com','calendar.google.com']);
export function ownPlace(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.port && (OWN.has(url.hostname) || url.hostname === 'www.google.com' && url.pathname === '/calendar/event') } catch { return false }
}

function bytesOf(data) {
  const binary = atob(data), out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out.buffer;
}

// drive: drive-api.mjs. actions: {go(page), back(), ask(text) → boolean, open(url)}; without them the page only reads.
// actions.audio: site-audio.mjs, the one player of the app.
// active(): whether the person has just clicked (ask and open leave the page, so a page cannot do them by itself).
export function createSiteBroker({drive, fileId, actions = null, active = () => globalThis.navigator?.userActivation?.isActive !== false}) {
  const queue = [];
  let running = 0, closed = false, port = null, listens = false, deaf = null;
  const act = (name, value) => {
    if (!actions?.[name]) throw refuse('read_only','Not available here.');
    return actions[name](value);
  };
  const ops = {
    async read(path) {
      const out = await drive.siteRead(fileId,path);
      return typeof out?.text === 'string' ? {mime:out.mime, text:out.text} : {mime:out.mime, bytes:bytesOf(out.data)};
    },
    listen(value) { listens = value === true; return null },   // the page takes newer data by itself
    // Data of the owner's accounts. Whether it is allowed, the backend decides; a card or another reader never gets any.
    async live(key) {
      if (!actions?.live) throw refuse(actions ? 'unavailable' : 'read_only','Not available here.');
      return drive.siteLiveRead(fileId,String(key ?? ''));
    },
    // The books and the painting each one wears on the bookcase. The host gives these actions to one site (site-view.mjs).
    async books() { return act('books') },
    async cover(value) {
      const {book, painting} = value ?? {};
      if (![book, painting].every(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(id))) throw refuse('invalid_input','A book and a painting are required.');
      if (!actions?.cover) throw refuse('read_only','Not available here.');
      if (!active()) throw refuse('no_click','Only from a click.');
      await act('cover',{book, painting});
      return null;
    },
    // A sound of this site's folder. Only starting one needs a click.
    async audio(value) {
      if (!actions?.audio) throw refuse('read_only','Not available here.');
      if (value?.do === 'play' && !active()) throw refuse('no_click','Only from a click.');
      return actions.audio.do(value);
    },
    state:() => drive.siteState(fileId),
    save(value) {
      if (!actions) throw refuse('read_only','Not available here.');
      return drive.siteSave(fileId,value?.rev,value?.data ?? null);
    },
    go(value) { const page = pageOf(value); if (!page) throw refuse('invalid_input','Not a page of this site.'); act('go',page); return null },
    back() { act('back'); return null },
    async ask(value) {
      const text = String(value ?? '').trim();
      if (!text || text.length > MAX_ASK) throw refuse('invalid_input','A question is required.');
      if (!active()) throw refuse('no_click','Only from a click.');
      return Boolean(await act('ask',text));
    },
    open(value) {
      let url = null;
      try { url = new URL(String(value)) } catch { /* not a link */ }
      if (url?.protocol !== 'https:' || url.username || url.password) throw refuse('invalid_input','Only https links.');
      if (!active()) throw refuse('no_click','Only from a click.');
      act('open',url.href);
      return null;
    }
  };
  const pump = () => {
    while (running < MAX_ACTIVE && queue.length) {
      const job = queue.shift();
      running += 1;
      Promise.resolve().then(() => ops[job.op](job.value)).then(
        value => { if (!closed) port.postMessage({id:job.id, ok:true, value},value?.bytes ? [value.bytes] : []) },
        problem => { if (!closed) port.postMessage({id:job.id, ok:false, code:String(problem?.code ?? 'unavailable'), message:String(problem?.message ?? 'Unavailable.')}) }
      ).finally(() => { running -= 1; if (!closed) pump() });
    }
  };
  return {
    // Take the port a page offers. Once: a frame that later shows another document gets nothing.
    connect(offered) {
      if (port || closed || !offered) return false;
      port = offered;
      deaf = actions?.audio?.listen(audio => { if (!closed) port.postMessage({audio}) }) ?? null;
      port.onmessage = ({data}) => {
        if (!Number.isSafeInteger(data?.id) || !Object.hasOwn(ops,data.op)) return;
        queue.push({id:data.id, op:data.op, value:data.value});
        pump();
      };
      return true;
    },
    // Newer data is there. False when the page did not ask to hear of it: it has to be opened again to show it.
    refreshed() { if (!listens || closed) return false; port.postMessage({refreshed:1}); return true },
    close() { closed = true; queue.length = 0; deaf?.(); actions?.audio?.close(); port?.close?.(); }
  };
}

// Answer the page in `frame()` (an iframe element) until the returned function is called. Its `refreshed` tells the page.
export function serveSite(frame, options) {
  const broker = createSiteBroker(options);
  const hear = event => {
    if (event.data?.hermesSite === 1 && event.source && event.source === frame()?.contentWindow) broker.connect(event.ports?.[0]);
  };
  window.addEventListener('message',hear);
  return Object.assign(() => { window.removeEventListener('message',hear); broker.close() },{refreshed:broker.refreshed});
}
