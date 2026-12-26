// What the plugins' build files share: where esbuild comes from, and how src/ becomes the one file Hermes loads.
// esbuild is the one in a Hermes Desktop checkout; nothing is installed. Paths in the output are relative to the
// plugin, so a build gives the same bytes wherever it is run from.
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join } from 'node:path';

const repo = fileURLToPath(new URL('../..',import.meta.url));
const checkouts = [join(repo,'app/apps/desktop'), join(homedir(),'.hermes/hermes-agent/apps/desktop')];
export const desktop = process.env.HERMES_DESKTOP_SOURCE || checkouts.find(at => existsSync(join(at,'node_modules'))) || checkouts[1];
export const externals = ['react','react/jsx-runtime','@hermes/plugin-sdk'];   // the only imports the plugin loader provides
export const esbuild = () => createRequire(join(desktop,'package.json'))('esbuild');
// The list of painting fragments, each with its picture: adding one is adding an entry and a file.
const fragments = {name:'fragments', setup(b) {
  b.onLoad({filter:/[\\/]_shared[\\/]fragments[\\/]fragments\.json$/},({path}) => {
    const list = JSON.parse(readFileSync(path,'utf8')), lines = [], picture = name => { lines.push(`import p${lines.length} from './${name}.webp';`); return `p${lines.length - 1}` };
    const rows = list.map(f => `{...${JSON.stringify(f)}, src:${picture(f.id)}${f.pool ? `, poolSrc:${picture(f.pool)}` : ''}}`);
    return {contents:`${lines.join('\n')}\nexport default [${rows.join(',\n')}];`, loader:'js', resolveDir:join(path,'..')};
  });
}};
// The script of a new site's top (site-hero.mjs), into the sites skill: a site has plain scripts only.
export const siteHero = write => esbuild().build({entryPoints:[join(repo,'plugins/_shared/site-hero.mjs')], outfile:join(repo,'skills/meadows-sites/starter/hero.js'), absWorkingDir:repo, bundle:true, format:'iife', target:'es2022', write, legalComments:'none', logLevel:'warning', banner:{js:'// Sizes the name and the figure at the top of the page. Leave this file as it is; change the words in index.html.'}});
export async function bundleInto(folder, write = true) {
  const out = join(folder,'plugin.js');
  const result = await esbuild().build({entryPoints:[join(folder,'src/index.mjs')], outfile:out, absWorkingDir:folder, bundle:true, format:'esm', target:'es2022', external:externals, write, legalComments:'none', loader:{'.webp':'dataurl'}, plugins:[fragments], logLevel:'warning'});
  return {out, result};
}
