// 去掉截图、相册界面里照片四周的纯色边，以及边上的状态栏、按钮。
// 宁可不裁也不能裁掉钢筋：只有照片边缘是一条整齐的直线时才裁。
const TOL = 14;        // 和底色差多少以内算同一种颜色
const BUSY = 0.25;     // 一行里超过这么多不是底色，才算照片内容（状态栏的字很稀）
const SHARP = 0.6;     // 真正的照片边缘，紧挨着的行应该大部分不是底色
const MIN_KEEP = 0.15; // 留下的面积太小就当作没认出来

/** rgba: 像素数据（建议先缩到长边 800 左右）。返回要保留的 {x,y,w,h}。 */
export function trimBorders(rgba, w, h) {
  const all = { x: 0, y: 0, w, h };
  const rows = span(rgba, w, all, true);
  const r1 = { x: 0, y: rows[0], w, h: rows[1] - rows[0] };
  const cols = span(rgba, w, r1, false);
  const r2 = { x: cols[0], y: r1.y, w: cols[1] - cols[0], h: r1.h };
  return r2.w * r2.h < MIN_KEEP * w * h ? all : r2;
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
    if (busy[edge] > 0.02) continue; // 最外一行不是纯色，没有边可裁
    // 最长的一段内容就是照片；状态栏、缩略图条都比它短
    let best = [0, 0], s = -1;
    for (let i = 0; i <= n; i++) {
      if (i < n && busy[i] > BUSY) { if (s < 0) s = i; } else if (s >= 0) { if (i - s > best[1] - best[0]) best = [s, i]; s = -1; }
    }
    if (best[1] - best[0] < 8) continue;
    // 缩小图片时边缘会糊一两行，所以往里看两行，并多裁一行
    const inside = end ? best[1] - 3 : best[0] + 2, outside = end ? best[1] + 1 : best[0] - 2;
    if (busy[inside] < SHARP || busy[Math.max(0, Math.min(n - 1, outside))] > 0.05) continue;
    if (end) to = best[1] - 1; else from = best[0] + 1;
  }
  return to - from > 8 ? [start + from, start + to] : [start, start + n];
}
