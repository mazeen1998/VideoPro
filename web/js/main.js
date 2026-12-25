/* Starts VideoPro and connects its parts */
import './core/trouble.js';
import { ed, blankProject } from './core/editor.js';
import { Player } from './core/player.js';
import * as store from './core/store.js';
import { pref } from './core/store.js';
import { debounce } from './core/util.js';
import { kind, phone, touch, jobs, onHost, droppedFiles, call, hold } from './core/host.js';
import { Stage } from './ui/stage.js';
import { Desk, Phone, shortcuts } from './ui/screen.js';
import { Home } from './ui/home.js';
import { makeActions } from './ui/actions.js';
import { loadAssets, luts, onFont } from './ui/assets.js';
import { el, toast, closeMenu, ask } from './ui/dom.js';

/* a phone keeps its own layout when it lies on its side */
const root = document.getElementById('app'), wide = () => innerWidth >= 960 && !(touch && Math.min(screen.width, screen.height) < 600);
const app = {
  screen: null, homeView: null,
  /* ---------- between the two screens ---------- */
  async home() {
    if (ed.p && !(await app.leave()) && !(await ask('Your last changes are not saved', 'Make some room on this device and try again, or leave without them.', 'Leave', true))) return; app.player.src.forget();
    app.screen?.destroy(); app.screen = null; if (ed.p) ed.close(); app.free?.(); app.free = null; app.homeView?.destroy(); app.homeView = new Home(root, app); if (location.hash) history.replaceState(null, '', location.pathname + location.search); document.title = 'VideoPro';
  },
  /* a picture for the project's card, and everything saved */
  async leave() { if (!ed.p) return true; try { const c = await app.player.cover(); if (c && ed.p) ed.cover = c; } catch { /* the old one stays */ } return ed.saveNow(); },
  async openProject(id) { const p = await store.get('projects', id); if (!p) { toast('This project could not be found', { kind: 'bad' }); return; } await app.edit(p); },
  async start(size, pick) { const d = new Date(), p = await blankProject({ name: 'Video ' + d.toLocaleDateString([], { day: 'numeric', month: 'short' }), ...(size || {}) }); if (size) p.auto = false; await app.edit(p); if (pick === 'split') app.screen?.library('split'); else if (pick) app.act.add(); },
  async edit(p) {
    if (app.holds !== p.id || !app.free) { const f = await hold(p.id); if (!f) { toast('This project is already open in another tab. Close it there first.', { kind: 'bad', ms: 8000 }); if (!app.homeView && !app.screen) app.home(); return; } app.free?.(); app.free = f; app.holds = p.id; }
    app.homeView?.destroy(); app.homeView = null; app.show(); try { await ed.open(p); } catch (e) { toast('This project could not be opened: ' + e.message, { kind: 'bad', ms: 9000 }); app.home(); return; } history.replaceState(null, '', '#' + p.id); document.title = p.name + ' – VideoPro'; if (wantsCut()) app.startCut().catch(() => {}); },
  /* builds the layout that fits the window */
  show() { app.screen?.destroy(); was = wide(); app.screen = was ? new Desk(root, app) : new Phone(root, app); app.stage.redraw(); },
  /* takes the other layout when the window has become wide or narrow, but not while the picture has the whole screen */
  fit() { if (!app.screen || app.screen.alone || wide() === was) return; app.show(); ed.emit('open'); ed.emit('select'); },
  /* background removal is loaded the first time a clip asks for it */
  startCut() {
    return app.cutting || (app.cutting = (async () => { const { makeCutter } = await import('./ui/cutout.js'); const make = await makeCutter(); app.player.makeCut = make; app.player.src.cutter = make(app.player.comp.g); app.player.src.forget(); app.player.draw(); })().catch(e => { app.cutting = null; throw e; }));
  }
};
let was = wide();
const wantsCut = app.wantsCut = () => !!ed.p && [...ed.p.main, ...ed.p.items].some(c => c.cut?.on);

