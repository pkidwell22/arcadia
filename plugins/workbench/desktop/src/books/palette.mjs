// The four highlight colours as a small row of dots: in the selection control (a dot highlights in that colour and
// makes it the one Highlight and H use), in a highlight's card (a dot changes its colour), and in the notes drawer (a
// dot shows only the highlights of that colour; pressed again, all). Each dot is a real button with its name and a
// tooltip; the pressed one has a ring.
import { createElement as h } from 'react';
import { COLORS } from './colors.mjs';

export function ColorDots({value = null, onPick, name = color => color.label, label = 'Highlight colour', className = '', disabled = false, ids = null}) {
  return h('div',{className:`bk-dots ${className}`.trim(), role:'group', 'aria-label':label, 'data-dots':''},
    ...COLORS.filter(color => !ids || ids.has(color.id)).map(color => h('button',{key:color.id, type:'button', className:'bk-dot', 'data-color':color.id, 'aria-label':name(color), title:name(color),
      'aria-pressed':value === color.id, disabled, onClick:event => onPick(color.id,event)},h('span',{className:'bk-dot__ink', 'aria-hidden':'true'}))));
}

// A highlight's colour beside its passage in the drawer: a dot that says its colour to a screen reader.
export const ColorMark = ({color}) => h('span',{className:'bk-dot__ink bk-dot__ink--mark', 'data-color':color, role:'img', 'aria-label':`${COLORS.find(row => row.id === color)?.label ?? 'Amber'} highlight`});
