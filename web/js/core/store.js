/* Everything VideoPro keeps between visits, in the browser engine's own database on this device */
let dbp = null;
function db() {
  return dbp || (dbp = new Promise((ok, no) => {
    const r = indexedDB.open('videopro', 1);
    r.onupgradeneeded = () => { for (const s of ['projects', 'media', 'extra', 'kv']) r.result.createObjectStore(s); };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
    r.onerror = () => { dbp = null; no(r.error); };
  }));
}
async function run(store, mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction(store, mode), q = fn(tx.objectStore(store)); if (mode === 'readwrite') tx.commit?.();       // at once: the page may be closing
    tx.oncomplete = () => ok(q && q.result); tx.onerror = tx.onabort = () => no(tx.error || new Error('Saving failed'));
  });
}
export const get = (store, key) => run(store, 'readonly', s => s.get(key));
export const all = store => run(store, 'readonly', s => s.getAll());
export const keys = store => run(store, 'readonly', s => s.getAllKeys());
export const put = (store, key, val) => run(store, 'readwrite', s => s.put(val, key));
export const del = (store, key) => run(store, 'readwrite', s => s.delete(key));

/* small preferences that are wanted at once, without waiting for the database */
export const pref = {
  get(k, d) { try { const v = localStorage.getItem('videopro.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('videopro.' + k, JSON.stringify(v)); } catch { /* storage is full or switched off */ } }
};
