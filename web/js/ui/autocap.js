/* Captions from speech. The project's sound is cut into stretches with a voice in them, the Whisper model writes each one
   down with the time of every word, and the words are put together into short captions. All of it happens on this device. */
import { ed } from '../core/editor.js';
import { clone, clamp, breathe } from '../core/util.js';
import { mix } from '../audio/mixer.js';
import { RATE } from '../media/pcm.js';
import { Thread } from '../core/thread.js';
import { putCaptions, LANGS } from './library.js';
import { toast } from './dom.js';

const HZ = 16000, STEP = HZ / 50, WINDOW = 28;                // the model hears at most 30 seconds at once
const NOSPACE = /^(zh|ja|th|lo|my|yue|km|bo)$/;

/* 48000 to 16000 samples a second, without letting high notes fold back as noise */
class Down {
  constructor() { const n = 63, c = 7300 / RATE; this.k = Float32Array.from({ length: n }, (_, i) => { const x = i - 31, s = x ? Math.sin(2 * Math.PI * c * x) / (Math.PI * x) : 2 * c; return s * (0.42 - 0.5 * Math.cos(2 * Math.PI * i / 62) + 0.08 * Math.cos(4 * Math.PI * i / 62)); }); this.keep = new Float32Array(62); }
  push(l, r) { const n = l.length, x = new Float32Array(n + 62), k = this.k, out = new Float32Array(n / 3); x.set(this.keep); for (let i = 0; i < n; i++) x[62 + i] = (l[i] + r[i]) * 0.5; for (let i = 0; i < out.length; i++) { let s = 0; const at = i * 3; for (let j = 0; j < 63; j++) s += x[at + j] * k[j]; out[i] = s; } this.keep = x.slice(n); return out; }
}

/* the project's sound as the model wants it. from: 'all', 'video' or 'voice' (recordings and sound files) */
export async function speechOf(p, total, from, progress = () => {}, signal) {
  const q = clone(p); for (const c of [...q.main, ...q.items]) { if (String(c.media || '').startsWith('builtin-') || (from === 'video' && c.type === 'audio') || (from === 'voice' && c.type !== 'audio')) c.mute = true; delete c.voice; delete c.duck; delete c.lead; }
  const out = new Float32Array(Math.ceil(total * HZ) + STEP), d = new Down(); let at = 0;
  for (let t = 0; t < total; t += 5) { if (signal?.aborted) return null; const [l, r] = await mix(q, t, 5 * RATE), s = d.push(l, r); out.set(s.subarray(0, Math.min(s.length, out.length - at)), at); at += s.length; progress(Math.min(1, (t + 5) / total)); await breathe(); }
  return out;
}

/* finds the stretches with sound in them, and packs them into windows that begin and end in a pause */
export function windowsOf(x) {
  const n = Math.floor(x.length / STEP), db = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = i * STEP, e = j + STEP; j < e; j++) s += x[j] * x[j]; db[i] = 10 * Math.log10(s / STEP + 1e-10); }
  const live = [...db].filter(v => v > -75).sort((a, b) => a - b); if (live.length < 5) return { list: [], on: new Uint8Array(n) };
  const floor = live[Math.floor(live.length * 0.12)], peak = live[Math.floor(live.length * 0.98)], th = Math.max(-62, clamp(floor + 6, peak - 45, peak - 20)), on = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (db[i] > th) for (let j = Math.max(0, i - 12), e = Math.min(n - 1, i + 12); j <= e; j++) on[j] = 1;
  const seg = []; for (let i = 0; i < n; i++) if (on[i]) { let j = i; while (j < n && on[j]) j++; const L = seg[seg.length - 1]; if (L && i - L[1] < 15) L[1] = j; else seg.push([i, j]); i = j; }
  const cut = [], W = WINDOW * 50; for (let [a, b] of seg) { while (b - a > W) { let m = a + W, v = Infinity; for (let i = a + Math.round(W * 0.6); i < a + W; i++) { const e = db[i - 1] + db[i] + db[i + 1]; if (e < v) { v = e; m = i; } } cut.push([a, m]); a = m; } if (b - a > 8) cut.push([a, b]); }
  const list = []; for (const s of cut) { const L = list[list.length - 1]; if (L && s[1] - L[0] <= W) L[1] = s[1]; else list.push([...s]); }
  return { list: list.map(([a, b]) => [a / 50, b / 50]), on };
}

