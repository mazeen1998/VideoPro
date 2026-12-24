/* Reading parts of a media file without loading all of it.
   A source has { size, read(offset, length) }. Cached keeps recent blocks, so the many small reads a video needs
   don't each touch the disk. */
import { phone } from '../core/host.js';

export class BlobSource {
  constructor(blob) { this.blob = blob; this.size = blob.size; }
  async read(off, len) { return new Uint8Array(await this.blob.slice(off, off + len).arrayBuffer()); }
}

/* a file the Windows or Android app serves from where it is, by address */
export class UrlSource {
  constructor(url, size) { this.url = url; this.size = size; }
  async read(off, len) {
    const end = Math.min(this.size, off + len) - 1;
    if (end < off) return new Uint8Array(0);
    // the part is named in the address: some phones' web engines handle a Range header themselves, and get it wrong
    const r = await fetch(`${this.url}?${off}-${end}`), a = r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    if (!a || a.length !== end - off + 1) throw new Error('The file could not be read. Was it moved or deleted?');
    return a;
  }
}

/* the blocks of all files together, one megabyte each; those unused for the longest time go first */
const kept = new Map(), MOST = phone ? 48 : 160; let files = 0;
export class Cached {
  constructor(src) { this.src = src; this.size = src.size; this.block = 1 << 20; this.id = ++files; }
  get(i) {
    const k = this.id + ':' + i; let p = kept.get(k);
    if (p) kept.delete(k);                     // re-inserted below, so the map stays in order of last use
    else {
      p = this.src.read(i * this.block, Math.min(this.block, this.size - i * this.block));
      p.catch(() => kept.delete(k));
    }
    kept.set(k, p);
    if (kept.size > MOST) kept.delete(kept.keys().next().value);
    return p;
  }
  async read(off, len) {
    len = Math.max(0, Math.min(len, this.size - off));
    if (!len) return new Uint8Array(0);
    const a = Math.floor(off / this.block), b = Math.floor((off + len - 1) / this.block);
    if (a === b) { const d = await this.get(a), s = off - a * this.block; return d.subarray(s, s + len); }
    if (len > this.block * 8) return this.src.read(off, len);
    const parts = await Promise.all(Array.from({ length: b - a + 1 }, (_, k) => this.get(a + k)));
    const out = new Uint8Array(len);
    let w = 0;
    parts.forEach((d, k) => { const s = k ? 0 : off - a * this.block, piece = d.subarray(s, Math.min(d.length, s + len - w)); out.set(piece, w); w += piece.length; });
    return out;
  }
  /* starts loading the block after this position */
  ahead(off) { const i = Math.floor(off / this.block) + 1; if (i * this.block < this.size && !kept.has(this.id + ':' + i)) this.get(i).catch(() => {}); }
}
