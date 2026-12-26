// The painting wheel of New project: where it stands, how it turns, and where each painting is on it. Positions count
// paintings and run on past the last one, so 24 of 24 is the first again. Free of React and the page, so it can be tested alone.
export const mod = (n, count) => ((n % count) + count) % count;
/** How far painting `i` is from the front: under it is positive. */
export const offset = (i, at, count) => mod(i - at + count / 2,count) - count / 2;
/** The nearest position at which painting `i` is in front. */
export const nearest = (i, from, count) => from + offset(i,from,count);
/** Where a turn by hand comes to rest. A small push that would fall back still goes one on. */
export const settleAt = (goal, from) => { const to = Math.round(goal); return to === from && Math.abs(goal - from) > .15 ? from + Math.sign(goal - from) : to };

const between = (low, x, high) => Math.max(low,Math.min(high,x)), smooth = t => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;

/** The room kept free for the wheel at the right of the page, and the width that leaves for the page. */
export function stageOf(wide, high) {
  const lane = Math.round(between(84,wide * .135,230)), left = Math.round(Math.max(24,Math.min(96,wide * .06)));
  const width = Math.round(Math.max(250,Math.min(1080,wide - left - lane,Math.max(430,(high - 372) / .449))));
  return {width, shift:Math.max(0,lane - (wide - width) / 2)};
}
/** A circle that comes in from the right edge as far as the free room allows; its middle is outside the window. */
export function wheelOf({wide, free, middle}) {
  const size = between(62,free * .42,138), reach = Math.max(size * 1.6,Math.min(middle - 118,430)), depth = Math.max(size * .6,Math.min(free - size * .62,reach * .74)), r = (reach * reach + depth * depth) / (2 * depth);
  return {size, r, x:wide - depth + r, y:middle, step:size * 1.14 / r};
}
/** A painting's size on the rim: as large as its place allows, whether it is wide or tall. */
export const onRim = (tall, size) => tall < 1 ? size * 1.06 : size * 1.1 / tall;

/** Painting `d` places from the front. `stage` is where the one in front stands at rest: its middle and its width.
 *  `out` is how far it has stepped off the rim, 0 while the wheel turns fast. */
export function placeOf(d, wheel, stage, tall, out) {
  const angle = d * wheel.step, t = Math.abs(d) < 1 ? smooth(1 - Math.abs(d)) * out : 0, light = between(0,.9 - .6 * angle * angle,1);   // it goes dark towards the window's edge, where the close button is
  return {x:mix(wheel.x - wheel.r * Math.cos(angle),stage.x,t), y:mix(wheel.y + wheel.r * Math.sin(angle),stage.y,t), turn:-angle * (1 - t),
    scale:mix(onRim(tall,wheel.size) / stage.width,1,t), light:mix(light,1,t), hidden:Math.abs(angle) > 1.5};
}

/** One moment of turning: a heavy wheel pulled to its goal without swinging past it. `pull`: 13 by hand, 4.5 by itself. */
export function turn({at, speed, out}, goal, pull, seconds) {
  for (let left = Math.min(seconds,.064); left > 1e-6; left -= .008) {
    const dt = Math.min(left,.008); speed += (pull * pull * (goal - at) - 2 * pull * speed) * dt; at += speed * dt;
    out += (between(0,1.1 - Math.abs(speed) / 5,1) - out) * Math.min(1,dt * 11);
  }
  return Math.abs(goal - at) < .0008 && Math.abs(speed) < .004 && out > .999 ? {at:goal, speed:0, out:1, still:true} : {at, speed, out, still:false};
}
/** What a scroll is worth in paintings. A mouse with a wheel that clicks goes one on for each click. */
export function scrolled(e) {
  const by = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? 'Y' : 'X', delta = e['delta' + by], raw = e['wheelDelta' + by] ?? 0;
  if (e.deltaMode || (raw && raw % 120 === 0 && Math.abs(raw + 3 * delta) > 1)) return Math.sign(delta);
  return delta / 100;
}
