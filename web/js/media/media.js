/* The media library: what each imported file is, and how to read it. */
import { uid } from '../core/util.js';
import * as store from '../core/store.js';
import { BlobSource, UrlSource, Cached } from './reader.js';
import { readMp4 } from './mp4.js';
import { readWebm } from './webm.js';
import { readSound } from './audiofile.js';
import { FrameCursor, decoderFor, readAnim } from './frames.js';
import { phone } from '../core/host.js';

export const lib = new Map();
/* Decoded photos are big: one from a phone fills 50 MB. While editing they are read no larger than the preview needs, only
   an export takes them at FULL size, and just the latest stay in memory: ROOM is their pixels together, 4 bytes each. */
export const SIDE = phone ? 2048 : 2560, FULL = 4096, ROOM = phone ? 40e6 : 80e6;
const photos = new Map();                              // "media:side" -> { p: promise of the bitmap, px }
function trim() { let px = 0; for (const x of photos.values()) px += x.px; for (const [k, x] of photos) { if (px <= ROOM) break; if (x.px) { px -= x.px; photos.delete(k); } } }
export const photosHeld = () => [...photos.values()].reduce((a, x) => a + x.px, 0);
const EXT = { mp4: 'mp4', m4v: 'mp4', mov: 'mp4', '3gp': 'mp4', '3g2': 'mp4', m4a: 'mp4', m4b: 'mp4', aac: 'aac', webm: 'webm', mkv: 'webm', mka: 'webm', weba: 'webm', mp3: 'mp3', wav: 'wav', ogg: 'other', oga: 'other', opus: 'other', flac: 'other' };
const NOPLAY = /\.(avi|wmv|flv|mpg|mpeg|vob|mts|m2ts|ts|rm|rmvb|asf|divx)$/i;
export const ACCEPT = 'video/*,audio/*,image/*,.mkv,.mov,.m4a,.mp3,.wav,.flac,.ogg,.opus,.webm';

export class Media {
  constructor(rec) { this.rec = rec; this.id = rec.id; }
  get kind() { return this.rec.kind; }
  get dur() { return this.rec.dur || 0; }
  get name() { return this.rec.name; }
  source() { return this.src || (this.src = new Cached(this.rec.blob ? new BlobSource(this.rec.blob) : new UrlSource(this.rec.url, this.rec.size))); }
  async blob() { return this.rec.blob || (await fetch(this.rec.url)).blob(); }
  /* reads the file's index once, when first needed */
  open() {
    return this.opening || (this.opening = (async () => {
      const r = this.source(), fmt = this.rec.fmt;
      const m = fmt === 'webm' ? await readWebm(r) : fmt === 'mp4' ? await readMp4(r) : { tracks: [await readSound(r, fmt, () => this.blob())] };
      this.video = m.tracks.find(t => t.type === 'video' && t.codec) || null;
      this.audio = m.tracks.find(t => t.type === 'audio' && t.codec) || null;
      this.tracks = m.tracks;
      return this;
    })().catch(e => { this.opening = null; throw e; }));
  }
  /* a photo, no longer than side on its longer side */
  bitmap(side = SIDE) {
    const k = this.id + ':' + side; let x = photos.get(k);
    if (x) photos.delete(k); else { x = { px: 0, p: this.decode(side) }; x.p.then(b => { x.px = b.width * b.height; trim(); }, () => photos.delete(k)); }
    photos.set(k, x); return x.p;
  }
  async decode(side) {
    const b = await this.blob(), svg = /svg/.test(this.rec.type), i = svg ? await drawSvg(b) : await createImageBitmap(b, { imageOrientation: 'from-image' }), k = side / Math.max(i.width, i.height);
    this.size = [i.width, i.height]; if (svg || k >= 1) return i;
    const s = await createImageBitmap(i, { resizeWidth: Math.max(1, Math.round(i.width * k)), resizeHeight: Math.max(1, Math.round(i.height * k)), resizeQuality: 'high' }); i.close(); return s;
  }
  anim() { return this.moving || (this.moving = this.blob().then(b => readAnim(b.type ? b : new Blob([b], { type: this.rec.type })))); }
}
async function drawSvg(b) {
  const u = URL.createObjectURL(b), i = new Image();
  try { i.src = u; await i.decode(); const w = i.naturalWidth || 512, h = i.naturalHeight || 512, k = 1024 / Math.max(w, h), c = new OffscreenCanvas(Math.round(w * k), Math.round(h * k)); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.transferToImageBitmap(); } finally { URL.revokeObjectURL(u); }
}

