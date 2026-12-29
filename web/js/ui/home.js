/* The first screen: start something new, or carry on */
import * as store from '../core/store.js';
import { layout, sizeFor } from '../core/project.js';
import { uid, clone, fmtTime, fmtSize } from '../core/util.js';
import { blankProject } from '../core/editor.js';
import { el, btn, icon, menu, ask, askText, toast } from './dom.js';
import { LOGO } from './icons.js';
import { tidyStore, work } from './actions.js';
import { loadAssets } from './assets.js';
import { saver, pickFiles, hold } from '../core/host.js';

const SHAPES = [['Automatic', 0, 0, 'Takes the shape of your first clip'], ['9:16', 9, 16, 'TikTok, Reels, Shorts'], ['16:9', 16, 9, 'YouTube'], ['1:1', 1, 1, 'Square post'], ['4:5', 4, 5, 'Portrait post']];
const when = t => { const d = new Date(t), n = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), k = Math.round((day(n) - day(d)) / 864e5); return k === 0 ? 'Today, ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : k === 1 ? 'Yesterday' : d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() !== n.getFullYear() ? { year: 'numeric' } : {}) }); };
const lengthOf = p => { try { return layout(p).total; } catch { return 0; } };

export class Home {
  constructor(root, app) {
    this.app = app; this.root = root; root.className = 'home'; this.list = el('div', { class: 'projects' });
    const start = (a, b) => app.start(a ? { w: sizeFor(a, b)[0], h: sizeFor(a, b)[1] } : null);
    root.append(el('div', { class: 'hwrap' },
      el('header', { class: 'htop' }, el('span', { class: 'logo', html: LOGO }), el('h1', {}, 'VideoPro')),
      el('section', { class: 'hnew', 'aria-label': 'New project' }, el('button', { type: 'button', class: 'newb', onclick: () => app.start(null, true) }, icon('plus'), el('b', {}, 'New project'), el('span', {}, 'Choose videos and photos to begin')), el('div', { class: 'shapes' }, SHAPES.map(([n, a, b, hint]) => el('button', { type: 'button', title: hint, onclick: () => start(a, b) }, el('i', { style: a ? `width:${a * 34 / Math.max(a, b)}px;height:${b * 34 / Math.max(a, b)}px` : 'width:26px;height:26px;border-style:dashed' }), el('b', {}, n), el('small', {}, hint))), el('button', { type: 'button', title: 'Videos and photos side by side', onclick: () => app.start(null, 'split') }, icon('layouts'), el('b', {}, 'Split screen'), el('small', {}, 'Several side by side')))),
      el('div', { class: 'hrow' }, el('h2', {}, 'Projects'), btn({ icon: 'box', text: 'Open a backup', cls: 'link', on: () => this.restore() })), this.list, el('footer', { class: 'hfoot' }, btn({ text: 'About VideoPro', cls: 'link', on: () => import('./about.js').then(m => m.about()) }))));
    this.fill(); this.busy = 0; setTimeout(() => { if (!this.busy) tidyStore().catch(() => {}); }, 1500);
  }
  async fill() {
    let all; try { all = (await store.all('projects')).sort((a, b) => b.updated - a.updated); } catch (e) { this.list.replaceChildren(el('p', { class: 'note' }, 'The saved projects could not be read: ' + e.message)); return; }
    if (!all.length) { this.list.replaceChildren(el('p', { class: 'note none' }, 'Nothing here yet. Projects save themselves while you work and stay on this device.')); return; }
    this.list.replaceChildren(...all.map(p => {
      const open = () => this.app.openProject(p.id), more = e => { e.stopPropagation(); e.preventDefault(); menu([{ text: 'Open', icon: 'film', on: open }, { text: 'Rename', icon: 'edit', on: async () => { const n = await askText('Name of the project', p.name); if (n) { p.name = n; await store.put('projects', p.id, p); this.fill(); } } }, { text: 'Make a copy', icon: 'dup', on: async () => { const c = clone(p); c.id = uid(); c.name = p.name + ' copy'; c.created = c.updated = Date.now(); await store.put('projects', c.id, c); this.fill(); } }, { text: 'Save a backup', icon: 'box', on: () => this.backup(p) }, null, { text: 'Delete', icon: 'trash', danger: true, on: async () => { if (await ask('Delete this project?', `“${p.name}” will be gone for good. Your original videos and photos are not touched.`, 'Delete', true)) { await store.del('projects', p.id); toast('Project deleted'); this.fill(); tidyStore().catch(() => {}); } } }], e.type === 'contextmenu' ? { x: e.clientX, y: e.clientY } : e.currentTarget); };
      return el('div', { class: 'proj', oncontextmenu: more }, el('button', { type: 'button', class: 'cover', 'aria-label': 'Open ' + p.name, onclick: open }, p.cover ? el('img', { src: p.cover, alt: '' }) : icon('film'), el('time', {}, fmtTime(lengthOf(p)))), el('div', { class: 'pinfo' }, el('b', {}, p.name), el('small', {}, when(p.updated))), btn({ icon: 'more', tip: 'More', cls: 'tiny', on: more }));
    }));
  }
  /* the project and its files as one file, see core/backup.js */
  async backup(p) {
    const name = (p.name || 'Video').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim().slice(0, 80) || 'Video'; let s = null;
    try { s = await saver(name + '.videopro'); } catch (e) { toast(e.message, { kind: 'bad', ms: 8000 }); } if (!s) return;
    const { writeBackup } = await import('../core/backup.js'), r = await work('Saving a backup', async (onProgress, signal) => { try { const b = await writeBackup(p, s, { onProgress, signal }); await s.close(); return b; } catch (e) { await Promise.resolve(s.abort()).catch(() => {}); throw e; } }, { hint: 'The project and all its videos, photos and sounds go into one file.' }); if (!r) return;
    if (r.lost.length) toast(`Backup saved, but ${r.lost.length === 1 ? '“' + r.lost[0] + '” is' : r.lost.length + ' files are'} missing in it: moved or deleted since.`, { kind: 'bad', ms: 10000 }); else toast(`Backup saved, ${fmtSize(r.size)}`);
  }
  async restore() {
    let f; try { [f] = await pickFiles('.videopro', false); } catch (e) { toast(e.message, { kind: 'bad' }); } if (!f) return; this.busy++; const free = await hold('backup ' + uid());                 // so another tab doesn't tidy its files away
    try { const { readBackup } = await import('../core/backup.js'), id = await work('Opening the backup', (onProgress, signal) => readBackup(f, { onProgress, signal })); if (!id) return; await loadAssets().catch(() => {}); await this.app.openProject(id); } finally { this.busy--; free?.(); }
  }
  destroy() { this.root.replaceChildren(); this.root.className = ''; }
}
export { blankProject };
