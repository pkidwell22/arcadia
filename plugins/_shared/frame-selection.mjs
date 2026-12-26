// Selected text in a page shown in a frame (a site, a document, an HTML file), which the theme cannot reach: the same as in
// the app around it, white with black words, and the other way round on a light page, where white would not be seen. A page
// that says itself how its selection looks keeps that. The sheet is adopted, not put into the page, so nothing of it is in
// what an edited document saves.
export const frameSelection = function () {
  const sheet = new CSSStyleSheet();
  let on = false;
  const look = () => {
    const selection = document.getSelection(), node = selection?.anchorNode, at = node?.nodeType === 1 ? node : node?.parentElement;
    if (!at) return;
    if (!on) {
      if (getComputedStyle(at,'::selection').backgroundColor !== 'rgba(0, 0, 0, 0)') return;
      document.adoptedStyleSheets = [...document.adoptedStyleSheets,sheet];
      on = true;
    }
    // Light words stand on a dark page.
    const [r, g, b] = (getComputedStyle(at).color.match(/[\d.]+/g) ?? [255,255,255]).map(Number), light = r * .3 + g * .59 + b * .11 > 110;
    if (look.light === light) return;
    look.light = light;
    sheet.replaceSync(`*::selection{background-color:rgb(${light ? '255 255 255' : '0 0 0'}/.996);color:${light ? '#000' : '#fff'};text-shadow:none}:is(img,svg,video,canvas)::selection{background-color:rgb(${light ? '255 255 255' : '0 0 0'}/.35)}`);
  };
  document.addEventListener('selectstart',() => setTimeout(look),true);
  document.addEventListener('selectionchange',look);
};
export const SELECTION_TAG = `<script>(${frameSelection.toString()})()</script>`;
