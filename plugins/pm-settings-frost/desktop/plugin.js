// CSS-only Arcadia Settings companion. No theme registration or state writes.
const stylesheet = `/* Settings-only additive companion. Source-verified shell: SettingsView ->
   OverlayView + OverlayNav, also exported as SettingsPage. The persistent Model
   nav marker survives narrow-screen rail hiding, route and locale changes.
   No theme/token definitions, global menu sweep, wallpaper or behavior edits. */
:root:is([data-hermes-theme="arcadia-theme"], [data-hermes-theme^="arcadia-theme-accent-"])
[data-overlay-surface]:has([data-tour="overlay-nav"] [data-tour="nav-config:model"]) {
  /* The shared scrim's blur would isolate the card from the wallpaper.
     Preserve native dimming; put the one wallpaper blur on the raised card. */
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;

  /* Settings is part of the frame: the sidebars' face, sizes and inks on plain black.
     Titles are white, everything that explains them is grey. */
  --t3-label-font: var(--pm-frame-font, Rockwell, Georgia, serif);
  --dt-font-sans: var(--t3-label-font);
  --conversation-text-font-size: var(--pm-type-row, 13.5px);
  --conversation-caption-font-size: var(--pm-type-note, 12px);
  --ui-text-secondary: #d0d0d0 !important;
  --ui-text-tertiary: #a3a3a3 !important;
  --ui-text-quaternary: #8a8a8a !important;
  --dt-muted-foreground: #a3a3a3 !important;
  --portal-panel-width: 15rem;
  font-family: var(--t3-label-font);
  --pm-frost: 1;
}
/* Nothing below may stand under a :has(): Chrome would restyle all it could reach at every change anywhere in the
   window. So the rule above marks the Settings surface with --pm-frost, which its descendants inherit, and a password
   form marks its own with --pm-secret: a :has() on the last part of a selector is cheap, and so is a style query. */
:where(form:has(input[type="password"]), div:has(> input[type="password"])) { --pm-secret: 1; }
@container style(--pm-frost: 1) {
:root:is([data-hermes-theme="arcadia-theme"], [data-hermes-theme^="arcadia-theme-accent-"])
[data-overlay-surface][data-overlay-surface][data-overlay-surface] {

  /* Rockwell sits high in its line box: bring words down to the middle of their icons. */
  & :is([data-tour="overlay-nav"] button > span, [data-slot="settings-search-pill"] > span[class~="text-xs"], [data-slot="select-trigger"] > span) { translate: 0 1.5px; }
  /* Arrows meet the middle of the letters beside them (test_arrows.mjs). */
  & [data-slot="overlay-main"] nav[aria-label] > svg { translate: 0 -1.5px; }
  & [data-slot="popover-trigger"] > .tabler-icon-chevron-down, & [data-slot="dropdown-menu-trigger"] > .codicon-chevron-down { translate: 0 -1px; }
  & [data-tour="overlay-nav"] [data-tour^="nav-toggle-"] > .codicon-chevron-right { translate: 0 -.5px; }
  /* Typed words use the theme's typing face: its line is centred on the letters, so the cursor is level with them. */
  & :is(input, textarea) { --t3-label-font: var(--pm-field-font, var(--pm-frame-font, Rockwell, Georgia, serif)); --dt-font-sans: var(--t3-label-font); }
  & :is([data-slot="input"], input[type="text"], input[type="number"], input:not([type])) { padding-block: 4px; }
  & [data-slot="button"] { font-weight: 400; border-radius: 8px; }
  & [data-slot="button"]:not([data-size^="icon"], [data-size="inline"]) { padding-block: 4px 1px; }
  & [data-slot="overlay-main"] :is([class~="font-semibold"], [class~="font-bold"]) { font-weight: 400; }
  & [data-slot="badge"] { border-radius: 6px; font-weight: 400; padding-top: 3px; }
  & div[class~="rounded-full"]:has(> input) { border-radius: 8px; background: none; border-color: var(--t3-frost-edge, var(--ui-stroke-secondary)); }

  /* Section headings and the path at the top: the sidebars' small capitals, no icon. */
  & [data-slot="overlay-main"] nav[aria-label],
  & [data-slot="settings-content"] :is(div[class~="mb-2.5"][class~="pt-2"][class~="font-medium"], p[class~="mt-3"][class~="px-0.5"][class~="font-medium"]) > :is(span:not([data-slot]), svg + span),
  & [data-slot="settings-content"] :is(p[class~="mt-3"][class~="px-0.5"][class~="font-medium"], p[class~="mb-1"][class~="text-xs"][class~="text-muted-foreground"], p[class~="mt-4"][class~="mb-2"][class~="font-medium"], h3[class~="uppercase"]),
  & [data-slot="settings-content"] span[class~="uppercase"] {
    font: 400 var(--pm-type-head, 15px)/1.3 var(--t3-label-font);
    font-variant-caps: small-caps; letter-spacing: .045em; color: #b4b4b4 !important;
    text-transform: none;
  }
  & [data-slot="overlay-main"] section > div > div[class~="font-medium"]:has(> svg:first-child) { font: 400 var(--pm-type-head, 15px)/1.3 var(--t3-label-font); font-variant-caps: small-caps; letter-spacing: .045em; }
  /* Its word and its icon, said without the :has() and with the same weight: nothing may reach down from one. */
  & [data-slot="overlay-main"] section > div > div[class~="font-medium"] > svg:first-child ~ span { color: #b4b4b4; }
  & [data-slot="overlay-main"] section > div > div[class~="font-medium"] > svg:is(svg:first-child), & [data-slot="overlay-main"] section > div > div[class~="font-medium"] > svg:first-child ~ svg { display: none; }
  & [data-slot="overlay-main"] nav[aria-label] :is(button, span) {
    font: inherit !important; font-variant-caps: inherit !important; letter-spacing: inherit; color: var(--pm-head-ink, #8f8f8f) !important;
  }
  & [data-slot="overlay-main"] nav[aria-label] button:hover { color: #ededed !important; }
  & [data-slot="overlay-main"] nav[aria-label] [aria-current="page"] { color: #f5f5f5 !important; }
  & [data-slot="overlay-main"] nav[aria-label] > svg { color: var(--pm-head-ink, #8f8f8f); }
  & [data-slot="settings-content"] div[class~="mb-2.5"][class~="pt-2"][class~="font-medium"] > svg { display: none; }

  & > div > [data-glass-raised] {
    background: #000 !important;
    border-color: var(--t3-frost-edge, var(--ui-stroke-secondary)) !important;
    border-radius: calc(18px * var(--pm-corner-k, 1)); /* x --pm-corner-k: see the theme's squircle block */
    backdrop-filter: var(--t3-frost-filter, none) !important;
    -webkit-backdrop-filter: var(--t3-frost-filter, none) !important;
  }
  & [data-tour="overlay-nav"] {
    background: #000 !important;
    border-inline-end: 1px solid var(--dt-sidebar-border, rgb(255 255 255 / 8%));
    padding-inline: 10px;
  }
  & [data-glass-opaque] {
    /* Near-opaque search badge, so the border-riding pill stays readable. */
    background: color-mix(in srgb, var(--t3-surface, var(--dt-card)) 94%, transparent) !important;
    border-color: var(--t3-frost-edge, var(--ui-stroke-secondary));
  }
  & [data-tour="overlay-nav"] button[data-tour^="nav-"] {
    border-radius: 8px;
    font-family: var(--t3-label-font, inherit);
  }
  & [data-tour="overlay-nav"] button[data-tour^="nav-"]:not([data-tour^="nav-toggle-"]) {
    min-height: 30px;
    margin-block: 1px;
  }
  & [data-tour="overlay-nav"] button[aria-current="page"] {
    /* One selected row, filled like the selected chat. No outline, no bold. */
    background: var(--ui-row-active-background, #141414) !important;
    border-color: transparent !important;
    font-weight: 400;
    color: #fff;
  }
  /* The group the open page belongs to is named, not filled. */
  & [data-tour="overlay-nav"] button[data-tour^="nav-"]:not([aria-current="page"]) { border-color: transparent; background: none; color: #ededed; font-weight: 400; }
  & [data-tour="overlay-nav"] button:not(:disabled):hover {
    background: var(--ui-control-hover-background) !important;
  }
  & [data-tour="overlay-nav"] button[aria-current="page"]:hover {
    background: color-mix(in srgb, var(--ui-control-active-background), var(--t3-fg) 6%) !important;
  }

  /* Descendant scope intentionally excludes dialog/auth forms and semantic
     actions. No descendant-wide ink rule: keep error/warn/success/code colors. */
  @container not style(--pm-secret: 1) {
  & :is([data-slot="input"], [data-slot="textarea"], [data-slot="select-trigger"], [data-slot="searchable-select-trigger"]):not(
    input[type="password"], pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *
  ) {
    background: color-mix(in srgb, var(--t3-surface, var(--dt-card)) 56%, transparent) !important;
    border: 1px solid var(--t3-frost-edge, var(--ui-stroke-secondary));
    border-radius: 8px;
    min-height: 32px;
    max-inline-size: 100%;
    font-family: var(--t3-label-font, inherit);
  }
  }
  @container not style(--pm-secret: 1) {
  & :is([data-slot="input"], [data-slot="textarea"], [data-slot="select-trigger"], [data-slot="searchable-select-trigger"]):not(:disabled):not(
    input[type="password"], pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *
  ):hover {
    background: var(--ui-control-hover-background) !important;
    border-color: color-mix(in srgb, var(--t3-fg) 26%, transparent);
  }
  }
  @container not style(--pm-secret: 1) {
  & [data-slot="button"]:is([data-variant="default"], [data-variant="secondary"], [data-variant="outline"]):not(
    pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *, [data-variant="destructive"]
  ) {
    border-radius: 8px;
    border: 1px solid var(--t3-frost-edge, var(--ui-stroke-secondary));
    font-family: var(--t3-label-font, inherit);
  }
  }
  @container not style(--pm-secret: 1) {
  & [data-slot="button"][data-variant="default"]:not(
    pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *, [data-variant="destructive"]
  ) {
    /* Keep the existing primary hierarchy; picked accent is authoritative. */
    background: var(--theme-primary, var(--ui-accent)) !important;
    border-color: var(--theme-primary, var(--ui-accent));
  }
  }
  @container not style(--pm-secret: 1) {
  & [data-slot="button"]:is([data-variant="secondary"], [data-variant="outline"]):not(
    pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *, [data-variant="destructive"]
  ) {
    background: var(--ui-bg-quinary);
  }
  }
  @container not style(--pm-secret: 1) {
  & [data-slot="button"][data-variant="default"]:not(:disabled):not(
    pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *, [data-variant="destructive"]
  ):hover {
    background: color-mix(in srgb, var(--theme-primary, var(--ui-accent)) 86%, var(--t3-fg)) !important;
  }
  }
  @container not style(--pm-secret: 1) {
  & :is([role="tablist"], [data-slot="tabs-list"], .inline-grid:has(> button[aria-pressed])):not(pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *) {
    background: color-mix(in srgb, var(--t3-surface, var(--dt-card)) 56%, transparent);
    border: 1px solid var(--t3-frost-edge, var(--ui-stroke-secondary));
    border-radius: 10px;
    flex-wrap: wrap;
  }
  }
  @container not style(--pm-secret: 1) {
  & :is([role="tab"], [data-slot="tabs-trigger"], .inline-grid > button[aria-pressed]):not(pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *) {
    border-radius: 7px;
    font-family: var(--t3-label-font, inherit);
  }
  }
  @container not style(--pm-secret: 1) {
  & :is([role="tab"], [data-slot="tabs-trigger"], .inline-grid > button[aria-pressed]):not(pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *):is([aria-selected="true"], [data-state="active"], [aria-pressed="true"]) {
    background: var(--ui-control-active-background) !important;
    box-shadow: none;
    color: #fff;
  }
  }
  @container not style(--pm-secret: 1) {
  & :is([role="tab"], [data-slot="tabs-trigger"], .inline-grid > button[aria-pressed]):not(pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *):not(:disabled):hover {
    background: var(--ui-control-hover-background);
  }
  }
  @container not style(--pm-secret: 1) {
  & [data-slot="switch"][data-state="checked"]:not(pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *) {
    background: var(--theme-primary, var(--ui-accent));
  }
  }
  @container not style(--pm-secret: 1) {
  & :is(button, input, textarea, select, [role="tab"]):focus-visible:not(
    [data-variant="destructive"], [data-variant="destructive"], input[type="password"], pm-none[pm-none] pm-none,
    [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *
  ) {
    outline: 2px solid var(--theme-primary, var(--ui-accent)) !important;
    outline-offset: 2px;
  }
  }
  /* In-tree settings-owned menus only. Portaled generic menus have no stable
     owner selector in this build, so leave them native rather than recoloring
     an unrelated/auth menu merely because Settings happens to be mounted. */
  & :is([data-slot="select-content"], [data-slot="popover-content"], [data-slot="dropdown-menu-content"]):not(
    [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *
  ) {
    background: color-mix(in srgb, var(--t3-frost-fill) 30%, var(--t3-surface));
    border-color: var(--t3-frost-edge);
    border-radius: 12px;
    backdrop-filter: var(--t3-frost-filter, none);
    max-inline-size: calc(100vw - 24px);
  }
}
}
@media (prefers-reduced-transparency: reduce) {
@container style(--pm-frost: 1) {
  :root:is([data-hermes-theme="arcadia-theme"], [data-hermes-theme^="arcadia-theme-accent-"])
  [data-overlay-surface][data-overlay-surface][data-overlay-surface] > div > [data-glass-raised] {
    background: var(--t3-surface, var(--dt-card)) !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
  }
}
@media (forced-colors: active) {
@container style(--pm-frost: 1) {
  :root:is([data-hermes-theme="arcadia-theme"], [data-hermes-theme^="arcadia-theme-accent-"])
  [data-overlay-surface][data-overlay-surface][data-overlay-surface] {
    & [aria-current="page"], & [role="tab"][aria-selected="true"] { outline: 1px solid Highlight; }
    @container not style(--pm-secret: 1) {
      & :is(button, input, textarea, select):focus-visible:not([data-variant="destructive"], [data-variant="destructive"], input[type="password"], pm-none[pm-none] pm-none, [role="dialog"] *, [role="alertdialog"] *, [data-slot="dialog-content"] *) { outline-color: Highlight !important; }
    }
  }
}
}
`;
export default {
  id: 'pm-settings-frost',
  name: 'Arcadia Settings frost',
  register(ctx) {
    const style = document.createElement('style');
    style.dataset.pmSettingsFrost = '';
    style.textContent = stylesheet;
    ctx.onDispose(() => style.remove());
    document.head.append(style);
  }
};
