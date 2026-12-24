// What a side-panel tab draws (drive-panel.mjs): the same views as everywhere in Artifacts, told they are in the panel. A link
// from one doc to another stays in the panel; any other link opens in the main part of the window.
import { createElement as h, useMemo, useState } from 'react';
import { DriveFileView } from './drive-file.mjs';
import { ICONS } from './icons.mjs';
import { PageView } from './page.mjs';
import { buildDriveRoute, buildRoute, parseRoute } from './route.mjs';
import { SiteTab } from './site-view.mjs';

export const panelLead = tab => h('span',{className:'preview-tab-lead', 'data-preview-lead':'file'},h('span',{style:{display:'grid', width:13, height:13}, 'data-panel-lead':tab.kind},ICONS[tab.kind === 'page' ? 'doc' : 'site']()));

export function PanelTab({ctx, api, host, tab, panel, siteTabs, showBook}) {
  const [place,setPlace] = useState({page:tab.pageId ?? null, rev:null}), [edit,setEdit] = useState(null);
  const extra = useMemo(() => ({guard}) => ({
    place:'panel', panel, showBook,
    // Text not saved yet: the tab is not moved or replaced under it.
    setLeaveGuard:fn => { guard.current = fn; tab.unsaved = Boolean(fn) },
    async go(path, options = {}) {
      if (!options.force && guard.current && !(await guard.current())) return;
      const to = parseRoute(`#${path}`);
      if (tab.kind === 'page' && to.view === 'page') setPlace({page:to.page, rev:to.rev}); else host.navigate(path);
    },
    created(node) { if (node.kind === 'page') { setEdit(node.id); this.go(buildRoute({page:node.id}),{force:true}) } else host.navigate(buildDriveRoute({folder:node.id})) },
    takeIntent(id) { const hit = edit === id; if (hit) setEdit(null); return hit },
    openFull:title => { if (!siteTabs?.open?.({file:tab.fileId, title})) host.navigate(buildDriveRoute({file:tab.fileId})); panel.close(tab.kind,tab.fileId) }
  }),[edit]);
  return h(SiteTab,{ctx, api, host, tab, extra, label:tab.kind === 'page' ? 'Doc' : 'File',
    view:() => (tab.kind === 'page' ? h(PageView,{key:place.page, pageId:place.page, rev:place.rev}) : h(DriveFileView,{fileId:tab.fileId}))});
}
