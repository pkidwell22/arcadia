import { atom, host, useValue, useQuery, useQueryClient, PALETTE_AREA } from '@hermes/plugin-sdk'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'pm-session-details'
const CSS = `
.pm-details{height:100%;display:flex;flex-direction:column;overflow:clip;padding:14px 0 0;background:var(--t3-frost-fill,rgba(17,17,17,.65));backdrop-filter:var(--t3-frost-filter,blur(24px));color:var(--ui-text-primary,#f5f5f5);font:var(--pm-type-row,13.5px)/1.5 var(--t3-label-font,Michelangelus,Georgia,serif);container-type:inline-size}
.pm-details .pd-workspace-frame,.pm-details .pd-scroll-body{scrollbar-gutter:stable;padding-inline:18px}
.pm-details .pd-workspace-frame{flex:none;overflow:hidden}
.pm-details .pd-scroll-body{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;padding-bottom:24px}
.pm-details,.pm-details *{box-sizing:border-box}
.pm-details :is(button,input,select,summary){font-family:var(--t3-label-font,Michelangelus,Georgia,serif)!important}
.pm-details button{font-size:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0;text-align:left}
.pm-details button:disabled{opacity:.42;cursor:default}
.pm-details :is(button,summary):focus-visible{outline:2px solid #338ced;outline-offset:3px;border-radius:3px}
.pm-details button:hover:not(:disabled){color:#fff;background:#ffffff08}
.pm-details .pd-section{padding:17px 0 4px;border-bottom:0}
.pm-details .pd-section:first-of-type{padding-top:0}
.pm-details h2{font-size:var(--pm-type-row,13.5px);font-weight:500;margin:0 0 13px;letter-spacing:0}
.pm-details :is(.pd-audio,[data-pm-performance],.pd-environment,.pd-terminal-launcher) h2{font-size:var(--pm-type-note,12px);font-weight:400;color:#8a8a8a;margin:0 0 8px}
.pm-details .pm-workspace-tools{anchor-name:--pm-sidebar-tools;position:relative;z-index:4;height:28px;display:flex;align-items:flex-start;gap:4px;margin:0 0 12px;border-radius:7px;background:transparent;backdrop-filter:none;font-size:var(--pm-type-note,12px)}
.pm-details .pm-workspace-tools[data-rows="2"]{height:56px}
.pm-details .pd-tabs{display:flex;align-items:center;gap:2px;min-width:0;height:28px;flex:none}
.pm-details .pd-tab{display:inline-flex;align-items:center;justify-content:center;height:28px;white-space:nowrap;padding:0 4px;border-radius:5px;color:var(--ui-text-tertiary,#999);-webkit-app-region:no-drag}
.pm-details .pd-tab[aria-selected="true"]{color:var(--ui-text-primary,#eee);background:color-mix(in srgb,var(--ui-text-primary,#eee) 6%,transparent)}
.pm-details:has(.pm-workspace-tools:is([data-folded="true"],[data-view="files"],[data-view="terminal"]))>.pd-scroll-body{display:none!important}
/* Only the recognized unified island is projected. The native tree, pane DOM,
   handlers and saved weights remain owned by Hermes; no pane is copied/moved. */
:root[data-pm-sidebar-ready="true"] [data-tree-split="pm-right-column"] {
  --pd-sidebar-header:62px;justify-content:flex-start;
  & > div:has(> [data-tree-group="pm-details-group"]:not([data-pane-host])){flex:1 1 0px!important;min-height:0!important}
  & > div:has(> [data-tree-group="pm-controls-group"]:not([data-pane-host])){display:none!important}
}
/* Shrink the frosted card, not the outer horizontal sizing track. */
:root[data-pm-sidebar-ready="true"][data-pm-sidebar-folded="true"] [data-tree-split="pm-right-column"] {
  align-self:flex-start;height:calc(var(--pd-sidebar-header) + 2px);max-height:calc(100% - 16px);
}
:root[data-pm-sidebar-ready="true"][data-pm-sidebar-rows="2"] [data-tree-split="pm-right-column"]{--pd-sidebar-header:85px}
:root[data-pm-sidebar-ready="true"] [data-tree-group="pm-details-group"]>[data-panel-header]{height:0!important;min-height:0!important;padding:0!important;border:0!important;overflow:hidden!important}
:root[data-pm-sidebar-ready="true"]:is([data-pm-sidebar-view="workspace"],[data-pm-sidebar-view="terminal"],[data-pm-sidebar-folded="true"]) [data-tree-split="pm-right-column"] > div:has(> :is([data-tree-group="pm-files-group"],[data-tree-group="pm-review-group"]):not([data-pane-host])){display:none!important}
:root[data-pm-sidebar-ready="true"][data-pm-sidebar-view="files"][data-pm-sidebar-folded="false"] [data-tree-split="pm-right-column"] {
  & > div:has(> :is([data-tree-group="pm-files-group"],[data-tree-group="pm-review-group"]):not([data-pane-host])){flex:1 1 0px!important;min-height:0!important;overflow:hidden}
}
:root[data-pm-sidebar-ready="true"]:is([data-pm-sidebar-view="files"],[data-pm-sidebar-view="terminal"],[data-pm-sidebar-folded="true"]) [data-tree-split="pm-right-column"] > div:has(> [data-tree-group="pm-details-group"]:not([data-pane-host])){flex:0 0 var(--pd-sidebar-header)!important;min-height:0!important}
/* Separate native keep-alive hosts are siblings of the tree, not its children. */
:root[data-pm-sidebar-ready="true"]:is([data-pm-sidebar-view="workspace"],[data-pm-sidebar-view="terminal"],[data-pm-sidebar-folded="true"]) :is([data-pane-host="files"][data-tree-group="pm-files-group"],[data-pane-host="review"][data-tree-group="pm-review-group"]){display:none!important}
:root[data-pm-session-chat="true"][data-pm-sidebar-ready="true"]:is([data-pm-sidebar-view="files"],[data-pm-sidebar-view="terminal"],[data-pm-sidebar-folded="true"]) [data-pm-native-control]{visibility:hidden!important;pointer-events:none!important}
/* The app's footer is lifted into App settings on Workspace. In the other views nothing in it shows, so it must
   not take its 20px row back: that lifted the composer, the rail and the page every time the view changed. */
:root[data-pm-session-chat="true"][data-pm-sidebar-ready="true"]:not([data-pm-controls-active="true"]):is([data-pm-sidebar-view="files"],[data-pm-sidebar-view="terminal"]) [data-slot="statusbar"]{height:0!important;min-height:0!important;padding:0!important;border:0!important;overflow:hidden!important}
/* The terminal slot is native and stays mounted. Only the docked track and
   its root-level xterm overlay are hidden while another sidebar view is up. */
:root[data-pm-sidebar-terminal="true"] [data-tree-split="pm-right-column"] > div:has(> [data-pm-terminal-dock]){flex:1 1 0px!important;min-height:0!important}
:root[data-pm-sidebar-terminal="true"] [data-pm-terminal-dock] > [data-panel-header]{display:none}
:root[data-pm-sidebar-terminal="true"]:is(:not([data-pm-sidebar-view="terminal"]),[data-pm-sidebar-folded="true"]) :is([data-tree-split="pm-right-column"] > div:has(> [data-pm-terminal-dock]),[data-pane-host="terminal"],[data-persistent-terminal]){display:none!important}
:root[data-pm-session-chat="true"][data-pm-sidebar-terminal="true"] :is(.pm-details .pd-terminal-launcher,[data-pm-native-control="terminal"]){display:none!important}
/* One combined view has one native, non-draggable 50/50 seam. Prevent saved
   sash weights and minimums from changing either half of this projection. */
:root[data-pm-sidebar-ready="true"] [data-tree-split="pm-right-column"] > div > [data-sash-overlap]{display:none!important}
:root[data-pm-sidebar-ready="true"] [data-tree-split="pm-right-column"] > div:has(> [data-tree-group="pm-review-group"]:not([data-pane-host])){border-top:1px solid var(--ui-stroke-secondary,#ffffff18)}
@container(max-width:260px){.pm-details .pm-workspace-tools{font-size:11px;gap:2px}.pm-details .pd-tab{padding-inline:3px}}
.pm-details .pd-env{display:flex;align-items:center;gap:12px;min-height:34px;font-size:var(--pm-type-row,13.5px)}
.pm-details .pd-env>span:nth-child(2){min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
.pm-details .pd-icon{display:inline-flex;align-items:center;justify-content:center;width:18px;height:20px;flex:none;color:#999}
.pm-details .pd-icon svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.pm-details .pd-gear{padding:4px;border-radius:5px}
.pm-details .pd-muted{color:#999}
.pm-details .pd-heading{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:var(--pm-type-row,13.5px);margin:2px 0 7px;font-variant-numeric:tabular-nums}
.pm-details .pd-meter{height:4px;display:flex;gap:1px;background:#2c2c2c;border-radius:3px;overflow:hidden;margin-bottom:11px}
.pm-details .pd-meter span{height:100%;min-width:0;flex-shrink:0;border-radius:1px}
.pm-details .pd-row{display:grid;grid-template-columns:11px minmax(0,1fr) 52px 44px;align-items:center;column-gap:10px;min-height:25px;color:#999;font-size:var(--pm-type-row,13.5px);font-variant-numeric:tabular-nums}
.pm-details .pd-row .pd-number{text-align:right;white-space:nowrap}
.pm-details .pd-row .pd-percent{color:#e3e3e3}
.pm-details .pd-swatch{width:10px;height:10px;border-radius:2px}
.pm-details .pd-row .pd-label{min-width:0;overflow-wrap:anywhere}
.pm-details .pd-mcp-row{display:grid;grid-template-columns:16px minmax(0,1fr);gap:8px;align-items:center;min-height:24px;color:var(--ui-text-secondary,#bbb)}
.pm-details .pd-mcp-mark{width:16px;height:16px;display:grid;place-items:center}
.pm-details .pd-mcp-mark img,.pm-details .pd-mcp-mark svg{display:block;width:16px;height:16px;object-fit:contain}
.pm-details .pd-gap{margin-top:22px}
.pm-details details,.pm-details .pd-context-activity{margin-top:8px;color:#999}
.pm-details summary{list-style:none;display:flex;gap:12px;align-items:center;min-height:26px;cursor:pointer}
.pm-details summary::before,.pm-details .pd-context-activity .workspace-activity__toggle::before{content:'›';width:12px;font-size:20px;line-height:1;flex:none}
.pm-details details[open]>summary::before,.pm-details .pd-context-activity .workspace-activity__toggle[aria-expanded="true"]::before{transform:rotate(90deg)}
.pm-details summary .pd-count{margin-left:auto;color:#777;font-variant-numeric:tabular-nums}
.pm-details .pd-detail-body{padding:7px 0 9px 24px;font-size:var(--pm-type-note,12px);overflow-wrap:anywhere;line-height:1.5}
/* Source rows stay native: a quiet row, a pointer only when the row can open. */
.pm-details .pd-source-row{display:grid;grid-template-columns:minmax(0,1fr) auto 12px;align-items:center;column-gap:9px;width:100%;min-height:27px;padding:2px 4px;border-radius:6px;color:inherit;text-align:left}
.pm-details .pd-source-static{grid-template-columns:minmax(0,1fr) auto}
.pm-details .pd-source-name{min-width:0;overflow-wrap:anywhere}
.pm-details .pd-source-meta,.pm-details .pd-source-note{color:var(--ui-text-secondary);font-size:var(--pm-type-badge,11px)}
.pm-details .pd-source-open{grid-column:3;color:var(--ui-text-secondary);font-size:var(--pm-type-badge,11px);justify-self:end}
.pm-details button.pd-source-row:hover{background:color-mix(in srgb,var(--ui-text-primary) 7%,transparent)}
.pm-details button.pd-source-row:focus-visible{outline:1px solid var(--ui-accent,#346bf1);outline-offset:1px}
.pm-details .pd-context-activity .workspace-activity.pd-section{padding:0;border:0;color:inherit}
.pm-details .pd-context-activity :is(h2.workspace-activity__heading,.workspace-activity__label){margin:0;font-size:var(--pm-type-row,13.5px);font-weight:400;line-height:1.5}
.pm-details .pd-context-activity .workspace-activity__toggle{min-height:26px;gap:12px;color:inherit}
.pm-details .pd-context-activity .workspace-activity__toggle::before{content:'›' / ''}
.pm-details .pd-context-activity .workspace-activity__toggle:hover:not(:disabled){color:inherit;background:none}
.pm-details .pd-context-activity .workspace-activity__caret{display:none}
.pm-details .pd-context-activity [data-slot="workspace-activity-spinner"]{display:flex;align-items:center;flex:none}
.pm-details .pd-context-activity .pd-activity-empty{margin:0}
.pm-details .pd-context-activity:has([data-slot="workspace-activity"])>.pd-activity-empty{display:none}
.pm-details .pd-compact{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:16px;font-size:var(--pm-type-note,12px)}
.pm-details .pd-compact-note{font-size:var(--pm-type-note,12px);line-height:1.45;color:#5c5c5c;text-align:right;overflow-wrap:anywhere}
.pm-details .pd-compact button,.pm-details .pd-confirm button{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 10px;border:1px solid #2a2a2b;border-radius:6px;background:transparent;color:#ededed;white-space:nowrap}
.pm-details .pd-compact button{padding-left:8px}
.pm-details .pd-compact button:disabled{color:#6e6e6e;border-color:#222223}
.pm-details :is(.pd-compact,.pd-confirm) button:not(:disabled):hover{background:#151516}
.pm-details .pd-meter{height:4px;margin:0 0 10px;border-radius:2px;background:#1c1c1d;overflow:hidden}
.pm-details .pd-meter>span{display:block;height:100%;border-radius:2px;background:var(--ui-accent,#346bf1);transition:width .3s ease}
.pm-details .pd-group-toggle{display:flex;align-items:center;gap:12px;width:100%;min-height:39px;padding:0;border:0;background:none;color:var(--ui-text-secondary,#bbb);font:inherit;text-align:left;cursor:pointer}
.pm-details .pd-group-toggle::before{content:'›' / '';width:12px;font-size:20px;line-height:1;flex:none}
.pm-details .pd-group[data-open="true"]>.pd-group-toggle::before{transform:rotate(90deg)}
.pm-details .pd-group-toggle:focus-visible{outline:2px solid var(--ui-accent);outline-offset:2px}
.pm-details .pd-group-label{flex:1 1 auto;min-width:0}
.pm-details .pd-group-summary{flex:0 1 auto;min-width:0;font-size:var(--pm-type-note,12px);color:#7d7d7d;text-align:right;overflow-wrap:anywhere}
/* Editorial right-sidebar layout: Context card, Live activity card, vertical Sources list with icons, quiet folds, bottom audio/version bar */
.pm-details .pd-section{padding:14px 0 6px}
.pm-details .pd-section.pd-divider{border-top:1px solid color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 10%,transparent);margin-top:8px;padding-top:14px}
.pm-details .pd-section.pd-tight{padding:3px 0}
.pm-details .pd-ctx-model{font-size:var(--pm-type-row,13.5px);color:var(--ui-text-secondary,#9e9e9e);margin:0;line-height:28px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pm-details .pd-ctx-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:var(--pm-type-row,13.5px);color:var(--ui-text-primary,#f5f5f5);font-variant-numeric:tabular-nums}
.pm-details .pd-ctx-nums{font-size:var(--pm-type-row,13.5px);color:var(--ui-text-secondary,#d4d4d4);font-variant-numeric:tabular-nums}
.pm-details .pd-meter-v2{height:6px;display:flex;gap:1.5px;border-radius:999px;background:color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 12%,transparent);overflow:hidden;margin:0 0 12px}
.pm-details .pd-meter-v2>div{display:flex;height:100%;min-width:0;border-radius:inherit;overflow:hidden;background:var(--ui-accent,#eee)}
.pm-details .pd-meter-v2>div>span{display:block;min-width:0}
.pm-details .pd-context-empty{margin:0;max-width:27ch;font-size:var(--pm-type-row,13.5px);line-height:1.48;color:var(--ui-text-secondary,#aaa);text-wrap:pretty}
.pm-details .pd-ctx-actions .pd-btn-quiet{margin-left:auto;margin-right:-4px}
.pm-details .pd-ctx-nums{white-space:nowrap}
.pm-details .pd-ctx-head{flex-wrap:wrap}
.pm-details .pd-live-row2:not(:has([data-pm-cache])){padding-left:0}
.pm-details.pm-details :is(.pd-group-toggle,.pm-controls-heading)>svg{margin-left:0;opacity:.72}
.pm-details.pm-details .pd-section .pd-group-toggle{min-height:24px}
.pm-details.pm-details .pd-section[data-open="false"] .pd-group-toggle{margin-bottom:0!important}
.pm-details.pm-details .pd-section[data-open="false"]{padding-block:6px}
.pm-details.pm-details .pd-group-toggle:hover>svg{opacity:1}
@media(prefers-reduced-motion:reduce){.pm-details.pm-details :is(.pd-group-toggle,.pm-controls-heading)>svg{transition:none}}
.pm-details .pd-ctx-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.pm-details .pd-cache-badge{display:inline-flex;align-items:center;gap:7px;padding:4px 0;border:0;background:none;font-size:var(--pm-type-note,12px);color:var(--ui-text-secondary,#d0d0d0);white-space:nowrap}
.pm-details .pd-dot{width:8px;height:8px;border-radius:999px;display:inline-block;flex:none}
.pm-details .pd-dot--warm{background:var(--ui-text-primary,#f5f5f5)}
.pm-details .pd-dot--cold{background:none;box-shadow:inset 0 0 0 1px var(--ui-text-tertiary,#8a8a8a)}
.pm-details .pd-dot--live{background:var(--pm-state-working,#60a5fa)}
.pm-details .pd-dot--idle{background:color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 30%,transparent)}
.pm-details .pd-btn-quiet{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 4px;border:0;border-radius:6px;background:transparent;color:var(--ui-text-secondary,#cfcfcf);font-size:var(--pm-type-row,13.5px);white-space:nowrap}
.pm-details .pd-btn-quiet:hover:not(:disabled){color:var(--ui-text-primary,#fff);background:color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 6%,transparent)}
.pm-details .pd-btn-quiet:disabled{opacity:.4;cursor:default}
/* The measures of a row here: its mark in a 16px column, 8px, then its words, so words start 24px in; rows are 28px
   apart. What has no mark starts at the headings' edge. */
.pm-details .pd-bd-card{display:flex;flex-direction:column;padding:0}
.pm-details .pd-bd-card .pd-row{min-height:28px;font-size:var(--pm-type-row,13.5px);color:var(--ui-text-secondary,#d0d0d0);grid-template-columns:16px minmax(0,1fr) auto;column-gap:8px}
.pm-details .pd-bd-card .pd-row .pd-label{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pm-details .pd-bd-card .pd-row .pd-number{color:var(--ui-text-primary,#efefef);font-variant-numeric:tabular-nums}
.pm-details .pd-bd-card .pd-row .pd-percent{display:none}
.pm-details .pd-bd-card .pd-swatch{justify-self:center;width:8px;height:8px;border-radius:2.5px}
.pm-details .pd-bd-free{margin-top:4px;padding-top:4px;border-top:1px solid color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 9%,transparent)}
.pm-details .pd-live-card{display:flex;flex-direction:column;padding:0}
.pm-details .pd-live-row1{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;font-size:var(--pm-type-row,13.5px);font-variant-numeric:tabular-nums}
.pm-details .pd-live-status .pd-dot{margin-inline:4px}
.pm-details .pd-live-status{display:inline-flex;align-items:center;gap:8px;color:var(--ui-text-primary,#f2f2f2)}
.pm-details .pd-live-tps{color:var(--ui-text-primary,#f2f2f2);font-variant-numeric:tabular-nums}
.pm-details .pd-live-row2{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:28px;padding-left:24px;font-size:var(--pm-type-note,12px);color:var(--ui-text-secondary,#9a9a9a);font-variant-numeric:tabular-nums}
.pm-details .pd-live-card .pd-context-activity{margin-top:6px;padding-top:6px;border-top:1px solid color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 8%,transparent);color:var(--ui-text-secondary,#b4b4b4)}
.pm-details .pd-live-card .pd-context-activity:not(:has([data-slot="workspace-activity"],[data-slot="workspace-preview"],[data-slot="workspace-changes"])){display:none}
.pm-details .pd-source-list{display:flex;flex-direction:column}
.pm-details .pd-source-item{display:flex;align-items:center;gap:8px;width:calc(100% + 16px);margin-inline:-8px;min-height:28px;padding:0 8px;border-radius:7px;color:var(--ui-text-primary,#e8e8e8);font-size:var(--pm-type-row,13.5px);text-align:left}
.pm-details .pd-source-item:hover{background:color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 6%,transparent)}
.pm-details .pd-source-item[aria-expanded="true"]{background:transparent;color:var(--ui-text-primary,#f5f5f5)}
.pm-details .pd-source-icon{width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--ui-text-secondary,#a3a3a3)}
.pm-details .pd-source-item-label{flex:1;min-width:0}
.pm-details .pd-source-item-val{flex:none;color:var(--ui-text-secondary,#cfcfcf);font-variant-numeric:tabular-nums}
.pm-details .pd-sources-drawer{margin:0 0 6px;padding:2px 0 2px 24px;border-radius:0;border:0;background:transparent;font-size:var(--pm-type-note,12px)}
.pm-details .pd-sources-drawer details{margin-top:0}
.pm-details .pd-drive-hint{margin:0 0 4px;font-size:var(--pm-type-note,12px);line-height:1.4;color:var(--pm-head-ink,#8f8f8f)}
/* Rows as in the left sidebar's Artifacts list: no boxes, the words on the column's edge, the fill reaching past them. */
.pm-details .pd-drive-list{display:flex;flex-direction:column;gap:1px;margin-inline:-8px}
.pm-details .pd-drive-item{display:flex;align-items:center;gap:10px;width:100%;min-height:28px;padding:4px 8px;border-radius:6px;font-size:var(--pm-type-row,13.5px);line-height:18px;color:#dcdcdc;transition:color var(--motion-fast,120ms) var(--motion-ease,ease-out),background-color var(--motion-fast,120ms) var(--motion-ease,ease-out)}
.pm-details .pd-drive-item:is(:hover,:focus-visible):not(:disabled){color:#fff;background:color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 8%,transparent)}
.pm-details .pd-drive-item:focus-visible{outline-offset:-2px;border-radius:6px}
.pm-details .pd-drive-title{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pm-details .pd-drive-meta{flex:none;font-size:var(--pm-type-note,12px);color:var(--pm-head-ink,#8f8f8f)}
.pm-details .pd-drive-open{display:flex;align-items:center;justify-content:center;width:100%;height:30px;margin:8px 0 4px;padding:0 10px;border:1px solid color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 14%,transparent);border-radius:8px;font-size:var(--pm-type-row,13.5px);line-height:18px;text-align:center;color:#dcdcdc}
.pm-details .pd-drive-open:hover:not(:disabled){color:#fff;background:color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 8%,transparent)}
/* The cut of Rockwell whose line is centred on its capitals: the middle of the row, its icon and the button. */
.pm-details.pm-details.pm-details :is(.pd-drive-item,.pd-drive-open)>span{font-family:var(--pm-field-font,inherit)!important}
.pm-details .pd-note-compact{margin:6px 0 0;font-size:var(--pm-type-note,12px);line-height:1.4;color:var(--ui-text-secondary,#8a8a8a)}
.pm-details .pd-footer{flex:none;display:flex;flex-direction:column;gap:4px;padding:10px 18px 10px;border-top:1px solid color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 10%,transparent);background:transparent;font-size:var(--pm-type-note,12px);color:var(--ui-text-secondary,#cfcfcf)}
.pm-details:has(.pm-workspace-tools:is([data-folded="true"],[data-view="files"],[data-view="terminal"]))>.pd-footer{display:none!important}
.pm-details .pd-footer-meta{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:24px}
.pm-details .pd-footer .pd-library{display:inline-flex;align-items:center;gap:6px;height:24px;margin:0 0 0 -6px;padding:0 6px;border:0;border-radius:6px;background:transparent;font:var(--pm-type-note,12px)/1.3 var(--t3-label-font,Michelangelus,Georgia,serif);color:var(--ui-text-secondary,#a8a8a8)}
.pm-details .pd-footer .pd-library:disabled{opacity:.45}
.pm-details .pd-footer .pd-library>svg{transition:transform .15s ease}
.pm-details .pd-footer .pd-library[aria-expanded="true"]>svg{transform:rotate(180deg)}
.pm-details .pd-footer .pd-library:not(:disabled):hover{color:var(--ui-text-primary,#eee);background:color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 7%,transparent)}
.pm-details .pd-footer .pd-library:focus-visible{outline:2px solid var(--ui-accent);outline-offset:2px}
.pm-details .pd-footer .pd-library-menu{margin:2px 0 4px;padding:4px 6px;border-radius:8px;border:1px solid color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 8%,transparent);background:var(--pm-surface-card,#141414)}
.pm-details .pd-footer .pd-library-menu button{height:28px;margin:0;padding:0 8px;font-size:var(--pm-type-row,13.5px)}
.pm-details .pd-footer-ver{flex:none;font-size:var(--pm-type-note,12px);color:var(--ui-text-tertiary,#8a8a8a);font-variant-numeric:tabular-nums}
.pm-details .pd-group-body{padding-left:0}
/* One section header: left-aligned small-caps serif with subtle chevron. */
.pm-details.pm-details :is(h2:not(.workspace-activity__heading),.pm-controls-heading,.pd-group-toggle){display:flex!important;align-items:center;justify-content:flex-start;gap:7px;width:100%;min-height:0;margin:0 0 8px!important;padding:0!important;border:0!important;background:none;font:400 var(--pm-type-head,15px)/1.3 var(--t3-label-font,Michelangelus,Georgia,serif)!important;font-variant-caps:small-caps!important;letter-spacing:.045em!important;color:var(--pm-head-ink,#8f8f8f)!important;transition:color var(--motion-fast,120ms) var(--motion-ease,ease-out);text-align:left}
.pm-details.pm-details .pd-group-toggle::before{content:none}
.pm-details.pm-details .pm-controls-wrap{margin-top:6px;padding-bottom:4px}
.pm-details.pm-details .pd-group-label{flex:none}
.pm-details :is([data-slot="workspace-activity"],[data-slot="workspace-preview"]) .workspace-activity__toggle::after{content:var(--pd-count,"0");margin-left:auto;flex:none;color:var(--ui-text-tertiary,#999);font-size:var(--pm-type-row,13.5px);font-variant-numeric:tabular-nums}
.pm-details .workspace-activity h2.workspace-activity__heading{border:0!important;padding:0!important;margin:0!important}
.pm-details .workspace-activity,.pm-details .workspace-activity.pd-section{border:0!important}
.pm-details .workspace-changes .workspace-activity__summary{color:var(--ui-text-tertiary,#999);font-size:var(--pm-type-row,13.5px);opacity:1;font-variant-caps:normal;letter-spacing:0}
.pm-details .pd-group-toggle>svg{flex:none;transition:transform .15s ease}
/* Header: one row. Small-caps tabs, then settings. The hide button is the window's corner button (see WorkspaceTools). */
.pm-details.pm-details .pm-workspace-tools{align-items:center;gap:2px;margin:0 0 14px;border-radius:0;border-bottom:0;box-sizing:content-box}
.pm-details.pm-details .pd-tabs{gap:6px}
.pm-details.pm-details .pd-tab{padding:0 3px;font:400 var(--pm-type-row,13.5px)/1.25 var(--pm-field-font,var(--t3-label-font,Michelangelus,Georgia,serif));font-variant-caps:small-caps;letter-spacing:.045em;white-space:pre}
.pm-details.pm-details .pd-tabs{margin-right:auto}
.pm-details.pm-details .pd-corner{order:3;flex:none;width:20px;height:28px;pointer-events:none}
.pm-details.pm-details .pm-workspace-tools[data-corner="false"]>.pd-corner{display:none}
.pm-details.pm-details .pd-browser{order:2;display:inline-flex;align-items:center;justify-content:center;width:20px;height:28px;flex:none;padding:0;border:0;border-radius:5px;background:none;cursor:pointer;-webkit-app-region:no-drag}
/* The chat tab strip sets the line: 34px tall, centred 17px down. */
.pm-details.pm-details{padding-top:0}
.pm-details.pm-details .pm-workspace-tools:not([data-rows="2"]){height:34px}
.pm-details.pm-details .pm-workspace-tools:not([data-rows="2"]) :is(.pd-tabs,.pd-tab){height:34px}
.pm-details.pm-details .pm-workspace-tools[data-rows="2"]{margin-top:3px}
.pm-details.pm-details.pm-details .pd-tab{box-sizing:border-box;font-family:var(--pm-field-font,var(--t3-label-font,Michelangelus,Georgia,serif))!important} /* its face has its line centred on the capitals, so the words stand level with the icons and the chat tabs */
/* The three header icons share one colour; the native settings gear is matched to it below. */
.pm-details.pm-details .pd-browser{color:#a8a8a8;transition:color .12s ease}
.pm-details.pm-details .pd-browser:is(:hover,:focus-visible){color:#ededed}
.pm-details.pm-details .pd-browser:focus-visible{outline:2px solid var(--ui-accent);outline-offset:-2px}
.pm-details.pm-details .pm-workspace-tools:not([data-wrap="true"]),.pm-details.pm-details.pm-details .pm-workspace-tools .pd-tabs{gap:0} /* every icon in the header sits 20px from the next */
.pm-details.pm-details .pd-tabs{flex:1 1 auto;margin-right:0}
.pm-details.pm-details .pd-tab:not(.pd-tab-icon){margin-right:6px}
.pm-details.pm-details .pd-tab:not(.pd-tab-icon):not(:has(~ .pd-tab:not(.pd-tab-icon))){margin-right:auto}
.pm-details.pm-details.pm-details .pd-tab-icon{flex:none;width:20px;padding:0;color:#a8a8a8!important;transition:color .12s ease}
.pm-details.pm-details.pm-details .pd-tab-icon:is(:hover,:focus-visible){color:#ededed!important}
.pm-details.pm-details.pm-details .pd-tab-icon[aria-selected="true"]{color:#fff!important}
.pm-details .pd-tab-name{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
/* Narrowest sidebar stop: tighten the tabs so settings stays on the tab row instead of dropping under the hide button. */
@container(max-width:300px){.pm-details.pm-details .pm-workspace-tools{gap:0}.pm-details.pm-details .pd-tabs{gap:2px}.pm-details.pm-details .pd-tab{padding:0 2px}}
/* Icons on the second row, right-aligned with the settings cluster between them (see WorkspaceTools). */
.pm-details.pm-details .pm-workspace-tools[data-wrap="true"]{flex-wrap:wrap;align-content:flex-start;height:56px}
.pm-details.pm-details .pm-workspace-tools[data-wrap="true"]>.pd-tabs{flex:0 0 100%;margin-right:0}
.pm-details.pm-details .pm-workspace-tools[data-wrap="true"][data-corner="true"]>.pd-tabs{flex-basis:calc(100% - 20px)}
.pm-details.pm-details .pm-workspace-tools[data-wrap="true"]>.pd-corner{order:1}
.pm-details.pm-details .pm-workspace-tools[data-wrap="true"]>.pd-browser{margin-left:auto}
.pm-details :is(.pd-group-toggle,.pm-controls-heading)[aria-expanded="false"]>svg{transform:rotate(-90deg)}
.pm-details .pd-group-toggle:hover{color:#ededed!important}
.pm-details .pd-group[data-open="false"]>.pd-group-body{display:none}
.pm-details .pd-section[data-open="false"]>:not(.pd-sec-head){display:none!important}
.pm-details.pm-details :is(.pd-group-toggle,.pm-controls-heading){cursor:pointer}
.pm-details .pm-controls-heading>svg{flex:none;transition:transform .15s ease}
.pm-details .pm-controls-heading:hover{color:#ededed!important}
:root[data-pm-settings-folded] .pm-details .pm-controls-target{height:0!important}
:root:root:root:root:root[data-pm-settings-folded]:not([data-pm-settings-moving]) [data-slot="statusbar"]>div>:not([data-pm-native-control]):not(:has([data-pm-native-control])){display:none!important}
.pm-details .pd-library-menu{display:flex;flex-direction:column;margin:2px 0 0}
.pm-details .pd-library-menu button{height:30px;margin:0 -8px;padding:0 8px;border:0;border-radius:6px;background:none;color:var(--ui-text-secondary,#bbb);font:var(--pm-type-row,13.5px)/1.3 var(--t3-label-font,Michelangelus,Georgia,serif);text-align:left;cursor:pointer}
.pm-details .pd-library-menu button:hover{background:#151516;color:var(--ui-text-primary,#eee)}
.pm-details .pd-library-menu button:focus-visible{outline:2px solid var(--ui-accent);outline-offset:-2px}
.pm-details .pd-note{font-size:var(--pm-type-badge,11px);line-height:1.45;color:#777;margin:10px 0 0;overflow-wrap:anywhere}
.pm-details .pd-link-row{display:flex;align-items:center;gap:9px;width:100%;min-height:27px}
.pm-details .pd-link-row .pd-right{margin-left:auto;color:#888;font-size:var(--pm-type-row,13.5px)}
.pm-details .pd-output{display:flex;align-items:center;gap:12px;width:100%;min-height:31px}
.pm-details .pd-output>span:nth-child(2){flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pm-details .pd-output small{color:#888;font-size:var(--pm-type-note,12px)}
.pm-details .pd-confirm{padding:12px 0;color:#bbb;font-size:var(--pm-type-note,12px)}
.pm-details .pd-confirm>div{display:flex;gap:8px;margin-top:8px}
/* Status rows share the section gutters, including when a native value is unavailable. */
.pm-details :is(.pd-performance-row,.pd-environment-row){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,45%);align-items:center;gap:8px;min-height:28px;color:var(--ui-text-secondary,#bbb)}
.pm-details :is(.pd-performance-row,.pd-environment-row)>span{min-width:0;overflow-wrap:anywhere}
.pm-details :is(.pd-performance-row,.pd-environment-row)>:last-child{color:var(--ui-text-primary,#eee);text-align:end;min-width:0}
.pm-details :is(.pd-performance-row,.pd-environment-row)>.pd-native-slot{justify-content:flex-end;font:inherit}
.pm-details :is(.pd-performance-row,.pd-environment-row)>.pd-native-slot>.pd-muted{min-width:0;overflow-wrap:anywhere}
.pm-details .pd-performance-row{font-variant-numeric:tabular-nums}
@container(max-width:260px){.pm-details :is(.pd-performance-row,.pd-environment-row){grid-template-columns:minmax(0,1fr) minmax(0,50%)}}
.pm-details .pd-native-slot{position:relative;min-width:0;display:flex;align-items:center;font-size:var(--pm-type-note,12px)}
.pm-details .pd-section-heading{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:13px}
.pm-details .pd-section-heading h2{margin:0}
.pm-details .pd-section.pd-audio{padding-block:12px}
.pm-details .pd-audio .pd-section-heading{align-items:center;margin-bottom:2px}

.pm-details .pd-disclosure-section{padding:8px 0}
.pm-details .pd-disclosure{margin:0}
.pm-details .pd-disclosure>summary{display:grid;grid-template-columns:18px minmax(0,1fr) auto 10px;gap:8px;min-height:38px;padding:7px 10px;border-radius:7px}
.pm-details .pd-disclosure>summary::before{content:none}
.pm-details .pd-disclosure>summary::after{content:'›';font-size:18px;line-height:1;justify-self:end}
.pm-details .pd-disclosure[open]>summary::after{transform:rotate(90deg)}
.pm-details .pd-disclosure>summary:hover{background:#ffffff06}
.pm-details .pd-disclosure h2{margin:0;font-size:var(--pm-type-row,13.5px)}
.pm-details .pd-disclosure .pd-trailing{font-size:var(--pm-type-note,12px);color:var(--ui-text-quaternary,#888);text-align:right;font-variant-numeric:tabular-nums}
.pm-details .pd-disclosure-body{padding:5px 10px 10px 36px;font-size:var(--pm-type-note,12px);color:var(--ui-text-secondary,#bbb);overflow-wrap:anywhere}
.pm-details .pd-disclosure-body p{margin:4px 0 10px}
.pm-details .pd-secondary{padding:5px 0;font-size:var(--pm-type-note,12px);text-decoration:underline;text-underline-offset:3px}
.pm-details :is(.pd-output,.pd-link-row,.pd-disclosure>summary,.pd-secondary){box-sizing:border-box;width:calc(100% - 8px);margin:2px 4px;padding:8px 12px;border-radius:10px;text-align:left;background:transparent}
.pm-details :is(.pd-output,.pd-link-row,.pd-disclosure>summary,.pd-secondary):hover{background:color-mix(in srgb,var(--t3-fg,#f5f5f5) 5%,transparent)}
.pm-details :is(.pd-output,.pd-link-row,.pd-disclosure>summary,.pd-secondary):focus-visible{outline:1px solid var(--ui-accent,#346bf1);outline-offset:1px}
/* The view's name starts at the headings' edge at any width. */
.pm-details.pm-details.pm-details .pd-tab:not(.pd-tab-icon):first-child{padding-left:0}
@container(max-width:260px){.pm-details .pd-workspace-frame{padding-right:12px}.pm-details .pd-row{grid-template-columns:9px minmax(0,1fr) 43px 38px;column-gap:7px;font-size:12px}.pm-details .pd-env{font-size:13px}.pm-details .pd-compact{flex-wrap:wrap}}
/* One rhythm: every section is a 28px heading over its body, 12px from the next, no rules between. */
.pm-details.pm-details .pd-scroll-body>.pd-section,.pm-details.pm-details .pd-scroll-body>.pd-section[data-open="false"]{margin:0 0 12px;padding:0;border:0}
.pm-details.pm-details .pd-scroll-body>.pd-section :is(.pd-group-toggle,.pm-controls-heading){min-height:28px;margin:0!important}
.pm-details.pm-details .pm-controls-wrap{margin:12px 0 0;padding:0}
.pm-details.pm-details :is(.pd-group-toggle,.pm-controls-heading):hover{background:none;color:#c4c4c4!important}
/* The face sits high in its line box: bring icons and dots up to its optical middle. */
.pm-details :is(.pd-group-toggle,.pm-controls-heading)>svg{translate:0 -2px}
.pm-details .pd-library>svg{translate:0 -1.5px}
/* A row or button with an icon takes the cut whose line is centred on its capitals: nothing to nudge. */
.pm-details.pm-details.pm-details :is(.pd-source-item,.pd-btn-quiet,.pd-bd-card .pd-row,.pd-live-row1,.pd-live-row2>[data-pm-cache]),.pm-details.pm-details.pm-details :is(.pd-source-item,.pd-btn-quiet,.pd-bd-card .pd-row,.pd-live-row1) :not(svg,svg *){font-family:var(--pm-field-font,inherit)!important;line-height:18px}
/* Folds: height and opacity, only on the section that folds and only while it does (data-pm-fold on
   its box, set on the click). The rest of the column is neither clipped nor animated. */
@media(prefers-reduced-motion:no-preference){
.pm-details.pm-details :is(.pd-group-toggle,.pm-controls-heading)>svg{transition:transform var(--pm-fold-time) var(--pm-fold-ease)}
.pm-details{--pm-fold-time:280ms;--pm-fold-ease:cubic-bezier(.32,.72,0,1)}
.pm-details :is(.pd-section[data-pm-fold]>:not(.pd-sec-head):not(.pd-group):not(.pm-controls-wrap),.pd-group[data-pm-fold]>.pd-group-body,.pm-controls-wrap[data-pm-fold]>.pm-controls-target){interpolate-size:allow-keywords;overflow-x:visible;overflow-y:clip;transition:height var(--pm-fold-time) var(--pm-fold-ease),margin var(--pm-fold-time) var(--pm-fold-ease),padding var(--pm-fold-time) var(--pm-fold-ease),opacity var(--pm-fold-time) var(--pm-fold-ease),display var(--pm-fold-time) allow-discrete}
.pm-details :is(.pd-section[data-pm-fold][data-open="false"]>:not(.pd-sec-head),.pd-group[data-pm-fold][data-open="false"]>.pd-group-body){height:0!important;min-height:0!important;margin-block:0!important;padding-block:0!important;opacity:0}
@starting-style{.pm-details :is(.pd-section[data-pm-fold][data-open="true"]>:not(.pd-sec-head):not(.pd-group):not(.pm-controls-wrap),.pd-group[data-pm-fold][data-open="true"]>.pd-group-body){height:0!important;min-height:0!important;margin-block:0!important;padding-block:0!important;opacity:0}}
/* The app's own controls shown in a section are laid over it, so its fold cannot cut them:
   cutAtFold does, in every frame. */
:root:root:root[data-pm-folding] [data-pm-native-control][data-pm-fold-cut]{visibility:visible!important;pointer-events:auto!important;clip-path:inset(0 0 var(--pm-fold-cut,0px) 0)!important;opacity:var(--pm-fold-ink,1)}
}
`
// The column has one width, its smallest: no drag, saved size or app layout makes it wider.
const CONTEXT_WIDTH = '248px'
// The right column's track in the unified row.
const RIGHT_TRACK='[data-tree-split]>div:has(>[data-tree-split="pm-right-column"])'
// The column in that track, without the :has() (nothing may stand under one), with the same weight.
const RIGHT_COLUMN='[data-tree-split]>div>[data-tree-split="pm-right-column"][data-tree-split]'
const ISLAND_CSS = `
/* The Workspace disclosure replaces the native sidebar toggle in this header only. */
:root[data-pm-session-chat="true"][data-pm-tools-active="true"] [data-titlebar-cluster="right"] > button:is([aria-label="Layout editor"],[aria-label="HUD mode"],[aria-label="Swap sidebar sides"],[data-tour="right-pane-toggle"]) {display:none!important}
[data-tree-split] > div:has(> [data-tree-split="pm-right-column"]):not([data-side-closed]) { min-width:${CONTEXT_WIDTH}!important; max-width:${CONTEXT_WIDTH}!important; }
/* The sidebar's button, in the window's corner: over the columns, under the app's sheets and overlays (z 50). */
.pm-right-corner{position:fixed;top:calc(5px + var(--pm-top-air,0px));z-index:49;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:5px;background:none;color:#a8a8a8;cursor:pointer;transition:color .12s ease;-webkit-app-region:no-drag}
.pm-right-corner:is(:hover,:focus-visible){color:#ededed}
.pm-right-corner:focus-visible{outline:2px solid var(--ui-accent);outline-offset:-2px}
/* The app's own controls shown in the column are drawn over it, so its edge cannot clip them: while
   it moves they are cut there by cutAtEdge. */
:root[data-pm-right-motion]:not([data-side-glide]) :is([data-pm-native-control],[data-pm-slide-pinned]){clip-path:inset(0 var(--pm-slide-cut,0px) 0 0)!important}
:root ${RIGHT_TRACK}{anchor-name:--pm-right-track}
/* The right column's fold and unfold (moveRightColumn), at the pace of the app's own side columns. An app
   that glides (data-side-glide) takes this transition as its clock and moves the column itself. */
:root[data-pm-right-motion] [data-tree-split] > div:has(> [data-tree-split="pm-right-column"]) {
  overflow:clip;
  transition:flex-basis var(--motion-side,320ms) var(--motion-side-ease,cubic-bezier(.32,.72,0,1)),min-width var(--motion-side,320ms) var(--motion-side-ease,cubic-bezier(.32,.72,0,1));
}
@media(prefers-reduced-motion:reduce){:root[data-pm-right-motion] [data-tree-split] > div:has(> [data-tree-split="pm-right-column"]){transition:none}}
[data-tree-split="pm-right-column"] {
  box-sizing:border-box;margin:8px 10px 8px 6px;min-width:0;min-height:0;
  border:1px solid color-mix(in srgb,var(--t3-fg,#f5f5f5) 16%,transparent);
  border-radius:calc(22px * var(--pm-corner-k, 1));overflow:hidden; /* x --pm-corner-k: the theme's squircle switch */
  background:var(--t3-frost-fill,rgba(17,17,17,.48));
  -webkit-backdrop-filter:var(--t3-frost-filter,blur(24px));
  backdrop-filter:var(--t3-frost-filter,blur(24px));
}
/* Match the chat tab strip and the left sidebar's section labels. */
:root:is([data-hermes-theme="arcadia-theme"],[data-hermes-theme^="arcadia-theme-accent-"]) .pm-workspace-tools .pd-tab[aria-selected="true"] {
  background:transparent!important;border-radius:0;box-shadow:none;color:#fff;
}
:root:is([data-hermes-theme="arcadia-theme"],[data-hermes-theme^="arcadia-theme-accent-"]) .pm-workspace-tools .pd-tab[aria-selected="false"] {color:var(--pm-head-ink,#8f8f8f)}
:root:is([data-hermes-theme="arcadia-theme"],[data-hermes-theme^="arcadia-theme-accent-"]) .pm-controls-heading {
  font-family:var(--t3-label-font);font-variant-caps:small-caps;letter-spacing:.045em;color:color-mix(in srgb,var(--t3-fg) 78%,transparent);border-bottom:1px solid color-mix(in srgb,var(--t3-fg) 12%,transparent)
}
:root:is([data-hermes-theme="arcadia-theme"],[data-hermes-theme^="arcadia-theme-accent-"])[data-pm-controls-active="true"] [data-slot="statusbar"] {
  /* No rule may reach down from a :has(), so the button that has one says so to its children. */
  & button:has(.font-mono.tabular-nums) {--pm-reading:1}
  & button > .font-semibold.font-semibold {font-family:var(--t3-label-font)!important;font-size:12px!important;font-weight:400!important}
  @container style(--pm-reading:1) {
    & button .font-mono.font-mono.font-mono {font-family:var(--t3-label-font)!important;font-size:12px!important;font-weight:400!important;text-align:left;width:auto!important}
  }
  & button.text-primary:has(> .truncate) {color:var(--t3-fg)!important;--pm-picked:1}
  @container style(--pm-picked:1) {
    & button.text-primary.text-primary > svg {color:var(--ui-accent,var(--t3-primary))}
  }
  & button.text-primary.text-primary:hover > .truncate {text-decoration:underline;text-underline-offset:3px}
}
[data-tree-split="pm-right-column"]:hover {
  border-color:color-mix(in srgb,var(--t3-fg,#f5f5f5) 24%,transparent);
}
[data-tree-split="pm-right-column"] :is(.pm-details,.pm-controls-target) {
  background:transparent;-webkit-backdrop-filter:none;backdrop-filter:none;
}
[data-tree-split="pm-right-column"] :is([data-tree-group],[data-panel-header],aside,[data-slot="sidebar"]) {
  background-color:transparent;
}
@media(prefers-reduced-transparency:reduce) {
  [data-tree-split="pm-right-column"] {background:#111;-webkit-backdrop-filter:none;backdrop-filter:none}
}
`
const CONTROLS_CSS = `
.pm-controls-wrap{width:100%;margin-top:8px;padding-bottom:14px}
.pm-controls-heading{display:none;min-height:18px;color:var(--ui-text-secondary,#bbb);font-size:12px;line-height:18px;padding:0 7px 3px;margin:0 0 4px}
.pm-controls-wrap:has(>.pm-controls-target[data-active="true"])>.pm-controls-heading{display:block}
.pm-controls-target{anchor-name:--pm-live-controls;width:100%}
.pm-controls-target[data-active="true"]{height:var(--pd-inline-settings-height,128px)}
@supports (position-anchor: --pm-live-controls) {
  /* Never clip or anchor-hide [data-slot="statusbar"] itself: projected
     NativeSlot controls (Audio, Current turn, Environment) are its DOM
     descendants and would disappear whenever App settings scrolls off-screen
     or outside their slot bounds. Clip only non-projected inline items. */
  :root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] {
    position:fixed;position-anchor:--pm-live-controls;position-visibility:always;
    inset:auto;left:anchor(left);top:anchor(top);width:anchor-size(width);height:auto;
    z-index:30;box-sizing:border-box;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:minmax(28px,max-content);align-content:start;align-items:center;
    gap:4px 8px;padding:0;overflow:visible;border:0;background:transparent;pointer-events:none;
    font-family:var(--t3-label-font,Michelangelus,Georgia,serif);font-size:13px;
  }
  :root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"]>div {
    display:contents;
  }
  :root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"]>div>:not([data-pm-native-control]):not(:has([data-pm-native-control])) {
    clip-path:inset(var(--pd-item-clip-top,100%) var(--pm-slide-cut,0px) var(--pd-item-clip-bottom,0px) 0);
    pointer-events:auto;
  }
  /* Keep native metrics out of App settings, including the em dashes
     Hermes renders for a fresh draft. Retain the adjacent Usage menu.
     A scoped selector also handles remounts without a statusbar observer. */
  :root[data-pm-controls-active="true"] [data-slot="statusbar"]>div:last-child>:is(div,button):has(>svg:is(.lucide-zap,.tabler-icon-bolt,.lucide-layers,.lucide-layers-3,.tabler-icon-layers-intersect-2)),
  :root[data-pm-controls-active="true"] [data-slot="statusbar"]>div:last-child>button[aria-haspopup="menu"]:not([data-pm-setting]):not(:has(svg)):has(+ :is(div,button)>svg:is(.lucide-layers,.lucide-layers-3,.tabler-icon-layers-intersect-2)) {display:none!important}
  /* Do not hide unknown plugin menus just because they have two labels. */
  :root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-pm-context-duplicate],
  :root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-pm-cache-duplicate] {display:none}
  :root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] :is(button,a) {
    height:28px;min-height:28px;min-width:0;max-width:100%;padding-inline:7px;border-radius:7px;font-size:12px;justify-content:flex-start;
  }
  :root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"]>div>div {height:28px;min-height:28px;min-width:0;max-width:100%;align-items:center;align-self:start}
  :root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"]>div>:has(>[data-pm-native-control]) {display:contents}
  :root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"]>div>:is(button,a,div) {overflow:hidden}
  /* App settings reads like Environment: one row per item, label left, value right. */
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] {grid-template-columns:minmax(0,1fr);gap:0}
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] [data-pm-setting] {
    display:flex!important;align-items:center;justify-content:flex-end!important;gap:7px;width:100%!important;max-width:100%!important;height:auto!important;min-height:30px!important;
    padding:3px 0!important;border-radius:6px;font:400 var(--pm-type-row,13.5px)/1.3 var(--t3-label-font,Michelangelus,Georgia,serif)!important;color:var(--ui-text-secondary,#bbb);text-align:right;
  }
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] [data-pm-setting] :not([class*="codicon"]):not(svg):not(svg *) {font-family:inherit!important;font-size:inherit!important}
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] [data-pm-setting-wrap] {display:block!important;width:100%!important;max-width:100%!important;height:auto!important;min-height:30px!important;overflow:visible!important}
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] [data-pm-setting]::before {
    content:attr(data-pm-setting);margin-right:auto;flex:none;align-self:flex-start;padding-top:3px;font:400 var(--pm-type-row,13.5px)/1.3 var(--t3-label-font,Michelangelus,Georgia,serif);color:var(--ui-text-primary,#eee);text-align:left;
  }
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] [data-pm-setting]>* {flex:0 0 auto!important;margin-inline:0!important}
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] [data-pm-value] {font-size:0!important}
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] [data-pm-value]>* {display:none!important}
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] [data-pm-value]::after {content:attr(data-pm-value);white-space:pre;font:400 var(--pm-type-row,13.5px)/1.45 var(--t3-label-font,Michelangelus,Georgia,serif);text-align:right}
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] [data-pm-update]::after {color:var(--ui-accent,#346bf1)}
  :root:root[data-pm-controls-active="true"][data-pm-controls-active="true"] [data-slot="statusbar"] :is(button,a)[data-pm-setting]:hover {background:#151516}
}
`
// Section folds: every right-sidebar section collapses from its header, and stays that way across reloads.
const FOLD_KEY='pm-right-folds'
const readFolds=()=>{try{return JSON.parse(localStorage.getItem(FOLD_KEY))||{}}catch{return {}}}
function useFold(id,defaultOpen=true){
  const [open,setOpen]=useState(()=>{const saved=readFolds()[id];return saved===undefined?defaultOpen:saved!==false})
  const toggle=()=>setOpen(value=>{const next=!value;try{const all=readFolds();all[id]=next;localStorage.setItem(FOLD_KEY,JSON.stringify(all))}catch{}return next})
  return [open,toggle]
}
// Marks a section as folding for the length of the fold, before React commits the change.
const FOLD_MS=280,folding=new Map()
let foldFrame=0
// The theme names models for the chat input; use the same words here, or the id without it.
const modelLabel=id=>{try{return globalThis.pmModelLabel?.(id)||id}catch{return id}}
// The controls of Environment (and the terminal's) are the app's own, laid over their rows: each is cut
// where the folding section ends, in the frame that draws that height.
function cutAtFold(){
  for(const box of folding.keys())for(const slot of box.querySelectorAll('.pd-native-slot')){
    const control=document.querySelector(`[data-pm-native-control="${slot.dataset.kind}"]`),body=slot.closest('.pd-group-body,.pd-section>:not(.pd-sec-head)'),view=slot.closest('.pd-scroll-body,.pm-details')
    if(!control||!body||!view)continue
    const r=slot.getBoundingClientRect(),v=view.getBoundingClientRect(),left=Math.min(body.getBoundingClientRect().bottom,v.bottom)-r.top
    if(!r.height||left<=0||r.top<v.top-1){control.style.setProperty('--pm-fold-cut','100%');control.setAttribute('data-pm-fold-cut','');continue}
    control.style.setProperty('--pm-fold-cut',`${Math.max(0,r.height-left)}px`);control.style.setProperty('--pm-fold-ink',getComputedStyle(body).opacity);control.setAttribute('data-pm-fold-cut','')
  }
}
const followFold=()=>{cutAtFold();foldFrame=folding.size?requestAnimationFrame(followFold):0}
function endFold(box){
  clearTimeout(folding.get(box));folding.delete(box);box.removeAttribute('data-pm-fold')
  if(box.matches('.pm-controls-wrap'))document.documentElement.removeAttribute('data-pm-settings-moving')
  if(folding.size)return
  cancelAnimationFrame(foldFrame);foldFrame=0;document.documentElement.removeAttribute('data-pm-folding')
  for(const control of document.querySelectorAll('[data-pm-fold-cut]')){control.removeAttribute('data-pm-fold-cut');control.style.removeProperty('--pm-fold-cut');control.style.removeProperty('--pm-fold-ink')}
}
const markFold=event=>{
  const box=event.currentTarget?.closest?.('.pm-controls-wrap,.pd-group,.pd-section')
  if(!box?.closest('.pm-details')||globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return
  clearTimeout(folding.get(box));box.setAttribute('data-pm-fold','');document.documentElement.setAttribute('data-pm-folding','')
  if(box.matches('.pm-controls-wrap'))document.documentElement.setAttribute('data-pm-settings-moving','')
  folding.set(box,setTimeout(()=>endFold(box),FOLD_MS+60))
  if(!foldFrame)foldFrame=requestAnimationFrame(followFold)
}
// Rows that arrive in an open section ease in: its height runs from what it was to what they need.
function useEasedRows(ref,rows){
  const drawn=useRef(rows)
  // Read while rendering, when the page still shows the old rows.
  const before=drawn.current===rows?0:ref.current?.getBoundingClientRect().height||0
  useLayoutEffect(()=>{
    const el=ref.current,changed=drawn.current!==rows
    drawn.current=rows
    if(!el||!changed||before<1||el.closest('[data-pm-fold]')||globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return
    const height=el.getBoundingClientRect().height
    if(Math.abs(height-before)>=2)el.animate([before,height].map(h=>({height:`${h}px`,overflowX:'visible',overflowY:'clip'})),{duration:FOLD_MS,easing:'cubic-bezier(.32,.72,0,1)'})
  })
}
function FoldSection({id,defaultOpen=true,...props}){
  return jsx(SectionBody,{...props,fold:useFold(id,defaultOpen)})
}
function SectionBody({fold:[open,toggle],label,className,attrs,children}){
  return jsxs('section',{className:'pd-section'+(className?' '+className:''),'data-open':String(open),...attrs,children:[jsxs('button',{type:'button',className:'pd-group-toggle pd-sec-head','aria-expanded':open,onClick:event=>{markFold(event);toggle()},children:[jsx('span',{className:'pd-group-label',children:label}),jsx('svg',{width:10,height:10,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,children:jsx('path',{d:'m6 9 6 6 6-6'})})]},'fold-head')].concat(children)})
}
// Ref-counted root data flags replace :root:has(...) selectors (which otherwise force Blink
// to invalidate and restyle the entire DOM on every text-input or subtree mutation).
const rootFlagHolders=new Map()
const holdRootFlag=(attr,token,on)=>{
  let set=rootFlagHolders.get(attr)
  if(!set){set=new Set();rootFlagHolders.set(attr,set)}
  if(on)set.add(token);else set.delete(token)
  const root=document.documentElement
  if(set.size){if(root.getAttribute(attr)!=='true')root.setAttribute(attr,'true')}
  else root.removeAttribute(attr)
}
// One shared rAF-batched watcher for [data-slot="statusbar"] instead of 8 document.body observers.
const statusbarSubs=new Set()
let statusbarBar=null,statusbarFrame=0,statusbarInner=null,statusbarMount=null
const flushStatusbar=()=>{statusbarFrame=0;for(const fn of [...statusbarSubs])fn()}
const scheduleStatusbar=()=>{if(!statusbarFrame&&statusbarSubs.size)statusbarFrame=requestAnimationFrame(flushStatusbar)}
const bindStatusbar=()=>{
  statusbarInner?.disconnect();statusbarMount?.disconnect()
  if(!statusbarSubs.size){statusbarBar=null;return}
  statusbarBar=document.querySelector('[data-slot="statusbar"]')
  if(statusbarBar){
    statusbarInner??=new MutationObserver(scheduleStatusbar)
    statusbarInner.observe(statusbarBar,{childList:true,subtree:true})
    statusbarMount??=new MutationObserver(()=>{if(!statusbarBar?.isConnected)bindStatusbar()})
    for(let n=statusbarBar.parentElement;n;n=n.parentElement)statusbarMount.observe(n,{childList:true})
  }else{
    statusbarMount??=new MutationObserver(()=>{if(document.querySelector('[data-slot="statusbar"]'))bindStatusbar()})
    statusbarMount.observe(document.body,{childList:true,subtree:true})
  }
  scheduleStatusbar()
}
const watchStatusbar=fn=>{
  statusbarSubs.add(fn)
  if(statusbarSubs.size===1)bindStatusbar()
  fn()
  return()=>{
    statusbarSubs.delete(fn)
    if(!statusbarSubs.size){cancelAnimationFrame(statusbarFrame);statusbarFrame=0;statusbarInner?.disconnect();statusbarMount?.disconnect();statusbarBar=null}
  }
}
function InlineSettings(){
  const ref=useRef(null),[open,toggle]=useFold('app-settings',false)
  useLayoutEffect(()=>{const root=document.documentElement;root.toggleAttribute('data-pm-settings-folded',!open);return()=>root.removeAttribute('data-pm-settings-folded')},[open])
  useLayoutEffect(()=>{
    const selector='[data-slot="statusbar"]'
    const slot=ref.current,body=slot?.closest('.pd-scroll-body')
    if(!body||!globalThis.CSS.supports('position-anchor','--pm-live-controls'))return
    let bar=null
    const tagged=new Set(),clipped=new Set(),named=new Set()
    const clearItem=node=>{node.style.removeProperty('--pd-item-clip-top');node.style.removeProperty('--pd-item-clip-bottom');clipped.delete(node)}
    const isProjected=node=>node.hasAttribute('data-pm-native-control')||!!node.querySelector('[data-pm-native-control]')
    // CSS anchors position the native footer. Clip each non-projected inline
    // item to the scroll body individually — never the statusbar container
    // itself — so projected NativeSlot controls stay visible across scroll.
    const layout=()=>{
      if(!bar){holdRootFlag('data-pm-controls-active',slot,false);return}
      const view=body.getBoundingClientRect()
      const active=view.width>0&&view.height>0&&!slot.closest('[hidden],[inert],[data-pane-hidden]')
      // While the section folds, its rows end where it does.
      const end=slot.closest('[data-pm-fold]')?Math.min(view.bottom,slot.getBoundingClientRect().bottom):view.bottom
      slot.dataset.active=String(active)
      holdRootFlag('data-pm-controls-active',slot,active)
      if(!active)return
      const rect=slot.getBoundingClientRect(),barRect=bar.getBoundingClientRect(),height=barRect.height
      if(height>=0)slot.style.setProperty('--pd-inline-settings-height',`${height}px`)
      const dy=rect.top-barRect.top
      const seen=new Set()
      for(const item of bar.querySelectorAll(':scope>div>*')){
        if(isProjected(item)){if(clipped.has(item))clearItem(item);continue}
        seen.add(item);clipped.add(item)
        const r=item.getBoundingClientRect(),top=r.top+dy,bottom=top+r.height
        if(r.height<=0||bottom<=view.top||top>=end){
          item.style.setProperty('--pd-item-clip-top','100%')
          item.style.setProperty('--pd-item-clip-bottom','0px')
        }else{
          item.style.setProperty('--pd-item-clip-top',`${Math.max(0,view.top-top)}px`)
          item.style.setProperty('--pd-item-clip-bottom',`${Math.max(0,bottom-end)}px`)
        }
      }
      for(const item of [...clipped])if(!seen.has(item))clearItem(item)
      if(rightMoving.get())cutAtEdge()
    }
    const sync=()=>{
      const next=new Set()
      for(const node of bar?.querySelectorAll(':scope>div:last-child>button[aria-haspopup="menu"]')||[]){
        const spans=[...node.children].filter(child=>child.matches('span.truncate'))
        if(spans.length===2&&/^\[[█░]{10}\]\s*~?\d{1,3}%/.test(spans[1].textContent||'')){next.add(node);node.toggleAttribute('data-pm-context-duplicate',true)}
      }
      for(const node of tagged)if(!next.has(node))node.removeAttribute('data-pm-context-duplicate')
      tagged.clear();for(const node of next)tagged.add(node)
      // Name each remaining item so it can sit in a labelled row. Unknown items keep
      // their own look and simply take a full row.
      const put=(node,key,value)=>{if(value==null){if(node.hasAttribute(key))node.removeAttribute(key)}else if(node.getAttribute(key)!==value)node.setAttribute(key,value)}
      for(const node of bar?.querySelectorAll(':scope>div>*')||[]){
        if(isProjected(node))continue
        const text=(node.textContent||'').trim(),hint=`${node.getAttribute('aria-label')||''} ${node.title||''}`
        let label=null,value=null,update=null
        if(/accent/i.test(hint)||/^#[0-9a-f]{6}$/i.test(text))label='Accent'
        else if(/^ts\b/i.test(text)){label='Tailscale';const state=text.replace(/^ts\s*/i,'');value=state?state[0].toUpperCase()+state.slice(1):null}
        else if(node.querySelector('svg[class*="hash"]')||/^v?\d+\.\d+\.\d+/.test(text)){label='Version';const m=text.match(/(\d+\.\d+\.\d+)/);if(m){update=/update/i.test(text)?'':null;value=m[1]+(update===''?'\nUpdate available':'')}}
        else if(/^US(\b|…|⚠)/.test(text)){label='Usage';if(text==='US')value='View'}
        else if(/^cache\s+(warm|cold|live)/i.test(text)||/prompt\s+cache/i.test(hint)){node.setAttribute('data-pm-cache-duplicate','');continue}
        else if(node.querySelector('.codicon-home'))label='Workspace'
        else if(node.matches('[data-slot="profile-switcher"]')||node.querySelector('svg[class*="home"],svg[class*="house"]'))label='Profile'
        // The profile switcher is a wrapper around its button: label the button, widen the wrapper.
        const inner=label==='Profile'&&!node.matches('button')?node.querySelector('button'):null
        if(inner){put(node,'data-pm-setting-wrap','');put(node,'data-pm-setting',null);put(inner,'data-pm-setting',label);named.add(inner)}
        else put(node,'data-pm-setting',label)
        put(node,'data-pm-value',value);put(node,'data-pm-update',update);named.add(node)
      }
    }
    const meter=new MutationObserver(()=>{sync();layout()})
    const resize=new ResizeObserver(layout);resize.observe(body);resize.observe(slot)
    // The chat's own sections are built anew for every chat, while these rows stay: watch the ones that are there.
    const sections=new Set()
    const watchSections=()=>{
      for(const section of sections)if(section.parentElement!==body){resize.unobserve(section);sections.delete(section)}
      for(const section of body.children)if(!sections.has(section)){sections.add(section);resize.observe(section)}
    }
    const arrivals=new MutationObserver(watchSections);arrivals.observe(body,{childList:true});watchSections()
    const focus=event=>{
      if(slot.dataset.active!=='true')return
      const item=event.target?.closest?.('[data-slot="statusbar"]>div>*')
      if(!item||isProjected(item))return
      const view=body.getBoundingClientRect(),r=item.getBoundingClientRect()
      if(r.top<view.top)body.scrollTop+=r.top-view.top-4
      else if(r.bottom>view.bottom)body.scrollTop+=r.bottom-view.bottom+4
    }
    const release=()=>{
      if(!bar)return
      resize.unobserve(bar);bar.removeEventListener('focusin',focus)
      bar.style.removeProperty('--pd-settings-clip-top');bar.style.removeProperty('--pd-settings-clip-bottom')
      for(const item of [...clipped])clearItem(item)
    }
    // Watch direct ancestors only for removal/replacement of the bar, not transcript edits.
    const mount=new MutationObserver(()=>{if(!bar?.isConnected)bind()})
    const bind=()=>{
      mount.disconnect();meter.disconnect();release();bar=document.querySelector(selector)
      if(bar){resize.observe(bar);bar.addEventListener('focusin',focus);meter.observe(bar,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['data-pm-native-control']});for(let n=bar.parentElement;n;n=n.parentElement)mount.observe(n,{childList:true})}
      else{mount.observe(document.body,{subtree:true,childList:true});layout()}
      // A bar just observed is measured by the observer itself, in this same frame once the page is laid out and
      // before it is drawn. Measuring it here would lay the whole window out in the middle of building it.
      sync()
    }
    body.addEventListener('scroll',layout,{passive:true});bind()
    return()=>{holdRootFlag('data-pm-controls-active',slot,false);body.removeEventListener('scroll',layout);release();arrivals.disconnect();resize.disconnect();mount.disconnect();meter.disconnect();tagged.forEach(node=>node.removeAttribute('data-pm-context-duplicate'));named.forEach(node=>['data-pm-setting','data-pm-setting-wrap','data-pm-value','data-pm-update'].forEach(key=>node.removeAttribute(key)))}
  },[])
  return jsxs('div',{className:'pm-controls-wrap',children:[
    jsxs('button',{type:'button',className:'pm-controls-heading','aria-expanded':open,onClick:event=>{markFold(event);toggle()},children:[jsx('span',{children:'App settings'}),jsx('svg',{width:10,height:10,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,children:jsx('path',{d:'m6 9 6 6 6-6'})})]}),
    jsx('div',{ref,className:'pm-controls-target'}),
    jsx('style',{children:CONTROLS_CSS})
  ]})
}
const unifiedLayout={type:'split',id:'pm-unified-root',orientation:'row',weights:[.18,.60,.22],children:[
  {type:'group',id:'pm-sessions',panes:['sessions'],active:'sessions'},
  {type:'group',id:'pm-workspace',panes:['workspace'],active:'workspace'},
  {type:'split',id:'pm-right-column',orientation:'column',weights:[.62,.17,.17,.38],children:[
    {type:'group',id:'pm-details-group',panes:[`${ID}:panel`],active:`${ID}:panel`},
    {type:'group',id:'pm-files-group',panes:['files'],active:'files',minimized:true},
    {type:'group',id:'pm-review-group',panes:['review'],active:'review',minimized:true},
    {type:'group',id:'pm-terminal-group',panes:['terminal'],active:'terminal',minimized:true}
  ]}
]}
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0
const count = value => !finite(value) ? '0' : value >= 1e6 ? `${(value / 1e6).toFixed(1).replace(/\.0$/, '')}M` : value >= 1000 ? `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(Math.round(value))
const icons = {
  device: ['M5 3h14v12H5z','M2 18h20l-1 3H3z'], folder: ['M3 5h7l3 3h8v12H3z'],
  gear: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8','M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z'],
  server: ['M4 3h16v18H4z','M4 12h16','M8 7h3','M8 17h3'], output: ['M8 3h12v15H8z','M4 7h4v14h8v-3']
}
const Icon = ({name}) => jsx('span',{className:'pd-icon','aria-hidden':true,children:jsx('svg',{viewBox:'0 0 24 24',children:(icons[name]||icons.output).map((d,i)=>jsx('path',{d},i))})})
function normalizeCategories(breakdown) {
  const raw=Array.isArray(breakdown?.categories)?breakdown.categories.filter(c=>finite(c?.tokens)&&typeof c.label==='string'):[]
  if (!raw.length) return []
  const appearance = c => {
    const byId={conversation:[0,'#e65c57'],messages:[0,'#e65c57'],tool_definitions:[1,'#ed681e'],system_tools:[1,'#ed681e'],mcp_tools:[1,'#ed681e'],system_prompt:[2,'#04a889'],memory:[3,'#d59600'],subagent_definitions:[4,'#338ced'],agents:[4,'#338ced']}
    if(byId[c.id])return byId[c.id]
    const key=`${c.id} ${c.label}`.toLowerCase()
    if(/conversation|messages|history/.test(key))return [0,'#e65c57']
    if(/subagent|agent.*definition/.test(key))return [4,'#338ced']
    if(/mcp.*tool/.test(key))return [1,'#ed681e']
    if(/tool/.test(key))return [1,'#ed681e']
    if(/system/.test(key))return [2,'#04a889']
    if(/memory/.test(key))return [3,'#d59600']
    if(/agent/.test(key))return [4,'#338ced']
    if(/skill/.test(key))return [5,'#999']
    if(/mcp/.test(key))return [6,'#999']
    return [8,/^#[0-9a-f]{3,8}$/i.test(c.color||'')?c.color:'#999']
  }
  return raw.map(c=>{const [order,color]=appearance(c);return {...c,color,order}}).sort((a,b)=>a.order-b.order)
}
function MeterRow({label,tokens,color,max}) {
  return jsxs('div',{className:'pd-row',children:[jsx('span',{className:'pd-swatch',style:{background:color}}),jsx('span',{className:'pd-label',children:label}),jsx('span',{className:'pd-number',children:count(tokens)}),jsx('span',{className:'pd-number pd-percent',children:finite(tokens)&&max>0?`${(tokens/max*100).toFixed(1)}%`:'0%'})]})
}
async function ownerRoute(owner) {
  const routes=await host.profileRoutes()
  const matches=routes.filter(r=>(r.connectionId||'local')===(owner.connectionId||'local')&&r.profile===owner.profile)
  if(matches.length!==1)throw new Error('Session connection is unavailable.')
  return matches[0]
}
// Coalesce concurrent lookups only. Every later read and every mutation
// resolves its route afresh and rechecks the current pane before dispatch.
const resolvingRoutes=new Map()
function readRoute(owner){
  const key=ownerKey(owner)
  if(!resolvingRoutes.has(key)){
    const pending=ownerRoute(owner).finally(()=>resolvingRoutes.delete(key))
    resolvingRoutes.set(key,pending)
  }
  return resolvingRoutes.get(key)
}
async function requestOwned(owner,method,params={},timeout,guard=()=>true) {
  const route=await (method==='session.compress'?ownerRoute(owner):readRoute(owner))
  if(!guard())throw new Error('Session focus changed before dispatch.')
  return host.requestProfile(route,method,params,timeout)
}
// Native CSS anchors track scrolling/layout in Chromium, not in React frames.
// Observe only clipping boundaries; never write scroll coordinates from JS.
function useRowVisibility(ref,active=true){
  const [visible,setVisible]=useState(false)
  useLayoutEffect(()=>{
    if(!active){setVisible(false);return}
    const node=ref.current,root=node?.closest('.pd-scroll-body,.pm-details')
    if(!node||!root)return
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting&&entry.intersectionRatio>=0.999),{root,threshold:[0,0.999,1]})
    observer.observe(node)
    return()=>observer.disconnect()
  },[active])
  return visible
}
const sidebarStates=new Map(),freshSidebar={view:'workspace',workspace:false,files:false,terminal:false}
const sidebarTabs=[['workspace','Workspace'],['files','Files & Review'],['terminal','Terminal']]
// Files and Terminal are drawn, beside the browser's button; their names stay for the tooltip and assistive tech.
const TAB_ICONS={
  files:['M2.2 12V4.6c0-.6.4-1 1-1h2.9l1.5 1.6h5.2c.6 0 1 .4 1 1V12c0 .6-.4 1-1 1H3.2c-.6 0-1-.4-1-1z'],
  terminal:['M4.2 3h7.6A2.2 2.2 0 0 1 14 5.2v5.6a2.2 2.2 0 0 1-2.2 2.2H4.2A2.2 2.2 0 0 1 2 10.8V5.2A2.2 2.2 0 0 1 4.2 3z','M4.9 6.2 6.7 8 4.9 9.8','M8.3 10h2.7']
}
function sidebarGroups(){
  const split=document.querySelector('[data-tree-split="pm-right-column"]')
  if(!split||!split.closest('[data-tree-split="pm-unified-root"]'))return null
  const groups=['pm-details-group','pm-files-group','pm-review-group'].map(id=>[...split.children].map(track=>track.querySelector(`:scope > [data-tree-group="${id}"]:not([data-pane-host])`)).find(Boolean))
  if(!groups.every(Boolean))return null
  const hostGroup=document.querySelector('[data-pane-host="terminal"]')?.dataset.treeGroup
  const terminal=[...split.children].map(track=>track.querySelector(':scope > [data-tree-group]:not([data-pane-host])'))
    .find(group=>group&&!groups.includes(group)&&(group.dataset.treeGroup===hostGroup||group.dataset.treeGroup==='pm-terminal-group'||group.querySelector('[data-tree-tab="terminal"]')))
  return {split,groups,terminal:terminal??null}
}
const PANEL_RIGHT_SVG='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="2" y="3" width="12" height="10" rx="2.2"/><path d="M10 3v10"/></svg>'
let pluginCtx=null
// Fold or unfold the right column as the app's own side columns do:
// a short-lived root flag turns on the transition of the track's basis for this one toggle (sash
// drags and window resizes stay direct). The open width is remembered so the folded column keeps it.
let rightMotionTimer=0,cutFrame=0
// True from the click until the column rests: its rows and icons stay until it has closed.
const rightMoving=atom(false)
// App settings' rows and the controls shown in Environment are the app's footer, pinned over the
// column; so are the Files, Review and Terminal views, which the app keeps outside its layout. Each is
// cut where the column's track ends, in the frame that draws that width.
function cutAtEdge(){
  // A glide (below) moves and cuts them itself.
  if(document.documentElement.hasAttribute('data-side-glide'))return false
  const track=document.querySelector(RIGHT_TRACK),on=document.documentElement.hasAttribute('data-pm-right-motion')&&track
  const groups=on?new Set([...track.querySelectorAll('[data-tree-group]')].map(group=>group.dataset.treeGroup)):new Set()
  for(const pane of document.querySelectorAll('[data-pane-host],[data-persistent-terminal]'))
    pane.toggleAttribute('data-pm-slide-pinned',groups.has(pane.dataset.treeGroup??document.querySelector('[data-pm-terminal-dock]')?.dataset.treeGroup))
  const items=[...document.querySelectorAll('[data-slot="statusbar"]>div>*,[data-pm-native-control],[data-pm-slide-pinned]')],edge=on?track.getBoundingClientRect().right:0
  const cuts=items.map(item=>on?Math.max(0,item.getBoundingClientRect().right-edge):0)
  items.forEach((item,i)=>cuts[i]?item.style.setProperty('--pm-slide-cut',`${cuts[i]}px`):item.style.removeProperty('--pm-slide-cut'))
  return on
}
const followEdge=()=>{cutFrame=cutAtEdge()?requestAnimationFrame(followEdge):0}
function endRightMotion(){
  clearTimeout(rightMotionTimer);cancelAnimationFrame(cutFrame);cutFrame=0
  document.documentElement.removeAttribute('data-pm-right-motion');rightMoving.set(false);cutAtEdge()
}
// The app can lay the row out once and carry the column with transforms (hermes:side-glide). What is pinned
// over the column rides along: it is named here, and the app moves it, cut at the same edge, on the same clock.
function onSideGlide({target,detail}){
  if(!target.matches?.(RIGHT_TRACK))return
  cancelAnimationFrame(cutFrame);cutFrame=0
  if(detail.phase==='start'){
    for(const item of document.querySelectorAll('[data-slot="statusbar"]>div>*,[data-pm-native-control],[data-pm-slide-pinned]')){
      item.style.removeProperty('--pm-slide-cut')
      if(item.matches('[data-pm-native-control]')||(item.closest('[data-slot="statusbar"]')&&!item.querySelector('[data-pm-native-control]')))if(item.getClientRects().length)detail.riders.push(item)
    }
    const icons=document.querySelector('[data-titlebar-cluster="right"]')
    if(icons?.getClientRects().length)detail.riders.push(icons)
  }
  // The column rests, or the app left it to the plain transition.
  else if(target.getAnimations?.().some(move=>move.transitionProperty==='flex-basis'&&move.playState==='running'))cutFrame=requestAnimationFrame(followEdge)
  else if(rightMoving.get())endRightMotion()
}
function moveRightColumn(hide){
  const root=document.documentElement
  // Only a real fold or unfold moves; a reveal of a column already shown changes nothing.
  if((root.getAttribute('data-pm-right-hidden')==='true')===(hide??root.getAttribute('data-pm-right-hidden')!=='true'))return
  if(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return
  const width=document.querySelector(RIGHT_TRACK)?.getBoundingClientRect().width||0
  if(width>1)root.style.setProperty('--pm-right-open-w',`${Math.round(width)}px`)
  root.setAttribute('data-pm-right-motion','');rightMoving.set(true)
  clearTimeout(rightMotionTimer);cancelAnimationFrame(cutFrame)
  cutFrame=requestAnimationFrame(followEdge)
  rightMotionTimer=setTimeout(endRightMotion,520)
}
// The sidebar's button stays in the window's top right corner, open or closed and whatever column is
// under it (the Browser opens to the right of the sidebar, and the button stays in the corner).
// This is its distance from the window's edge, taken from the header's own spacing while the sidebar is there.
let foldGap=21
try{foldGap=Number(localStorage.getItem('pm-right-fold-gap'))||21}catch{}
function WorkspaceTools({active,scope,onWorkspace}) {
  const [state,setState]=useState(()=>sidebarStates.get(scope)||freshSidebar)
  const ref=useRef(null),visible=useRowVisibility(ref,active),[base,setBase]=useState(null)
  const terminalVisibility=host.paneVisibility('terminal')
  const terminalOpen=useValue(terminalVisibility),terminalReady=Boolean(active&&base?.terminal)
  // The header control hides the whole sidebar, like the left one; sections no longer fold.
  // `left`: the user chose another tab while the host still reports the terminal
  // on screen (its toggle can be a no-op). The tab choice wins until Terminal is picked again.
  const [left,setLeft]=useState(false)
  // The header stays from one chat to the next; which tab was open belongs to the chat.
  const [shownScope,setShownScope]=useState(scope)
  if(shownScope!==scope){setShownScope(scope);setState(sidebarStates.get(scope)||freshSidebar);setLeft(false)}
  const view=terminalReady&&terminalOpen&&!left?'terminal':state.view,folded=false
  const update=fn=>setState(previous=>{const next=fn(previous);sidebarStates.delete(scope);sidebarStates.set(scope,next);if(sidebarStates.size>64)sidebarStates.delete(sidebarStates.keys().next().value);return next})
  const focusTerminal=()=>requestAnimationFrame(()=>{
    if(!ref.current?.isConnected||ref.current.dataset.view!=='terminal'||ref.current.dataset.folded==='true')return
    document.querySelector('[data-persistent-terminal]:not([aria-hidden="true"]) [data-interactive-terminal]:not(.invisible) .xterm-helper-textarea')?.focus()
  })
  const select=next=>{
    if(next==='terminal'&&!terminalReady)return
    if(terminalReady&&(next==='terminal')!==terminalVisibility.get())document.querySelector(nativeSelector.terminal)?.click()
    setLeft(next!=='terminal'&&terminalReady&&terminalVisibility.get())
    if(next==='terminal'){
      update(previous=>({...previous,terminal:false}))
      focusTerminal()
      return
    }
    // This is the host's real native reveal, including dismissal/minimize state.
    // Never replace the file tree with another filesystem or RPC implementation.
    if(next==='files'&&sidebarGroups()){host.revealPane?.('files');host.revealPane?.('review')}
    update(previous=>({...previous,view:next}))
  }
  // Hiding is done here, not with the host's right-pane toggle: that one drops only
  // the details pane and leaves the column showing an empty Terminal view.
  const [hidden,setHidden]=useState(()=>{try{return localStorage.getItem('pm-right-hidden')==='1'}catch{return false}})
  const setRightHidden=value=>{moveRightColumn(value);try{localStorage.setItem('pm-right-hidden',value?'1':'0')}catch{};setHidden(value)}
  const corner=useRef(null),moving=useValue(rightMoving),away=hidden&&!moving
  useLayoutEffect(()=>{onWorkspace(active&&!away&&view==='workspace')},[active,away,view,onWorkspace])
  useLayoutEffect(()=>{if(!terminalOpen)setLeft(false)},[terminalOpen])
  // The host's "toggle right sidebar" shortcut does not know this layout: it opens
  // the terminal instead. Its handler has already run by the time this one does, so
  // undo the terminal it opened and hide or show the sidebar, which is what was asked.
  useLayoutEffect(()=>{
    if(!active)return
    let openedAt=0
    const stop=terminalVisibility.listen(value=>{if(value)openedAt=Date.now()})
    let cachedRaw=null,parsed={key:'j',mod:true,shift:false,alt:false,ctrl:false}
    const readChord=()=>{
      try{
        const raw=localStorage.getItem('hermes.desktop.keybinds')||''
        if(raw===cachedRaw)return parsed
        cachedRaw=raw
        const bind=JSON.parse(raw||'{}')['view.toggleRightSidebar']?.[0]||'mod+j'
        const parts=bind.toLowerCase().split('+'),key=parts.pop()
        parsed={key,mod:parts.includes('mod'),shift:parts.includes('shift'),alt:parts.includes('alt'),ctrl:parts.includes('ctrl')}
      }catch{parsed={key:'j',mod:true,shift:false,alt:false,ctrl:false}}
      return parsed
    }
    readChord()
    const onStorage=e=>{if(!e.key||e.key==='hermes.desktop.keybinds'){cachedRaw=null;readChord()}}
    const onKey=event=>{
      if(event.repeat)return
      const hasMod=event.metaKey||event.ctrlKey||event.altKey
      if(!hasMod&&(parsed.mod||parsed.ctrl||parsed.alt))return
      const c=hasMod?readChord():parsed
      if(event.metaKey!==c.mod||event.ctrlKey!==c.ctrl||event.altKey!==c.alt||event.shiftKey!==c.shift||event.key.toLowerCase()!==c.key)return
      if(terminalVisibility.get()&&Date.now()-openedAt<300){document.querySelector(nativeSelector.terminal)?.click();setLeft(terminalVisibility.get())}
      moveRightColumn()
      setHidden(value=>{const next=!value;try{localStorage.setItem('pm-right-hidden',next?'1':'0')}catch{};return next})
    }
    window.addEventListener('storage',onStorage)
    window.addEventListener('keydown',onKey,true)
    return()=>{stop?.();window.removeEventListener('storage',onStorage);window.removeEventListener('keydown',onKey,true)}
  },[active])
  useLayoutEffect(()=>{
    if(!active||!hidden)return
    const root=document.documentElement,style=document.createElement('style')
    // Folded, not removed: the track runs to a zero basis (animated while data-pm-right-motion is up)
    // with its content held at the open width, then rests under content-visibility:hidden, so the
    // column comes back as it was instead of being laid out again. What is pinned over it (the app's
    // footer and titlebar icons) goes only then: it slides out with the column.
    // The Files, Review and Terminal views are kept outside the layout and follow a place in the column. Folded, that
    // place is gone and they would fall to the window's top left corner: they are out of sight until it is back.
    const kept=[...new Set(['pm-files-group','pm-review-group','pm-terminal-group',...[...document.querySelectorAll(`${RIGHT_TRACK} [data-tree-group]`)].map(group=>group.dataset.treeGroup)])].map(id=>`[data-tree-group=${JSON.stringify(id)}]`).join()
    style.textContent=`:root:root ${RIGHT_TRACK}{flex:0 0 0px!important;min-width:0!important;overflow:clip!important}
:root:root ${RIGHT_COLUMN}{flex:none!important;width:var(--pm-right-open-w,${CONTEXT_WIDTH})!important;min-width:0!important}
:root:not([data-pm-right-motion]) ${RIGHT_COLUMN}{content-visibility:hidden}
:root:not([data-pm-right-motion]) [data-titlebar-cluster="right"],:root:root:root:root:not([data-pm-right-motion]) [data-pm-native-control]{visibility:hidden!important}
:root:not([data-pm-right-motion]) [data-pane-host]:is(${kept}){visibility:hidden!important}
:root:not([data-pm-right-motion]):has([data-pane-host="terminal"]:is(${kept})){--pm-terminal-kept:1}
@container style(--pm-terminal-kept:1){:root:root:root:not([data-pm-right-motion]) [data-persistent-terminal]{visibility:hidden!important}}
:root:not([data-pm-right-motion]) [data-slot="statusbar"]{height:0!important;min-height:0!important;padding:0!important;border:0!important;overflow:hidden!important}`
    root.setAttribute('data-pm-right-hidden','true');document.head.appendChild(style)
    return()=>{style.remove();root.removeAttribute('data-pm-right-hidden')}
  },[active,hidden])
  // One button for both directions, outside the columns so no fold, clip or drag moves it.
  useLayoutEffect(()=>{
    if(!active)return
    const button=document.createElement('button')
    button.type='button';button.className='pm-right-corner';button.innerHTML=PANEL_RIGHT_SVG
    button.style.right=`${Math.max(2,foldGap-2)}px`
    button.addEventListener('click',()=>setRightHidden(document.documentElement.getAttribute('data-pm-right-hidden')!=='true'))
    corner.current=button;document.body.appendChild(button)
    return()=>{button.remove();corner.current=null}
  },[active])
  useLayoutEffect(()=>{
    const button=corner.current
    if(!button)return
    const label=hidden?'Show right sidebar':'Hide right sidebar'
    button.title=label;button.setAttribute('aria-label',label);button.setAttribute('aria-expanded',String(!hidden))
  },[active,hidden])
  useLayoutEffect(()=>{
    const token={}
    holdRootFlag('data-pm-tools-active',token,!!active)
    return()=>holdRootFlag('data-pm-tools-active',token,false)
  },[active])
  // Set before anything below measures: a flag written after a measurement makes the next one restyle the whole window.
  // Only what changed is written, and nothing comes off before the header goes: a flag taken off and put back with the
  // same value restyles as much as one that changes.
  useLayoutEffect(()=>{
    const root=document.documentElement,flags={ready:!!(active&&base?.ready),terminal:terminalReady,view,folded,rows:base?.rows||2,corner:base?.corner!==false}
    for(const [key,value] of Object.entries(flags))if(root.getAttribute(`data-pm-sidebar-${key}`)!==String(value))root.setAttribute(`data-pm-sidebar-${key}`,String(value))
  },[active,base?.ready,base?.rows,base?.corner,view,folded,terminalReady])
  useLayoutEffect(()=>()=>{['ready','terminal','view','folded','rows','corner'].forEach(key=>document.documentElement.removeAttribute(`data-pm-sidebar-${key}`))},[])
  useLayoutEffect(()=>{
    if(!active)return
    const container=ref.current?.closest('.pm-details')
    if(!container)return
    const cluster=document.querySelector('[data-titlebar-cluster="right"]')
    let alive=true,frame=0
    const measure=()=>{
      frame=0
      // A gliding column is not where it is laid out; the glide's end measures.
      if(!alive||!ref.current||document.documentElement.hasAttribute('data-side-glide'))return
      const r=ref.current.getBoundingClientRect(),tabs=ref.current.querySelector('.pd-tabs'),fold=ref.current.querySelector('.pd-corner'),globe=ref.current.querySelector('.pd-browser')
      // Measure the original cluster with its real current (possibly hidden)
      // actions. Do not force child visibility; parent icon removals survive.
      // While the column moves or is closed the cluster is cut to it: its buttons still tell its width.
      const cut=['data-pm-right-motion','data-pm-right-hidden'].some(key=>document.documentElement.hasAttribute(key))
      const tools=(cut?[...cluster?.children||[]].reduce((sum,item)=>sum+item.getBoundingClientRect().width,0):cluster?.getBoundingClientRect().width)||0
      const fr=fold?.getBoundingClientRect()
      if(fr?.width&&window.innerWidth-r.right<40){const gap=Math.round((window.innerWidth-fr.right)*2)/2;if(gap>0&&gap!==foldGap){foldGap=gap;if(corner.current)corner.current.style.right=`${Math.max(2,gap-2)}px`;try{localStorage.setItem('pm-right-fold-gap',String(gap))}catch{}}}
      // Whether this row ends under the corner button, or another column (the Browser) does.
      const atCorner=!r.width||window.innerWidth-r.right<40
      // The tabs' own extent, not the strip's box (which is the full row once the icons wrap).
      const tabsWidth=(tabs?[...tabs.children]:[]).reduce((sum,tab)=>sum+tab.getBoundingClientRect().width+(tab.classList.contains('pd-tab-icon')?0:6),0)
      const icons=(atCorner?20:0)+(globe?.getBoundingClientRect().width||0)
      const rows=r.width<tabsWidth+icons+tools+4?2:1
      // Four tabs in a narrow column leave no room for even the two icons: they go to the second row,
      // where the settings cluster sits between them exactly as on one row.
      const wrap=rows===2&&r.width<tabsWidth+icons+4
      const sidebar=sidebarGroups()
      // Only what the layout reads. The cluster's position follows the tools row in CSS (anchor()),
      // so a column moving under it never re-renders this or lags it by a frame.
      const next={tools,rows,wrap,corner:atCorner,ready:!!sidebar,terminal:sidebar?.terminal?.dataset.treeGroup??null}
      setBase(old=>JSON.stringify(old)===JSON.stringify(next)?old:next)
    }
    const scheduleMeasure=()=>{if(!frame&&alive)frame=requestAnimationFrame(measure)}
    const onPointerUp=()=>{if(!container.closest('[hidden],[inert],[data-pane-hidden]'))scheduleMeasure()}
    const resize=new ResizeObserver(scheduleMeasure);resize.observe(ref.current);resize.observe(container);if(cluster)resize.observe(cluster)
    // A column opened or dragged beyond this one moves it without resizing it: the chat's width tells.
    const middle=document.querySelector('[data-tree-group="pm-workspace"]');if(middle)resize.observe(middle)
    const mutation=new MutationObserver(changes=>{
      if(!pmOutsideTranscript(changes))return
      const structural='[data-tree-split],[data-tree-group],[data-titlebar-cluster]'
      if(changes.some(change=>change.type==='attributes'||cluster?.contains(change.target)||[...change.addedNodes,...change.removedNodes].some(node=>node.nodeType===1&&(node.matches?.(structural)||node.querySelector?.(structural)))))scheduleMeasure()
    })
    const unifiedRoot=document.querySelector('[data-tree-split="pm-unified-root"]')
    if(unifiedRoot){
      mutation.observe(unifiedRoot,{childList:true})
      mutation.observe(container,{childList:true})
      for(let p=container.parentElement;p&&p!==unifiedRoot;p=p.parentElement)mutation.observe(p,{childList:true})
    }else{
      mutation.observe(document.body,{childList:true,subtree:true})
    }
    if(cluster)mutation.observe(cluster,{childList:true,attributes:true,subtree:true,attributeFilter:['class','style','hidden']})
    const onGlide=event=>{if(event.detail.phase==='end')scheduleMeasure()}
    document.addEventListener('hermes:side-glide',onGlide);window.addEventListener('resize',scheduleMeasure);window.addEventListener('pointerup',onPointerUp,true)
    document.fonts?.ready.then(scheduleMeasure)
    measure()
    return()=>{alive=false;cancelAnimationFrame(frame);resize.disconnect();mutation.disconnect();document.removeEventListener('hermes:side-glide',onGlide);window.removeEventListener('resize',scheduleMeasure);window.removeEventListener('pointerup',onPointerUp,true)}
  },[active])
  useLayoutEffect(()=>{
    if(!terminalReady)return
    const group=sidebarGroups()?.terminal
    if(!group)return
    const attrs={'data-pm-terminal-dock':'',id:'pm-sidebar-terminal-body',role:'tabpanel','aria-labelledby':'pm-sidebar-terminal-tab'}
    const previous=Object.fromEntries(Object.keys(attrs).map(key=>[key,group.getAttribute(key)]))
    for(const [key,value] of Object.entries(attrs))group.setAttribute(key,value)
    return()=>{for(const [key,value] of Object.entries(previous)){if(value===null)group.removeAttribute(key);else group.setAttribute(key,value)}}
  },[base?.terminal,terminalReady])
  const selector=':root:not([data-pm-session-chat="false"])[data-pm-tools-active="true"] [data-titlebar-cluster="right"]'
  // The app measures this cluster to keep the tabs beside it clear, so it must never reach over the
  // Browser: that squeezed the Browser's tab. Moving, it ends at the column's edge; closed, it is a
  // point there.
  const end=base&&(base.rows===2||!base.corner?0:20),track=side=>`anchor(--pm-right-track ${side})`
  const css=active&&base?`
${selector}{position:fixed;inset:auto;position-anchor:--pm-sidebar-tools;right:calc(anchor(right) + ${end}px);top:calc(anchor(top) + ${base.rows===2?28:3}px);width:max-content;height:28px;box-sizing:border-box;display:flex;align-items:center;justify-content:flex-end;padding:0;gap:0;translate:none;z-index:70;transform:none;visibility:${visible?'visible':'hidden'}!important;pointer-events:none!important;}
${selector}>*{pointer-events:${visible?'auto':'none'}!important;color:#a8a8a8!important;transition:color .12s ease;width:20px!important;min-width:0!important;padding-inline:0!important}
${selector}>*:is(:hover,:focus-visible,[aria-expanded="true"]){color:#ededed!important}
:root[data-pm-right-motion]:not([data-side-glide])${selector.slice(5)}{left:min(calc(anchor(right) - ${end+base.tools}px),${track('right')});right:max(calc(anchor(right) + ${end}px),${track('right')});width:auto;justify-content:flex-start;overflow:clip}
:root[data-pm-right-hidden="true"]:not([data-pm-right-motion])${selector.slice(5)}{left:${track('right')};right:${track('right')};width:auto;overflow:clip}
:root:is([data-pm-right-motion],[data-pm-right-hidden="true"])${selector.slice(5)}>*{flex:none}`:''
  const keydown=event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return
    const tabs=[...event.currentTarget.querySelectorAll('[role="tab"]:not(:disabled)')]
    const at=Math.max(0,tabs.indexOf(event.target))
    const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(at+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length
    event.preventDefault();tabs[next]?.focus()
  }
  return jsxs('div',{ref,className:'pm-workspace-tools','data-active':String(active),'data-view':view,'data-folded':String(folded),'data-rows':String(base?.rows||2),'data-wrap':String(!!base?.wrap),'data-corner':String(base?.corner!==false),children:[
    jsx('span',{className:'pd-corner','aria-hidden':'true'}),
    typeof pluginCtx?.runAction==='function'&&jsx('button',{type:'button',className:'pd-browser pd-muted',title:'Toggle browser','aria-label':'Toggle browser',style:{marginRight:base&&(base.rows!==2||base.wrap)?base.tools:0},onClick:()=>pluginCtx.runAction('view.showBrowser'),children:jsxs('svg',{'aria-hidden':true,width:16,height:16,viewBox:'0 0 16 16',fill:'none',stroke:'currentColor',strokeWidth:1.2,strokeLinecap:'round',children:[jsx('circle',{cx:8,cy:8,r:6}),jsx('ellipse',{cx:8,cy:8,rx:2.6,ry:6}),jsx('path',{d:'M2 8h12'})]})}),
    jsx('div',{className:'pd-tabs',role:'tablist','aria-label':'Sidebar view',onKeyDown:keydown,children:sidebarTabs.filter(([id])=>id!=='terminal'||terminalReady).map(([id,label])=>
      jsx('button',{type:'button',className:TAB_ICONS[id]?'pd-tab pd-tab-icon':'pd-tab',role:'tab',id:`pm-sidebar-${id}-tab`,'data-sidebar-tab':id,'aria-controls':id==='files'?undefined:`pm-sidebar-${id}-body`,'aria-selected':view===id,tabIndex:view===id?0:-1,title:TAB_ICONS[id]?label:undefined,disabled:id==='files'&&!base?.ready,onClick:()=>select(id),children:TAB_ICONS[id]?[jsx('svg',{'aria-hidden':true,width:16,height:16,viewBox:'0 0 16 16',fill:'none',stroke:'currentColor',strokeWidth:1.2,strokeLinecap:'round',strokeLinejoin:'round',children:TAB_ICONS[id].map(d=>jsx('path',{d},d))},'icon'),jsx('span',{className:'pd-tab-name',children:label},'name')]:label},id)
    )}),jsx('style',{children:css})
  ]})
}
const nativeSelector={
  connection:'[data-slot="statusbar"] [data-slot="connection-switcher"]',
  backend:'[data-slot="statusbar"]>div:first-child>button[aria-haspopup="menu"]:has(svg:is(.tabler-icon-activity,.tabler-icon-alert-circle,.lucide-activity,.lucide-circle-alert,.lucide-alert-circle),.glyph-spinner)',
  workspace:'[data-slot="statusbar"]>div:first-child>button[aria-haspopup="menu"]:has(svg:is(.tabler-icon-folder-open,.lucide-folder-open))',
  commands:'[data-slot="statusbar"]>div:first-child>button:has(svg:is(.tabler-icon-command,.lucide-command))',
  terminal:'[data-slot="statusbar"]>div:last-child>button:has(svg:is(.lucide-terminal,.tabler-icon-terminal-2))',
  running:'[data-slot="statusbar"]>div:last-child>div:has(>svg:is(.lucide-loader-circle,.tabler-icon-loader-2)):has(>span.truncate + span.truncate)'
}
// Visually project the ORIGINAL control. React keeps its DOM, handlers, player,
// tooltip and state; no clone, reparent, replacement terminal or media element.
// A server without a mark of its own here gets the plug.

const mcpMarks = new Map()
// Streamed replies and Spaces/Book reader edits mutate their own subtrees many times a second.
// Nothing these observers look for (status bar controls, pane-tree nodes) lives inside them.
const pmInTranscript=n=>!!(n&&(n.nodeType===1?n:n.parentElement)?.closest?.('[data-slot="aui_thread-content"],.wb'))
const pmOutsideTranscript=changes=>changes.some(c=>!pmInTranscript(c.target))
function McpServerRow({server}) {
  const name=(typeof server==='string'?server:server?.name||server?.id)||'Server'
  const mark=mcpMarks.get(String(name).trim().toLowerCase())
  const icon=mark?jsx('img',{src:mark,alt:'',width:16,height:16}):jsx('svg',{viewBox:'0 0 24 24',width:16,height:16,fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round',children:jsx('path',{d:'M8 3v5m8-5v5M6 8h12v3a6 6 0 0 1-12 0V8Zm6 9v4'})})
  return jsxs('div',{className:'pd-mcp-row',children:[jsx('span',{className:'pd-mcp-mark','aria-hidden':'true',children:icon}),jsx('span',{children:name})]})
}
function NativeSlot({kind,fallback,height=30,onAvailability}){
  const ref=useRef(null),[node,setNode]=useState(null),visible=useRowVisibility(ref)
  // The app's control is this sidebar's only while the sidebar is on screen; behind a page it is the footer's again.
  const shown=useValue(host.paneVisibility(`${ID}:panel`))
  useLayoutEffect(()=>{
    if(!shown)return
    let element=null
    const discover=()=>{
      const next=document.querySelector(nativeSelector[kind])
      if(next===element)return
      element?.removeAttribute('data-pm-native-control');element=next
      element?.setAttribute('data-pm-native-control',kind);setNode(element);onAvailability?.(!!element)
    }
    const stop=watchStatusbar(discover)
    return()=>{stop();element?.removeAttribute('data-pm-native-control')}
  },[kind,onAvailability,shown])
  const anchor=`--pm-native-${kind}`
  const selector=`:root:not([data-pm-session-chat="false"])[data-pm-details="true"] [data-pm-native-control="${kind}"]`
  const css=!node?'':`${selector}{position:fixed!important;position-anchor:${anchor}!important;position-visibility:anchors-visible;inset:auto!important;left:anchor(left)!important;top:anchor(top)!important;width:anchor-size(width)!important;height:anchor-size(height)!important;min-height:0!important;max-width:none!important;box-sizing:border-box!important;margin:0!important;padding:0 7px!important;display:flex!important;align-items:center;justify-content:flex-start;background:transparent!important;border:0!important;z-index:71!important;visibility:${visible?'visible':'hidden'}!important;pointer-events:${visible?'auto':'none'}!important;}`
  const runningCSS=kind==='running'?`${selector}{justify-content:flex-end!important;padding:0!important;font:var(--pm-type-row,13.5px)/1.5 var(--t3-label-font,Michelangelus,Georgia,serif)!important;gap:4px!important}${selector} span{font:inherit!important}${selector}>span.truncate:first-of-type{display:none!important}`:''
  const environmentCSS=['connection','backend','workspace','commands'].includes(kind)?`${selector}{justify-content:flex-end!important;padding:0!important;font:var(--pm-type-row,13.5px)/1.5 var(--t3-label-font,Michelangelus,Georgia,serif)!important;gap:6px!important;text-align:right;color:var(--ui-text-primary,#eee)}${selector}>button{width:100%;justify-content:flex-end!important;padding:0!important;font:inherit!important;gap:6px!important;background:transparent!important}${selector} span{font:inherit!important}${selector}>button .flex{flex:0 1 auto!important;justify-content:flex-end}`:''
  return jsxs('div',{ref,className:`pd-native-slot pd-native-${kind}`,'data-kind':kind,style:{height,anchorName:anchor},children:[!node&&jsx('span',{className:'pd-muted',children:fallback}),jsx('style',{children:css+runningCSS+environmentCSS})]})
}
// Transport ticks often change only counters that the workspace never
// displays. Subscribe to the scalars that actually reach each readout.
const subscribeUsage=notify=>host.state.focusedUsage.listen(notify)
const subscribeVisibility=notify=>{
  document.addEventListener('visibilitychange',notify)
  return()=>document.removeEventListener('visibilitychange',notify)
}
const skipSubscription=()=>()=>{}
function useUsageValue(field,enabled){
  return useSyncExternalStore(enabled?subscribeUsage:skipSubscription,()=>enabled?host.state.focusedUsage.get()?.[field]:undefined)
}
function CacheBadge({active}){
  const raw=useUsageValue('cache_warm_until',active)
  const deadline=finite(raw)?(raw>1e12?raw:raw*1000):null
  const [,tick]=useState(0)
  const remaining=deadline-Date.now()
  const minutes=Math.ceil(remaining/60000)
  useEffect(()=>{
    if(remaining<=0)return
    const wait=minutes>1?remaining-(minutes-1)*60000:remaining
    const timer=setTimeout(()=>tick(n=>n+1),wait+25)
    return()=>clearTimeout(timer)
  },[deadline,minutes])
  if(deadline===null)return null
  const warm=remaining>0
  return jsxs('span',{className:'pd-cache-badge',title:warm?'Prompt cache is warm':'Prompt cache is cold',children:[
    jsx('span',{className:`pd-dot pd-dot--${warm?'warm':'cold'}`,'aria-hidden':true}),
    warm?`Cache · ${minutes>1?minutes+'m':'<1m'}`:'Cache cold'
  ]})
}
function LiveActivityCard({sid,storedId,owner,scope,current,busy,visible,registerActivity,registerPreview,registerChanges}){
  const fold=useFold('performance',true)
  const client=useQueryClient(),enabled=!!sid&&!!owner,show=enabled&&visible&&fold[0]
  const liveSpeed=useUsageValue('avg_tps',show)
  const liveHit=useUsageValue('cache_hit_pct',show)
  const needUsage=!finite(liveSpeed)||!finite(liveHit)||liveHit>100
  // New gateways stream both fields. Only older or partial streams need polling.
  const usage=useQuery({queryKey:[ID,scope,'usage'],queryFn:()=>requestOwned(owner,'session.usage',{session_id:sid},undefined,current),
    enabled:show&&needUsage,retry:false,staleTime:0,refetchInterval:busy&&show&&needUsage?5000:false,refetchOnWindowFocus:false})
  const priorBusy=useRef(busy)
  useEffect(()=>{
    if(priorBusy.current&&!busy&&enabled)void client.invalidateQueries({queryKey:[ID,scope,'usage']})
    priorBusy.current=busy
  },[busy,scope,enabled,client])
  // These are the SAME backend-normalized fields consumed by native statusbar.
  // Never derive cache hit from input/cache_read: provider denominators differ.
  const stats=show&&current()?usage.data:null
  const speed=finite(liveSpeed)?liveSpeed:stats?.avg_tps,hit=finite(liveHit)&&liveHit<=100?liveHit:stats?.cache_hit_pct
  const tps=finite(speed)?`${Math.round(speed)} t/s`:null,cache=finite(hit)&&hit<=100?`${Math.round(hit)}%`:null
  return jsxs(SectionBody,{fold,label:'Live activity',attrs:{'data-pm-performance':'','data-active':String(enabled)},children:[
    jsxs('div',{className:'pd-live-card',children:[
      jsxs('div',{className:'pd-live-row1',children:[
        jsxs('span',{className:'pd-live-status',children:[jsx('span',{className:`pd-dot ${busy?'pd-dot--live':'pd-dot--idle'}`,'aria-hidden':true}),busy?'Working':'Idle']}),
        tps&&jsx('span',{className:'pd-live-tps','data-pm-tps':'',title:'Rolling output tokens / API latency over approximately the last 10 calls.',children:tps})
      ]}),
      jsxs('div',{className:'pd-live-row2',children:[
        cache&&jsx('span',{'data-pm-cache':'',title:'Session cache-read tokens / canonical prompt tokens, normalized by Hermes.',children:`${cache} cache`}),
        enabled&&jsx(NativeSlot,{kind:'running',height:18,fallback:''})
      ]}),
      jsxs('div',{className:'pd-context-activity',children:[
        jsx('details',{className:'pd-activity-empty',children:jsxs('summary',{children:['Activity',jsx('span',{className:'pd-count',children:'0'})]})}),
        enabled&&jsx(ActivityMount,{sid,storedId,registerActivity,registerPreview,registerChanges})
      ]})
    ]})
  ]})
}
const driveKey=item=>`${item.kind||item.type||'item'}:${item.id||item.title}`
// What Artifacts calls it (itemKindLabel in the workbench's drive-kinds.mjs).
function driveKind(item){
  const kind=String(item?.kind||item?.type||'').toLowerCase(),sub=String(item?.subtype||'').toLowerCase()
  if(kind==='file'){
    const mime=String(item.mime||'').toLowerCase().split(';')[0].trim()
    if(mime==='text/html'||mime==='application/xhtml+xml'||/\.(html?|xhtml)$/i.test(item.filename||item.title||''))return 'Site'
    return {pdf:'PDF',image:'Image',video:'Video',csv:'CSV',markdown:'Markdown',code:'Code'}[sub]||'File'
  }
  if(kind==='canvas')return item.publication?'Publication':{slides:'Deck',deck:'Deck',sheet:'Sheet',spreadsheet:'Sheet',markdown:'Markdown',md:'Markdown'}[sub]||'Doc'
  return {page:'Doc',book:'Book',space:'Space',folder:'Folder'}[kind]||'Item'
}
const MEADOWS_RETRY_MS=[400,1000,3000,10000]
function ThisChatDrive({sid,visible}){
  const [open,toggle]=useFold('this-chat',false)
  // Mounted on first open, then kept, so closing can fold it away.
  const opened=useRef(open);if(open)opened.current=true
  // Artifacts' plugin may start after this one, or start again: it says so with the same event as a change.
  const [drive,setDrive]=useState(()=>globalThis.hermesWorkbench?.drive)
  useEffect(()=>{
    const look=()=>setDrive(()=>globalThis.hermesWorkbench?.drive)
    look();window.addEventListener('hermes:drive-changed',look)
    return()=>window.removeEventListener('hermes:drive-changed',look)
  },[])
  const toList=res=>Array.isArray(res)?res:Array.isArray(res?.items)?res.items:[]
  const peek=()=>{try{return toList(drive?.peekItems?.({limit:8}))}catch{return []}}
  const [items,setItems]=useState(()=>visible?peek():[]),[loading,setLoading]=useState(false),[failed,setFailed]=useState(false),[attached,setAttached]=useState(null)
  // Read as soon as the sidebar shows, not on the first open, so the rows are there when it is opened;
  // opening it reads again behind them.
  useEffect(()=>{
    if(!visible||!drive?.items)return
    let dead=false,tries=0,timer=0
    const seeded=peek()
    if(seeded.length)setItems(seeded)
    const load=async()=>{
      clearTimeout(timer);setLoading(true)
      try{
        const list=toList(await drive.items({limit:8}))
        if(dead)return
        tries=0;setItems(list);setFailed(false);setLoading(false)
      }catch{
        if(dead)return
        // Hermes may still be connecting. A few more tries, then the next change, opening or connection.
        if(tries<MEADOWS_RETRY_MS.length)timer=setTimeout(load,MEADOWS_RETRY_MS[tries++])
        else{setFailed(true);setLoading(false)}
      }
    }
    void load()
    const onChanged=()=>{tries=0;void load()}
    window.addEventListener('hermes:drive-changed',onChanged)
    const offline=host.state.gateway?.listen?.(state=>{if(state==='open')onChanged()})
    return()=>{dead=true;clearTimeout(timer);window.removeEventListener('hermes:drive-changed',onChanged);offline?.()}
  },[open,drive,visible])
  // The left sidebar's hover previews, from the documents plugin; without it the rows keep their tooltips.
  const list=useRef(null),folded=useRef(null),shown=open&&visible,rows=JSON.stringify(items.map(item=>({key:driveKey(item),id:item.id,kind:item.kind||item.type,title:item.title||item.name||'Untitled',what:driveKind(item)})))
  useEffect(()=>{
    if(!shown||rows==='[]')return
    let stop=null
    const attach=()=>{
      stop?.();stop=null
      const at=list.current
      try{if(at)stop=globalThis.hermesCatalogue?.previewRows?.({list:at,items:JSON.parse(rows),edge:at.closest('[data-tree-split="pm-right-column"]')||at.closest('.pm-details')||at})||null}catch{}
    }
    attach()
    window.addEventListener('hermes:catalogue-ready',attach)
    return()=>{window.removeEventListener('hermes:catalogue-ready',attach);stop?.()}
  },[shown,rows])
  useEasedRows(folded,rows)
  // Artifacts says which version of it that is. "Attached" only once the message box has taken it.
  const attachItem=async item=>{
    const say=state=>{setAttached({id:item.id,state});setTimeout(()=>setAttached(prev=>prev?.id===item.id?null:prev),1800)}
    try{
      const ref=drive?.attachRef?.(item)
      say(ref&&await host.composer?.attachWorkRef?.(sid||null,{...ref,title:item.title||item.name||'Untitled'})?'Attached':'Not attached')
    }catch{say('Not attached')}
  }
  const openDrive=()=>{
    if(typeof host.navigate==='function'){host.navigate('/drive');return}
    if(typeof globalThis.hermesWorkbench?.openDrive==='function'){globalThis.hermesWorkbench.openDrive();return}
    try{window.location.hash='#/drive'}catch{}
  }
  return jsxs('section',{className:'pd-section pd-divider pd-tight',children:[
    jsxs('div',{className:'pd-group','data-open':String(open),children:[
      jsxs('button',{type:'button',className:'pd-group-toggle','aria-expanded':open,onClick:event=>{markFold(event);toggle()},children:[
        jsx('span',{className:'pd-group-label',children:'This chat'}),
        jsx('svg',{width:10,height:10,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,children:jsx('path',{d:'m6 9 6 6 6-6'})})
      ]}),
      (open||opened.current)&&jsxs('div',{ref:folded,className:'pd-group-body',children:[
        jsx('p',{className:'pd-drive-hint',children:drive?'Click an item to attach to chat':'Artifacts not available'}),
        loading&&!items.length?jsx('p',{className:'pd-note-compact',children:'Loading artifacts…'})
        :items.length?jsx('div',{ref:list,className:'pd-drive-list',children:items.map(item=>
          jsxs('button',{type:'button',className:'pd-drive-item','data-catalogue-entry':driveKey(item),title:`Attach ${item.title||item.name||'item'} to chat`,onClick:()=>void attachItem(item),children:[
            jsx('span',{className:'pd-drive-title',children:item.title||item.name||'Untitled'}),
            jsx('span',{className:'pd-drive-meta',children:attached?.id===item.id?attached.state:driveKind(item)})
          ]},driveKey(item)))})
        :jsx('p',{className:'pd-note-compact',children:failed?'Artifacts could not be read.':'No artifacts yet.'}),
        jsx('button',{type:'button',className:'pd-drive-open',onClick:openDrive,children:jsx('span',{children:'Open Artifacts'})})
      ]})
    ]})
  ]})
}
// Drawn by Radio + Podcasts, which has the one player (window.__hermesMediaAudioV1, announced by an event).
const MEDIA_AUDIO='hermes:media-audio:v1',mediaAudio=()=>{const bridge=window.__hermesMediaAudioV1;return typeof bridge?.NowPlaying==='function'?bridge:null}
function AudioSection(){
  const [bridge,setBridge]=useState(mediaAudio)
  useEffect(()=>{const look=()=>setBridge(mediaAudio());window.addEventListener(MEDIA_AUDIO,look);look();return()=>window.removeEventListener(MEDIA_AUDIO,look)},[])
  return jsx(FoldSection,{id:'audio',label:'Audio',className:'pd-audio pd-tight',children:bridge?jsx(bridge.NowPlaying,{}):jsx('p',{className:'pd-note-compact',children:'Radio is not enabled.'})})
}
// Drawn by Plan usage (window.__hermesPlanUsageV1, announced by an event). Without that plugin there is no section.
const PLAN_USAGE='hermes:plan-usage:v1',planUsage=()=>{const bridge=window.__hermesPlanUsageV1;return typeof bridge?.Section==='function'?bridge:null}
function UsageSection(){
  const [bridge,setBridge]=useState(planUsage)
  useEffect(()=>{const look=()=>setBridge(planUsage());window.addEventListener(PLAN_USAGE,look);look();return()=>window.removeEventListener(PLAN_USAGE,look)},[])
  return bridge&&jsx(FoldSection,{id:'plan-usage',label:'Usage left',className:'pd-plan-usage pd-tight',children:jsx(bridge.Section,{})})
}
function Environment(){
  const [open,toggle]=useFold('environment',false)
  return jsxs('section',{className:'pd-section pd-environment pd-tight',children:[
    jsxs('div',{className:'pd-group','data-open':String(open),children:[
      jsxs('button',{type:'button',className:'pd-group-toggle','aria-expanded':open,onClick:event=>{markFold(event);toggle()},children:[jsx('span',{className:'pd-group-label',children:'Environment'}),jsx('svg',{width:10,height:10,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:2,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,children:jsx('path',{d:'m6 9 6 6 6-6'})})]}),
      jsx('div',{className:'pd-group-body',children:[['connection','App connection'],['backend','App backend'],['workspace','Native workspace'],['commands','Commands']].map(([kind,label])=>jsxs('div',{className:'pd-environment-row',children:[jsx('span',{className:'pd-environment-label',children:label}),jsx(NativeSlot,{kind,fallback:'Not available'})]},kind))})
    ]}),
    jsx(InlineSettings,{},'app-settings')
  ]})
}

// Refresh identity outlives a pane mount, but is unique to this plugin load.
// Reopening a busy chat must never resurrect its pre-switch query cache entry.
const contextInstance=crypto.randomUUID(),lastContextReadings=new Map(),lastMcpServers=new Map()
const CONTEXT_CACHE_KEY='pm-context-cache.v1',CONTEXT_CACHE_LIMIT=24
const MCP_CACHE_KEY='pm-mcp-cache.v1',MCP_CACHE_LIMIT=16
let contextRevisionClock=0,contextHydrated=false,mcpHydrated=false
const hasContextWindow=reading=>reading&&finite(reading.context_max)&&reading.context_max>0&&finite(reading.context_used)
function hydrateContextCache(){
  if(contextHydrated)return
  contextHydrated=true
  try{
    const raw=globalThis.sessionStorage?.getItem(CONTEXT_CACHE_KEY)
    if(!raw)return
    const entries=JSON.parse(raw)
    if(!Array.isArray(entries))return
    for(const pair of entries){
      if(Array.isArray(pair)&&typeof pair[0]==='string'&&hasContextWindow(pair[1])){
        lastContextReadings.delete(pair[0]);lastContextReadings.set(pair[0],pair[1])
        if(lastContextReadings.size>CONTEXT_CACHE_LIMIT)lastContextReadings.delete(lastContextReadings.keys().next().value)
      }
    }
  }catch{}
}
function peekContext(scope){
  hydrateContextCache()
  return lastContextReadings.get(scope)
}
function rememberContext(scope,reading){
  if(!hasContextWindow(reading))return
  hydrateContextCache()
  lastContextReadings.delete(scope);lastContextReadings.set(scope,reading)
  while(lastContextReadings.size>CONTEXT_CACHE_LIMIT)lastContextReadings.delete(lastContextReadings.keys().next().value)
  try{globalThis.sessionStorage?.setItem(CONTEXT_CACHE_KEY,JSON.stringify([...lastContextReadings.entries()]))}catch{}
}
function hydrateMcpCache(){
  if(mcpHydrated)return
  mcpHydrated=true
  try{
    const raw=globalThis.sessionStorage?.getItem(MCP_CACHE_KEY)
    if(!raw)return
    const entries=JSON.parse(raw)
    if(!Array.isArray(entries))return
    for(const pair of entries){
      if(Array.isArray(pair)&&typeof pair[0]==='string'&&pair[1]!=null){
        lastMcpServers.delete(pair[0]);lastMcpServers.set(pair[0],pair[1])
        if(lastMcpServers.size>MCP_CACHE_LIMIT)lastMcpServers.delete(lastMcpServers.keys().next().value)
      }
    }
  }catch{}
}
function peekMcpServers(key){
  if(!key)return undefined
  hydrateMcpCache()
  return lastMcpServers.get(key)
}
function rememberMcpServers(key,data){
  if(!key||data==null)return
  hydrateMcpCache()
  lastMcpServers.delete(key);lastMcpServers.set(key,data)
  while(lastMcpServers.size>MCP_CACHE_LIMIT)lastMcpServers.delete(lastMcpServers.keys().next().value)
  try{globalThis.sessionStorage?.setItem(MCP_CACHE_KEY,JSON.stringify([...lastMcpServers.entries()]))}catch{}
}
// Keep refresh generations separate from the pane lifecycle so model changes
// preserve scroll, disclosures and native controls. Coalesce related signals.
function useContextRevision(sid,owner,current) {
  const [revision,setRevision]=useState(()=>++contextRevisionClock),guard=useRef(current)
  guard.current=current
  const scope=ownerKey(owner)
  useEffect(()=>{
    if(!sid||!owner)return
    let timer=0,lastModel=host.state.model?.get()||''
    const refresh=()=>{if(!timer&&guard.current())timer=setTimeout(()=>{timer=0;if(guard.current())setRevision(++contextRevisionClock)},0)}
    const changed=event=>{
      if((event.session_id||event.payload?.session_id)!==sid)return
      if((event.profile??host.state.profile?.get())!==owner.profile)return
      if((event.connectionId??host.state.connectionId?.get()??'local')!==(owner.connectionId||'local'))return
      if(event.type==='session.updated'){
        if(event.payload?.operation!=='model')return
      }else{
        const model=event.payload?.model
        if(typeof model!=='string'||!model||model===lastModel)return
        lastModel=model
      }
      refresh()
    }
    // Token ticks render directly; only model/window/compression changes need
    // to remeasure categories. session.info also carries unrelated turn state.
    const signature=()=>{const usage=host.state.focusedUsage.get();return JSON.stringify([usage?.model,usage?.context_max,usage?.compressions])}
    let lastUsage=signature()
    const usageChanged=()=>{const next=signature();if(next!==lastUsage){lastUsage=next;refresh()}}
    const stops=[host.state.model?.listen(refresh),host.state.focusedUsage.listen(usageChanged),host.onEvent?.('session.info',changed),host.onEvent?.('session.updated',changed)]
    return()=>{clearTimeout(timer);stops.forEach(stop=>stop?.())}
  },[sid,scope])
  return revision
}
// ── Context files / loaded skills source rows ────────────────────────────────
// The gateway supplies original absolute Markdown paths. Only the local owner
// can open one. Opening is the audited
// bare-path route in the installed SDK: ctx.os.openExternal(path) → external-open
// → openLocalFilesystemPath → shell.openPath. Never file:// (it only reveals) and
// never a shell bridge, grant, command, or remote path.
const PATH_CONTROL_RE = /[\u0000-\u001f\u007f]/
const isAbsoluteSourcePath = value => {
  if (typeof value !== 'string') return false
  if (!value || value !== value.trim() || value.length > 4096 || PATH_CONTROL_RE.test(value)) return false
  if (value.split(/[\\/]/).some(part => part === '..' || part === '.')) return false
  if (value.startsWith('//')) return false
  return value.startsWith('/') || (/^[A-Za-z]:[\\/]/.test(value) && !value.slice(2).includes(':'))
}
export function absoluteMarkdownSource(value) {
  if (!isAbsoluteSourcePath(value)) return null
  return /\.md$/i.test(value.split(/[\\/]/).pop() || '') ? value : null
}
export function contextSourceRows(files, options = {}) {
  const local = options.local !== false
  const seen = new Set(), rows = []
  for (const file of Array.isArray(files) ? files : []) {
    if (!file || typeof file !== 'object') continue
    const path = typeof file.path === 'string' ? file.path : ''
    const label = typeof file.label === 'string' && file.label.trim() ? file.label.trim() : (path.split(/[\\/]/).pop() || 'Context file')
    const key = path || `label:${label}:${rows.length}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({ label, path, target: local && file.status !== 'skipped' ? absoluteMarkdownSource(path) : null, tokens: finite(file.est_tokens) ? file.est_tokens : null, soul: label === 'SOUL.md' || path.split(/[\\/]/).pop() === 'SOUL.md' })
  }
  rows.sort((a, b) => Number(b.soul) - Number(a.soul))
  return rows
}
export async function readSkillSourceRows(request, sid, local, current) {
  if (!current()) throw new Error('Skill history is no longer current.')
  const result = await request('session.history', {session_id: sid, view: 'skills'})
  if (!current()) throw new Error('Skill history is no longer current.')
  if (!Array.isArray(result?.loaded_skills) || result.count !== result.loaded_skills.length) {
    throw new Error('Skill history unavailable.')
  }
  return result.loaded_skills.map(row => {
    if (!row || typeof row.name !== 'string' || !row.name) throw new Error('Skill history unavailable.')
    const target = local && typeof row.path === 'string' && row.path.split(/[\\/]/).pop() === 'SKILL.md' ? absoluteMarkdownSource(row.path) : null
    return {name:row.name, target, note:target ? null : 'Source unavailable'}
  })
}
// Rechecked at click time, never at bind time: an explicit click in the still-current
// owner, lifecycle and local connection is the only thing that reaches the OS.
export function createSourceOpener({ openExternal, owner, current = () => true, isActive = () => true }) {
  const readOwner = typeof owner === 'function' ? owner : () => owner
  return target => {
    if (typeof openExternal !== 'function') return false
    const activeOwner = readOwner()
    if (!activeOwner || typeof activeOwner.profile !== 'string' || !activeOwner.profile) return false
    if (activeOwner.connectionId !== 'local') return false
    if (!current() || !isActive()) return false
    const path = absoluteMarkdownSource(target)
    if (!path) return false
    try {
      const pending = openExternal(path)
      if (pending && typeof pending.catch === 'function') pending.catch(() => {})
      return true
    } catch { return false }
  }
}
export function ContextSources({ contextRows, contextReady, skills, skillsStatus, skillsOpen, onSkillsToggle, openSource }) {
  const files = Array.isArray(contextRows) ? contextRows : []
  const skillRows = Array.isArray(skills) ? skills : []
  const skillsOpenRef = useRef(!!skillsOpen)
  skillsOpenRef.current = !!skillsOpen
  const contextBody = !contextReady ? 'Loading context files…' : files.length ? files.map((row, index) => {
    const key = row.path || `${row.label}:${index}`
    const name = jsx('span', { className: 'pd-source-name', children: row.label })
    const meta = row.tokens === null ? null : jsx('span', { className: 'pd-source-meta', children: count(row.tokens) })
    return row.target
      ? jsxs('button', { type: 'button', className: 'pd-source-row', title: `Open in another app: ${row.path}`, onClick: () => openSource(row.target), children: [name, meta, jsx('span', { className: 'pd-source-open', 'aria-hidden': true, children: '↗' })] }, key)
      : jsxs('div', { className: 'pd-source-row pd-source-static', title: row.path || row.label, children: [name, meta] }, key)
  }) : 'No file breakdown reported.'
  const skillsBody = skillsStatus === 'loading' ? 'Loading skills…'
    : skillsStatus === 'error' ? 'Skill history unavailable.'
      : skillsStatus === 'unavailable' ? 'Skill history needs a resolved session.'
      : skillsStatus === 'ready' ? (skillRows.length ? skillRows.map((row, index) => {
        const key = row.target || `${row.name}:${index}`
        const name = jsx('span', { className: 'pd-source-name', children: row.name })
        const note = row.target ? null : jsx('span', { className: 'pd-source-note', children: row.note || 'Source unavailable' })
        return row.target
          ? jsxs('button', { type: 'button', className: 'pd-source-row', title: `Open in another app: ${row.target}`, onClick: () => openSource(row.target), children: [name, note, jsx('span', { className: 'pd-source-open', 'aria-hidden': true, children: '↗' })] }, key)
          : jsxs('div', { className: 'pd-source-row pd-source-static', children: [name, note] }, key)
      }) : 'No skill loads found in this chat.')
        : 'Open to check which skills this chat has loaded.'
  return jsxs(Fragment, { children: [
    jsxs('details', { children: [jsxs('summary', { children: ['Context files', jsx('span', { className: 'pd-count', children: contextReady ? String(files.length) : '0' })] }), jsx('div', { className: 'pd-detail-body', children: contextBody })] }, 'context-files'),
    jsxs('details', { open: !!skillsOpen, onToggle: event => { const open = !!event.currentTarget.open; if (open !== skillsOpenRef.current) { skillsOpenRef.current = open; onSkillsToggle(open) } }, children: [jsxs('summary', { children: ['Skills', jsx('span', { className: 'pd-count', children: skillsStatus === 'ready' ? String(skillRows.length) : '0' })] }), jsx('div', { className: 'pd-detail-body', children: skillsBody })] }, 'skills')
  ] })
}
// A visible Workspace offers a mount to the focused composer's native status
// stack. Watching the scroll body's layout (not the placeholder height or its
// scroll intersection) also covers folded Workspace, Files and Terminal.
function ActivityMount({sid,storedId,registerActivity,registerPreview,registerChanges}) {
  const ref=useRef(null),previewRef=useRef(null),changesRef=useRef(null)
  useLayoutEffect(()=>{
    const element=ref.current,previewElement=previewRef.current,body=element?.closest('.pd-scroll-body'),panel=element?.closest('.pm-details')
    if(!body||!panel||!sid)return
    let dispose=null
    const sync=()=>{
      // Open sidebar on any tab keeps the rows here: the Files and Terminal tabs only
      // hide this scroll body. A hidden or closed sidebar hands them back to the composer.
      const visible=element.isConnected&&panel.getClientRects().length>0&&panel.clientWidth>0&&panel.clientHeight>0&&
        !element.closest('[hidden],[inert],[data-pane-hidden]')
      if(visible&&!dispose){
        // One visibility watcher registers both host mounts: the composer's
        // Activity portal and its Preview portal claim them independently.
        const stopActivity=registerActivity({element,runtimeId:sid,storedSessionId:storedId})
        const stopPreview=registerPreview?registerPreview({element:previewElement,runtimeId:sid,storedSessionId:storedId}):null
        const stopChanges=registerChanges?registerChanges({element:changesRef.current,runtimeId:sid,storedSessionId:storedId}):null
        dispose=()=>{stopActivity();stopPreview?.();stopChanges?.()}
      }
      if(!visible&&dispose){dispose();dispose=null}
    }
    const resize=new ResizeObserver(sync),attributes=new MutationObserver(sync)
    resize.observe(body);resize.observe(panel)
    for(let node=body;node;node=node.parentElement){
      attributes.observe(node,{attributes:true,attributeFilter:['hidden','inert','data-pane-hidden']})
    }
    sync()
    // The native Activity and Preview rows carry no number. Give each one, so a
    // quiet section reads 0 like the rows above it: Activity from its own summary
    // (running, queued, finished), Preview from its rows while it is open.
    const wrap=element.parentElement
    const tally=()=>{
      for(const section of wrap.querySelectorAll('[data-slot="workspace-activity"],[data-slot="workspace-preview"]')){
        const toggle=section.querySelector('.workspace-activity__toggle'),rows=section.querySelectorAll('[data-slot="workspace-activity-row"]').length
        const named=(toggle?.title.match(/\d+/g)||[]).reduce((sum,n)=>sum+Number(n),0)
        const open=toggle?.getAttribute('aria-expanded')==='true'
        const next=named||(open?rows:Number(section.dataset.pmCount||0))
        if(section.dataset.pmCount!==String(next)){section.dataset.pmCount=String(next);section.style.setProperty('--pd-count',`"${next}"`)}
      }
    }
    const counter=new MutationObserver(tally);counter.observe(wrap,{childList:true,subtree:true,attributes:true,attributeFilter:['title','aria-expanded']});tally()
    return()=>{resize.disconnect();attributes.disconnect();counter.disconnect();dispose?.()}
  },[sid,storedId,registerActivity,registerPreview,registerChanges])
  return jsxs('div',{children:[
    jsx('div',{ref,'data-slot':'workspace-activity-mount'}),
    jsx('div',{ref:previewRef,'data-slot':'workspace-preview-mount'}),
    jsx('div',{ref:changesRef,'data-slot':'workspace-changes-mount'})
  ]})
}
// What belongs to one chat, built anew for each so that no reading of one is ever shown in another.
function ChatSections({sid,storedId,owner,visible,lifecycle,openExternal,registerActivity,registerPreview,registerChanges}) {
  const busy=useValue(host.state.busy)
  const client=useQueryClient(),scope=JSON.stringify([owner?.connectionId,owner?.profile,sid])
  const alive=useRef(true)
  useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
  const current=()=>alive.current&&lifecycle.isActive()&&host.paneVisibility(`${ID}:panel`).get()&&host.state.focusedSessionId.get()===sid&&ownerKey(host.state.focusedSessionOwner?.get())===ownerKey(owner)
  const [confirm,setConfirm]=useState(false),[compacting,setCompacting]=useState(false),[notice,setNotice]=useState('')
  const contextFold=useFold('context',true),sourcesFold=useFold('sources',true)
  const [activeSource,setActiveSource]=useState(null)
  const toggleSource=key=>setActiveSource(prev=>prev===key?null:key)
  const enabled=!!sid&&!!owner,contextRevision=useContextRevision(sid,owner,current)
  const localOwner=owner?.connectionId==='local'
  const sourcesOpen=enabled&&visible&&sourcesFold[0],skillsOpen=sourcesOpen&&activeSource==='skills'
  const needsBreakdown=enabled&&visible&&(contextFold[0]||sourcesOpen)
  const trackUsage=needsBreakdown&&busy&&contextFold[0]
  const liveUsage={
    model:useUsageValue('model',trackUsage),context_used:useUsageValue('context_used',trackUsage),
    context_max:useUsageValue('context_max',trackUsage),context_estimated:useUsageValue('context_estimated',trackUsage)
  }
  const latestContextRevision=useRef(contextRevision)
  latestContextRevision.current=contextRevision
  const breakdown=useQuery({queryKey:[ID,scope,'context',contextInstance,contextRevision],queryFn:async({signal})=>{
    const reading=await requestOwned(owner,'session.context_breakdown',{session_id:sid},undefined,()=>current()&&!signal.aborted&&latestContextRevision.current===contextRevision)
    if(signal.aborted||!current()||latestContextRevision.current!==contextRevision)throw new Error('Context reading is no longer current.')
    rememberContext(scope,reading)
    return reading
  },placeholderData:previous=>hasContextWindow(previous)?previous:peekContext(scope),enabled:needsBreakdown,retry:false,gcTime:0,staleTime:30000,refetchOnWindowFocus:false})

  const mcpOwner=ownerKey(owner)
  const servers=useQuery({queryKey:[ID,mcpOwner,'mcp'],queryFn:async()=>{
    const res=await requestOwned(owner,'mcp.servers.list',{},undefined,current)
    rememberMcpServers(mcpOwner,res)
    return res
  },placeholderData:previous=>previous??peekMcpServers(mcpOwner),enabled:sourcesOpen,retry:false,staleTime:300000,refetchOnWindowFocus:false})
  // Read source metadata only while Skills is open; refresh at turn completion.
  const skills=useQuery({queryKey:[ID,scope,'skills'],queryFn:async({signal})=>{
    const stillCurrent=()=>current()&&!signal.aborted
    return readSkillSourceRows((method,params)=>requestOwned(owner,method,params,undefined,stillCurrent),sid,localOwner,stillCurrent)
  },enabled:enabled&&skillsOpen,retry:false,staleTime:0,gcTime:0,refetchOnWindowFocus:false})
  const wasBusy=useRef(busy)
  useEffect(()=>{
    const completed=wasBusy.current&&!busy
    wasBusy.current=busy
    if(completed&&enabled)void client.invalidateQueries({queryKey:[ID,scope,'context']})
    if(completed&&skillsOpen&&enabled)void client.invalidateQueries({queryKey:[ID,scope,'skills']})
  },[busy,skillsOpen,enabled,scope,client])
  const reading=enabled&&current()?breakdown.data:null
  // Agent eviction during a model switch can temporarily report a zero window.
  // Keep the last useful reading, explicitly labelled as such, never 0 / 0.
  const b=hasContextWindow(reading)?reading:enabled&&current()?peekContext(scope)||reading:null
  // A just-selected model can arrive before the prior model's last usage tick.
  // Never apply that tick's window/count to the new model's breakdown.
  const live=busy&&b?.model&&liveUsage?.model===b.model&&finite(liveUsage.context_used)&&liveUsage.context_max>0&&finite(liveUsage.context_max)&&(breakdown.isPlaceholderData||!hasContextWindow(reading)||liveUsage.context_max===reading.context_max)?liveUsage:null
  const base=live||(hasContextWindow(b)?b:{}),max=finite(base.context_max)?base.context_max:null,used=finite(base.context_used)?base.context_used:null
  const percent=max>0&&used!==null?Math.min(100,used/max*100):null,free=max>0&&used!==null?Math.max(0,max-used):null,categories=useMemo(()=>normalizeCategories(b),[b])
  const lastReported=hasContextWindow(b)?` Showing last reported values${b.model?' for '+b.model:''}.`:''
  const contextNote=!enabled?'Waiting for a resolved session.':breakdown.isError?'Context refresh unavailable.'+lastReported:breakdown.isFetching&&b?'Updating context…'+lastReported:reading&&!hasContextWindow(reading)?'Context window not reported yet.'+lastReported:!b?'Loading context breakdown…':`${base.context_estimated!==false?'Estimated usage. ':''}Category estimates refresh on model changes and at turn end.${live?' Usage is live.':''}`
  const contextModel=typeof b?.model==='string'&&b.model?b.model:null
  const pending=!breakdown.isPlaceholderData&&!breakdown.isError&&!breakdown.isFetching?reading?.deferred_model:null
  const pendingLabel=pending?.state==='queued'?'Next turn':pending?.state==='confirmation_required'?'Awaiting approval':null
  const nextModel=typeof pending?.model==='string'&&pending.model?pending.model:null
  const sum=categories.reduce((n,c)=>n+c.tokens,0)

  const serverRows=Array.isArray(servers.data)?servers.data:Array.isArray(servers.data?.servers)?servers.data.servers:[]
  const contextRows=useMemo(()=>sourcesOpen?contextSourceRows(b?.context_files,{local:localOwner}):[],[sourcesOpen,b,localOwner])
  const openSource=createSourceOpener({openExternal,owner:()=>owner,current,isActive:()=>lifecycle.isActive()})
  const skillRows=enabled&&current()&&Array.isArray(skills.data)?skills.data:[]
  const skillsStatus=!skillsOpen?'idle':!enabled?'unavailable':skills.isError?'error':skills.data?'ready':'loading'

  const compact=async()=>{
    const generation=lifecycle.generation
    const allowed=()=>current()&&generation===lifecycle.generation&&!host.state.busy.get()
    if(!enabled||compacting||!allowed()){setConfirm(false);return}
    setCompacting(true);setConfirm(false);setNotice('Compacting this conversation…')
    try{await requestOwned(owner,'session.compress',{session_id:sid},120000,allowed);if(!allowed())return;await client.invalidateQueries({queryKey:[ID,scope,'context']});if(allowed())setNotice('Conversation compacted.')}catch{if(allowed())setNotice('Could not compact this conversation. No retry was sent.')}finally{if(current()&&generation===lifecycle.generation)setCompacting(false)}
  }
  const renderSourcesDrawer=()=>{
    if(!activeSource||!sourcesOpen)return null
    if(activeSource==='mcp'){
      return jsx('div',{className:'pd-sources-drawer',children:!servers.data&&servers.isFetching?'Loading servers…':serverRows.length?serverRows.map((server,i)=>jsx(McpServerRow,{server},i)):servers.isError?'Server inventory unavailable.':'No server inventory reported.'})
    }
    if(activeSource==='files'){
      const body=!b?'Loading context files…':contextRows.length?contextRows.map((row,index)=>{
        const key=row.path||`${row.label}:${index}`
        const name=jsx('span',{className:'pd-source-name',children:row.label})
        const meta=row.tokens===null?null:jsx('span',{className:'pd-source-meta',children:count(row.tokens)})
        return row.target
          ?jsxs('button',{type:'button',className:'pd-source-row',title:`Open in another app: ${row.path}`,onClick:()=>openSource(row.target),children:[name,meta,jsx('span',{className:'pd-source-open','aria-hidden':true,children:'↗'})]},key)
          :jsxs('div',{className:'pd-source-row pd-source-static',title:row.path||row.label,children:[name,meta]},key)
      }):'No file breakdown reported.'
      return jsx('div',{className:'pd-sources-drawer',children:body})
    }
    if(activeSource==='skills'){
      const body=skillsStatus==='loading'?'Loading skills…'
        :skillsStatus==='error'?'Skill history unavailable.'
        :skillsStatus==='unavailable'?'Skill history needs a resolved session.'
        :skillsStatus==='ready'?(skillRows.length?skillRows.map((row,index)=>{
          const key=row.target||`${row.name}:${index}`
          const name=jsx('span',{className:'pd-source-name',children:row.name})
          const note=row.target?null:jsx('span',{className:'pd-source-note',children:row.note||'Source unavailable'})
          return row.target
            ?jsxs('button',{type:'button',className:'pd-source-row',title:`Open in another app: ${row.target}`,onClick:()=>openSource(row.target),children:[name,note,jsx('span',{className:'pd-source-open','aria-hidden':true,children:'↗'})]},key)
            :jsxs('div',{className:'pd-source-row pd-source-static',children:[name,note]},key)
        }):'No skill loads found in this chat.')
        :'Open to check which skills this chat has loaded.'
      return jsx('div',{className:'pd-sources-drawer',children:body})
    }
    return null
  }
  const sourceIcons={
    mcp:jsx('svg',{width:15,height:15,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,children:jsx('path',{d:'M12 22v-5M9 8V2M15 8V2M18 8v5a6 6 0 0 1-12 0V8Z'})}),
    files:jsx('svg',{width:15,height:15,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,children:jsx('path',{d:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8M8 17h5'})}),
    skills:jsx('svg',{width:15,height:15,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,children:jsx('path',{d:'m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2Z'})})
  }
  const sourceItems=[
    {key:'mcp',label:'MCP',val:servers.data?String(serverRows.length):'—'},
    {key:'files',label:'Files',val:b?String(contextRows.length):'—'},
    {key:'skills',label:'Skills',val:skillsStatus==='ready'?String(skillRows.length):'—'}
  ]
  return jsxs(Fragment,{children:[
    jsxs(SectionBody,{fold:contextFold,label:'Context',children:[
      contextModel&&jsx('div',{className:'pd-ctx-model',title:contextModel,children:modelLabel(contextModel)},'context-model'),
      pendingLabel&&nextModel&&jsx('div',{className:'pd-note-compact',style:{marginTop:0,marginBottom:4},children:`${pendingLabel}: ${modelLabel(nextModel)}`},'deferred-model'),
      percent===null?jsx('p',{className:'pd-context-empty',children:!enabled?'Usage appears after your first message.':breakdown.isError?'Context unavailable.':breakdown.isFetching?'Checking context…':'Context size not reported.'})
      :jsxs(Fragment,{children:[
        jsxs('div',{className:'pd-ctx-head',children:[
          jsx('span',{children:`${Math.round(percent)}% used`}),
          jsx('span',{className:'pd-ctx-nums',children:`${count(used)} / ${count(max)}`})
        ]}),
        jsx('div',{className:'pd-meter-v2',role:'meter','aria-label':'Context used','aria-valuenow':Math.round(percent),'aria-valuemin':0,'aria-valuemax':100,
          children:jsx('div',{style:{width:`${percent}%`},children:sum?categories.filter(c=>c.tokens>0).map(c=>jsx('span',{title:`${c.label} · ${count(c.tokens)}`,style:{flex:c.tokens,background:c.color}},c.id)):null})}),
        (breakdown.isError||(!breakdown.isFetching&&!hasContextWindow(reading)))&&jsx('p',{className:'pd-note-compact',children:'Last reported usage'})
      ]}),
      enabled&&jsxs('div',{className:'pd-ctx-actions',children:[
        jsx(CacheBadge,{active:visible&&contextFold[0]}),
        jsxs('button',{type:'button',className:'pd-btn-quiet',disabled:!enabled||busy||compacting,onClick:()=>{if(current())setConfirm(true)},children:[
          jsx('svg',{width:13,height:13,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,children:jsx('path',{d:'M4 9h5V4M20 15h-5v5M9 9 3.5 3.5M15 15l5.5 5.5'})}),
          compacting?'Compacting…':'Compact'
        ]})
      ]}),
      confirm&&jsxs('div',{className:'pd-confirm',children:['Summarize this conversation to free context? The detailed history may no longer be in the active prompt.',jsxs('div',{children:[jsx('button',{onClick:compact,children:'Compact'}),jsx('button',{onClick:()=>setConfirm(false),children:'Cancel'})]})]}),
      notice&&jsx('p',{className:'pd-note-compact',role:'status',children:notice}),
      (categories.length>0||free!==null)&&jsxs('div',{className:'pd-bd-card',title:contextNote,children:[
        ...categories.map(c=>jsx(MeterRow,{...c,max},c.id)),
        free!==null&&jsx('div',{className:'pd-bd-free',children:jsx(MeterRow,{label:'Free space',tokens:free,color:'color-mix(in srgb,var(--ui-text-primary,#f5f5f5) 26%,transparent)',max})})
      ]})
    ]}),
    enabled&&jsx(LiveActivityCard,{visible,sid,storedId,owner,scope,current,busy,registerActivity,registerPreview,registerChanges}),
    enabled&&jsxs(SectionBody,{fold:sourcesFold,label:'Sources',className:'pd-divider',children:[
      jsx('div',{className:'pd-source-list',children:sourceItems.map(item=>jsxs(Fragment,{children:[
        jsxs('button',{type:'button',className:'pd-source-item','aria-expanded':activeSource===item.key,onClick:()=>toggleSource(item.key),children:[
          jsx('span',{className:'pd-source-icon',children:sourceIcons[item.key]}),
          jsx('span',{className:'pd-source-item-label',children:item.label}),
          jsx('span',{className:'pd-source-item-val',children:item.val})
        ]}),
        activeSource===item.key&&renderSourcesDrawer()
      ]},item.key))})
    ]}),
    jsx(ThisChatDrive,{sid,visible})
  ]})
}
// The sidebar around them stays from chat to chat. It holds the flags on the page's root and lays the app's own
// controls over its rows: built anew at every switch, it restyled the whole window over and over.
function DetailsPanel({chat,sid,owner,...rest}) {
  const [workspace,setWorkspace]=useState(false),body=useRef(null),scrolled=useRef(false),last=useRef(chat)
  const foreground=useSyncExternalStore(subscribeVisibility,()=>!document.hidden)
  const visible=workspace&&foreground
  const detailsVisible=useValue(host.paneVisibility(`${ID}:panel`))
  // Each chat starts at the top. Asked only of a list that was scrolled: moving it lays the page out.
  useLayoutEffect(()=>{
    if(last.current===chat)return
    last.current=chat
    if(scrolled.current){scrolled.current=false;body.current.scrollTop=0}
  },[chat])
  return jsxs(Fragment,{children:[
    jsx('div',{className:'pd-workspace-frame',children:jsx(WorkspaceTools,{active:detailsVisible,scope:JSON.stringify([owner?.connectionId,owner?.profile,sid]),onWorkspace:setWorkspace})}),
    jsxs('div',{ref:body,className:'pd-scroll-body',id:'pm-sidebar-workspace-body',role:'tabpanel','aria-labelledby':'pm-sidebar-workspace-tab',onScroll:()=>{scrolled.current=true},children:[
      jsx(ChatSections,{sid,owner,visible,...rest},chat),
      jsx(Environment,{},'environment'),
      jsx(AudioSection,{},'audio'),
      jsx(UsageSection,{},'usage'),
      jsx(FoldSection,{id:'terminal',label:'Terminal',defaultOpen:false,className:'pd-terminal-launcher pd-tight',children:[jsx(NativeSlot,{kind:'terminal',fallback:'Native terminal control not available.'},'slot')]},'terminal')
    ]})
  ]})
}
const ownerKey=owner=>owner?JSON.stringify([owner.connectionId||'local',owner.profile]):null
function Panel({lifecycle,openExternal,registerActivity,registerPreview,registerChanges}){
  const sid=useValue(host.state.focusedSessionId)
  const storedId=host.state.focusedStoredSessionId?useValue(host.state.focusedStoredSessionId):null
  const generation=useValue(lifecycle.epoch)
  const visible=useValue(host.paneVisibility(`${ID}:panel`))
  const focusedOwner=host.state.focusedSessionOwner?useValue(host.state.focusedSessionOwner):null
  useLayoutEffect(()=>{
    if(!visible)return
    const token={}
    holdRootFlag('data-pm-details',token,true)
    return()=>holdRootFlag('data-pm-details',token,false)
  },[visible])
  // Folded away behind a page it is not visible either, but it comes back with the chat: it stays built.
  const drawn=useRef(false)
  if(visible)drawn.current=true
  else if(document.documentElement.getAttribute('data-page-columns')!=='kept')drawn.current=false
  if(!drawn.current)return null
  return jsxs('aside',{className:'pm-details','aria-label':'Session details',children:[
    jsx('style',{children:CSS+ISLAND_CSS}),
    jsx(DetailsPanel,{chat:JSON.stringify([ownerKey(focusedOwner),sid,storedId,generation]),sid,storedId,owner:focusedOwner,lifecycle,openExternal,registerActivity,registerPreview,registerChanges})
  ]})
}
// The SDK exposes no route-classifier atom. Native render slots supply the
// lifecycle instead: a visible composer owns chat chrome, a workspace page
// header vetoes it (even beside a split chat), and overlays unmount titlebar.
// Never infer chat from a retained focused id or maintain a pathname blacklist.
// Older packaged hosts have no layout.chatCompanion projection. Reorder the
// existing flex tracks of the unified layout without moving webviews or panes.
function legacyRail(ctx, markers, visible, paneOf){
  const RAIL='pm-right-column',rootSel='[data-tree-split="pm-unified-root"]',key='pm-session-details.railSizes.v1'
  let last='',lastTarget='',frame=0,drag=null,dead=false
  const css=document.createElement('style');document.head.append(css)
  let sizes={};try{sizes=JSON.parse(localStorage.getItem(key)||'{}')||{}}catch{}
  const save=()=>{try{localStorage.setItem(key,JSON.stringify(sizes))}catch{}}
  const group=t=>t.querySelector(':scope > [data-tree-group],:scope > [data-tree-split]')
  const id=t=>{const g=group(t);return g?.dataset.treeSplit||g?.dataset.treeGroup||''}
  const own=t=>{const g=group(t);return `[${g.dataset.treeSplit?'data-tree-split':'data-tree-group'}="${globalThis.CSS.escape(id(t))}"]`}
  const sel=t=>`${rootSel} > div:has(> ${own(t)})`
  // A track's resize handle, by a :has() on the handle itself: nothing may stand under one.
  const sash=t=>`${rootSel} > div > [data-sash-overlap]:is(${own(t)} ~ *, :has(~ ${own(t)}))`
  // Inline panes carry no data-pane-id on the packaged renderer. Chat surfaces
  // do carry the same data-composer-target the app uses to route input.
  const targetOf=n=>n?.closest?.('[data-composer-target]')?.getAttribute('data-composer-target')||''
  const isChatTarget=t=>t==='main'||t.startsWith('tile:')
  // Also while the column is folded: its place beside the chat and the other tracks' widths are the same then, so
  // nothing is laid out a second time once the fold has ended.
  const model=()=>{
    const root=document.querySelector(rootSel);if(!root||document.documentElement.dataset.pmSessionChat!=='true'||document.querySelector('[data-layout-edit="true"]'))return
    const tracks=[...root.children],rail=tracks.find(t=>id(t)==='pm-right-column');if(!rail)return
    const chats=[...markers.chat].filter(visible),selected=host.state.focusedStoredSessionId?.get(),tile=selected&&`session-tile:${selected}`,tileTarget=selected&&`tile:${selected}`
    const chat=chats.find(n=>paneOf(n)===last)||chats.find(n=>paneOf(n)===tile)||chats.find(n=>targetOf(n)===lastTarget)||chats.find(n=>targetOf(n)===tileTarget)||chats.find(n=>paneOf(n)==='workspace')||chats.find(n=>targetOf(n)==='main')||chats[0]
    const at=tracks.find(t=>chat&&t.contains(chat));if(!at||at===rail||tracks.some(t=>!id(t)))return
    const order=tracks.filter(t=>t!==rail);order.splice(order.indexOf(at)+1,0,rail);return {root,tracks,order,at}
  }
  // A minimized native group becomes a vertical tab strip. Keep its visual
  // order, but let Hermes own its collapsed width, even between paints.
  const verticalRail='[role="tablist"][aria-orientation="vertical"] [data-tree-tab]'
  const minimized=t=>t.matches(`:has(> [data-tree-group] ${verticalRail})`)
  const flexOf=v=>v.share?`0 1 ${+(v.share*100).toFixed(4)}%`:v.fixed?`0 1 ${v.n}px`:`${v.n} ${v.n} 0px`
  // (So does a site or a doc of Artifacts, or a chat's document, which open in the same column.)
  // A Browser beside the chat stands still: it holds a share of the window, and the chat alone gives and takes the room of
  // the two sidebars. Its page is never resized by a sidebar, not during the fold and not after it.
  const isBrowser=t=>Boolean(t.querySelector('[aria-selected="true"]:is([data-tree-tab="preview"],[data-tree-tab^="preview-tile:"],[data-tree-tab^="plugin-workspace:workbench:panel:"],[data-tree-tab^="plugin-workspace:pm-artifact-catalogue:canvas:"])'))
  const usable=v=>Boolean(v)&&Number.isFinite(v.n)&&v.n>0
  const nativeGrow=t=>parseFloat(t.style.flexGrow)||0
  // The app's own weight for a track. A share taken from the app's layout is taken again when the app changes that weight;
  // a width set by hand stays.
  const weightOf=(m,t)=>{const sum=m.tracks.reduce((n,x)=>n+nativeGrow(x),0);return sum?Math.round(nativeGrow(t)/sum*1000):0}
  const moving=()=>document.documentElement.hasAttribute('data-pm-right-motion')||Boolean(document.querySelector(`${rootSel}>[data-side-motion]`))
  // A saved width is a basis, never a pin: a side folded by the app (data-side-closed) or the right
  // column folded here (data-pm-right-hidden) must be free to run its basis to zero.
  const pinned=t=>id(t)===RAIL?':root:not([data-pm-right-hidden="true"]) ':''
  // The column on the far side of the rail (a Browser, a file), if one is open. With none, the rail's edge has nothing to move.
  const beyond=row=>{const t=row[row.findIndex(x=>id(x)===RAIL)+1];return t&&!minimized(t)?t:null}
  // The unified layout has no projection outside chat, but Sessions still owes
  // the user the width they chose. Resolve that one track on demand.
  const sessionsRow=()=>{const root=document.querySelector(rootSel),t=root&&[...root.children].find(x=>id(x)==='pm-sessions'),v=t&&sizes[id(t)];return t&&v&&Number.isFinite(v.n)&&v.n>0?{t,v}:null}
  const rulesFor=m=>{
    // The tracks that share what is left. Their saved widths are weights against each other, so they count only when
    // every one of them has one: a saved chat beside a new Browser would leave it no room at all.
    const open=m.tracks.filter(t=>nativeGrow(t)>0),still=open.filter(t=>t!==m.at&&sizes[id(t)]?.share),rest=open.filter(t=>!still.includes(t))
    const all=rest.every(t=>usable(sizes[id(t)]))
    return m.order.map((t,i)=>{
      const track=sel(t);let v=id(t)===RAIL?{fixed:true,n:parseFloat(CONTEXT_WIDTH)}:sizes[id(t)]
      if(rest.includes(t)){if(!all)v=still.length?{n:nativeGrow(t)*1000}:null;else if(still.length&&v.fixed)v={n:v.n}}
      return `${track}{order:${i}!important}\n`+(usable(v)?`${pinned(t)}${track}:not([data-side-closed]):not(:has(> [data-tree-group] ${verticalRail})){flex:${flexOf(v)}!important}\n`:'')
    }).join('')+(beyond(m.order.filter(t=>nativeGrow(t)>0||id(t)===RAIL))?'':`${sash(m.order.find(t=>id(t)===RAIL))}{pointer-events:none!important}\n`)
  }
  const paint=()=>{
    frame=0;if(dead)return
    const m=model();let rules=''
    if(m){
      rules=rulesFor(m)
      // A Browser seen for the first time is laid out by the app, then keeps that share of the row.
      const fresh=drag||moving()?[]:m.tracks.filter(t=>t!==m.at&&nativeGrow(t)>0&&isBrowser(t)&&(!sizes[id(t)]?.share||(sizes[id(t)].auto!==undefined&&sizes[id(t)].auto!==weightOf(m,t)))&&!minimized(t))
      if(fresh.length){
        for(const t of fresh)if(sizes[id(t)]?.auto!==undefined){sizes={...sizes};delete sizes[id(t)]}
        rules=rulesFor(m)
        if(css.textContent!==rules)css.textContent=rules
        const row=m.root.getBoundingClientRect().width,found=fresh.map(t=>[id(t),t.getBoundingClientRect().width,sizes[id(t)]?{}:{auto:weightOf(m,t)}]).filter(([,w])=>w>64&&w<row)
        if(found.length){
          const here=new Set(m.tracks.map(id))
          sizes=Object.fromEntries(Object.entries(sizes).filter(([k,v])=>v?.auto===undefined||here.has(k)))
          for(const [k,w,auto] of found)sizes[k]={fixed:true,n:w,share:w/row,...auto}
          save();rules=rulesFor(m)
        }
      }
    }else if(!document.querySelector('[data-layout-edit="true"]')){
      // Projection inactive: emit the saved Sessions width and nothing else, so
      // every other track keeps its native inline sizing and no rule duplicates
      // the chat projection's copy of this same declaration.
      const row=sessionsRow()
      if(row)rules+=`${sel(row.t)}:not([data-side-closed]):not(:has(> [data-tree-group] ${verticalRail})){flex:${flexOf(row.v)}!important}\n`
    }
    if(css.textContent!==rules)css.textContent=rules
  }
  const schedule=()=>{if(!frame&&!dead)frame=requestAnimationFrame(paint)}
  const remember=e=>{const p=paneOf(e.target);if(p==='workspace'||p?.startsWith('session-tile:')){last=p;lastTarget='';schedule();return}const t=targetOf(e.target);if(isChatTarget(t)){lastTarget=t;last='';schedule()}}
  const seam=e=>{
    const h=e.target.closest?.('[data-sash-overlap]');if(!h)return
    const root=document.querySelector(rootSel);if(!root||h.parentElement?.parentElement!==root||document.querySelector('[data-layout-edit="true"]'))return
    const m=model(),b=h.parentElement,shown=(m?m.order:[...root.children]).filter(t=>t.getBoundingClientRect().width>0),i=shown.indexOf(b),left=shown[i-1]
    // The rail keeps its width, so its far edge moves the same two columns as its near one: the chat and what is beyond.
    const far=m&&left&&id(left)===RAIL&&b===beyond(shown),a=far?shown[i-2]:left
    if(i<0||!a||minimized(a)||minimized(b))return
    // Without the projection the only seam this rail owns is the one Sessions
    // itself borders, in displayed order; its neighbor is never re-saved.
    if(!m){
      if(id(a)==='pm-sessions')return {h,sessions:a,neighbor:b,direction:1}
      if(id(b)==='pm-sessions')return {h,sessions:b,neighbor:a,direction:-1}
      return
    }
    if(far)return {h,a,b:shown[i-1],shown,browser:b}
    const browser=id(b)===RAIL?beyond(shown):null
    if(id(b)===RAIL&&!browser)return
    const original=m.tracks.filter(t=>shown.includes(t));if(!browser&&id(a)!==RAIL&&id(b)!==RAIL&&original[original.indexOf(b)-1]===a&&!Object.keys(sizes).length)return
    return {h,a,b,shown,browser}
  }
  // Outside chat the seam still moves, but only the Sessions entry is written to
  // the shared saved sizes: the neighbor keeps its native width and geometry.
  const plainDown=(e,s)=>{
    const ca=getComputedStyle(s.sessions),cb=getComputedStyle(s.neighbor),a=s.sessions.getBoundingClientRect().width,b=s.neighbor.getBoundingClientRect().width
    const min=Math.max(64,parseFloat(ca.minWidth)||0),max=parseFloat(ca.maxWidth)||Infinity,bmin=Math.max(64,parseFloat(cb.minWidth)||0),bmax=parseFloat(cb.maxWidth)||Infinity
    const fixed=parseFloat(ca.flexGrow)===0,start=e.clientX,prior=sizes
    let moved=false
    const move=v=>{
      if(v.pointerId!==e.pointerId)return
      const delta=s.direction*(v.clientX-start);if(!delta&&!moved)return
      const d=Math.max(Math.max(min-a,b-bmax),Math.min(Math.min(max-a,b-bmin),delta))
      if(delta)moved=true
      sizes={...sizes,['pm-sessions']:{fixed,n:Math.max(1,a+d)}}
      paint()
    };const end=v=>{if(v&&v.pointerId!==e.pointerId)return;const cancel=!v||v.type==='pointercancel';if(cancel||!moved)sizes=prior;else save();s.h.removeEventListener('pointermove',move);s.h.removeEventListener('pointerup',end);s.h.removeEventListener('pointercancel',end);s.h.removeEventListener('lostpointercapture',end);drag=null;paint()};drag=end;s.h.setPointerCapture(e.pointerId);s.h.addEventListener('pointermove',move);s.h.addEventListener('pointerup',end);s.h.addEventListener('pointercancel',end);s.h.addEventListener('lostpointercapture',end)}
  // The rail rides. Its left edge trades width between the chat and the Browser
  // beyond it, so the rail keeps its width and slides, and so does its right edge.
  const measure=s=>{const tracks=s.shown.filter(t=>!minimized(t)).map(t=>{const c=getComputedStyle(t);return {t,w:t.getBoundingClientRect().width,fixed:parseFloat(c.flexGrow)===0,min:Math.max(64,parseFloat(c.minWidth)||0),max:parseFloat(c.maxWidth)||Infinity}});return {tracks,a:tracks.find(x=>x.t===s.a),b:tracks.find(x=>x.t===s.b),browser:tracks.find(x=>x.t===s.browser)}}
  const resize=(m,delta)=>{
    const row=document.querySelector(rootSel).getBoundingClientRect().width,grow=m.a,give=m.browser||m.b
    const lo=Math.max(grow.min-grow.w,give.w-give.max),hi=Math.min(grow.max-grow.w,give.w-give.min),d=lo>hi?0:Math.max(lo,Math.min(hi,delta))
    for(const x of m.tracks){const n=Math.max(1,x.w+(x===grow?d:x===give?-d:0));sizes[id(x.t)]=sizes[id(x.t)]?.share?{fixed:true,n,share:n/row}:{fixed:x.fixed,n}}
    return give.w-d
  }
  const down=e=>{if(e.button!==0||drag)return;const s=seam(e);if(!s)return;e.preventDefault();e.stopPropagation();if(s.sessions)return plainDown(e,s);const m=measure(s);if(!m.a||!m.b)return;const start=e.clientX,prior={...sizes}
    const move=v=>{
      if(v.pointerId!==e.pointerId)return
      resize(m,v.clientX-start)
      paint()
    };const end=v=>{if(v&&v.pointerId!==e.pointerId)return;const cancel=!v||v.type==='pointercancel';if(cancel)sizes=prior;else save();s.h.removeEventListener('pointermove',move);s.h.removeEventListener('pointerup',end);s.h.removeEventListener('pointercancel',end);s.h.removeEventListener('lostpointercapture',end);drag=null;schedule()};drag=end;s.h.setPointerCapture(e.pointerId);s.h.addEventListener('pointermove',move);s.h.addEventListener('pointerup',end);s.h.addEventListener('pointercancel',end);s.h.addEventListener('lostpointercapture',end)}
  // Double-click either edge of the rail: Browser to half the window, and back.
  let browserWas=0,browserSet=0
  const reset=e=>{const s=seam(e);if(!s)return;e.preventDefault();e.stopPropagation()
    if(s.sessions){delete sizes['pm-sessions']}
    else{
      const m=measure(s)
      if(m.a&&m.browser){const back=browserWas&&Math.abs(m.browser.w-browserSet)<3,target=back?browserWas:Math.round(window.innerWidth/2);browserWas=back?0:m.browser.w;browserSet=resize(m,m.browser.w-target)}
      else sizes={}
    }
    save();paint()}
  // A tree change is painted in the same tick (observer callbacks run before the frame renders),
  // so the order and widths never land a frame after the layout they correct.
  const now=()=>{if(dead)return;cancelAnimationFrame(frame);paint()}
  const observer=new MutationObserver(changes=>{if(pmOutsideTranscript(changes)&&changes.some(x=>x.type==='attributes'||[...x.addedNodes,...x.removedNodes].some(n=>n.nodeType===1&&(n.matches?.('[data-tree-split],[data-tree-group],[data-pane-id]')||n.querySelector?.('[data-tree-split],[data-tree-group],[data-pane-id]')))))now()});observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-pane-hidden','inert','hidden']});observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-pm-session-chat','data-layout-edit','data-pm-sidebar-view','data-pm-right-hidden']})
  document.addEventListener('focusin',remember,true);document.addEventListener('pointerdown',remember,true);document.addEventListener('pointerdown',down,true);document.addEventListener('dblclick',reset,true);window.addEventListener('resize',schedule);const stop=host.state.focusedStoredSessionId?.listen(()=>{last='';lastTarget='';schedule()});schedule()
  ctx.onDispose(()=>{dead=true;drag?.();observer.disconnect();stop?.();cancelAnimationFrame(frame);css.remove();document.removeEventListener('focusin',remember,true);document.removeEventListener('pointerdown',remember,true);document.removeEventListener('pointerdown',down,true);document.removeEventListener('dblclick',reset,true);window.removeEventListener('resize',schedule)})
}

function sessionLifecycle(ctx) {
  const markers={chat:new Set(),page:new Set(),shell:new Set()}
  let active=false,disposed=false,timer=0,unregister=[]
  const focusedPane=host.state.focusedChatPaneId
  const anchor=atom(null)
  if(focusedPane)ctx.register({id:'chat-companion',area:'layout.chatCompanion',data:{
    pane:`${ID}:panel`,companionPanes:[],legacySplit:'pm-right-column',legacyPanes:['files','review','terminal',`${ID}:controls`],anchor
  }})
  const epoch=atom(0),bump=()=>epoch.set(epoch.get()+1)
  const paneOf=node=>{
    const layer=node.closest('[data-pane-id],[data-pane-host]')
    return layer?.getAttribute('data-pane-id')??layer?.getAttribute('data-pane-host')
  }
  const visible=node=>{
    const pane=paneOf(node)
    return node.isConnected&&!node.closest('[data-pane-hidden],[inert],[hidden]')&&(!pane||host.paneVisibility(pane).get())
  }
  const chatMarker=()=>{
    if(disposed||![...markers.shell].some(visible)||[...markers.page].some(visible))return
    const focused=focusedPane?.get()
    return [...markers.chat].find(node=>visible(node)&&(!focusedPane||(focused&&paneOf(node)===focused)))
  }
  if(!focusedPane)legacyRail(ctx,markers,visible,paneOf)
  const wantsChat=()=>Boolean(chatMarker())
  const style=document.createElement('style')
  style.dataset.pmSessionLifecycle=''
  style.textContent=`
/* An app that takes a chat's columns off a page itself says so (data-page-columns). Hidden only here, the
   column kept its share of the window: a page stood squeezed beside nothing. */
:root[data-pm-session-chat="false"]:not([data-page-columns]) [data-tree-split] > div:has(> [data-tree-split="pm-right-column"]),
:root[data-pm-session-chat="false"]:not([data-page-columns]) [data-pane-host]:is([data-tree-group="pm-details-group"],[data-tree-group="pm-files-group"],[data-tree-group="pm-review-group"],[data-tree-group="pm-controls-group"]){display:none!important}
/* An open terminal docked in that column has no slot left to follow: without
   this its tab strip drops to the window's top-left corner, over "Pinned". */
:root[data-pm-session-chat="false"][data-pm-terminal-orphan="true"]:not([data-page-columns]) [data-pane-host="terminal"]{display:none!important}
`
  // Keep the native Files/Review contributions, user layout, widths and Close
  // preferences intact. Only the wrapper of our named island leaves the grid.
  if(!focusedPane)document.head.append(style)
  const lifecycle={epoch,get generation(){return epoch.get()},isActive:wantsChat}
  // The bound SDK door, passed down so only an explicit row click can reach it.
  const openExternal=path=>ctx.os.openExternal(path)
  const registerActivity=data=>ctx.register({id:'activity-host',area:'workspace.composerActivity',data})
  const registerPreview=data=>ctx.register({id:'preview-host',area:'workspace.composerPreview',data})
  const registerChanges=data=>ctx.register({id:'changes-host',area:'workspace.composerChanges',data})
  const sync=()=>{
    timer=0
    if(disposed)return
    const marker=chatMarker(),next=Boolean(marker),root=document.documentElement
    anchor.set(marker?paneOf(marker)??null:null)
    const nextStr=String(next)
    if(root.getAttribute('data-pm-session-chat')!==nextStr)root.setAttribute('data-pm-session-chat',nextStr)
    // The terminal's kept pane sits outside the tree, under whatever group id the saved layout gave it.
    const termHost=document.querySelector('[data-pane-host="terminal"]'),termId=termHost?.dataset.treeGroup
    const termGroup=termId?document.querySelector(`[data-tree-group="${globalThis.CSS.escape(termId)}"]:not([data-pane-host])`):null
    const orphan=Boolean(termHost)&&!next&&(!termGroup||Boolean(termGroup.closest('[data-tree-split="pm-right-column"]')))
    const orphanStr=String(orphan)
    if(root.getAttribute('data-pm-terminal-orphan')!==orphanStr)root.setAttribute('data-pm-terminal-orphan',orphanStr)
    if(next===active)return
    // Behind a page the app folds this column away and keeps it, if it can (`kept`). Taken out and put back, it was built
    // again on every way back to a chat.
    if(!next&&unregister.length&&root.getAttribute('data-page-columns')==='kept'){active=next;return}
    active=next;bump()
    if(next&&!unregister.length){
      unregister=[
        ctx.register({id:'panel',area:'panes',title:'Session details',data:{placement:'right',width:CONTEXT_WIDTH,minWidth:CONTEXT_WIDTH,maxWidth:CONTEXT_WIDTH,dock:{pane:'workspace',pos:'right'},chatSide:true},render:()=>jsx(Panel,{lifecycle,openExternal,registerActivity,registerPreview,registerChanges})})
      ]
    }else if(!next){const stops=unregister;unregister=[];stops.forEach(stop=>stop())}
  }
  const schedule=()=>{if(!disposed&&!timer)timer=setTimeout(sync,0)}
  function Marker({kind}){
    const ref=useRef(null)
    useLayoutEffect(()=>{
      const node=ref.current;markers[kind].add(node);schedule()
      // Pane visibility also follows collapsed sides, tab focus and overlays.
      const pane=paneOf(node)
      const stop=pane?host.paneVisibility(pane).listen(schedule):null
      return()=>{markers[kind].delete(node);stop?.();schedule()}
    },[kind])
    return jsx('span',{ref,'aria-hidden':true,style:{display:'none'}})
  }
  ctx.register({id:'chat-lifecycle',area:'composer.top',render:()=>jsx(Marker,{kind:'chat'})})
  ctx.register({id:'page-lifecycle',area:'workspace.pageHeader',render:()=>jsx(Marker,{kind:'page'})})
  ctx.register({id:'shell-lifecycle',area:'titleBar.center',render:()=>jsx(Marker,{kind:'shell'})})
  // At once, before the frame is measured: said a moment later, the window was laid out without the column first and
  // then with it, and each time everything in it was restyled.
  const observer=new MutationObserver(changes=>{if(!disposed&&pmOutsideTranscript(changes)){clearTimeout(timer);sync()}})
  observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['data-pane-hidden','inert','hidden']})
  const stopPane=focusedPane?.listen(schedule)
  const focusSignature=()=>JSON.stringify([host.state.focusedSessionId.get(),host.state.focusedStoredSessionId?.get(),ownerKey(host.state.focusedSessionOwner?.get())])
  let lastFocus=focusSignature()
  const focusChanged=()=>{const next=focusSignature();if(next!==lastFocus){lastFocus=next;bump()}}
  const focusStops=[host.state.focusedSessionId,host.state.focusedStoredSessionId,host.state.focusedSessionOwner].filter(Boolean).map(store=>store.listen(focusChanged))
  sync()
  ctx.onDispose(()=>{disposed=true;anchor.set(null);bump();clearTimeout(timer);observer.disconnect();stopPane?.();focusStops.forEach(stop=>stop());unregister.forEach(stop=>stop());style.remove();for(const attr of ['data-pm-session-chat','data-pm-terminal-orphan','data-pm-controls-active','data-pm-tools-active','data-pm-details'])document.documentElement.removeAttribute(attr);rootFlagHolders.clear();statusbarSubs.clear();cancelAnimationFrame(statusbarFrame);statusbarFrame=0;statusbarInner?.disconnect();statusbarMount?.disconnect();statusbarBar=null})
  return lifecycle
}
export default {id:ID,name:'Session details',description:'Reference-style right sidebar using live Hermes context and native controls.',register(ctx){
  pluginCtx=ctx
  document.addEventListener('hermes:side-glide',onSideGlide);ctx.onDispose(()=>document.removeEventListener('hermes:side-glide',onSideGlide))
  const lifecycle=sessionLifecycle(ctx)
  ctx.register({id:'one-sidebar',area:'layouts',title:'Arcadia unified sidebar',data:unifiedLayout})
  // A browser or device with no stored layout (the web view opened somewhere new) starts in this
  // layout instead of the stock one, as if it had been picked: once, and never over a stored layout
  // or a choice made since launch. The app decides when; older desktops have no door and keep theirs.
  if(typeof host.offerStartingLayout==='function')ctx.onDispose(host.offerStartingLayout(`${ID}:one-sidebar`))
  // Add files from the keyboard, as in Claude's desktop app. The composer exposes
  // no command for this, so open its own attach menu and choose its Files item:
  // the picker and everything after it stay the host's.
  ctx.register({id:'attach-files',area:'keybinds',data:{id:'pm-session-details.attachFiles',label:'Add files to message',category:'composer',defaults:['mod+u'],run:()=>{
    const scope=document.activeElement?.closest?.('[data-slot="composer-fade"]')||[...document.querySelectorAll('[data-slot="composer-fade"]')].find(node=>node.offsetParent)
    const trigger=scope?.querySelector('[class*="grid-area:menu"] button[aria-haspopup="menu"]:not(:disabled)')
    if(!trigger||trigger.getAttribute('aria-expanded')==='true')return
    const veil=document.createElement('style');veil.textContent='[data-radix-popper-content-wrapper]{opacity:0!important;pointer-events:none!important}'
    document.head.appendChild(veil);setTimeout(()=>veil.remove(),400)
    trigger.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,button:0,pointerType:'mouse'}))
    let tries=0
    const pick=()=>{
      const menu=document.getElementById(trigger.getAttribute('aria-controls')||'')||document.querySelector('[role="menu"][data-state="open"]')
      const items=menu?[...menu.querySelectorAll('[role="menuitem"]:not([data-disabled])')]:[]
      const item=items.find(node=>node.textContent.trim()==='Files')||items[0]
      if(item){item.click();return}
      if(++tries<20)setTimeout(pick,16)
    }
    pick()
  }}})
  ctx.register({id:'open',area:PALETTE_AREA,data:{id:'pm-session-details.open',label:'Session details: show right sidebar',run:()=>{
    if(!lifecycle.isActive())return
    host.revealPane?.(`${ID}:panel`)
  }}})
}}