function sniff(b, name) {
  const s = (a, n) => String.fromCharCode(...b.subarray(a, a + n)), ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  if (s(4, 4) === 'ftyp' || ['moov', 'mdat', 'wide', 'free', 'skip'].includes(s(4, 4))) return 'mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WAVE') return 'wav';
  if (s(0, 3) === 'ID3') return ext === 'aac' ? 'aac' : 'mp3';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'aac';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'mp3';
  if (s(0, 4) === 'OggS' || s(0, 4) === 'fLaC') return 'other';
  return EXT[ext] || null;
}
const isImage = (b, type, name) => /^image\//.test(type) || /\.(jpe?g|png|gif|webp|avif|bmp|svg|heic|heif)$/i.test(name);

const canHear = async t => !!t && (t.codec === 'pcm' || !!t.whole || !!(await AudioDecoder.isConfigSupported({ codec: t.codec, sampleRate: t.rate, numberOfChannels: t.ch, ...(t.desc ? { description: t.desc } : {}) }).catch(() => null))?.supported);
/* works out what a file is. file: a File, or { name, size, type, url, path } from the Windows or Android app */
export async function probe(file, extra = {}) {
  const rec = { id: uid(), name: file.name || 'Untitled', size: file.size, type: file.type || '', added: Date.now(), ...extra };
  if (file instanceof Blob) rec.blob = file; else { rec.url = file.url; rec.path = file.path; rec.ref = file.ref; }
  const m = new Media(rec), head = await m.source().read(0, 32);
  if (isImage(head, rec.type, rec.name)) {
    rec.kind = 'image';
    if (/\.hei[cf]$/i.test(rec.name) || /hei[cf]/.test(rec.type)) { try { await m.bitmap(); } catch { throw new Error('HEIC photos can’t be opened here. Save the photo as JPG first.'); } }
    if (!rec.type) rec.type = 'image/' + (rec.name.match(/\.([a-z0-9]+)$/i)?.[1] || 'png').toLowerCase().replace('jpg', 'jpeg');
    if (/gif|webp|png|avif/.test(rec.type)) { const a = await m.anim().catch(() => null); if (a) { rec.kind = 'anim'; rec.dur = a.dur; rec.w = a.w; rec.h = a.h; } }
    if (rec.kind === 'image') { await m.bitmap(); [rec.w, rec.h] = m.size; }
  } else {
    rec.fmt = sniff(head, rec.name);
    if (!rec.fmt) throw new Error(NOPLAY.test(rec.name) ? 'This video type can’t be opened. Convert it to MP4 first.' : 'This is not a video, photo or sound file that VideoPro can open.');
    await m.open();
    const v = m.video, badV = m.tracks.find(t => t.type === 'video' && !t.codec), sound = m.audio || m.tracks.find(t => t.type === 'audio'), a = await canHear(m.audio) ? m.audio : null, dumb = sound && !a ? sound.codec || sound.bad || 'unknown' : null;
    if (v) {
      const ok = await VideoDecoder.isConfigSupported({ codec: v.codec, codedWidth: v.w, codedHeight: v.h, ...(v.desc ? { description: v.desc } : {}) }).catch(() => null);
      if (!ok || !ok.supported) throw new Error(`This device can’t decode this video (${v.codec}). Convert it to H.264 MP4 first.`);
      Object.assign(rec, { kind: 'video', w: v.dw, h: v.dh, fps: v.fps, dur: v.end, codec: v.codec, sound: !!a, ...(v.flip ? { flip: true } : {}), ...(dumb ? { mute: dumb } : {}) });
      if (a) rec.dur = Math.max(v.end, Math.min(a.end, v.end + 0.5));
    } else if (a) Object.assign(rec, { kind: 'audio', dur: a.end, sound: true, codec: a.codec, ...(badV && !/^audio/.test(rec.type) && !/\.(m4a|m4b|mka|aac)$/i.test(rec.name) ? { blind: badV.bad || 'unknown' } : {}) });
    else if (dumb && !badV) throw new Error(`This kind of sound (${dumb}) can’t be opened here. Convert it to MP3 or WAV first.`);
    else throw new Error(badV ? `This kind of video (${badV.bad || 'unknown'}) can’t be opened. Convert it to H.264 MP4 first.` : 'No video or sound was found in this file.');
  }
  return m;
}
export async function addMedia(m, { save = true } = {}) {
  if (m.kind !== 'audio') m.rec.thumb = await poster(m).catch(() => null);
  lib.set(m.id, m);
  if (save) await store.put('media', m.id, m.rec);
  return m;
}
export async function loadMedia(ids) {
  await Promise.all([...ids].filter(i => !lib.has(i)).map(async i => { const r = await store.get('media', i); if (r) lib.set(i, new Media(r)); }));
}
export async function dropMedia(id) { lib.delete(id); strips.delete(id); await store.del('media', id); for (const k of ['peaks:', 'env:', 'move:']) await store.del('extra', k + id); }

