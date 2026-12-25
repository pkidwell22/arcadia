// Artifacts' own link to its home computer. A person may keep one set of Artifacts on one computer and open it from the
// others, while each keeps its own chats: the choice, made on this device, stands in for the window's connection
// wherever Artifacts asks whose store it is on. With nothing chosen all is as before: Artifacts follows the window.
// Used by `workbench` (requests, films, the page) and `pm-artifact-catalogue` (the library, the sidebar, the viewer).
// The two bundles each hold a copy; the choice itself is one entry of this device's storage, and an event tells both.
// No React here, so the unit tests import it directly.
export const HOME_KEY = 'pm.artifacts.home', HOME_EVENT = 'pm-artifacts-home';

// {id, label} of a saved connection, or null. 'local' is never a home: choosing this computer is choosing nothing.
function clean(value) {
  const id = typeof value?.id === 'string' ? value.id.trim() : '';
  if (!id || id === 'local' || id.length > 200) return null;
  const label = typeof value.label === 'string' ? value.label.trim().slice(0,80) : '';
  return {id, label:label || id};
}

const pageStorage = () => { try { return globalThis.localStorage } catch { return null } };
export function createHomeLink({storage = pageStorage(), target = globalThis.window} = {}) {
  let text, now = null;
  // The same object for the same choice, so nothing that compares takes it for a change.
  const get = () => {
    let next = null;
    try { next = storage?.getItem(HOME_KEY) ?? null } catch { /* no storage: nothing chosen */ }
    if (next !== text) { text = next; try { now = next ? clean(JSON.parse(next)) : null } catch { now = null } }
    return now;
  };
  return {
    get,
    set(value) {
      const next = clean(value);
      try { if (next) storage.setItem(HOME_KEY,JSON.stringify(next)); else storage.removeItem(HOME_KEY) } catch { return false }
      target?.dispatchEvent?.(new Event(HOME_EVENT));
      return true;
    },
    listen(fn) {
      let last = get()?.id ?? null;
      const look = event => {
        if (event?.type === 'storage' && event.key !== HOME_KEY && event.key !== null) return;
        const home = get(), id = home?.id ?? null;
        if (id !== last) { last = id; fn(home) }
      };
      for (const type of [HOME_EVENT,'storage']) target?.addEventListener?.(type,look);
      return () => { for (const type of [HOME_EVENT,'storage']) target?.removeEventListener?.(type,look) };
    }
  };
}

// The app's host as Artifacts sees it: `state.connectionId`, `state.profile` and `state.focusedSessionOwner` answer for
// the home while there is one; everything else, the chat on screen included, is the app's own.
// `away()` is for a page that can belong to a chat (the document viewer): while it answers true the page is where the
// chat is. It is asked again when the address changes.
export function homeHost(host, link, {away = null, target = globalThis.window} = {}) {
  let owner = null;
  const home = () => away?.() ? null : link.get();
  const ownerFor = id => owner?.connectionId === id ? owner : (owner = {connectionId:id, profile:'default'});
  const over = (key, pick) => {
    const real = host?.state?.[key];
    const get = () => { const chosen = home(); return chosen ? pick(chosen) : real?.get?.() };
    return {get, listen(fn) {
      let last = get();
      const look = () => { const next = get(); if (next !== last) { last = next; fn(next) } };
      const stops = [link.listen(look),real?.listen?.(look)];
      if (away) { target?.addEventListener?.('hashchange',look); stops.push(() => target?.removeEventListener?.('hashchange',look)) }
      return () => stops.forEach(stop => stop?.());
    }};
  };
  const own = value => ({value, enumerable:true});
  const state = Object.create(host?.state ?? null,{
    connectionId:own(over('connectionId',chosen => chosen.id)),
    profile:own(over('profile',() => 'default')),
    focusedSessionOwner:own(over('focusedSessionOwner',chosen => ownerFor(chosen.id)))
  });
  return Object.create(host,{state:own(state)});
}

// `ctx.rest` for a plugin whose backend is the home's. The app routes a request to a saved connection by its id, with
// that connection's own sign-in; the address stays under this plugin's, as ctx.rest keeps it. A home that cannot be
// asked is a failure, never this computer's answer in its place.
const bridge = () => globalThis.window?.hermesDesktop?.api;
export function homeRest(pluginId, rest, link, api = bridge) {
  return async (path, options = {}) => {
    const home = link.get();
    if (!home) return rest(path,options);
    const suffix = path.startsWith('/') ? path : `/${path}`;
    if (suffix.split(/[?#]/,1)[0].split('/').includes('..')) throw new Error(`Refused path "${path}"`);
    const send = api();
    if (typeof send !== 'function') throw new Error(`${home.label} cannot be reached from here.`);
    const {method, body, upload, timeoutMs} = options;
    return send({path:`/api/plugins/${pluginId}${suffix}`, method, body, upload, timeoutMs, profile:'default', connectionId:home.id});
  };
}

// The rows of the choice: where the chats are, first and always there; then the other computers saved in the app. A home
// no longer saved keeps its row, marked, so it can be seen and left. Hermes Cloud machines hold no Artifacts.
// A computer saved by its Tailscale address and never named is shown by its own name in it.
const named = row => String(row.label || row.id).replace(/^([a-z0-9-]+)\.[a-z0-9-]+\.ts\.net(?::\d+)?$/i,'$1');
export function homeChoices(saved, current, chosen) {
  const rows = (Array.isArray(saved) ? saved : []).filter(row => typeof row?.id === 'string');
  const here = !current || current === 'local' ? 'This Mac' : named(rows.find(row => row.id === current) ?? {id:'This connection'});
  const others = rows.filter(row => row.kind !== 'local' && row.kind !== 'cloud' && row.id !== current);
  const out = [{id:null, label:here, on:!chosen},...others.map(row => ({id:row.id, label:named(row), on:row.id === chosen?.id}))];
  if (chosen && !others.some(row => row.id === chosen.id)) out.push({id:chosen.id, label:chosen.label, on:true, gone:true});
  return out;
}
