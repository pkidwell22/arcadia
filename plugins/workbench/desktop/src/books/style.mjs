// The books UI: the Books tab, the reader and its drawers. Book text is set in the reading face named by family
// only (no font is embedded, and a book's own fonts and CSS are never used). Nothing is italic unless the reader
// turns on "Show the author's italics", and then only emphasis in the book's text. The text sits directly on the
// page background: no card, panel or fill behind it; drawers keep the page background with a hairline edge.
export const booksCss = `
.wb{--bk-face:Michelangelus,"Iowan Old Style",Georgia,serif}
/* Icon controls, shared by all of Spaces: muted at rest (a mix of the ink, since a theme may set its muted text
   colour to the ink itself), full ink on hover, focus, open or pressed; no box or pill. */
.bk-icon{display:inline-grid;place-items:center;flex:none;width:32px;height:32px;padding:0;border:0;border-radius:calc(6px * var(--pm-corner-k,1));background:none;color:var(--wb-idle,var(--wb-dim));cursor:pointer}
.bk-icon svg{width:18px;height:18px}
.bk-icon:hover,.bk-icon:focus-visible,.bk-icon[aria-expanded=true],.bk-icon[aria-pressed=true]{color:var(--wb-ink)}
.bk-icon[data-way-out]{color:var(--wb-ink)}
.bk-icon[data-way-out] path{stroke-width:1.9}
.bk-icon:disabled{opacity:.4;cursor:default;color:var(--wb-idle,var(--wb-dim))}
:where(.wb) .bk-icon:focus-visible{outline:2px solid var(--wb-accent);outline-offset:0;border-radius:calc(6px * var(--pm-corner-k,1))}
.bk-act{display:inline-flex;align-items:center;gap:7px;min-height:32px;padding:0;border:0;background:none;color:var(--wb-ink);font:400 16px/1.3 var(--wb-label);cursor:pointer}
.bk-act svg{width:18px;height:18px;color:var(--wb-idle,var(--wb-dim))}
.bk-act:hover svg,.bk-act:focus-visible svg{color:var(--wb-ink)}
.bk-act:disabled{color:var(--wb-dim);cursor:default}

/* Books tab */
.bk-books .wb-sec__act{align-self:center}
.bk-books[data-drop=over]{outline:1px dashed var(--wb-line-strong);outline-offset:10px;border-radius:calc(6px * var(--pm-corner-k,1))}
.bk-grid{list-style:none;margin:22px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,10.25rem),1fr));gap:34px clamp(18px,2.4cqw,30px)}
.bk-card{min-width:0;display:flex;flex-direction:column;gap:9px}
.bk-card__open{display:flex;flex-direction:column;gap:11px;min-width:0;padding:0;border:0;background:none;color:inherit;text-align:start;cursor:pointer}
.bk-card__open:hover .bk-card__title{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}
:where(.wb) .bk-card__open:focus-visible{outline-offset:5px}
.bk-cover{position:relative;display:block;width:100%;aspect-ratio:2 / 3;overflow:hidden;border-radius:calc(3px * var(--pm-corner-k,1));background:color-mix(in srgb,var(--wb-ink) 7%,transparent);box-shadow:inset 0 0 0 1px var(--wb-line)}
.bk-cover img{display:block;width:100%;height:100%;object-fit:cover}
.bk-cover--type{display:flex;flex-direction:column;align-items:flex-start;gap:.7em;padding:17% 11% 10%;background:color-mix(in srgb,var(--wb-ink) 9%,transparent)}
.bk-cover__title{font:700 clamp(1.05rem,.85rem + .7cqw,1.3rem)/1.16 var(--bk-face);color:var(--wb-ink);overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:6;-webkit-box-orient:vertical;overflow:hidden}
.bk-cover__author{font:400 .92rem/1.3 var(--bk-face);color:var(--wb-soft);overflow-wrap:anywhere}
.bk-card__title{font:400 17.5px/1.25 var(--wb-label);overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.bk-card__foot{display:flex;align-items:flex-start;gap:4px;margin-top:-4px}
.bk-card__meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;font:400 13.5px/1.35 var(--wb-label);color:var(--wb-dim)}
.bk-card__author{color:var(--wb-soft);overflow-wrap:anywhere}
.bk-card__foot .wb-menu{margin:-6px -8px 0 0}
.bk-empty{align-items:center}
.bk-import{display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px 14px;margin:14px 0 0;max-width:46rem;font:400 16px/1.45 var(--wb-label)}
.bk-import__text{flex:1 1 20rem;margin:0;padding-top:4px}
.bk-import[data-import=refused] .bk-import__text{color:var(--wb-ink)}
.bk-import__name{color:var(--wb-soft)}
.bk-progress{flex:1 0 100%;height:1px;background:var(--wb-line);position:relative;overflow:hidden}
.bk-progress::after{content:"";position:absolute;inset:0 auto 0 0;width:30%;background:var(--wb-accent)}
@media(prefers-reduced-motion:no-preference){.bk-progress::after{animation:bk-slide 1.4s ease-in-out infinite}}
@keyframes bk-slide{from{transform:translateX(-100%)}to{transform:translateX(340%)}}
.bk-confirm{grid-template-columns:minmax(0,1fr) auto}
.bk-confirm__text{margin:0;font:400 16px/1.45 var(--wb-label)}
.bk-confirm__text strong{font-weight:700}
.bk-confirm__acts{display:flex;gap:18px}

/* The reader */
.bk{background:var(--wb-surface)}
.bk-reader{position:relative;height:100%}
.bk-reader>.wb-sr{top:0;left:0}
.bk__scroll{height:100%;overflow:auto;scroll-padding-top:6.5rem;overscroll-behavior:contain}
.bk-page{padding:0 clamp(16px,4cqw,40px)}
.bk-head{position:sticky;top:0;z-index:10;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:2px 12px;padding:14px clamp(10px,3cqw,30px) 12px;background:var(--wb-paper);border-bottom:1px solid transparent}
.bk-head[data-scrolled]{border-bottom-color:var(--wb-line)}
.bk-head--bare{position:static;background:none}
.bk-head__text{min-width:0}
.bk-head__title{margin:0;font:400 clamp(1.15rem,1rem + .5cqw,1.4rem)/1.2 var(--wb-label);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-head__title:focus{outline:0}
.bk-head__meta{margin:3px 0 0;font:400 14px/1.35 var(--wb-label);font-variant-numeric:lining-nums;color:var(--wb-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-head__acts{display:flex;align-items:center;gap:6px}
.bk-note-line{max-width:40rem;margin:6px auto 0;padding:0 clamp(16px,4cqw,40px);font:400 15px/1.45 var(--wb-label);color:var(--wb-dim);text-align:center}
.bk-state{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 16px;max-width:36rem;margin:clamp(2rem,7cqw,4rem) auto;font:400 18px/1.5 var(--wb-label);color:var(--wb-dim)}
.bk-text .bk-state{font-size:17px;margin:2rem 0}

.bk-text{max-width:var(--bk-measure,27em);margin:0 auto;padding:clamp(1.75rem,5cqw,3.5rem) 0 1.5rem;font:400 var(--bk-size,19px)/1.6 var(--bk-face);color:var(--wb-ink);font-kerning:normal;font-variant-numeric:oldstyle-nums proportional-nums;text-rendering:optimizeLegibility;hanging-punctuation:first allow-end;overflow-wrap:break-word}
.bk-text:focus{outline:0}
/* The app turns text selection off for its whole window (body{user-select:none}); a book's text must be selectable. */
.bk-text,.bk-text .bk-hlcard__text{-webkit-user-select:text;user-select:text}
.bk-text .bk-p{margin:0;hyphens:auto;-webkit-hyphens:auto}
.bk-text .bk-p+.bk-p{text-indent:1.4em}
.bk-text .bk-allem{margin-inline-start:1.6em}
.bk-text .bk-h{margin:2.1em 0 .85em;font-family:var(--bk-face);line-height:1.2;text-wrap:balance;hyphens:manual}
.bk-text .bk-part:first-child>.bk-h:first-child{margin-top:.3em}
.bk-text .bk-h1{font-size:1.72em;font-weight:400;letter-spacing:-.005em}
.bk-text .bk-h2{font-size:1.36em;font-weight:400}
.bk-text .bk-h3{font-size:1.12em;font-weight:700}
.bk-text .bk-h4{font-size:1em;font-weight:700}
.bk-text .bk-h5,.bk-text .bk-h6{font-size:.94em;font-weight:400;font-variant-caps:small-caps;letter-spacing:.06em}
.bk-text .bk-h+.bk-h{margin-top:-.35em}
/* A heading that is only a number (a Bible's chapters, numbered chapters): a quiet, modest label. */
.bk-text .bk-h.bk-h--num{margin:1.5em 0 .45em;font-size:1.18em;font-weight:700;font-variant-numeric:lining-nums;letter-spacing:.02em}
.bk-text .bk-op+.bk-h--num{margin-top:.2em}
/* What the book's own CSS and contents say (CONTRACT.md 7.3, the fx hints), in the reader's type: never the
   book's colours, fonts or sizes. A chapter's title that opens it or a new page: larger, with room above. */
.bk-text .bk-h.bk-op{margin-top:2.4em;margin-bottom:1em;font-size:2.05em;line-height:1.12;font-weight:400;letter-spacing:-.01em}
.bk-text .bk-h2.bk-op{font-size:1.62em}
.bk-text .bk-h3.bk-op{font-size:1.3em}
.bk-text .bk-op+.bk-h{margin-top:0}
.bk-text .bk-hs{-webkit-user-select:none;user-select:none}
/* Paragraph indents where the book sets them; else the reader's convention (above). Steps of 1.25em. */
.bk-text{--bk-step:1.25em}
.bk-text .bk-p.bk-fi{text-indent:1.4em}
.bk-text .bk-p.bk-ni{text-indent:0}
.bk-text .bk-in1{--bk-lvl:1}.bk-text .bk-in2{--bk-lvl:2}.bk-text .bk-in3{--bk-lvl:3}
.bk-text .bk-p:is(.bk-in1,.bk-in2,.bk-in3){padding-inline-start:calc(var(--bk-lvl) * var(--bk-step))}
/* A line of verse: its first line at its step, wrapped lines one step further; never hyphenated. */
.bk-text .bk-p.bk-hang{padding-inline-start:calc((var(--bk-lvl,0) + 1) * var(--bk-step));text-indent:calc(-1 * var(--bk-step));hyphens:manual;-webkit-hyphens:manual}
.bk-text .bk-b{font-weight:700}
.bk-text .bk-sm{font-size:.86em}
.bk-text .bk-p.bk-sm{line-height:1.5}
.bk-text .bk-sc{font-variant-caps:small-caps;letter-spacing:.03em;font-variant-numeric:lining-nums}
.bk-text .bk-sca{font-variant-caps:all-small-caps;letter-spacing:.04em;font-variant-numeric:lining-nums}
.bk-text .bk-p.bk-gap{margin-bottom:.6em}
.bk-text .bk-flsc::first-line{font-variant-caps:small-caps;letter-spacing:.03em}
/* The author's italic (a class the book's CSS sets in italic, such as words a translator added): upright unless
   "Show the author's italics" is on; never bold, since it is the book's look, not marked emphasis. */
.bk-text .bk-it{font-style:normal}
.bk-text.bk--italics .bk-it{font-style:italic}
.bk-text.bk--italics .bk-it .bk-it,.bk-text.bk--italics .bk-it .bk-em{font-style:normal}
.bk-text .bk-sb{margin-top:1.1em}
.bk-text .bk-sa{margin-bottom:1.1em}
.bk-text .bk-h.bk-sb{margin-top:2.6em}
/* Verse and line numbers, note markers: small, raised, a little quieter than the text, upright, with the word after. */
.bk-text .bk-rs{font-size:.6em;line-height:0;vertical-align:.62em;padding-inline-end:.12em;font-style:normal;font-weight:400;font-variant-numeric:lining-nums;letter-spacing:.01em;color:var(--wb-soft);white-space:nowrap;text-indent:0}
.bk-text .bk-b .bk-rs,.bk-text .bk-h .bk-rs{font-weight:400}
/* A drop label (a chapter number at the start of its first paragraph) and a drop cap. */
.bk-text .bk-drop{float:inline-start;margin:.02em .14em 0 0;font-size:2.6em;line-height:.86;font-weight:400;font-style:normal;font-variant-numeric:lining-nums;text-indent:0}
.bk-text .bk-p.bk-drop{margin-top:.08em;font-size:2.3em;line-height:.95}
.bk-text .bk-dc::first-letter{float:inline-start;margin:.06em .1em 0 0;font-size:3.1em;line-height:.8;font-weight:400}
@supports (initial-letter:2){.bk-text .bk-dc::first-letter{float:none;margin:0 .1em 0 0;font-size:inherit;line-height:inherit;initial-letter:2}}
.bk-text .bk-dc,.bk-text .bk-drop+.bk-p,.bk-text .bk-p:has(>.bk-drop:first-child){text-indent:0}
/* The scrolling column: a section the book starts on a new page gets room above it instead. */
.bk-reader:not([data-layout=pages]) .bk-text .bk-pb{margin-top:3.2em}
/* Emphasis is upright and bold; a paragraph emphasised throughout is upright, regular and indented. */
.bk-text .bk-em{font-style:normal;font-weight:700}
.bk-text strong{font-weight:700}
.bk-text .bk-allem .bk-em{font-weight:inherit}
.bk-text .bk-allem .bk-em .bk-em{font-weight:700}
/* "Show the author's italics": emphasis in the book's text in the reading face's own italic. */
.bk-text.bk--italics .bk-em{font-style:italic;font-weight:inherit}
.bk-text.bk--italics .bk-em .bk-em{font-style:normal}
.bk-text.bk--italics .bk-allem{margin-inline-start:0}
.bk-text sup,.bk-text sub{font-size:.7em;line-height:0}
.bk-text .bk-code,.bk-text .bk-pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.bk-text .bk-code{font-size:.84em}
.bk-text .bk-pre{margin:1em 0;font-size:.8em;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
.bk-text .bk-quote{margin:1.1em 0 1.1em 1.6em;margin-inline:1.6em 0;padding:0}
.bk-text .bk-quote .bk-p{font-size:.95em}
.bk-text .bk-quote .bk-allem{margin-inline-start:0}
.bk-text .bk-list{margin:.8em 0;padding-inline-start:1.5em}
.bk-text ul.bk-list{list-style:disc}
.bk-text ol.bk-list{list-style:decimal}
.bk-text .bk-li{margin:.25em 0}
.bk-text .bk-li .bk-p+.bk-p,.bk-text .bk-table .bk-p+.bk-p,.bk-text .bk-figure .bk-p+.bk-p{text-indent:0;margin-top:.4em}
.bk-text .bk-hr{width:3.2em;margin:1.7em auto;border:0;border-top:1px solid var(--wb-line-strong)}
.bk-text .bk-figure{margin:1.6em 0;text-align:center}
.bk-text .bk-caption{margin-top:.55em;font-size:.84em;line-height:1.45;color:var(--wb-soft);text-align:center}
.bk-text .bk-caption .bk-p+.bk-p{text-indent:0}
.bk-text .bk-img{display:inline-block;max-width:100%;vertical-align:bottom;user-select:none;-webkit-user-select:none}
.bk-text .bk-img img{display:block;width:100%;max-width:100%;height:auto}
.bk-text .bk-img[data-state=loading]{background:color-mix(in srgb,var(--wb-ink) 5%,transparent)}
.bk-text .bk-img__wait{display:block;width:100%;height:100%;font:400 14px/1.4 var(--wb-label);color:var(--wb-dim)}
.bk-text .bk-table{margin:1.3em 0;max-width:100%;overflow-x:auto}
.bk-text .bk-table table{hyphens:manual;-webkit-hyphens:manual;border-collapse:collapse;font-size:.86em;line-height:1.45;font-variant-numeric:lining-nums tabular-nums}
.bk-text .bk-table :is(td,th){padding:.4em 1.1em .4em 0;border-bottom:1px solid var(--wb-line);text-align:start;vertical-align:top}
.bk-text .bk-table th{font-weight:700}
.bk-text .bk-table .bk-p{hyphens:manual;-webkit-hyphens:manual}
.bk-text .bk-table caption{caption-side:top;margin-bottom:.5em;font-size:.95em;color:var(--wb-soft);text-align:start}
.bk-text .bk-note{margin:1.3em 0;font-size:.86em;line-height:1.5;color:var(--wb-soft)}
.bk-text .bk-math{font-variant-numeric:lining-nums}
.bk-text .bk-link{color:inherit;text-decoration:underline;text-decoration-color:var(--wb-line-strong);text-decoration-thickness:1px;text-underline-offset:.2em;cursor:pointer}
.bk-text .bk-link:hover{text-decoration-color:currentColor}
.bk-text .bk-link--out{position:relative}
.bk-text .bk-link--out:is(:hover,:focus-visible)::after{content:attr(data-url);position:absolute;inset-inline-start:0;top:calc(100% + 5px);z-index:4;max-width:min(30rem,78vw);padding:3px 8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-indent:0;font:400 12.5px/1.45 var(--wb-label);font-weight:400;font-style:normal;color:var(--wb-ink);background:var(--wb-paper);border:1px solid var(--wb-line-strong);border-radius:calc(4px * var(--pm-corner-k,1));pointer-events:none}
.bk-text .bk-nref{display:inline;margin:0;padding:0 .08em 0 .04em;border:0;border-radius:2px;background:none;color:var(--wb-accent);font:inherit;font-weight:700;line-height:1;text-indent:0;cursor:pointer;user-select:none;-webkit-user-select:none}
.bk-text .bk-nref sup{font-size:.66em;line-height:0;font-variant-numeric:lining-nums}
.bk-text .bk-nref:disabled{color:var(--wb-dim);cursor:default}
.bk-text .bk-nref[aria-expanded=true]{text-decoration:underline;text-underline-offset:.15em}
.bk-text .bk-noteopen{position:relative;margin:.55em 0 .9em;padding:.15em 2.6em .2em 1em;border-inline-start:2px solid var(--wb-accent);font-size:.86em;line-height:1.5;text-indent:0;color:var(--wb-soft)}
.bk-text .bk-noteopen:focus{outline:0}
.bk-text .bk-noteopen .bk-p+.bk-p{text-indent:0;margin-top:.4em}
.bk-noteopen__x{position:absolute;top:-4px;inset-inline-end:-6px}
.bk-sentinel{height:1px}
.bk-foot{display:flex;justify-content:space-between;align-items:center;gap:16px;max-width:var(--bk-measure,27em);margin:1.5rem auto 5rem;padding-top:1.1rem;border-top:1px solid var(--wb-line);font:400 15px/1.35 var(--wb-label);font-size:max(15px,calc(var(--bk-size,19px) * .8))}
.bk-step{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:48%;min-height:32px;padding:0;border:0;background:none;color:var(--wb-dim);cursor:pointer;text-align:start;font:inherit}
.bk-step span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-step svg{flex:none;width:18px;height:18px}
.bk-step:hover,.bk-step:focus-visible{color:var(--wb-ink)}
.bk-foot[dir=rtl] .bk-step svg{transform:scaleX(-1)}
.bk-foot__end{color:var(--wb-dim)}

.bk-drawer{position:absolute;z-index:20;top:0;bottom:0;border-top:1px solid var(--wb-line);inset-inline-end:0;display:flex;flex-direction:column;width:min(23rem,100%);background:var(--wb-paper);border-inline-start:1px solid var(--wb-line)}
/* Wide enough: the text moves aside for the drawer instead of going under it. */
@container(min-width:880px){.bk-reader[data-drawer]:not([data-drawer=ask]) .bk-page{padding-inline-end:calc(min(23rem,100%) + 16px)}}
/* Pages (the default layout): the header, then the pages filling the rest of the view, then a quiet line under them.
   The text is the same DOM as the scrolling column, laid out in CSS columns of a fixed height (paging.mjs sets the
   sizes and the sideways move); nothing scrolls. No paper, border or shadow: text on the page background. */
.bk-reader[data-layout=pages] .bk__scroll{display:flex;flex-direction:column;overflow:hidden;overscroll-behavior:none}
.bk-reader[data-layout=pages] .bk-head{position:relative;flex:none}
.bk-reader[data-layout=pages] .bk-note-line{flex:none}
.bk-page.bk-page--pages{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;padding:0}
.bk-pages{position:relative;flex:1 1 auto;min-height:0}
.bk-clip{position:absolute;overflow:hidden;contain:layout style paint}
.bk-pages .bk-text{position:absolute;top:0;max-width:none;margin:0;padding:0;column-fill:auto;overflow:visible}
.bk-pages .bk-text>.bk-state{margin:0 0 1em}
.bk-pages .bk-text .bk-part:first-child>.bk-h:first-child{margin-top:0}
/* Where a page may end: never right after a heading, never inside a picture, a figure, a note or a card; at least two
   lines of a paragraph on either side of a page end. */
.bk-pages .bk-text .bk-h{break-after:avoid;break-inside:avoid}
/* A new page where the book's contents (or its CSS) starts a section, unless "Start sections on a new page" is off;
   an opener sits a little way down its page. */
.bk-pages .bk-text:not(.bk--runon) .bk-pb{break-before:column}
.bk-pages .bk-text .bk-h.bk-op{padding-top:calc(var(--bk-col-h,600px) * .08)}
.bk-pages .bk-text .bk-part:first-child>.bk-h.bk-op:first-child{margin-top:0}
.bk-pages .bk-text :is(.bk-p,.bk-pre){orphans:2;widows:2}
.bk-pages .bk-text :is(.bk-figure,.bk-hlcard,.bk-noteopen,.bk-hr,.bk-caption){break-inside:avoid}
.bk-pages .bk-text .bk-img{max-height:calc(var(--bk-col-h,600px) - 3em)}
.bk-pages .bk-text .bk-img img{width:auto;max-width:100%;max-height:calc(var(--bk-col-h,600px) - 3em);margin-inline:auto;object-fit:contain}
.bk-pages .bk-text .bk-figure .bk-img img{max-height:calc(var(--bk-col-h,600px) - 6em)}
/* A table breaks between its rows (a scrolling box could not break across pages); its cells wrap inside the page. */
.bk-pages .bk-text .bk-table{overflow:visible}
.bk-pages .bk-text .bk-table table{width:100%}
.bk-pages .bk-text .bk-table :is(td,th){overflow-wrap:break-word}
.bk-pages .bk-sentinel{height:0}
/* Turning: a chevron at each outer edge of the spread, seen on hover over the pages or on focus. */
.bk-turn.bk-icon{position:absolute;top:50%;width:36px;height:44px;margin-top:-22px;opacity:0;transition:opacity .15s}
.bk-turn svg{width:20px;height:20px}
.bk-pages:hover .bk-turn:not(:disabled),.bk-turn:focus-visible{opacity:1}
.bk-turn:disabled{visibility:hidden}
@media(prefers-reduced-motion:reduce){.bk-turn.bk-icon{transition:none}}
.bk-pagefoot{display:flex;justify-content:space-between;align-items:baseline;gap:18px;flex:none;box-sizing:border-box;min-height:40px;padding:6px 0 16px;font:400 13.5px/1.35 var(--wb-label);font-variant-numeric:lining-nums tabular-nums;color:var(--wb-dim)}
.bk-pagefoot__title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-pagefoot__where{flex:none;white-space:nowrap}
/* Ask about a passage: a rail at the side, on the page background with a hairline edge. Where the text keeps its full
   measure beside it (a 27em column and its margins need about 600px), the text moves aside; narrower, the rail lies
   over the text (the passage it is about is quoted at the top of the rail). */
.bk-askside{border-top:0;border-inline-start-color:color-mix(in srgb,var(--wb-ink) 9%,transparent);width:min(25rem,100%);overflow:auto;overscroll-behavior:contain;padding:14px 18px 12px 22px;contain:layout style paint}
.bk-askside>.wb-ask{min-height:100%;background:none}
.bk-askside .wb-ask__dock{background:var(--wb-paper)}
@container(min-width:1000px){.bk-reader[data-drawer=ask] .bk-page{padding-inline-end:calc(min(25rem,100%) + 8px)}}
.bk-drawer__head{display:flex;align-items:center;gap:8px;padding:16px 14px 8px 24px}
.bk-drawer__title{flex:1;margin:0;font:400 1.3rem/1.2 var(--wb-label)}
.bk-drawer__title:focus{outline:0}
.bk-drawer__body{flex:1;min-height:0;overflow:auto;padding:4px 24px 28px}
.bk-toc{list-style:none;margin:0;padding:0}
.bk-toc .bk-toc{padding-inline-start:1.05em}
/* A level with sections under it has a fold chevron before it (turned down when open); entries line up either way. */
.bk-toc__row{display:flex;align-items:flex-start;gap:2px}
.bk-contents[data-nested] .bk-toc__row{margin-inline-start:-26px}
.bk-contents[data-nested] .bk-toc__row>:only-child{margin-inline-start:26px}
.bk-toc__fold.bk-icon{width:26px;height:30px;flex:none}
.bk-toc__fold svg{width:15px;height:15px;transition:transform .12s}
.bk-toc__fold[aria-expanded=true] svg{transform:rotate(90deg)}
[dir=rtl] .bk-toc__fold[aria-expanded=false] svg{transform:scaleX(-1)}
@media(prefers-reduced-motion:reduce){.bk-toc__fold svg{transition:none}}
.bk-contents[data-nested]{padding-inline-start:26px}
.bk-toc__item{display:block;width:100%;padding:6px 0;border:0;background:none;text-align:start;font:400 16px/1.35 var(--wb-label);color:var(--wb-soft);cursor:pointer;overflow-wrap:anywhere}
.bk-toc__item:hover{color:var(--wb-ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
.bk-toc__item[aria-current]{color:var(--wb-ink);font-weight:700}
.bk-toc.bk-toc--nums{display:flex;flex-wrap:wrap;gap:0 2px;margin:0 0 6px;padding-inline-start:calc(1.05em - 6px)}
.bk-toc--nums .bk-toc__item{width:auto;min-width:2.3em;padding:5px 6px;text-align:center;font-variant-numeric:lining-nums tabular-nums}
.bk-toc__item--plain{cursor:default;color:var(--wb-dim)}
.bk-toc__item--plain:hover{text-decoration:none;color:var(--wb-dim)}
.bk-set{margin:8px 0 24px}
.bk-set__label{margin:0 0 6px;font:400 14.5px/1.3 var(--wb-label);font-variant-caps:small-caps;letter-spacing:.05em;color:var(--wb-dim)}
.bk-set__row{display:flex;flex-wrap:wrap;gap:6px 22px}
.bk-choice{padding:4px 0;border:0;border-radius:0;background:none;font:400 16.5px/1.3 var(--wb-label);color:color-mix(in srgb,var(--wb-ink) 60%,transparent);cursor:pointer}
.bk-choice:hover{color:var(--wb-ink)}
.bk-choice[aria-pressed=true]{color:var(--wb-ink)}
.bk-check{display:flex;align-items:flex-start;gap:10px;font:400 16.5px/1.4 var(--wb-label);cursor:pointer}
.bk-check input{flex:none;width:17px;height:17px;margin:3px 0 0;accent-color:var(--wb-accent)}
.wb .bk-check :is(.bk-check__label,.bk-check__hint){font-weight:400;font-style:normal}
.bk-check__label{display:block;color:var(--wb-ink)}
.wb .bk-check .bk-check__hint{display:block;margin-top:3px;font-size:14px;color:var(--wb-dim)}
/* Reading progress on a card: a hairline track with the read part in the accent, and the words beside it. */
.bk-progressline{display:flex;align-items:center;gap:8px;margin:3px 0 1px;font-variant-numeric:lining-nums tabular-nums}
.bk-meter{position:relative;flex:1 1 auto;max-width:5.5rem;height:1px;background:var(--wb-line-strong)}
.bk-meter__fill{position:absolute;inset:-.5px auto -.5px 0;background:var(--wb-accent)}
.bk-progressline__text{flex:none;color:var(--wb-soft)}
.bk-progressline[data-progress="Not started"] .bk-meter{opacity:.6}

/* Search across Books: a group per book, its passages as plain rows. */
.bk-results{margin-top:22px}
.bk-results--compact{margin-top:clamp(1.75rem,4cqw,2.75rem)}
.bk-groups{list-style:none;margin:0;padding:0}
.bk-group{padding:16px 0 14px;border-bottom:1px solid var(--wb-line)}
.bk-group__head{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 14px}
.bk-group__title{padding:0;border:0;background:none;color:var(--wb-ink);font:700 18px/1.3 var(--wb-label);text-align:start;cursor:pointer;overflow-wrap:anywhere}
.bk-group__title:hover{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:4px}
.bk-group__meta{font:400 14.5px/1.35 var(--wb-label);color:var(--wb-dim)}
.bk-group__hits{list-style:none;margin:6px 0 0;padding:0}
.bk-group__hit{display:flex;flex-direction:column;gap:1px;width:100%;padding:7px 0;border:0;background:none;color:var(--wb-soft);text-align:start;cursor:pointer}
.bk-group__hit:hover .bk-snippet{color:var(--wb-ink)}
.bk-group__all{margin-top:4px}
.bk-results__more{margin-top:14px}
.bk-snippet{font:400 16px/1.45 var(--bk-face);color:var(--wb-soft);overflow-wrap:anywhere}
.wb .bk-snippet .bk-hit{font-weight:700;font-style:normal;color:var(--wb-ink)}
.bk-hits__where{font:400 13.5px/1.3 var(--wb-label);color:var(--wb-dim)}

/* The search row under the reader's header: a field on the page background with a hairline under it; the matches
   beneath as plain rows; the marked one carries a thin accent rule. */
.bk-find{grid-column:1 / -1;max-width:46rem;width:100%;justify-self:center;margin-top:6px}
.bk-find__bar{display:flex;align-items:center;gap:8px;box-shadow:0 1px 0 var(--wb-line)}
.bk-find__icon{display:inline-grid;flex:none;color:var(--wb-idle)}
.bk-find__icon svg{width:17px;height:17px}
.bk-find__field{flex:1;min-width:0;padding:6px 0;border:0;border-radius:0;background:none;font:400 17px/1.3 var(--bk-face);color:var(--wb-ink)}
.bk-find__field::placeholder{color:var(--wb-dim)}
.bk-find__field::-webkit-search-cancel-button{display:none;-webkit-appearance:none}
.wb .bk-find__field:focus-visible{outline:0}
.bk-find__bar:focus-within{box-shadow:0 1px 0 var(--wb-accent)}
.bk-find__bar:focus-within .bk-find__icon{color:var(--wb-ink)}
.bk-find__count{flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:400 13.5px/1.3 var(--wb-label);font-variant-numeric:lining-nums;color:var(--wb-dim)}
.bk-hits{list-style:none;margin:4px 0 0;padding:0;max-height:min(42vh,26rem);overflow:auto;overscroll-behavior:contain}
.bk-hits__row{display:flex;flex-direction:column;gap:1px;padding:8px 10px 8px 12px;border-inline-start:2px solid transparent;cursor:pointer}
.bk-hits__row + .bk-hits__row{border-top:1px solid var(--wb-line)}
.bk-hits__row:hover .bk-snippet{color:var(--wb-ink)}
.bk-hits__row[aria-selected=true]{border-inline-start-color:var(--wb-accent)}
.bk-hits__row[aria-selected=true] .bk-snippet{color:var(--wb-ink)}
.bk-hits__more{padding:10px 12px}

/* Highlights: a quiet tint behind the text, mixed from the theme's accent so it reads on near-black and on paper,
   whatever the text size or the italics setting. Painted with the CSS Highlight API: nothing in the text changes.
   Always under .bk-text: said of the whole page, a highlight rule gives every element of the window a highlight style of
   its own, and every restyle of the app took nearly twice as long while Artifacts was open. */
@property --bk-find{syntax:'<number>';inherits:true;initial-value:0}
.bk-text{--bk-tint:color-mix(in srgb,var(--wb-accent) 19%,transparent);--bk-tint-strong:color-mix(in srgb,var(--wb-accent) 31%,transparent)}
.bk-text ::highlight(bk-mark){background-color:var(--bk-tint)}
.bk-text ::highlight(bk-mark-active){background-color:var(--bk-tint-strong)}
.bk-text ::highlight(bk-find){background-color:color-mix(in srgb,var(--wb-accent) calc(var(--bk-find) * 46%),transparent)}
.bk-text[data-find=on]{--bk-find:1}
.bk-text[data-find=fade]{--bk-find:0;transition:--bk-find .9s ease-out}
.bk-page{position:relative}
.bk-marks{position:absolute;inset:0 auto auto 0;width:0;height:0}
.bk-mark{position:absolute;width:22px;height:22px;border-radius:calc(4px * var(--pm-corner-k,1));color:var(--wb-idle)}
.bk-mark svg{width:15px;height:15px}
.bk-mark--quiet:not(:focus){opacity:0;pointer-events:none}
.bk-text[aria-label]{cursor:text}

/* The control beside a selection: icons on the page background with a hairline edge, never over the selection. */
/* It is the menus' surface (the theme's menus: near-black, a faint edge, one soft shadow). The colours come first:
   a dot is the highlight. It grows out of the text it belongs to and glides when the selection moves. */
.bk-selbar{position:absolute;z-index:6;display:flex;align-items:center;gap:2px;height:40px;padding:3px;background:color-mix(in srgb,var(--dt-popover,var(--wb-paper)) 94%,transparent);border:1px solid color-mix(in srgb,var(--wb-ink) 12%,transparent);border-radius:calc(10px * var(--pm-corner-k,1));corner-shape:var(--pm-corner-shape,round);box-shadow:0 14px 36px -14px rgb(0 0 0 / 80%);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}
.bk-selbar .bk-icon{width:32px;height:32px;border-radius:8px;color:color-mix(in srgb,var(--wb-ink) 78%,transparent)}
.bk-selbar .bk-icon:hover,.bk-selbar .bk-icon:focus-visible{background:color-mix(in srgb,var(--wb-ink) 9%,transparent);color:var(--wb-ink)}
@media(prefers-reduced-motion:no-preference){
.bk-selbar{transform-origin:50% 100%;animation:bk-bar-in var(--motion-base,180ms) var(--motion-ease,cubic-bezier(.22,1,.36,1))}
.bk-selbar[data-place=below],.bk-selbar[data-place=top]{transform-origin:50% 0}
.bk-selbar[data-glides]{transition:left var(--motion-slow,240ms) var(--motion-ease,ease-out),top var(--motion-slow,240ms) var(--motion-ease,ease-out)}
.bk-selbar .bk-icon{transition:background-color var(--motion-fast,120ms) ease-out,color var(--motion-fast,120ms) ease-out,scale var(--motion-fast,120ms) ease-out}
.bk-selbar :is(.bk-icon,.bk-dot):active{scale:.92}
.bk-dot__ink{transition:scale var(--motion-base,180ms) var(--motion-ease,ease-out),box-shadow var(--motion-fast,120ms) ease-out}
.bk-reader:not([data-entering]) .bk-page{animation:bk-settle 260ms ease-out}
.bk-askside{animation:bk-side-in var(--motion-slow,240ms) var(--motion-ease,cubic-bezier(.22,1,.36,1))}
}
@keyframes bk-bar-in{from{opacity:0;scale:.94;translate:0 4px}}
@keyframes bk-settle{from{opacity:0}}
@keyframes bk-side-in{from{opacity:0;translate:18px 0}}
/* The app's sidebar is sliding away: the text waits for the width it will have. */
.bk-reader[data-entering] .bk-page{opacity:0}
.bk-selbar--note{padding:5px 12px}
.bk-selbar__line{margin:0;font:400 14.5px/1.35 var(--wb-label);color:var(--wb-soft);white-space:nowrap}

/* A highlight opened in place: a hairline rule at its side, the note written straight on the page. */
.bk-text .bk-hlcard{position:relative;margin:.6em 0 1em;padding:.1em 0 .2em 1em;border-inline-start:1px solid var(--wb-line-strong);text-indent:0;font:400 16px/1.5 var(--wb-label);color:var(--wb-ink)}
.bk-text .bk-hlcard:focus{outline:0}
.bk-hlcard__acts{display:flex;justify-content:flex-end;gap:2px;margin:-4px -6px 0 0}
.bk-hlcard__note{display:block;width:100%;min-height:1.6em;margin:0;padding:2px 0 4px;border:0;border-radius:0;background:none;resize:none;overflow:hidden;font:400 17px/1.5 var(--bk-face);color:var(--wb-ink);box-shadow:0 1px 0 var(--wb-line)}
/* Typed text in the reader is set in the reading face. The owner's theme sets every typed field in its UI sans with a
   selector of specificity (0,5,1); these two follow the reader's own nesting, (0,7,0), so they win without !important. */
.wb.bk .bk-reader .bk__scroll .bk-page .bk-text .bk-hlcard__note,.wb.bk .bk-reader .bk-head .bk-find .bk-find__bar .bk-find__field{font-family:var(--bk-face)}
.bk-hlcard__note::placeholder{color:var(--wb-dim)}
.wb .bk-hlcard__note:focus-visible{outline:0;box-shadow:0 1px 0 var(--wb-accent)}
.bk-hlcard__text{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.bk-hlcard__text--none{color:var(--wb-dim)}
.bk-hlcard__status{min-height:1.3em;margin:4px 0 0;font:400 13.5px/1.35 var(--wb-label);color:var(--wb-dim)}
.bk-hlcard__note[aria-invalid=true] + .bk-hlcard__status{color:var(--wb-ink)}
/* Questions asked about a passage: the question bold, the answer upright beneath it, folded after a few lines. */
.bk-asked{list-style:none;margin:.35em 0 0;padding:0}
.bk-asked__item{margin:0;padding:.55em 0 0}
.bk-asked__item+.bk-asked__item{margin-top:.35em;border-top:1px solid var(--wb-line)}
.wb .bk-asked__q{margin:0;font:700 16px/1.45 var(--wb-label);color:var(--wb-ink);white-space:pre-wrap;overflow-wrap:anywhere}
.wb .bk-asked__a.wb-md{max-width:none;margin:.2em 0 0;font:400 16px/1.55 var(--wb-label);color:var(--wb-ink);text-indent:0;hyphens:manual}
.wb .bk-asked__a.wb-md>*{margin-bottom:.5em}
.wb .bk-asked__a.wb-md>:last-child{margin-bottom:0}
.wb .bk-asked__a.wb-md ul{list-style:disc;padding-inline-start:1.3em}.wb .bk-asked__a.wb-md ol{list-style:decimal;padding-inline-start:1.3em}
/* Folded on whole lines, counted through the answer's paragraphs and lists. */
.bk-asked__a[data-folded]{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}
.bk-asked__a[data-folded][data-fold=list]{-webkit-line-clamp:3}
.bk-asked__none{margin:.2em 0 0;font:400 14px/1.4 var(--wb-label);color:var(--wb-dim)}
.bk-asked__more,.wb-ask__more{margin:.25em 0 0;padding:0;border:0;background:none;font:400 13.5px/1.4 var(--wb-label);color:var(--wb-dim);cursor:pointer;text-decoration:underline;text-decoration-color:var(--wb-line-strong);text-decoration-thickness:1px;text-underline-offset:3px}
.bk-asked__more:hover,.wb-ask__more:hover{color:var(--wb-ink);text-decoration-color:currentColor}

/* Highlights and notes, in the drawer: chapter headings, each passage upright (clamped), its note beneath. */
.bk-notes__group{margin:0 0 22px}
.bk-notes__chapter{margin:6px 0 4px;font:700 15px/1.3 var(--wb-label);color:var(--wb-ink)}
.bk-notes__group--lost .bk-notes__chapter{color:var(--wb-soft)}
.bk-notes__why{margin:0 0 6px;font:400 14px/1.4 var(--wb-label);color:var(--wb-dim)}
.bk-notes__list{list-style:none;margin:0;padding:0}
.bk-notes__item{display:flex;align-items:flex-start;gap:4px;border-top:1px solid var(--wb-line)}
.bk-notes__main{flex:1;min-width:0}
.bk-notes__main>.bk-asked{margin:-3px 0 12px}
.bk-notes__main .bk-asked__item{padding-top:.35em}
.bk-notes__main .bk-asked__item+.bk-asked__item{border-top:0;margin-top:.2em}
.wb .bk-notes__main .bk-asked__q{font-size:15px}
.wb .bk-notes__main .bk-asked__a.wb-md{font-size:15px;line-height:1.5;color:var(--wb-soft)}
.bk-notes__ask{margin-top:6px}
.bk-notes__open{display:flex;flex:1;min-width:0;flex-direction:column;gap:4px;padding:10px 0 11px;border:0;background:none;text-align:start;color:var(--wb-ink);cursor:pointer}
.bk-notes__open--lost{cursor:default}
.bk-notes__quote{font:400 16px/1.45 var(--bk-face);color:var(--wb-soft);overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-line}
button.bk-notes__open:hover .bk-notes__quote{color:var(--wb-ink)}
.bk-notes__note{padding-inline-start:10px;border-inline-start:1px solid var(--wb-line-strong);font:400 15.5px/1.45 var(--wb-label);color:var(--wb-ink);white-space:pre-wrap;overflow-wrap:anywhere}
.bk-notes__date{font:400 13px/1.3 var(--wb-label);font-variant-numeric:lining-nums;color:var(--wb-dim)}
.bk-notes__del{margin-top:6px}

/* Send to a Page: a chapter's heading with its send icon; the picker, a small boxed panel on the page
   background with a hairline edge and visible rounded corners; words for its choices. */
.bk-notes__chead{display:flex;align-items:center;justify-content:space-between;gap:6px}
.bk-notes__chead .bk-notes__chapter{flex:1;min-width:0}
.bk-notes__send.bk-icon{width:30px;height:30px}
.bk-pick{position:absolute;z-index:32;top:64px;inset-inline-end:16px;width:min(23rem,calc(100% - 32px));max-height:calc(100% - 96px);overflow:auto;padding:12px 18px 16px;background:var(--wb-paper);border:1px solid var(--wb-line-strong);border-radius:calc(20px * var(--pm-corner-k,1));font:400 15.5px/1.4 var(--wb-label);color:var(--wb-ink)}
.bk-pick__head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 -8px 2px 0}
.bk-pick__title{margin:0;font:700 17px/1.3 var(--wb-label);color:var(--wb-ink)}
.bk-pick__what{margin:0 0 12px;color:var(--wb-soft)}
.bk-pick__new{display:block;width:100%;padding:9px 14px;border:1px solid var(--wb-line-strong);border-radius:calc(10px * var(--pm-corner-k,1));background:none;font:700 15.5px/1.3 var(--wb-label);color:var(--wb-ink);text-align:start;cursor:pointer}
.bk-pick__label{display:block;margin:16px 0 4px;font:400 13.5px/1.3 var(--wb-label);color:var(--wb-dim)}
.bk-pick__field{display:block;width:100%;padding:7px 12px;border:1px solid var(--wb-line-strong);border-radius:calc(10px * var(--pm-corner-k,1));background:none;font:400 15.5px/1.3 var(--wb-label);color:var(--wb-ink)}
.bk-pick__list{list-style:none;margin:6px 0 0;padding:0}
.bk-pick__row{display:block;width:100%;padding:8px 2px;border:0;border-bottom:1px solid var(--wb-line);border-radius:0;background:none;font:400 15.5px/1.35 var(--wb-label);color:var(--wb-ink);text-align:start;cursor:pointer;overflow-wrap:anywhere}
.bk-pick__new:is(:hover,:focus-visible),.bk-pick__row:is(:hover,:focus-visible){color:var(--wb-ink);background:color-mix(in srgb,var(--wb-ink) 6%,transparent)}
.bk-pick__new:disabled,.bk-pick__row:disabled{cursor:default;opacity:.6}
.bk-pick__line{margin:10px 0 0;color:var(--wb-soft)}
.wb .bk-pick__field:focus-visible,.wb .bk-pick__new:focus-visible,.wb .bk-pick__row:focus-visible{outline:0;border-color:var(--wb-accent)}
.wb .bk-pick__row:focus-visible{box-shadow:inset 0 -1px 0 var(--wb-accent)}

/* A message with Undo, at the foot of the reader. */
.bk-toast{position:absolute;z-index:30;left:50%;bottom:18px;transform:translateX(-50%);display:flex;align-items:baseline;gap:16px;max-width:calc(100% - 32px);padding:8px 16px;background:var(--wb-paper);border:1px solid var(--wb-line-strong);border-radius:calc(8px * var(--pm-corner-k,1));font:400 15.5px/1.35 var(--wb-label);color:var(--wb-ink)}

@container(max-width:560px){
  .bk-head{padding-inline:6px 8px;gap:2px 6px}
  .bk-head__acts{gap:0}
  .bk-find__count{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .bk-text{padding-top:1.5rem}
  .bk-grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,8.25rem),1fr));gap:26px 16px}
}

/* ==== Look and layout (reader-look): justified text, chapter openings, the book's progress hairline ===========   Set like a printed book on a black page. typeset.mjs marks the article (bk--justify / bk--ragged, bk--nodrop) and a
   chapter's opening paragraph (bk-open); foot.mjs draws the foot. Nothing here changes the text or its offsets. */
/* Justified body paragraphs, hyphenated with care: words of six letters or more, three before and after the break (no
   "heav-en"); the last lines balanced (text-wrap: pretty). Verse lines, captions, list items, table cells, notes and
   anything the book centres keep their own setting. Too short a line for it (typeset.mjs), or the setting off: ragged
   right with no hyphens at all. A hyphen at the foot of a page cannot be prevented in Chromium (hyphenate-limit-last is
   not supported); it is asked for, for when it is. */
.bk-text.bk--justify .bk-p{text-align:justify;hyphens:auto;-webkit-hyphens:auto;hyphenate-limit-chars:6 3 3;hyphenate-limit-last:column;text-wrap:pretty}
.bk-text.bk--justify :is(.bk-p.bk-hang,.bk-caption .bk-p,.bk-li .bk-p,.bk-table .bk-p,.bk-figure .bk-p,.bk-note .bk-p,.bk-noteopen .bk-p){text-align:inherit;hyphens:manual;-webkit-hyphens:manual}
.bk-text.bk--ragged .bk-p{hyphens:manual;-webkit-hyphens:manual;text-wrap:pretty}
/* A chapter opens lower on its page, under a heading set by size and weight. */
.bk-pages .bk-text .bk-h.bk-op,.bk-pages .bk-text .bk-part:first-child>.bk-h:first-child{padding-top:calc(var(--bk-col-h,600px) * .14)}
.bk-reader:not([data-layout=pages]) .bk-text .bk-part:first-child>.bk-h:first-child{margin-top:2.2em}
.bk-text .bk-h.bk-op{margin-bottom:1.15em}
.bk-text .bk-h.bk-op+.bk-h:not(.bk-h--num){margin-top:-.55em;margin-bottom:1.3em;font-size:1.22em;font-weight:400;color:var(--wb-soft)}
/* A scripture's chapter, a heading that is only a number: a centred numeral, larger and lighter than a label. */
.bk-text .bk-h.bk-h--num{margin:1.7em 0 .75em;padding-top:0;font-size:1.55em;line-height:1;font-weight:400;letter-spacing:.03em;text-align:center;font-variant-numeric:lining-nums}
.bk-pages .bk-text .bk-h.bk-h--num.bk-op,.bk-pages .bk-text .bk-part:first-child>.bk-h.bk-h--num:first-child{padding-top:calc(var(--bk-col-h,600px) * .1)}
.bk-text .bk-op+.bk-h.bk-h--num{margin-top:.6em}
/* The drop capital: the opening paragraph's first letter (with any opening quotation mark), three lines tall on the
   lines' own baselines (initial-letter), in the reading face, upright. A raised verse number before it hangs in the
   margin beside the capital instead of sitting under it. */
.bk-text .bk-p.bk-open{position:relative;text-indent:0}
.bk-text .bk-p.bk-open::first-letter{initial-letter:3;margin-inline-end:.2em;font-family:var(--bk-face);font-weight:400;font-style:normal;color:var(--wb-ink)}
@supports not (initial-letter:3){.bk-text .bk-p.bk-open::first-letter{float:inline-start;margin:.07em .09em 0 0;font-size:4.15em;line-height:.8}}
.bk-text .bk-p.bk-open--lead>.bk-rs:first-child{position:absolute;inset-inline-end:calc(100% + .45em);top:.55em;line-height:1;vertical-align:baseline;padding:0}
/* Drop capitals off: the book's own drop caps go too. */
.bk-text.bk--nodrop .bk-dc::first-letter{float:none;initial-letter:normal;margin:0;font-size:inherit;line-height:inherit}
/* The foot under the pages: the running-head slot at the start (empty unless filled), the page count at the end, and
   a hairline for the whole book: the read part in the accent, the rest barely there, no track or box. */
.bk-pagefoot{position:relative}
.bk-pagefoot__running{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bk-pagefoot__running:empty{visibility:hidden}
.bk-bookline{position:absolute;inset-inline:0;bottom:6px;height:1px;background:color-mix(in srgb,var(--wb-ink) 11%,transparent)}
.bk-bookline::before{content:"";position:absolute;inset:-7px 0}   /* room to point at it for its tooltip */
.bk-bookline__read{position:absolute;inset-block:0;inset-inline-start:0;max-width:100%;background:var(--wb-accent)}
/* ==== Verses, references and highlight colours (reader-verses) ======================================================
   Highlights are a quiet tint that reads as a mark on the black page, in one of four colours (amber, the default and
   every older highlight's; green; blue; rose), and never over a verse number (the number keeps its own look; the
   passage's offsets and quote are unchanged: the number is still in them). The text selection in the reading column
   is a quiet cool tint, also clear of verse numbers; Arcadia draws its own, one white shape (installHighlightShape in
   arcadia-theme). Verse numbers are buttons that select their verse. */
.wb{--bk-amber:236 178 72;--bk-green:104 198 128;--bk-blue:104 158 240;--bk-rose:240 116 150}
.bk-text{--bk-tint:rgb(var(--bk-amber) / .27);--bk-tint-strong:rgb(var(--bk-amber) / .4)}
.bk-text ::highlight(bk-mark-green){background-color:rgb(var(--bk-green) / .26)}
.bk-text ::highlight(bk-mark-blue){background-color:rgb(var(--bk-blue) / .3)}
.bk-text ::highlight(bk-mark-rose){background-color:rgb(var(--bk-rose) / .27)}
.bk-text ::highlight(bk-mark-active-green){background-color:rgb(var(--bk-green) / .4)}
.bk-text ::highlight(bk-mark-active-blue){background-color:rgb(var(--bk-blue) / .44)}
.bk-text ::highlight(bk-mark-active-rose){background-color:rgb(var(--bk-rose) / .4)}
.bk-text .bk-rs::highlight(bk-mark),.bk-text .bk-rs::highlight(bk-mark-active),.bk-text .bk-rs::highlight(bk-mark-green),.bk-text .bk-rs::highlight(bk-mark-blue),
.bk-text .bk-rs::highlight(bk-mark-rose),.bk-text .bk-rs::highlight(bk-mark-active-green),.bk-text .bk-rs::highlight(bk-mark-active-blue),
.bk-text .bk-rs::highlight(bk-mark-active-rose),.bk-text .bk-rs::highlight(bk-find),.bk-text .bk-rs::highlight(bk-flash){background-color:transparent}
.wb.bk .bk-text::selection,.wb.bk .bk-text ::selection{background-color:color-mix(in srgb,var(--wb-ink) 22%,transparent);color:inherit}
.wb.bk .bk-text .bk-rs::selection{background-color:transparent}
.bk-text [data-verse]{cursor:pointer;border-radius:calc(3px * var(--pm-corner-k,1))}
.bk-text [data-verse]:hover{color:var(--wb-ink)}
.wb .bk-text [data-verse]:focus-visible{outline:1px solid var(--wb-accent);outline-offset:2px;color:var(--wb-ink)}
/* The colour dots: in the selection control after a hairline, in a highlight's card, above the notes drawer. */
.bk-dots{display:inline-flex;align-items:center;flex:none}
.bk-dot{display:inline-grid;place-items:center;width:24px;height:30px;padding:0;border:0;background:none;cursor:pointer;border-radius:calc(6px * var(--pm-corner-k,1))}
.bk-dot__ink{display:block;width:10px;height:10px;border-radius:50%;background:rgb(var(--bk-c) / .85)}
:is(.bk-dot,.bk-dot__ink)[data-color=amber]{--bk-c:var(--bk-amber)}
:is(.bk-dot,.bk-dot__ink)[data-color=green]{--bk-c:var(--bk-green)}
:is(.bk-dot,.bk-dot__ink)[data-color=blue]{--bk-c:var(--bk-blue)}
:is(.bk-dot,.bk-dot__ink)[data-color=rose]{--bk-c:var(--bk-rose)}
.bk-dot:hover .bk-dot__ink{background:rgb(var(--bk-c))}
.bk-dot[aria-pressed=true] .bk-dot__ink{box-shadow:0 0 0 2px var(--wb-surface),0 0 0 3.25px rgb(var(--bk-c))}
.wb .bk-dot:focus-visible{outline:2px solid var(--wb-accent);outline-offset:-2px}
.bk-dot:disabled{cursor:default;opacity:.4}
.bk-selbar .bk-dots{margin-inline-end:4px;padding-inline:1px 4px;border-inline-end:1px solid color-mix(in srgb,var(--wb-ink) 12%,transparent)}
.bk-selbar .bk-dot{width:28px;height:32px;border-radius:8px}
.bk-selbar .bk-dot__ink{width:15px;height:15px;background:rgb(var(--bk-c))}
.bk-selbar .bk-dot:hover .bk-dot__ink{scale:1.18}
.bk-selbar .bk-dot[aria-pressed=true] .bk-dot__ink{box-shadow:0 0 0 2px var(--dt-popover,var(--wb-surface)),0 0 0 3.5px rgb(var(--bk-c))}
.bk-selbar[data-color=amber]{--bk-pick:var(--bk-amber)}
.bk-selbar[data-color=green]{--bk-pick:var(--bk-green)}
.bk-selbar[data-color=blue]{--bk-pick:var(--bk-blue)}
.bk-selbar[data-color=rose]{--bk-pick:var(--bk-rose)}
.bk-selbar[data-color] [data-action=highlight] svg path:last-child{stroke:rgb(var(--bk-pick))}
.bk-hlcard__acts .bk-hlcard__dots{margin-inline-end:auto;margin-inline-start:-6px}
.bk-hlcard__acts{align-items:center}
.bk-notes__date .bk-dot__ink--mark{display:inline-block;width:7px;height:7px;margin-inline-end:7px;vertical-align:.06em}
.bk-notes__filter{display:flex;align-items:center;gap:4px;margin:-4px 0 12px;font:400 14px/1.3 var(--wb-label);color:var(--wb-dim)}
.bk-notes__filterlabel{margin-inline-end:2px}
/* A verse a Go to landed on: marked for a moment, quieter than a search match, faded by --bk-find (at once with reduced motion). */
.bk-text ::highlight(bk-flash){background-color:color-mix(in srgb,var(--wb-ink) calc(var(--bk-find) * 17%),transparent)}
/* Go to a reference: the first row of the search results. */
.bk-hits__go{font:400 15.5px/1.35 var(--wb-label);color:var(--wb-soft)}
.bk-hits__go strong{font-weight:700;color:var(--wb-ink)}
.bk-hits__row--go:hover .bk-hits__go{color:var(--wb-ink)}
`;
