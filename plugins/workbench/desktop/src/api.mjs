// The only door to the backend. Every call checks the owner when it starts and again when its answer
// arrives (CONTRACT.md, shared rules); an answer for another owner is dropped, never shown.
// The owner rule, in this one place: the default profile, on any connection the app names (this computer's
// gateway or a remote one). What that connection's backend offers is then its own GET /capabilities answer.
export const OWNER_PROFILE = 'default';
export const ownerOf = host => ({connectionId:host?.state?.connectionId?.get?.() ?? null, profile:host?.state?.profile?.get?.() ?? null});
export const ownerAllowed = owner => typeof owner?.connectionId === 'string' && owner.connectionId.trim() !== '' && owner.profile === OWNER_PROFILE;
export const ownerOk = host => ownerAllowed(ownerOf(host));
// Two owners are the same allowed owner (a chat's owner, as the app hands it, against this window's).
export const sameOwner = (a, b) => ownerAllowed(a) && ownerAllowed(b) && a.connectionId === b.connectionId && a.profile === b.profile;
// The key anything kept per owner is filed under, in memory or in this device's plugin storage.
export const ownerKey = owner => `${owner?.connectionId ?? ''}\u0000${owner?.profile ?? ''}`;
export const UNAVAILABLE = "Artifacts isn't available on this connection";
// The app refuses a file upload on a remote reached through a password or cookie sign-in (electron main.ts).
export const UPLOAD_REFUSED = /file uploads are not supported/i;

export class ApiError extends Error {
  constructor(code, message, extra = {}) { super(message); this.name = 'ApiError'; this.code = code; Object.assign(this,extra) }
}

// ctx.rest rejects with Error("<status>: <body>"), body being JSON {"detail": {code, safeMessage, …}} for a Problem.
export function readError(error) {
  if (error instanceof ApiError) return error;
  // The app's own process hands an error on with words of its own in front.
  const text = String(error?.message ?? error ?? '').replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/,''), match = /^(\d{3}):\s*([\s\S]*)$/.exec(text);
  if (!match && UPLOAD_REFUSED.test(text)) return new ApiError('upload_unsupported','Uploads are not available on this connection.',{retryable:false});
  if (!match) return new ApiError('offline',UNAVAILABLE,{unreachable:true, retryable:true});
  const status = Number(match[1]);
  let detail = null;
  try { const body = JSON.parse(match[2]); detail = body && typeof body.detail === 'object' ? body.detail : null } catch { /* not JSON */ }
  if (detail && typeof detail.code === 'string') {
    return new ApiError(detail.code,typeof detail.safeMessage === 'string' ? detail.safeMessage : 'Unavailable.',
      {status, detail, retryable:detail.code === 'busy' || detail.code === 'offline', unreachable:detail.code === 'offline' || detail.code === 'unsupported_owner'});
  }
  // No Problem body: the plugin's routes are not there (404), or something in between failed.
  if (status === 404 || status >= 500 || status === 401 || status === 403) return new ApiError(status === 404 ? 'missing_backend' : 'offline',UNAVAILABLE,{status, unreachable:true, retryable:true});
  return new ApiError('invalid_input','That request was not accepted.',{status, retryable:false});
}

export function newOperationId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return 'op-' + Array.from(bytes,b => b.toString(16).padStart(2,'0')).join('');
}
export function newRefId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return 'ref_' + Array.from(bytes,b => b.toString(16).padStart(2,'0')).join('');
}

// `link` (_shared/home-link.mjs): Artifacts' own link to its home computer. While one is chosen, `host` answers for it
// and `ctx.rest` asks it; the chats stay on the window's computer.
export function createApi(ctx, host, {link = null} = {}) {
  let epoch = 0;
  const watchers = new Set();
  const bump = () => { epoch += 1; watchers.forEach(fn => fn(epoch)) };
  const stops = [host.state.connectionId,host.state.profile].filter(atom => atom?.listen).map(atom => atom.listen(bump));
  async function call(path, options) {
    if (!ownerOk(host)) throw new ApiError('unsupported_owner',UNAVAILABLE,{unreachable:true});
    const started = epoch;
    let result;
    try { result = await ctx.rest(path,options) }
    catch (error) {
      if (started !== epoch || !ownerOk(host)) throw new ApiError('owner_changed',UNAVAILABLE,{unreachable:true});
      throw readError(error);
    }
    if (started !== epoch || !ownerOk(host)) throw new ApiError('owner_changed',UNAVAILABLE,{unreachable:true});
    return result;
  }
  const query = values => { const q = new URLSearchParams(); for (const [k,v] of Object.entries(values ?? {})) if (v !== null && v !== undefined && v !== '') q.set(k,String(v)); const s = q.toString(); return s ? `?${s}` : '' };
  const id = value => encodeURIComponent(value);
  return {
    ownerOk:() => ownerOk(host), epoch:() => epoch, owner:() => ownerOf(host),
    // The home computer chosen on this device, {id, label}, or null. A chat may use what Artifacts holds when both are on
    // the same computer, or when the person has chosen this home for the chats of this one.
    home:() => link?.get() ?? null,
    forChat:owner => link?.get() ? ownerAllowed(owner) : sameOwner(owner,ownerOf(host)),
    // For in-memory caches: changes with every owner change, so A → B → A never finds A's old answers either.
    cacheKey:() => `${epoch}\u0000${ownerKey(ownerOf(host))}`,
    onOwnerChange(fn) { watchers.add(fn); return () => watchers.delete(fn) },
    dispose() { stops.forEach(stop => stop()); watchers.clear() },
    get:(path, values) => call(path + query(values)),
    post:(path, body = {}) => call(path,{method:'POST', body}),
    put:(path, body = {}) => call(path,{method:'PUT', body}),
    del:path => call(path,{method:'DELETE'}),
    // One file as multipart/form-data (part `file`), for FastAPI UploadFile routes.
    upload:(path, upload, extra = {}) => call(path,{method:'POST', upload, ...extra}),
    command:(command, body, operationId = newOperationId()) => call('/commands',{method:'POST', body:{command, operationId, ...body}}),
    node:nodeId => call(`/nodes/${id(nodeId)}`),
    canvasRevision:(canvasId, revision, body = false) => call(`/canvas/${id(canvasId)}/revisions/${id(revision)}${body ? '?body=true' : ''}`)
  };
}
