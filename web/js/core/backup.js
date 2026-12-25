/* A project with everything it uses in one file, to keep somewhere safe or to go on with on another device.

   The file: 8 letters that say what it is, 8 bytes with the length of the list, the list (JSON), then the media one after
   the other. The list says what each piece is and how long it is. Pictures, videos and sounds are copied as they are. */
import * as store from './store.js';
import { mediaIds } from './project.js';
import { uid, breathe } from './util.js';
import { Media, lib } from '../media/media.js';

const MARK = 'VIDEOPRO', PIECE = 8 << 20, text = new TextEncoder(), KINDS = { Float32Array, Float64Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array, Uint8ClampedArray, BigInt64Array };
const stop = signal => { if (signal?.aborted) throw Object.assign(new Error('Stopped'), { stopped: true }); };

/* lists of numbers (colour tables, measured movement) don't survive JSON as they are */
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
const wrap = v => (v instanceof ArrayBuffer ? { $: 'ArrayBuffer', d: b64(new Uint8Array(v)) } : ArrayBuffer.isView(v) ? { $: v.constructor.name, d: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : Array.isArray(v) ? v.map(wrap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrap(x)])) : v);
const unwrap = v => { if (Array.isArray(v)) return v.map(unwrap); if (!v || typeof v !== 'object') return v; if (typeof v.$ !== 'string') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unwrap(x)])); const u = Uint8Array.from(atob(v.d), c => c.charCodeAt(0)); return v.$ === 'ArrayBuffer' ? u.buffer : KINDS[v.$] ? new KINDS[v.$](u.buffer) : null; };

/* which of the brought-in fonts, colour tables and measurements belong to this project */
async function extras(p, ids) {
  const said = JSON.stringify(p), out = {};
  for (const k of await store.keys('extra')) { if (typeof k !== 'string') continue; const at = k.indexOf(':'), kind = k.slice(0, at), name = k.slice(at + 1); if (kind === 'font' ? said.includes(JSON.stringify(name).slice(1, -1)) : (kind === 'lut' || kind === 'move') && ids.has(name)) out[k] = wrap(await store.get('extra', k)); }
  return out;
}

/* writes the project to a place from host.saver. Gives back the names of files that are not there any more. */
export async function writeBackup(p, sink, { onProgress = () => {}, signal } = {}) {
  const ids = mediaIds(p), list = [], lost = [];
  for (const id of ids) {
    const rec = await store.get('media', id); if (!rec) continue;
    const src = new Media(rec).source().src; try { await src.read(0, Math.min(32, src.size)); } catch { lost.push(rec.name); continue; }
    const { blob, url, path, ref, ...about } = rec; list.push({ src, about: { ...about, size: src.size } });
  }
  const head = text.encode(JSON.stringify({ v: 1, project: p, media: list.map(m => m.about), extra: await extras(p, ids) })), start = new Uint8Array(16); start.set(text.encode(MARK)); new DataView(start.buffer).setBigUint64(8, BigInt(head.length));
  const all = list.reduce((n, m) => n + m.about.size, 0); let at = 0, done = 0; const put = async d => { await sink.write(at, d); at += d.length; };
  await put(start); await put(head);
  for (const { src, about } of list) for (let i = 0; i < about.size; i += PIECE) { stop(signal); const d = await src.read(i, Math.min(PIECE, about.size - i)); await put(d); done += d.length; onProgress(all ? done / all : 1, about.name); await breathe(); }
  return { size: at, lost };
}

/* takes a backup in. The media are kept inside this app from then on. Gives back the project's id. */
export async function readBackup(file, { onProgress = () => {}, signal } = {}) {
  const wrong = () => new Error('This is not a VideoPro backup, or it is damaged.'), part = async (a, n) => new Uint8Array(await file.slice(a, a + n).arrayBuffer());
  const start = await part(0, 16); if (start.length < 16 || new TextDecoder().decode(start.subarray(0, 8)) !== MARK) throw wrong();
  const len = Number(new DataView(start.buffer).getBigUint64(8)); if (len > file.size - 16) throw wrong();
  let list; try { list = JSON.parse(new TextDecoder().decode(await part(16, len))); } catch { throw wrong(); }
  const { project: p, media = [], extra = {} } = list; if (!p || !Array.isArray(p.main) || !Array.isArray(p.items)) throw wrong(); if (list.v > 1 || p.v > 1) throw new Error('This backup was made by a newer VideoPro. Update this one first.');
  let at = 16 + len; const all = media.reduce((n, m) => n + m.size, 0); if (at + all > file.size) throw new Error('This backup is incomplete. The end of the file is missing.');
  const fresh = []; let done = 0;
  try {
    for (const m of media) {
      stop(signal); onProgress(all ? done / all : 0, m.name); const from = at; at += m.size; done += m.size;
      const old = await store.get('media', m.id); if (old) { try { const s = new Media(old).source().src; if (s.size === m.size) { await s.read(Math.max(0, m.size - 32), 32); continue; } } catch { /* moved or deleted: the copy from the backup takes its place */ } }
      await store.put('media', m.id, { ...m, added: Date.now(), blob: new File([file.slice(from, at)], m.name, { type: m.type }) }); lib.delete(m.id); if (!old) fresh.push(m.id);
    }
    stop(signal); for (const [k, v] of Object.entries(extra)) if (/^(font|lut|move):/.test(k) && !(await store.get('extra', k))) await store.put('extra', k, unwrap(v));
    const twin = await store.get('projects', p.id); if (twin) { p.id = uid(); p.name = (p.name || 'Video') + ' (from backup)'; } await store.put('projects', p.id, p);
  } catch (e) { for (const id of fresh) await store.del('media', id).catch(() => {}); if (e?.name === 'QuotaExceededError') throw new Error('There is not enough room for this backup on this device.'); throw e; }
  onProgress(1); return p.id;
}
