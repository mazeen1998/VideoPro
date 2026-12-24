/* Remembers the last things that went wrong, for "Details of this device" in the About window. Nothing is sent anywhere. */
export const trouble = [];
const note = (...a) => { trouble.push(new Date().toLocaleTimeString([], { hour12: false }) + ' ' + a.map(x => x?.stack || (typeof x === 'object' && x ? x.message || JSON.stringify(x) : String(x))).join(' ').slice(0, 400)); if (trouble.length > 40) trouble.shift(); };
for (const n of ['error', 'warn']) { const f = console[n]; console[n] = (...a) => { try { note(...a); } catch { /* not worth more trouble */ } f.apply(console, a); }; }
addEventListener('error', e => note(e.message, (e.filename || '').split('/').pop() + ':' + e.lineno)); addEventListener('unhandledrejection', e => note('unhandled', e.reason));
