/* Fonts and colour tables that people bring in themselves */
import * as store from '../core/store.js';
import { uid } from '../core/util.js';
import { parseCube } from '../render/filters.js';
import { FONTS, KNOWN_FONTS, hasFont } from '../render/text.js';
import { pickFiles } from '../core/host.js';

export const luts = new Map();                               // id -> { n, data, title }
const mine = [];                                             // names of imported fonts
let system = null, listening = () => {};
export const onFont = f => { listening = f; };

async function register(name, buf) { const f = new FontFace(name, buf); await f.load(); document.fonts.add(f); if (!mine.includes(name)) mine.push(name); }
export async function loadAssets() {
  const keys = (await store.keys('extra')).filter(k => typeof k === 'string');
  await Promise.all(keys.map(async k => {
    try { if (k.startsWith('font:')) await register(k.slice(5), await store.get('extra', k)); else if (k.startsWith('lut:')) luts.set(k.slice(4), await store.get('extra', k)); } catch (e) { console.warn(k, e.message); }
  }));
  if (mine.length) listening();
}
/* [css family, name, whose] for the font list */
export function fontList() {
  system = system || KNOWN_FONTS.filter(hasFont);
  return [...mine.map(n => [`"${n}", sans-serif`, n, 'Yours']), ...FONTS.map(([f, n]) => [f, n, 'Styles']), ...system.map(n => [`"${n}", sans-serif`, n, 'On this device'])];
}
export const fontName = css => { const f = fontList().find(x => x[0] === css); return f ? f[1] : (css || 'Font').split(',')[0].replace(/"/g, ''); };
export async function importFonts() {
  const files = await pickFiles('.ttf,.otf,.woff,.woff2', true); let last = null;
  for (const f of files) {
    const name = f.name.replace(/\.[a-z0-9]+$/i, '').replace(/["\\,]/g, '').trim() || 'Font', buf = await f.arrayBuffer();
    try { await register(name, buf); } catch { throw new Error(`${f.name} is not a font that can be used here`); }
    await store.put('extra', 'font:' + name, buf); last = `"${name}", sans-serif`;
  }
  if (last) listening(); return last;
}
export async function importLut() {
  const [f] = await pickFiles('.cube', false); if (!f) return null;
  const { n, data, title } = parseCube(await f.text()), id = uid(), l = { n, data, title: title || f.name.replace(/\.cube$/i, '') };
  luts.set(id, l); await store.put('extra', 'lut:' + id, l); return id;
}
export async function dropLut(id) { luts.delete(id); await store.del('extra', 'lut:' + id); }
