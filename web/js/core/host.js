/* What differs between the Windows app, the Android app and a plain browser: picking files, saving, sharing. */
import { MemorySink } from '../export/mp4mux.js';

const wv = window.chrome?.webview, droid = window.VideoProAndroid;
export const kind = window.VIDEOPRO_HOST || (wv ? 'windows' : droid ? 'android' : 'web');
export const phone = kind === 'android';           // less memory, and a video chip that is shared with other apps
export const touch = matchMedia('(pointer: coarse)').matches;
let seq = 0;
const calls = new Map(), subs = new Map();

/* calls into the app around the page; the answer comes back by number */
export function call(name, args = {}) { return new Promise((ok, no) => { const id = ++seq; calls.set(id, [ok, no]); const m = JSON.stringify({ id, name, args }); if (wv) wv.postMessage(m); else droid.call(m); }); }
export function onHost(name, fn) { subs.set(name, fn); }
/* an event's answer goes back to the caller: Android asks whether "back" was used up, Windows waits until "closing" is done */
function receive(m) { if (typeof m === 'string') m = JSON.parse(m); if (m.event) { const r = subs.get(m.event)?.(m.data); if (m.event === 'closing') Promise.resolve(r).catch(() => {}).then(() => call('closed')); return r; } const c = calls.get(m.id); if (!c) return; calls.delete(m.id); m.error ? c[1](new Error(m.error)) : c[0](m.result); }
if (kind === 'windows' && wv) wv.addEventListener('message', e => receive(e.data));
window.videoproReceive = receive;

export function pickFiles(accept, multiple = true, app = null) {
  if (app && kind !== 'web') return call('pick', { multiple, what: app });
  return new Promise(ok => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.style.display = 'none'; document.body.append(i);
    const done = f => { i.remove(); ok(f); };
    i.onchange = () => done([...i.files]); i.oncancel = () => done([]); i.click();
  });
}

/* files dropped on the window. The Windows app gets their places on the disk, so nothing has to be copied. */
export async function droppedFiles(dt) {
  const list = [...dt.files]; if (kind !== 'windows' || !wv?.postMessageWithAdditionalObjects) return list;
  try { const id = ++seq, r = new Promise((ok, no) => { calls.set(id, [ok, no]); setTimeout(() => no(new Error('late')), 4000); }); wv.postMessageWithAdditionalObjects(JSON.stringify({ id, name: 'dropped', args: {} }), list); const got = await r; return got?.length ? got : list; } catch { return list; }
}

const TYPES = { mp4: ['MP4 video', 'video/mp4'], gif: ['GIF picture', 'image/gif'], m4a: ['M4A sound', 'audio/mp4'], wav: ['WAV sound', 'audio/wav'], png: ['PNG picture', 'image/png'], jpg: ['JPG picture', 'image/jpeg'], srt: ['Subtitles', 'application/x-subrip'], videopro: ['VideoPro backup', 'application/octet-stream'] };
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
/* a place to write a new file. Null when the person changes their mind. */
export async function saver(name) {
  const ext = name.split('.').pop(), [label, mime] = TYPES[ext] || ['File', 'application/octet-stream'];
  if (kind === 'windows') {
    const f = await call('saveAs', { name, ext, label }); if (!f) return null;
    const s = { where: f.path, write: async (pos, data) => { const r = await fetch(`/__write/${f.id}/${pos}`, { method: 'POST', body: data }); if (!r.ok) throw new Error((await r.text()) || 'The disk could not be written to'); }, close: async () => { s.where = (await call('saveEnd', { id: f.id, ok: true })) || s.where; }, abort: () => call('saveEnd', { id: f.id, ok: false }) }; return s;          // another name, when the old file was in use
  }
  if (kind === 'android') {
    const f = await call('saveAs', { name, mime });
    return { where: f.where, ref: f.uri, write: async (pos, data) => { for (let i = 0; i < data.length; i += 786432) { const e = droid.write(f.id, pos + i, b64(data.subarray(i, i + 786432))); if (e) throw new Error(e); } }, close: () => call('saveEnd', { id: f.id, ok: true }), abort: () => call('saveEnd', { id: f.id, ok: false }) };
  }
  if (window.showSaveFilePicker) {
    let h; try { h = await showSaveFilePicker({ suggestedName: name, types: [{ description: label, accept: { [mime]: ['.' + ext] } }] }); } catch (e) { if (e.name === 'AbortError') return null; h = null; }
    if (h) { const w = await h.createWritable(); return { where: h.name, write: (position, data) => w.write({ type: 'write', position, data }), close: () => w.close(), abort: () => w.abort() }; }
  }
  const m = new MemorySink();
  return { where: 'Downloads', memory: m, write: (p, d) => m.write(p, d), close: async () => { const u = URL.createObjectURL(m.blob(mime)), a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); }, abort: async () => {} };
}
export async function saveBlob(name, blob) { const s = await saver(name); if (!s) return null; try { await s.write(0, new Uint8Array(await blob.arrayBuffer())); await s.close(); return s; } catch (e) { await s.abort(); throw e; } }

