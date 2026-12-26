// What a page of a folder site gets as `window.site`: the only way it reaches its own folder. The page's frame stays
// sealed (html-page.mjs: no network, no app, no storage); it hands its host one end of a private port, and asks through
// it (site-broker.mjs answers). Written as a function so it is checked as code, and put into the page as text.
//   site.text(path) json(path) blob(path) url(path)   a file of the folder; url() is remembered, blob() is not
//   site.style(path) run(path)                        a stylesheet or a script of the folder
//   site.state() save(data)                           one JSON document this site keeps
//   site.go(path) back()                              another page of the folder
//   site.ask(text) open(url)                          an unsent chat draft; an https link (both need a click)
//   site.books() cover(book, painting)            the Paintings site only: the books, and the painting one wears (a click)
//   site.live(key)                                 data of the owner's accounts, once allowed: {at, data}
//   site.audio.play(path, {title, at, image}) pause(path) seek(path, at) state(path) on(fn)
//                                                 a sound of the folder in Hermes's own player (play needs a click), which
//                                                 goes on when the page is left; `no_player` where there is none
//   site.onRefresh(fn)                             called when newer data has arrived; read the files again
//   site.page, site.search, site.hash, site.readOnly
// Relative images, media, stylesheets, scripts and links in the page's HTML work as written, and a form's submit event
// reaches the page (the form itself is never sent).
function siteScript(page) {
  const waiting = new Map(), urls = new Map(), channel = new MessageChannel(), port = channel.port1;
  let next = 0, rev = null, saving = Promise.resolve(), fresh = null, heard = null;
  // A draft (site-draft.mjs) says once whether it drew: an error, a file that is not there or an empty page is a step
  // that is not finished. What the host refuses in a draft (read_only) is not the page's mistake.
  const sheets = [];
  let broken = false;
  if (page.draft) {
    window.addEventListener('error',() => { broken = true });
    window.addEventListener('unhandledrejection',event => { if (event.reason?.code !== 'read_only') broken = true });
  }
  port.onmessage = ({data}) => {
    if (data?.audio) { if (heard) heard(data.audio); return }
    if (data?.refreshed) { urls.clear(); if (fresh) fresh(); return }
    const job = waiting.get(data?.id);
    if (!job) return;
    waiting.delete(data.id);
    if (data.ok) job.resolve(data.value);
    else job.reject(Object.assign(Error(data.message || 'Unavailable.'),{code:data.code}));
  };
  const call = (op, value) => new Promise((resolve, reject) => { next += 1; waiting.set(next,{resolve, reject}); port.postMessage({id:next, op, value}) });
  const relative = value => typeof value === 'string' && value !== '' && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value);
  const resolve = (value, from = page.path) => {
    const [path] = String(value).split(/[?#]/), out = path.startsWith('/') ? [] : from.split('/').slice(0,-1);
    for (const part of path.split('/')) { if (part === '..') out.pop(); else if (part && part !== '.') out.push(decodeURIComponent(part)) }
    return out.join('/');
  };
  const read = path => call('read',path);
  const text = async path => { const out = await read(path); return out.text ?? new TextDecoder().decode(out.bytes) };
  const blob = async path => { const out = await read(path); return new Blob([out.bytes ?? out.text],{type:out.mime}) };
  const url = path => {
    if (!urls.has(path)) { const made = blob(path).then(value => URL.createObjectURL(value)); urls.set(path,made); made.catch(() => urls.delete(path)) }
    return urls.get(path);
  };
  const style = async (path, before = null) => {
    let sheet = await text(path);
    const parts = [...new Set([...sheet.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map(hit => hit[2]).filter(relative))];
    for (const part of parts) { const made = await url(resolve(part,path)).catch(() => null); if (made) sheet = sheet.replaceAll(part,made) }
    const el = document.createElement('style');
    el.textContent = sheet;
    (before?.parentNode ?? document.head).insertBefore(el,before?.nextSibling ?? null);
  };
  const run = async (path, type = '') => {
    const el = document.createElement('script');
    if (type) el.type = type;
    if (page.nonce) el.nonce = page.nonce;
    el.textContent = `${await text(path)}\n//# sourceURL=${path}`;
    document.head.append(el);
  };
  window.site = Object.freeze({
    page:page.path, search:page.search, hash:page.hash, readOnly:page.readOnly, text, blob, url, style, run,
    json:async path => JSON.parse(await text(path)),
    state:async () => { const out = await call('state'); rev = out.rev; return out.data },
    save(data) {
      const task = saving.then(async () => { if (rev === null) rev = (await call('state')).rev; rev = (await call('save',{rev, data})).rev });
      saving = task.catch(() => {});
      return task;
    },
    books:() => call('books'), cover:(book, painting) => call('cover',{book, painting}),
    live:key => call('live',key),
    audio:Object.freeze({
      play:(path, {title, at, image} = {}) => call('audio',{do:'play', path, title, at, image}), pause:path => call('audio',{do:'pause', path}),
      seek:(path, at) => call('audio',{do:'seek', path, at}), state:path => call('audio',{do:'state', path}),
      on(fn) { heard = typeof fn === 'function' ? fn : null }
    }),
    onRefresh(fn) { fresh = typeof fn === 'function' ? fn : null; void call('listen',Boolean(fresh)).catch(() => {}) },
    go:path => call('go',path), back:() => call('back'), ask:value => call('ask',value), open:value => call('open',value)
  });
  const dress = el => {
    if (el.matches('img[src],video[src],audio[src],source[src]')) {
      const value = el.getAttribute('src');
      if (relative(value)) url(resolve(value)).then(made => { if (el.getAttribute('src') === value) el.src = made },() => {});
    } else if (el.matches('link[rel~=stylesheet][href]') && relative(el.getAttribute('href'))) sheets.push(style(resolve(el.getAttribute('href')),el).catch(() => { broken = true }));
  };
  const all = 'img[src],video[src],audio[src],source[src],link[rel~=stylesheet][href]';
  new MutationObserver(rows => {
    for (const row of rows) {
      if (row.type === 'attributes') dress(row.target);
      else for (const node of row.addedNodes) if (node.nodeType === 1) { dress(node); node.querySelectorAll(all).forEach(dress) }
    }
  }).observe(document,{subtree:true, childList:true, attributes:true, attributeFilter:['src']});
  document.addEventListener('DOMContentLoaded',async () => {
    for (const el of document.querySelectorAll('script[src]')) if (relative(el.getAttribute('src'))) await run(resolve(el.getAttribute('src')),el.type).catch(() => { broken = true });
    if (page.draft) void Promise.all(sheets).then(() => setTimeout(() => {
      const empty = !document.body?.innerText.trim() && !document.body?.querySelector('img,svg,canvas,video');
      parent.postMessage({hermesDraft:broken || empty ? 'broken' : 'ready'},'*');
    },250));
    if (page.hash && !page.kept) document.getElementById(page.hash.slice(1))?.scrollIntoView();
  });
  document.addEventListener('click',event => {
    const link = event.target.closest?.('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0) return;
    const href = link.getAttribute('href');
    if (relative(href)) { event.preventDefault(); const tail = /[?#].*$/.exec(href)?.[0] ?? ''; void call('go',resolve(href) + tail).catch(() => {}) }
    else if (/^https:\/\//i.test(href)) { event.preventDefault(); void call('open',href).catch(() => {}) }
  });
  // The sealed frame sends no form anywhere, and so never tells the page either. The page still hears its own submit.
  document.addEventListener('click',event => {
    const button = event.target.closest?.('button,input[type=submit],input[type=image]'), form = button?.form;
    if (!form || button.disabled || event.defaultPrevented || !['submit','image'].includes(button.type)) return;
    event.preventDefault();
    if (form.noValidate || button.formNoValidate || form.reportValidity()) form.dispatchEvent(new SubmitEvent('submit',{bubbles:true, cancelable:true, submitter:button}));
  });
  window.parent.postMessage({hermesSite:1},'*',[channel.port2]);
}

// The <script> for one page of a site. page: {path, search, hash, readOnly}, and kept: the hash is where the page was, its
// scroll place is given besides; draft: it is a draft and tells its host how it went. JSON in a script must not be able to end it.
export const siteTag = page => `<script>(${siteScript.toString()})(${JSON.stringify(page).replace(/</g,'\\u003c')})</script>`;
