// 去掉截图、相册界面里照片四周的纯色边，以及边上的状态栏、按钮。
// 宁可不裁也不能裁掉钢筋：只有照片边缘是一条整齐的直线时才裁。
const TOL = 14;        // 和底色差多少以内算同一种颜色
const BUSY = 0.25;     // 一行里超过这么多不是底色，才算照片内容（状态栏的字很稀）
const SHARP = 0.6;     // 真正的照片边缘，紧挨着的行应该大部分不是底色
const BLACK = 16;       // 这么暗算黑边
const BUTTON = 0.1;   // 黑边里的按钮最多占画面这么高
const MIN_KEEP = 0.15; // 留下的面积太小就当作没认出来

/** rgba: 像素数据（建议先缩到长边 800 左右）。返回要保留的 {x,y,w,h}。 */
export function trimBorders(rgba, w, h) {
  const all = { x: 0, y: 0, w, h };
  let r = all;
  // 截图里可能还套着一张截图（外面一层灰边，里面一层黑边），所以裁到不变为止
  for (let layer = 0; layer < 4; layer++) {
    const rows = span(rgba, w, r, true);
    const r1 = { ...r, y: rows[0], h: rows[1] - rows[0] };
    const cols = span(rgba, w, r1, false);
    const next = { ...r1, x: cols[0], w: cols[1] - cols[0] };
    if (next.w * next.h < MIN_KEEP * w * h || (next.w === r.w && next.h === r.h)) break;
    r = next;
  }
  return r;
}

/** 没敢裁掉的黑边也不是照片，点在上面不该加圆点。返回去掉这些黑边后的 {x,y,w,h}。
    从边上往里数几乎全黑的行；中间夹着的几个小按钮也算黑边。 */
export function insideBlackBands(rgba, w, h) {
  const lit = (x, y) => { const p = 4 * (y * w + x); return rgba[p] > BLACK || rgba[p + 1] > BLACK || rgba[p + 2] > BLACK; };
  const band = (n, m, at) => {
    let end = 0, gap = 0;
    for (let i = 0; i < n && gap <= n * BUTTON; i++) {
      let k = 0;
      for (let j = 0; j < m; j++) k += at(i, j);
      if (k <= 0.02 * m) { end = i + 1; gap = 0; } else gap = k > 0.6 * m ? n : gap + 1;
    }
    return end;
  };
  const top = band(h, w, (i, j) => lit(j, i)), bottom = band(h, w, (i, j) => lit(j, h - 1 - i));
  const left = band(w, h, (i, j) => lit(i, j)), right = band(w, h, (i, j) => lit(w - 1 - i, j));
  const r = { x: left, y: top, w: w - left - right, h: h - top - bottom };
  return r.w * r.h > 0 && r.w > 0 ? r : { x: 0, y: 0, w, h };
}

function span(px, stride, r, byRow) {
  const n = byRow ? r.h : r.w, m = byRow ? r.w : r.h, start = byRow ? r.y : r.x;
  const at = (i, j) => 4 * (byRow ? (r.y + i) * stride + r.x + j : (r.y + j) * stride + r.x + i);
  let from = 0, to = n;
  // 两头的底色可能不同，分别处理
  for (const end of [0, 1]) {
    const edge = end ? n - 1 : 0;
    const bg = [0, 1, 2].map((c) => {
      const v = Array.from({ length: m }, (_, j) => px[at(edge, j) + c]).sort((a, b) => a - b);
      return v[m >> 1];
    });
    const busy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let k = 0;
      for (let j = 0; j < m; j++) {
        const p = at(i, j);
        if (Math.abs(px[p] - bg[0]) > TOL || Math.abs(px[p + 1] - bg[1]) > TOL || Math.abs(px[p + 2] - bg[2]) > TOL) k++;
      }
      busy[i] = k / m;
    }
    // 最外一行不是纯色：可能是相册的按钮正好压在截图边上，改成只认黑边，条件也更严
    const strict = busy[edge] > 0.02;
    if (strict) {
      for (let i = 0; i < n; i++) {
        let k = 0;
        for (let j = 0; j < m; j++) { const p = at(i, j); if (px[p] > BLACK || px[p + 1] > BLACK || px[p + 2] > BLACK) k++; }
        busy[i] = k / m;
      }
    }
    // 最长的一段内容就是照片；状态栏、缩略图条都比它短
    let best = [0, 0], s = -1;
    for (let i = 0; i <= n; i++) {
      if (i < n && busy[i] > BUSY) { if (s < 0) s = i; } else if (s >= 0) { if (i - s > best[1] - best[0]) best = [s, i]; s = -1; }
    }
    if (best[1] - best[0] < 8) continue;
    // 缩小图片时边缘会糊一两行，所以往里看两行，并多裁一行
    const inside = end ? best[1] - 3 : best[0] + 2, outside = end ? best[1] + 1 : best[0] - 2;
    if (busy[inside] < SHARP || busy[Math.max(0, Math.min(n - 1, outside))] > 0.05) continue;
    if (strict && !blackBand(end ? busy.subarray(best[1] + 1) : busy.slice(0, Math.max(0, best[0] - 1)).reverse(), n)) continue;
    if (end) to = best[1] - 1; else from = best[0] + 1;
  }
  return to - from > 8 ? [start + from, start + to] : [start, start + n];
}

/** 照片外面这一段（从照片边往外数）是不是黑边加几个小按钮：
    紧挨照片有一段干净的黑，大部分行几乎全黑，亮的总共也不多。 */
function blackBand(busy, n) {
  const clean = Math.max(6, Math.round(n * 0.03));
  if (busy.length < clean || busy.subarray(0, clean).some((v) => v > 0.05)) return false;
  const dark = busy.reduce((k, v) => k + (v <= 0.1), 0), lit = busy.reduce((a, v) => a + v, 0);
  return dark >= 0.6 * busy.length && lit <= 0.15 * busy.length;
}
