/* Heavy sound work, away from the screen: changing a clip's sound, and playing the built-in music and effects */
import { Chain } from './dsp.js';
import { srcAt, clipDur } from '../core/project.js';
import { renderTrack } from './synth.js';

const ROOM = 8191;                                  // full scale of a sound in 16 bits, which leaves room for four times as loud: it may be turned down afterwards
const jobs = new Map();
onmessage = ({ data: m }) => {
  try {
    if (m.do === 'open') {
      const c = m.clip, d = clipDur(c), plain = (c.speed || 1) === 1 && !c.curve;
      // the chain sees a stream that starts "lead" seconds before the clip and runs forwards even when the clip is reversed
      const map = plain ? null : t => Math.max(0, srcAt(c, t - m.lead) - c.in + m.srcLead);
      jobs.set(m.id, new Chain(m.rate, { map, total: d + m.lead * 2, keep: c.pitch, speed: c.curve ? 1 : c.speed || 1, voice: c.voice, dn: c.dn, eq: c.eq }));
    } else if (m.do === 'push' || m.do === 'end') {
      const j = jobs.get(m.id); if (!j) return;
      const p = m.do === 'push' ? j.push([m.l, m.r]) : j.end();
      const o = [0, 1].map(c => { const x = p[c], y = new Int16Array(x.length); for (let i = 0; i < x.length; i++) { const v = x[i] * ROOM; y[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v; } return y; });      // room above full scale, for loud results
      if (m.do === 'end') jobs.delete(m.id);
      postMessage({ id: m.id, l: o[0], r: o[1], done: m.do === 'end' }, [o[0].buffer, o[1].buffer]);
    } else if (m.do === 'drop') jobs.delete(m.id);
    else if (m.do === 'synth') { const [l, r] = renderTrack(m.track, m.rate, m.secs); postMessage({ id: m.id, l, r, done: true }, [l.buffer, r.buffer]); }
  } catch (e) { postMessage({ id: m.id, error: e.message }); }
};
