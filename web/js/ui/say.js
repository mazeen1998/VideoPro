/* Text read aloud by the voices that are on the device. The sound becomes an ordinary clip that starts with its words. */
import { ed } from '../core/editor.js';
import { newClip, clipDur, changed, freeLane } from '../core/project.js';
import { clamp } from '../core/util.js';
import { pref } from '../core/store.js';
import { canSpeak, voices, speak, hush, moreVoices, kind } from '../core/host.js';
import { probe, addMedia } from '../media/media.js';
import { RATE, read } from '../media/pcm.js';
import { listen, hushed } from '../audio/sounds.js';
import { btn, icon, toast, slider, select, toggle } from './dom.js';
import { captionRows, putCaptions } from './library.js';
import { work } from './actions.js';

const err = e => { console.error(e); toast(e?.message || 'That did not work', { kind: 'bad', ms: 6000 }); };
const saved = () => ({ lang: {}, by: {}, speed: 1, lead: 0.7, fit: true, caps: false, ...pref.get('say', {}) }), save = o => pref.set('say', { ...saved(), ...o });
const WORDS = /[\p{L}\p{N}]/u, OVER = /[.!?…。？！।؟]["'”’)\]]*$/;

/* ---------- which voice ---------- */
/* letters that belong to some languages only, so a voice for another one can't read them */
const LETTERS = [['Arabic', 'ar ur fa ps sd ug ckb'], ['Cyrillic', 'ru uk bg sr mk be kk ky mn tg'], ['Devanagari', 'hi mr ne sa mai doi brx'], ['Hiragana', 'ja'], ['Katakana', 'ja'], ['Han', 'zh cmn yue ja'], ['Hangul', 'ko'], ['Tamil', 'ta'], ['Telugu', 'te'], ['Kannada', 'kn'], ['Malayalam', 'ml'], ['Bengali', 'bn as'], ['Gujarati', 'gu'], ['Gurmukhi', 'pa'], ['Oriya', 'or'], ['Sinhala', 'si'], ['Thai', 'th'], ['Lao', 'lo'], ['Khmer', 'km'], ['Myanmar', 'my'], ['Greek', 'el'], ['Hebrew', 'he iw yi'], ['Georgian', 'ka'], ['Armenian', 'hy'], ['Ethiopic', 'am ti']].map(([s, l]) => [new RegExp(`\\p{Script=${s}}`, 'gu'), l.split(' ')]);
const count = (t, re) => (t.match(re) || []).length, base = t => t.split(/[-_]/)[0].toLowerCase();
export function needs(text) { const all = count(text, /\p{L}/gu); return (all && LETTERS.find(([re]) => count(text, re) > all * 0.2)?.[1]) || null; }
const names = new Intl.DisplayNames(['en'], { type: 'language', languageDisplay: 'standard' }), langName = t => { try { return names.of(t) || t; } catch { return t || 'Other'; } };

let list = null, trouble = '';                               // the voices, once the device has told
async function ask(again) { trouble = ''; try { list = await voices(again); } catch (e) { list = null; trouble = e.message; } }
/* the language and the voice for these words: the ones used last, as long as they can read these letters */
export function choice(text, all = list, here = navigator.language) {
  const o = saved(), need = needs(text), kin = need ? need[0] : '', tags = [...new Set(all.map(v => v.lang))].sort((a, b) => langName(a).localeCompare(langName(b))), fits = tags.filter(t => !need || need.includes(base(t))), from = fits.length ? fits : tags;
  const lang = [o.lang[kin], here, from.find(t => base(t) === base(here)), 'en-US', from.find(t => base(t) === 'en')].find(t => from.includes(t)) || from[0], some = all.filter(v => v.lang === lang);
  return { kin, lang, some, tags: from, voice: some.find(v => v.id === o.by[lang]) || some[0], missing: need && !fits.length ? langName(need[0]) : '' };
}

/* the controls for it. words() gives what will be read; the answer tells who reads it and how fast */
function picker(p, words) {
  if (!list) { if (trouble) { p.note(trouble); p.buttons({ text: 'Look again', cls: 'grow', on: () => { trouble = ''; p.build(); } }); } else { p.note('Looking for voices'); ask().then(() => { if (!p.gone) p.build(); }); } return null; }
  if (!list.length) { p.note('There is no voice on this device yet.'); more(p); return null; }
  const c = choice(words()), o = saved(); p.spoken = c.lang;
  if (c.missing) p.note(`These words need a voice for ${c.missing}. This device has none yet.`);
  if (list.some(v => v.lang !== list[0].lang)) p.add(select({ label: 'Language', options: c.tags.map(t => [t, langName(t)]), get: () => c.lang, set: t => { save({ lang: { ...o.lang, [c.kin]: t } }); p.build(); } }));
  p.add(select({ label: 'Voice', options: c.some.map((v, i) => [v.id, v.name || `Voice ${i + 1}`]), get: () => choice(words()).voice.id, set: id => save({ by: { ...saved().by, [c.lang]: id } }) }));
  p.add(slider({ label: 'Speed', min: 0.5, max: 2, step: 0.05, log: true, def: 1, fmt: v => v.toFixed(2) + '×', parse: parseFloat, get: () => saved().speed, set: v => save({ speed: v }) }));
  return () => ({ voice: choice(words()).voice, speed: saved().speed });
}
/* voices are added in the settings of the device; when the person comes back the list is read again */
function more(p) {
  p.buttons({ icon: 'plus', text: 'More voices and languages', cls: 'grow', on: async () => {
    const back = () => { if (document.hidden) return; removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); ask(true).then(() => { if (!p.gone) p.build(); }); };
    try { await moreVoices(); addEventListener('focus', back); document.addEventListener('visibilitychange', back); toast(kind === 'windows' ? 'Windows settings: choose “Add voices”, then come back' : 'Choose or download voices in the settings of your phone, then come back', { ms: 7000 }); } catch (e) { err(e); }
  } });
}
const quieter = p => p.add(slider({ label: 'Turn other sound down', def: 0.7, get: () => saved().lead, set: v => save({ lead: v }) }));

