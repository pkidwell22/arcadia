// The model picker's look on its own, for pages that use the control without the Ask rail.
// The colours it stands on come from the first rules of style.mjs, for the element the picker is in.
import { css } from './style.mjs';
const lines = css.split('\n'), start = lines.findIndex(line => line.startsWith('.wb,.wb-ask,.wb-chat{'));
export const pickerCss = [...lines.slice(start,start + 3),...lines.filter(line => /^\.wb-ask__(pick|model|rail|catalog|find|list|provider|fold|from|star|option|main|none|group)/.test(line))].join('\n').replaceAll('.wb,.wb-ask,.wb-chat','.wb-ask');
