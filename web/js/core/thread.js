/* Helper threads whose code and files all come through this page.
   The apps around VideoPro answer what the page asks for from their own files. Whether they are also asked for the things a
   helper loads differs from one web engine to the next. So a helper never has to ask: its modules are put together here, in
   memory, and its fetch() hands every request to the page. */
const IMPORT = /(\b(?:from|import)\s*["'])(\.{1,2}\/[^"']+)(["'])/g, made = new Map();                 // address of a module -> its address in memory

/* runs first inside the helper: takes the line to the page, and sends requests down that line */
const HEAD = `{ const net = self.fetch, wait = new Map(), line = new Promise(r => addEventListener('message', function first(e) { removeEventListener('message', first); e.stopImmediatePropagation(); r(e.data.line); })); let n = 0;
line.then(p => { p.onmessage = ({ data: d }) => { const c = wait.get(d.n); wait.delete(d.n); if (d.error) c[1](new TypeError(d.error)); else c[0](new Response(d.body, { status: d.status, headers: { 'Content-Type': d.type } })); }; });
self.fetch = (u, o) => { u = String(u?.url || u); if (/^(blob|data):/.test(u)) return net(u, o); return new Promise((ok, no) => line.then(p => { wait.set(++n, [ok, no]); p.postMessage({ n, url: u }); })); }; }
`;

const load = url => { let p = made.get(url); if (!p) { made.set(url, p = build(url)); p.catch(() => made.delete(url)); } return p; };
async function build(url) {
  const r = await fetch(url); if (!r.ok) throw new Error('A part of VideoPro is missing: ' + url.split('/').pop());
  let text = await r.text(); const at = new Map(); for (const m of text.matchAll(IMPORT)) at.set(m[2], null); await Promise.all([...at.keys()].map(async n => at.set(n, await load(new URL(n, url).href))));
  text = text.replace(IMPORT, (_, a, n, z) => a + at.get(n) + z).replaceAll('import.meta.url', JSON.stringify(url)); return URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
}
let head = null;

/* used like a Worker. What is sent before the helper has started waits for it. */
export class Thread {
  constructor(url) { this.onmessage = this.onerror = null; this.queue = []; this.start(new URL(url, location.href).href).catch(e => { this.broken = e.message; this.queue = null; this.onerror?.({ message: e.message }); }); }
  async start(url) {
    head = head || URL.createObjectURL(new Blob([HEAD], { type: 'text/javascript' })); const main = await load(url); if (this.over) return;
    const w = this.w = new Worker(URL.createObjectURL(new Blob([`import '${head}'; import '${main}';`], { type: 'text/javascript' })), { type: 'module' }), c = new MessageChannel();
    c.port1.onmessage = async ({ data: { n, url: u } }) => { try { const r = await fetch(u), body = await r.arrayBuffer(); c.port1.postMessage({ n, status: r.status, type: r.headers.get('Content-Type') || '', body }, [body]); } catch (e) { c.port1.postMessage({ n, error: e.message || 'Failed to fetch' }); } };
    w.onmessage = e => this.onmessage?.(e); w.onerror = e => this.onerror?.(e); w.postMessage({ line: c.port2 }, [c.port2]); for (const q of this.queue) w.postMessage(...q); this.queue = null;
  }
  postMessage(m, move = []) { if (this.w) this.w.postMessage(m, move); else if (this.queue) this.queue.push([m, move]); else if (!this.over) queueMicrotask(() => this.onerror?.({ message: this.broken })); }
  terminate() { this.over = true; this.queue = null; this.w?.terminate(); }
}
