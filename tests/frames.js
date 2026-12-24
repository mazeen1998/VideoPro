/* The real app, with frames that keep coming while the window is hidden, and helpers for making test projects.
   ?keep=1 keeps the test projects that are already there. */
if (!new URLSearchParams(location.search).get('real')) {
  let id = 0; const jobs = new Map(); let on = false;
  const tick = () => { const t = performance.now(), l = [...jobs.values()]; jobs.clear(); on = false; for (const f of l) { try { f(t); } catch (e) { console.error(e); } } };
  window.requestAnimationFrame = f => { jobs.set(++id, f); if (!on) { on = true; setTimeout(tick, 16); } return id; };
  window.cancelAnimationFrame = i => jobs.delete(i);
}
