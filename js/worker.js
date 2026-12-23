// 在后台线程里跑模型，识别时界面不会卡住。
import { WEBGPU } from './config.js';
import { decode } from './postprocess.js';

const base = new URL('../', import.meta.url);
let ort, session, backend;

async function create(kind) {
  const lib = kind === 'webgpu' ? 'ort.webgpu.min.mjs' : 'ort.wasm.min.mjs';
  ort = await import(new URL(`vendor/${lib}`, base));
  ort.env.wasm.wasmPaths = new URL('vendor/', base).href;
  // 多线程需要 HTTPS + 跨源隔离；普通 http 局域网只能单线程
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  // INT8 在 WASM 上更快更小，但在 WebGPU 上反而慢很多，所以各用各的
  const model = kind === 'webgpu' ? 'model/rebar.onnx' : 'model/rebar-int8.onnx';
  const s = await ort.InferenceSession.create(new URL(model, base).href, { executionProviders: [kind] });
  // 先空跑一次：能提前发现显卡不支持，也让第一张照片更快
  await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', new Float32Array(3 * 1024 * 768), [1, 3, 768, 1024]) });
  session = s;
  backend = kind === 'webgpu' ? 'WebGPU' : `WASM ×${ort.env.wasm.numThreads}`;
}

async function load(want) {
  if (WEBGPU && want !== 'wasm' && navigator.gpu && (await navigator.gpu.requestAdapter().catch(() => null))) {
    try { return await create('webgpu'); } catch (e) {
      if (want === 'webgpu') throw e;
      console.warn('WebGPU 不可用，改用 WASM', e);
    }
  } else if (want === 'webgpu') throw new Error('此浏览器没有 WebGPU');
  await create('wasm');
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'load') {
      await load(m.backend);
      return self.postMessage({ id: m.id, backend });
    }
    const t = performance.now();
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', m.data, [1, 3, m.H, m.W]) });
    const boxes = decode(out[session.outputNames[0]].data, m.scale);
    self.postMessage({ id: m.id, boxes, ms: performance.now() - t, backend });
  } catch (e) {
    self.postMessage({ id: m.id, error: String(e?.message || e) });
  }
};
