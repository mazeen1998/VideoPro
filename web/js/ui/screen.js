/* The editor's two layouts. A big screen has the library, the picture and the controls side by side; a phone has a row of
   tools that open sheets. Both use the same panels. */
import { ed, isMain } from '../core/editor.js';
import { VISUAL, RATIOS } from '../core/project.js';
import { fmtTime, clamp, rafThrottle } from '../core/util.js';
import { pref } from '../core/store.js';
import { lib } from '../media/media.js';
import { read } from '../media/pcm.js';
import { el, btn, icon, menu, toast, slider, select, track, vibrate, dialog, askText } from './dom.js';
import { svg, LOGO } from './icons.js';
import { Panel } from './panel.js';
import { LIBRARY, openTab } from './library.js';
import { PROPS, TABS, joined } from './props.js';
import { Timeline } from './timeline.js';
import { hushed } from '../audio/sounds.js';
import { kind, full, canSpeak } from '../core/host.js';

const NAV = [['media', 'Media'], ['split', 'Split screen'], ['audio', 'Audio'], ['text', 'Text'], ['stickers', 'Stickers'], ['effects', 'Effects'], ['filters', 'Filters'], ['trans', 'Transitions']], remembered = {};
const ratioName = p => (RATIOS.find(([, a, b]) => Math.abs(p.w / p.h / (a / b) - 1) < 0.004) || [`${p.w} × ${p.h}`])[0];

class Screen {
  constructor(root, app) {
    this.root = root; this.app = app; this.act = app.act; this.off = []; this.env = { act: app.act, player: app.player, stage: app.stage, phone: this.phone, read, draggable: (node, make, pic) => this.draggable(node, make, pic) };
  }
  listen(names, fn) { this.off.push(ed.on(names, fn)); }
  destroy() { this.app.stage.quit?.(); if (this.alone) this.fullview(false); this.off.forEach(f => f()); this.closePanels(); this.tl?.destroy(); hushed(); this.root.replaceChildren(); this.root.className = ''; }
  /* a button that follows the state of the project */
  live(b, fn, on = 'change select time playing history') { this.listen(on, rafThrottle(() => { if (ed.p && b.isConnected) fn(b); })); requestAnimationFrame(() => ed.p && fn(b)); return b; }
  clock(cls) {
    const a = el('b'), b = el('span'), t = el('div', { class: 'clock ' + cls, title: 'Hours, minutes, seconds, frames' }, a, b), draw = rafThrottle(() => { if (!ed.p) return; const s = fmtTime(ed.t + 1e-4, { frames: ed.p.fps }); if (a.textContent !== s) a.textContent = s; const e = fmtTime(ed.total, { frames: ed.p.fps }); if (b.textContent !== e) b.textContent = e; }); this.listen('time change open', draw); draw(); return t;
  }
  playBtn(cls = '') { return this.live(btn({ icon: 'play', tip: 'Play', key: 'Space', cls: 'playb ' + cls, on: () => this.app.player.toggle() }), b => { const on = this.app.player.playing; if (b.on !== on) { b.on = on; b.firstChild.innerHTML = svg(on ? 'pause' : 'play'); b.setAttribute('aria-label', on ? 'Pause' : 'Play'); } }, 'playing open'); }
  undoBtns() { return [this.live(btn({ icon: 'undo', tip: 'Undo', key: 'Ctrl+Z', on: this.act.undo }), b => { b.disabled = !ed.past.length; }, 'history open'), this.live(btn({ icon: 'redo', tip: 'Redo', key: 'Ctrl+Y', on: this.act.redo }), b => { b.disabled = !ed.future.length; }, 'history open')]; }
  /* the picture alone, as large as the screen. The controls fade away while it plays and nothing is touched */
  fullview(on = !this.alone) {
    if (!on === !this.alone) return; const { root, app } = this, { player, stage } = app; clearTimeout(this.alone?.timer); this.alone?.off.forEach(f => f()); this.alone = null; root.classList.toggle('fullview', on); root.classList.remove('idle'); stage.alone = on ? () => { if (kind !== 'android') this.fullview(false); } : null;
    if (on) {
      const A = this.alone = { off: [] }, mouse = matchMedia('(hover: hover)'); let x, y;
      const stir = e => { if (e?.type === 'pointermove') { if (e.screenX === x && e.screenY === y) return; x = e.screenX; y = e.screenY; } root.classList.remove('idle'); clearTimeout(A.timer); A.timer = setTimeout(() => { if (player.playing && !(mouse.matches && root.querySelector('.transport:hover'))) root.classList.add('idle'); }, 2400); };
      for (const n of ['pointermove', 'pointerdown', 'keydown']) { addEventListener(n, stir, true); A.off.push(() => removeEventListener(n, stir, true)); } A.off.push(ed.on('playing', () => stir())); stir();
    } else setTimeout(() => app.fit(), 300);
    full(on, !!ed.p && ed.p.w > ed.p.h); requestAnimationFrame(() => stage.size());
  }
  /* the line to jump along, under the picture that has the whole screen */
  scrub() {
    const b = el('b'), u = el('u'), n = el('div', { class: 'scrub', 'aria-hidden': 'true' }, b, u), { player } = this.app; this.listen('time change open', rafThrottle(() => { if (this.alone && ed.p) { const v = (ed.total ? ed.t / ed.total * 100 : 0) + '%'; b.style.width = v; u.style.left = v; } }));
    n.addEventListener('pointerdown', e => { const on = player.playing, r = n.getBoundingClientRect(), go = m => ed.seek(clamp((m.clientX - r.left) / r.width, 0, 1) * ed.total); if (on) player.pause(); go(e); track(e, go, () => { if (on) player.play(); }); }); return n;
  }
  guidesMenu(at) { const v = pref.get('guides', 'off'), set = x => { pref.set('guides', x); this.app.stage.redraw(); }; menu([{ text: 'No guides', tick: v === 'off', on: () => set('off') }, { text: 'Rule of thirds', tick: v === 'thirds', on: () => set('thirds') }, { text: 'Safe areas', tick: v === 'safe', on: () => set('safe') }], at); }

