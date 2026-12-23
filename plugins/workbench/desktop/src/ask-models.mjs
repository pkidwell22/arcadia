// Which model answers an Ask (CONTRACT.md section 9). While the backend offers ask.models.v1, the Ask rail lists the
// models this profile can use (GET /ask/models: the app's own chat model list, signed-in providers only), shows the
// chosen one beside Send, and sends each question to it through POST /ask. Every rail opens on the profile's main model;
// another choice lasts while that rail is open and is never stored. Without
// the capability, or with no models, nothing here shows and Ask keeps llm.oneshot.
// Pure (no React), so every rule here is tested without an app; the control itself is model-picker.mjs.
import { askFailure } from './ask.mjs';

export const CAN_CHOOSE = 'ask.models.v1';
const NAME = 200;
const LIST_MS = 5 * 60_000;        // one answer of GET /ask/models stands this long per owner

const clean = value => (typeof value === 'string' && value.trim() && value.length <= NAME ? value.trim() : '');

// GET /ask/models → {models:[{provider, providerName, model}], default:{provider, model} | null}. Anything malformed is
// left out; a default that is not in the list is no default.
export function cleanModels(out) {
  const models = [], seen = new Set();
  for (const row of Array.isArray(out?.models) ? out.models : []) {
    const provider = clean(row?.provider), model = clean(row?.model);
    if (!provider || !model || seen.has(`${provider}\u0000${model}`)) continue;
    seen.add(`${provider}\u0000${model}`);
    models.push({provider, providerName:clean(row.providerName) || provider, model});
  }
  const listed = choice => Boolean(choice) && models.some(row => row.provider === choice.provider && row.model === choice.model);
  const fallback = {provider:clean(out?.default?.provider), model:clean(out?.default?.model)};
  return {models, default:listed(fallback) ? fallback : null};
}
// The model a question goes to: the one chosen in this rail, while it is still listed; else the main model; else the first.
export function pickModel(list, picked = null) {
  const find = choice => (choice ? list?.models?.find(row => row.provider === choice.provider && row.model === choice.model) ?? null : null);
  return find(picked) ?? find(list?.default) ?? list?.models?.[0] ?? null;
}
// Grouped by provider, in the order listed.
export function groupModels(models = []) {
  const groups = [];
  for (const row of models) {
    const last = groups.at(-1);
    if (last && last.provider === row.provider) last.models.push(row);
    else groups.push({provider:row.provider, providerName:row.providerName, models:[row]});
  }
  return groups;
}