/* ---------- from words to sound ---------- */
const clean = t => t.replace(/[\p{Extended_Pictographic}\u{1f1e6}-\u{1f1ff}\u{1f3fb}-\u{1f3ff}\u200d\ufe0f\u20e3]/gu, ' ').replace(/\s+/g, ' ').trim();
/* one reading: the file, where the voice begins and ends in it, and how loud it has to be. Null when it was stopped */
export async function reading(text, { voice, speed }) {
  const words = clean(text); if (!WORDS.test(words)) throw new Error('There are no words to read'); if (words.length > 3500) throw new Error('That is too much to read in one go. Long texts can be read under Audio, Voice.');
  const f = await speak(words, voice.id, speed); if (!f) return null;
  const m = await probe(f, { name: voice.name || 'Voice', hidden: true }), n = Math.round(m.dur * RATE), [l] = await read(m, 0, n); let a = 0, b = n, top = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(l[i])); const q = Math.max(0.004, top * 0.02); while (a < b && Math.abs(l[a]) < q) a++; while (b > a && Math.abs(l[b - 1]) < q) b--;
  if (b - a < RATE * 0.05) throw new Error('This voice can’t say that. Try another one.');
  const from = Math.max(0, a / RATE - 0.05), to = Math.min(m.dur, b / RATE + 0.12); return { m, in: from, out: to, vol: clamp(0.85 / top, 0.5, 3), pcm: l.subarray(Math.round(from * RATE), Math.round(to * RATE)) };
}
const lasts = r => r.out - r.in, sound = (r, text, said) => newClip('audio', { media: r.m.id, in: r.in, out: r.out, vol: r.vol, voiceover: true, said, name: clean(text).slice(0, 60), ...(saved().lead > 0 ? { lead: saved().lead } : {}) });
/* when each word is heard, going by the length of the words and the rests after commas and full stops */
export function timed(words, from, secs) { const n = words.map(w => [...w].length + 1.5 + (OVER.test(w) ? 5 : /[,;:،、，]$/.test(w) ? 2 : 0)), all = n.reduce((x, y) => x + y, 0); let at = from; return words.map((w, i) => { const d = secs * n[i] / all, q = { t: at, d }; at += d; return q; }); }

/* plays the words once without adding them */
let trying = false;
export const quiet = () => { hushed(); if (trying) hush(); };
function trial(p, words, who) {
  let on = false; const look = s => { b.classList.toggle('wait', s === 'wait'); b.classList.toggle('lit', s === 'on'); b.firstChild.innerHTML = icon(s === 'on' ? 'pause' : 'play').innerHTML; };
  const b = btn({ icon: 'play', text: 'Listen', cls: 'grow', on: async () => {
    if (on) { hushed(); return; } on = trying = true; look('wait'); p.env.player.pause(); let r = null; try { r = await reading(words(), who()); } catch (e) { err(e); } trying = false;
    const end = () => { on = false; look(''); }; if (!r || p.gone) { end(); return; } look('on'); listen(p.env.player.speaker.ensure(), r.pcm, r.pcm, end, clamp(r.vol, 0.5, 1.4));
  } }); return b;
}
const play = (env, a, b) => { env.player.stopAt = Math.min(ed.total, b + 0.3); env.player.play(Math.max(0, a - 0.05)); };

