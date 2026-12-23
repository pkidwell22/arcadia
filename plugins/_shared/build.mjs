// What the plugins' build files share: where esbuild comes from, and how src/ becomes the one file Hermes loads.
// esbuild is the one in a Hermes Desktop checkout; nothing is installed. Paths in the output are relative to the
// plugin, so a build gives the same bytes wherever it is run from.
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join } from 'node:path';

const repo = fileURLToPath(new URL('../..',import.meta.url));
const checkouts = [join(repo,'app/apps/desktop'), join(homedir(),'.hermes/hermes-agent/apps/desktop')];
export const desktop = process.env.HERMES_DESKTOP_SOURCE || checkouts.find(at => existsSync(join(at,'node_modules'))) || checkouts[1];
export const externals = ['react','react/jsx-runtime','@hermes/plugin-sdk'];   // the only imports the plugin loader provides
export const esbuild = () => createRequire(join(desktop,'package.json'))('esbuild');
export async function bundleInto(folder, write = true) {
  const out = join(folder,'plugin.js');
  const result = await esbuild().build({entryPoints:[join(folder,'src/index.mjs')], outfile:out, absWorkingDir:folder, bundle:true, format:'esm', target:'es2022', external:externals, write, legalComments:'none', loader:{'.webp':'dataurl'}, logLevel:'warning'});
  return {out, result};
}
