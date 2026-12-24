/* Speech to text, away from the main thread: OpenAI's Whisper (base) runs here, on this device. Nothing is uploaded.
   Messages: { id, do: 'load' | 'lang' | 'hear', ... } answered by { id, ... } or { id, error } */
import { pipeline, env, Tensor } from '../../lib/transformers/transformers.js';

const root = new URL('../../', import.meta.url).href, wasm = env.backends.onnx.wasm;
Object.assign(env, { allowRemoteModels: false, allowLocalModels: true, localModelPath: new URL(root).pathname + 'models/', useBrowserCache: false, useWasmCache: false });
wasm.wasmPaths = { mjs: root + 'lib/ort/ort-wasm-simd-threaded.mjs', wasm: root + 'lib/ort/ort-wasm-simd-threaded.wasm' };
wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, Math.floor((navigator.hardwareConcurrency || 4) / 2))) : 1; wasm.proxy = false;
/* the engine starts one more worker for every processor core. They get its code from memory, like this worker did (see core/thread.js) */
const ready = wasm.numThreads === 1 ? null : fetch(wasm.wasmPaths.mjs).then(r => r.text()).then(t => { wasm.wasmPaths = { ...wasm.wasmPaths, mjs: URL.createObjectURL(new Blob([t], { type: 'text/javascript' })) }; });

let asr = null;
const jobs = {
  async load() { await ready; if (!asr) asr = await pipeline('automatic-speech-recognition', 'whisper-base', { dtype: 'q8', device: 'wasm' }); return { threads: wasm.numThreads }; },
  /* which language is spoken: the model names it as its very first word */
  async lang({ pcm }) {
    const { input_features } = await asr.processor(pcm), g = asr.model.generation_config, ids = Object.entries(g.lang_to_id);
    const { logits } = await asr.model({ input_features, decoder_input_ids: new Tensor('int64', BigInt64Array.from([BigInt(g.decoder_start_token_id)]), [1, 1]) }), d = logits.data, at = d.length - logits.dims.at(-1);
    let sum = 0, best = null; const top = Math.max(...ids.map(([, i]) => d[at + i])); for (const [n, i] of ids) { const p = Math.exp(d[at + i] - top); sum += p; if (!best || p > best[1]) best = [n.replace(/[<|>]/g, ''), p]; }
    return { lang: best[0], sure: best[1] / sum };
  },
  async hear({ pcm, lang }) { const r = await asr(pcm, { language: lang || 'en', task: 'transcribe', return_timestamps: 'word' }); return { text: r.text, words: (r.chunks || []).map(c => ({ text: c.text, a: c.timestamp[0], b: c.timestamp[1] })) }; }
};
let last = Promise.resolve();
self.onmessage = ({ data }) => { last = last.then(async () => { try { postMessage({ id: data.id, ...(await jobs[data.do](data)) }); } catch (e) { postMessage({ id: data.id, error: e?.message || String(e) }); } }); };
