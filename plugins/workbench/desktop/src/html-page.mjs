// An HTML file in Artifacts, shown as the page it is instead of its source (drive-file.mjs).
// The page runs in a frame with an opaque origin (sandbox: scripts only, so no access to the app, its storage or
// its cookies, no popups, no top navigation, no forms) and under a policy that allows no network at all: only
// what the file carries inline or as data: URLs. A page that needs the network shows without those parts.
export const PAGE_SANDBOX = 'allow-scripts';
export const PAGE_POLICY = "default-src 'none'; img-src data: blob:; media-src data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
const tagOf = policy => `<meta http-equiv="Content-Security-Policy" content="${policy}">`;

// Name or type says HTML. Asked before the stored subtype, which files this as code.
export function isHtmlFile(file) {
  const mime = String(file?.mime ?? '').toLowerCase().split(';')[0].trim();
  const name = String(file?.filename ?? file?.title ?? '').toLowerCase();
  return mime === 'text/html' || mime === 'application/xhtml+xml' || /\.(html?|xhtml)$/.test(name);
}

// The file's text with the policy placed before anything of the page's own can load or run: straight after the
// opening <head>, else after <html>, else after the doctype, else first. Comments are skipped over, so a commented
// out <head> is not taken for the real one. A policy the page itself declares can only narrow this one.
// `extra` goes straight after the policy (site-script.mjs), so it runs under it and before anything of the page's.
export function pageDocument(text, extra = '') {
  const source = String(text ?? '');
  const lead = /^(?:\s|<!--[\s\S]*?-->)*/.exec(source)[0].length;
  const rest = source.slice(lead);
  const opening = /^(?:<!doctype[^>]*>(?:\s|<!--[\s\S]*?-->)*)?(?:<html(?:\s[^>]*)?>(?:\s|<!--[\s\S]*?-->)*)?(?:<head(?:\s[^>]*)?>)?/i.exec(rest)[0].length;
  const at = lead + opening;
  return source.slice(0,at) + tagOf(PAGE_POLICY) + extra + source.slice(at);
}

// A page that is shown data of the owner's accounts gets a tighter frame. What the ordinary one leaves open is shut:
//   - A page can send its own frame to another address, and so carry something out in it. Here the page's frame lies in
//     a second one whose policy lets the frame inside it go nowhere. The outer page only passes the port on, once.
//   - Text of a message put into the page as HTML could run as a script. Here only the scripts the published page itself
//     carries run (by a nonce made for this showing); inline handlers (onclick="…") do not, in the page or in a message.
// Two policies at once, and a script has to pass both: the first allows no address at all (a nonce alone would let the
// page's scripts load others from anywhere), the second only the published page's own.
const noncePolicy = nonce => `script-src 'nonce-${nonce}'`;
//   - A call connection (WebRTC) is not a request, and no policy stops it (Chromium 154 ignores webrtc 'block' here). It is
//     taken away before the page runs, and the page cannot open a frame of its own making to find another: every text that
//     becomes HTML goes through the one policy below, which lets no frame through. An empty frame is a stranger to it.
const FRAMES = /<(?=\/?(?:iframe|frame|frameset|object|embed|portal|fencedframe)\b)/gi;
const seal = function (frames) {
  for (const name of ['RTCPeerConnection','webkitRTCPeerConnection','RTCIceTransport','RTCDtlsTransport']) { try { delete window[name] } catch { /* not there */ } }
  window.trustedTypes.createPolicy('default',{
    createHTML:(text, type, sink) => (/srcdoc/i.test(sink) ? '' : text.replace(frames,'&lt;')),
    createScript:text => text,
    createScriptURL:() => null
  });
  if (window.RTCPeerConnection) document.documentElement.remove();
};
const outer = function (inner) {
  const frame = document.createElement('iframe');
  let passed = false;
  frame.setAttribute('sandbox','allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.srcdoc = inner;
  window.addEventListener('message',event => {
    if (passed || event.source !== frame.contentWindow || event.data?.hermesSite !== 1 || !event.ports?.[0]) return;
    passed = true;
    window.parent.postMessage({hermesSite:1},'*',[event.ports[0]]);
  });
  document.body.append(frame);
};
export function sealedDocument(text, extra, nonce, color = null) {
  if (!/^[a-zA-Z0-9-]{16,64}$/.test(nonce)) throw Error('A nonce is required.');
  const own = html => html.replace(/<script(?=[\s>/])/gi,`<script nonce="${nonce}"`), page = pageDocument(own(String(text ?? '').replace(FRAMES,'&lt;')),tagOf(`${noncePolicy(nonce)}; require-trusted-types-for 'script'; trusted-types default`) + own(`<script>(${seal.toString()})(${FRAMES})</script>${extra}`));
  return `<!doctype html><html><head>${tagOf(PAGE_POLICY)}${tagOf(noncePolicy(nonce))}<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0;overflow:hidden;background:${/^#[0-9a-f]{3,8}$/i.test(color ?? '') ? color : '#fff'}}</style></head>`
    + `<body><script nonce="${nonce}">(${outer.toString()})(${JSON.stringify(page).replace(/</g,'\\u003c')})</script></body></html>`;
}
