/* Checks of text read aloud. In the Windows app the voices are real; on the stand-in phone a voice is a tone of 300 Hz that lasts
   0.06 s for each letter.  (await import('/tests/say.js')).run('voice', 'captions', 'script', 'panel') */
import * as P from '/js/core/project.js';
import { pref } from '/js/core/store.js';
import { kind, voices, hush, speak } from '/js/core/host.js';
import { mix } from '/js/audio/mixer.js';
import { TX } from '/js/render/text.js';
import * as say from '/js/ui/say.js';
import { putCaptions, captionRows } from '/js/ui/library.js';
import { tests as all, run as go, ok, r2, near, open, ed, app } from '/tests/edit.js';

const { wait } = window.T, phone = kind === 'android', shot = name => window.SHOT?.(name), who = async (text, speed = 1) => ({ voice: say.choice(text, await voices()).voice, speed });
const spoken = () => ed.L.items.filter(r => r.c.said).sort((a, b) => a.start - b.start), until = async (f, ms = 6000) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await wait(30); return !!f(); };
/* how strong one tone is in the mix, without the voice itself */
const tone = async (t, hz = 440) => { const p = JSON.parse(JSON.stringify(ed.p)), n = 9600; for (const c of p.items) if (c.said) c.vol = 0; const [l] = await mix(p, t, n); let a = 0, b = 0; for (let i = 0; i < n; i++) { const w = 2 * Math.PI * hz * i / 48000; a += l[i] * Math.cos(w); b += l[i] * Math.sin(w); } return Math.hypot(a, b) * 2 / n; };
function hum(hz, secs, amp = 0.3) {
  const n = secs * 48000, w = new DataView(new ArrayBuffer(44 + n * 2)), str = (o, s) => [...s].forEach((c, i) => w.setUint8(o + i, c.charCodeAt(0))); str(0, 'RIFF'); w.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); w.setUint32(16, 16, true); w.setUint16(20, 1, true); w.setUint16(22, 1, true); w.setUint32(24, 48000, true); w.setUint32(28, 96000, true); w.setUint16(32, 2, true); w.setUint16(34, 16, true); str(36, 'data'); w.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) w.setInt16(44 + i * 2, amp * 32767 * Math.sin(2 * Math.PI * hz * i / 48000), true); return new File([w.buffer], 'Hum.wav', { type: 'audio/wav' });
}
const plain = async secs => { pref.set('say', {}); await open({ w: 1280, h: 720 }); ed.edit('Background', p => { p.main.push(P.newClip('color', { color: '#24405a', dur: secs })); }); };
const words = s => s.toLowerCase().match(/[a-z]+/g) || [];