/* the phone's own maker of AAC sound, for web engines that have none. Used like an AudioEncoder. */
export class PhoneSound {
  static there() { return !!droid?.soundOpen; }
  constructor({ output, error }) { this.output = output; this.error = error; this.state = 'unconfigured'; this.encodeQueueSize = 0; this.at = 0; }
  configure(c) { const r = droid.soundOpen(c.sampleRate, c.numberOfChannels, c.bitrate); if (r[0] === '!') throw new Error(r.slice(1)); this.id = +r; this.rate = c.sampleRate; this.state = 'configured'; }
  encode(a) {
    const n = a.numberOfFrames, k = a.numberOfChannels, o = new Int16Array(n * k), p = new Float32Array(n);
    for (let c = 0; c < k; c++) { a.copyTo(p, { planeIndex: c }); for (let i = 0; i < n; i++) o[i * k + c] = Math.max(-1, Math.min(1, p[i])) * 32767; }
    const u = new Uint8Array(o.buffer); for (let i = 0; i < u.length; i += 393216) this.take(droid.sound(this.id, b64(u.subarray(i, i + 393216)), false));
  }
  /* what comes back: the header behind a colon, and the finished pieces, one after the other */
  take(s) {
    if (s[0] === '!') { this.close(); this.error(new Error(s.slice(1))); return; }
    for (const q of s.split(' ')) { if (!q) continue; const b = Uint8Array.from(atob(q.replace(':', '')), c => c.charCodeAt(0)); if (q[0] === ':') { this.head = b; continue; } this.output({ type: 'key', byteLength: b.length, timestamp: Math.round(this.at / this.rate * 1e6), duration: Math.round(1024 / this.rate * 1e6), copyTo: d => d.set(b) }, { decoderConfig: { description: this.head } }); this.at += 1024; }
  }
  async flush() { if (this.state === 'configured') this.take(droid.sound(this.id, '', true)); }
  close() { if (this.state !== 'closed') { this.state = 'closed'; if (this.id) droid.soundClose(this.id); } }
}

/* switched on for long jobs, so the device doesn't fall asleep; jobs counts those under way */
export let jobs = 0; let lock = null;
export async function awake(on) {
  jobs += on ? 1 : -1;
  if (kind !== 'web') { call('awake', { on }).catch(() => {}); return; }
  try { if (on) lock = await navigator.wakeLock?.request('screen'); else { await lock?.release(); lock = null; } } catch { /* not allowed right now */ }
}
/* a browser lets go of it when another tab comes to the front */
if (kind === 'web') document.addEventListener('visibilitychange', async () => { if (jobs && !document.hidden) try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed right now */ } });
/* In a plain browser the same project could be open in two tabs, and the older one would write over the newer. So a tab holds
   what it works on: gives a function that lets go again, or null when another tab has it. The wait is for a page that is
   just being loaded again, whose former self hasn't quite gone. */
export const hold = name => kind !== 'web' || !navigator.locks ? Promise.resolve(() => {}) : new Promise(ok => { navigator.locks.request('videopro:' + name, { signal: AbortSignal.timeout(1500) }, () => new Promise(free => ok(free))).catch(e => ok(/^(Timeout|Abort)Error$/.test(e?.name) ? null : () => {})); });
export const held = async () => kind === 'web' && !!(await navigator.locks?.query())?.held?.some(l => l.name.startsWith('videopro:'));
/* how far an export is, for the taskbar button or the phone's notification; 0 to 1 */
let told = 0; export function progress(k) { if (kind === 'web' || (performance.now() - told < 400 && k < 1)) return; told = performance.now(); call('progress', { k }).catch(() => {}); }
/* the picture alone on the whole screen. The app around the page sees to it; on a phone a wide video also turns the screen on its side */
export function full(on, wide) {
  if (kind !== 'web') call('full', { on, wide }).catch(() => {});
  else if (on) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
/* ---------- reading text aloud, with the voices that are on the device. A plain browser can speak but not keep the sound ---------- */
export const canSpeak = kind !== 'web';
let known = null;
export function voices(again) { if (again || !known) { const k = known = call('voices'); k.catch(() => { if (known === k) known = null; }); } return known; }
/* the words as a sound file, or null when it was stopped. The phone's file stays in the app's storage, the one from Windows comes along */
export async function speak(text, voice, speed = 1) { const f = await call('say', { text, voice, speed }); if (!f || f.path) return f; const r = await fetch(f.url); if (!r.ok) throw new Error('The voice could not be read'); return new File([await r.blob()], f.name, { type: f.type }); }
export const hush = () => { if (canSpeak) call('hush').catch(() => {}); };
export const moreVoices = () => call('moreVoices');
/* the files that projects still use, so the phone can let go of the others */
export const keep = urls => { if (kind === 'android') call('keep', { urls }).catch(() => {}); };
export const canShare = kind === 'android';
export const share = ref => call('share', { uri: ref });
export const reveal = path => call('reveal', { path });
export const openFile = path => call('open', { path });