// The chat picker's own preferences (app: src/personal/model-prefs.ts): stars, folded providers, the Edit models list.
// An app without that bridge: the stars and folds it saved are read, a fold is kept for this session, stars are not changed.
const LOCAL_FOLDS = new Set(), saved = key => { try { const list = JSON.parse(globalThis.localStorage?.getItem(key) ?? '[]'); return Array.isArray(list) ? list.filter(x => typeof x === 'string') : [] } catch { return [] } };
export function modelPrefs(groups, scope = globalThis) {
  const bridge = scope.hermesModelPrefs, providers = groups.map(group => ({slug:group.provider, name:group.providerName, models:group.models.map(row => row.model)}));
  if (typeof bridge?.rows === 'function') return {favorites:bridge.favorites(providers), folded:bridge.collapsed(), rows:bridge.rows(providers), canStar:true, star:bridge.toggleFavorite, fold:bridge.toggleCollapsed, subscribe:bridge.subscribe};
  const folds = new Set(saved('hermes.desktop.collapsed-providers'));
  for (const slug of LOCAL_FOLDS) if (folds.has(slug)) folds.delete(slug); else folds.add(slug);
  return {favorites:saved('hermes.desktop.favorite-models'), folded:[...folds], rows:null, canStar:false, star:null, subscribe:null,
    fold:slug => { if (LOCAL_FOLDS.has(slug)) LOCAL_FOLDS.delete(slug); else LOCAL_FOLDS.add(slug) }};
}
const keyOf = row => `${row.provider}::${row.model}`;
export const FAVORITES = '*favorites';
// The picker's sections, as the chat's picker lays them out: the starred models first, in the order they were starred;
// then each provider with the models turned on for it (its starred ones are above, not twice; the one in use is always
// there), folded when the user folded it. A provider pressed at the side shows all of its rows, open; the star shows the
// starred ones. A search looks through every model of every provider, in its provider's place.
export function arrangeModels(groups, {query = '', only = null, name = id => id, prefs = {favorites:[], folded:[], rows:null}, chosen = null} = {}) {
  const plain = text => String(text).toLowerCase().replace(/[-_.:/\s]+/g,' '), words = plain(query).split(' ').filter(Boolean), searching = words.length > 0;
  const facts = new Map((prefs.rows ?? []).map(row => [`${row.provider}::${row.id}`,row])), stars = new Set(prefs.favorites);
  const used = (row, fact) => Boolean(chosen) && row.provider === chosen.provider && (row.model === chosen.model || Boolean(fact?.ids.includes(chosen.model)));
  const listed = groups.map(group => ({...group, models:group.models.filter(row => !prefs.rows || facts.has(keyOf(row))).map(row => { const fact = facts.get(keyOf(row));
    return {...row, starred:stars.has(keyOf(row)), used:used(row,fact), on:fact ? fact.on : true, siblings:fact?.ids.slice(1) ?? []} })}));
  const sections = [];
  if (!searching && (!only || only === FAVORITES)) {
    const at = new Map(listed.flatMap(group => group.models).map(row => [keyOf(row),row])), models = prefs.favorites.map(key => at.get(key)).filter(Boolean);
    if (models.length) sections.push({key:FAVORITES, label:'Favorites', favorites:true, folded:false, models});
  }
  if (only === FAVORITES && !searching) return sections;
  for (const group of listed) {
    if (!searching && only && group.provider !== only) continue;
    const models = group.models.filter(row => { if (searching) { const text = plain(`${name(row.model)} ${row.model} ${group.providerName}`); return words.every(word => text.includes(word)) }
      return (row.on || row.used) && (only || !row.starred) });
    if (models.length) sections.push({key:group.provider, label:group.providerName, favorites:false, folded:!searching && !only && prefs.folded.includes(group.provider), models});
  }
  return sections;
}
// Two letters for a provider the theme has no logo for, as the main chat's picker makes them.
export function monogram(name) {
  const words = String(name).split(/[^A-Za-z0-9]+/).filter(Boolean);
  return (words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? String(name)).slice(0,2)).toUpperCase();
}

// One answer per owner for a few minutes; a failed read is not kept.
const lists = new Map();
export const keptModels = api => lists.get(api.cacheKey?.() ?? 'one')?.promise ?? null;
export function loadModels(api, {fresh = false} = {}) {
  const key = api.cacheKey?.() ?? 'one', kept = lists.get(key);
  if (!fresh && kept && Date.now() - kept.at < LIST_MS) return kept.promise;
  const promise = api.get('/ask/models').then(cleanModels);
  lists.set(key,{at:Date.now(), promise});
  promise.catch(() => { if (lists.get(key)?.promise === promise) lists.delete(key) });
  return promise;
}
export const forgetModels = () => lists.clear();

// Why POST /ask gave no answer, in one plain sentence: the backend's own sentence for what it refused or what the
// model did; "could not be reached" when the connection failed; never a guess. null: stopped on purpose.
const SAID = new Set(['model_failed','unknown_model','size_limit','invalid_input','unavailable']);
export function askRouteFailure(problem) {
  if (problem?.name === 'AbortError') return null;
  if (SAID.has(problem?.code) && typeof problem.message === 'string' && problem.message.trim()) return problem.message.trim();
  if (problem?.unreachable || problem?.code === 'offline' || problem?.code === 'busy') return 'The model could not be reached.';
  return askFailure(problem);
}
