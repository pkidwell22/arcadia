// The model a new chat in a project starts with: the chats' own picker, its list, its stars and its folds. The control and
// its rules belong to the Ask box (plugins/workbench/desktop/src/model-picker.mjs); here it reads the app's list directly.
import { host } from '@hermes/plugin-sdk';
import { createElement as h, useEffect, useMemo } from 'react';
import { ModelPicker, useAskModel } from '../../../workbench/desktop/src/model-picker.mjs';
import { pickerCss } from '../../../workbench/desktop/src/picker-style.mjs';

export const modelCss = pickerCss.replaceAll(/\.wb-ask(?![\w-])/g,'.pj-model');
// model.options → what the picker takes: every signed-in provider's models, and the main model.
export function modelsOf(out) {
  const models = [], main = String(out?.model ?? '').trim(), at = String(out?.provider ?? '').trim().toLowerCase();
  let fallback = null;
  for (const row of Array.isArray(out?.providers) ? out.providers : []) {
    const provider = String(row?.slug ?? '').trim();
    if (!provider || row.authenticated === false || provider.toLowerCase() === 'moa') continue;
    const ids = (Array.isArray(row.models) ? row.models : []).map(m => String(typeof m === 'string' ? m : m?.id ?? '').trim()).filter(Boolean);
    const mine = main && !fallback && (row.is_current || [provider,...(row.aliases ?? [])].some(a => String(a).toLowerCase() === at));
    if (mine) { if (!ids.includes(main)) ids.unshift(main); fallback = {provider, model:main} }
    for (const model of new Set(ids)) models.push({provider, providerName:String(row.name ?? '').trim() || provider, model});
  }
  return {models, default:fallback};
}
const api = {cacheKey:() => `projects ${host.state.connectionId?.get?.()} ${host.state.profile.get()}`, get:async () => modelsOf(await host.request('model.options',{explicit_only:true}))};
// The main model each time a project opens; another choice holds while its page is open, as in the Ask box.
export function useProjectModel() {
  const {models, chosen, choose, relist} = useAskModel(api,true), main = models?.default;
  useEffect(() => { window.addEventListener('focus',relist); return () => window.removeEventListener('focus',relist) },[relist]);
  const own = Boolean(chosen && !(main && main.provider === chosen.provider && main.model === chosen.model));
  return {picked:own ? {model:chosen.model, provider:chosen.provider} : null, picker:useMemo(() => (models?.models.length && chosen ? h('div',{className:'pj-model'},h(ModelPicker,{list:models, chosen, onChoose:choose})) : null),[models,chosen,choose])};
}