/* ---------- one text ---------- */
export async function readOne(id, who) {
  const c0 = ed.clip(id), r = c0 && await reading(c0.text, who); if (!r) return null; await addMedia(r.m); const row = ed.row(id); if (!row) return null; const { c, start } = row;
  return ed.edit('Read aloud', q => {
    const s = sound(r, c.text, id), len = clipDur(s), old = q.items.find(x => x.said === id); q.items = q.items.filter(x => x.said !== id);
    if (saved().fit && !c.cap && c.dur < len && !ed.locked(c)) c.dur = Math.ceil(len * q.fps - 1e-6) / q.fps; if (c.words) c.words = timed(c.text.match(/\S+/g) || [], 0, Math.min(len, c.dur));
    changed(q); ed.put(s, start, old && ed.isFree('a', old.lane || 0, start, len) ? old.lane : undefined); ed.untangle(new Set([id])); return s;
  });
}
export const sayPanel = {
  title: 'Read aloud', icon: 'say', when: c => c.type === 'text' && canSpeak, leave: quiet,
  build(p) {
    const words = () => p.c?.text || '', who = picker(p, words); if (!who) return;
    const go = btn({ icon: 'say', text: ed.p.items.some(c => c.said === p.id) ? 'Read it again' : 'Add the voice', cls: 'grow main-soft', on: async () => { go.classList.add('wait'); try { const s = await readOne(p.id, who()); if (s) play(p.env, s.start, s.start + clipDur(s)); } catch (e) { err(e); } go.classList.remove('wait'); if (!p.gone) p.build(); } });
    p.row(trial(p, words, who), go); if (!p.c.cap) p.add(toggle({ label: 'Keep the text until the voice is done', get: () => saved().fit, set: v => save({ fit: v }) })); quieter(p);
    if (p.c.cap && captionRows().length > 1) p.buttons({ icon: 'cc', text: 'Read all captions aloud', cls: 'grow', on: () => readCaptions(p.env, who()) }); more(p);
    p.on(() => { if (choice(words()).lang !== p.spoken) queueMicrotask(() => { if (!p.gone && p.c) p.build(); }); });       // other letters, another language
  }
};

/* ---------- all captions ---------- */
/* captions that make one sentence are read in one go, so the voice doesn't stop in the middle */
function sentences(rows) { const out = []; for (const r of rows) { const g = out[out.length - 1], last = g?.[g.length - 1]; if (last && r.start - last.end < 0.3 && !OVER.test(last.c.text.trim()) && r.end - g[0].start < 14) g.push(r); else out.push([r]); } return out; }
/* how much too early the voice comes to a caption when it reads them all in one go, in seconds */
function early(g, secs) { const n = g.map(r => [...r.c.text].length + 1), all = n.reduce((a, b) => a + b, 0); let at = 0, v = 0; g.forEach((r, i) => { v = Math.max(v, r.start - g[0].start - at / all * secs); at += n[i]; }); return v; }
export async function readCaptions(env, who) {
  const todo = sentences(captionRows().filter(r => WORDS.test(clean(r.c.text)))); if (!todo.length) { toast('There are no captions with words in them'); return 0; } env.player.pause();
  const got = await work('Reading the captions aloud', async (progress, signal) => {
    signal.addEventListener('abort', hush); const out = []; let free = 0;
    for (let i = 0; i < todo.length; i++) {
      const g = todo[i], a = Math.max(g[0].start, free), next = todo[i + 1]?.[0].start ?? Infinity, text = g.map(r => r.c.text).join(' '); progress(i / todo.length, `${i + 1} of ${todo.length}`);
      let r = await reading(text, who); if (!r || signal.aborted) return null;
      if (g.length > 1 && early(g, lasts(r)) > 1) { todo.splice(i, 1, ...g.map(x => [x])); i--; continue; }        // one by one stays closer to the picture then
      const over = lasts(r) / Math.max(0.3, next - a); if (over > 1.02) { r = await reading(text, { ...who, speed: Math.min(3, who.speed * Math.min(1.7, over * 1.06)) }); if (!r || signal.aborted) return null; }        // it has to be done before the next one starts
      out.push({ r, text, at: a }); free = a + lasts(r) + 0.05;
    }
    return out;
  }, { hint: 'This happens on your device.' }); if (!got) return 0;
  for (const x of got) await addMedia(x.r.m); const ids = new Set(captionRows().map(r => r.c.id));
  ed.edit('Read the captions aloud', q => { q.items = q.items.filter(c => !(c.said && (c.said === 'cap' || ids.has(c.said)))); lay(q, got, 'cap'); });
  toast(`${got.length} ${got.length === 1 ? 'sentence' : 'sentences'} read aloud`); return got.length;
}
/* puts readings on one lane, one after the other */
function lay(q, got, said) { changed(q); const a = got[0].at, z = got[got.length - 1], lane = freeLane(q, 'a', a, z.at + lasts(z.r) - a + 0.1); return got.map(x => ed.put(sound(x.r, x.text, said), x.at, lane)); }
/* what the captions panel shows for it */
export function captionVoice(p) { const words = () => captionRows().map(r => r.c.text).join(' ').slice(0, 2000), who = picker(p, words); if (!who) return; p.row(trial(p, () => captionRows()[0]?.c.text || '', who), btn({ icon: 'say', text: 'Read them all aloud', cls: 'grow main-soft', on: () => readCaptions(p.env, who()) })); quieter(p); more(p); }

