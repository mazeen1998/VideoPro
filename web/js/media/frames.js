/* Getting the right picture out of a video, at any moment.
   A FrameCursor sits on one video track. exact(t) waits for the picture shown at time t (paused view, export).
   advance(t) never waits: it gives the best picture ready now and keeps decoding ahead (playback). */
import { lastAtOrBelow } from '../core/util.js';
import { phone } from '../core/host.js';

const FEED = 10;             // compressed pictures waiting inside the decoder
const SILENT = 12000, LONGEST = 60000;       // ms a picture may take: while the decoder gives nothing at all, and in any case
/* Which decoder suits a video. The video chip is needed for very big pictures and on phones. Elsewhere the processor is
   the better choice: it starts and jumps within a few hundredths of a second, where some graphics drivers take seconds. */
const strong = !matchMedia('(pointer: coarse)').matches && (navigator.hardwareConcurrency || 4) >= 6;
export const decoderFor = (v, pixels = 3.8e6) => (strong && v.w * v.h <= pixels && /^(avc|vp0?[89]|av01)/.test(v.codec) ? 'prefer-software' : 'no-preference');

/* called when the video chip has no room for one more video: whoever holds decoders without needing them lets go */
export const short = new Set();

export class FrameCursor {
  constructor(track, reader, { ahead = 5, hw = decoderFor(track) } = {}) {
    this.t = track; this.r = reader; this.ahead = ahead; this.hw = hw;
    this.hops = !phone && /^(avc|vp0?[89]|av01)/.test(track.codec);      // jumping back without a restart, which some graphics drivers take seconds for. Phones restart quickly
    this.came = 0; this.falls = 0; this.fell = this.rest = -Infinity;     // pictures since the last trouble; how often there was any, when, and until when to leave the chip alone
    this.frames = [];        // decoded and waiting, in the order they are shown
    this.cur = null;         // the picture on show
    this.feed = -1;          // next sample to decode; -1 means nothing has been started
    this.lastOut = -Infinity;
    this.keepFrom = -Infinity;
    this.lost = -Infinity;   // pictures up to here were skipped or thrown away; to show one of them, decoding goes back
    this.gen = 0; this.wake = []; this.version = 0;
    this.turn = 0; this.alive = -Infinity;       // counts the steps of playing; when the decoder last gave something
    this.used = performance.now();
  }
  get film() { return true; }
  get config() {
    const t = this.t, c = { codec: t.codec, codedWidth: t.w, codedHeight: t.h, hardwareAcceleration: this.hw };
    if (t.desc) c.description = t.desc;
    if (t.color && t.color.primaries) c.colorSpace = t.color;
    return c;
  }
  open() {
    this.dec = new VideoDecoder({ output: f => this.onFrame(f), error: e => this.onError(e) });
    this.dec.configure(this.config);
    this.dec.ondequeue = () => this.pump();
  }
  /* which sample shows at time t, and the key picture decoding must start from */
  locate(t) {
    const T = this.t, i = Math.max(0, lastAtOrBelow(T.pus, Math.round(t * 1e6) + 2, T.n));
    const s = T.order[i], us = T.pus[i];
    let k = Math.max(0, lastAtOrBelow(T.keys, s));
    while (k > 0 && T.us[T.keys[k]] > us) k--;
    return { us, s, key: T.keys[k] };
  }
  onFrame(f) {
    this.came++; this.alive = performance.now();
    if (this.hop !== undefined && f.timestamp !== this.hop) { f.close(); this.pump(); return; }              // still from before the jump
    this.hop = undefined; this.lastOut = Math.max(this.lastOut, f.timestamp);
    if (this.closed) f.close();
    else if (f.timestamp < this.keepFrom) { this.lost = Math.max(this.lost, f.timestamp); if (this.late) this.late.close(); this.late = f; }     // only kept in case nothing better comes
    else {
      let i = this.frames.length;
      while (i && this.frames[i - 1].timestamp > f.timestamp) i--;
      this.frames.splice(i, 0, f);
    }
    this.ring(); this.pump();
  }
  onError(e) {
    if (this.closed) return;
    const now = performance.now(), worked = this.came > 0; if (now - this.fell > 10000) this.falls = 0;
    this.came = 0; this.fell = now; this.falls++; if (this.dec && this.dec.state !== 'closed') this.dec.close(); this.dec = null; this.flushed = false; this.feed = -1; this.clear();
    // A video chip is taken away when another app needs it, and a phone's may have no room for one more video. Then it is
    // tried again. When it gives up on a file altogether, the processor usually manages, but not on phones with H.264 or H.265.
    if (this.falls <= 3 && (worked || phone)) { if (!worked) { this.rest = now + 120 * this.falls; for (const f of short) f(); } }
    else if (this.hw !== 'prefer-software' && !(phone && /^(avc|hvc|hev)/.test(this.t.codec))) this.hw = 'prefer-software';
    else this.err = e;
    this.ring();
  }
  /* an error that couldn't be helped. After a while there is another try */
  get stuck() { if (this.err && performance.now() - this.fell > 4000) { this.err = null; this.falls = 0; } return this.err; }
  ring() { const w = this.wake; this.wake = []; for (const f of w) f(); }
  wait() { return new Promise(r => { this.wake.push(r); setTimeout(r, 400); }); }
  clear() { for (const f of this.frames) f.close(); this.frames = []; if (this.late) { this.late.close(); this.late = null; } }

