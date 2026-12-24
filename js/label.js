// 每捆的名字放在哪里（不碰 DOM，方便测试）。坐标都是屏幕像素。
import { bounds, inside } from './region.js';

const GAP = 5, BADGE = 22;

/** 方框和圆相碰？ */
const hitsDot = (b, d) => Math.hypot(d.x - Math.max(b.x, Math.min(b.x + b.w, d.x)), d.y - Math.max(b.y, Math.min(b.y + b.h, d.y))) < d.r + 1;
const hitsBox = (a, b) => a.x < b.x + b.w + 2 && b.x < a.x + a.w + 2 && a.y < b.y + b.h + 2 && b.y < a.y + a.h + 2;

/** 线段穿过方框？（Liang–Barsky 裁剪） */
function hitsLine(b, p, q) {
  let t0 = 0, t1 = 1;
  for (const [d, lo, hi] of [[q.x - p.x, b.x - p.x, b.x + b.w - p.x], [q.y - p.y, b.y - p.y, b.y + b.h - p.y]]) {
    if (!d) { if (lo > 0 || hi < 0) return false; continue; }
    t0 = Math.max(t0, Math.min(lo / d, hi / d));
    t1 = Math.min(t1, Math.max(lo / d, hi / d));
  }
  return t0 <= t1;
}

/** 方框碰到圈线，或者整个在圈里面。 */
export function hitsPoly(b, poly) {
  return inside(poly, b.x + b.w / 2, b.y + b.h / 2) || poly.some((p, i) => hitsLine(b, p, poly[(i + 1) % poly.length]));
}

function centroid(poly) {
  let a = 0, x = 0, y = 0;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], c = p.x * q.y - q.x * p.y;
    a += c; x += (p.x + q.x) * c; y += (p.y + q.y) * c;
  });
  const b = bounds(poly);
  return Math.abs(a) < 1 ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : { x: x / (3 * a), y: y / (3 * a) };
}

/** bundles: [{poly, dots:[{x,y,r}], w, h}]（w/h 是名字的大小），area: 照片露出来的范围。
    依次试最高圆点上方、最低圆点下方、圈的中心；都会挡住东西就只放小编号。
    返回和 bundles 对应的 {x,y,w,h,badge}，圈不在画面里时为 null。 */
export function placeLabels(bundles, area) {
  const dots = bundles.flatMap((b) => b.dots), placed = [];
  return bundles.map((own) => {
    const box = bounds(own.poly);
    if (!hitsBox(box, area)) return null;
    const put = (cx, y, w, h) => ({
      x: Math.max(area.x, Math.min(area.x + area.w - w, cx - w / 2)),
      y: Math.max(area.y, Math.min(area.y + area.h - h, y)), w, h,
    });
    const free = (b) => b.w <= area.w && b.h <= area.h && !placed.some((p) => hitsBox(b, p)) && !dots.some((d) => hitsDot(b, d))
      && !bundles.some((o) => o !== own && hitsPoly(b, o.poly));
    const c = centroid(own.poly);
    const spots = (w, h) => {
      const list = [], slide = [0, 0.25, -0.25, 0.5, -0.5]; // 左右挪一点，仍然挨着那个圆点
      if (own.dots.length) {
        const top = own.dots.reduce((a, d) => (d.y - d.r < a.y - a.r ? d : a)), low = own.dots.reduce((a, d) => (d.y + d.r > a.y + a.r ? d : a));
        for (const k of slide) list.push(put(top.x + k * w, top.y - top.r - GAP - h, w, h));
        for (const k of slide) list.push(put(low.x + k * w, low.y + low.r + GAP, w, h));
      }
      return [...list, put(c.x, c.y - h / 2, w, h)];
    };
    let at = spots(own.w, own.h).find(free), badge = false;
    if (!at) {
      badge = true;
      const small = spots(BADGE, BADGE);
      // 再在圈的范围里找离中心最近的空处
      const stepX = Math.max(6, box.w / 32), stepY = Math.max(6, box.h / 32), grid = [];
      for (let y = box.y; y <= box.y + box.h; y += stepY) for (let x = box.x; x <= box.x + box.w; x += stepX) {
        if (inside(own.poly, x, y)) grid.push(put(x, y - BADGE / 2, BADGE, BADGE));
      }
      const far = (b) => Math.hypot(b.x + b.w / 2 - c.x, b.y + b.h / 2 - c.y);
      grid.sort((a, b) => far(a) - far(b));
      const all = [...small, ...grid];
      const cost = (b) => dots.filter((d) => hitsDot(b, d)).length + 100 * placed.filter((p) => hitsBox(b, p)).length;
      at = all.find(free) || all.reduce((a, b) => (cost(b) < cost(a) ? b : a)); // 实在没有空处，挡得最少的地方
    }
    placed.push(at);
    return { ...at, badge };
  });
}
