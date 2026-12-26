// The Hermes girl of the app's opening screen (hermes-girl.webp, 560 px, in the app's scripts/personal): the greeting's
// own drawing at rest, by the plugin's own code. After build.py, then in the app: node scripts/personal/boot-splash.mjs
//   node source/opening.mjs <out.png> [<plugin.js>]      then: cwebp or Pillow, with its alpha
import {createRequire} from 'node:module'
import {readFileSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const [out, from = fileURLToPath(new URL('../desktop/plugin.js', import.meta.url))] = process.argv.slice(2), code = readFileSync(from, 'utf8')
const part = (start, end) => { const a = code.indexOf(start), b = code.indexOf(end, a); if (a < 0 || b < 0) throw Error(`the greeting is written in another way now: ${start}`); return code.slice(a, b) }
const line = start => part(start, '\n')
const {chromium} = createRequire(fileURLToPath(new URL('../../../app/apps/desktop/package.json', import.meta.url)))('@playwright/test')
const browser = await chromium.launch({executablePath: process.env.CHROMIUM_SHELL || join(homedir(), '.cache/puppeteer/chrome-headless-shell/mac_arm-154.0.8037.57/chrome-headless-shell-mac-arm64/chrome-headless-shell')})
const page = await browser.newPage()
await page.addScriptTag({content: `${line('const ASSET =')}\n${line('const colors =')}\n${part('const sprites =', 'function canvas(')}\n${line('function canvas(')}\n${part('function prepare(', 'function Settings(')}\nObject.assign(globalThis,{ASSET,prepare,draw,canvas,sprites})`})
const url = await page.evaluate(async () => {
  const images = {}; for (const [mask] of sprites) { images[mask] = new Image(); images[mask].src = ASSET[mask]; await images[mask].decode() }
  const node = canvas(), work = canvas(), art = {node, work, ctx: node.getContext('2d'), buffer: work.getContext('2d'), inks: {}, depthX: 0, depthY: 0, inputX: 0, inputY: 0}
  prepare(art, 560, images); draw(art); return node.toDataURL('image/png')
})
writeFileSync(out, Buffer.from(url.split(',')[1], 'base64')); await browser.close()
