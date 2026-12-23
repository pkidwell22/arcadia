// Films: the pure parts. Which Arcadia items are films, where the app plays one from, what the strip under the player says
// about a render, and when a new version may take the old one's place. No React and no imports, so anything can use it.
export const VIDEO_LABEL = 'Video';
export const VIDEOS_KIND = 'video';
export const isVideo = item => Boolean(item && item.kind === 'file' && (item.subtype === 'video' || /\.(mp4|m4v|mov|webm)$/i.test(String(item.filename ?? ''))));

// The app streams a file from this Mac, or through the gateway it is on, with seeking and no limit on length. The web view
// has an address of its own for each file, and has to be asked for it.
export async function videoSource(path, {connectionId = 'local', profile = 'default'} = {}, bridge = globalThis.window?.hermesDesktop) {
  if (typeof bridge?.getGatewayFileStreamUrl === 'function') return bridge.getGatewayFileStreamUrl({path, connectionId, profile});
  const file = encodeURIComponent(path);
  if (!connectionId || connectionId === 'local') return `hermes-media://stream/${file}`;
  return `hermes-media://remote/${file}?connectionId=${encodeURIComponent(connectionId)}&profile=${encodeURIComponent(profile)}`;
}

export function clock(seconds) {
  const all = Math.max(0,Math.round(Number(seconds) || 0)), h = Math.floor(all / 3600), m = Math.floor(all / 60) % 60, s = String(all % 60).padStart(2,'0');
  return h ? `${h}:${String(m).padStart(2,'0')}:${s}` : `${m}:${s}`;
}
export function timeLeft(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return null;
  if (seconds < 10) return 'a few seconds left';
  if (seconds < 90) return `about ${Math.round(seconds / 10) * 10} seconds left`;
  if (seconds < 5400) return `about ${Math.round(seconds / 60)} minutes left`;
  return `about ${Math.round(seconds / 3600)} hours left`;
}
const TOOL = {baku:'Baku', filmcraft:'FilmCraft', hyperframes:'HyperFrames'};
// {title, detail, share} for the strip; share is 0..1, or null when nothing says how much there is to do.
export function renderLine(render) {
  if (!render) return null;
  const by = TOOL[render.tool] ?? 'The render', what = render.label ? `${render.label}: ` : '';
  if (render.state === 'failed') return {title:`${what}${by} stopped before it was done`, detail:render.message ?? null, share:null, bad:true};
  if (render.state === 'stopped') return {title:`${what}${by} stopped before it was done`, detail:'Nothing was saved. The film is as it was.', share:null, bad:true};
  const done = Math.max(0,render.done || 0), total = render.total > 0 ? render.total : null;
  const count = total ? `Frame ${Math.min(done,total)} of ${total}` : done ? `Frame ${done}` : null;
  return {title:`${what}${render.tool === 'filmcraft' ? 'FilmCraft is exporting' : `${by} is rendering`}`,
    detail:[count,timeLeft(render.secondsLeft)].filter(Boolean).join(' · ') || null, share:total && done ? Math.min(1,done / total) : null, bad:false};
}

// A newer version replaces the one on the stage at once when nothing plays; else at a pause, or when asked for.
export const swapNow = ({playing, asked = false}) => asked || !playing;
// Where the new version starts: the same moment, or its last one if it is shorter.
export const sameMoment = (at, duration) => Math.min(Math.max(0,at || 0),Math.max(0,(duration || 0) - .05));

// History says what a version was for, in the words the agent saved it with.
export function versionRows(rows, revisions) {
  const was = new Map((Array.isArray(revisions) ? revisions : []).map(row => [row.version,row.provenance ?? {}]));
  return rows.map(row => { const {draft, instruction} = was.get(row.version) ?? {}; return {...row, reason:[draft ? 'Draft' : null,instruction || (draft ? null : row.reason)].filter(Boolean).join(': ')} });
}

// What Edit with Hermes puts in the message box. The moment it was stopped at is most likely the one meant.
export const filmRequest = (title, id, at = 0) => `Change my film “${title}” in Arcadia (${id})${at >= 1 ? `, at ${clock(at)}` : ''}: `;

// After a Hermes tool starts, when to look whether it is rendering this film: a command takes a moment to begin.
export const LOOKS_AFTER_START = [1500,4000,8000,15000,30000];
