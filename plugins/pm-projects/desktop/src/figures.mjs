// Which painting fragment a project has: the one picked for it in the menu, its own by name, or, for a project made
// since this was here, the library's best match. Free of React and of the pictures, so it can be tested on its own.
import { pickFragment } from '../../../_shared/fragments-pick.mjs';
import { HOME } from './logic.mjs';

const OWN = {[HOME]:'shalott'};
/** Who greets in a new chat whose page shows only its name. */
export const DEFAULT = 'sword';
const KNOWN = 'figures.known', key = id => `figure.${id}`, has = (list, id) => list.some(f => f.id === id);
const own = project => OWN[project.id] ?? OWN[project.name.trim().toLowerCase()] ?? null;

export function figureOf(storage, project, list) {
  const chosen = storage.get(key(project.id),null);
  return chosen === 'none' ? null : has(list,chosen) ? chosen : own(project);
}
export const chooseFigure = (storage, project, name) => storage.set(key(project.id),name ?? 'none');
export const isKnown = (storage, id) => id === HOME || Boolean(storage.get(KNOWN,null)?.includes(id));

/** What a project that is about to be made would get, by the same rule as `settle` below. */
export function nextFigure(storage, projects, project, list) {
  const used = [{id:HOME, name:'Home'},...projects].map(o => figureOf(storage,o,list)).filter(Boolean);
  return own({id:'', ...project}) ?? pickFragment({text:`${project.name} ${project.description ?? ''}`, used},list)?.id ?? null;
}

/** Give every new project its fragment, once. The first time, the projects that are there already are only remembered:
 *  they keep what they have, a bare name included. `projects` is the whole list, so that no two get the same while others are free. */
export function settle(storage, projects, list) {
  const known = storage.get(KNOWN,null), all = [{id:HOME, name:'Home'},...projects];
  if (!Array.isArray(known)) return void storage.set(KNOWN,projects.map(p => p.id));
  const lost = p => { const chosen = storage.get(key(p.id),null); return chosen !== null && chosen !== 'none' && !has(list,chosen) };
  const fresh = projects.filter(p => !known.includes(p.id) || lost(p));
  for (const p of fresh) {
    if (storage.get(key(p.id),null) === 'none' || figureOf(storage,p,list)) continue;
    const used = all.filter(o => o.id !== p.id).map(o => figureOf(storage,o,list)).filter(Boolean), pick = pickFragment({text:`${p.name} ${p.description ?? ''}`, used},list);
    if (pick) chooseFigure(storage,p,pick.id);
  }
  if (fresh.length) storage.set(KNOWN,[...new Set([...known,...fresh.map(p => p.id)])]);
}
