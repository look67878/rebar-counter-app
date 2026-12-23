import { LocalYoloDetector } from './detector.js';
import { bounds, cropFor, strokeToPolygon } from './region.js';
import { Session } from './session.js';
import { trimBorders } from './trim.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view'), g = canvas.getContext('2d');
const MAX_SOURCE = 4096; // 识别用的图最长边：圈选放大时要用原始清晰度，再大 iPhone 画布放不下
const MAX_VIEW = 2048;   // 显示用的图最长边，拖动时才流畅
const COLORS = ['#00a86b', '#2f7df6', '#c03fd0', '#d8345f', '#0f9fb5', '#7a5af0'];

const params = new URLSearchParams(location.search);
const detector = new LocalYoloDetector(params.get('backend') || 'auto');
// source 是裁掉黑边的清晰原图，所有坐标都按它算；image 是同一张图的显示版
let source = null, image = null, session = new Session(), busy = false;
let drawing = false, stroke = null;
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
  g.drawImage(image, 0, 0, source.width, source.height);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  session.regions.forEach((r, i) => outline(r.poly, COLORS[i % COLORS.length]));
  session.regions.forEach((r, i) => tag(r, i)); // 先画名字再画点，免得挡住圆点
  session.sets.forEach((set, k) => set.items.forEach((m, i) => dot(m, i + 1, COLORS[k % COLORS.length])));
  if (stroke) outline(strokeToPolygon(stroke, 0) || stroke, '#ffd400');
}

const sx = (x) => x * view.s + view.x, sy = (y) => y * view.s + view.y;

function outline(poly, color) {
  g.beginPath();
  poly.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](sx(p.x), sy(p.y)));
  g.closePath();
  g.lineJoin = 'round';
  for (const [w, c] of [[5, 'rgba(0,0,0,.55)'], [2.5, color]]) {
    g.lineWidth = w;
    g.strokeStyle = c;
    g.stroke();
  }
}

function dot(m, n, color) {
  const x = sx(m.x), y = sy(m.y);
  const r = Math.max(3, Math.min(16, m.r * view.s * 0.62));
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fillStyle = m.manual ? '#ff8a00' : color;
  g.fill();
  g.lineWidth = Math.max(0.75, r / 9);
  g.strokeStyle = '#fff';
  g.stroke();
  if (r >= 5.5) { // 太小就只画点，放大后显示编号
    const t = String(n);
    g.fillStyle = '#fff';
    g.font = `600 ${r * (t.length > 2 ? 0.95 : 1.15)}px system-ui, sans-serif`;
    g.fillText(t, x, y + r * 0.06);
  }
}

function tag(region, i) { // 圈左上角的名字和根数
  const b = bounds(region.poly), text = `第${i + 1}捆 ${region.items.length}根`;
  g.font = '600 13px system-ui, sans-serif';
  const w = g.measureText(text).width + 14;
  const x = Math.max(2, Math.min(canvas.clientWidth - w - 2, sx(b.x))), y = Math.max(2, sy(b.y) - 24);
  g.fillStyle = COLORS[i % COLORS.length];
  g.fillRect(x, y, w, 22);
  g.fillStyle = '#fff';
  g.fillText(text, x + w / 2, y + 11.5);
}

function refresh() {
  $('total').textContent = image ? session.count : '–';
  $('undo').disabled = !session.history.length;
  $('lasso').disabled = !image;
  $('lasso').setAttribute('aria-pressed', drawing);
  $('bundles').replaceChildren(...session.regions.map((r, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.style.background = COLORS[i % COLORS.length];
    b.textContent = `第${i + 1}捆 ${r.items.length} ✕`;
    b.setAttribute('aria-label', `删除第${i + 1}捆的圈，现有${r.items.length}根`);
    b.onclick = () => {
      if (busy) return;
      session.removeRegion(r.id);
      status(session.regions.length ? '已删除这个圈，可以撤销' : '圈都删掉了，恢复整张计数');
      refresh();
    };
    return b;
  }));
  draw();
}

function resize() {
  if (canvas.width === Math.round(canvas.clientWidth * devicePixelRatio) && canvas.height === Math.round(canvas.clientHeight * devicePixelRatio)) return;
  const dpr = devicePixelRatio || 1, { clientWidth: w, clientHeight: h } = canvas;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  resetView();
}

function resetView() {
  if (image) {
    const { clientWidth: w, clientHeight: h } = canvas;
    fit = Math.min(w / source.width, h / source.height);
    view = { s: fit, x: (w - source.width * fit) / 2, y: (h - source.height * fit) / 2 };
  }
  draw();
}

// ---------- 手势：单指点按增删 / 拖动，双指缩放 ----------
const fingers = new Map();
let moved = false;

function zoomAt(x, y, k) {
  const s = Math.max(fit, Math.min(Math.max(fit * 12, 2), view.s * k)), q = s / view.s;
  view = { s, x: x - (x - view.x) * q, y: y - (y - view.y) * q };
}

