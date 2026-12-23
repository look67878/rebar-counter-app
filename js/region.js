// 圈选用的几何计算（不碰 DOM，方便测试）。多边形是 [{x,y}, …]。
const TARGET_END = 90; // 放大后钢筋端面最多这么多像素，再大就超出训练时见过的范围

export function inside(poly, x, y) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

export function bounds(poly) {
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** 手指画的线变成圈：基本是直线就当作方框的对角线，否则首尾相连。太小返回 null。 */
export function strokeToPolygon(stroke, minSize) {
  if (stroke.length < 2) return null;
  const a = stroke[0], b = stroke[stroke.length - 1], len = Math.hypot(b.x - a.x, b.y - a.y);
  const off = Math.max(...stroke.map((p) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / (len || 1)));
  const box = bounds(stroke);
  if (Math.min(box.w, box.h) < minSize) return null;
  if (len > 0.7 * Math.hypot(box.w, box.h) && off < 0.15 * len) {
    return [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }];
  }
  return stroke.map((p) => ({ x: p.x, y: p.y }));
}

/** 识别时裁哪一块：圈的外框加一点边，但不把钢筋放得过大。endSize 是整图识别得到的端面大小（可为 0）。 */
export function cropFor(poly, width, height, endSize = 0, inputSize = 1024) {
  const b = bounds(poly), pad = 0.06 * Math.max(b.w, b.h);
  const least = (endSize * inputSize) / TARGET_END;
  const grow = Math.max(0, least / Math.max(b.w + 2 * pad, b.h + 2 * pad) - 1) / 2;
  const axis = (from, size, max) => { // 靠近照片边上时往里挪，而不是裁小
    const want = Math.min(max, Math.ceil((size + 2 * pad) * (1 + 2 * grow)));
    return [Math.max(0, Math.min(max - want, Math.floor(from + size / 2 - want / 2))), want];
  };
  const [x, w] = axis(b.x, b.w, width), [y, h] = axis(b.y, b.h, height);
  return { x, y, w, h };
}