/* words with their times become captions of a few words, broken at pauses and the ends of sentences */
export function group(words, max, lang) {
  const tight = NOSPACE.test(lang), out = []; let g = null, size = 0; const most = tight ? max * 3 : max;
  const close = () => { if (g) { out.push(g); g = null; size = 0; } };
  words.forEach((w, i) => {
    const text = w.text.trim(); if (!text) return; const prev = words[i - 1], pause = prev ? w.a - prev.b : 0, end = prev && /[.?!…。？！।؟]["'”’)]*$/.test(prev.text.trim()), soft = prev && /[,;:،、，]$/.test(prev.text.trim()), left = words.slice(i).findIndex((q, k) => /[.?!…。？！।؟]["'”’)]*$/.test(q.text.trim()) || (k && q.a - words[i + k - 1].b > 0.6));
    if (g && (pause > 0.6 || end || (size >= most && left !== 0) || (soft && size >= most * 0.6) || w.b - g.a > 7)) close();
    if (!g) g = { a: w.a, b: w.b, parts: [] };
    const joined = !tight && g.parts.length && !/^\s/.test(w.text); if (joined) { const L = g.parts[g.parts.length - 1]; L.text += text; L.b = w.b; } else { g.parts.push({ text, a: w.a, b: w.b }); size += tight ? [...text].length : 1; } g.b = Math.max(g.b, w.b);
  }); close();
  return out.map((c, i) => { const next = out[i + 1]?.a ?? Infinity, b = Math.min(next - c.b < 0.35 ? next : c.b + 0.25, next), text = c.parts.map(q => q.text).join(tight ? '' : ' '); return { t: c.a, d: Math.max(0.25, b - c.a), text, words: tight ? undefined : c.parts.map(q => ({ t: Math.max(0, q.a - c.a), d: Math.max(0.05, q.b - q.a) })) }; });
}

/* leaves out what the model only imagined: notes in brackets, words in silence, the same word again and again */
export function sane(words, on) {
  const out = []; let depth = 0, same = 0;
  for (const w of words) {
    const s = w.text.trim(); if (/^[[(♪*]/.test(s)) depth++; const inside = depth > 0; if (/[\])♪*][.,]?$/.test(s) && depth) depth--; if (inside) continue; if (depth > 0 && s.length > 60) depth = 0;
    const a = Math.max(0, Math.floor((w.a - 0.4) * 50)), b = Math.min(on.length, Math.ceil((w.b + 0.4) * 50)); let heard = false; for (let i = a; i < b && !heard; i++) heard = !!on[i]; if (!heard) continue;
    const L = out[out.length - 1]; same = L && L.text.trim().toLowerCase() === s.toLowerCase() ? same + 1 : 0; if (same > 2) continue; out.push(w);
  }
  return out;
}

class Speech {
  constructor() { this.w = new Thread(new URL('../media/speech.worker.js', import.meta.url)); this.n = 0; this.wait = new Map(); this.w.onmessage = ({ data }) => { const c = this.wait.get(data.id); this.wait.delete(data.id); if (c) data.error ? c[1](new Error(data.error)) : c[0](data); }; this.w.onerror = e => { for (const c of this.wait.values()) c[1](new Error(e.message || 'The speech model could not be started on this device')); this.wait.clear(); }; }
  ask(what, o = {}, move = []) { return new Promise((ok, no) => { const id = ++this.n; this.wait.set(id, [ok, no]); this.w.postMessage({ id, do: what, ...o }, move); }); }
  end() { this.w.terminate(); for (const c of this.wait.values()) c[1](new DOMException('Stopped', 'AbortError')); this.wait.clear(); }
}

/* everything from the sound to a list of captions: [{ t, d, text, words }] */
export async function transcribe(p, total, { lang = '', words = 6, from = 'all' } = {}, progress = () => {}, signal) {
  const S = new Speech(), stop = () => S.end(); signal?.addEventListener('abort', stop);
  try {
    progress(0, 'Getting the speech model ready'); const ready = S.ask('load'); ready.catch(() => {});
    const x = await speechOf(p, total, from, k => progress(k * 0.12, 'Listening for voices'), signal); if (!x) return null; const { list, on } = windowsOf(x); if (!list.length) return { captions: [], lang };
    await ready; let sure = 1; const piece = ([a, b]) => x.slice(Math.floor(a * HZ), Math.ceil(b * HZ));
    if (!lang) { const q = await S.ask('lang', { pcm: piece(list.reduce((m, w) => (w[1] - w[0] > m[1] - m[0] ? w : m))) }); lang = q.lang; sure = q.sure; }
    const name = LANGS.find(l => l[0] === lang)?.[1] || lang, all = [], long = list.reduce((s, w) => s + 6 + w[1] - w[0], 0); let done = 0; const t0 = performance.now();
    for (const w of list) {
      const left = done ? (performance.now() - t0) / done * (long - done) / 1000 : 0; progress(0.14 + 0.86 * done / long, `Writing down ${name}` + (left > 4 ? `, about ${left < 90 ? Math.ceil(left / 5) * 5 + ' seconds' : Math.ceil(left / 60) + ' minutes'} left` : ''));
      const r = await S.ask('hear', { pcm: piece(w), lang }), end = w[1] - w[0]; let last = 0;
      for (const q of r.words) { const a = clamp(q.a ?? last, last, end), b = clamp(q.b ?? a + 0.2, a, end); last = a; all.push({ text: q.text, a: w[0] + a, b: w[0] + Math.max(b, a + 0.04) }); } done += 6 + end;
    }
    progress(1); return { captions: group(sane(all, on), words, lang), lang, sure, name };
  } finally { signal?.removeEventListener('abort', stop); S.end(); }
}

export async function autoCaptions(app, o, work) {
  if (!ed.total) { toast('Add a video first'); return; }
  const r = await work('Making captions', (p, signal) => transcribe(ed.p, ed.L.mainEnd || ed.total, o, p, signal), { hint: 'Getting the speech model ready' }); if (!r) return;
  if (!r.captions.length) { toast('No speech was found', { ms: 5000 }); return; }
  const n = putCaptions(r.captions, o.style, 'Captions from speech'); toast(`${n} ${n === 1 ? 'caption' : 'captions'} added${o.lang ? '' : ' in ' + r.name}. Read them through: names and fast speech can come out wrong.`, { ms: 8000 });
}
