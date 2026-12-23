// `globalThis.hermesWorkbench.docFiles` (CONTRACT.md section 8): `ctx.files` for area 'data', served by the backend
// of THIS window's connection and profile, so on a remote connection it reads and writes the remote host's Documents
// data folder. Same signatures and results as ctx.files (apps/desktop/src/contrib/plugin-files.ts); every call
// resolves and never rejects. Check `docfiles.read.v1` (reads) and `docfiles.write.v1` (writeText, rename, trash) in
// hermesWorkbench.capabilities() before relying on them.
import { negotiate } from './caps.mjs';

export const DOCFILES_CAP = 'docfiles.read.v1';
export const DOCFILES_WRITE_CAP = 'docfiles.write.v1';
// How long one answer of GET /capabilities stands for the write gate, per owner (the backend checks again anyway).
const CAPS_TTL_MS = 10_000;
// Electron's answer for a folder handle that is neither 'data' nor a granted folder (electron/plugin-files.ts).
const notGranted = () => ({ok:false, error:'not-granted', message:'This plugin has no access to that folder.'});
const unavailable = () => ({ok:false, error:'unavailable', message:"Documents on this connection can't be reached."});

export function createDocFiles(api, {now = () => Date.now()} = {}) {
  let known = {key:null, at:0, caps:null};
  const run = async (route, area, body) => {
    if (area !== 'data') return notGranted();
    try {
      const out = await api.post(`/docfiles/${route}`,body);
      return out && typeof out === 'object' && typeof out.ok === 'boolean' ? out : unavailable();
    } catch { return unavailable() }
  };
  // A write is sent only while this connection offers docfiles.write.v1; otherwise it is unavailable and nothing is sent.
  const writable = async () => {
    const key = typeof api.cacheKey === 'function' ? api.cacheKey() : null;
    const offers = caps => caps.has(DOCFILES_WRITE_CAP) && caps.has(DOCFILES_CAP);
    if (key !== null && known.key === key && known.caps && now() - known.at < CAPS_TTL_MS) return offers(known.caps);
    let caps;
    try { caps = negotiate(await api.get('/capabilities')).caps } catch { return false }
    if (key !== null && api.cacheKey() === key) known = {key, at:now(), caps};
    return offers(caps);
  };
  const write = async (route, area, body) => {
    if (area !== 'data') return notGranted();
    return (await writable()) ? run(route,area,body) : unavailable();
  };
  return {
    list:(folder, path = '') => run('list',folder,{path}),
    stat:(folder, path) => run('stat',folder,{path}),
    readText:(folder, path) => run('read-text',folder,{path}),
    readDataUrl:(folder, path) => run('read-data-url',folder,{path}),
    // ctx.files sends `exclusive: Boolean(options?.exclusive)`; so does this.
    writeText:(folder, path, text, options) => write('write-text',folder,{path, text, options:{exclusive:Boolean(options?.exclusive)}}),
    // `name` is the new plain name in the same folder, as ctx.files.rename takes it.
    rename:(folder, path, name) => write('rename',folder,{from:path, to:name}),
    trash:(folder, path) => write('trash',folder,{path})
  };
}
