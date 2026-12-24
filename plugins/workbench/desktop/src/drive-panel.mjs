// The side panel: a site, a doc or a file of Artifacts as a tab in the Browser's column, beside the chat. One tab per thing,
// through the app's host.openWorkspace. The first opens that column to the right of the chat exactly as the Browser does;
// the rest stack into it, and into a chat's document that is already there. No React here, so the unit tests import it directly.
import { isFileId, isNodeId } from './route.mjs';

export const PANEL_PREFIX = 'workbench:panel:';
// Under this the chat and a panel do not fit side by side, and a thing opens as a page of its own.
export const PANEL_MIN_WINDOW = 900;
const paneOf = key => `plugin-workspace:${PANEL_PREFIX}${key}`;
const BROWSER_TAB = '[data-tree-tab^="preview-tile:"]', CHAT_DOCUMENT = '[data-tree-tab^="plugin-workspace:pm-artifact-catalogue:canvas:"]';
const known = (kind, id) => (kind === 'file' ? isFileId(id) : kind === 'page' && isNodeId(id) && id.startsWith('pg_'));

// onFront({kind, id}): something already open was asked for again. render(tab): the tab's React element for {kind, fileId | pageId, paneId, owner, unsaved}. lead(tab): its small icon.
export function createDrivePanel({host, owner, render, lead, onFront = null, doc = globalThis.document, win = globalThis.window}) {
  const open = new Map();   // key → entry
  let disposed = false, watch = null, frame = 0, browser = false;
  const tabEl = pane => [...(doc?.querySelectorAll?.('[data-tree-tab]') ?? [])].find(el => el.getAttribute('data-tree-tab') === pane) ?? null;
  const browserPane = () => doc?.querySelector?.(BROWSER_TAB)?.getAttribute('data-tree-tab') ?? null;
  // The redesigned shell has a side panel of its own and docks the tab there itself.
  const dockFor = entry => {
    if (doc?.documentElement?.dataset?.shell === 'portal') return undefined;
    const beside = browserPane() ?? [...open.values()].find(other => other !== entry && tabEl(other.paneId))?.paneId ?? doc?.querySelector?.(CHAT_DOCUMENT)?.getAttribute('data-tree-tab');
    return beside ? {pane:beside, pos:'center'} : {pane:'workspace', pos:'right'};
  };
  const show = entry => {
    const dock = dockFor(entry);
    entry.close = host.openWorkspace(`${PANEL_PREFIX}${entry.key}`,{title:entry.title, render:entry.render, tabLead:entry.lead, surface:'tool-panel', minWidth:'22rem', ...(dock ? {dock} : {}),
      onClose:() => { if (entry.moving) return; if (open.get(entry.key) === entry) open.delete(entry.key); if (!open.size) rest() }});
  };
  // The app docks a new Browser against another Browser only, so one opened after these tabs gets a column of its own.
  // They join it then, once; where a tab is dragged later is where it stays. A tab with unsaved text stays, since moving starts it again.
  const gather = () => {
    frame = 0;
    const pane = browserPane(), came = pane && !browser;
    browser = Boolean(pane);
    if (!came || disposed) return;
    const home = tabEl(pane)?.closest('[data-tree-group]')?.getAttribute('data-tree-group');
    let moved = false;
    for (const entry of open.values()) {
      const at = tabEl(entry.paneId)?.closest('[data-tree-group]')?.getAttribute('data-tree-group');
      if (!at || !home || at === home || entry.tab.unsaved) continue;
      entry.moving = true;
      try { entry.close?.(); show(entry); moved = true } finally { entry.moving = false }
    }
    if (moved) host.revealPane?.(pane);
  };
  const start = () => {
    if (watch || typeof win?.MutationObserver !== 'function') return;
    browser = Boolean(browserPane());
    watch = new win.MutationObserver(() => { if (!frame) frame = win.requestAnimationFrame(gather) });
    watch.observe(doc.body,{childList:true, subtree:true});
  };
  function rest() { watch?.disconnect(); watch = null; if (frame) win.cancelAnimationFrame(frame); frame = 0 }
  // These tabs stand beside a chat. On a page of its own there is none (pm-session-details says so on the root), and
  // a column would only squeeze that page: the item then opens as a page itself.
  const atPage = () => doc?.documentElement?.dataset?.pmSessionChat === 'false';
  const supported = () => !disposed && !atPage() && typeof host?.openWorkspace === 'function' && (win?.innerWidth ?? 0) >= PANEL_MIN_WINDOW;
  return {
    supported,
    isOpen:(kind, id) => open.has(`${kind}:${id}`),
    // Open its tab, or front (and retitle) the one already open. False when it cannot show there: open it as a page.
    open({kind, id, title} = {}) {
      if (!supported() || !known(kind,id)) return false;
      const key = `${kind}:${id}`, name = typeof title === 'string' && title.trim() ? title.trim().slice(0,300) : null, had = open.get(key);
      if (had && had.tab.owner === owner()) {
        if (name && name !== had.title) had.title = name;
        if (typeof host.revealPane === 'function') host.revealPane(had.paneId); else show(had);
        onFront?.({kind, id});
        return true;
      }
      had?.close?.();
      const tab = {kind, [kind === 'page' ? 'pageId' : 'fileId']:id, paneId:paneOf(key), owner:owner(), unsaved:false};
      const entry = {key, paneId:tab.paneId, title:name ?? (kind === 'page' ? 'Doc' : 'File'), tab, close:null, moving:false};
      entry.render = () => render(tab);
      entry.lead = () => lead(tab);
      open.set(key,entry);
      show(entry); start();
      return true;
    },
    close(kind, id) { open.get(`${kind}:${id}`)?.close?.() },
    dispose() { rest(); disposed = true; for (const entry of [...open.values()]) { try { entry.close?.() } catch { /* already gone */ } } open.clear() }
  };
}
