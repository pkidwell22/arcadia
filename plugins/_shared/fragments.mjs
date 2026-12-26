// The painting fragments, with their pictures in the bundle. build.mjs turns the library's list into this module's import.
import LIST from './fragments/fragments.json';
export { pickFragment } from './fragments-pick.mjs';
export const FRAGMENTS = Object.fromEntries(LIST.map(f => [f.id,f]));
export { LIST };
