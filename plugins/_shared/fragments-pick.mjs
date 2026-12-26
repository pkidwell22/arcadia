// Which painting fragment a new thing gets. The same rule in Python: skills/meadows-sites/scripts/site.py (pick), and
// tests/plugins/shared/fragments.cases.json holds both to the same answers.
const words = text => String(text ?? '').normalize('NFKD').toLowerCase().match(/[a-z0-9]+/g) ?? [];
const stem = word => word.length > 3 ? word.replace(/ies$/,'y').replace(/s$/,'') : word;
export const matches = (fragment, text) => { const said = new Set(words(text).map(stem)); return new Set([...fragment.topics,...words(fragment.subject).filter(w => w.length > 3)].map(stem).filter(w => said.has(w))).size };

/** `used`: ids that others of its kind have, one entry a use. Least used first, then the best match, then one that is no
 *  page's own figure, then the library's order. `repeat` says another one has it already. */
export function pickFragment({text, used = []}, list) {
  const times = id => used.filter(u => u === id).length;
  const [best] = list.map((f,i) => ({f, rank:[times(f.id),-matches(f,text),f.at?.length ? 1 : 0,i]})).filter(({f}) => f.auto).sort((a,b) => { const i = a.rank.findIndex((v,n) => v !== b.rank[n]); return i < 0 ? 0 : a.rank[i] - b.rank[i] });
  return best ? {id:best.f.id, repeat:best.rank[0] > 0} : null;
}
