export const css = `
.md{height:100%;overflow-y:auto;overscroll-behavior:contain;container-type:inline-size;background:#000;color:var(--foreground,#ededed)}
.md-in{max-width:1240px;margin:0 auto;padding:0 clamp(1rem,4cqw,3.5rem) 48px}
.md-hero{position:relative;isolation:isolate;height:36cqw}
.md .md-hero__name{position:absolute;left:0;margin:0;font:400 100px/1 Michelangelus,Georgia,serif;letter-spacing:-.032em;white-space:pre;color:#fff;pointer-events:none}
.md-hero__figure{position:absolute;bottom:0;left:0;width:auto;max-width:none;pointer-events:none;user-select:none}
.md-hero__line{position:absolute;left:0;right:0;bottom:0;height:1px;background:linear-gradient(90deg,transparent,rgb(138 124 102 / 55%) 12%,rgb(138 124 102) 50%,rgb(138 124 102 / 55%) 88%,transparent)}
.md-tabs{display:flex;flex-wrap:wrap;gap:0 22px;margin-top:20px;border-bottom:1px solid rgb(255 255 255 / 9%)}
.md .md-tabs button{margin:0;padding:8px 1px;border:0;border-radius:0;background:none;font:400 15px/1.4 Michelangelus,Georgia,serif;font-variant-caps:small-caps;letter-spacing:.045em;color:#9a9a9a;cursor:pointer}
.md .md-tabs button:hover{color:#ededed}
.md .md-tabs button[aria-selected=true]{color:#fff}
.md .md-tabs button:focus-visible{outline:2px solid var(--ui-accent,#ededed);outline-offset:-2px}
.md-body{max-width:960px}
.md .md-body .hermes-episode-library{padding:20px 0 0}
.md .md-body .hermes-episode-library .hermes-radio-list{max-height:none;overflow:visible}
.md .md-body>.hel-music{padding:20px 0 0}
.md-none{margin:28px 0;font-size:15px;color:#9a9a9a}
@media(prefers-reduced-motion:no-preference){.md-hero__figure{animation:md-out .95s cubic-bezier(.2,.7,.2,1) both}@keyframes md-out{from{opacity:0;filter:brightness(0)}35%{opacity:1}to{opacity:1;filter:brightness(1)}}}
`;
