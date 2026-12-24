// What a site's (or a film's) card in a reply points at and says, without React (site-card.mjs draws it), so it is tested in Node.
const LINE = /^::(site|video)\{id="(fl_[A-Za-z0-9_-]{4,64})" version="([1-9][0-9]{0,5})"(?: title="[^"\n{}]{0,200}")?\}$/;
export function parseSiteCard(source) {
  const hit = typeof source === 'string' ? LINE.exec(source.trim()) : null;
  return hit && {id:hit[2], version:Number(hit[3]), ...(hit[1] === 'video' ? {film:true} : {})};
}
// file: undefined while it is read, null when Artifacts does not have it.
export function siteCardView(card, file, elsewhere = false) {
  const kind = card?.film ? 'Video' : 'Site';
  if (!card) return {open:false, title:'', line:'Site not available'};
  if (elsewhere) return {open:false, title:kind, line:'Opens on the connection it was made on'};
  if (file === undefined) return {open:false, title:'', line:kind};
  if (!file) return {open:false, title:'', line:`${kind} not available`};
  return {open:true, title:file.title || (card.film ? 'Untitled film' : 'Untitled site'), line:file.headVersion > card.version ? `${kind} · Changed since` : kind};
}
