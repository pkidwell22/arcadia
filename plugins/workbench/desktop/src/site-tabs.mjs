// Site tabs: a site opened as its own top-level tab beside the chat tabs, one tab per site, through the app's
// host.openWorkspace (the same door book tabs use, books/tabs.mjs). An app without it has no such tab, and the site
// view does not offer one. Tabs are not brought back after a reload; opening the site again opens its tab.
// No React here, so the unit tests import it directly.
import { isFileId } from './route.mjs';

export const SITE_TAB_PREFIX = 'workbench:site:';
export const siteTabId = fileId => `${SITE_TAB_PREFIX}${fileId}`;
export const siteTabPaneId = fileId => `plugin-workspace:${siteTabId(fileId)}`;
export const SITE_TAB_TITLE = 'Site';
export const canSiteTab = host => typeof host?.openWorkspace === 'function';

// host: the plugin SDK host. owner(): the ownerKey of the connection and profile in use now. render(tab): the tab's
// React element for {fileId, paneId, owner, title}.
export function createSiteTabs({host, owner, render, onFront = null}) {
  const open = new Map();   // fileId → {fileId, paneId, owner, title, render, close}
  let disposed = false;
  const show = entry => {
    entry.close = host.openWorkspace(siteTabId(entry.fileId),{title:entry.title, render:entry.render, minWidth:'20rem',
      onClose:() => { if (open.get(entry.fileId) === entry) open.delete(entry.fileId) }});
  };
  return {
    supported:() => canSiteTab(host),
    isOpen:fileId => open.has(fileId),
    // Open the site's tab, or front (and retitle) the one already open.
    open({file, title} = {}) {
      if (disposed || !canSiteTab(host) || !isFileId(file)) return false;
      const name = typeof title === 'string' && title.trim() ? title.trim().slice(0,300) : SITE_TAB_TITLE;
      const had = open.get(file);
      if (had && had.owner === owner()) {
        if (name !== had.title) { had.title = name; show(had) }
        else if (typeof host.revealPane === 'function') host.revealPane(had.paneId); else show(had);
        onFront?.({kind:'file', id:file});
        return true;
      }
      if (had) { try { had.close?.() } catch { /* already gone */ } open.delete(file) }
      const entry = {fileId:file, paneId:siteTabPaneId(file), owner:owner(), title:name, close:null};
      const tab = {fileId:file, paneId:entry.paneId, owner:entry.owner, title:() => entry.title};
      entry.render = () => render(tab);
      open.set(file,entry);
      show(entry);
      return true;
    },
    close(file) { try { open.get(file)?.close?.() } catch { /* already gone */ } },
    dispose() {
      disposed = true;
      for (const entry of [...open.values()]) { try { entry.close?.() } catch { /* already gone */ } }
      open.clear();
    }
  };
}