/* ---------- a text that is only heard ---------- */
/* a paragraph becomes a clip; very long ones are cut at the end of a sentence */
export function bites(s, most = 1500) { const out = []; while (s.length > most) { let at = Math.max(...['. ', '? ', '! ', '। ', '。', '？', '！'].map(x => s.lastIndexOf(x, most - 2) + 1)); if (at < most * 0.3) at = s.lastIndexOf(' ', most); if (at < most * 0.3) at = most; out.push(s.slice(0, at).trim()); s = s.slice(at).trim(); } return s ? [...out, s] : out; }
export const parts = text => text.split(/\n+/).flatMap(s => bites(s.trim())).filter(s => WORDS.test(clean(s)));
export async function readScript(env, text, who) {
  const list = parts(text), t0 = ed.t; if (!list.length) { toast('Write some words first'); return 0; } env.player.pause();
  const got = await work('Reading aloud', async (progress, signal) => { signal.addEventListener('abort', hush); const out = []; let at = t0; for (const [i, s] of list.entries()) { progress(i / list.length); const r = await reading(s, who); if (!r || signal.aborted) return null; out.push({ r, text: s, at }); at += lasts(r) + 0.35; } return out; }, { hint: 'This happens on your device.' }); if (!got) return 0;
  for (const x of got) await addMedia(x.r.m); const end = got[got.length - 1].at + lasts(got[got.length - 1].r);
  if (saved().caps) {
    const { group } = await import('./autocap.js'), lang = base(who.voice.lang || ''), tight = /^(zh|cmn|yue|ja|th|lo|my|km)$/.test(lang), cut = s => (tight && Intl.Segmenter ? [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(s)].map(x => x.segment) : s.match(/\S+/g).map(w => ' ' + w)), made = got.flatMap(x => { const w = cut(clean(x.text)), T = timed(w.map(y => y.trim()), x.at + 0.05, lasts(x.r) - 0.17); return group(w.map((y, i) => ({ text: y, a: T[i].t, b: T[i].t + T[i].d })), 6, tight ? 'zh' : lang); });
    const was = captionRows().map(r => ({ t: r.start, d: r.dur, text: r.c.text, words: r.c.words })).filter(r => !made.some(m => r.t < m.t + m.d && r.t + r.d > m.t)); lay(ed.p, got, 'script'); ed.touch(); putCaptions([...was, ...made].sort((a, b) => a.t - b.t), 'c2', 'Voice from text');
  } else ed.edit('Voice from text', q => { lay(q, got, 'script'); });
  if (ed.L.mainEnd && end > ed.L.mainEnd + 0.1) toast(`The voice goes on ${(end - ed.L.mainEnd).toFixed(1)} s longer than the video`, { ms: 6000 }); play(env, t0, end); return got.length;
}
export function scriptVoice(p, words) {
  const who = picker(p, () => words() || ''); if (!who) return; const first = () => bites(parts(words())[0] || '', 300)[0] || '';
  p.row(trial(p, first, who), btn({ icon: 'plus', text: 'Add the voice', cls: 'grow main-soft', on: () => readScript(p.env, words(), who()).catch(err) })); p.add(toggle({ label: 'Show the words as captions', get: () => saved().caps, set: v => save({ caps: v }) })); quieter(p); more(p);
}
export { canSpeak };
