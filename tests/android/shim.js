/* Stands in for what MainActivity.java gives the page. The files go through the app's own Content.java, see Desk.java. */
(function () {
  const post = (path, body) => { const r = new XMLHttpRequest(); r.open('POST', path, false); r.send(body); return r.responseText; };
  const desk = window.desk = { calls: [], picks: [], sounds: 0, frames: [], said: name => desk.calls.filter(c => c[0] === name).map(c => c[1]) }, open = new Map();
  window.VideoProAndroid = {
    call(text) { const m = JSON.parse(text); desk.calls.push([m.name, m.args]); if (m.name === 'pick') m.args.files = desk.picks; setTimeout(() => window.videoproReceive(post('/__host/call', JSON.stringify(m))), 5); },
    write: (id, pos, data) => post(`/__host/write?id=${id}&pos=${pos}`, data),
    /* like the phone's AAC encoder: hands back ready-made pieces (desk.frames), one for every 1024 samples it is given */
    soundOpen: (rate, channels, bitrate) => { if (!desk.frames.length) return '!No sound encoder'; open.set(++desk.sounds, { n: 0, out: 0, size: channels * 2 }); return String(desk.sounds); },
    sound(id, pcm, end) { const s = open.get(id); if (!s) return '!closed'; s.n += atob(pcm).length / s.size; let o = ''; if (!s.out) o += ' :' + desk.head; while (s.out < Math.floor(s.n / 1024) + (end ? 1 : 0)) o += ' ' + desk.frames[Math.min(desk.frames.length - 1, s.out++)]; return o; },
    soundClose: id => { open.delete(id); }
  };
})();