  /* makes sure decoding is on its way to the target */
  aim(g) {
    if (this.frames.some(f => f.timestamp === g.us) || (this.cur && this.cur.timestamp === g.us) || this.stuck || performance.now() < this.rest) return;
    const open = this.dec && this.dec.state === 'configured' && this.feed >= 0, live = open && !this.flushed;
    const emptying = open && this.flushed && this.drained !== this.gen;     // the last pictures of the file are on their way
    if ((live || emptying) && g.us > this.lastOut && g.key <= this.feed) return;
    this.gen++;
    if (live && g.us > this.lastOut) { this.lost = Math.max(this.lost, this.t.us[g.key] - 1); this.feed = g.key; return; }         // further on: jump to that key picture
    this.lost = -Infinity;
    if (open && this.hops) { this.clear(); this.flushed = false; this.lastOut = -Infinity; this.feed = g.key; this.hop = this.t.us[g.key]; return; }      // back: the same decoder starts again from an earlier key picture
    this.hop = undefined; if (!this.dec || this.dec.state === 'closed') this.open(); else { this.dec.reset(); this.dec.configure(this.config); }
    this.clear(); this.flushed = false; this.lastOut = -Infinity; this.feed = g.key;
  }
  async pump() {
    if (this.pumping || this.closed || this.feed < 0) return;
    this.pumping = true;
    try {
      while (!this.closed && this.dec && this.dec.state === 'configured') {
        if (this.frames.length >= this.ahead || this.dec.decodeQueueSize >= FEED) break;
        if (this.feed >= this.t.n) {
          if (!this.flushed) { this.flushed = true; const g = this.gen; this.dec.flush().then(() => { if (g === this.gen) { this.drained = g; this.ring(); } }, () => {}); }
          break;
        }
        const g = this.gen, i = this.feed, T = this.t;
        const data = await this.r.read(T.off[i], T.size[i]);
        if (g !== this.gen || this.closed) continue;                         // moved somewhere else meanwhile
        this.r.ahead(T.off[i] + T.size[i]);
        if (this.dec.state !== 'configured') break;
        this.dec.decode(new EncodedVideoChunk({ type: T.key[i] ? 'key' : 'delta', timestamp: T.us[i], duration: T.durUs[i], data }));
        this.feed = i + 1;
      }
    } catch (e) { if (!this.closed) this.onError(e); }
    this.pumping = false;
  }
  show(f) { if (this.cur && this.cur !== f) this.cur.close(); this.cur = f; this.version++; }
  /* moves on to the newest waiting picture that is not after the target */
  take(us) { while (this.frames.length && this.frames[0].timestamp <= us) this.show(this.frames.shift()); }

  async exact(t) {
    let since = this.used = performance.now(), again = false;
    const g = this.locate(t), gen = this.gen, turn = this.turn;
    if (this.cur && this.cur.timestamp === g.us) return this.cur;
    this.keepFrom = g.us;
    while (!this.closed) {
      if (this.stuck) throw this.err;
      const now = performance.now();
      if (now - Math.max(since, this.alive) > SILENT || now - since > LONGEST) {       // it gives no answer: once more with a new decoder
        const e = new Error('The decoder doesn’t answer'); if (again) throw e; again = true; since = now; this.onError(e); continue;
      }
      this.take(g.us);
      if (this.cur && this.cur.timestamp === g.us) break;
      // everything on hand comes later. Either this picture is missing from the file, then the next one will do, or they are from before a jump
      if (this.frames.length && (this.gen !== gen || (this.cur && this.cur.timestamp < g.us && this.lost < g.us))) { this.show(this.frames.shift()); break; }
      if (this.drained === this.gen && this.flushed && g.key <= this.feed && g.us > this.lastOut) {      // the end of the file
        if (this.late) { this.show(this.late); this.late = null; }
        break;
      }
      this.aim(g); this.pump();
      const woken = this.wait(); await woken;
      if (!this.free(t) || turn !== this.turn) break;                        // something newer was asked for, or it is playing now
    }
    return this.cur;
  }
  /* nobody needs another picture than this one right now */
  free(t) { return this.want === undefined || this.want === t; }
  advance(t) {
    this.used = performance.now(); this.turn++;
    const g = this.locate(t);
    this.take(g.us);
    if (!this.cur || this.cur.timestamp > g.us + 1e5 || this.cur.timestamp < g.us - 1e6) this.keepFrom = g.us;
    else this.keepFrom = this.cur.timestamp + 1;
    if (!(this.cur && this.cur.timestamp === g.us)) this.aim(g);
    this.pump();
    return this.cur;
  }
  /* waits for the picture after the one on show, for blending the two */
  async next() {
    const until = performance.now() + 4000;
    while (!this.closed && !this.err && !this.frames.length && this.drained !== this.gen && performance.now() < until) { this.keepFrom = -Infinity; this.pump(); await this.wait(); }
  }
  /* ready to start playing from t without a pause. Whoever needs a picture right now goes first */
  async prime(t) {
    const turn = this.turn; if (!this.free(t)) return;
    await this.exact(t); if (!this.free(t) || turn !== this.turn) return;
    this.keepFrom = -Infinity; this.advance(t);
  }
  close() {
    this.closed = true; this.clear();
    if (this.cur) { this.cur.close(); this.cur = null; }
    if (this.dec && this.dec.state !== 'closed') this.dec.close();
    this.ring();
  }
}

