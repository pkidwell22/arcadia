// One set of line icons for all of Spaces (library, Pages, the Ask and Propose rails, Books and the reader):
// currentColor strokes of about 1.5 px on a 20 px grid, rounded caps and joins. Every control that shows one is a
// real button with an accessible name and a title tooltip; a row in a menu shows the icon beside its word.
import { createElement as h } from 'react';

const svg = (...children) => h('svg',{viewBox:'0 0 20 20', 'aria-hidden':'true', focusable:'false'},...children);
const stroke = d => h('path',{d, fill:'none', stroke:'currentColor', strokeWidth:1.5, strokeLinecap:'round', strokeLinejoin:'round'});
const line = (...paths) => svg(...paths.map(stroke));
const dot = (cx, cy, r = 1.05) => h('circle',{cx, cy, r, fill:'currentColor'});
const bullets = () => svg(...[5.5,10,14.5].map(y => stroke(`M7.5 ${y}h9`)),...[5.5,10,14.5].map(y => dot(3.9,y)));
const BUBBLE = 'M10 3.5c3.85 0 6.75 2.45 6.75 5.65S13.85 14.8 10 14.8c-.8 0-1.6-.1-2.3-.32L4.4 16.2l.75-3.05c-1.2-1-1.9-2.4-1.9-4 0-3.2 2.9-5.65 6.75-5.65z';