Object.assign(all, {
  async voice() {
    await plain(20); const l = await voices(); ok('voices of the device', l.length > 0 && l.every(v => v.id && /^[a-z]{2,3}(-|$)/.test(v.lang)), `${l.length}: ${l.slice(0, 5).map(v => (v.name || v.id) + ' ' + v.lang).join()}`);
    const some = ['en-US', 'en-US', 'en-GB', 'ta-IN', 'hi-IN', 'ar-SA', 'ja-JP', 'ru-RU'].map((lang, i) => ({ id: 'v' + i, name: '', lang })), pick = (t, here = 'en-GB') => { const c = say.choice(t, some, here); return c.missing ? 'no ' + c.missing : c.lang; };
    const got = [pick('Hello there'), pick('Hello there', 'en-US'), pick('Hello there', 'fr-FR'), pick('வணக்கம் உலகம்'), pick('नमस्ते दुनिया'), pick('مرحبا بالعالم'), pick('سلام دنیا، یہ اردو ہے'), pick('こんにちは世界'), pick('Привет, мир'), pick('Γεια σου κόσμε'), pick('The number π is 3.14'), pick('2024')];
    ok('the letters decide the language', got.join() === 'en-GB,en-US,en-US,ta-IN,hi-IN,ar-SA,ar-SA,ja-JP,ru-RU,no Greek,en-GB,en-GB', got.join());
    const w = await who('Hello'), text = 'Hello there, this is a short test.', long = r => r.out - r.in, a = await say.reading(text, w), slow = await say.reading(text, { ...w, speed: 0.7 }), quick = await say.reading(text, { ...w, speed: 1.6 });
    ok('the silence around the voice is left out', a.in > 0 && a.m.dur - a.out > 0.15 && Math.abs(a.pcm[0]) < 0.02 && a.pcm.subarray(0, 4800).some(v => Math.abs(v) > 0.02), `${r2(a.in)} to ${r2(a.out)} of ${r2(a.m.dur)} s`); if (phone) ok('its length is right', near(long(a), 0.06 * text.length + 0.17, 0.02), r2(long(a)));
    ok('slower and quicker', long(slow) > long(a) * 1.15 && long(quick) < long(a) * 0.8, [slow, a, quick].map(r => r2(long(r))).join(' / ') + ' s'); ok('as loud as it should be', near(a.vol * a.pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0), 0.85, 0.02) || a.vol === 3, r2(a.vol));
    ok('only pictures: says so', (await say.reading('🙂🎉', w).catch(e => e.message)) === 'There are no words to read');
    const [m] = await app.act.take([hum(440, 20)]); ed.place([m], { at: 0 }); const t = P.newClip('text', { text: 'This is a title that takes a while to read, so it has to stay longer on the screen.', tx: { ...TX }, dur: 1.5 }), after = P.newClip('text', { text: 'Next', tx: { ...TX }, dur: 2 }); ed.put(after, 5, 0); ed.put(t, 3, 0); ed.commit('Texts'); const steps = ed.past.length;
    const s = await say.readOne(t.id, w), r = () => spoken()[0]; ok('the voice begins with its text', spoken().length === 1 && near(r().start, 3, 0.001) && s.said === t.id && s.voiceover, r2(r()?.start)); ok('the text stays until it is done', ed.row(t.id).dur >= r().dur - 0.001 && ed.row(t.id).dur < r().dur + 0.04, `${r2(ed.row(t.id).dur)} s`);
    ok('nothing lies in one place', new Set([ed.clip(t.id).lane, ed.clip(after.id).lane]).size === 2); ok('one step to undo', ed.past.length === steps + 1); ok('not in the way in the media list', !ed.p.bin.includes(s.media));
    const L = [1.5, 2.6, 3.4, 3 + r().dur - 0.3, 3 + r().dur + 0.6].map(x => tone(x)), [b0, b1, d0, d1, e1] = await Promise.all(L); ok('other sound goes down and comes back', near(b0, 0.3, 0.01) && near(b1, 0.3, 0.02) && near(d0, 0.09, 0.01) && near(d1, 0.09, 0.01) && near(e1, 0.3, 0.01), [b0, b1, d0, d1, e1].map(r2).join());
    const heard = await mix(ed.p, 3.1, 48000).then(([q]) => q.reduce((x, v) => Math.max(x, Math.abs(v)), 0)); ok('and the voice can be heard', heard > 0.4, r2(heard));
    const s2 = await say.readOne(t.id, { ...w, speed: 1.5 }); ok('reading it again takes the place of the first', spoken().length === 1 && r().c.id === s2.id && r().c.lane === s.lane && s2.id !== s.id); ed.undo(); ok('undo brings the first back', r()?.c.id === s.id); ed.undo(); ok('and then none', !spoken().length && near(ed.row(t.id).dur, 1.5));
    if (!phone) { const p = speak('one two three four five six seven '.repeat(1500), w.voice.id, 1); await wait(250); const t0 = performance.now(); hush(); ok('can be stopped', (await p) === null && performance.now() - t0 < 1500, Math.round(performance.now() - t0) + ' ms'); }
  },

  async captions() {
    await plain(26); const env = app.screen.env, list = [[0.5, 1.5, 'Welcome to my'], [2, 1.5, 'little garden.'], [5, 1.8, 'Here are the tomatoes.'], [7.2, 1.2, 'They need a lot of water every single day and some sun as well.'], [8.6, 1.4, 'That is all!'], [12, 6, 'Slowly'], [18, 5, 'now'], [23.2, 0.7, '🙂']];
    const w = await who('Hello'), n0 = putCaptions(list.map(([t, d, text]) => ({ t, d, text })), 'c2', 'Captions'), steps = ed.past.length; ok('captions are there', n0 === 8);
    const n = await say.readCaptions(env, w), S = spoken(); app.player.pause(); ok('sentences are read in one go', n === 6 && S.length === 6 && S[0].c.name === 'Welcome to my little garden.', S.map(r => r.c.name).join(' | '));
    ok('each begins with its caption', [0.5, 5, 7.2].every((t, i) => near(S[i].start, t, 0.02)) && near(S[4].start, 12, 0.02) && near(S[5].start, 18, 0.02), S.map(r => r2(r.start)).join()); ok('no two at once', S.every((r, i) => !i || r.start >= S[i - 1].end - 0.001), S.map(r => `${r2(r.start)}-${r2(r.end)}`).join(' '));
    ok('a long one is read quicker', S[3].start - 8.6 < 1.5 && S[2].dur < 3, `${r2(S[2].dur)} s`); ok('on one track, one step', new Set(S.map(r => r.c.lane)).size === 1 && ed.past.length === steps + 1); await say.readCaptions(env, w); app.player.pause(); ok('again instead of twice', spoken().length === 6); ed.undo(); ed.undo(); ok('undo', !spoken().length && captionRows().length === 8);
  },

  async script() {
    const long = 'Every word counts here. Is that so? '.repeat(120).trim(), b = say.bites(long, 1500); ok('long texts are cut at the end of a sentence', b.length === 3 && b.every(s => s.length <= 1500 && /[.?]$/.test(s)) && b.join(' ') === long, b.map(s => s.length).join()); ok('even without any', say.bites('a'.repeat(3100), 1500).join('') === 'a'.repeat(3100) && say.bites('word '.repeat(700), 1500).every(s => s.length <= 1500)); ok('paragraphs', say.parts('One.\n\n  Two two. \n\n🙂\nThree').join('|') === 'One.|Two two.|Three');
    await plain(24); pref.set('say', { caps: true }); putCaptions([{ t: 0.2, d: 1, text: 'Was here before' }, { t: 3, d: 1, text: 'Goes away' }], 'c2', 'Captions'); ed.seek(2); const text = 'This is the first paragraph, and it has a comma in it.\nThe second one is short.', w = await who(text), steps = ed.past.length;
    const n = await say.readScript(app.screen.env, text, w); app.player.pause(); const S = spoken(), C = captionRows(), mine = C.slice(1); ok('a clip for each paragraph', n === 2 && S.length === 2 && near(S[0].start, 2, 0.02) && near(S[1].start - S[0].end, 0.35, 0.03), S.map(r => `${r2(r.start)}-${r2(r.end)}`).join(' '));
    ok('the words as captions', C[0].c.text === 'Was here before' && mine.map(r => r.c.text).join(' ') === text.replace('\n', ' '), C.map(r => r.c.text).join(' | ')); ok('at the right time', near(mine[0].start, 2.05, 0.08) && mine[mine.length - 1].end > S[1].end - 0.2 && mine[mine.length - 1].end < S[1].end + 0.4 && mine.some(r => near(r.start, S[1].start + 0.05, 0.08)), mine.map(r => r2(r.start)).join());
    ok('each word has its moment', mine.every(r => r.c.words?.length === r.c.text.split(' ').length && r.c.words.every((q, i, l) => q.t >= 0 && q.t + q.d <= r.dur + 0.06 && (!i || q.t >= l[i - 1].t)))); ok('one step', ed.past.length === steps + 1); await shot('script.png');
    if (!phone) { const { transcribe } = await import('/js/ui/autocap.js'), r = await transcribe(ed.p, ed.total, { lang: 'en' }), h = words(r.captions.map(c => c.text).join(' ')), want = words(text), hit = want.filter(x => h.includes(x)).length; ok('the speech model understands the voice', hit >= want.length - 1, r.captions.map(c => c.text).join(' ')); const first = r.captions[0]; ok('and hears it when the captions show it', near(first.t, mine[0].start, 0.35), r2(first.t)); }
    ed.undo(); ok('undo', !spoken().length && captionRows().length === 2); pref.set('say', {});
  },

  async panel() {
    await plain(12); const t = P.newClip('text', { text: 'Press the button and listen.', tx: { ...TX }, dur: 3 }); ed.addItem(t, 'Text', 1); const S = app.screen, host = () => (S.phone ? S.sheet : S.insp), find = (s, at = host()) => [...at.querySelectorAll('button')].find(b => b.textContent === s); app.act.prop('say'); ok('the panel', await until(() => find('Add the voice')), host().innerText.replace(/\n+/g, ' | ')); await shot('say.png');
    find('Listen').click(); ok('listening', await until(() => find('Listen')?.classList.contains('lit'))); find('Listen').click(); await wait(50); ok('stops when tapped again', !find('Listen').classList.contains('lit') && !spoken().length); const go = find('Add the voice'); go.click(); ok('adding it', await until(() => spoken().length === 1 && find('Read it again'))); app.player.pause();
    if (phone) { const lang = () => host().querySelector('select[aria-label=Language]')?.value; ok('languages of the device', lang() === 'en-US' && host().querySelector('select[aria-label=Voice]').options.length === 2, lang()); ed.edit('Words', () => { ed.clip(t.id).text = 'வணக்கம், இது ஒரு சோதனை'; }); ok('other letters, other language', await until(() => lang() === 'ta-IN', 1500), lang()); ed.undo(); }
    // under Audio, Voice
    S.library('audio'); await wait(100); const lib = () => (S.phone ? S.sheet : S.lib); find('Voice', lib()).click(); await wait(200); const a = lib().querySelector('textarea'); a.value = 'My own words.'; a.dispatchEvent(new Event('input')); a.dispatchEvent(new Event('change')); await wait(200); ok('own words stay in their field', lib().querySelector('textarea').value === 'My own words.' && !!find('Add the voice', lib())); await shot('voice.png');
    ed.seek(6); find('Add the voice', lib()).click(); ok('a voice for them', await until(() => spoken().length === 2 && near(spoken()[1].start, 6, 0.02)), spoken().map(r => r.c.name).join(' | ')); app.player.pause();
    putCaptions([{ t: 2, d: 2, text: 'A caption.' }, { t: 5, d: 2, text: 'And one more.' }], 'c2', 'Captions'); S.library('text'); await wait(100); find('Captions', lib()).click(); ok('in the captions panel', await until(() => find('Read them all aloud', lib()))); await shot('capsay.png'); if (S.phone) S.close();
  }
});
export const run = go;
