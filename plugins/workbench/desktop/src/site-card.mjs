// The card under a reply that made or changed a site: its picture, with its name under it; a press opens it. Hermes ends the reply with the line
// skills/meadows-sites hands it: ::site{id="fl_…" version="3" title="Reading log"}. The app's transcript.directives area
// gives that line to `render`; it only points. The title and the version shown are Artifacts' own, never the line's.
// The picture is the sidebar's hover preview, drawn by the documents plugin (_shared/reply-picture.mjs). Without one it is
// one quiet row that looks like the document card of the documents plugin (canvas card.mjs): a hairline, no fill, no italic.
import { createElement as h, useEffect, useState } from 'react';
import { buildDriveRoute } from './route.mjs';
import { parseSiteCard, siteCardView } from './site-card-state.mjs';
import { pictureCss, useReplyPicture } from '../../../_shared/reply-picture.mjs';

export const DIRECTIVES_AREA = 'transcript.directives';

const css = `
.wb-reply-site{--ink:var(--ui-text-primary,var(--foreground,CanvasText));box-sizing:border-box;display:flex;align-items:center;gap:11px;width:fit-content;min-width:min(100%,15rem);max-width:min(100%,32rem);margin:12px 0 4px;padding:9px 16px 9px 12px;
  border:1px solid color-mix(in srgb,var(--ink) 16%,transparent);border-radius:calc(10px * var(--pm-corner-k,1.2));background:none;color:var(--ink);font:inherit;font-style:normal;text-align:left}
button.wb-reply-site{cursor:pointer;appearance:none;-webkit-app-region:no-drag}
button.wb-reply-site:hover{border-color:color-mix(in srgb,var(--ink) 36%,transparent)}
button.wb-reply-site:focus-visible{outline:1.5px solid var(--ui-accent,var(--ink));outline-offset:2px}
.wb-reply-site svg{flex:none;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;opacity:.6}
.wb-reply-site__text{display:flex;flex-direction:column;gap:1px;min-width:0}
.wb-reply-site__title{font-weight:600;line-height:1.3;overflow-wrap:anywhere}
.wb-reply-site__meta{font-size:.875em;line-height:1.35;opacity:.6}
div.wb-reply-site{border-color:transparent;min-width:0;padding-inline:0}${pictureCss('wb-reply-site')}`;

function SiteCard({link, deps, source}) {
  const [,moved] = useState(0), {api, drive, siteTabs, panel, host} = deps();
  useEffect(() => link?.listen(() => { setFile(undefined); moved(n => n + 1) }),[link]);
  const card = parseSiteCard(source), [file,setFile] = useState(undefined), [turn,setTurn] = useState(0);
  useEffect(() => api.onOwnerChange(() => { setFile(undefined); setTurn(n => n + 1) }),[api]);
  useEffect(() => {
    if (!card || !api.ownerOk()) return;
    let live = true;
    drive.getFile(card.id).then(out => { if (live) setFile(out?.file && !out.file.trashed ? out.file : null) },() => { if (live) setFile(null) });
    return () => { live = false };
  },[card?.id,turn,drive]);
  const view = siteCardView(card,file,!api.ownerOk());
  const art = useReplyPicture(view.open ? {kind:'file', id:card.id, now:file.headVersion} : null,Boolean(card) && api.ownerOk() && file === undefined);
  const icon = h('svg',{key:'i', viewBox:'0 0 24 24', 'aria-hidden':true},h('path',{d:card?.film ? 'M3.5 5.5h17v13h-17zM10.2 9v6l4.8-3z' : 'M3.5 5.5h17v13h-17zM3.5 9.5h17M6.3 7.5h.01M8.8 7.5h.01'}));
  const pictured = art.pictured ? '' : undefined, body = [art.pictured ? art.frame(icon) : icon,
    h('span',{key:'t', className:'wb-reply-site__text'},view.title && h('span',{className:'wb-reply-site__title'},view.title),h('span',{className:'wb-reply-site__meta'},view.line))];
  if (!view.open) return h('div',{className:'wb-reply-site', 'data-site-card':'plain', 'data-pictured':pictured},body);
  // Beside the chat it is in; its own tab where a panel has no room.
  const open = () => { if (panel?.open?.({kind:'file', id:card.id, title:view.title})) return; if (!card.film && siteTabs?.supported?.()) siteTabs.open({file:card.id, title:view.title}); else host.navigate(buildDriveRoute({file:card.id})) };
  return h('button',{type:'button', className:'wb-reply-site', 'data-site-card':card.id, 'data-pictured':pictured, 'aria-label':`Open ${view.title}`, onClick:open},body);
}

export function registerSiteCard(ctx, deps) {
  // A film's card is the same row: ::video{…}, from skills/meadows-videos.
  try { ctx.register({id:'video-card', area:DIRECTIVES_AREA, data:{name:'video', render:props => h(SiteCard,{...deps, source:props?.source, key:props?.source})}}); ctx.register({id:'site-card', area:DIRECTIVES_AREA, data:{name:'site', render:props => h(SiteCard,{...deps, source:props?.source, key:props?.source})}}) } catch { return false }
  const style = globalThis.document?.createElement?.('style');
  if (style && document.head) { style.textContent = css; document.head.append(style); ctx.onDispose?.(() => style.remove()) }
  return true;
}