/* ---------- keys ---------- */
const typing = e => /^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable;
let quick = 1;
addEventListener('keydown', e => {
  if (!app.screen || !ed.p || document.querySelector('#layer .backdrop:not(.out)') || typing(e)) return; const k = e.key, c = e.ctrlKey || e.metaKey, s = e.shiftKey, f = 1 / ed.p.fps, { act, player, screen } = app, low = k.toLowerCase(), go = fn => { e.preventDefault(); fn(); };
  if (c) {
    const m = { z: () => (s ? act.redo() : act.undo()), y: act.redo, c: act.copy, x: act.cutOut, v: act.paste, d: () => ed.duplicate(), b: () => act.split(s), e: act.export, s: () => { ed.saveNow().then(ok => { if (ok) toast('Saved', { ms: 1200 }); }); }, a: () => ed.select([...ed.L.main, ...ed.L.items].map(r => r.c.id)), arrowleft: () => step(-1), arrowright: () => step(1) }[low]; if (m) go(m); return;
  }
  if (e.altKey) return;
  const m = { ' ': () => player.toggle(), s: () => act.split(s), q: () => ed.trimHere('l'), w: () => ed.trimHere('r'), delete: () => ed.remove(), backspace: () => ed.remove(), k: () => ed.toggleKey(), m: () => ed.mark(), c: () => { const t = ed.one?.c.type; if (t === 'video' || t === 'image') act.crop(ed.one.c.id); }, n: () => screen.snapBtn?.click(), f: () => screen.fullview(), home: () => ed.seek(0), end: () => ed.seek(ed.total), arrowleft: () => ed.seek(ed.t - (s ? 1 : f)), arrowright: () => ed.seek(ed.t + (s ? 1 : f)), arrowup: () => ed.hop(-1), arrowdown: () => ed.hop(1), '+': () => screen.tl.zoom(1.4), '=': () => screen.tl.zoom(1.4), '-': () => screen.tl.zoom(1 / 1.4), z: () => { if (s) screen.tl.fit(); }, '?': shortcuts, j: () => ed.seek(ed.t - 1), l: () => { quick = player.playing ? Math.min(4, quick * 2) : 1; player.play(ed.t, quick); }, escape: () => { if (screen.alone) screen.fullview(false); else ed.select(null); } }[low]; if (m) go(m);
});
/* jumps from clip to clip and selects it */
function step(d) { const L = ed.L.main; if (!L.length) return; const r = ed.one && L.includes(ed.one) ? ed.one : ed.mainRow(), n = L[Math.min(L.length - 1, Math.max(0, r.i + d))]; ed.select(n.c.id); ed.seek(n.start); }
/* a button that was clicked with the mouse shouldn't answer the space bar afterwards */
addEventListener('pointerup', e => { const b = e.target.closest?.('.desk button, .phone button'); if (b && !e.target.closest('.dialog, .menu')) setTimeout(() => { if (document.activeElement === b) b.blur(); }); });