  /* dragging a card onto the timeline, with a mouse or a pen. A finger scrolls the list, and adds with a tap */
  draggable(node, make, pic) {
    node.addEventListener('pointerdown', e => {
      if (e.button || e.pointerType === 'touch' || e.target.closest('.btn')) return; const x0 = e.clientX, y0 = e.clientY; let d = null, ghost = null;
      const move = ev => {
        if (!d) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return; d = make(); ghost = el('div', { class: 'dragged' }); const src = pic || node.querySelector('canvas,img'); if (src) { const c = el('canvas', { width: 96, height: 96 }), w = src.width || src.naturalWidth || 96, h = src.height || src.naturalHeight || 96, k = Math.max(96 / w, 96 / h); try { c.getContext('2d').drawImage(src, (96 - w * k) / 2, (96 - h * k) / 2, w * k, h * k); } catch { /* no picture then */ } ghost.append(c); } else ghost.append(icon('audio')); document.body.append(ghost); document.body.classList.add('dragging'); }
        ev.preventDefault(); ghost.style.transform = `translate(${ev.clientX + 10}px,${ev.clientY + 10}px)`; this.tl.dropAt(ev.clientX, ev.clientY, d.kind, d.dur);
      };
      const up = ev => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', no); if (!d) return; const at = this.tl.dropAt(ev.clientX, ev.clientY, d.kind, d.dur); end(); if (at) d.drop(at); }, no = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', no); end(); };
      const end = () => { ghost?.remove(); document.body.classList.remove('dragging'); this.tl.dropEnd(); const stop = c => { c.stopPropagation(); c.preventDefault(); }; if (d) { addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, true), 50); } };
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', no);
    });
    node.addEventListener('dragstart', e => e.preventDefault());
  }
}

