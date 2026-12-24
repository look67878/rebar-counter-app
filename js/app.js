import { LocalYoloDetector } from './detector.js';
import { placeLabels } from './label.js';
import { bounds, cropFor, strokeToPolygon } from './region.js';
import { Session } from './session.js';
import { trimBorders } from './trim.js';
import { fitToScreen, measure } from './viewport.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view'), g = canvas.getContext('2d');
const MAX_SOURCE = 4096; // 识别用的图最长边：圈选放大时要用原始清晰度，再大 iPhone 画布放不下
const MAX_VIEW = 2048;   // 显示用的图最长边，拖动时才流畅
const COLORS = ['#00a86b', '#2f7df6', '#c03fd0', '#d8345f', '#0f9fb5', '#7a5af0'];

const params = new URLSearchParams(location.search);
const detector = new LocalYoloDetector(params.get('backend') || 'auto');
// source 是裁掉黑边的清晰原图，所有坐标都按它算；image 是同一张图的显示版
let source = null, image = null, session = new Session(), busy = false;
let drawing = false, stroke = null, flash = null; // flash: 正在闪的圈
const tech = {}; // 技术细节只在 i 按钮里显示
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
  session.regions.forEach((r, i) => outline(r.poly, COLORS[i % COLORS.length], r.id === flash));
  tags(); // 先画名字再画点，免得挡住圆点
  session.sets.forEach((set, k) => set.items.forEach((m, i) => dot(m, i + 1, COLORS[k % COLORS.length])));
  if (stroke) outline(strokeToPolygon(stroke, 0) || stroke, '#ffd400');
}

const sx = (x) => x * view.s + view.x, sy = (y) => y * view.s + view.y;

function outline(poly, color, bright = false) {
  g.beginPath();
  poly.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](sx(p.x), sy(p.y)));
  g.closePath();
  g.lineJoin = 'round';
  if (bright) {
    g.globalAlpha = 0.25;
    g.fillStyle = color;
    g.fill();
    g.globalAlpha = 1;
  }
  for (const [w, c] of bright ? [[11, '#fff'], [5, color]] : [[5, 'rgba(0,0,0,.55)'], [2.5, color]]) {
    g.lineWidth = w;
    g.strokeStyle = c;
    g.stroke();
  }
}

const dotRadius = (m) => Math.max(3, Math.min(16, m.r * view.s * 0.62));