/* ---------- files dropped on the window ---------- */
const files = e => [...(e.dataTransfer?.types || [])].includes('Files'), spot = e => app.screen?.tl?.dropAt(e.clientX, e.clientY, 'v', 3);
addEventListener('dragover', e => { if (!files(e)) return; e.preventDefault(); if (ed.p) spot(e); document.body.classList.add('filedrop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) { document.body.classList.remove('filedrop'); app.screen?.tl?.dropEnd(); } });
addEventListener('drop', async e => { if (!files(e)) return; e.preventDefault(); document.body.classList.remove('filedrop'); const at = ed.p ? spot(e) : null; app.screen?.tl?.dropEnd(); const l = droppedFiles(e.dataTransfer); if (!ed.p) await app.start(null); app.act.dropped(await l, at); });

/* ---------- leaving, coming back, changing size ---------- */
document.addEventListener('visibilitychange', async () => {
  if (!ed.p) return; if (jobs) { ed.save.flush(); return; }                                       // an export goes on, and needs the video chip for itself
  if (!document.hidden) { app.player.draw(); return; }
  app.player.pause(); ed.save.flush(); await app.leave(); if (phone && document.hidden) app.player.src.forget();       // another app may need the video chip
});
addEventListener('pagehide', () => ed.save.flush());
addEventListener('beforeunload', e => { ed.save.flush(); if (kind === 'web' && (jobs || (ed.p && ed.failed))) e.preventDefault(); });        // the Windows app asks by itself
addEventListener('resize', debounce(() => { const a = document.activeElement; if (!(a?.tagName === 'INPUT' && a.closest('.menu'))) closeMenu(); app.fit(); }, 120));      // the keyboard of a phone also changes the size
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && app.screen?.alone) app.screen.fullview(false); });
document.addEventListener('contextmenu', e => { if (!typing(e)) e.preventDefault(); });
onHost('back', () => { const top = [...document.querySelectorAll('#layer .backdrop:not(.out)')].pop(); if (top) { top.querySelector('.dhead .btn, .dfoot .btn')?.click(); return true; } if (document.querySelector('.menu')) { closeMenu(); return true; } if (app.screen?.back?.()) return true; if (app.screen) { app.home(); return true; } return false; });
onHost('closing', () => app.leave());
onHost('files', l => { (async () => { if (!ed.p) await app.start(null); app.act.dropped(l); })(); });
/* what the app around the page is busy with, or an empty text when it is done; bad: something went wrong */
let waiting = null; onHost('wait', d => { waiting?.close(); waiting = d.text ? toast(d.text, d.bad ? { kind: 'bad', ms: 8000 } : { ms: 0 }) : null; if (d.bad) waiting = null; });

async function boot() {
  document.documentElement.classList.add(kind);
  if (!isSecureContext) { root.replaceChildren(el('div', { class: 'sorry' }, el('h1', {}, 'VideoPro needs a secure address'), el('p', {}, 'Browsers only let a page work with video when its address begins with https, or when it runs on this same computer (http://localhost). Ask whoever runs this server to switch https on.'))); return; }
  if (!('VideoDecoder' in window) || !('VideoEncoder' in window) || !document.createElement('canvas').getContext('webgl2')) { root.replaceChildren(el('div', { class: 'sorry' }, el('h1', {}, 'VideoPro can’t run here'), el('p', {}, kind === 'android' ? 'Update “Android System WebView” and Chrome in the Play Store, then open VideoPro again.' : kind === 'web' ? 'It needs an up-to-date Google Chrome or Microsoft Edge, with graphics acceleration switched on in its settings.' : 'It needs the latest Windows updates and a working graphics driver.'))); return; }
  const canvas = el('canvas'); app.player = new Player(ed, canvas); app.act = makeActions(app); app.stage = new Stage({ canvas, act: app.act }); app.stage.attach(app.player);
  app.player.comp.luts = luts; onFont(() => { app.player.comp.fontRev++; app.player.draw(); }); await loadAssets().catch(() => {});
  let full = -1e9; ed.on('savefail', () => { if (performance.now() - full > 15000) { full = performance.now(); toast('The project could not be saved. Check that this device has free space.', { kind: 'bad', ms: 9000 }); } });
  let told = 0; ed.on('trouble', e => { console.warn(e); if (performance.now() - told > 15000) { told = performance.now(); toast('Some pictures could not be shown: ' + (e.message || e), { kind: 'bad', ms: 6000 }); } }); ed.on('change', () => { if (ed.p) document.title = ed.p.name + ' – VideoPro'; });
  ed.on('history', debounce(() => { if (ed.p && !ed.cover && ed.total && !app.player.playing) app.leave(); }, 2500));
  navigator.storage?.persist?.().catch(() => {}); root.replaceChildren();
  const id = location.hash.slice(1); if (id && (await store.keys('projects').catch(() => [])).includes(id)) await app.openProject(id); else app.home();
  window.videopro = { app, ed, pref };                       // for the test pages and the app around this page
  document.documentElement.classList.add('ready'); if (kind !== 'web') call('ready').catch(() => {});      // files opened with the app come now
}
boot().catch(e => { console.error(e); root.replaceChildren(el('div', { class: 'sorry' }, el('h1', {}, 'VideoPro could not start'), el('p', {}, e.message))); });
