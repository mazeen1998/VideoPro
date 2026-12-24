/* The level in a video file says how strong a player has to be. Video chips often write one far above what the video needs
   (5.0 for plain 1080p, 6.1 or the High tier for H.265), and older televisions and phones then refuse the file without
   trying. Some write one that is too low. This writes the lowest level of the standard that the finished video really keeps
   to. A header it doesn't fully understand stays as it was. */

/* level, dots in a picture, dots a second (both in blocks of 16 by 16), blocks a player keeps, bits a second and in its store (High profile) */
const H264 = [[30, 1620, 40500, 8100, 12.5e6, 12.5e6], [31, 3600, 108000, 18000, 17.5e6, 17.5e6], [32, 5120, 216000, 20480, 25e6, 25e6], [40, 8192, 245760, 32768, 25e6, 31.25e6], [41, 8192, 245760, 32768, 62.5e6, 78.125e6], [42, 8704, 522240, 34816, 62.5e6, 78.125e6],
  [50, 22080, 589824, 110400, 168.75e6, 168.75e6], [51, 36864, 983040, 184320, 300e6, 300e6], [52, 36864, 2073600, 184320, 300e6, 300e6], [60, 139264, 4177920, 696320, 300e6, 300e6], [61, 139264, 8355840, 696320, 600e6, 600e6]];
/* level, dots in a picture, dots a second, bits a second (Main tier; its store holds one second) */
const H265 = [[90, 552960, 16588800, 6e6], [93, 983040, 33177600, 10e6], [120, 2228224, 66846720, 12e6], [123, 2228224, 133693440, 20e6], [150, 8912896, 267386880, 25e6], [153, 8912896, 534773760, 40e6], [156, 8912896, 1069547520, 60e6], [180, 35651584, 1069547520, 60e6], [183, 35651584, 2139095040, 120e6]];

/* reads single bits. A 3 after two zeros is only filling and is left out */
class Bits {
  constructor(b) { const r = []; let z = 0; for (const v of b) { if (z >= 2 && v === 3) { z = 0; continue; } r.push(v); z = v ? 0 : z + 1; } this.b = r; this.i = 0; }
  u(n) { let v = 0; for (; n; n--, this.i++) { if (this.i >> 3 >= this.b.length) throw new Error('header too short'); v = v * 2 + (this.b[this.i >> 3] >> 7 - (this.i & 7) & 1); } return v; }
  e() { let z = 0; while (!this.u(1)) if (++z > 31) throw new Error('not a number'); return 2 ** z - 1 + this.u(z); }
}
/* how many pictures a player has to keep, as the header says */
function kept264(sps) {
  const r = new Bits(sps); r.u(8); const profile = r.u(8); r.u(16); r.e();
  if (profile >= 100 || profile === 44) { if (r.e() === 3) r.u(1); r.e(); r.e(); r.u(1); if (r.u(1)) throw new Error('own tables'); }
  r.e(); const order = r.e(); if (order === 0) r.e(); else if (order === 1) { r.u(1); r.e(); r.e(); for (let n = r.e(); n; n--) r.e(); }
  const refs = r.e(); r.u(1); r.e(); r.e(); if (!r.u(1)) r.u(1); r.u(1); if (r.u(1)) for (let i = 0; i < 4; i++) r.e();
  if (!r.u(1)) return refs;
  const rates = () => { let n = r.e() + 1; r.u(8); for (; n; n--) { r.e(); r.e(); r.u(1); } r.u(20); };
  if (r.u(1) && r.u(8) === 255) r.u(32); if (r.u(1)) r.u(1); if (r.u(1)) { r.u(4); if (r.u(1)) r.u(24); } if (r.u(1)) { r.e(); r.e(); } if (r.u(1)) r.u(65);
  const a = r.u(1); if (a) rates(); const b = r.u(1); if (b) rates(); if (a || b) r.u(1); r.u(1);
  if (!r.u(1)) return refs; r.u(1); r.e(); r.e(); r.e(); r.e(); r.e(); return Math.max(refs, r.e());
}
function kept265(sps) {
  const r = new Bits(sps); r.u(20); const subs = r.u(3); r.u(1); r.u(96);
  if (subs) { const has = Array.from({ length: 8 }, (_, i) => i < subs ? [r.u(1), r.u(1)] : (r.u(2), [0, 0])); for (const [p, l] of has) { if (p) r.u(88); if (l) r.u(8); } }
  r.e(); if (r.e() === 3) r.u(1); r.e(); r.e(); if (r.u(1)) for (let i = 0; i < 4; i++) r.e(); r.e(); r.e(); r.e();
  let most = 0; for (let i = r.u(1) ? 0 : subs; i <= subs; i++) { most = Math.max(most, r.e() + 1); r.e(); r.e(); } return most;
}
/* where byte k is, not counting the filling */
function place(b, k) { let z = 0, n = 0; for (let i = 0; i < b.length; i++) { if (z >= 2 && b[i] === 3) { z = 0; continue; } if (n++ === k) return i; z = b[i] ? 0 : z + 1; } throw new Error('header too short'); }
/* does the data arrive in time, when a player takes in so many bits a second and stores so many? */
const flows = (sizes, fps, rate, store) => { let left = store; for (const n of sizes) { left -= n * 8; if (left < 0) return false; left = Math.min(store, left + rate / fps); } return true; };

