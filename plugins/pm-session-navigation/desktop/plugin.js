// Theme companion: style the existing buttons; let Hermes own actions, focus order and drag.
import { host } from '@hermes/plugin-sdk'
const THEME = ':root:is([data-hermes-theme="arcadia-theme"],[data-hermes-theme^="arcadia-theme-accent-"])'
const S = THEME + ' [data-tour="sessions-sidebar"]'
const CONTENT = S + ' > [data-slot="sidebar-content"]'
const LABEL = '[data-tour^="sidebar-nav-"]'
const NEW = '[data-tour="sidebar-nav-new-session"]'
// The destinations group is the one sidebar group whose menu holds the nav labels.
// Nothing here may stand under a :has(): Chrome would restyle all it could reach at every change anywhere in the window.
// So the elements a :has() would pick are marked in place() (MARKS, below), and a mark written twice or three times
// keeps the weight the :has() had.
const G = CONTENT + ' > [data-slot="sidebar-group"]' + '[data-pm-rail-group]'.repeat(3)
const M = G + ' [data-slot="sidebar-menu"]'
const I = M + ' > li'
const BUTTON = ' button[data-pm-rail-button]'
const B = I + BUTTON
// The rail docked at the window's top, with no tab strip of its own over it.
const TOP = THEME + ' [data-tree-group][data-window-top]:not([data-zone-header])' + '[data-pm-rail-top]'.repeat(2)
const N = B + '[data-pm-rail-new]'
const DOCKED = S + ':not([data-narrow-overlay] *)'
const ROW = 'div[data-pm-search-row][data-pm-search-row]:not(pm-none pm-none)'
const SEARCH_ROW = S + ' ' + ROW
const SEARCH = SEARCH_ROW + ' > div[data-pm-search-field]:not(pm-none)'
// What each mark stands for, in this order: the later ones look for the earlier ones.
const MARKS = [
  ['data-pm-rail-group', '[data-tour="sessions-sidebar"] > [data-slot="sidebar-content"] > [data-slot="sidebar-group"]:has(> [data-slot="sidebar-group-content"] > [data-slot="sidebar-menu"] ' + LABEL + ')'],
  ['data-pm-rail-button', '[data-pm-rail-group] [data-slot="sidebar-menu"] > li button:has(> ' + LABEL + ')'],
  ['data-pm-rail-new', '[data-pm-rail-button]:has(> ' + NEW + ')'],
  ['data-pm-search-row', '[data-tour="sessions-sidebar"] div:has(> div > input[placeholder]):has(+ [data-sessions-mode])'],
  ['data-pm-search-field', '[data-pm-search-row] > div:has(> input[placeholder])'],
  ['data-pm-rail-top', '[data-tree-group]:has(> [data-panel-header] ~ * [data-tour="sessions-sidebar"])']
]
const ON = ':is(:hover,:focus-visible,[class~="bg-(--ui-control-active-background)"],[aria-current="page"])'
// The top line's icons are one set with the theme's corner buttons: 16px, a 1.2 line, one grey, brighter when used.
const line = d => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='black' stroke-width='1.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='${d}'/%3E%3C/svg%3E")`
const drawn = d => `width:16px;height:16px;flex:none;opacity:1;background:currentColor;-webkit-mask:${line(d)} center/16px no-repeat;mask:${line(d)} center/16px no-repeat`
const order = ['new-session','messaging','artifacts','cron','kanban:nav','hermes-rss:navigation','hermes-rss:podcasts-navigation','capabilities','hermes-tailscale:nav']
const css = `
/* Rockwell as the search field sets it. The face's own line puts its letters high, and the cursor is drawn over that
   line, so it stood below them. With these the line's middle is the capitals' middle, for letters and cursor both. */
@font-face{font-family:"pm-rail-field";src:local("Rockwell");ascent-override:97%;descent-override:25%;line-gap-override:0%}
${S}{--pm-rail-font:var(--t3-label-font,Michelangelus,Georgia,serif);--pm-rail-hairline:#1c1c1d;anchor-scope:--pm-search-row}
/* No outer backing on either docked rail, and no outer inset: the content
   column owns the 8px gutter so the destinations bar can reach both edges.
   The narrow Sessions overlay keeps its native backing. */
${DOCKED}{isolation:isolate;padding:0;border-color:transparent!important;border-right:1px solid #1c1c1d!important;background-color:transparent!important}
/* Flat right column: same surface as the chat, no container or vertical divider. */
${THEME} [data-tree-split="pm-right-column"]{
  margin:0;
  border:0;
  border-radius:0;
  background:none;
  -webkit-backdrop-filter:none;
  backdrop-filter:none;
}
/* The titlebar clearance moves from the destinations group (now last) to the column. */
${CONTENT}{padding:calc(var(--titlebar-height,34px) + 6px) 8px 0}
/* One line across the window top, set by the chat tab strip (34px, centred 17px down): the search
   row moves up into the rail's empty titlebar band, beside the window controls. Their room is the
   app's own measurement (--panel-titlebar-left, traffic lights included); the row drags the window
   as the band did. It starts after the sidebar button and ends before the column's edge (margins, not padding):
   the button comes earlier in the document, and a later drag area takes the clicks of anything under it, no-drag or not. Without a search row the band's height stays clear of the list. */
${TOP}>[data-panel-header]{height:0!important;overflow:hidden}
${TOP} [data-tour="sessions-sidebar"]>[data-slot="sidebar-content"]{padding-top:1px}
${TOP} [data-tour="sessions-sidebar"]>[data-slot="sidebar-content"]:not(:has([data-sessions-mode])){padding-top:40px}
${TOP} [data-tour="sessions-sidebar"] ${ROW}{padding-left:0;margin-left:max(10px,calc(var(--panel-titlebar-left,112px) - 8px));padding-right:0;margin-right:10px;-webkit-app-region:drag}
${TOP} [data-tour="sessions-sidebar"] ${ROW}>*,${N}{-webkit-app-region:no-drag}
/* A side column's tabs (the browser's) share that line instead of taking a row under it. At the
   window's end they leave room for whatever sits there: the app controls on pages without the
   right sidebar, the sidebar's own button when it is hidden or stands further in (data-pm-sidebar-corner). */
${THEME} [data-window-top]>[data-panel-header]:has(>[data-zone-tabstrip][class~="absolute"]){height:34px!important}
${THEME} [data-window-top]>[data-panel-header]>[data-zone-tabstrip][class~="absolute"]{bottom:3px;left:var(--panel-titlebar-left,0px);right:var(--pm-strip-end,var(--panel-titlebar-right,0px))}
:root[data-pm-session-chat="true"][data-pm-tools-active="true"]{--pm-strip-end:0px}
:root[data-pm-session-chat="true"]:is([data-pm-right-hidden="true"],[data-pm-sidebar-corner="false"]){--pm-strip-end:44px}
/* Destinations: one row of icon buttons pinned under the session list. Flex
   order only, so the list above keeps its own height and scrolling. */
${G}{order:99;position:static;flex:none;width:auto;height:48px;box-sizing:border-box;margin:0 -8px;padding:0 12px;justify-content:center;border-top:1px solid var(--pm-rail-hairline)}
${M}{flex-direction:row;align-items:center;justify-content:space-between;gap:0;padding:0}
${I}{position:static;flex:0 1 34px;min-width:0}
${B}{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:32px;min-height:0;box-sizing:border-box;padding:0;gap:0;overflow:visible;border:0;border-radius:7px;background:transparent;box-shadow:none;color:#8a8a8a}
${B}>:first-child{flex:none;width:17px;height:17px;color:inherit}
${B}${ON}{background:var(--pm-surface-card,#141414);color:#ededed}
${B}:focus-visible{outline:2px solid var(--ui-accent);outline-offset:-2px}
/* The label stays in the button (it is its accessible name) and shows as a
   small caption on hover or keyboard focus. Never display:none. */
${B}>${LABEL}{position:absolute;z-index:20;left:50%;bottom:calc(100% + 8px);translate:-50% 0;width:max-content;max-width:none;overflow:visible;padding:3px 8px;border:1px solid #262627;border-radius:6px;background:#151516;color:#ededed;font:400 12px/16px var(--pm-rail-font);white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .12s ease-out}
${B}:is(:hover,:focus-visible)>${LABEL}{opacity:1}
/* Captions at either end open inward so the rail never clips them. */
${I}:nth-child(-n+3)${BUTTON}>${LABEL}{left:0;translate:none}
${I}:nth-last-child(-n+2)${BUTTON}>${LABEL}{left:auto;right:0;translate:none}
/* New session: a row under the search, the plus and then its words, like New artifact and New project further down. Its
   list item leaves the bar; the button follows the search row, which keeps the room for it, and falls back to the top of
   the column when there is no search row (empty sidebar). */
${I}:has(${NEW}){display:contents}
${N}{position:absolute;z-index:2;left:8px;right:8px;top:calc(var(--titlebar-height,34px) + 8px);top:calc(anchor(--pm-search-row bottom,calc(var(--titlebar-height,34px) + 6px)) + 4px);justify-content:flex-start;gap:8px;width:auto;height:28px;padding:0 9px;border-radius:6px;color:#fff;text-align:left;transition:color var(--motion-fast,120ms) ease-out}
${N}>:first-child{display:none}
${N}::before{content:"";${drawn('M8 3.5v9M3.5 8h9')};color:var(--ui-text-tertiary,#a8a8a8)}
${N}>${NEW}{position:static;translate:none;padding:0;border:0;border-radius:0;background:none;color:inherit;font:400 var(--pm-type-row,13.5px)/18px "pm-rail-field",var(--pm-rail-font);opacity:1;transition:none}
${N} [data-slot="kbd-group"]{display:none}
/* Scheduled jobs and Capabilities have their own sections above; no footer icon. */
${I}:has([data-tour="sidebar-nav-cron"],[data-tour="sidebar-nav-capabilities"],[data-tour="sidebar-nav-pm-extras:nav"]){display:none!important}
/* Search: a plain row, no box. Native field, Clear button and focus stay. */
${SEARCH_ROW}{anchor-name:--pm-search-row;display:flex;align-items:center;height:32px;box-sizing:border-box;margin-bottom:44px;padding:0 10px}
${SEARCH}{flex:1;min-width:0;height:32px;box-sizing:border-box;padding:0;gap:10px;opacity:1;border:0;border-radius:0;background:none;box-shadow:none}
/* Selected, the field shows its cursor and nothing else: no line under it. */
${SEARCH}>svg:first-child{${drawn('M11.2 6.9a4.3 4.3 0 1 1-8.6 0a4.3 4.3 0 1 1 8.6 0M9.95 9.95l3.45 3.45')};color:#a8a8a8;transition:color var(--motion-fast,120ms) ease-out}
${SEARCH}>svg:first-child>*{display:none}
${SEARCH}:hover>svg:first-child{color:#ededed}
${SEARCH}>button{background:none!important;color:#a8a8a8}
${SEARCH}>button:is(:hover,:focus-visible){color:#ededed}
${SEARCH}>button>.codicon-close{${drawn('M4 4l8 8M12 4l-8 8')};display:block}
${SEARCH}>button>.codicon-close::before{content:none}
${SEARCH}>input{height:30px;min-width:0;padding:0;font:400 var(--pm-type-row,13.5px)/20px "pm-rail-field",var(--pm-rail-font);color:#ededed}
${SEARCH}>input::placeholder{color:#8a8a8a;opacity:1}
`
// Scheduled jobs and Capabilities as sidebar sections, in the same markup as the
// Artifacts section (its classes, so the theme styles all three alike). They sit
// right under Pinned: Artifacts keeps the slot directly above Projects for itself.
const NS='http://www.w3.org/2000/svg'
const glyph=(d,className)=>{const svg=document.createElementNS(NS,'svg');svg.setAttribute('viewBox','0 0 16 16');svg.setAttribute('aria-hidden','true');svg.setAttribute('class',className);const path=document.createElementNS(NS,'path');path.setAttribute('d',d);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);return svg}
const SECTION_CSS=`
[data-pm-nav-section]{box-sizing:border-box;flex:0 0 auto;min-width:0;padding:0 0 4px;color:var(--ui-text-secondary,inherit);font-family:inherit}
[data-pm-nav-section] button{box-sizing:border-box;-webkit-app-region:no-drag;cursor:pointer;min-width:0;max-width:100%;font-family:inherit;color:inherit;background:transparent;text-align:left}
[data-pm-nav-section] .hc-header{display:flex;align-items:center;gap:4px;border:0;border-radius:4px;padding:6px 0 4px;line-height:1rem}
[data-pm-nav-section] .hc-caret{width:12px;height:12px;flex:none;opacity:.75;transform:rotate(90deg)}
[data-pm-nav-section] [aria-expanded=false] .hc-caret{transform:none}
[data-pm-nav-section] .hc-list{display:grid;grid-template-columns:minmax(0,1fr);gap:1px;list-style:none;padding:4px 0 8px;margin:0}
[data-pm-nav-section] .hc-list[hidden]{display:none}
/* The app's own Cron jobs section, while Scheduled jobs above lists the same jobs. */
[data-pm-duplicate-jobs]{display:none!important}
/* Folds. The transition exists only while a section is folding (data-pm-fold, set on the
   click), so mounting or moving a section never replays it. .hc-list covers Artifacts too. */
@media(prefers-reduced-motion:no-preference){
[data-hermes-catalogue] .hc-caret{transition:transform 280ms cubic-bezier(.32,.72,0,1)}
[data-pm-fold] .hc-list{interpolate-size:allow-keywords;overflow:clip;transition:height 280ms cubic-bezier(.32,.72,0,1),padding 280ms cubic-bezier(.32,.72,0,1),opacity 280ms cubic-bezier(.32,.72,0,1),display 280ms allow-discrete}
[data-pm-fold] .hc-list[hidden]{height:0;padding-block:0;opacity:0}
@starting-style{[data-pm-fold] .hc-list:not([hidden]){height:0;padding-block:0;opacity:0}}
[data-pm-fold]>[data-slot="sidebar-group-content"]{animation:pm-section-in 280ms cubic-bezier(.32,.72,0,1)}
}
@keyframes pm-section-in{from{opacity:0}}
[data-pm-nav-section] li{min-width:0;margin:0;padding:0}
[data-pm-nav-section] .hc-row{display:flex;align-items:center;gap:8px;width:100%;min-height:28px;padding:4px 8px;border:1px solid transparent;border-radius:6px;font-size:var(--pm-type-row,13.5px);font-weight:400;line-height:18px}
[data-pm-nav-section] .hc-row>span{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
[data-pm-nav-section] .hc-row>.pm-nav-note{margin-left:auto;flex:none;font-size:var(--pm-type-note,12px);color:#8f8f8f}
[data-pm-nav-section] .hc-row[data-quiet]{color:#aaa}
[data-pm-nav-section] .hc-file{width:16px;height:16px;flex:none;color:var(--ui-text-tertiary,inherit)}
[data-pm-nav-section=stuck] .hc-row>.hc-file{color:var(--pm-state-needs,#f0a23b)}
[data-pm-nav-section] button:hover{background:var(--ui-control-hover-background,transparent);color:var(--ui-text-primary,inherit)}
[data-pm-nav-section] .hc-row[aria-current=page]{background:var(--pm-surface-card,var(--ui-control-active-background,#141414));color:var(--ui-text-primary,inherit)}
[data-pm-nav-section] button:focus-visible{outline:2px solid var(--ui-accent,currentColor);outline-offset:-2px}
`
const GRID='M2.5 2.5h4.5v4.5h-4.5z M9 2.5h4.5v4.5H9z M2.5 9h4.5v4.5h-4.5z M9 9h4.5v4.5H9z'
const CLOCK='M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 0 0 0-11z M8 5v3.2l2 1.3'
const ALERT='M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 0 0 0-11z M8 5.2v3.3 M8 10.8v.1'
const CAPABILITIES=[
  ['skills','Skills','M8 2.8l1.6 3.5 3.8.4-2.9 2.5.9 3.8L8 11l-3.4 2 .9-3.8-2.9-2.5 3.8-.4z'],
  ['plugins','Plugins','M6 2.5v3 M10 2.5v3 M4 5.5h8v2.5a4 4 0 0 1-8 0z M8 12v1.5'],
  ['connectors','Connectors','M6.5 9.5l3-3 M5 8 3.6 9.4a2.1 2.1 0 0 0 3 3L8 11 M11 8l1.4-1.4a2.1 2.1 0 0 0-3-3L8 5'],
  ['toolsets','Toolsets','M3 5.5h10v7H3z M6 5.5V4h4v1.5 M3 8.5h10']
]
// Media (Articles, Podcasts, Music) is a page of the hermes-rss plugin at /media. Its
// footer icon stays; this row is a second, labelled way in. Shelf glyph, like the footer's.
const MEDIA=['Media','M2.5 3h2.5v10H2.5z M6.5 3h2.5v10H6.5z M10.2 3.9l2.3-.6 2 9.4-2.3.6z','/media']
// Which row is current: the path and query of the hash route the app is on.
const hashRoute=()=>{const raw=String(window.location.hash||'').replace(/^#/,''),at=raw.indexOf('?');return {path:at<0?raw:raw.slice(0,at),query:new URLSearchParams(at<0?'':raw.slice(at+1))}}
// Movement between places: the selected row's fill (and a Browser tab's) travels from
// the old element to the new one, and sections under a fold glide to their new height. Each is a
// one-off animation measured at the change; nothing is positioned by script at rest.
const ROW_ON='bg-(--ui-row-active-background)'
function installGlide(){
  const calm=matchMedia('(prefers-reduced-motion: reduce)')
  const themed=()=>document.documentElement.matches(THEME)
  const token=(name,fallback)=>{const v=parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));return v>0?v:fallback}
  const EASE='cubic-bezier(.22,1,.36,1)'
  // Sections open and close as the right sidebar's do.
  const FOLD_MS=280,FOLD_EASE='cubic-bezier(.32,.72,0,1)'
  const live=new Set()
  const stopAll=()=>{for(const stop of [...live])stop()}
  const seen=box=>box.width>0&&box.height>0&&box.bottom>0&&box.top<innerHeight
  // hide: what the arriving element must not draw while the traveller stands in for it.
  const travel=(from,to,box,look,hide)=>{
    const a=box(from.getBoundingClientRect()),b=box(to.getBoundingClientRect())
    if(!seen(a)||!seen(b)||(Math.abs(a.left-b.left)<1&&Math.abs(a.top-b.top)<1))return
    const ghost=document.createElement('div');ghost.setAttribute('aria-hidden','true');ghost.dataset.pmGlide=''
    Object.assign(ghost.style,{position:'fixed',zIndex:'40',pointerEvents:'none',left:`${b.left}px`,top:`${b.top}px`,width:`${b.width}px`,height:`${b.height}px`,transformOrigin:'0 0',...look})
    document.body.append(ghost)
    const duration=token('--motion-slow',240)
    const run=ghost.animate([{transform:`translate(${a.left-b.left}px,${a.top-b.top}px) scale(${a.width/b.width},${a.height/b.height})`},{transform:'none'}],{duration,easing:EASE})
    const mask=to.animate([hide,hide],{duration})
    const stop=()=>{live.delete(stop);run.cancel();mask.cancel();ghost.remove()}
    live.add(stop);run.onfinish=stop
  }
  const whole=r=>r
  const rowOn=el=>el.classList.contains(ROW_ON)
  const row=(from,to)=>travel(from,to,whole,{background:'rgb(255 255 255 / 8%)',borderRadius:getComputedStyle(to).borderRadius},{backgroundColor:'transparent'})
  const pairUp=(records,on,was,move)=>{
    if(calm.matches||!themed())return
    let from=null,to=null
    for(const r of records){
      const now=on(r.target),before=was(r)
      if(now&&!before)to=r.target
      else if(!now&&before)from=r.target
    }
    if(from&&to&&from!==to&&from.isConnected&&to.isConnected){stopAll();move(from,to)}
  }
  const rows=new MutationObserver(records=>pairUp(records.filter(r=>r.target.classList.contains('row-hover')),rowOn,r=>(r.oldValue||'').split(/\s+/).includes(ROW_ON),row))
  const tabs=new MutationObserver(records=>{
    const strips=new Map()
    for(const r of records){
      const el=r.target
      if(!el.matches('[data-tree-tab]'))continue
      const strip=el.closest('[data-zone-tabstrip],[role="tablist"]')||el.parentElement
      // Only the Browser's tabs (they carry a page icon) are filled when selected; the others change their white alone.
      if(!strip?.querySelector('[data-preview-lead]'))continue
      strips.set(strip,[...(strips.get(strip)||[]),r])
    }
    for(const list of strips.values())pairUp(list,el=>el.getAttribute('aria-selected')==='true',r=>r.oldValue==='true',row)
  })
  tabs.observe(document.body,{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['aria-selected']})
  const HEADER='[data-tour="sessions-sidebar"] :is(.hc-header,button[class~="group/section-label"])'
  const timers=new Map()
  const onFold=event=>{
    const header=event.target?.closest?.(HEADER)
    if(!header||calm.matches||!themed())return
    const section=header.closest('[data-hermes-catalogue],[data-slot="sidebar-group"]')
    if(!section)return
    section.setAttribute('data-pm-fold','')
    clearTimeout(timers.get(section))
    timers.set(section,setTimeout(()=>{timers.delete(section);section.removeAttribute('data-pm-fold')},FOLD_MS+60))
    // The app mounts and unmounts its own sections' rows, so their neighbours glide instead.
    if(!header.matches('button[class~="group/section-label"]'))return
    const others=[...(section.parentElement?.children||[])].filter(el=>el!==section).map(el=>[el,el.getBoundingClientRect().top])
    requestAnimationFrame(()=>{
      for(const [el,top] of others){
        if(!el.isConnected)continue
        const dy=top-el.getBoundingClientRect().top
        if(Math.abs(dy)>=1)el.animate([{translate:`0 ${dy}px`},{translate:'0 0'}],{duration:FOLD_MS,easing:FOLD_EASE})
      }
    })
  }
  document.addEventListener('click',onFold,true)
  document.addEventListener('scroll',stopAll,{capture:true,passive:true})
  window.addEventListener('resize',stopAll)
  return {
    watchRows(sidebar){rows.disconnect();if(sidebar)rows.observe(sidebar,{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['class']})},
    dispose(){
      rows.disconnect();tabs.disconnect();stopAll()
      for(const [section,timer] of timers){clearTimeout(timer);section.removeAttribute('data-pm-fold')}
      document.removeEventListener('click',onFold,true)
      document.removeEventListener('scroll',stopAll,{capture:true});window.removeEventListener('resize',stopAll)
    }
  }
}
// Chats holding a message that will not send by itself: it waits behind a turn Hermes lost in a
// restart, or behind Stop. The gateway's live list calls such a chat "starting" for as long as it
// waits, and a chat that really is starting only for a moment, so one counts as stuck when a second
// look WAIT later still says so. Nothing polls: it looks when chats change, when the window comes
// back or reconnects, and once more for a chat it is not sure of yet.
function stuckChats(ctx,show){
  const WAIT=15000,GAP=4000,RETRY=[2000,5000,15000,40000],KEY='stuck.known'
  const profile=host.state.gatewayProfile||host.state.profile
  const scopeKey=()=>JSON.stringify([host.state.connectionId?.get(),profile?.get()])
  let scope=scopeKey(),seen=new Map(),shown=[],alive=true,active=false,dirty=false,last=-Infinity,failures=0,timer=0
  // Chats already known to be stuck are listed at once after a restart, not WAIT later.
  const known=()=>{try{const saved=ctx.storage.get(KEY);if(saved?.scope===scope&&Array.isArray(saved.ids))return new Set(saved.ids)}catch{}return new Set()}
  let before=known()
  const publish=list=>{
    if(JSON.stringify(list)===JSON.stringify(shown))return
    shown=list
    try{ctx.storage.set(KEY,{scope,ids:list.map(chat=>chat.id)})}catch{}
    show(list)
  }
  const later=ms=>{clearTimeout(timer);timer=setTimeout(()=>{timer=0;void look()},ms)}
  const look=async()=>{
    if(!alive||typeof host.request!=='function')return
    if(active||document.hidden){dirty=true;return}
    const wait=last+GAP-Date.now()
    if(wait>0){later(wait);return}
    clearTimeout(timer);timer=0
    active=true;dirty=false;last=Date.now()
    const owner=scope
    try{
      const data=await host.request('session.active_list',{})
      if(!alive||owner!==scope)return
      if(!Array.isArray(data?.sessions))throw new Error('Invalid chat list')
      failures=0
      const now=Date.now(),waiting=data.sessions.filter(chat=>chat?.id&&chat.status==='starting')
      seen=new Map(waiting.map(chat=>[chat.id,seen.get(chat.id)??(before.has(chat.id)?-Infinity:now)]))
      before=new Set()
      publish(waiting.filter(chat=>now-seen.get(chat.id)>=WAIT).map(chat=>({id:String(chat.id),name:String(chat.title||'Untitled chat')})))
      const unsure=[...seen.values()].filter(at=>now-at<WAIT)
      if(unsure.length)later(Math.max(GAP,Math.min(...unsure)+WAIT-now))
    }catch{
      if(alive&&owner===scope&&failures<RETRY.length)later(RETRY[failures++])
    }finally{
      active=false
      if(alive&&dirty&&!document.hidden)void look()
    }
  }
  // A new event starts the retries over; a quiet, unreachable gateway is left alone.
  const changed=()=>{failures=0;void look()}
  const scopeChanged=()=>{
    if(scope===scopeKey())return
    scope=scopeKey();seen=new Map();before=known();shown=[];show([]);last=-Infinity;dirty=active
    if(!active)changed()
  }
  const back=()=>{if(!document.hidden)changed()}
  const stops=[profile?.listen(scopeChanged),host.state.connectionId?.listen(scopeChanged),
    host.state.gateway?.listen(now=>{if(now==='open')changed()}),host.onEvent?.('sessions.changed',changed)]
  document.addEventListener('visibilitychange',back);window.addEventListener('focus',back)
  void look()
  return()=>{alive=false;clearTimeout(timer);stops.forEach(stop=>stop?.());document.removeEventListener('visibilitychange',back);window.removeEventListener('focus',back)}
}
function navSections(ctx){
  const glide=installGlide()
  const style=document.createElement('style');style.textContent=SECTION_CSS;document.head.append(style)
  const build=(key,title,label)=>{
    const section=document.createElement('section');section.dataset.pmNavSection=key;section.dataset.hermesCatalogue='';section.setAttribute('aria-label',title)
    const header=document.createElement('button');header.type='button';header.className='hc-header'
    const panelLabel=document.createElement('span');panelLabel.className='hc-panel-label flex min-w-0 items-center gap-2 pl-2 text-[0.64rem] font-semibold uppercase tracking-[0.16em] text-(--theme-primary)'
    const text=document.createElement('span');text.textContent=label;text.className='min-w-0 truncate leading-none'
    panelLabel.append(text);header.append(panelLabel,glyph('m6 4 4 4-4 4','hc-caret'))
    const list=document.createElement('ul');list.className='hc-list';list.id=`pm-nav-${key}`;header.setAttribute('aria-controls',list.id)
    const storageKey=`nav-section.${key}.expanded`
    let open=true;try{open=ctx.storage.get(storageKey)!==false}catch{}
    const fold=(next,persist=true)=>{open=next;header.setAttribute('aria-expanded',String(next));header.title=`${next?'Collapse':'Expand'} ${title.toLowerCase()}`;list.hidden=!next;if(persist){try{ctx.storage.set(storageKey,next)}catch{}}}
    fold(open,false);header.addEventListener('click',()=>fold(!open))
    section.append(header,list)
    const row=(name,d,onClick,{note,quiet}={})=>{const li=document.createElement('li'),button=document.createElement('button');button.type='button';button.className='hc-row';button.title=name;if(quiet)button.dataset.quiet='';const span=document.createElement('span');span.textContent=name;button.append(glyph(d,'hc-file'),span);if(note){const tag=document.createElement('span');tag.className='pm-nav-note';tag.textContent=note;button.append(tag)}button.addEventListener('click',onClick);li.append(button);return li}
    return {section,header,list,row}
  }
  const jobs=build('cron','Scheduled jobs','Scheduled jobs'),caps=build('capabilities','Capabilities','Capabilities')
  // Only there while something is stuck, and first, because these chats are often weeks down the list.
  const stuck=build('stuck','Stuck messages','Stuck messages')
  let anyStuck=false
  const stopStuck=stuckChats(ctx,chats=>{
    const focus=stuck.list.contains(document.activeElement)?document.activeElement.dataset.pmChatId:undefined
    stuck.list.replaceChildren(...chats.map(({id,name})=>{
      const li=stuck.row(name,ALERT,()=>{void Promise.resolve(host.openSession(id,{intent:'main'})).catch(()=>{})}),button=li.firstChild
      button.dataset.pmChatId=id
      button.title=`${name}\nA message here is waiting and will not send by itself. Open the chat to send it or remove it.`
      return li
    }))
    anyStuck=chats.length>0
    placeNow()
    if(focus!==undefined)[...stuck.list.querySelectorAll('.hc-row')].find(row=>row.dataset.pmChatId===focus)?.focus({preventScroll:true})
  })
  const capRows=CAPABILITIES.map(([tab,name,d])=>{const li=caps.row(name,d,()=>host.navigate(`/capabilities?tab=${tab}`));li.firstChild.dataset.pmRoute='/capabilities';li.firstChild.dataset.pmTab=tab;return li})
  const mediaRow=caps.row(MEDIA[0],MEDIA[1],()=>host.navigate(MEDIA[2]));mediaRow.firstChild.dataset.pmRoute=MEDIA[2]
  caps.list.replaceChildren(...capRows,mediaRow)
  // aria-current marks the row of the page the app is on (Media at /media and its
  // tabs; a capability by its tab, Skills when the address names none).
  const markCurrent=()=>{const {path,query}=hashRoute();for(const button of caps.list.querySelectorAll('.hc-row')){const route=button.dataset.pmRoute,tab=button.dataset.pmTab;const on=path===route&&(!tab||(query.get('tab')||'skills')===tab);if(on)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current')}}
  markCurrent();window.addEventListener('hashchange',markCurrent)
  // Current Hermes renders a shared management panel. Older personal
  // builds also identified the page directly. Only use a unique visible panel.
  const isJobsPage=()=>['/cron',globalThis.arcadiaJobs?.route].includes(hashRoute().path)&&document.documentElement.matches(THEME)
  const cronPanel=()=>{
    if(!isJobsPage())return null
    const legacy=document.querySelector('[data-panel-page="cron"],[data-panel-page="jobs"]')
    if(legacy)return legacy
    const panels=[...document.querySelectorAll('.management-panel')].filter(node=>node.getClientRects().length&&!node.closest('[hidden],[inert],[data-pane-hidden]'))
    return panels.length===1?panels[0]:null
  }
  // Arcadia extras brings a jobs page of its own; without it the app's opens.
  const openJobs=()=>{clearTimeout(pickTimer);host.navigate(globalThis.arcadiaJobs?.route||'/cron')}
  // The host's row key survives renames, duplicate titles and reordering.
  // Never click another job just because it has the same title.
  let pickTimer=0
  // A job has an address of its own. An app from before that shows its one page there, and its row is picked.
  const openJob=id=>{
    if(id){clearTimeout(pickTimer);host.navigate(globalThis.arcadiaJobs?.jobRoute(id)||`/cron?job=${encodeURIComponent(id)}`)}else openJobs()
    if(!id||globalThis.arcadiaJobs)return
    let tries=0
    const pick=()=>{
      const page=cronPanel()
      if(page?.dataset.panelPage==='jobs'){schedule();return}
      const row=page?.querySelector(`[data-panel-row="${CSS.escape(id)}"]`)
      const target=row?.querySelector(':scope > button[data-slot="row-button"]')
      if(target){target.click();target.scrollIntoView({block:'nearest'});schedule();return}
      if(++tries<40)pickTimer=setTimeout(pick,75)
    }
    pickTimer=setTimeout(pick,0)
  }
  // Starred jobs: a Star button on the jobs page keeps a job in the sidebar. With any
  // job starred the section lists only those; every job stays under All scheduled jobs.
  const STAR_KEY='cron.starred',jobId=job=>String(job.id??job.job_id??'')
  let starred=new Set(),lastJobs=[]
  try{const saved=ctx.storage.get(STAR_KEY);if(Array.isArray(saved))starred=new Set(saved.map(String))}catch{}
  const star=document.createElement('button');star.type='button';star.dataset.pmJobStar=''
  const starGlyph=glyph(CAPABILITIES[0][2],''),starLabel=document.createElement('span')
  starGlyph.setAttribute('width','14');starGlyph.setAttribute('height','14');starGlyph.style.flex='none'
  star.append(starGlyph,starLabel)
  const currentJob=()=>{const page=cronPanel();if(page?.dataset.panelPage==='jobs')return page.dataset.jobPage||'';const id=page?.querySelector('[data-panel-row][class~="bg-(--ui-row-active-background)"]')?.getAttribute('data-panel-row')||'';return id.startsWith('blueprint-')?'':id}
  const syncStar=()=>{
    const cronPage=cronPanel()
    const actions=cronPage?cronPage.querySelector('[data-job-actions],header:has(> dl) > div:first-child > div:last-child'):null
    const id=actions?currentJob():''
    if(!id||!lastJobs.some(job=>job.id===id)){star.remove();return}
    const sample=actions.querySelector('button:not([data-pm-job-star])')
    if(sample&&star.className!==sample.className)star.className=sample.className
    const on=starred.has(id),text=on?'Starred':'Star',fill=on?'currentColor':'none'
    if(star.getAttribute('aria-pressed')!==String(on))star.setAttribute('aria-pressed',String(on))
    if(starLabel.textContent!==text){starLabel.textContent=text;star.title=on?'Remove from the sidebar':'Keep in the sidebar'}
    if(starGlyph.firstChild.getAttribute('fill')!==fill)starGlyph.firstChild.setAttribute('fill',fill)
    if(actions.firstChild!==star)actions.prepend(star)
  }
  // The theme draws this page's Edit, Stop and Pause as signs. Their words stay in the button for a
  // screen reader; here they are also its tooltip, read when it is pointed at, since Pause turns to Resume.
  const nameSign=event=>{
    const button=isJobsPage()&&event.target?.closest?.('[data-panel-page="cron"] header:has(> dl) > div:first-child > div:last-child > button:not([data-pm-job-star],:last-child)')
    if(button&&button.title!==button.textContent.trim())button.title=button.textContent.trim()
  }
  document.addEventListener('pointerover',nameSign,{passive:true})
  star.addEventListener('click',()=>{
    const id=currentJob();if(!id)return
    if(starred.has(id))starred.delete(id);else starred.add(id)
    try{ctx.storage.set(STAR_KEY,[...starred])}catch{}
    syncStar();paint(lastJobs)
  })
  // The panel can mount well after the hash changes. Follow its selection
  // even when the sidebar is collapsed, and detach when the page closes.
  let pageFrame=0,watchingPage=false
  const pageWatch=new MutationObserver(records=>{
    if(pageFrame||!records.some(r=>r.type==='attributes'||[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&n!==star)))return
    pageFrame=requestAnimationFrame(()=>{pageFrame=0;if(alive)syncStar()})
  })
  const watchPage=()=>{
    const open=isJobsPage()
    if(open===watchingPage)return
    watchingPage=open
    pageWatch.disconnect()
    if(open)pageWatch.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-current','data-job-page']})
  }
  const onRoute=()=>{
    if(!isJobsPage())clearTimeout(pickTimer)
    schedule()
  }
  window.addEventListener('hashchange',onRoute)
  // Keep only the fields the sidebar needs. A job can include prompt
  // previews and delivery metadata which don't belong in session storage.
  let painted='',alive=true,idleId=null,idleUsesRic=false
  const paint=list=>{
    lastJobs=list
    syncStar();markDuplicateJobs(jobs.section.isConnected)
    const kept=list.filter(job=>starred.has(job.id))
    const shown=kept.length?kept:list.slice(0,8)
    const signature=JSON.stringify(shown)
    if(painted===signature)return
    painted=signature
    const focus=jobs.list.contains(document.activeElement)?document.activeElement.dataset.pmJobId:undefined
    const rows=shown.map(({id,name,off})=>{
      const li=jobs.row(name,CLOCK,()=>openJob(id),off?{note:'Paused',quiet:true}:{})
      li.firstChild.dataset.pmJobId=id
      return li
    })
    const more=jobs.row(list.length?'All scheduled jobs':'No scheduled jobs',list.length?GRID:CLOCK,openJobs,{quiet:!list.length})
    more.firstChild.dataset.pmJobId=''
    rows.push(more)
    jobs.list.replaceChildren(...rows)
    if(focus!==undefined)(rows.find(li=>li.firstChild.dataset.pmJobId===focus)||more).firstChild.focus({preventScroll:true})
  }
  const cancelIdle=()=>{
    if(idleId===null)return
    if(idleUsesRic&&typeof cancelIdleCallback==='function')cancelIdleCallback(idleId)
    else clearTimeout(idleId)
    idleId=null
  }
  // host.request targets the window gateway, which can differ from the
  // focused chat. A gateway change invalidates both rows and pending reads.
  const gatewayProfile=host.state.gatewayProfile||host.state.profile
  const scopeKey=()=>JSON.stringify([host.state.connectionId?.get(),gatewayProfile?.get()])
  let scope=scopeKey(),refresh=createJobRefresh()
  function createJobRefresh(){
    const owner=scope
    let active=false,dirty=false,disposed=false,nextAt=0,timer=0,failed=false
    const eligible=()=>alive&&!disposed&&owner===scopeKey()&&!document.hidden&&typeof host.request==='function'&&
      (isJobsPage()||(jobs.section.isConnected&&!jobs.list.hidden&&!jobs.section.closest('[inert],[hidden],[data-pane-hidden],[aria-hidden="true"]')))
    const arm=()=>{
      if(!timer)timer=setTimeout(()=>{timer=0;void update()},Math.max(0,nextAt-Date.now()))
    }
    const update=async()=>{
      if(active)return
      if(!eligible()){clearTimeout(timer);timer=0;return}
      if(nextAt>Date.now()){arm();return}
      clearTimeout(timer);timer=0
      active=true
      dirty=false
      try{
        const data=await host.request('cron.manage',{action:'list',include_disabled:true})
        if(disposed||owner!==scopeKey())return
        if(!Array.isArray(data?.jobs))throw new Error('Invalid jobs response')
        const list=data.jobs.map(job=>({
          id:jobId(job),name:String(job.name||job.job_id||'Untitled'),off:job.enabled===false||job.state==='paused'
        })).sort((a,b)=>Number(a.off)-Number(b.off)||a.name.localeCompare(b.name))
        failed=false
        if(!dirty)paint(list)
        nextAt=Date.now()+60000
      }catch{
        if(disposed||owner!==scopeKey())return
        nextAt=Date.now()+(failed?60000:5000)
        failed=true
        if(!jobs.list.children.length)jobs.list.replaceChildren(jobs.row('Open scheduled jobs',CLOCK,openJobs,{quiet:true}))
      }finally{
        active=false
        if(dirty&&!failed)nextAt=0
        if(eligible())arm()
      }
    }
    return {update,changed(){dirty=true;if(!failed)nextAt=0;void update()},dispose(){disposed=true;clearTimeout(timer)}}
  }
  const deferLoad=()=>{
    if(idleId!==null||!alive||(jobs.list.hidden&&!isJobsPage())||document.hidden)return
    const run=()=>{idleId=null;void refresh.update()}
    if(typeof requestIdleCallback==='function'){idleUsesRic=true;idleId=requestIdleCallback(run,{timeout:800})}
    else{idleUsesRic=false;idleId=setTimeout(run,250)}
  }
  const scopeChanged=()=>{
    if(scope===scopeKey())return
    clearTimeout(pickTimer)
    refresh.dispose()
    scope=scopeKey()
    painted='';lastJobs=[];star.remove();jobs.list.replaceChildren()
    refresh=createJobRefresh()
    deferLoad()
  }
  const stops=[gatewayProfile?.listen(scopeChanged),host.state.connectionId?.listen(scopeChanged),
    host.onEvent?.('cron.changed',()=>refresh.changed())]
  const onFocus=()=>{cancelIdle();void refresh.update()}
  jobs.header.addEventListener('click',onFocus)
  document.addEventListener('visibilitychange',onFocus)
  window.addEventListener('focus',onFocus)
  // The app's Cron jobs heading is the one section toggle without aria-expanded.
  const markDuplicateJobs=on=>{
    const own=on&&lastJobs.length>0
    for(const button of document.querySelectorAll('[data-tour="sessions-sidebar"] [data-slot="sidebar-group"]>[class~="group/section"]>button[class~="group/section-label"]:not([aria-expanded])')){
      const group=button.closest('[data-slot="sidebar-group"]')
      if(group.hasAttribute('data-pm-duplicate-jobs')!==own)group.toggleAttribute('data-pm-duplicate-jobs',own)
    }
  }
  const marked=MARKS.map(()=>new Set())
  // Asked inside the sidebar only, and of its ancestors for the rail's top, so a long chat is not searched.
  const mark=()=>{
    const sidebars=[...document.querySelectorAll('[data-tour="sessions-sidebar"]')]
    const holding=selector=>sidebars.flatMap(sidebar=>{const found=[];for(let el=sidebar.parentElement;el;el=el.parentElement)if(el.matches(selector))found.push(el);return found})
    MARKS.forEach(([attr,selector],i)=>{
      const want=new Set(attr==='data-pm-rail-top'?holding(selector):sidebars.flatMap(sidebar=>[...sidebar.querySelectorAll(selector)]))
      for(const el of marked[i])if(!want.has(el))el.removeAttribute(attr)
      for(const el of want)if(!el.hasAttribute(attr))el.setAttribute(attr,'')
      marked[i]=want
    })
  }
  const place=()=>{
    mark()
    const active=document.documentElement.matches(':is([data-hermes-theme="arcadia-theme"],[data-hermes-theme^="arcadia-theme-accent-"])')
    const stacks=document.querySelectorAll('[data-tour="sessions-sidebar"] [data-sessions-mode]')
    const stack=active&&stacks.length===1?stacks[0]:null
    const pin=stack&&stack.dataset.sessionsMode!=='search'?stack.querySelector(':scope > [data-session-pin-drop]'):null
    watchPage();syncStar();markCurrent();markDuplicateJobs(Boolean(pin))
    if(pin){
      if(!anyStuck)stuck.section.remove()
      else if(pin.nextElementSibling!==stuck.section)pin.after(stuck.section)
      const above=anyStuck?stuck.section:pin
      if(above.nextElementSibling!==jobs.section)above.after(jobs.section)
      if(jobs.section.nextElementSibling!==caps.section)jobs.section.after(caps.section)
    }else{stuck.section.remove();jobs.section.remove();caps.section.remove()}
    if(!pin&&!isJobsPage()){cancelIdle();void refresh.update();return}
    if(!painted)deferLoad()
    else void refresh.update()
  }
  let queued=false,observedSidebar=null
  const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;if(alive){place();bindWatch()}})}
  // The sidebar's own changes are answered in the same tick: observer callbacks run after the
  // commit and before the frame renders, so the sections are already in place in the frame
  // that shows the list (a frame later, they popped in under it). Our own moves are ignored.
  const ours=n=>n===stuck.section||n===jobs.section||n===caps.section||n===star
  const placeNow=()=>{if(!alive)return;place();bindWatch()}
  const watch=new MutationObserver(records=>{if(records.some(record=>{const el=record.target?.nodeType===1?record.target:record.target?.parentElement;if(!el||stuck.section.contains(el)||jobs.section.contains(el)||caps.section.contains(el)||star.contains(el))return false;if(el.closest?.('[data-slot="aui_thread-content"],.wb'))return false;if(record.type==='childList'&&![...record.addedNodes,...record.removedNodes].some(n=>n.nodeType===1&&!ours(n)))return false;return true}))placeNow()})
  const bindWatch=()=>{
    const sidebar=document.querySelector('[data-tour="sessions-sidebar"]')
    if(sidebar===observedSidebar&&sidebar?.isConnected)return
    watch.disconnect()
    observedSidebar=sidebar||null
    glide.watchRows(observedSidebar)
    watch.observe(document.documentElement,{attributes:true,attributeFilter:['data-hermes-theme']})
    if(sidebar){
      watch.observe(sidebar,{childList:true,subtree:true,attributes:true,attributeFilter:['data-sessions-mode','data-tour','hidden','aria-hidden','inert','data-pane-hidden']})
      for(let p=sidebar.parentElement;p&&p!==document.documentElement;p=p.parentElement)watch.observe(p,{childList:true,attributes:true,attributeFilter:['hidden','aria-hidden','inert','data-pane-hidden']})
    }else{
      watch.observe(document.body,{childList:true,subtree:true})
    }
  }
  place();bindWatch()
  return()=>{alive=false;stopStuck();glide.dispose();cancelIdle();watch.disconnect();pageWatch.disconnect();cancelAnimationFrame(pageFrame);clearTimeout(pickTimer);refresh.dispose()
    stops.forEach(stop=>stop?.())
    document.removeEventListener('visibilitychange',onFocus)
    jobs.header.removeEventListener('click',onFocus)
    document.removeEventListener('pointerover',nameSign)
    window.removeEventListener('hashchange',onRoute)
    window.removeEventListener('focus',onFocus);window.removeEventListener('hashchange',markCurrent);star.remove();markDuplicateJobs(false);MARKS.forEach(([attr],i)=>marked[i].forEach(el=>el.removeAttribute(attr)));stuck.section.remove();jobs.section.remove();caps.section.remove();style.remove()}
}
export default {id:'pm-session-navigation',name:'Arcadia · Sessions navigation',register(ctx){
  const style=document.createElement('style');style.textContent=css;document.head.append(style)
  let disposeOrder=null,disposeLabel=null
  const clear=()=>{disposeLabel?.();disposeLabel=null;disposeOrder?.();disposeOrder=null}
  const sync=()=>{const active=document.documentElement.matches(':is([data-hermes-theme="arcadia-theme"],[data-hermes-theme^="arcadia-theme-accent-"])')
    if(active&&!disposeOrder){
      disposeOrder=ctx.register({id:'order',area:'sidebarNav.prefs',order:1000,data:{order}})
      disposeLabel=ctx.i18n?.registerAppLocale?.('en',{translations:{'sidebar.nav.artifacts':'Gallery','sidebar.searchPlaceholder':'Search'}})
    }
    if(!active)clear()
  }
  const watch=new MutationObserver(sync);watch.observe(document.documentElement,{attributes:true,attributeFilter:['data-hermes-theme']});sync()
  const stopSections=navSections(ctx)
  ctx.onDispose(()=>{watch.disconnect();clear();style.remove();stopSections()})
}}
