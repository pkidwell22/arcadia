// The page in the app's frame: the sidebars' face for names and controls, the reading face for the title and what you read.
export const css = `
.pj{--pj-ink:var(--ui-text-primary,#f5f5f5);--pj-soft:color-mix(in srgb,var(--pj-ink) 82%,transparent);--pj-dim:color-mix(in srgb,var(--pj-ink) 58%,transparent);--pj-line:color-mix(in srgb,var(--pj-ink) 11%,transparent);--pj-strong:color-mix(in srgb,var(--pj-ink) 30%,transparent);--pj-hover:color-mix(in srgb,var(--pj-ink) 7%,transparent);
  --pj-read:Michelangelus,var(--t3-label-font,Georgia),Georgia,serif;--pj-frame:var(--pm-frame-font,var(--t3-label-font,Georgia,serif));
  box-sizing:border-box;width:100%;height:100%;overflow:auto;container-type:inline-size;color:var(--pj-ink);font:400 14px/1.4 var(--pj-frame);font-style:normal}
.pj *{box-sizing:border-box;font-style:normal}
:where(.pj) :is(button,input,textarea,select){margin:0;font:inherit;color:inherit;-webkit-app-region:no-drag}
:where(.pj) button{padding:0;border:0;background:none;text-align:left;cursor:pointer}
:where(.pj) button:disabled{cursor:default;opacity:.45}
:where(.pj) :focus-visible{outline:2px solid var(--ui-accent,currentColor);outline-offset:2px;border-radius:4px}
:where(.pj) svg{display:block;flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.2;stroke-linecap:round;stroke-linejoin:round}
.pj{--pj-pad:clamp(1.25rem,4cqw,3.25rem)}
.pj-page{padding-bottom:4rem}
.pj h1.pj-cap{font:400 15px/20px var(--pj-frame);font-variant-caps:small-caps;letter-spacing:.045em}
.pj-hero{position:relative;height:45cqw;isolation:isolate}
.pj .pj-hero h1{position:absolute;inset:0;margin:0;font-size:inherit;pointer-events:none}
.pj-letters{position:absolute;display:block;font:400 100px/1 var(--pj-read);letter-spacing:-.032em;white-space:pre;color:#f5f5f5;pointer-events:none}
.pj-figure{position:absolute;bottom:0;display:block;max-width:none;height:auto;pointer-events:none;user-select:none}
.pj-figure[data-hangs]{top:0;bottom:auto;mask:linear-gradient(transparent,#000 17%)}   /* the app's title strip lies above the page: the figure comes out of the dark, not from under an edge */
.pj-line{position:absolute;left:0;right:0;bottom:0;height:1px;background:linear-gradient(90deg,transparent,rgb(138 124 102 / 55%) 12%,rgb(138 124 102) 50%,rgb(138 124 102 / 55%) 88%,transparent)}
.pj-pool{position:absolute;z-index:-1;top:100%;left:0;right:0;height:72%;overflow:hidden;pointer-events:none}
.pj-pool .pj-letters{transform:scaleY(-1);opacity:.2;filter:blur(1.2px);mask:linear-gradient(to top,#000 8%,transparent 66%)}
.pj-pool img{position:absolute;top:0;display:block;max-width:none;height:auto;opacity:.62;mix-blend-mode:lighten;mask:linear-gradient(#000,transparent 88%)}
.pj-hero__note{position:absolute;z-index:3;top:clamp(1.1rem,3cqw,2.4rem);left:var(--pj-pad);width:min(26rem,46%)}
.pj-hero .pj-desc,.pj .pj-hero input.pj-desc{margin:0;font-size:15px!important}
.pj-figures{position:absolute;z-index:4;right:var(--pj-pad);bottom:12px}
.pj-figures>.pj-icon{opacity:0;transition:opacity .15s ease}.pj-hero:hover .pj-figures>.pj-icon,.pj-figures>.pj-icon:is(:focus-visible,[aria-expanded=true]){opacity:1}
.pj-figures__list{position:absolute;right:0;bottom:34px;width:270px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:6px;border:1px solid var(--pj-line);border-radius:14px;corner-shape:var(--pm-corner-shape,round);background:#0d0d0d}
.pj .pj-figures__list button{display:block;width:100%;padding:8px 10px 6px;border-radius:9px;color:var(--pj-dim)}.pj .pj-figures__list button:is(:hover,:focus-visible){background:var(--pj-hover)}
.pj-figures__list :is(b,span){display:block}.pj-figures__list b{font-weight:400;color:var(--pj-dim)}.pj-figures__list [aria-pressed=true] b{color:var(--pj-ink)}.pj-figures__list span{font-size:12.5px}
.pj-wall{position:relative;min-height:min(520px,42cqw);margin:18px 0 0}
.pj-wall ul{list-style:none;margin:0;padding:0}
.pj-wall li{overflow:clip}   /* a letter's own box is far taller than its line, and would take the clicks meant for what is above it */
.pj .pj-wall li button{display:block;max-width:100%;padding:.05em 0 .07em;font:400 clamp(2.6rem,10.4cqw,8.4rem)/1.02 var(--pj-read);letter-spacing:-.03em;text-wrap:balance;transition:color var(--motion-slow,240ms) ease}
.pj-wall:has(li button:is(:hover,:focus-visible)) li button:where(.pj-wall__name):not(:hover,:focus-visible){color:color-mix(in srgb,var(--pj-ink) 26%,transparent)}
.pj-wall li button:focus-visible{outline:0}
.pj-wall__stage{position:absolute;inset:0 0 0 auto;width:min(56%,700px);pointer-events:none}
.pj-wall__stage .pj-figure{bottom:auto;right:0}.pj-wall__stage .pj-figure[data-hangs]{mask:linear-gradient(transparent,#000 26%)}
@media(prefers-reduced-motion:no-preference){
.pj-figure{animation:pj-out .95s cubic-bezier(.2,.7,.2,1) both}@keyframes pj-out{from{opacity:0;filter:brightness(0)}35%{opacity:1}to{opacity:1;filter:brightness(1)}}
.pj-pool{animation:pj-settle 1.7s .25s cubic-bezier(.2,.7,.2,1) both}@keyframes pj-settle{from{opacity:0;transform:translateY(-10px) scaleY(1.07);filter:blur(7px)}55%{transform:translateY(3px) scaleY(.985)}to{opacity:1;transform:none;filter:none}}
.pj-wall .pj-figure{animation-duration:.5s}}
.pj-in{max-width:1320px;margin:0 auto;padding:clamp(3rem,6cqw,5.6rem) clamp(1rem,4cqw,3.25rem) 4rem}
.pj h1{margin:0;font:400 clamp(2.25rem,1.5rem + 3.2cqw,3.75rem)/1.05 var(--pj-read);letter-spacing:-.005em;overflow-wrap:anywhere}
.pj-desc{display:block;width:100%;min-height:26px;margin:12px 0 0;font:400 17px/1.5 var(--pj-read);color:var(--pj-dim)}
.pj input.pj-desc{padding:0;border:0;background:none;outline-offset:6px}
.pj input.pj-desc::placeholder{color:color-mix(in srgb,var(--pj-ink) 34%,transparent);opacity:1}
.pj-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:40px clamp(2rem,5cqw,3.75rem);position:relative;z-index:1;margin-top:40px;padding:0 var(--pj-pad);align-items:start}
@container (min-width:860px){.pj-grid{grid-template-columns:minmax(0,1fr) minmax(250px,316px)}}
.pj-cap{margin:0;font:400 15px/20px var(--pj-frame);font-variant-caps:small-caps;letter-spacing:.045em;color:var(--pj-dim)}
/* The main page's message box (the theme's composer rules): its fill, edge, corner, text and send button, one line that grows. tests/app/projects.mjs measures the two against each other. */
.pj-box{display:flex;flex-direction:column;gap:8px;padding:14px 16px 12px;border:1px solid var(--pm-chat-edge,color-mix(in srgb,var(--pj-ink) 10%,transparent));border-radius:calc(22px * var(--pm-corner-k,1));corner-shape:var(--pm-corner-shape,round);background:var(--pm-chat-fill,var(--ui-row-active-background,rgb(245 245 245 / 8%)))}
.pj-box textarea{width:100%;min-height:max(32px,1lh + 4px);max-height:240px;padding:2px 0 4px;border:0;outline:0;resize:none;background:none;field-sizing:content}
.pj :is(input,textarea)::placeholder{color:var(--pj-dim);opacity:1}
.pj .pj-box textarea::placeholder{color:color-mix(in srgb,var(--pj-ink) 74%,transparent)}
.pj-box__row{display:flex;align-items:center;justify-content:flex-end;gap:12px;font:400 15px/20px var(--pj-read);color:var(--pj-ink)}
.pj button.pj-send{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:#333334;color:#ededed}
.pj .pj-send svg{width:18px;height:18px;stroke-width:.95}
.pj button.pj-send:not(:disabled):hover{background:#424243}
.pj button.pj-send:disabled{opacity:.3}
.pj-chats{margin-top:38px}
.pj-list{list-style:none;margin:0;padding:0}
.pj-list>li{border-bottom:1px solid var(--pj-line)}
.pj button.pj-row{display:flex;align-items:baseline;gap:16px;width:100%;padding:15px 0 12px}
.pj-row b{flex:0 1 auto;min-width:0;overflow:hidden;font-weight:400;font-size:15px;white-space:nowrap;text-overflow:ellipsis}
.pj-row p{flex:1 1 0;min-width:0;margin:0;overflow:hidden;font:400 15px/1.4 var(--pj-read);color:var(--pj-dim);white-space:nowrap;text-overflow:ellipsis}
.pj-row span{flex:none;margin-left:auto;font-size:12.5px;color:var(--pj-dim)}
.pj-row:hover b{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}
.pj-side>section{border-bottom:1px solid var(--pj-line)}
.pj-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:46px}
.pj-side .pj-head h2{flex:1 1 0;min-width:0}
.pj-side .pj-head h2 button{display:flex;align-items:baseline;gap:14px;width:100%;padding:13px 0 11px;font:inherit;font-variant-caps:inherit;letter-spacing:inherit;color:var(--pj-soft)}.pj-side .pj-head h2 button:hover{color:var(--pj-ink)}
.pj-side .pj-head h2 span{flex:1 1 0;min-width:0;overflow:hidden;font-size:13px;font-variant-caps:normal;letter-spacing:0;color:var(--pj-dim);white-space:nowrap;text-overflow:ellipsis}
.pj-open{padding:0 0 18px}
.pj button.pj-icon{display:grid;place-items:center;width:26px;height:26px;margin:-1px -5px -1px 0;border-radius:7px;color:color-mix(in srgb,var(--pj-ink) 66%,transparent)}
.pj button.pj-icon:is(:hover,[aria-expanded=true]){color:var(--pj-ink);background:var(--pj-hover)}
.pj-text{margin:0;font:400 15.5px/1.5 var(--pj-read);color:var(--pj-soft);white-space:pre-wrap;overflow-wrap:anywhere}
.pj-text[data-clip]{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:7;overflow:hidden}
.pj-quiet{margin:8px 0 0;font-size:13px;line-height:1.45;color:var(--pj-dim)}
.pj-none{margin:0;font:400 15px/1.5 var(--pj-read);color:var(--pj-dim)}
.pj-alert{margin:10px 0 0;font-size:13.5px;line-height:1.45;color:var(--pj-ink)}
.pj-item{display:flex;align-items:center;gap:10px;min-height:30px}
.pj-item>svg{width:14px;height:14px;color:color-mix(in srgb,var(--pj-ink) 62%,transparent);translate:0 -2px}
.pj-item>b{min-width:0;overflow:hidden;font-weight:400;white-space:nowrap;text-overflow:ellipsis}
.pj-item>span{flex:none;margin-left:auto;font-size:12.5px;color:var(--pj-dim)}
.pj-item[data-missing]>b{color:var(--pj-dim)}
.pj-acts{display:none;flex:none;margin-left:auto}
.pj-item:is(:hover,:focus-within)>.pj-acts{display:flex}.pj-item:is(:hover,:focus-within):has(>.pj-acts)>span:where(.pj-item__note){display:none}
.pj-acts .pj-icon{margin:0 -5px 0 0;width:28px;height:26px}
.pj-field{display:block;width:100%;padding:9px 0 7px;border:0;border-bottom:1px solid var(--pj-strong);border-radius:0;outline:0;background:none;font:400 15.5px/1.5 var(--pj-read)}
.pj-field:focus{border-bottom-color:var(--pj-ink)}
textarea.pj-field{min-height:76px;max-height:50vh;resize:none;field-sizing:content}
.pj select.pj-field,.pj input[type=time].pj-field{width:auto;flex:1 1 0;min-width:0;font:400 13.5px/1.4 var(--pj-frame);color-scheme:dark}
.pj-pair{display:flex;gap:14px}
.pj-save{display:flex;align-items:center;gap:18px;margin-top:11px;font-size:13.5px}
.pj-save>span{margin-left:auto;font-size:12.5px;color:var(--pj-dim)}
.pj-save button{padding:3px 0 1px;color:var(--pj-dim)}.pj-save button:hover{color:var(--pj-ink)}
.pj .pj-save button:first-child{color:var(--pj-ink);border-bottom:1px solid var(--pj-strong)}
.pj-pick{margin:2px 0 10px}
.pj button.pj-choice{display:flex;align-items:center;gap:10px;width:calc(100% + 16px);min-height:30px;margin:0 -8px;padding:3px 8px 1px;border-radius:8px}
.pj-choice:is(:hover,:focus-visible){background:var(--pj-hover)}
.pj-choice svg{width:14px;height:14px;color:color-mix(in srgb,var(--pj-ink) 62%,transparent);translate:0 -1px}
.pj-choice span{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.pj-pick__list{max-height:230px;margin:6px 0 0;overflow:auto;scrollbar-width:thin}
.pj button.pj-back{display:inline-flex;align-items:center;gap:7px;margin-bottom:14px;color:var(--pj-dim)}.pj button.pj-back:hover{color:var(--pj-ink)}
.pj-back svg{translate:0 -1.5px}
.pj-note{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 18px;padding:15px 0 13px}
.pj-note>span{font-size:12.5px;color:var(--pj-dim)}
.pj-note .pj-acts{margin:0;grid-row:1;grid-column:2;display:flex;opacity:0}.pj-note:is(:hover,:focus-within) .pj-acts{opacity:1}
/* New project (create.mjs): the top of a project's page, to be typed into. */
.pj-make{position:relative;display:grid;place-items:center;min-height:100%;padding:52px 0 40px}
.pj-make__drag{position:absolute;inset:0 0 auto;height:34px;-webkit-app-region:drag}
.pj .pj-make>.pj-icon{position:absolute;top:44px;right:28px;width:32px;height:32px;margin:0;z-index:5}
.pj-make form{position:relative}
.pj-make__stage{position:relative;isolation:isolate}
.pj .pj-make__name{position:absolute;display:block;width:calc(100% + .035em);margin:0;border:0!important;border-radius:0!important;outline:0!important;box-shadow:none!important;background:none!important;resize:none;overflow:hidden;white-space:pre;font-family:var(--pj-read)!important;font-weight:400!important;line-height:.9!important;letter-spacing:-.032em!important;color:#f5f5f5!important;caret-color:#f5f5f5;opacity:1!important}
.pj .pj-make__name::placeholder{color:#3d3d3d!important;opacity:1}
/* The painting wheel (wheel.mjs): mostly outside the page, at its right. Each picture is moved from the page's corner. */
.pj-wheel{position:absolute;inset:0;z-index:1;overflow:clip;pointer-events:none}
.pj-wheel>:is(img,i){opacity:0}.pj-wheel[data-shown]>:is(img,i){opacity:1}
.pj-wheel__one{position:absolute;top:0;left:0;display:block;max-width:none;user-select:none;will-change:transform}
.pj-wheel__one[data-hangs]{mask:linear-gradient(transparent,#000 17%)}
.pj-wheel__rim{position:absolute;border:1px solid rgb(138 124 102);border-radius:50%;mask:linear-gradient(transparent 4%,rgb(0 0 0 / 60%) 30% 70%,transparent 96%)}
.pj-wheel__grip{position:absolute;right:0;pointer-events:auto;touch-action:none;cursor:grab;-webkit-app-region:no-drag}.pj-wheel__grip:active{cursor:grabbing}
.pj .pj-wheel__grip:focus-visible{outline:0}.pj-wheel:has(.pj-wheel__grip:focus-visible) .pj-wheel__rim{border-color:#f5f5f5}
.pj-make__under{display:grid;grid-template-columns:minmax(0,1fr);gap:28px 44px;margin-top:34px}
@container (min-width:720px){.pj-make__under{grid-template-columns:minmax(0,1fr) minmax(230px,290px)}}
.pj-make .pj-box{min-height:124px}.pj-make .pj-box textarea{flex:1;max-height:min(200px,24vh)}
.pj-make .pj-box__row{justify-content:flex-start}.pj-make .pj-box__row .pj-icon{margin:0 0 -2px -5px}
.pj-make .pj-side{display:flex;flex-direction:column}.pj-make .pj-alert{margin:-6px 0 18px}
.pj-make .pj-head{min-height:40px;align-items:flex-start}.pj-make .pj-head h2{display:flex;align-items:baseline;gap:14px;color:var(--pj-soft)}.pj-make .pj-head h2 b{font-weight:400}.pj-make .pj-head .pj-icon{margin-top:-4.5px}.pj-make .pj-side>section{margin-bottom:22px}.pj-make .pj-side>section:has(+section){margin-bottom:12px}
.pj-make .pj-side ul{list-style:none;max-height:92px;margin:0;padding:0 0 10px;overflow:auto;scrollbar-width:thin}
.pj-make .pj-item .pj-icon{margin:0 -5px 0 auto}.pj-make .pj-item .pj-icon svg{translate:0 -2.5px}
.pj .pj-go{align-self:flex-end;display:grid;place-items:center;height:36px;padding:0 19px;border-radius:calc(12px * var(--pm-corner-k,1));corner-shape:var(--pm-corner-shape,round);background:#f5f5f5;color:#000;font:400 15px/1 var(--pj-read);transition:background-color var(--motion-fast,120ms) ease-out,color var(--motion-fast,120ms) ease-out}
.pj .pj-go span{text-box:trim-both cap alphabetic}.pj .pj-go:not(:disabled):hover{background:#fff}.pj .pj-go:disabled{opacity:1;background:#2a2a2b;color:#8f8f8f}
@container (min-width:720px){.pj .pj-go{margin-top:auto}}
@media(prefers-reduced-motion:no-preference){.pj-wheel>:is(img,i){transition:opacity .5s ease-out}
.pj .pj-make__name[data-eases]{transition:font-size .42s cubic-bezier(.2,.7,.2,1),top .42s cubic-bezier(.2,.7,.2,1),left .42s cubic-bezier(.2,.7,.2,1),height .42s cubic-bezier(.2,.7,.2,1),padding .42s cubic-bezier(.2,.7,.2,1),clip-path .42s cubic-bezier(.2,.7,.2,1)!important}}
@media(prefers-reduced-motion:no-preference){.pj-make [data-busy] svg{animation:pj-think 1.4s ease-in-out infinite}@keyframes pj-think{50%{opacity:.25}}}
@media(prefers-reduced-motion:no-preference){.pj-in{animation:pj-in var(--motion-base,180ms) var(--motion-ease,ease-out)}@keyframes pj-in{from{opacity:0}}}
/* The app and the theme set a face and a ring on every field; these are written on the page itself, so they take the page's. */
.pj .pj-box textarea{font:400 calc(var(--conversation-text-base-size,.8125rem) * var(--chat-text-scale,1))/1.625 var(--pj-read)!important}
.pj .pj-field{font:400 15.5px/1.5 var(--pj-read)!important}.pj :is(select,input[type=time]).pj-field{font:400 13.5px/1.4 var(--pj-frame)!important}
.pj input.pj-desc{font:400 17px/1.5 var(--pj-read)!important;color:var(--pj-dim)!important}.pj input.pj-desc:focus{color:var(--pj-ink)!important}
.pj :is(.pj-field,.pj-desc,.pj-box textarea):is(:focus,:focus-visible){outline:0!important;border-radius:0!important;box-shadow:none!important}
.pj input[type=search]::-webkit-search-cancel-button{display:none}
.pj-head .pj-icon svg{translate:0 -2px}
.pj-model{display:flex;min-width:0;margin-left:auto}.pj-model .wb-ask__pick{margin:0}
.pj .pj-model input:is(:focus,:focus-visible){outline:0!important;box-shadow:none!important}
.pj .pj-model .wb-ask__model svg{display:none}
.pj .pj-model .wb-ask__model{height:28px;padding:0 6px;border-radius:8px;font:400 15px/20px var(--pj-read);color:var(--pj-ink)}.pj .pj-model .wb-ask__model:is(:hover,[aria-expanded=true]){background:var(--pj-hover)}
[data-pj-open]{box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;min-height:28px;margin:2px 0;padding:4px 8px 4px 9px;border:0;border-radius:6px;background:none;color:inherit;font:400 var(--pm-type-row,13.5px)/18px var(--pm-field-font,var(--pm-frame-font,inherit));text-align:left;cursor:pointer;-webkit-app-region:no-drag}   /* the frame's face with its line centred on the capitals: level with the icon */
[data-pj-open]:hover{background:var(--ui-control-hover-background,rgb(255 255 255 / 6%))}[data-pj-open][aria-current=page]{background:var(--pm-surface-card,var(--ui-control-active-background,#141414))}
[data-slot=sidebar-group-content]:has(+[data-pj-open][data-last]){flex:0 1 auto!important;min-height:0;padding:3px 0 4px}   /* the list is as tall as its rows, and scrolls when the window is lower: the last row is always in sight */
[data-pj-open][data-last]{flex:none;position:relative;margin-top:9px}[data-pj-open][data-last]::before{content:'';position:absolute;top:-6px;left:0;right:8px;height:1px;background:var(--pm-rail-hairline,rgb(255 255 255 / 9%));pointer-events:none}
[data-pj-open]:focus-visible{outline:2px solid var(--ui-accent,currentColor);outline-offset:-2px}
[data-pj-open] svg{flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.2;stroke-linecap:round;stroke-linejoin:round;opacity:.7}
`;