function dot(m, n, color) {
  const x = sx(m.x), y = sy(m.y);
  const r = dotRadius(m);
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

function tags() { // 每捆的名字和根数，放在不挡圆点和别的圈的地方
  if (!session.regions.length) return;
  const font = '600 13px system-ui, sans-serif';
  g.font = font;
  const text = session.regions.map((r, i) => `第${i + 1}捆 ${r.items.length}根`);
  const x = Math.max(0, sx(0)), y = Math.max(0, sy(0));
  const area = { x, y, w: Math.min(canvas.clientWidth, sx(source.width)) - x, h: Math.min(canvas.clientHeight, sy(source.height)) - y };
  const spots = placeLabels(session.regions.map((r, i) => ({
    poly: r.poly.map((p) => ({ x: sx(p.x), y: sy(p.y) })),
    dots: r.items.map((m) => ({ x: sx(m.x), y: sy(m.y), r: dotRadius(m) })),
    w: g.measureText(text[i]).width + 14, h: 22,
  })), area);
  spots.forEach((b, i) => {
    if (!b) return;
    g.fillStyle = COLORS[i % COLORS.length];
    g.beginPath();
    if (b.badge) g.arc(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, 0, 7); else g.rect(b.x, b.y, b.w, b.h);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(b.badge ? i + 1 : text[i], b.x + b.w / 2, b.y + b.h / 2 + 0.5);
  });
  canvas.dataset.labels = JSON.stringify(spots); // 给自动测试看
}

let flashTimer;
function highlight(region) {
  const b = bounds(region.poly);
  if (sx(b.x + b.w) < 0 || sy(b.y + b.h) < 0 || sx(b.x) > canvas.clientWidth || sy(b.y) > canvas.clientHeight) resetView(); // 放大后圈在画面外
  clearTimeout(flashTimer);
  flash = region.id;
  draw();
  flashTimer = setTimeout(() => { flash = null; draw(); }, 1200);
}

function refresh() {
  $('total').textContent = session.count;
  $('total').classList.toggle('none', !image);
  $('undo').disabled = !session.history.length;
  $('lasso').disabled = !image;
  $('lasso').setAttribute('aria-pressed', drawing);
  $('bundles').replaceChildren(...session.regions.map((r, i) => {
    const chip = document.createElement('div'), show = document.createElement('button'), del = document.createElement('button');
    chip.style.background = COLORS[i % COLORS.length];
    show.type = del.type = 'button';
    show.textContent = `第${i + 1}捆 ${r.items.length}`;
    show.setAttribute('aria-label', `第${i + 1}捆，${r.items.length}根，点一下看是哪个圈`);
    show.onclick = () => highlight(r);
    del.textContent = '✕';
    del.setAttribute('aria-label', `删除第${i + 1}捆的圈`);
    del.onclick = () => {
      if (busy) return;
      session.removeRegion(r.id);
      status(session.regions.length ? '已删除这个圈，可以撤销' : '圈都删掉了，恢复整张计数');
      refresh();
    };
    chip.append(show, del);
    return chip;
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
    tech.error = e.message;
    status(image ? '自动识别没成功，可以手动点着数' : '这张照片打不开，换一张试试', true);
  } finally {
    busy = false;
    document.body.classList.remove('busy');
    refresh();
  }
}


function remember(r) {
  Object.assign(tech, { ms: r.ms, backend: r.backend });
  if (!$('info').hidden) showInfo();
}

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
    document.body.classList.remove('home');
    refresh();
    resize();
    resetView();
    $('total').textContent = '…';
    $('total').classList.add('none');
    status('正在数，请稍等…');
    await offlineReady;
    const r = await detector.detect(source);
    session = new Session(r.boxes, Math.max(source.width, source.height));
    remember(r);
    status(`${trimmed ? '已裁掉边框 · ' : ''}点空处加，点圆点去掉`);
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
      remember(r);
      status(`第${session.regions.length}捆数好了，${added.items.length} 根`);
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
fitToScreen(document.body);
new ResizeObserver(resize).observe(canvas); // 旋转手机、出现捆数条时画面大小会变
resize();
refresh();

// ---------- 技术信息和更新 ----------
async function showInfo() {
  const probe = document.createElement('i');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)';
  document.body.append(probe);
  const pad = getComputedStyle(probe), m = measure();
  const mode = ['standalone', 'fullscreen', 'minimal-ui'].find((d) => matchMedia(`(display-mode: ${d})`).matches);
  const version = 'caches' in window ? (await caches.keys()).filter((k) => k.startsWith('rebar-counter-')).pop() : '';
  const rows = {
    识别方式: tech.backend || '还没准备好', 上次用时: tech.ms ? `${(tech.ms / 1000).toFixed(1)} 秒` : '–',
    版本: version?.replace('rebar-counter-', '') || '未缓存', 打开方式: mode || '浏览器标签页',
    // 按钮再被挤出屏幕时，截这一行就能查原因
    屏幕: `页面 ${m.width}×${m.inner}，可见 ${Math.round(m.visual ?? m.inner)}，屏幕 ${m.screenW}×${m.screenH}，实用 ${document.body.offsetHeight}，边距 ${pad.paddingTop}/${pad.paddingBottom}`,
  };
  if (tech.error) rows.错误 = tech.error;
  probe.remove();
  $('details').replaceChildren(...Object.entries(rows).flatMap(([k, v]) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = k;
    dd.textContent = v;
    return [dt, dd];
  }));
}
$('infoBtn').addEventListener('click', () => {
  const open = $('info').hidden;
  if (open) showInfo();
  $('info').hidden = !open;
  $('infoBtn').setAttribute('aria-expanded', open);
});

$('update').addEventListener('click', async () => {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg) return location.reload();
  status('正在检查更新…');
  try {
    await reg.update();
    const next = reg.installing || reg.waiting;
    if (!next) return status('已经是最新版');
    status('正在下载新版，完成后会自动刷新…');
    next.addEventListener('statechange', () => {
      if (next.state === 'activated') location.reload();
      if (next.state === 'redundant') status('更新没有成功，请稍后再试', true);
    });
  } catch { status('没有网络，暂时不能更新', true); }
});

// 新版装好时，如果还停在首页就直接换成新版；正在数照片则不打断，下次打开生效
if (navigator.serviceWorker?.controller) {
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!image && !busy) location.reload(); });
}

// ---------- 启动 ----------
async function setupOffline() {
  if ('serviceWorker' in navigator && isSecureContext) {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      // 等接管后再下载模型，这样第一次打开就会存好离线文件
      if (!navigator.serviceWorker.controller) {
        status('第一次打开，正在下载（约 18 MB），以后没网也能用');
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
    if (!busy) status('正在准备，第一次打开要多等一会儿…');
    const { backend } = await detector.load();
    tech.backend = backend;
    if (!image) status('已就绪，可以拍照或从相册选图');
    document.body.dataset.ready = backend;
  } catch (e) {
    console.error(e);
    tech.error = e.message;
    status('没准备好，请连上网再打开一次', true);
  }
})();