export const ICONS = {
  contents:bullets,
  list:bullets,
  text:() => line('M2.5 15.5 6.75 4.5 11 15.5','M4.1 11.6h5.3','M12.2 15.5l2.9-7 2.9 7','M13.2 13.2h3.8'),
  back:() => line('M16 10H4.5','M9 5.25 4.25 10 9 14.75'),
  up:() => line('M8 4.5 4.25 8.25 8 12','M4.5 8.25h6.75a4.5 4.5 0 0 1 4.5 4.5v2.75'),
  previous:() => line('M12.25 4.75 7 10l5.25 5.25'),
  next:() => line('M7.75 4.75 13 10l-5.25 5.25'),
  add:() => line('M10 4.25v11.5','M4.25 10h11.5'),
  more:() => svg(...[4.5,10,15.5].map(x => dot(x,10,1.35))),
  trash:() => line('M3.75 6h12.5','M8 6V4.25h4V6','M5.4 6l.75 10.25h7.7L14.6 6','M8.4 9v4.5','M11.6 9v4.5'),
  restore:() => line('M4.6 11.5A5.75 5.75 0 1 0 6 6.1','M5.6 3.25 5.8 6.4 8.95 6.2'),
  retry:() => line('M15.4 11.5A5.75 5.75 0 1 1 14 6.1','M14.4 3.25 14.2 6.4 11.05 6.2'),
  close:() => line('M5.25 5.25l9.5 9.5','M14.75 5.25l-9.5 9.5'),
  search:() => line('M8.75 3.75a5 5 0 1 0 0 10 5 5 0 0 0 0-10z','M12.5 12.5l3.75 3.75'),
  edit:() => line('M13.4 3.85l2.75 2.75-8.9 8.9-3.55.8.8-3.55z','M11.6 5.65l2.75 2.75'),
  done:() => line('M4.25 10.5l3.75 3.75 7.75-8.5'),
  ask:() => svg(stroke(BUBBLE),...[7.2,10,12.8].map(x => dot(x,9.15,.85))),
  newChat:() => line(BUBBLE,'M10 6.9v4.5','M7.75 9.15h4.5'),
  // Books: a passage carried on into the chat (a bubble with an arrow), and highlights sent to a Page
  // (a page with an arrow going into it).
  toChat:() => line(BUBBLE,'M7.1 9.15h5.6','M10.7 7 12.85 9.15 10.7 11.3'),
  toPage:() => line('M8 3.25h4l3.75 3.75v9.75H8','M11.75 3.25V7h3.75','M2.75 11.5h7','M7.5 9l2.5 2.5-2.5 2.5'),
  propose:() => line('M3.25 4.75h13.5','M3.25 8.75h13.5','M3.25 12.75h4.5','M14.9 10.6l2 2-4.75 4.75-2.6.6.6-2.6z'),
  history:() => line('M10 3.25a6.75 6.75 0 1 0 0 13.5 6.75 6.75 0 0 0 0-13.5z','M10 6.25V10l2.6 1.75'),
  heading:() => line('M5.5 4.5v11','M14.5 4.5v11','M5.5 10h9'),
  link:() => line('M8.6 11.4a3 3 0 0 0 4.25 0l2.5-2.5a3 3 0 0 0-4.25-4.25l-1 1','M11.4 8.6a3 3 0 0 0-4.25 0l-2.5 2.5a3 3 0 0 0 4.25 4.25l1-1'),
  code:() => line('M6.75 6 2.75 10l4 4','M13.25 6l4 4-4 4','M11.25 4.25l-2.5 11.5'),
  docLink:() => line('M9.25 16.75h-5V3.25h5l3.5 3.5v2.5','M9 3.25v3.5h3.5','M12.75 15.6a1.6 1.6 0 0 0 2.25 0l1.6-1.6a1.6 1.6 0 0 0-2.25-2.25l-.5.5','M15.15 13.4a1.6 1.6 0 0 0-2.25 0l-1.6 1.6a1.6 1.6 0 0 0 2.25 2.25l.5-.5'),
  // A link broken in two: take the attached document off the question (not a close mark).
  detach:() => line('M8.75 6l1.1-1.1a3 3 0 0 1 4.25 4.25L13 10.25','M11.25 14l-1.1 1.1a3 3 0 0 1-4.25-4.25L7 9.75','M3.5 3.5l1.75 1.75','M16.5 16.5l-1.75-1.75'),
  pin:() => line('M7.75 3.5h4.5l-.75 4.5 2.75 2.75H5.75L8.5 8z','M10 10.75v5.75'),
  pinned:() => svg(h('path',{d:'M7.75 3.5h4.5l-.75 4.5 2.75 2.75H5.75L8.5 8z', fill:'currentColor', stroke:'currentColor', strokeWidth:1.5, strokeLinejoin:'round'}),stroke('M10 10.75v5.75')),
  move:() => line('M3.25 15.25V4.75h4.5l1.5 1.75h7.5v8.75z','M7.5 11h5','M10.75 8.75 13 11l-2.25 2.25'),
  copy:() => line('M12.75 5.6V5.25a1.75 1.75 0 0 0-1.75-1.75H5.25A1.75 1.75 0 0 0 3.5 5.25V11a1.75 1.75 0 0 0 1.75 1.75h.35','M9 7.25h5.75A1.75 1.75 0 0 1 16.5 9v5.75a1.75 1.75 0 0 1-1.75 1.75H9a1.75 1.75 0 0 1-1.75-1.75V9A1.75 1.75 0 0 1 9 7.25z'),
  info:() => svg(stroke('M10 3.25a6.75 6.75 0 1 0 0 13.5 6.75 6.75 0 0 0 0-13.5z'),stroke('M10 9.25v4.5'),dot(10,6.6,.95)),
  // A part, and the corners of what is around it: take in more.
  wider:() => line('M7 3.75H3.75V7','M13 3.75h3.25V7','M3.75 13v3.25H7','M16.25 13v3.25H13','M7.75 7.75h4.5v4.5h-4.5z'),
  // An arrow on a corner of a frame: pointing at a part of a page.
  point:() => line('M8.25 8.25l8 3-3.4 1.6-1.6 3.4z','M6.25 13.75h-2.5v-10h12.5v3.5'),
  // A window with its right side taken: the side panel.
  before:() => svg(stroke('M3.25 4.25h13.5v11.5H3.25z'),h('path',{d:'M10 4.25h6.75v11.5H10z', fill:'currentColor', stroke:'none'})),
  beside:() => svg(stroke('M3.25 4.25h13.5v11.5H3.25z'),stroke('M11.25 4.25v11.5')),
  open:() => line('M8.5 4.75H4.75v10.5h10.5V11.5','M11.5 3.75h4.75V8.5','M16 4l-6.5 6.5'),
  // Books: a marker pen over a stroke (keep a passage), a note with a folded corner (a written remark), and a
  // bound notebook (the list of a book's highlights and notes).
  highlight:() => line('M12.4 3.6l4 4-6.65 6.65-4-4z','M5.75 10.25l-1.9 3.4 2.5 2.5 3.4-1.9','M11.25 16.5h5.5'),
  note:() => line('M9.75 4H5.25A1.75 1.75 0 0 0 3.5 5.75v9a1.75 1.75 0 0 0 1.75 1.75h9A1.75 1.75 0 0 0 16 14.75v-4.5','M14.55 3.55a1.5 1.5 0 0 1 2.1 2.1l-6.1 6.1-2.8.7.7-2.8z'),
  notebook:() => line('M5.5 3.25h9.25a1 1 0 0 1 1 1v11.5a1 1 0 0 1-1 1H5.5z','M8.25 3.25v13.5','M3.75 6.5h3.25','M3.75 10h3.25','M3.75 13.5h3.25','M10.75 7h2.5'),
  star:() => line('M10 3.25l2.05 4.15 4.6.67-3.32 3.24.78 4.58L10 13.73 5.89 15.89l.78-4.58L3.35 8.07l4.6-.67z'),
  starred:() => svg(h('path',{d:'M10 3.25l2.05 4.15 4.6.67-3.32 3.24.78 4.58L10 13.73 5.89 15.89l.78-4.58L3.35 8.07l4.6-.67z', fill:'currentColor', stroke:'currentColor', strokeWidth:1.5, strokeLinejoin:'round'})),
  folder:() => line('M3.25 4.5h4.75l1.5 1.75h7.25v8.25a1 1 0 0 1-1 1H4.25a1 1 0 0 1-1-1z'),
  file:() => line('M5.25 3.25h6.25l3.25 3.25v10.25H5.25z','M11.25 3.25V6.75h3.5'),
  doc:() => line('M5.25 3.25h6.25l3.25 3.25v10.25H5.25z','M11.25 3.25V6.75h3.5','M7.5 10h5','M7.5 13h3.5'),
  shelf:() => line('M2.75 16.25h14.5','M4.5 16.25V5.5h2.75v10.75','M7.25 16.25V3.75H10v12.5','M11.6 16.25l1.9-10.4 2.7.5-1.9 9.9'),
  grid:() => line('M3.75 3.75h5v5h-5z','M11.25 3.75h5v5h-5z','M3.75 11.25h5v5h-5z','M11.25 11.25h5v5h-5z'),
  upload:() => line('M10 13.5V4.25','M6.25 7.75 10 4 13.75 7.75','M3.75 13.5v2.25h12.5V13.5'),
  download:() => line('M10 4.25v9.25','M6.25 10 10 13.75 13.75 10','M3.75 13.5v2.25h12.5V13.5'),
  fork:() => line('M6.5 4.25v11.5','M6.5 9.25h3.5a3 3 0 0 0 3-3V4.25','M11.25 6l1.75-1.75L14.75 6'),
  book:() => line('M4.25 4.25h5a2 2 0 0 1 2 2v9.5a1.5 1.5 0 0 0-1.5-1.5h-5.5z','M15.75 4.25h-5a2 2 0 0 0-2 2v9.5a1.5 1.5 0 0 1 1.5-1.5h5.5z'),
  // A site: a browser window, its bar and two dots.
  site:() => svg(stroke('M3.25 4.25h13.5v11.5H3.25z'),stroke('M3.25 7.5h13.5'),dot(5.4,5.9,.8),dot(7.5,5.9,.8)),
  // A film: a frame with a play mark in it.
  film:() => line('M3.25 4.75h13.5v10.5H3.25z','M8.5 7.75v4.5l3.75-2.25z'),
  canvas:() => line('M3.75 4.25h12.5v11.5H3.75z','M3.75 7.75h12.5','M8 7.75v8'),
  sheet:() => line('M3.75 4.25h12.5v11.5H3.75z','M3.75 8h12.5','M3.75 12h12.5','M8.5 4.25v11.5'),
  deck:() => line('M3.25 4.75h13.5v8.5H3.25z','M10 13.25v3','M7 16.25h6'),
  chevronDown:() => line('M5.5 7.75 10 12.25l4.5-4.5'),
  chevronRight:() => line('M7.75 5.5 12.25 10l-4.5 4.5')
};

// `label` is the accessible name and, unless `title` says more, the tooltip.
// The way out of a view (back, close) is marked, so it can be drawn brighter than the rest.
export function IconButton({icon, label, className = '', ...rest}) {
  return h('button',{type:'button', className:`bk-icon ${className}`.trim(), 'data-way-out':icon === 'back' || icon === 'close' ? '' : undefined, 'aria-label':label, title:label, ...rest},ICONS[icon]());
}
// An icon followed by its word, for actions whose symbol alone could be misread (Retry, Continue in chat).
export function IconWord({icon, label, className = '', ...rest}) {
  return h('button',{type:'button', className:`bk-act ${className}`.trim(), ...rest},ICONS[icon](),h('span',null,label));
}