/* ============================================================ a big screen ============================================================ */
export class Desk extends Screen {
  phone = false;
  constructor(root, app) {
    super(root, app); this.env.phone = false; const { act } = this; root.className = 'desk'; this.tabs = pref.get('tabs', {});
    const name = el('button', { type: 'button', class: 'pname', title: 'Rename', onclick: async () => { const n = await askText('Name of the project', ed.p.name); if (n) ed.quietly(p => { p.name = n; }); } }), saved = el('span', { class: 'saved', role: 'status' });
    this.listen('open change', () => { name.textContent = ed.p.name; }); this.listen('saved history', () => { saved.textContent = ed.saved === false ? 'Saving' : 'Saved'; }); this.listen('savefail', () => { saved.textContent = 'Not saved'; });
    const top = el('header', { class: 'top' }, el('button', { type: 'button', class: 'logo', title: 'All projects', 'aria-label': 'All projects', html: LOGO, onclick: () => app.home() }), name, saved, el('div', { class: 'gap' }), ...this.undoBtns(), btn({ icon: 'keyb', tip: 'Shortcuts', key: '?', on: () => shortcuts() }), btn({ icon: 'export', text: 'Export', cls: 'main', tip: 'Export', key: 'Ctrl+E', on: act.export }));
    this.nav = el('nav', { class: 'nav', 'aria-label': 'Library' }, NAV.map(([k, t]) => el('button', { type: 'button', 'data-k': k, onclick: () => (this.libKey === k && innerWidth < 1180 ? this.closeLib() : this.library(k)) }, icon(LIBRARY[k].icon), el('span', {}, t))));
    this.libHead = el('h2'); this.libBody = el('div', { class: 'pbody' }); this.lib = el('section', { class: 'lib', 'aria-label': 'Library' }, el('div', { class: 'phead' }, this.libHead, btn({ icon: 'back', tip: 'Hide', cls: 'tiny hidelib', on: () => this.closeLib() })), this.libBody);
    this.stageBox = el('div', { class: 'stage' }); const cta = el('button', { type: 'button', class: 'cta', onclick: act.add }, icon('plus'), el('b', {}, 'Add videos and photos'), el('span', {}, 'or drop them here')); this.stageBox.append(cta); this.listen('open change', () => { cta.hidden = !!ed.p && (ed.p.main.length > 0 || ed.p.items.length > 0); });
    const ratio = this.live(btn({ icon: 'ratio', text: '9:16', cls: 'nofull', tip: 'Shape of the video', on: () => { ed.select(null); this.prop('ratio'); } }), b => { b.lastChild.textContent = ratioName(ed.p); }, 'open change');
    const trans = el('div', { class: 'transport' }, this.scrub(), el('div', {}, this.clock('big')), el('div', { class: 'mid3' }, btn({ icon: 'start', tip: 'To the beginning', key: 'Home', on: () => ed.seek(0) }), btn({ icon: 'stepb', tip: 'One picture back', key: '←', on: () => ed.seek(ed.t - 1 / ed.p.fps) }), this.playBtn(), btn({ icon: 'stepf', tip: 'One picture on', key: '→', on: () => ed.seek(ed.t + 1 / ed.p.fps) }), btn({ icon: 'end', tip: 'To the end', key: 'End', on: () => ed.seek(ed.total) })), el('div', { class: 'rightb' }, this.meter(), ratio, btn({ icon: 'guides', tip: 'Guides', cls: 'nofull', on: e => this.guidesMenu(e.currentTarget) }), btn({ icon: 'full', tip: 'Full screen', key: 'F', on: () => this.fullview() })));
    this.midBox = el('main', { class: 'mid' }, this.stageBox, trans);
    this.inspTabs = el('div', { class: 'itabs', role: 'tablist' }); this.inspBody = el('div', { class: 'pbody' }); this.insp = el('aside', { class: 'insp', 'aria-label': 'Controls' }, this.inspTabs, this.inspBody);
    const grip = el('div', { class: 'vgrip', role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': 'Height of the timeline', tabindex: '0' }); this.tlBox = el('div', { class: 'tlbox' }); this.bar = this.toolbar(); this.foot = el('footer', { class: 'foot' }, grip, this.bar, this.tlBox);
    root.append(top, this.nav, this.lib, this.midBox, this.insp, this.foot);
    const setH = h => { const v = clamp(h, 180, Math.max(200, innerHeight - 330)); root.style.setProperty('--tl', v + 'px'); return v; }; setH(pref.get('tlh', 300)); grip.addEventListener('pointerdown', e => { const h0 = this.foot.offsetHeight, y0 = e.clientY; track(e, m => { pref.set('tlh', setH(h0 + y0 - m.clientY)); }); }); grip.addEventListener('keydown', e => { const d = { ArrowUp: 20, ArrowDown: -20 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); pref.set('tlh', setH(this.foot.offsetHeight + d)); } });
    this.tl = new Timeline(this.tlBox, { phone: false, player: app.player, act }); app.stage.mount(this.stageBox, false); this.zoomed();
    this.listen('select open', () => this.inspect()); this.listen('step', () => { const s = this.sig; this.inspect(); if (s === this.sig) this.inspPanel?.build(); }); this.listen('open', () => { this.library(this.libKey || 'media'); this.tl.scrollTo(-1); });
    // cards show the picture of the moment: fresh ones when the pointer comes back to the library
    this.lib.addEventListener('pointerenter', () => { if (['effects', 'filters', 'trans'].includes(this.libKey) && Math.abs((this.sampled ?? -9) - ed.t) > 0.4 && !app.player.playing) this.library(this.libKey, this.libPanel?.id, true); });
    if (ed.p) { this.library(remembered.lib || 'media'); this.inspect(); name.textContent = ed.p.name; ed.emit('history'); }
  }
  meter() { const m = el('div', { class: 'levels', title: 'Loudness', 'aria-hidden': 'true' }, el('i'), el('i')); let hold = [0, 0]; this.listen('time playing', () => { const on = this.app.player.playing, L = on ? this.app.player.speaker.levels() : [0, 0]; hold = hold.map((h, i) => Math.max(L[i], on ? h * 0.86 : 0)); hold.forEach((h, i) => { const v = Math.min(1, Math.sqrt(h)); m.children[i].style.transform = `scaleX(${v.toFixed(3)})`; m.children[i].classList.toggle('hot', h > 0.94); }); }); return m; }
  toolbar() {
    const { act } = this, any = b => { b.disabled = !ed.sel.size; }, a = (ic, tip, key, on, live) => { const b = btn({ icon: ic, tip, key, on }); return live ? this.live(b, live, 'select change open') : b; }, film = b => { b.disabled = !(ed.one && ['video', 'image'].includes(ed.one.c.type)); }, vid = b => { b.disabled = !(ed.one?.c.type === 'video'); };
    const link = this.live(btn({ icon: 'link', tip: 'Overlays and text move with their clip', on: () => { ed.edit('Linking', p => { p.ripple = !p.ripple; }); toast(ed.p.ripple ? 'Overlays and text now move with their clip' : 'Overlays and text now stay where they are'); } }), b => b.classList.toggle('lit', !!ed.p.ripple), 'open change'), snap = btn({ icon: 'magnet', tip: 'Snapping', key: 'N', cls: pref.get('snap', true) ? 'lit' : '', on: () => { const v = !pref.get('snap', true); pref.set('snap', v); snap.classList.toggle('lit', v); } }); this.snapBtn = snap;
    this.zoomS = slider({ tip: 'Zoom', min: 0, max: 1, step: 0.005, def: 0, fmt: () => '', get: () => this.tl ? Math.log(this.tl.pps / 0.5) / Math.log(900 / 0.5) : 0.5, set: v => { const w = 0.5 * (900 / 0.5) ** v; this.tl.zoom(w / this.tl.pps); } }); this.zoomS.classList.add('zoomer');
    return el('div', { class: 'tbar', role: 'toolbar', 'aria-label': 'Timeline tools' },
      a('split', 'Split', 'S', () => act.split()), a('triml', 'Cut away what is left of the playhead', 'Q', () => ed.trimHere('l')), a('trimr', 'Cut away what is right of the playhead', 'W', () => ed.trimHere('r')), a('trash', 'Delete', 'Del', () => ed.remove(), any), a('dup', 'Duplicate', 'Ctrl+D', () => ed.duplicate(), any), el('hr'),
      a('kf', 'Add or remove a keyframe', 'K', () => ed.toggleKey(), b => { b.disabled = !(ed.one && ed.one.c.type !== 'audio'); b.classList.toggle('lit', !!(ed.one && ed.keyNear(ed.one.c, ed.local(ed.one)))); }), a('crop', 'Crop', 'C', () => act.crop(ed.one.c.id), film), a('freeze', 'Freeze frame', '', () => act.freeze(), vid), a('reverse', 'Reverse', '', () => act.reverse(), vid), a('marker', 'Marker', 'M', () => ed.mark()), el('div', { class: 'gap' }),
      a('mic', 'Record a voice-over', '', () => { openTab('audio', 'voice'); this.library('audio'); }), snap, link, el('hr'), a('minus', 'Zoom out', '−', () => this.tl.zoom(1 / 1.4)), this.zoomS, a('plus', 'Zoom in', '+', () => this.tl.zoom(1.4)), btn({ text: 'Fit', tip: 'Show everything', key: 'Shift+Z', on: () => this.tl.fit() }));
  }
  zoomed() { this.zoomS?.sync(); }
  closePanels() { this.libPanel?.destroy(); this.inspPanel?.destroy(); this.libPanel = this.inspPanel = null; }
  closeLib() { this.libPanel?.destroy(); this.libPanel = null; this.libKey = null; this.root.classList.add('nolib'); for (const b of this.nav.children) b.classList.remove('on'); }
  library(k, id = null, same) {
    const top = same ? this.libBody.scrollTop : 0; this.libPanel?.destroy(); this.root.classList.remove('nolib'); this.libKey = remembered.lib = k; this.sampled = ed.t; this.libHead.textContent = LIBRARY[k].title; for (const b of this.nav.children) { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    this.libPanel = new Panel(this.libBody, LIBRARY[k], this.env, id); this.libBody.scrollTop = top;
  }
  /* the controls on the right follow what is selected */
  inspect(want) {
    const r = ed.one, c = r?.c || null, T = TABS(c), kind = c ? c.type : 'none', key = T.some(t => t[0] === want) ? want : T.some(t => t[0] === this.tabs[kind]) ? this.tabs[kind] : T[0][0], sig = kind + (c?.id || '') + key + T.length; if (sig === this.sig && this.inspPanel && !want) return;
    this.sig = sig; this.inspPanel?.destroy(); if (want === key) { this.tabs[kind] = key; pref.set('tabs', this.tabs); }
    this.inspTabs.replaceChildren(...T.map(([k, t]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(k === key), class: k === key ? 'on' : '', onclick: () => this.inspect(k) }, t))); this.inspTabs.hidden = T.length < 2; this.inspBody.scrollTop = 0;
    this.inspPanel = new Panel(this.inspBody, joined(T.find(t => t[0] === key)[2]), this.env, c?.id || null);
  }
  details(id, k) { ed.select(id); const c = ed.clip(id); if (!c) return; const want = k || (c.type === 'text' ? 'text' : null); if (want) this.inspect(want); if (c.type === 'text') { const w = this.inspBody.querySelector('textarea'); w?.focus(); w?.select(); } }
  prop(k) { const c = ed.one?.c || null, t = TABS(c).find(x => x[2].includes(k)); if (pref.get('fold.' + k, false)) pref.set('fold.' + k, false); if (t) { this.sig = ''; this.inspect(t[0]); } const h = [...this.inspBody.querySelectorAll('.gf')].find(g => g.textContent === PROPS[k].title); h?.scrollIntoView({ block: 'start' }); }
}

/* ============================================================ a phone ============================================================ */
export class Phone extends Screen {
  phone = true;
  constructor(root, app) {
    super(root, app); this.env.phone = true; const { act } = this; root.className = 'phone';
    const res = btn({ text: 'Export', icon: 'export', cls: 'main', on: act.export });
    const top = el('header', { class: 'top' }, btn({ icon: 'back', tip: 'All projects', on: () => app.home() }), el('div', { class: 'gap' }), btn({ icon: 'guides', tip: 'Guides', on: e => this.guidesMenu(e.currentTarget) }), res);
    this.stageBox = el('div', { class: 'stage' }); const cta = el('button', { type: 'button', class: 'cta', onclick: act.add }, icon('plus'), el('b', {}, 'Add videos and photos')); this.stageBox.append(cta); this.listen('open change', () => { cta.hidden = !!ed.p && (ed.p.main.length > 0 || ed.p.items.length > 0); });
    const kf = this.live(btn({ icon: 'kf', tip: 'Keyframe', on: () => { vibrate(8); ed.toggleKey(); } }), b => { const r = ed.one, ok = r && r.c.type !== 'audio', on = ok && ed.keyNear(r.c, ed.local(r)); b.style.visibility = ok ? '' : 'hidden'; b.firstChild.innerHTML = svg(on ? 'kfon' : 'kf'); b.classList.toggle('lit', !!on); });
    this.midBox = el('main', { class: 'mid' }, this.stageBox, el('div', { class: 'transport' }, this.scrub(), this.clock('small'), this.playBtn('bigp'), el('div', { class: 'rightb' }, el('div', { class: 'rightb nofull' }, kf, ...this.undoBtns()), btn({ icon: 'full', tip: 'Full screen', on: () => this.fullview() }))));
    this.tlBox = el('div', { class: 'tlbox' }); this.tools = el('nav', { class: 'tools', 'aria-label': 'Tools' }); this.sheet = el('section', { class: 'sheet', hidden: true });
    root.append(top, this.midBox, this.tlBox, this.tools, this.sheet);
    this.tl = new Timeline(this.tlBox, { phone: true, player: app.player, act }); app.stage.mount(this.stageBox, true);
    this.listen('select open', () => { if (this.panel?.id && !ed.sel.has(this.panel.id)) this.close(); this.fill(); }); this.listen('step', () => { if (this.panel && this.panel.def !== LIBRARY.audio && (!this.panel.id || this.panel.r)) this.panel.build(); }); this.listen('change', rafThrottle(() => { if (ed.p && this.sig !== this.signature()) this.fill(); })); if (ed.p) this.fill();
  }
  signature() { const c = ed.one?.c; return c ? [c.id, c.type, !!c.rev, !!c.mute, !!c.cell, isMain(ed.p, c.id), ed.sel.size > 1].join() : 'none'; }
  /* the row of tools: for the project, or for the selected clip */
  fill() {
    if (!ed.p) return; const { act } = this, r = ed.one, c = r?.c, T = (ic, t, on, cls = '') => el('button', { type: 'button', class: cls, onclick: on }, icon(ic), el('span', {}, t)), L = (k, t) => T(LIBRARY[k].icon, t || LIBRARY[k].title, () => this.library(k)), P = (k, t, ic) => T(ic || PROPS[k].icon, t, () => this.prop(k)), was = this.sig?.split(',')[0]; this.sig = this.signature(); let list;
    const more = T('more', 'More', e => act.context(e.currentTarget, r ? { kind: 'clip', r } : {}));                      // copy, paste, looks and markers: what a right click gives on a big screen
    const del = T('trash', 'Delete', () => ed.remove(), 'del'), back = el('button', { type: 'button', class: 'backb', 'aria-label': 'Done with this clip', onclick: () => ed.select(null) }, icon('down')), split = T('split', 'Split', () => act.split()), dup = T('dup', 'Duplicate', () => ed.duplicate()), order = [T('front', 'Forward', () => ed.lane(c.id, 1)), T('behind', 'Back', () => ed.lane(c.id, -1))];
    if (!c) list = [T('media', 'Media', act.add), L('audio'), L('text'), L('stickers'), T('over', 'Overlay', act.overlay), L('split'), L('effects'), L('filters'), T('adjust', 'Adjust', () => this.layerAdjust()), T('cc', 'Captions', () => this.captions()), T('trans', 'Transitions', () => this.library('trans')), P('ratio', 'Shape'), P('bg', 'Background'), P('project', 'Project'), T('file', 'Files', () => this.library('media')), more];
    else if (ed.sel.size > 1) list = [back, split, T('copy', 'Copy', act.copy), dup, more, del];
    else if (c.type === 'audio') list = [back, split, P('sound', 'Volume'), P('speed', 'Speed'), P('voice', 'Voice'), P('clean', 'Clean', 'eq'), !c.mute && P('pauses', 'Pauses'), P('beat', 'Beats'), dup, del];
    else if (c.type === 'text') list = [back, T('edit', 'Edit', () => this.details(c.id)), P('style', 'Style', 'text'), P('anim', 'Animate'), canSpeak && P('say', 'Read aloud'), split, P('pose', 'Place'), P('blend', 'Opacity'), P('clipfx', 'Effects'), dup, ...order, del];
    else if (PROPS.cover.when(c)) list = [back, T('target', 'Follow', () => act.track(c.id)), P('cover', 'Settings', 'adjust'), split, P('pose', 'Place'), dup, ...order, del];
    else if (c.type === 'sticker') list = [back, P('sticker', 'Sticker'), P('anim', 'Animate'), split, P('pose', 'Place'), P('blend', 'Opacity'), P('clipfx', 'Effects'), dup, ...order, del];
    else if (c.type === 'fx') list = [back, P('fxlayer', 'Settings', 'adjust'), T('swap', 'Change', () => this.library('effects')), split, dup, ...order, del];
    else if (c.type === 'filter' || c.type === 'adjust') list = [back, P('adjust', 'Settings'), T('filter', 'Filter', () => this.library('filters')), P('layer', 'Fade'), split, dup, ...order, del];
    else {
      const main = isMain(ed.p, c.id), v = c.type === 'video', film = c.type !== 'color', snd = v && lib.get(c.media)?.rec.sound;
      list = [back, c.cell && P('cell', 'Split screen'), split, P('speed', v ? 'Speed' : 'Length'), snd && P('sound', 'Volume'), P('anim', 'Animate'), v && P('steady', 'Steady'), film && !c.cell && T('crop', 'Crop', () => act.crop(c.id)), T('filter', 'Filter', () => this.library('filters')), P('adjust', 'Adjust'), P('clipfx', 'Effects'), film && P('cut', 'Cut-out'), P('mask', 'Mask'), film && P('chroma', 'Green screen'), c.type === 'color' && P('color', 'Colour'), P('blend', 'Opacity'), !c.cell && P('pose', 'Place'), P('frame', 'Border', 'mrect'), main && P('bg', 'Background'), snd && P('voice', 'Voice'), snd && P('clean', 'Clean', 'eq'), snd && !c.mute && P('pauses', 'Pauses'), film && T('swap', 'Replace', () => act.replace(c.id)), v && T('reverse', c.rev ? 'Forwards' : 'Reverse', () => act.reverse(c.id)), v && T('freeze', 'Freeze', act.freeze), snd && !c.mute && T('detach', 'Detach', () => ed.detach(ed.one)), dup, main && film ? T('over', 'To overlay', () => { if (ed.toOver(c.id) === 'last') toast('The main track needs at least one clip'); }) : null, ...(!main ? [film && T('media', 'To main', () => ed.toMain(c.id)), ...order] : []), del];
    }
    if (c && ed.sel.size < 2) list.splice(list.lastIndexOf(del), 0, more);
    const keep = was === this.sig.split(',')[0] ? this.tools.scrollLeft : 0; this.tools.replaceChildren(...list.filter(Boolean)); this.tools.scrollLeft = keep;
  }
  open(def, id, title) {
    this.panel?.destroy(); const body = el('div', { class: 'pbody' }); this.sheet.replaceChildren(el('div', { class: 'phead' }, el('h2', {}, title || def.title), btn({ icon: 'check', tip: 'Done', cls: 'lit', on: () => this.close() })), body); this.sheet.hidden = false; this.root.classList.add('sheeted'); this.panel = new Panel(body, def, this.env, id); requestAnimationFrame(() => this.app.stage.size());
  }
  close() { if (!this.panel) return false; this.panel.destroy(); this.panel = null; this.sheet.hidden = true; this.root.classList.remove('sheeted'); requestAnimationFrame(() => this.app.stage.size()); return true; }
  closePanels() { this.panel?.destroy(); this.panel = null; }
  library(k, id = null) { this.open(LIBRARY[k], id); }
  prop(k) { const c = ed.one?.c; if (['ratio', 'project'].includes(k)) this.open(PROPS[k], null); else this.open(PROPS[k], c ? c.id : null); }
  details(id, k) { ed.select(id); const c = ed.clip(id); if (!c) return; if (k && PROPS[k]) { this.prop(k); return; } if (c.type === 'text') { this.prop('text'); const w = this.sheet.querySelector('textarea'); w?.focus(); w?.select(); } else if (c.type === 'fx') this.prop('fxlayer'); else if (VISUAL.has(c.type)) this.prop(c.cell ? 'cell' : 'pose'); else if (c.type === 'audio') this.prop('sound'); else this.prop('adjust'); }
  layerAdjust() { import('./library.js').then(m => { m.addLayer('adjust', { adj: {} }); this.prop('adjust'); }); }
  captions() { this.library('text'); const b = [...this.sheet.querySelectorAll('.tabs button')].find(x => x.textContent === 'Captions'); b?.click(); }
  /* the phone's own back button */
  back() { if (this.app.stage.quit) { this.app.stage.quit(); return true; } if (this.alone) { this.fullview(false); return true; } if (this.close()) return true; if (ed.sel.size) { ed.select(null); return true; } return false; }
}

const KEYS = [['Play and pause', 'Space'], ['A second back, play or play faster', 'J L'], ['Split', 'S'], ['Split every track', 'Shift+S'], ['Cut away left or right of the playhead', 'Q W'], ['Delete', 'Del'], ['Undo, redo', 'Ctrl+Z Ctrl+Y'], ['Copy, cut, paste', 'Ctrl+C Ctrl+X Ctrl+V'], ['Duplicate', 'Ctrl+D'], ['Select everything', 'Ctrl+A'], ['One picture back or on', '← →'], ['One second back or on', 'Shift+← Shift+→'], ['Previous or next cut, marker or keyframe', '↑ ↓'], ['Previous or next clip', 'Ctrl+← Ctrl+→'], ['Beginning, end', 'Home End'], ['Keyframe', 'K'], ['Marker', 'M'], ['Crop', 'C'], ['Snapping', 'N'], ['Zoom the timeline', '+ −'], ['Show everything', 'Shift+Z'], ['Full screen', 'F'], ['Export', 'Ctrl+E']];
export const shortcuts = () => dialog({ title: 'Shortcuts', cls: 'keys', body: [el('dl', {}, KEYS.map(([t, k]) => el('div', {}, el('dt', {}, t), el('dd', {}, k.split(' ').map(x => el('kbd', {}, x)))))), el('p', { class: 'note' }, 'Hold Ctrl and turn the wheel to zoom the timeline, or Shift to move along it. Hold Alt while dragging a clip to drag a copy.')], actions: [{ text: 'Close', main: true, value: true }] });