/* the level to write instead of the one there, or null to leave it. fits: the size, the speed and the pictures kept.
   calm: the amount of data too, which is never a reason to raise a level, as players seldom mind */
function better(table, has, fits, calm, tier) {
  const l = table.find(r => fits(r) && calm(r)); if (l && (l[0] < has || (tier && l[0] === has))) return l[0];
  const p = table.find(fits); return p && p[0] > has ? p[0] : null;
}
/* desc: the avcC or hvcC of the file. v: w, h, fps and the bytes of every picture. Gives back the header to write */
export function lowest(desc, hevc, { w, h, fps, sizes }) {
  try {
    const d = Uint8Array.from(desc), len = i => d[i] << 8 | d[i + 1], sets = [];
    if (hevc) {
      const tier = d[1] >> 5 & 1;                      // the High tier: only allows more data, and not every player knows it
      for (let i = 23, k = d[22]; k; k--) { const kind = d[i] & 63; let n = len(i + 1); for (i += 3; n; n--) { sets.push([kind, d.subarray(i + 2, i + 2 + len(i))]); i += 2 + len(i); } }
      const sps = sets.filter(s => s[0] === 33), keep = Math.max(...sps.map(s => kept265(s[1]))), dots = Math.ceil(w / 8) * Math.ceil(h / 8) * 64, room = max => dots <= max / 4 ? 16 : dots <= max / 2 ? 12 : dots <= max * 0.75 ? 8 : 6;
      const l = sps.length && better(H265, d[12], ([, most, speed]) => dots <= most && Math.max(w, h) <= Math.sqrt(most * 8) && dots * fps <= speed && keep <= room(most), ([, , , rate]) => flows(sizes, fps, rate, rate), tier); if (!l) return desc;
      const main = tier && l <= d[12]; if (main) d[1] &= 0xdf; d[12] = l;
      for (const [kind, s] of sets) if (kind === 32 || kind === 33) { const at = kind === 32 ? 17 : 14; s[place(s, at)] = l; if (main) s[place(s, at - 11)] &= 0xdf; }
    } else {
      for (let i = 6, n = d[5] & 31; n; n--) { sets.push(d.subarray(i + 2, i + 2 + len(i))); i += 2 + len(i); }
      const keep = Math.max(...sets.map(kept264)), wide = Math.ceil(w / 16), high = Math.ceil(h / 16), n = wide * high, share = d[1] >= 100 ? 1 : 0.8;
      const l = sets.length && better(H264, d[3], ([, most, speed, store]) => n <= most && Math.max(wide, high) <= Math.sqrt(most * 8) && n * fps <= speed && keep * n <= store, ([, , , , rate, cpb]) => flows(sizes, fps, rate * share, cpb * share)); if (!l) return desc;
      d[3] = l; for (const s of sets) s[3] = l;
    }
    return d;
  } catch (e) { console.warn('The header stays as it is:', e.message); return desc; }
}