const local = (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

const toSource = (p) => ({ x: (p.x - view.x) / view.s, y: (p.y - view.y) / view.s });

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const p = local(e);
  if (!fingers.size) {
    moved = false;
    if (drawing && !busy) stroke = [toSource(p)];
  }
  fingers.set(e.pointerId, { ...p, x0: p.x, y0: p.y });
  if (fingers.size > 1) { moved = true; stroke = null; } // 第二根手指放上来就是要缩放，不画了
});

canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f || !image) return;
  const p = local(e);
  if (stroke) {
    if (Math.hypot(p.x - f.x, p.y - f.y) < 3) return;
    stroke.push(toSource(p));
  } else if (fingers.size === 1) {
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
  if (stroke) {
    const poly = strokeToPolygon(stroke, 24 / view.s);
    stroke = null;
    if (poly) countInside(poly.map((p) => ({ x: clamp(p.x, source.width), y: clamp(p.y, source.height) })));
    else { status('圈太小了，再画一次'); draw(); }
    return;
  }
  if (!f || moved || !image || busy || drawing) return;
  const p = toSource({ x: f.x0, y: f.y0 });
  if (p.x < 0 || p.y < 0 || p.x > source.width || p.y > source.height) return;
  status({ added: '已添加 1 根', removed: '已去掉 1 根', outside: '这里在圈外，不计数' }[session.tap(p.x, p.y, 8 / view.s)]);
  refresh();
});
const clamp = (v, max) => Math.max(0, Math.min(max, v));
canvas.addEventListener('pointercancel', (e) => { fingers.delete(e.pointerId); stroke = null; draw(); });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const p = local(e);
  zoomAt(p.x, p.y, Math.exp(-e.deltaY / 400));
  draw();
}, { passive: false });

// ---------- 识别 ----------
function toCanvas(img, r, maxSide) {
  const k = Math.min(1, maxSide / Math.max(r.w, r.h)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(r.w * k));
  c.height = Math.max(1, Math.round(r.h * k));
  const cg = c.getContext('2d');
  cg.imageSmoothingQuality = 'high';
  cg.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return c;
}

/** 找出截图里照片的位置（在缩小的图上找，再换算回去）。 */
function photoRect(bmp) {
  const all = { x: 0, y: 0, w: bmp.width, h: bmp.height }, c = toCanvas(bmp, all, 800);
  const t = trimBorders(c.getContext('2d').getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  if (t.w === c.width && t.h === c.height) return all;
  const kx = bmp.width / c.width, ky = bmp.height / c.height;
  return { x: t.x * kx, y: t.y * ky, w: t.w * kx, h: t.h * ky };
}

/** 识别期间锁住按钮；出错也能继续手动点。 */
async function working(job) {
  busy = true;
  document.body.classList.add('busy');
  try { await job(); } catch (e) {
    console.error(e);
    status(`识别失败：${e.message}。可以手动点。`, true);
  } finally {
    busy = false;
    document.body.classList.remove('busy');
    refresh();
  }
}

const took = (r) => `用时 ${(r.ms / 1000).toFixed(1)} 秒（${r.backend}）`;

async function openPhoto(file) {
  if (!file || busy) return;
  await working(async () => {
    status('正在打开照片…');
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const rect = photoRect(bmp), trimmed = rect.w < bmp.width || rect.h < bmp.height;
    source = toCanvas(bmp, rect, MAX_SOURCE);
    bmp.close();
    image = toCanvas(source, { x: 0, y: 0, w: source.width, h: source.height }, MAX_VIEW);
    session = new Session([], Math.max(source.width, source.height));
    drawing = false;
    $('empty').hidden = true;
    refresh();
    resetView();
    $('total').textContent = '…';
    status('正在数，请稍等…');
    await offlineReady;
    const r = await detector.detect(source);
    session = new Session(r.boxes, Math.max(source.width, source.height));
    status(`${trimmed ? '已去掉边框 · ' : ''}${took(r)} · 点空处加，点圆点去掉`);
  });
}

async function countInside(poly) {
  drawing = false;
  await working(async () => {
    status('正在放大数这一捆…');
    await offlineReady;
    try {
      const r = await detector.detect(source, cropFor(poly, source.width, source.height, session.endSize));
      const added = session.addRegion(poly, r.boxes);
      status(`第${session.regions.length}捆 ${added.items.length} 根 · ${took(r)}`);
    } catch (e) {
      session.addRegion(poly, []); // 识别不了也留下圈，可以手动点
      throw e;
    }
  });
}

for (const id of ['camera', 'album']) {
  $(id).addEventListener('change', (e) => {
    openPhoto(e.target.files[0]);
    e.target.value = ''; // 允许连续选同一张
  });
}
$('undo').addEventListener('click', () => { session.undo(); status('已撤销'); refresh(); });
$('lasso').addEventListener('click', () => {
  drawing = !drawing;
  status(drawing ? '绕着一捆画一圈，或斜着拖出一个方框' : '已取消圈选');
  refresh();
});
$('reset').addEventListener('click', resetView);
new ResizeObserver(resize).observe(canvas); // 旋转手机、出现捆数条时画面大小会变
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
