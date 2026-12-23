// 检测器接口。换模型时只要另写一个有同样两个方法的类，界面代码不用动：
//   load()          -> Promise<{backend}>      准备模型
//   detect(source, rect) -> Promise<{boxes, ms}>  只看 rect 这一块（默认整张），
//                           boxes 是整张图的坐标 [{x,y,w,h,score}]
const SIZE = 1024;
const STRIDE = 32;

/** 长边缩到 SIZE，右侧和下侧补灰到 32 的倍数，转成 CHW float32。 */
export function preprocess(source, rect = { x: 0, y: 0, w: source.width, h: source.height }) {
  const sw = rect.w, sh = rect.h;
  const scale = SIZE / Math.max(sw, sh);
  const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
  const W = Math.ceil(w / STRIDE) * STRIDE, H = Math.ceil(h / STRIDE) * STRIDE;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = 'rgb(114,114,114)';
  g.fillRect(0, 0, W, H);
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, rect.x, rect.y, sw, sh, 0, 0, w, h);
  const px = g.getImageData(0, 0, W, H).data, n = W * H, data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    data[i] = px[4 * i] / 255;
    data[n + i] = px[4 * i + 1] / 255;
    data[2 * n + i] = px[4 * i + 2] / 255;
  }
  return { data, W, H, scale };
}

export class LocalYoloDetector {
  /** backend: 'auto' | 'webgpu' | 'wasm' */
  constructor(backend = 'auto') {
    this.backend = backend;
    this.pending = new Map();
    this.seq = 0;
  }

  // 用到时才启动线程：线程要在 service worker 接管之后创建，它下载的模型才会进离线缓存
  start() {
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      const p = this.pending.get(data.id);
      this.pending.delete(data.id);
      data.error ? p.reject(new Error(data.error)) : p.resolve(data);
    };
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(e.message || '识别线程启动失败'));
      this.pending.clear();
    };
  }

  call(msg, transfer = []) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...msg, id }, transfer);
    });
  }

  load() {
    if (!this.ready) {
      this.start();
      this.ready = this.call({ type: 'load', backend: this.backend });
    }
    return this.ready;
  }

  async detect(source, rect) {
    await this.load();
    const input = preprocess(source, rect);
    const r = await this.call({ type: 'detect', ...input }, [input.data.buffer]);
    if (rect) for (const b of r.boxes) { b.x += rect.x; b.y += rect.y; }
    return r;
  }
}
