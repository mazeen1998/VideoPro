/* Subtitle files: reading SRT and VTT, writing SRT */
const sec = s => { const m = s.trim().match(/(?:(\d+):)?(\d+):(\d+)[.,](\d+)/); return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +('0.' + m[4]) : NaN; };
export function parseSrt(text) {
  const out = [];
  for (const b of text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const L = b.split('\n'), i = L.findIndex(l => l.includes('-->')); if (i < 0) continue;
    const [a, z] = L[i].split('-->').map(sec), s = L.slice(i + 1).join('\n').replace(/<[^>]+>|\{\\[^}]*\}/g, '').trim(); if (s && z > a) out.push({ t: a, d: z - a, text: s });
  }
  return out;
}
const stamp = t => { const ms = Math.round(t * 1000), p = (n, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
export const makeSrt = list => list.map((c, i) => `${i + 1}\r\n${stamp(c.t)} --> ${stamp(c.t + c.d)}\r\n${c.text.replace(/\n/g, '\r\n')}\r\n`).join('\r\n');
