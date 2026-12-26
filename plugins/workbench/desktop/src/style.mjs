// One stylesheet for the Spaces pages and the Ask rail. Colour and type come from the same theme tokens
// the artifact library uses (--ui-*, --t3-label-font), with system fallbacks, so light and dark follow the app.
// A theme may leave a token unset or set it to `transparent` (the stock theme does both), and a variable that is
// set never falls back, so three things do not lean on fallbacks alone:
//   - the label face falls back to the app's UI family list, never `inherit` (which voids a whole `font:` shorthand);
//   - anything drawn over other content (menu, dialog) paints the theme surface over an opaque base colour;
//   - a primary button's label is computed from its own fill: #ffffff or #161616, whichever contrasts more
//     (the rule the app uses for its own on-accent ink), never the chat surface.
import { videoCss } from './video-style.mjs';
import { headStyle } from './head-style.mjs';
import { booksCss } from './books/style.mjs';
import { bookcaseCss } from './books/bookcase.mjs';

const luminance = '(.2126 * r + .7152 * g + .0722 * b)';
const inkOn = fill => { const k = `calc(.008 + .992 * clamp(0, (.1968 - ${luminance}) * 100000, 1))`; return `color(from ${fill} srgb-linear ${k} ${k} ${k})` };
export const css = `
.wb,.wb-ask,.wb-chat{--wb-ink:var(--ui-text-primary,var(--foreground,CanvasText));--wb-soft:var(--ui-text-secondary,var(--wb-ink));--wb-dim:var(--ui-text-tertiary,var(--ui-text-secondary,GrayText));--wb-line:var(--ui-stroke-primary,var(--ui-border,rgb(128 128 128 / 28%)));--wb-line-strong:color-mix(in srgb,var(--wb-ink) 34%,transparent);--wb-read:var(--wb-label);--wb-label:var(--t3-label-font,var(--dt-font-sans,system-ui,-apple-system,'Segoe UI',sans-serif));--wb-accent:var(--ui-accent,var(--wb-ink));--wb-surface:var(--ui-chat-surface-background,var(--card,Canvas));--wb-base:var(--background,Canvas);--wb-paper:linear-gradient(var(--wb-surface),var(--wb-surface)),var(--wb-base);--wb-on-accent:#fff;--wb-on-ink:var(--wb-base);--wb-hover:var(--ui-control-hover-background,rgb(128 128 128 / 14%));--wb-wash:color-mix(in srgb,var(--wb-ink) 5%,transparent);--wb-idle:color-mix(in srgb,var(--wb-ink) 58%,transparent);
  box-sizing:border-box;color:var(--wb-ink)}
@supports (color:color(from red srgb-linear r g b)){.wb,.wb-ask,.wb-chat{--wb-on-accent:${inkOn('var(--wb-accent)')};--wb-on-ink:${inkOn('var(--wb-ink)')}}}
.wb{position:relative;width:100%;height:100%;overflow:hidden;background:var(--wb-surface);container-type:inline-size}
.wb *,.wb-ask *,.wb-chat *{box-sizing:border-box}
.wb__scroll{width:100%;height:100%;overflow:auto}
.wb__inner{max-width:1320px;margin:0 auto;padding:clamp(1.5rem,4cqw,3.25rem) clamp(1rem,4cqw,3.5rem) 4rem}
:where(.wb,.wb-ask,.wb-chat) :is(button,input,textarea,select){font:inherit;color:inherit;-webkit-app-region:no-drag}
:where(.wb,.wb-ask,.wb-chat) :focus-visible{outline:2px solid var(--wb-accent);outline-offset:3px;border-radius:2px}
/* No italics anywhere in Spaces: emphasis is carried by weight (the theme's real Bold), size or colour. */
:where(.wb,.wb-ask,.wb-chat) :is(em,i,cite,var,dfn,address){font-style:normal}
.wb-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}

.wb__top{display:flex;align-items:baseline;flex-wrap:wrap;gap:8px 20px}
.wb__title{margin:0;font:400 clamp(2.25rem,1.5rem + 3.2cqw,4rem)/1 var(--wb-label);letter-spacing:-.005em;overflow-wrap:anywhere}
.wb__note{margin:0;font:400 clamp(1rem,.9rem + .4cqw,1.1875rem)/1.3 var(--wb-label);color:var(--wb-dim)}
.wb__bar{display:flex;align-items:flex-end;flex-wrap:wrap;gap:10px 22px;margin:clamp(1.25rem,3cqw,2.25rem) 0 0;border-bottom:1px solid var(--wb-line)}
.wb__tabs{display:flex;flex-wrap:wrap;gap:0 24px}
.wb__tab{margin:0 0 -1px;padding:6px 0 10px;border:0;border-radius:0;background:none;font:400 17px/1.3 var(--wb-label);font-variant-caps:small-caps;letter-spacing:.045em;color:color-mix(in srgb,var(--wb-ink) 60%,transparent);cursor:pointer}
.wb__tab:hover{color:var(--wb-ink)}
.wb__tab[aria-current=page]{color:var(--wb-ink)}
.wb__tools{display:flex;align-items:center;gap:8px 18px;margin:0 -7px 4px auto;max-width:100%}
.wb__find{display:flex;align-items:center;gap:7px;flex:0 1 15rem;width:15rem;min-width:8rem;box-shadow:0 1px 0 var(--wb-line)}
.wb__findicon{display:inline-grid;flex:none;color:var(--wb-idle)}
.wb__findicon svg{width:16px;height:16px}
.wb__search{box-sizing:border-box;flex:1;min-width:0;width:auto;padding:4px 0;border:0;border-radius:0;background:none;font:400 16px/1.3 var(--wb-label)}
.wb__search::placeholder{color:var(--wb-dim)}
.wb .wb__search:focus-visible{outline:0;box-shadow:none}   /* the blinking cursor says it is being written in */
.wb__find:focus-within .wb__findicon{color:var(--wb-ink)}

/* A text action: a plain upright word with a quiet underline. Used where no symbol is commonly understood
   (Cancel, Restore this version, Save as another doc) or the word is the decision. */
.wb-btn{padding:2px 0;border:0;border-radius:0;background:none;font:400 15.5px/1.3 var(--wb-label);color:var(--wb-ink);cursor:pointer;white-space:nowrap;text-decoration:underline;text-decoration-color:var(--wb-line-strong);text-decoration-thickness:1px;text-underline-offset:4px}
.wb-btn:hover{text-decoration-color:currentColor}
.wb-btn[aria-pressed=true]{text-decoration-color:var(--wb-accent);text-decoration-thickness:2px}
.wb-btn:disabled{color:var(--wb-dim);text-decoration-color:transparent;cursor:default}
.wb-btn--go{padding:8px 18px 9px;border:0;border-radius:999px;background:var(--wb-accent);color:var(--wb-on-accent);font-size:16px;line-height:1;text-decoration:none}
.wb-btn--go:hover{opacity:.86}
.wb-btn--go:disabled{opacity:.45;color:var(--wb-on-accent)}

.wb-menu{position:relative;display:inline-flex}
.wb-menu__list{position:absolute;z-index:30;top:calc(100% + 6px);left:0;min-width:11.5rem;margin:0;padding:6px;list-style:none;background:var(--wb-paper);border:1px solid var(--wb-line-strong);border-radius:6px;box-shadow:0 18px 50px -18px rgb(0 0 0 / 55%)}
.wb-menu__list[data-align=end]{left:auto;right:0}
.wb-menu__item{display:flex;align-items:center;gap:10px;width:100%;padding:7px 10px;border:0;border-radius:4px;background:none;text-align:left;font:400 15.5px/1.3 var(--wb-label);cursor:pointer;white-space:nowrap}
.wb-menu__item:hover,.wb-menu__item:focus-visible{background:var(--wb-hover);outline-offset:-2px}
.wb-menu__item:disabled{color:var(--wb-dim);cursor:default}
.wb-menu__item[data-on]{color:var(--wb-ink)}
.wb-menu__item[data-on=false]:not(:hover){color:var(--wb-dim)}
.wb-home{display:inline-flex;align-items:center;gap:4px;min-height:24px;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer}
.wb-home:is(:hover,[aria-expanded=true]){color:var(--wb-ink)}
.wb-home svg{flex:none;width:14px;height:14px}
.wb-menu__item svg{flex:none;width:17px;height:17px;color:var(--wb-idle)}
.wb-menu__item:is(:hover,:focus-visible) svg{color:var(--wb-ink)}

.wb-sec{margin:clamp(1.75rem,4cqw,2.75rem) 0 0}
.wb-sec__head{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 16px;padding-bottom:8px;border-bottom:1px solid var(--wb-line)}
.wb-sec__title{margin:0;font:400 clamp(1.25rem,1.05rem + .8cqw,1.625rem)/1.2 var(--wb-label)}
.wb-sec__meta{font:400 14.5px/1.3 var(--wb-label);color:var(--wb-dim)}
.wb-sec__act{margin-left:auto;display:flex;gap:16px}
.wb-list{list-style:none;margin:0;padding:0}
.wb-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:2px 18px;padding:9px 0;border-bottom:1px solid var(--wb-line)}
.wb-row__main{min-width:0}
.wb-row__open{display:block;max-width:100%;padding:0;border:0;background:none;text-align:left;font:400 19px/1.25 var(--wb-label);cursor:pointer;overflow-wrap:anywhere}
.wb-row__open:hover{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}
.wb-row__sub{display:block;margin-top:2px;font:400 13.5px/1.35 var(--wb-label);color:var(--wb-dim);overflow-wrap:anywhere}
.wb-row__meta{font:400 13.5px/1.35 var(--wb-label);font-variant-numeric:oldstyle-nums;color:var(--wb-dim);text-align:right;white-space:nowrap}
.wb-row__kind{color:var(--wb-soft)}
.wb-row__tools{display:flex;align-items:center;gap:2px;margin-right:-7px}
.wb-state{margin:14px 0 0;font:400 16px/1.45 var(--wb-label);color:var(--wb-dim);display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 16px}
.wb-state--big{margin:clamp(2.5rem,8cqw,5rem) 0;max-width:34rem;font-size:clamp(1.25rem,1rem + 1cqw,1.625rem);line-height:1.4}
.wb-banner{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 18px;margin:16px 0 0;padding:11px 14px;border:1px solid var(--wb-line-strong);border-radius:4px;background:var(--wb-wash);font:400 15.5px/1.45 var(--wb-label)}
.wb-banner__text{flex:1 1 16rem;margin:0}

.wb-crumbs{margin:0 0 14px;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:2px 8px;font:400 14.5px/1.4 var(--wb-label);color:var(--wb-dim)}
.wb-crumbs li{display:flex;gap:8px;min-width:0}
.wb-crumbs li+li::before{content:"/";color:var(--wb-line-strong)}
.wb-crumbs button{padding:0;border:0;background:none;color:inherit;cursor:pointer;overflow-wrap:anywhere;text-align:left}
.wb-crumbs button:hover{color:var(--wb-ink);text-decoration:underline;text-underline-offset:3px}
.wb-head{display:flex;align-items:flex-start;flex-wrap:wrap;gap:10px 24px}
.wb-head__text{flex:1 1 20rem;min-width:0}
.wb-head__title{margin:0;font:400 clamp(2rem,1.4rem + 2.6cqw,3.25rem)/1.05 var(--wb-label);letter-spacing:-.005em;overflow-wrap:anywhere}
.wb-head__desc{margin:10px 0 0;max-width:44rem;font:400 17px/1.5 var(--wb-label);color:var(--wb-soft)}
.wb-head__acts{display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;padding-top:6px;margin-right:-7px}
.wb-status{margin:8px 0 0;min-height:1.4em;font:400 15px/1.4 var(--wb-label);color:var(--wb-dim);display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px}

.wb-page{display:grid;grid-template-columns:minmax(0,1fr);gap:0 clamp(1.5rem,3cqw,3rem);align-items:start}
.wb-page__main{min-width:0}
.wb-page__body{margin-top:clamp(1.25rem,3cqw,2rem);padding-top:clamp(1.25rem,3cqw,2rem);border-top:1px solid var(--wb-line)}
.wb-side{min-width:0;border:1px solid var(--wb-line);border-radius:4px;background:var(--wb-surface);padding:16px 18px 18px}
.wb-side__head{display:flex;align-items:center;gap:12px;margin:0 0 10px}
.wb-side__title{flex:1;margin:0;font:400 1.3rem/1.2 var(--wb-label)}
/* Beside a Page the Ask rail is not a boxed card: a plain column, set off by one straight hairline. Specific enough
   to keep that hairline square under a theme that rounds the Spaces panels. */
.wb-page[data-side] .wb-side[data-side=ask]{border:0;border-radius:0;background:none;padding:0}
@container(min-width:900px){
  .wb-page[data-side]{grid-template-columns:minmax(0,1fr) minmax(320px,380px)}
  .wb-page[data-side] .wb-side{position:sticky;top:0;max-height:calc(100vh - 6rem);overflow:auto}
  .wb-page[data-side] .wb-side[data-side=ask]{padding:4px 6px 8px clamp(1rem,2cqw,1.5rem);border-left:1px solid var(--wb-line)}
}
@container(max-width:899.98px){
  .wb-page[data-side] .wb-side{margin:clamp(1.75rem,4cqw,2.75rem) 0 0}
  .wb-page[data-side] .wb-side[data-side=ask]{padding-top:clamp(1.25rem,3cqw,2rem);border-top:1px solid var(--wb-line)}
}

.wb-md{max-width:46rem;font:400 18px/1.62 var(--wb-label);color:var(--wb-ink);overflow-wrap:anywhere}
.wb-md>:first-child{margin-top:0}
.wb-md p,.wb-md ul,.wb-md ol,.wb-md blockquote,.wb-md pre,.wb-md .wb-md__tablewrap{margin:0 0 1.05em}
.wb-md__h{margin:1.5em 0 .5em;font-weight:400;line-height:1.2;font-family:var(--wb-label)}
.wb-md__h1{font-size:1.75em}.wb-md__h2{font-size:1.4em}.wb-md__h3{font-size:1.18em}.wb-md__h4,.wb-md__h5,.wb-md__h6{font-size:1em;font-variant-caps:small-caps;letter-spacing:.05em}
.wb-md ul,.wb-md ol{padding-left:1.4em}
.wb-md li{margin:.2em 0}
.wb-md li>ul,.wb-md li>ol{margin:.2em 0}
.wb-md__task{list-style:none;margin-left:-1.4em}
.wb-md__box{display:inline-grid;place-items:center;width:.95em;height:.95em;margin-right:.5em;border:1px solid var(--wb-line-strong);border-radius:2px;font-size:.8em;line-height:1;vertical-align:.05em}
.wb-md blockquote{padding:0 0 0 1em;border-left:2px solid var(--wb-line-strong);color:var(--wb-soft)}
.wb-md em{font-weight:700}
.wb-md hr{border:0;border-top:1px solid var(--wb-line);margin:1.6em 0}
.wb-md__code,.wb-md__pre code{font:400 .84em/1.55 ui-monospace,SFMono-Regular,Menlo,monospace}
.wb-md__code{padding:.08em .32em;border-radius:3px;background:var(--wb-wash)}
.wb-md__pre{padding:12px 14px;border:1px solid var(--wb-line);border-radius:4px;background:var(--wb-wash);overflow:auto;white-space:pre;overflow-wrap:normal}
.wb-md__link{color:inherit;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;cursor:pointer}
.wb-md__link:hover{text-decoration-thickness:2px}
.wb-md__inert{color:var(--wb-soft);text-decoration:underline dotted var(--wb-line-strong);text-underline-offset:3px}
.wb-md__tablewrap{overflow:auto}
.wb-md table{border-collapse:collapse;font-size:.92em}
.wb-md th,.wb-md td{padding:6px 14px 6px 0;border-bottom:1px solid var(--wb-line);text-align:left;vertical-align:top}
.wb-md th{font-weight:400;font-variant-caps:small-caps;letter-spacing:.05em;color:var(--wb-dim)}
.wb-ref{display:inline-flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px;max-width:100%;margin:2px 0;padding:8px 14px;border:1px solid var(--wb-line-strong);border-radius:4px;background:var(--wb-wash);font:400 16px/1.4 var(--wb-label);vertical-align:middle}
.wb-ref__label{color:var(--wb-dim)}
.wb-ref__name{overflow-wrap:anywhere}
.wb-ref__state{color:var(--wb-dim)}

/* The editor is the page: the title and the text sit on the page background in the reading column, in the face
   and size a doc is read in (.wb-md), with no fill, box or ring. Focus shows as the caret, the formatting row
   brightening, and a hairline at the column's left edge. The theme sets typed fields in its UI sans with a selector
   of specificity (0,5,1) and rounds .wb-edit__text, so the face and the square edge are marked important. */
.wb-edit{max-width:46rem}
.wb-edit__title{display:block;width:100%;padding:2px 0 6px;border:0;border-bottom:1px solid transparent;border-radius:0;background:none;color:var(--wb-ink);font:400 clamp(2rem,1.4rem + 2.6cqw,3.25rem)/1.05 var(--wb-label);letter-spacing:-.005em}
.wb-edit__title::placeholder{color:var(--wb-dim);opacity:1}
.wb-edit__bar{display:flex;flex-wrap:wrap;align-items:center;gap:2px;margin:14px 0 12px -7px}
.wb-edit:focus-within .wb-edit__bar .bk-icon{color:color-mix(in srgb,var(--wb-ink) 82%,transparent)}
.wb-edit__bar .bk-icon:is(:hover,:focus-visible){color:var(--wb-ink)}
.wb-edit__info{display:inline-grid;place-items:center;width:32px;height:32px;margin-left:auto;color:var(--wb-idle);cursor:help}
.wb-edit__info svg{width:16px;height:16px}
.wb-edit__text{display:block;width:calc(100% + 15px);min-height:9rem;margin:0 0 0 -15px;padding:0 0 0 14px;border:0;border-left:1px solid transparent;background:none;color:var(--wb-ink);font:400 18px/1.62 var(--wb-label);resize:none;overflow:hidden;tab-size:2;caret-color:var(--wb-ink);overflow-wrap:anywhere}
.wb-edit__text::placeholder{color:var(--wb-dim)}
.wb .wb-edit :is(.wb-edit__text,.wb-edit__title){font-family:var(--wb-label)!important;border-radius:0!important}
.wb .wb-edit .wb-edit__text:focus-visible{outline:0;border-left-color:var(--wb-line-strong)}
.wb .wb-edit .wb-edit__title:focus-visible{outline:0;box-shadow:none;border-bottom-color:var(--wb-line-strong)}
@container(max-width:560px){.wb-edit__text{font-size:17px}}
.wb-field{display:block;margin:0 0 16px}
.wb-field__label{display:block;margin:0 0 4px;font:400 14.5px/1.3 var(--wb-label);font-variant-caps:small-caps;letter-spacing:.05em;color:var(--wb-dim)}
.wb-field__input{display:block;width:100%;padding:6px 0;border:0;border-bottom:1px solid var(--wb-line-strong);border-radius:0;background:none;font:400 18px/1.35 var(--wb-label)}
.wb-field__input:focus-visible,.wb-edit__title:focus-visible{outline:0;box-shadow:0 2px 0 var(--wb-accent)}
select.wb-field__input{appearance:auto;border:1px solid var(--wb-line-strong);border-radius:4px;padding:6px 8px;background:var(--wb-surface)}

.wb-veil{position:absolute;inset:0;z-index:40;display:grid;place-items:center;padding:16px;background:color-mix(in srgb,var(--wb-surface) 72%,transparent);backdrop-filter:blur(2px)}
@container style(--ui-chat-surface-background:transparent){.wb-veil{background:color-mix(in srgb,var(--wb-base) 72%,transparent)}}
.wb-dialog{width:min(100%,34rem);max-height:100%;overflow:auto;padding:22px 24px 20px;background:var(--wb-paper);border:1px solid var(--wb-line-strong);border-radius:6px;box-shadow:0 30px 80px -30px rgb(0 0 0 / 70%)}
.wb-dialog--wide{width:min(100%,62rem)}
.wb-dialog__title{margin:0 0 14px;font:400 1.6rem/1.15 var(--wb-label)}
.wb-dialog__text{margin:0 0 14px;font:400 16.5px/1.5 var(--wb-label);color:var(--wb-soft)}
.wb-dialog__acts{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:10px 22px;margin-top:20px}
.wb-dialog__warn{margin:0 0 14px;font:700 15.5px/1.45 var(--wb-label)}
.wb-path{margin:0 0 12px;font:400 15.5px/1.45 var(--wb-label)}
.wb-path dt{float:left;clear:left;width:4.5rem;color:var(--wb-dim);font-variant-caps:small-caps;letter-spacing:.05em}
.wb-path dd{margin:0 0 4px 4.5rem;overflow-wrap:anywhere}
.wb-pick{margin:0 0 4px;padding:0;list-style:none;max-height:15rem;overflow:auto;border-top:1px solid var(--wb-line)}
.wb-pick li{border-bottom:1px solid var(--wb-line)}
.wb-pick__row{display:flex;align-items:baseline;gap:12px;width:100%;padding:8px 4px;border:0;background:none;text-align:left;font:400 17px/1.3 var(--wb-label);cursor:pointer}
.wb-pick__row:hover,.wb-pick__row[aria-checked=true],.wb-pick__row[aria-pressed=true]{background:var(--wb-hover)}
.wb-pick__kind{margin-left:auto;font-size:13.5px;color:var(--wb-dim);white-space:nowrap}

.wb-compare{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr));gap:16px}
.wb-compare h3{margin:0 0 6px;font:400 14.5px/1.3 var(--wb-label);font-variant-caps:small-caps;letter-spacing:.05em;color:var(--wb-dim)}
.wb-compare pre,.wb-diff{margin:0;padding:10px 12px;max-height:22rem;overflow:auto;border:1px solid var(--wb-line);border-radius:4px;background:var(--wb-wash);font:400 13.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.wb-diff{max-height:none}
.wb-diff__line{display:grid;grid-template-columns:1.4em minmax(0,1fr);min-height:1.55em}
.wb-diff__line[data-op=added]{background:color-mix(in srgb,#2e9a59 20%,transparent)}
.wb-diff__line[data-op=removed]{background:color-mix(in srgb,#c8553d 20%,transparent);text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--wb-ink) 45%,transparent)}
.wb-diff__mark{color:var(--wb-dim);user-select:none;text-decoration:none}
.wb-hist{list-style:none;margin:0;padding:0}
.wb-hist li{border-top:1px solid var(--wb-line)}
.wb-hist__row{display:block;width:100%;padding:9px 2px;border:0;background:none;text-align:left;cursor:pointer;font:400 16px/1.35 var(--wb-label)}
.wb-hist__row:hover,.wb-hist__row[aria-current=true]{background:var(--wb-hover)}
.wb-hist__meta{display:block;font-size:13.5px;color:var(--wb-dim);font-variant-numeric:oldstyle-nums}
.wb-tag{margin-left:10px;font:400 13.5px/1.5 var(--wb-label);color:var(--wb-dim);white-space:nowrap}

.wb-ask{display:flex;flex-direction:column;gap:12px;min-width:0;font:400 16px/1.45 var(--wb-label);background:var(--wb-surface)}
.wb-ask__head{display:flex;align-items:baseline;gap:12px}
.wb-ask__title{flex:1;margin:0;font:400 1.3rem/1.2 var(--wb-label)}
.wb-ask__title small{font:400 .78em/1 var(--wb-label);color:var(--wb-dim)}
.wb-ask__row{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 16px}
.wb-ask__note{margin:0;font:400 14px/1.4 var(--wb-label);color:var(--wb-dim)}
.wb-ask__input{display:block;width:100%;min-height:4.5rem;padding:6px 0;border:0;border-bottom:1px solid var(--wb-line-strong);background:none;font:400 16px/1.45 var(--wb-label);resize:vertical}
.wb-ask__input:focus-visible{outline:0;border-bottom-color:var(--wb-accent)}
/* Ask, laid out like the chat: a plain heading and subject line, the question as a user bubble, the answer as
   plain reading text, one filled rounded composer with a round Send, small plain labels under it. Sizes, fills
   and corners follow the chat's own tokens (with the squircle factor the theme sets), with sane fallbacks. */
.wb-ask--chat{--wb-askfont:var(--conversation-text-font-size,15px);gap:14px;flex:1 1 auto;min-height:0}
.wb-ask--chat .wb-ask__head{align-items:center;gap:2px;margin-right:-7px}
.wb-ask--chat .wb-ask__title{margin-right:8px}
.wb-ask--chat .wb-ask__send:focus-visible{border-radius:50%}
.wb-ask__about{display:flex;align-items:center;gap:2px 4px;min-width:0;margin:0;font:400 13.5px/1.4 var(--wb-label);color:var(--wb-dim)}
.wb-ask__head+.wb-ask__about{margin-top:-12px}
.wb-ask__detach{width:28px;height:28px}
.wb-ask__detach svg{width:16px;height:16px}
.wb-ask__about>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wb-ask__about--wrap{flex-wrap:wrap;align-items:baseline;column-gap:12px}
.wb-ask__about--wrap>span{white-space:normal}
.wb-ask__act{padding:0;border:0;background:none;font:400 13.5px/1.4 var(--wb-label);color:var(--wb-dim);cursor:pointer;text-align:left}
.wb-ask__act:hover:not(:disabled){color:var(--wb-ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
.wb-ask__act:disabled{opacity:.55;cursor:default}
.wb-ask__line{margin:0;font:400 13.5px/1.45 var(--wb-label);color:var(--wb-dim);overflow-wrap:anywhere}
.wb-ask__log{display:flex;flex-direction:column;gap:22px;flex:1 1 auto;min-width:0}
.wb-ask__turn{display:flex;flex-direction:column;gap:10px;min-width:0}
.wb-ask__end{height:0;margin-top:-22px}
.wb-ask__tools{display:flex;gap:2px;margin:-2px 0 0 -7px}
.wb-ask__tools .bk-icon{width:28px;height:28px}
.wb-ask__tools .bk-icon svg{width:16px;height:16px}
.wb-ask__fail{display:flex;flex-wrap:wrap;align-items:center;gap:2px 14px}
.wb-ask__fail .bk-act{min-height:28px;font-size:13.5px;color:var(--wb-soft)}
.wb-ask__fail .bk-act svg{width:16px;height:16px}
.wb-ask__log:has(>.wb-ask__end:only-child){display:none}
/* The composer stays at the bottom of the rail's view while a long conversation scrolls under it. */
.wb-ask__dock{position:sticky;bottom:0;z-index:2;display:flex;flex-direction:column;gap:8px;padding-top:6px;background:var(--wb-paper)}
.wb-ask__bubble{align-self:flex-end;width:fit-content;max-width:88%;padding:9px 18px;border:1px solid var(--pm-chat-edge,color-mix(in srgb,var(--wb-ink) 16%,transparent));border-radius:calc(18px + 20px * (var(--pm-corner-k,1) - 1));corner-shape:var(--pm-corner-shape,round);background:var(--dt-user-bubble,var(--ui-chat-bubble-background,var(--wb-wash)));font:400 var(--wb-askfont)/1.625 var(--wb-label);color:var(--wb-ink);white-space:pre-wrap;overflow-wrap:anywhere}
.wb-ask__answer{display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0}
.wb-ask__answer>.wb-md{align-self:stretch;max-width:none;font-size:var(--wb-askfont);line-height:1.625}
.wb-ask__answer>.wb-md>:last-child{margin-bottom:0}
/* An answer's list keeps its bullets and numbers even where the app's base styles strip list markers. */
.wb-ask__answer>.wb-md ul{list-style:disc}.wb-ask__answer>.wb-md ol{list-style:decimal}
.wb-ask__box{display:flex;flex-direction:column;gap:4px;padding:14px 10px 10px 16px;border:1px solid transparent;border-radius:calc(22px * var(--pm-corner-k,1));background:var(--ui-row-active-background,color-mix(in srgb,var(--wb-ink) 7%,transparent));cursor:text}
.wb-ask__box:focus-within{border-color:color-mix(in srgb,var(--wb-ink) 22%,transparent)}
.wb-ask__field{display:block;width:100%;min-height:3em;max-height:14rem;margin:0;padding:0 6px 0 0;border:0;border-radius:0;background:none;font:400 var(--wb-askfont)/1.5 var(--wb-label);color:var(--wb-ink);resize:none;field-sizing:content;overflow-y:auto}
.wb-ask__field::placeholder{color:color-mix(in srgb,var(--wb-ink) 42%,transparent);opacity:1}
.wb-ask--chat .wb-ask__field:focus-visible{outline:0}
/* The chat composer types in the reading face. The owner's theme sets every typed field in its UI sans with a
   selector of specificity (0,5,1), so this one declaration is marked important rather than out-specified. */
.wb-ask--chat .wb-ask__field{font-family:var(--wb-label)!important}
.wb-ask__bar{display:flex;justify-content:flex-end;align-items:center;cursor:default}
.wb-ask__send{display:inline-grid;place-items:center;flex:none;width:var(--composer-control-primary-size,32px);height:var(--composer-control-primary-size,32px);padding:0;border:0;border-radius:50%;background:var(--wb-ink);color:var(--wb-on-ink);cursor:pointer}
.wb-ask__send svg{width:15px;height:15px}
.wb-ask__send:hover:not(:disabled){opacity:.9}
/* A circle stays a circle under a theme that reshapes rounded corners (squircles would square its ends). */
.wb-ask.wb-ask--chat .wb-ask__send{corner-shape:round}
.wb-ask__send:disabled{background:color-mix(in srgb,var(--wb-ink) 30%,transparent);color:var(--wb-base);cursor:default}
.wb-ask__foot{display:flex;flex-wrap:wrap;gap:4px 16px;padding-left:12px}
.wb-ask__foot .bk-act{min-height:28px;font-size:13.5px;color:var(--wb-soft)}
.wb-ask__foot .bk-act svg{width:16px;height:16px}
/* The model that answers (ask-models.mjs): a quiet name at the bottom left of the composer, on the Send row; its list
   opens above the composer, as wide as the composer at most, on the rail's own ground with a hairline and round corners. */
.wb-ask__box{position:relative}
.wb-ask__bar{gap:8px;min-height:var(--composer-control-primary-size,32px)}
.wb-ask__pick{display:flex;min-width:0;margin:0 auto 0 -8px}
.wb-ask__model{display:inline-flex;align-items:center;gap:3px;min-width:0;max-width:100%;height:28px;padding:0 6px 0 8px;border:0;border-radius:10px;background:none;font:400 13px/1 var(--wb-label);color:var(--wb-dim);cursor:pointer}
.wb-ask__model:hover:not(:disabled),.wb-ask__model[aria-expanded=true]{color:var(--wb-ink)}
.wb-ask__model:focus-visible{outline-offset:0;border-radius:10px}
.wb-ask__model:disabled{opacity:.55;cursor:default}
.wb-ask__model-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wb-ask__model svg{flex:none;width:12px;height:12px;translate:0 1px} /* the letters sit low in their line */
/* The main chat's picker, at the composer's width: the same sizes, rows, provider rail and search. */
.wb-ask__models{--wb-pickface:var(--t3-label-font,var(--wb-label));position:fixed;inset:auto;box-sizing:border-box;margin:0;padding:0;display:grid;grid-template:minmax(0,1fr)/3rem minmax(0,1fr);overflow:hidden;border:1px solid color-mix(in srgb,var(--wb-ink) 10%,transparent);border-radius:calc(10px * var(--pm-corner-k,1));corner-shape:var(--pm-corner-shape,round);--wb-pickbg:var(--dt-popover,var(--wb-surface));background:linear-gradient(var(--wb-pickbg),var(--wb-pickbg)),var(--wb-base);box-shadow:0 18px 44px -18px rgb(0 0 0 / 80%);font:400 12px/1.375 var(--wb-pickface);color:var(--wb-ink);text-align:left;cursor:default}
.wb-ask__rail{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px;border-inline-end:1px solid var(--ui-stroke-tertiary,var(--wb-line));overflow-y:auto;scrollbar-width:none}
.wb-ask__railkey{position:relative;flex:none;display:grid;place-items:center;width:32px;height:32px;padding:0;border:0;border-radius:6px;background:none;font:500 11px/1 var(--wb-pickface);letter-spacing:.025em;color:var(--wb-dim);cursor:pointer}
.wb-ask__railkey:hover{background:var(--ui-control-hover-background,color-mix(in srgb,var(--wb-ink) 8%,transparent));color:var(--wb-ink)}
.wb-ask__railkey[aria-pressed=true]{color:var(--wb-ink)}
.wb-ask__railkey[aria-pressed=true]::after{content:"";position:absolute;inset-block:6px;right:-8px;width:3px;border-radius:9px;background:var(--ui-accent,var(--wb-ink))}
.wb-ask__catalog{display:flex;flex-direction:column;min-width:0;min-height:0}
.wb-ask__find{flex:none;display:flex;align-items:center;gap:8px;height:36px;padding:0 10px;border-bottom:1px solid var(--ui-stroke-tertiary,var(--wb-line));color:var(--wb-dim)}
.wb-ask__find svg{flex:none;width:15px;height:15px}
.wb-ask__find input{flex:1;min-width:0;height:100%;padding:0;border:0;outline:0;box-shadow:none;background:none;font:400 12px/1 var(--wb-pickface)!important;color:var(--wb-ink)}
.wb-ask__find input::placeholder{color:var(--wb-dim);opacity:1}
.wb-ask__list{min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:4px}
.wb-ask__provider{padding:6px 8px 4px;font:500 12px/1.33 var(--wb-pickface);color:var(--wb-dim)}
.wb-ask__railkey svg{width:15px;height:15px}
.wb-ask__railrule{flex:none;width:24px;height:1px;margin:3px 0;background:var(--ui-stroke-tertiary,var(--wb-line))}
.wb-ask__fold{display:flex;align-items:center;gap:5px;width:100%;border:0;border-radius:8px;background:none;text-align:left;cursor:pointer}
.wb-ask__fold:hover{color:var(--wb-ink)}
.wb-ask__fold svg{flex:none;width:11px;height:11px;opacity:0;transition:rotate var(--motion-fast,120ms) ease-out,opacity var(--motion-fast,120ms) ease-out}
.wb-ask__fold:is(:hover,:focus-visible) svg,.wb-ask__fold[aria-expanded=false] svg{opacity:1}
.wb-ask__fold[aria-expanded=false] svg{rotate:-90deg}
.wb-ask__from{padding:5px 8px 1px 32px;font:400 11.5px/1.33 var(--wb-pickface);color:var(--wb-dim)}
.wb-ask__star{flex:none;display:grid;place-items:center;width:16px;height:16px;padding:0;border:0;border-radius:4px;background:none;color:var(--wb-dim);opacity:0;cursor:pointer}
.wb-ask__option[data-marked] .wb-ask__star,.wb-ask__star[aria-pressed=true]{opacity:1}
.wb-ask__star:is(:hover,[aria-pressed=true]){color:var(--wb-ink)}
.wb-ask__option{display:flex;align-items:center;gap:8px;padding:8px;border-radius:8px;font:500 12px/1.375 var(--wb-pickface);color:var(--wb-ink);cursor:pointer}
.wb-ask__option[data-marked]{background:color-mix(in srgb,var(--wb-ink) 10%,transparent)}
.wb-ask__option-name{flex:1;min-width:0;overflow-wrap:anywhere}
.wb-ask__main{flex:none;color:var(--wb-dim)}
.wb-ask__option svg{flex:none;width:14px;height:14px}
.wb-ask__none{margin:0;padding:8px;color:var(--wb-dim)}
/* A passage a conversation is about (a book's words): shown plainly at the top of the thread, upright, in the reading
   face, with a hairline at its side and no box; a long one is folded after a few lines. */
.wb-ask__passage{display:flex;flex-direction:column;align-items:flex-start;gap:4px;margin:2px 0 0;padding:0}
.wb-ask__quote{margin:0;padding:1px 0 2px 14px;border-inline-start:1px solid var(--wb-line-strong);font:400 calc(var(--wb-askfont) + 1.5px)/1.55 var(--bk-face,var(--wb-label));font-style:normal;color:var(--wb-ink);white-space:pre-line;overflow-wrap:anywhere}
.wb-ask__quote[data-folded]{max-height:calc(1.55em * 7);overflow:hidden}
.wb-ask__passage>.wb-ask__more,.wb-ask__passage>.wb-ask__line{margin-left:15px}
/* Ask in the app's own terms: its name and labels in the frame's face, everything said in the chat's; the input is the
   chat's input (the same card, edge, focus and round button), with the model beside Send as it is there. */
.wb-ask--chat{--wb-frame:var(--pm-frame-font,var(--wb-label));--wb-dim:color-mix(in srgb,var(--wb-ink) 60%,transparent);--wb-soft:color-mix(in srgb,var(--wb-ink) 82%,transparent)}
.wb-ask--chat .wb-ask__title{font:400 15px/1.3 var(--wb-frame);font-variant-caps:small-caps;letter-spacing:.045em;color:color-mix(in srgb,var(--wb-ink) 72%,transparent)}
.wb-ask--chat .wb-ask__about{font:400 12.5px/1.45 var(--wb-frame)}
.wb-ask--chat .wb-ask__about>span{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.wb-ask--chat .wb-ask__line{font-size:13px}
.wb-ask--chat .bk-icon{border-radius:8px}
.wb-ask--chat .bk-icon:hover:not(:disabled){background:color-mix(in srgb,var(--wb-ink) 8%,transparent)}
.wb-ask--chat .wb-ask__quote{padding-left:15px;border-inline-start:1px solid color-mix(in srgb,var(--wb-ink) 34%,transparent);color:color-mix(in srgb,var(--wb-ink) 88%,transparent)}
.wb-ask--chat .wb-ask__box{gap:8px;padding:14px 12px 10px 16px;border-color:var(--pm-chat-edge,color-mix(in srgb,var(--wb-ink) 10%,transparent));corner-shape:var(--pm-corner-shape,round);background:var(--pm-chat-fill,color-mix(in srgb,var(--dt-card,var(--wb-surface)) 80%,transparent))}
.wb-ask--chat .wb-ask__box:focus-within{border-color:var(--pm-chat-edge,color-mix(in srgb,var(--wb-ink) 40%,transparent))}
.wb-ask--chat .wb-ask__field{min-height:max(32px,1.5em);line-height:1.625}
.wb-ask--chat .wb-ask__field::placeholder{color:color-mix(in srgb,var(--wb-ink) 62%,transparent)}
.wb-ask--chat .wb-ask__pick{margin:0 0 0 auto}
.wb-ask--chat .wb-ask__model{height:30px;padding:0 8px;border-radius:8px;font-size:14px;color:color-mix(in srgb,var(--wb-ink) 92%,transparent)}
.wb-ask--chat .wb-ask__model:hover:not(:disabled),.wb-ask--chat .wb-ask__model[aria-expanded=true]{background:color-mix(in srgb,var(--wb-ink) 8%,transparent)}
.wb-ask--chat .wb-ask__send{width:36px;height:36px;background:color-mix(in srgb,var(--wb-ink) 20%,var(--wb-base));color:var(--wb-ink)}
.wb-ask--chat .wb-ask__send:hover:not(:disabled){opacity:1;background:color-mix(in srgb,var(--wb-ink) 27%,var(--wb-base))}
.wb-ask--chat .wb-ask__send:disabled{background:color-mix(in srgb,var(--wb-ink) 20%,var(--wb-base));color:var(--wb-ink);opacity:.45}
@media(prefers-reduced-motion:no-preference){.wb-ask--chat .wb-ask__box{transition:border-color var(--motion-fast,120ms) ease-out}.wb-ask--chat .wb-ask__send{transition:background-color var(--motion-fast,120ms) ease-out,opacity var(--motion-fast,120ms) ease-out,scale var(--motion-fast,120ms) ease-out}.wb-ask--chat .wb-ask__send:active:not(:disabled){scale:.93}
.wb-ask--chat .wb-ask__turn{animation:wb-turn-in var(--motion-slow,240ms) var(--motion-ease,ease-out)}.wb-ask--chat .wb-ask__models{animation:wb-turn-in var(--motion-fast,120ms) ease-out}}
@keyframes wb-turn-in{from{opacity:0;translate:0 6px}}
@media(prefers-reduced-motion:no-preference){.wb-ask__wait{animation:wb-ask-wait 1.6s ease-in-out infinite}}
@keyframes wb-ask-wait{50%{opacity:.5}}
.wb-prop__step{display:flex;flex-direction:column;gap:8px;min-width:0}
.wb-prop .wb-field__label{margin:0}
.wb-prop__source{display:block;width:100%;min-height:14rem;max-height:50vh;padding:2px 0 2px 12px;border:0;border-left:1px solid var(--wb-line-strong);background:none;font:400 13.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;resize:vertical;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:2}
.wb-prop__source--edit{min-height:8rem}
.wb-prop__source:focus-visible{outline:0;border-left-color:var(--wb-accent)}
:is(.wb,.wb-ask) :is(.wb-prop__source,.wb-ask__input){border-radius:0!important}
.wb-prop__sel{margin:0;padding:8px 10px;max-height:12rem;overflow:auto;border:1px solid var(--wb-line);border-left:3px solid var(--wb-accent);border-radius:4px;background:var(--wb-wash);font:400 13.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.wb-prop__page{max-height:22rem;border-left-width:1px}
.wb-prop__diff{max-height:22rem}
.wb-prop__sub{margin:4px 0 0;font:400 14.5px/1.3 var(--wb-label);font-variant-caps:small-caps;letter-spacing:.05em;color:var(--wb-dim)}
.wb-prop__box{display:flex;flex-direction:column;gap:8px;padding:10px 12px;border:1px solid var(--wb-line-strong);border-radius:4px;background:var(--wb-wash)}
.wb-prop__lead{margin:0;font:400 16px/1.4 var(--wb-label)}
.wb-prop__acts{row-gap:10px}
.wb-hist__asked{overflow-wrap:anywhere}
.wb-chat{min-width:0;font:400 16px/1.45 var(--wb-label);font-variant-numeric:lining-nums}
.wb-chat .wb-dialog__title{padding-right:8px}
.wb-chat__excerpt{margin:0 0 4px;padding:8px 10px;max-height:9.5rem;overflow:auto;border:1px solid var(--wb-line);border-left:3px solid var(--wb-accent);border-radius:4px;background:var(--wb-wash);font:400 13.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.wb-chat .wb-pick{max-height:11rem}
.wb-chat__excerpt-label{margin:18px 0 4px}
.wb-chat .wb-state{margin-top:8px}
.wb-save-mode{display:flex;flex-direction:column;gap:8px;margin:0 0 16px;padding:10px 12px;border:1px solid var(--wb-line);border-radius:4px;background:var(--wb-wash)}
.wb-save-mode__opt{display:flex;align-items:center;gap:10px;font:400 15px/1.35 var(--wb-label);cursor:pointer}
.wb-save-mode__opt input{accent-color:var(--wb-accent);margin:0}

/* ---- Artifacts workspace, pills, folder cards, item grid, Space workspace banner & file viewer ---- */
.wb-drive[data-drop-target=over]{outline:2px dashed var(--wb-accent);outline-offset:-8px}
.wb-drive__bar{align-items:flex-end}
.wb-drive__tools{flex-wrap:wrap;gap:8px 12px;margin-right:0}
.wb-drive__top{justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:14px 20px;padding-bottom:14px;border-bottom:1px solid var(--wb-line)}
.wb-drive__heading{display:flex;align-items:baseline;flex-wrap:wrap;gap:10px 18px}
.wb-drive__select{height:30px;padding:0 10px;border:1px solid var(--wb-line-strong);border-radius:6px;background:var(--wb-surface);font:400 14px/1 var(--wb-label);color:var(--wb-ink);cursor:pointer}
.wb-drive__layout{display:inline-flex;align-items:center;gap:2px}
.wb-drive__layout .bk-icon{width:30px;height:30px;border-radius:6px}
.wb-drive__layout .bk-icon[aria-pressed=true]{background:var(--wb-hover);color:var(--wb-ink)}
.wb-drive__new{height:30px;padding:0 12px;border-radius:6px;font-size:14px;line-height:1}
.wb-pills{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:16px 0 0}
.wb-pills__views{display:inline-flex;align-items:center;gap:6px}
.wb-pills__sep{width:1px;height:18px;margin:0 4px;background:var(--wb-line-strong)}
.wb-pill{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border:1px solid var(--wb-line);border-radius:999px;background:none;font:400 14.5px/1.25 var(--wb-label);color:var(--wb-soft);cursor:pointer}
.wb-pill:hover{border-color:var(--wb-line-strong);color:var(--wb-ink)}
.wb-pill[aria-pressed=true]{background:var(--wb-accent);border-color:var(--wb-accent);color:var(--wb-on-accent)}
.wb-pill__count{font-size:12.5px;opacity:.8;font-variant-numeric:lining-nums}
/* Artifacts is part of the app's frame: the sidebars' face and sizes for everything but the page's name, one white for
   names and one grey for what describes them, 8px corners, the views as underlined tabs like the strips above. Without
   a theme that names a frame face it keeps the Spaces label face. */
.wb-drive{--wb-label:var(--pm-frame-font,var(--wb-read));--wb-dim:color-mix(in srgb,var(--wb-ink) 60%,transparent);--wb-soft:color-mix(in srgb,var(--wb-ink) 82%,transparent)}
/* What Artifacts opens belongs to the same frame: the bar and controls of a site, a file or a page. What is read keeps the
   reading face, and so does the Ask column, which looks like the chat. */
:is(.wb-site,.wb__inner.wb__inner--page){--wb-label:var(--pm-frame-font,var(--wb-read));--wb-dim:color-mix(in srgb,var(--wb-ink) 60%,transparent);--wb-soft:color-mix(in srgb,var(--wb-ink) 82%,transparent)}
/* Typed in the frame's face: the theme's typing cut of it, whose line is centred on the letters, so the cursor stands
   level with them. The bar over a site is set in it whole, so its name does not move when it is renamed, and its words
   stand in line with that name and with the icons. */
.wb-site__bar,:is(.wb-drive,.wb-site,.wb__inner.wb__inner--page) .wb-menu,.wb-drive .wb-row__meta,:is(.wb-drive,.wb-site,.wb__inner.wb__inner--page) :is(input,textarea):not(:is(.wb-ask,.wb-page__body,[data-side=ask],.bs) *){--wb-label:var(--pm-field-font,var(--pm-frame-font,var(--wb-read)))}
.wb-page :is(.wb-md,.wb-head__title,.wb-head__desc,.wb-page__body,[data-side=ask]),.wb-site .wb-dialog__title{--wb-label:var(--wb-read)}
.wb__inner.wb__inner--page .wb-head__title{font-family:var(--wb-read)}
.wb__inner.wb__inner--page :is(.wb-crumbs,.wb-status){font-size:13.5px}
.wb__inner.wb__inner--page .wb-head__title{font-size:clamp(2.4rem,1.4rem + 4cqw,4.6rem)}
.wb-page .wb-side:not([data-side=ask]){padding:0 0 0 clamp(1rem,2cqw,1.5rem);border:0;border-left:1px solid var(--wb-line);border-radius:0;background:none}
.wb-page .wb-side:not([data-side=ask]) .wb-side__title{font-size:15px;font-variant-caps:small-caps;letter-spacing:.045em}
.wb-drive .bs{--wb-label:var(--wb-read)}
.wb-drive .wb__title{font-family:var(--wb-read)}
.wb-drive .wb__note{font-size:13.5px}
.wb-drive__top{border-bottom:0;padding-bottom:6px}
.wb-drive .wb__search{height:32px;padding:0;font:400 13.5px/1.3 var(--wb-label)!important}
.wb-drive .wb-drive__select{position:relative;height:32px;min-width:7rem;padding:0 24px;border-color:var(--wb-line);border-radius:8px;font:400 13.5px/1 var(--wb-label)!important}
/* Its words stand in the middle by their capitals, whatever the face; the arrow keeps to the end and takes no room from them. */
@supports (appearance:base-select){
.wb-drive .wb-drive__select{appearance:base-select;display:inline-flex;align-items:center;justify-content:center}
.wb-drive .wb-drive__select button{display:contents}
.wb-drive .wb-drive__select selectedcontent{display:block;text-box:trim-both cap alphabetic}
.wb-drive .wb-drive__select::picker-icon{position:absolute;inset-inline-end:10px}
.wb-drive .wb-drive__select::picker(select){appearance:base-select;margin-block:4px;padding:4px;border:1px solid var(--wb-line);border-radius:12px;background:var(--wb-surface)}
.wb-drive .wb-drive__select option{padding:7px 8px;border-radius:8px}
}
.wb-drive .wb-drive__select:hover{border-color:var(--wb-line-strong)}
.wb-drive .wb-drive__layout .bk-icon{border-radius:8px}
.wb-drive .wb-drive__new{height:32px;padding:0 14px;text-box:trim-both cap alphabetic;border-radius:8px;font:400 13.5px/1 var(--wb-label)}
.wb-drive .wb-menu__list{border-color:var(--wb-line);border-radius:12px}
.wb-drive .wb-menu__item{padding:7px 10px;border-radius:8px;font-size:13.5px;line-height:18px}
.wb-drive .wb-menu__item svg{width:16px;height:16px}
.wb-drive .wb-pills{gap:4px;margin-top:10px}
.wb-drive .wb-pills__views{flex:0 0 100%;gap:22px;margin-bottom:12px;border-bottom:1px solid var(--wb-line)}
.wb-drive .wb-pills__sep{display:none}
.wb-drive .wb-pill{padding:7px 10px 5px;border:0;border-radius:8px;font-size:13.5px;color:var(--wb-soft)}
.wb-drive .wb-pill:hover{color:var(--wb-ink);background:var(--wb-hover)}
.wb-drive .wb-pill[aria-pressed=true]{background:var(--ui-row-active-background,var(--wb-hover));color:var(--wb-ink)}
.wb-drive .wb-pill[data-empty]:not([aria-pressed=true]){color:var(--wb-dim)}
.wb-drive .wb-pill__count{font-size:12px;color:var(--wb-dim);opacity:1}
.wb-drive .wb-pills__views .wb-pill{padding:8px 1px;border-radius:0;background:none;font-size:15px;font-variant-caps:small-caps;letter-spacing:.045em;color:var(--wb-dim)}
.wb-drive .wb-pills__views .wb-pill:hover{color:var(--wb-ink)}
.wb-drive .wb-pills__views .wb-pill[aria-pressed=true]{background:none;color:var(--wb-ink)}
.wb-drive .wb-sec{margin-top:26px}
.wb-drive .wb-sec__title{font-size:15px;font-variant-caps:small-caps;letter-spacing:.045em;color:color-mix(in srgb,var(--wb-ink) 72%,transparent)}
.wb-drive .wb-sec__meta{font-size:12px}
.wb-drive .wb-row{padding:9px 0}
.wb-drive .wb-row__open{font-size:15px;line-height:1.35}
.wb-drive :is(.wb-row__sub,.wb-row__meta){font-size:12px;font-variant-numeric:lining-nums}
/* The frame face sits high in its line box: bring words down to the middle of the picture beside them. What stands beside
   an icon (a row's date, a menu's line) takes the cut whose line is centred on its capitals instead (above). */
.wb-drive .wb-drive-row__text{padding-top:4px}
.wb-drive .wb-crumbs{font-size:13.5px}
/* Artifacts' own name and figure (drive-hero.mjs), from edge to edge of the page, standing on a line. */
.wb-hero{position:relative;isolation:isolate;height:36cqw;margin:calc(-1 * clamp(1.5rem,4cqw,3.25rem)) calc(-1 * clamp(1rem,4cqw,3.5rem)) 0;padding:0 clamp(1rem,4cqw,3.5rem)}
.wb-hero__note{position:absolute;z-index:2;top:clamp(1.1rem,3cqw,2.4rem)}
.wb-drive .wb-hero__name{position:absolute;margin:0;font:400 100px/1 Michelangelus,var(--wb-read);letter-spacing:-.032em;white-space:pre;outline:0;pointer-events:none}   /* its own box hangs over the tabs */
.wb-hero__figure{position:absolute;bottom:0;left:clamp(1rem,4cqw,3.5rem);width:auto;max-width:none;pointer-events:none;user-select:none}
.wb-hero__line{position:absolute;left:0;right:0;bottom:0;height:1px;background:linear-gradient(90deg,transparent,rgb(138 124 102 / 55%) 12%,rgb(138 124 102) 50%,rgb(138 124 102 / 55%) 88%,transparent)}
.wb-drive__crumbs .wb-crumbs{margin-bottom:0}
.wb-hero--folder{height:auto;margin-top:10px}
.wb-hero--folder:not([data-large]){padding-bottom:18px}
.wb-drive[data-folder-page] .wb-drive__top{justify-content:flex-end;margin-top:20px;padding-bottom:0}
@container (min-width:1080px){.wb-drive[data-folder-page] .wb-drive__top{position:relative;z-index:1;width:fit-content;margin:20px 0 -34px auto}.wb-drive[data-folder-page] .wb-pills{margin-top:0;padding-right:30rem}}
.wb-drive[data-hero] .wb-drive__top{justify-content:flex-end;margin-top:20px;padding-bottom:0}
@container (min-width:900px){.wb-drive[data-hero] .wb-drive__top{position:relative;z-index:1;width:fit-content;margin:20px 0 -44px auto}.wb-drive[data-hero] .wb-pills{margin-top:0}.wb-drive[data-hero] .wb-pills__views{padding-top:8px}}
@media(prefers-reduced-motion:no-preference){.wb-hero__figure{animation:wb-out .95s cubic-bezier(.2,.7,.2,1) both}@keyframes wb-out{from{opacity:0;filter:brightness(0)}35%{opacity:1}to{opacity:1;filter:brightness(1)}}}
/* A card is the Sites card (.wb-site-card): the picture alone in the frame, its name, details, star and menu under it.
   It shows its document: the picture lies over the kind's icon and hides it once painted. A book shows its whole
   cover, standing in the frame, not a strip out of its middle. */
.wb-drive-card__picture{position:absolute;inset:0;overflow:hidden;pointer-events:none;border-radius:inherit}
.wb-drive .wb-drive-card__thumb{background:color-mix(in srgb,var(--wb-ink) 5%,transparent)}
.wb-drive-card__thumb:has(>[data-painted])>.wb-drive-card__glyph{visibility:hidden}
.wb-drive-card__thumb[data-book-painting]>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
@media(prefers-reduced-motion:no-preference){.wb-drive-card__thumb[data-book-painting]>img{animation:wb-paint var(--motion-base,180ms) ease-out}@keyframes wb-paint{from{opacity:0}}}
.wb-drive-card__thumb[data-book-painting]{container-type:inline-size}
.wb-book-title{position:absolute;inset:0;display:flex;align-items:flex-end;padding:0 5cqw 4cqw;background:linear-gradient(transparent 38%,rgb(0 0 0 / 72%) 76%,rgb(0 0 0 / 88%));font:400 8.75cqw/1.1 Michelangelus,var(--wb-read);letter-spacing:-.018em;color:#f5f5f5;text-align:left}
.wb-book-title>span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;text-wrap:balance;overflow-wrap:anywhere}
@container(max-width:110px){.wb-book-title{display:none}}   /* a row's picture is too small to read, and the name is beside it */
.wb-drive-card__thumb[data-cover]>.bk-cover{width:auto;height:calc(100% - 20px);place-self:center}
.wb-drive-card__thumb[data-cover] .bk-cover__title{font-size:.72rem}
.wb-drive-card__thumb[data-cover] .bk-cover__author{font-size:.62rem}
.wb-drive :is(.wb-state,.wb-banner__text){font-size:14px}

/* What a Space adds to its chats, as lines like a project's: no box. */
.wb-space-banner{margin:18px 0 0;border-top:1px solid var(--wb-line)}
.wb-space-banner__row{display:flex;align-items:center;gap:8px 16px;min-height:44px;border-bottom:1px solid var(--wb-line)}
.wb-space-banner__label{flex:none;min-width:7.2rem;font:400 15px/1.3 var(--wb-label);font-variant-caps:small-caps;letter-spacing:.045em;color:var(--wb-soft)}
.wb-space-banner__summary{flex:1 1 0;min-width:0;margin:0;font:400 13.5px/1.4 var(--wb-label);color:var(--wb-soft);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wb-space-banner__summary[data-none]{color:var(--wb-dim)}
.wb-space-banner__chat{display:flex;align-items:center;gap:8px 16px;width:100%;min-height:43px;padding:0 6px 0 0;border:0;background:none;text-align:left;cursor:pointer}
.wb-space-banner__chat:hover .wb-space-banner__label{color:var(--wb-ink)}
.wb-space-banner__chat svg{flex:none;width:16px;height:16px;color:var(--wb-dim)}
.wb-space-banner__editor{display:flex;flex-direction:column;gap:12px;padding:12px 0 16px;border-bottom:1px solid var(--wb-line)}
.wb-space-banner__textarea{display:block;width:100%;padding:0 0 8px;border:0;border-bottom:1px solid var(--wb-line-strong);border-radius:0;outline:0;background:none;color:var(--wb-ink);font:400 16px/1.5 var(--wb-read);resize:none;field-sizing:content;min-height:4.5em}
.wb .wb-space-banner .wb-space-banner__textarea{border-radius:0!important;box-shadow:none!important;background:none!important;font-family:var(--wb-read)!important}
.wb-space-banner__textarea:focus{border-bottom-color:var(--wb-ink)}
.wb-space-banner__pins .wb-pin-strip{flex:1 1 0;min-width:0;gap:4px 20px;padding:8px 0}
.wb-pin-strip{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;list-style:none}
.wb-pin-chip{display:inline-flex;align-items:center;gap:7px;max-width:18rem;font:400 13.5px/1.3 var(--wb-label);color:var(--wb-ink)}
.wb-pin-chip__icon{display:inline-grid;flex:none;color:var(--wb-dim)}
.wb-pin-chip__icon svg{width:14px;height:14px}
.wb-pin-chip__title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wb-pin-chip__rm{display:inline-grid;place-items:center;width:20px;height:20px;padding:0;border:0;border-radius:50%;background:none;color:var(--wb-dim);cursor:pointer}
.wb-pin-chip__rm:hover{background:var(--wb-hover);color:var(--wb-ink)}
.wb-pin-chip__rm svg{width:12px;height:12px}

/* A folder is the Sites card too: in its frame, the last things changed in it. */
.wb-drive .wb-folder-grid{margin-top:16px;grid-template-columns:repeat(auto-fill,minmax(min(calc(50% - 9px),15rem),1fr))}
.wb-folder-card[data-drop-target=over],.wb-crumbs li[data-drop-target=over]{outline:2px solid var(--wb-accent);outline-offset:4px;border-radius:8px}
.wb-folder-card .wb-site-card__text{padding-right:34px}
.wb-folder-card__thumb:not([data-count="0"]){gap:6px;padding:6px;place-items:stretch}
.wb-folder-card__thumb:is([data-count="2"],[data-count="3"],[data-count="4"]){grid-template-columns:repeat(2,minmax(0,1fr))}
.wb-folder-card__thumb:is([data-count="3"],[data-count="4"]){grid-template-rows:repeat(2,minmax(0,1fr))}
.wb-folder-card__thumb[data-count="3"]>:first-child{grid-row:span 2}
.wb-folder-card__thumb .wb-drive-card__thumb{width:100%;height:100%;min-height:0;aspect-ratio:auto;border-radius:4px}
.wb-folder-card__thumb .wb-drive-card__glyph svg{width:18px;height:18px}
.wb-folder-card__thumb .wb-drive-card__thumb[data-cover]>.bk-cover{height:calc(100% - 6px)}

.wb-drive-row__main{display:flex;align-items:center;gap:12px;min-width:0}
.wb-drive-row__picture{flex:none;width:64px}
.wb-drive .wb-drive-row__picture .wb-site-thumb{border-radius:5px}
.wb-drive-row__picture .wb-drive-card__glyph svg{width:16px;height:16px}
.wb-drive-row__picture .wb-drive-card__thumb[data-cover]{border:0;background:none}
.wb-drive-row__picture .wb-drive-card__thumb[data-cover]>.bk-cover{height:100%}
.wb-drive-row__text{min-width:0;flex:1}


.wb-file-edit__area{display:block;width:100%;min-height:22rem;padding:12px 14px;border:1px solid var(--wb-line-strong);border-radius:4px;background:var(--wb-surface);color:var(--wb-ink);font:400 14px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;resize:vertical;tab-size:2}
.wb-file-code{margin:0;padding:0;font:400 13.5px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;overflow:auto;white-space:pre;tab-size:2}
.wb-csv-wrap{overflow:auto}
.wb-csv{width:100%;border-collapse:collapse;font:400 15.5px/1.45 var(--wb-label);font-variant-numeric:lining-nums tabular-nums}
.wb-csv th,.wb-csv td{padding:9px 24px 9px 0;border-bottom:1px solid var(--wb-line);text-align:left;vertical-align:top}
.wb-csv th{background:var(--wb-surface);font-weight:600;color:var(--wb-ink);position:sticky;top:0}
.wb-file-image{margin:0;display:flex;justify-content:center}
.wb-file-image__img{max-width:100%;max-height:70vh;object-fit:contain;border-radius:2px}
.wb-file-pdf__frame{width:100%;height:72vh;min-height:26rem;border:0;border-radius:4px;background:var(--wb-surface)}

/* ---- Sites (site-grid.mjs, site-view.mjs): HTML files shown as the pages they are ---- */
.wb-site-grid{--wb-site-motion:var(--motion-base,180ms) var(--motion-ease,cubic-bezier(.22,1,.36,1));display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr));gap:22px 18px;margin:18px 0 0;padding:0;list-style:none}
.wb-site-card{position:relative;min-width:0}
.wb-site-card__open{display:flex;flex-direction:column;gap:10px;width:100%;padding:0;border:0;background:none;color:inherit;text-align:left;cursor:pointer}
.wb-site-card__open:focus-visible{outline-offset:4px;border-radius:calc(8px * var(--pm-corner-k,1))}
.wb-site-thumb{position:relative;display:grid;place-items:center;width:100%;aspect-ratio:16/10;overflow:hidden;border:1px solid var(--wb-line);border-radius:calc(8px * var(--pm-corner-k,1));background:var(--wb-wash)}
.wb-site-card__open:hover .wb-site-thumb{border-color:var(--wb-line-strong)}
.wb-site-thumb__glyph{display:inline-grid;color:var(--wb-dim)}
.wb-site-thumb__glyph svg{width:28px;height:28px}
.wb-site-thumb__frame{position:absolute;left:0;top:0;width:1280px;height:800px;border:0;background:#fff;color-scheme:light;transform:scale(var(--wb-thumb-scale,.2));transform-origin:0 0;pointer-events:none;opacity:0}
.wb-site-thumb[data-loaded] .wb-site-thumb__frame{opacity:1}
.wb-kept{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:0 0;pointer-events:none}
.wb-site-card__text{display:flex;flex-direction:column;gap:3px;min-width:0;padding:0 72px 0 2px}
.wb-site-card__title{font:400 17px/1.3 var(--wb-label);color:var(--wb-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wb-site-card__meta{font:400 13px/1.35 var(--wb-label);color:var(--wb-dim);font-variant-numeric:lining-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wb-site-card__tools{position:absolute;right:-6px;bottom:3px;display:flex;align-items:center;gap:2px}
.wb-site{--wb-site-motion:var(--motion-base,180ms) var(--motion-ease,cubic-bezier(.22,1,.36,1));display:flex;flex-direction:column;height:100%;min-height:0;background:var(--wb-surface)}
.wb-site__bar{flex:none;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:12px;height:40px;padding:0 8px 0 4px;border-bottom:1px solid var(--wb-line)}
.wb-site__lead{display:flex;align-items:center;gap:4px;min-width:0}
.wb-site__heading{display:flex;min-width:0;margin:0;font:inherit}
.wb-site__title{min-width:0;max-width:100%;margin:0;padding:4px 7px;border:0;border-radius:calc(6px * var(--pm-corner-k,1));background:none;font:400 16px/1.25 var(--wb-label);color:var(--wb-ink);text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button.wb-site__title{cursor:text}
button.wb-site__title:hover{background:var(--wb-hover)}
.wb-site__title--field{width:min(24rem,100%);height:28px;border:1px solid var(--wb-line-strong);outline:0}
.wb .wb-site .wb-site__title--field{font-family:var(--wb-label)!important}
.wb-site__title--field:focus-visible{border-color:var(--wb-accent)}
.wb-site__meta{flex:none;padding-left:4px;font:400 13px/1 var(--wb-label);color:var(--wb-dim);font-variant-numeric:lining-nums;white-space:nowrap}
.wb-site__newer{flex:none;margin-left:10px;font-size:13.5px;white-space:nowrap}
.wb-site__mid{display:flex;align-items:center;gap:10px}
.wb-site__bar .bk-icon:not(:hover,:focus-visible,[aria-pressed=true],[data-way-out]){color:color-mix(in srgb,var(--wb-ink) 80%,transparent)}
.wb-site__acts{display:flex;align-items:center;justify-content:flex-end;gap:2px;min-width:0}
.wb-site__save{margin:0 6px 0 2px;padding:0 13px;height:26px;font-size:13.5px}
.wb-site__draft{flex:none;padding-left:4px;font:400 14px/1 var(--wb-label);color:var(--wb-soft);white-space:nowrap}
.wb-site__offer{flex:none;margin-left:6px;font-size:13.5px;white-space:nowrap}
.wb-site .bk-icon[data-site-before]{touch-action:none;user-select:none;-webkit-user-select:none}
.wb-site__discard{margin-right:10px;font-size:13.5px}
.wb-site__edit{margin-right:8px;font-size:13.5px;line-height:18px;white-space:nowrap}
@container (max-width:1040px){.wb-site__edit-who,.wb-site__acts:has([data-site-point],[data-site-before]) .wb-site__act--download{display:none}}
@container (max-width:760px){.wb-site__acts:has(.wb-site__edit) :is(.wb-site__act--download,.wb-site__act--chat,.wb-site__act--tab){display:none}.wb-site__edit{margin-right:2px;padding-inline:9px}}
.wb-seg{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid var(--wb-line);border-radius:calc(8px * var(--pm-corner-k,1))}
.wb-seg__opt{height:24px;padding:0 10px;border:0;border-radius:calc(6px * var(--pm-corner-k,1));background:none;font:400 13.5px/1 var(--wb-label);color:var(--wb-dim);white-space:nowrap;cursor:pointer}
.wb-seg__opt:hover{color:var(--wb-ink)}
.wb-seg__opt[aria-pressed=true]{background:color-mix(in srgb,var(--wb-ink) 11%,transparent);color:var(--wb-ink)}
.wb-seg__opt:focus-visible{outline-offset:0;border-radius:calc(6px * var(--pm-corner-k,1))}
.wb-site__strip{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:4px 18px;min-height:32px;margin:0;padding:5px 14px;border-bottom:1px solid var(--wb-line);background:var(--wb-wash);font:400 14px/1.35 var(--wb-label);color:var(--wb-soft)}
.wb-site__strip .wb-btn{font-size:14px}
.wb-site__strip-text{min-width:0}
.wb-site__live{flex:none;display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px 32px;padding:14px 16px 14px 18px;border-bottom:1px solid var(--wb-line);font:400 14.5px/1.45 var(--wb-label);color:var(--wb-soft)}
.wb-site__live-text{flex:1 1 26rem;min-width:0;max-width:46rem}
.wb-site__live-head{margin:0;font-size:17px;color:var(--wb-ink)}
.wb-site__live-list{margin:6px 0 8px;padding:0;list-style:none}
.wb-site__live-list li{margin:3px 0;overflow-wrap:anywhere}
.wb-site__live-list b{font-weight:600;color:var(--wb-ink)}
.wb-site__live-note{margin:0;font-size:13px;color:var(--wb-dim)}
.wb-site__live-acts{display:flex;align-items:center;gap:14px}
.wb-site__address{overflow-wrap:anywhere;max-height:9rem;overflow:auto;user-select:text}
.wb-site__body{position:relative;display:flex;flex:1;min-height:0}
.wb-site__stage{display:flex;justify-content:center;flex:1;min-width:0;min-height:0;overflow:auto;background:var(--wb-surface)}
.wb-site__stage[data-stage=view]{position:relative}
.wb-site__layer{position:absolute;inset:0;display:flex;justify-content:center;overflow:auto;background:var(--wb-surface);opacity:0;pointer-events:none}
.wb-site__layer[data-seen]{opacity:1;pointer-events:auto}
.wb-site__frame{display:block;flex:none;width:100%;max-width:none;height:100%;border:0;background:#fff;color-scheme:light}
:is(.wb-site__stage,.wb-site__layer):not([data-viewport=full])>.wb-site__frame{box-shadow:0 0 0 1px var(--wb-line)}
.wb-site__split{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);flex:1;min-width:0;min-height:0}
.wb-site__code{display:block;width:100%;height:100%;margin:0;padding:14px 16px 3rem;border:0;border-right:1px solid var(--wb-line);background:none;color:var(--wb-ink);font:400 13px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;resize:none;tab-size:2;caret-color:var(--wb-ink)}
.wb .wb-site .wb-site__code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace!important;border-radius:0!important;background:none!important;box-shadow:none!important}
.wb .wb-site .wb-site__code:focus-visible{outline:0;box-shadow:inset 2px 0 0 color-mix(in srgb,var(--wb-accent) 60%,transparent)!important}
.wb-site__hist{flex:none;width:300px;min-height:0;overflow:auto;padding:8px 10px 16px;border-left:1px solid var(--wb-line);background:var(--wb-surface)}
.wb-site__hist-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 -4px 6px 8px}
.wb-site__hist-title{margin:0;font:400 1.15rem/1.2 var(--wb-label)}
.wb-site__hist-list{margin:0;padding:0;list-style:none}
.wb-site__hist-row{display:flex;flex-direction:column;gap:3px;width:100%;padding:8px;border:0;border-radius:calc(6px * var(--pm-corner-k,1));background:none;text-align:left;cursor:pointer}
.wb-site__hist-row:hover{background:var(--wb-hover)}
.wb-site__hist-row[aria-current=true]{background:color-mix(in srgb,var(--wb-ink) 10%,transparent)}
.wb-site__hist-row:focus-visible{outline-offset:-2px}
.wb-site__hist-ver{display:flex;align-items:baseline;gap:10px;font:400 15.5px/1.3 var(--wb-label);color:var(--wb-ink)}
.wb-site__hist-tag{font-size:12.5px;color:var(--wb-dim)}
.wb-site__hist-meta{font:400 13px/1.4 var(--wb-label);color:var(--wb-dim);font-variant-numeric:lining-nums}
.wb-site__hist-empty{margin:8px;font:400 14px/1.4 var(--wb-label);color:var(--wb-dim)}
/* Point: the outline over the part under the pointer, and the box that says what should change. Over the frame, taking no press. */
.wb-point{position:absolute;inset:0;z-index:3;overflow:hidden;pointer-events:none}
.wb-point__box{position:absolute;box-sizing:border-box;border:1.5px solid #fff;border-radius:3px;outline:1.5px solid rgb(0 0 0 / 70%)}
.wb-point[data-point=on] .wb-point__box{border-style:dashed}
.wb-point__card,.wb-point__hint{pointer-events:auto;border:1px solid var(--wb-line-strong);border-radius:calc(9px * var(--pm-corner-k,1));background:var(--wb-base,var(--wb-surface));color:var(--wb-ink);box-shadow:0 12px 32px rgb(0 0 0 / 45%)}
.wb-point__card{position:absolute;box-sizing:border-box;width:min(21rem,calc(100% - 20px));padding:6px 6px 8px 12px}
.wb-point__name{display:flex;align-items:center;gap:2px;margin:0;font:400 13px/1.35 var(--wb-label);color:var(--wb-dim)}
.wb-point__name>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wb-point__row{display:flex;align-items:flex-end;gap:4px}
.wb .wb-point .wb-point__field{flex:1;min-width:0;max-height:8rem;padding:4px 0;border:0;border-radius:0!important;outline:0;background:none!important;box-shadow:none!important;color:var(--wb-ink);font:400 16px/1.4 var(--wb-read);resize:none;field-sizing:content}
.wb-point__field::placeholder{color:var(--wb-dim)}
.wb-point__hint{position:absolute;left:50%;bottom:14px;translate:-50% 0;margin:0;padding:6px 13px;font:400 14px/1.35 var(--wb-label);white-space:nowrap;pointer-events:none}
.wb-site__state{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:center;gap:6px 16px;margin:auto;padding:2rem;font:400 17px/1.45 var(--wb-label);color:var(--wb-dim);text-align:center}
@media(prefers-reduced-motion:no-preference){
  .wb-site-thumb__frame{transition:opacity var(--wb-site-motion)}
  .wb-site-thumb{transition:border-color var(--motion-fast,120ms) var(--motion-ease,cubic-bezier(.22,1,.36,1))}
  .wb-seg__opt,button.wb-site__title,.wb-site__hist-row{transition:background-color var(--motion-fast,120ms) var(--motion-ease,cubic-bezier(.22,1,.36,1)),color var(--motion-fast,120ms) var(--motion-ease,cubic-bezier(.22,1,.36,1))}
  .wb-site__frame{transition:width var(--wb-site-motion)}
  .wb-site__hist{animation:wb-site-in var(--wb-site-motion) both}
}
@keyframes wb-site-in{from{opacity:0;transform:translateX(10px)}}
@container(min-width:1180.01px){.wb-site__stale{display:none}}
@container(max-width:1180px){.wb-site__meta:has([data-site-refreshed=bad]),.wb-site__newer{display:none}}
@container(max-width:980px){.wb-site__meta{display:none}}
@container(max-width:760px){
  .wb-site__split{grid-template-columns:minmax(0,1fr)}
  .wb-site__split .wb-site__stage{display:none}
  .wb-site__code{border-right:0}
  .wb-site__hist{position:absolute;inset:0 0 0 auto;width:min(300px,100%);z-index:2;box-shadow:-12px 0 30px -20px rgb(0 0 0 / 50%)}
}
@container(max-width:640px){
  .wb-site__mid [data-site-width]{display:none}
  .wb-site__bar{gap:6px}
}
/* Beside a chat there is room for neither equal sides nor every tool: only the title gives way, and nothing overlaps. */
@container(max-width:760px){.wb-site__bar{grid-template-columns:minmax(0,1fr) auto auto}}
@container(max-width:420px){.wb-site__acts [data-site-reload]{display:none}}

@media(prefers-reduced-motion:no-preference){.bk-icon,.wb-btn--go{transition:background-color .15s ease,opacity .15s ease,color .15s ease}}
@container(max-width:560px){
  .wb__tools{margin-inline-start:0;width:100%}
  .wb__find{flex:1;width:auto}
  .wb-row{grid-template-columns:minmax(0,1fr) auto}
  .wb-row__main{grid-column:1}
  .wb-row__meta{grid-column:1;grid-row:2;text-align:left;white-space:normal}
  .wb-row__tools{grid-column:2;grid-row:1 / span 2}
  .wb-drive .wb-drive-row{position:relative;min-height:60px;padding-left:76px;align-content:center}
  .wb-drive .wb-drive-row .wb-row__meta{padding:0}
  .wb-drive .wb-drive-row__picture{position:absolute;left:0;top:10px}
  .wb-md{font-size:17px}
  .wb-dialog{padding:18px 16px 16px}
}
`+booksCss+bookcaseCss+videoCss;

// One shared element for every open view; see head-style.mjs.
export const retainStyle = headStyle(css);
