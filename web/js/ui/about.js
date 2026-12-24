/* What this app is, what it is built from, and the details that help when something goes wrong */
import { el, btn, dialog, toast } from './dom.js';
import { kind } from '../core/host.js';
import { trouble } from '../core/trouble.js';
import { videoConfig, audioConfig, bitrateFor } from '../export/exporter.js';

export const VERSION = '1.0';
const PLACE = { windows: 'Windows', android: 'Android', web: 'the browser' };

async function details() {
  const ua = navigator.userAgent, gl = document.createElement('canvas').getContext('webgl2'), dbg = gl?.getExtension('WEBGL_debug_renderer_info'), chip = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  const made = await Promise.all([['H.264 1080p', 'h264', 1920, 1080], ['H.264 4K', 'h264', 3840, 2160], ['H.265 1080p', 'hevc', 1920, 1080], ['H.265 4K', 'hevc', 3840, 2160]].map(async ([n, c, w, h]) => { const r = await videoConfig(c, w, h, 30, bitrateFor(w, h, 30, c)).catch(() => null); return `${n}: ${r ? r.codec + ', ' + r.hardwareAcceleration.replace('prefer-', '') : 'no'}`; }));
  const reads = await Promise.all([['H.264', 'avc1.640033'], ['H.265', 'hvc1.1.6.L153.B0'], ['H.265 10 bit', 'hvc1.2.4.L153.B0'], ['VP9', 'vp09.00.51.08'], ['AV1', 'av01.0.12M.08']].map(async ([n, codec]) => { const r = await VideoDecoder.isConfigSupported({ codec, codedWidth: 3840, codedHeight: 2160 }).catch(() => null); return n + (r?.supported ? ' yes' : ' no'); })), a = await audioConfig(192000).catch(() => null);
  return [`VideoPro ${VERSION} for ${PLACE[kind]}`, `Engine: ${ua.match(/(Edg|Chrome)\/[\d.]+/)?.[0] || ua}`, kind === 'android' && `Phone: ${ua.match(/\(([^)]*)\)/)?.[1] || ''}`, `Graphics: ${chip}`, `Screen: ${innerWidth} × ${innerHeight} at ${Math.round(devicePixelRatio * 100) / 100}`, `Processor: ${navigator.hardwareConcurrency} threads${navigator.deviceMemory ? `, at least ${navigator.deviceMemory} GB of memory` : ''}`, `Makes ${made.join('; ')}`, `Reads ${reads.join(', ')}`, `Sound: ${a ? a[1] : 'none'}`, trouble.length ? 'Latest problems:\n' + trouble.slice(-12).join('\n') : 'No problems so far'].filter(Boolean).join('\n');
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { const t = el('textarea', { class: 'offscreen' }); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; }
}
export function about() {
  const more = el('pre', { class: 'details', hidden: true }), show = async f => { more.hidden = false; more.textContent = '…'; try { more.textContent = await f(); } catch (e) { more.textContent = e.message; } more.scrollTop = 0; };
  dialog({ title: 'About VideoPro', cls: 'about', body: [
    el('p', {}, `Version ${VERSION}. Everything happens on this device: your videos, your voice and your captions are never uploaded, and the app works without internet.`),
    el('p', { class: 'note' }, 'Captions are written by Whisper (OpenAI) with Transformers.js (Hugging Face) and ONNX Runtime (Microsoft). People are found for the cut-out by MediaPipe (Google). Everything else, including the filters, stickers, music and sounds, was made for VideoPro and can be used in your videos.'),
    el('div', { class: 'prow' }, btn({ text: 'Licences', cls: 'grow', on: () => show(async () => (await fetch('licences.txt')).text()) }), btn({ text: 'Details of this device', cls: 'grow', on: () => show(details) })), more],
  actions: [{ text: 'Copy details', on: async () => { toast(await copy(await details()) ? 'Copied' : 'Copying is not allowed here', { ms: 1500 }); return false; } }, { text: 'Close', main: true, value: true }] });
}