/* Very big pictures: the processor finds a single picture sooner, the video chip plays them more smoothly. This one uses
   each for what it does best, and the processor fills in until the chip has started. */
class DuoCursor {
  constructor(track, reader, o) { this.a = [track, reader, o]; this.soft = new FrameCursor(track, reader, { ...o, ahead: 2, hw: 'prefer-software' }); this.hard = null; this.on = this.soft; }
  get film() { return true; }
  get cur() { return this.on.cur; }
  get frames() { return this.on.frames; }
  get version() { return this.on === this.soft ? this.soft.version : -1 - this.hard.version; }
  get want() { return this.soft.want; }
  set want(v) { this.soft.want = v; }
  exact(t) { this.on = this.soft; return this.soft.exact(t); }
  advance(t) {
    if (!this.hard) this.hard = new FrameCursor(this.a[0], this.a[1], { ...this.a[2], hw: 'no-preference' });
    const f = this.hard.advance(t);
    if (f && (this.on === this.hard || Math.abs(f.timestamp / 1e6 - t) < 0.12)) { this.on = this.hard; return f; }
    this.on = this.soft; return this.soft.advance(t);
  }
  next() { return this.on.next(); }
  async prime(t) { const s = this.soft, turn = s.turn; if (!s.free(t) || this.hard) return; await s.exact(t); if (s.free(t) && turn === s.turn && !this.hard) this.advance(t); }
  close() { this.soft.close(); this.hard?.close(); }
}
/* the best way to read a video that is looked at and played. steady: read from beginning to end, as an export does */
export function openCursor(track, reader, { steady = false, ahead = 5 } = {}) {
  const both = !steady && strong && decoderFor(track) === 'no-preference' && decoderFor(track, 4e7) === 'prefer-software';
  return both ? new DuoCursor(track, reader, { ahead }) : new FrameCursor(track, reader, { ahead });
}

/* Moving pictures such as GIF: every picture is decoded once and kept */
export class AnimCursor {
  constructor(anim) { this.a = anim; this.version = 0; this.used = 0; this.cur = null; }
  pick(t) {
    const a = this.a, i = Math.max(0, lastAtOrBelow(a.starts, ((t % a.dur) + a.dur) % a.dur));
    const f = a.frames[i];
    if (f !== this.cur) { this.cur = f; this.version++; }
    this.used = performance.now();
    return f;
  }
  async exact(t) { return this.pick(t); }
  advance(t) { return this.pick(t); }
  async prime(t) { this.pick(t); }
  close() { this.cur = null; }
}

/* decodes an animated image into bitmaps, no bigger than max pixels on a side, and smaller when there are very many */
export async function readAnim(blob, max = 720) {
  if (!('ImageDecoder' in window)) return null;
  const type = blob.type || 'image/gif';
  if (!(await ImageDecoder.isTypeSupported(type))) return null;
  const dec = new ImageDecoder({ data: await blob.arrayBuffer(), type });
  await dec.tracks.ready; await dec.completed;
  const n = dec.tracks.selectedTrack ? dec.tracks.selectedTrack.frameCount : 1;
  if (n < 2) { dec.close(); return null; }
  const frames = [], starts = [];
  let t = 0;
  for (let i = 0; i < Math.min(n, 600); i++) {
    const { image } = await dec.decode({ frameIndex: i });
    const k = Math.min(1, max / Math.max(image.displayWidth, image.displayHeight), Math.sqrt((phone ? 25e6 : 80e6) / (Math.min(n, 600) * image.displayWidth * image.displayHeight)));
    frames.push(await createImageBitmap(image, { resizeWidth: Math.max(1, Math.round(image.displayWidth * k)), resizeHeight: Math.max(1, Math.round(image.displayHeight * k)), resizeQuality: 'high' }));
    starts.push(t);
    const d = (image.duration || 100000) / 1e6;
    t += d < 0.02 ? 0.1 : d;                      // browsers treat very short delays as a tenth of a second
    image.close();
  }
  dec.close();
  return { frames, starts, dur: t, w: frames[0].width, h: frames[0].height };
}
