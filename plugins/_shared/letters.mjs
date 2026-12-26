// A name as large as its stage allows. Shared by the project pages and Artifacts (plugins/workbench/desktop/src/drive-hero.mjs).
// One line for a short name; otherwise two lines about as long as each other, the shorter first where there is a choice.
export function linesOf(name, width = s => s.length) {
  const words = String(name).trim().split(/\s+/);
  if (words.length < 2 || name.trim().length <= 9) return [words.join(' ')];
  const breaks = words.slice(1).map((_,i) => [words.slice(0,i + 1).join(' '),words.slice(i + 1).join(' ')]).map(pair => ({pair, w:Math.max(...pair.map(width))}));
  const best = Math.min(...breaks.map(b => b.w));
  return breaks.find(b => b.w <= best * 1.15).pair;
}
const FACE = "Michelangelus, Georgia, serif", TIGHT = -.032;
let pen = null;
export function measure(text) {
  pen ??= document.createElement('canvas').getContext('2d');
  pen.font = `400 100px ${FACE}`;
  const m = pen.measureText(text);
  const drop = m.actualBoundingBoxDescent / 100;   // e, o and w dip 1 or 2% under the line they stand on; g and y hang a quarter below it
  return {width:m.width + TIGHT * 100 * text.length, up:m.fontBoundingBoxAscent, down:m.fontBoundingBoxDescent, hang:drop > .05 ? drop : 0,
    lead:-m.actualBoundingBoxLeft / 100};   // the space before the first letter's ink: an M has some, an A has none
}
// Nothing of a name crosses the line under it: its letters end where the line begins. For a box one `size` tall at `top`,
// in a stage of this height. A name with letters that hang is lifted by `hang` of its size first, so they are not cut.
export const above = (top, size, height) => `inset(-1em -1em ${(top + size - height + 1).toFixed(2)}px)`;
// Sizes in px for a stage of this width: its height, the letters, and where each line's box starts.
export function fit(name, width, figure) {
  const lines = linesOf(name,s => measure(s).width), sizes = lines.map(measure), {up, down} = sizes[0], one = lines.length === 1;
  const stage = Math.round(Math.max(190,Math.min(560,width * (figure ? .449 : one ? .3 : .36)))), height = stage + (figure ? 0 : 44);   // no figure: the description needs the air
  const size = Math.min(stage * (one ? (figure ? .665 : .82) : figure ? .375 : .46),width * (one ? figure?.room ?? .88 : figure ? figure.pair ?? .76 : .88) / (Math.max(...sizes.map(s => s.width)) / 100));
  const base = (100 - up - down) / 200 + up / 100, hang = sizes.at(-1).hang * size;
  const last = Math.min(one ? height : height - stage * (figure ? .115 : .07),height - (hang && hang + 1));
  return {lines, height, size, base, hang, tops:lines.map((_,i) => last - (lines.length - 1 - i) * size * .9 - base * size)};
}
