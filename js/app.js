import { LocalYoloDetector } from './detector.js';
import { Marks } from './marks.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view'), g = canvas.getContext('2d');
const MAX_SIDE = 2560; // 显示用的图最长边，避免手机内存不够

const params = new URLSearchParams(location.search);
const detector = new LocalYoloDetector(params.get('backend') || 'auto');
let image = null, marks = new Marks(), busy = false;
let view = { s: 1, x: 0, y: 0 }, fit = 1;

const status = (text, isError = false) => {
  $('status').textContent = text;
  $('status').classList.toggle('error', isError);
};

// ---------- 画面 ----------
function draw() {
  const dpr = devicePixelRatio || 1;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  if (!image) return;
  g.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.x, dpr * view.y);
  g.drawImage(image, 0, 0);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  marks.items.forEach((m, i) => {
    const x = m.x * view.s + view.x, y = m.y * view.s + view.y;
    const r = Math.max(3, Math.min(16, m.r * view.s * 0.62));
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fillStyle = m.manual ? '#ff8a00' : '#00a86b';
    g.fill();
    g.lineWidth = Math.max(0.75, r / 9);
    g.strokeStyle = '#fff';
    g.stroke();
    if (r >= 5.5) { // 太小就只画点，放大后显示编号
      const t = String(i + 1);
      g.fillStyle = '#fff';
      g.font = `600 ${r * (t.length > 2 ? 0.95 : 1.15)}px system-ui, sans-serif`;
      g.fillText(t, x, y + r * 0.06);
    }
  });
}

function refresh() {
  $('total').textContent = image ? marks.count : '–';
  $('undo').disabled = !marks.history.length;
  draw();
}

function resize() {
  const dpr = devicePixelRatio || 1, { clientWidth: w, clientHeight: h } = canvas;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  resetView();
}

function resetView() {
  if (image) {
    const { clientWidth: w, clientHeight: h } = canvas;
    fit = Math.min(w / image.width, h / image.height);
    view = { s: fit, x: (w - image.width * fit) / 2, y: (h - image.height * fit) / 2 };
  }
  draw();
}

// ---------- 手势：单指点按增删 / 拖动，双指缩放 ----------
const fingers = new Map();
let moved = false;

function zoomAt(x, y, k) {
  const s = Math.max(fit, Math.min(fit * 12, view.s * k)), q = s / view.s;
  view = { s, x: x - (x - view.x) * q, y: y - (y - view.y) * q };
}

const local = (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const p = local(e);
  if (!fingers.size) moved = false;
  fingers.set(e.pointerId, { ...p, x0: p.x, y0: p.y });
  if (fingers.size > 1) moved = true;
});

canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f || !image) return;
  const p = local(e);
  if (fingers.size === 1) {
    if (!moved && Math.hypot(p.x - f.x0, p.y - f.y0) < 8) return;
    moved = true;
    view.x += p.x - f.x;
    view.y += p.y - f.y;
  } else {
    const o = [...fingers].find(([id]) => id !== e.pointerId)[1];
    zoomAt(o.x, o.y, Math.hypot(p.x - o.x, p.y - o.y) / Math.max(1, Math.hypot(f.x - o.x, f.y - o.y)));
  }
  f.x = p.x;
  f.y = p.y;
  draw();
});

canvas.addEventListener('pointerup', (e) => {
  const f = fingers.get(e.pointerId);
  fingers.delete(e.pointerId);
  if (!f || moved || !image || busy) return;
  const x = (f.x0 - view.x) / view.s, y = (f.y0 - view.y) / view.s;
  if (x < 0 || y < 0 || x > image.width || y > image.height) return;
  const did = marks.tap(x, y, 8 / view.s);
  status(did === 'added' ? '已添加 1 根' : '已去掉 1 根');
  refresh();
});
canvas.addEventListener('pointercancel', (e) => fingers.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const p = local(e);
  zoomAt(p.x, p.y, Math.exp(-e.deltaY / 400));
  draw();
}, { passive: false });

// ---------- 识别 ----------
async function openPhoto(file) {
  if (!file || busy) return;
  busy = true;
  document.body.classList.add('busy');
  try {
    status('正在打开照片…');
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    const cg = c.getContext('2d');
    cg.imageSmoothingQuality = 'high';
    cg.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    image = c;
    marks = new Marks([], Math.max(c.width, c.height));
    $('empty').hidden = true;
    resetView();
    $('total').textContent = '…';
    status('正在数，请稍等…');
    await offlineReady;
    const r = await detector.detect(image);
    marks = new Marks(r.boxes, Math.max(c.width, c.height));
    status(`用时 ${(r.ms / 1000).toFixed(1)} 秒（${r.backend}）· 点空处加，点圆点去掉`);
  } catch (e) {
    console.error(e);
    status(`识别失败：${e.message}。可以手动点。`, true);
  } finally {
    busy = false;
    document.body.classList.remove('busy');
    refresh();
  }
}

for (const id of ['camera', 'album']) {
  $(id).addEventListener('change', (e) => {
    openPhoto(e.target.files[0]);
    e.target.value = ''; // 允许连续选同一张
  });
}
$('undo').addEventListener('click', () => { marks.undo(); status('已撤销'); refresh(); });
$('reset').addEventListener('click', resetView);
addEventListener('resize', resize);
resize();
refresh();

// ---------- 启动 ----------
async function setupOffline() {
  if ('serviceWorker' in navigator && isSecureContext) {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      // 等接管后再下载模型，这样第一次打开就会存好离线文件
      if (!navigator.serviceWorker.controller) {
        status('第一次打开，正在下载离线文件（约 18 MB）…');
        await new Promise((done) => {
          navigator.serviceWorker.addEventListener('controllerchange', done, { once: true });
          reg.installing?.addEventListener('statechange', (e) => e.target.state === 'redundant' && done());
          setTimeout(done, 120000);
        });
      }
    } catch (e) { console.warn('离线缓存不可用', e); }
  }
}
const offlineReady = setupOffline();

(async () => {
  await offlineReady;
  try {
    if (!busy) status('正在准备识别模型，第一次要下载几十 MB…');
    const { backend } = await detector.load();
    if (!image) status(`准备好了（${backend}）`);
    document.body.dataset.ready = backend;
  } catch (e) {
    console.error(e);
    status(`模型加载失败：${e.message}`, true);
  }
})();
