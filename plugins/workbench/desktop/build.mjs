// Bundle src/ into the one file Hermes Desktop loads: plugin.js.
import { fileURLToPath } from 'node:url';
import { bundleInto } from '../../_shared/build.mjs';

export { desktop, externals } from '../../_shared/build.mjs';
export const bundle = write => bundleInto(fileURLToPath(new URL('.',import.meta.url)), write);
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log((await bundle()).out);