/* one still picture as a canvas, h pixels tall. calm: for a steadied clip, gives what to take off a picture (see steady.js) */
export async function still(m, t, h = 160, calm = null) {
  let src, w0, h0, rot = 0, cur = null;
  if (m.kind === 'video') { await m.open(); cur = new FrameCursor(m.video, m.source(), { ahead: 1, hw: decoderFor(m.video, 4e7) }); src = await cur.exact(t); if (!src) { cur.close(); return null; } w0 = m.rec.w; h0 = m.rec.h; rot = m.video.rot; }
  else if (m.kind === 'anim') { const a = await m.anim(); src = a.frames[0]; w0 = a.w; h0 = a.h; }
  else { src = await m.bitmap(); w0 = src.width; h0 = src.height; }
  const c = document.createElement('canvas'); paintStill(c, src, w0, h0, rot, h, cur && calm?.(src.timestamp));
  if (cur) cur.close();
  return c;
}
export function paintStill(c, src, w0, h0, rot, h, st) {
  c.height = Math.max(1, Math.round(h)); c.width = Math.max(1, Math.round(h * w0 / h0));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 180);
  const s = rot % 180 ? [c.height, c.width] : [c.width, c.height];
  if (st) { const [a, b, d, e] = st.A, q = a * e - b * d, [u, v] = st.D, [W, H] = s; x.transform(e / q, -d / q * H / W, -b / q * W / H, a / q, (b * v - e * u) / q * W, (d * u - a * v) / q * H); }        // the other way round: from the file to the calm picture
  x.drawImage(src, -s[0] / 2, -s[1] / 2, s[0], s[1]);
}
const poster = async m => { const c = await still(m, Math.min(1, (m.dur || 0) * 0.1), 200); return c ? c.toDataURL('image/webp', 0.75) : null; };

/* ---------- small pictures along the timeline ---------- */
const strips = new Map(), queue = [], made = [];       // media id -> Map(second -> ImageBitmap); all of them, oldest first
let busy = false;
function add(s, key, b) { s.set(key, b); made.push([s, key, b]); if (made.length > (phone ? 500 : 1500)) { const [o, k, x] = made.shift(); if (o.get(k) === x) o.delete(k); x.close(); } }
export const onThumb = new Set();
/* the nearest picture there is; asks for a better one if this isn't close enough */
export function thumb(m, t, step) {
  let s = strips.get(m.id); if (!s) strips.set(m.id, s = new Map());
  if (m.kind !== 'video') { if (!s.has(0)) want(m, 0, s); return s.get(0) || null; }
  const k = Math.max(0, Math.min(Math.round(t / step) * step, Math.max(0, m.dur - 0.05))), key = Math.round(k * 100);
  const hit = s.get(key);
  if (hit) return hit;
  if (hit === undefined) want(m, key, s);
  let best = null, gap = Infinity; for (const [q, b] of s) if (b && Math.abs(q - key) < gap) { gap = Math.abs(q - key); best = b; }
  return best;
}
function want(m, key, s) { s.set(key, null); queue.push([m, key, s]); if (queue.length > 160) { const [, k, o] = queue.shift(); if (!o.get(k)) o.delete(k); } work(); }
async function work() {
  if (busy) return; busy = true;
  let cur = null, of = null;
  const c = document.createElement('canvas');
  while (queue.length) {
    const [m, key, s] = queue.pop();                   // the latest request is the one on screen
    try {
      let src, rot = 0, w = m.rec.w, h = m.rec.h;
      if (m.kind === 'video') {
        if (of !== m) { if (cur) cur.close(); await m.open(); cur = new FrameCursor(m.video, m.source(), { ahead: 1, hw: decoderFor(m.video, 4e7) }); of = m; }
        // the nearest picture that stands alone is quick to decode; a far one would look wrong
        const g = cur.locate(key / 100), ku = m.video.us[g.key]; rot = m.video.rot;
        src = await cur.exact(g.us - ku < 1.2e6 ? ku / 1e6 + 1e-4 : key / 100);
      } else if (m.kind === 'anim') src = (await m.anim()).frames[0]; else src = await m.bitmap();
      if (src) { paintStill(c, src, w, h, rot, 84); add(s, key, await createImageBitmap(c)); for (const f of onThumb) f(); }
    } catch { s.delete(key); if (cur) { cur.close(); cur = null; of = null; } }
    if (!queue.length) await new Promise(r => setTimeout(r, 300));
  }
  if (cur) cur.close();
  busy = false;
}
