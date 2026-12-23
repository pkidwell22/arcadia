// A film's page. It borrows a site's bar, strips and history (style.mjs); the film lies on the page's own background.
export const videoCss = `
.wb-film__main{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0;padding:16px 20px 18px;gap:14px}
.wb-film__stage{position:relative;display:grid;place-items:center;flex:1;min-height:0;min-width:0;overflow:hidden;container-type:size}
.wb-film__stage>*{grid-area:1/1}
/* Exactly the film's own shape, so its controls and corners lie on the picture. */
.wb-film__video{display:block;width:min(100cqw,100cqh * var(--film,1.7778));aspect-ratio:var(--film,1.7778);object-fit:contain;border-radius:calc(12px * var(--pm-corner-k,1));corner-shape:squircle}
.wb-film__held{pointer-events:none}
.wb-film__video[hidden]{display:none}
.wb-film__video:fullscreen{border-radius:0;width:100%;height:100%;aspect-ratio:auto}
.wb-film__video:focus-visible{outline:1.5px solid var(--wb-accent);outline-offset:2px}
.wb-film__fault{position:absolute;inset:auto 0 24px;margin:0;text-align:center;font:400 15px/1.4 var(--wb-label);color:var(--wb-ink)}
.wb-film__note{margin:0;font:400 14px/1.4 var(--wb-label);color:var(--wb-soft)}
.wb-film__strip{position:relative;flex:none;display:flex;align-items:center;gap:14px;min-height:44px;padding-bottom:9px;font:400 14.5px/1.4 var(--wb-label);color:var(--wb-soft)}
.wb-film__strip .wb-btn{margin-left:auto;white-space:nowrap}
.wb-film__words{display:flex;flex-direction:column;gap:1px;min-width:0;overflow-wrap:anywhere;font-variant-numeric:lining-nums tabular-nums}
.wb-film__words strong{font-weight:600;color:var(--wb-ink)}
.wb-film__peek{flex:none;display:block;height:64px;max-width:128px;padding:0;border:0;border-radius:calc(8px * var(--pm-corner-k,1));corner-shape:squircle;background:none;overflow:hidden;cursor:pointer}
.wb-film__peek img{display:block;height:100%;width:auto;max-width:100%;object-fit:cover}
.wb-film__peek:hover{opacity:.86}
.wb-film__peek:focus-visible{outline:1.5px solid var(--wb-accent);outline-offset:2px}
.wb-film__line{position:absolute;inset:auto 0 0;height:2px;border-radius:1px;background:var(--wb-line);overflow:hidden}
.wb-film__line>span{display:block;height:100%;background:var(--wb-accent);transform-origin:0 50%}
@media(prefers-reduced-motion:no-preference){.wb-film__line>span{transition:transform .9s linear}}
.wb-drive-card__thumb[data-film]>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.wb-film-length{position:absolute;right:8px;bottom:8px;padding:2px 7px;border-radius:calc(6px * var(--pm-corner-k,1));background:rgb(0 0 0 / 68%);color:#fff;font:600 12px/1.4 var(--wb-label);font-variant-numeric:lining-nums tabular-nums}
.wb-drive-row__picture .wb-film-length,.wb-folder-card__thumb .wb-film-length{display:none}
/* Where there is no room beside the film, its versions go under it: nothing lies over the picture or its controls. */
@container(max-width:760px){
  .wb-film .wb-site__body{flex-direction:column}
  .wb-film .wb-site__hist{position:static;width:auto;max-height:40%;border-left:0;border-top:1px solid var(--wb-line);box-shadow:none}
}
@container(max-width:640px){.wb-film__main{padding:10px 12px 14px}}
`;
