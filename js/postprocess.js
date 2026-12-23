// 计数后处理。与 rebar_counter/postprocess.py 是同一套算法，改一边要同步另一边。
export const CONF = 0.4;
export const IOU = 0.5;

/** data: 模型输出 [5,N] 展平 (cx,cy,w,h,score)。返回原图坐标的 [{x,y,w,h,score}]。 */
export function decode(data, scale, conf = CONF, iou = IOU) {
  const n = data.length / 5;
  const c = [];
  for (let i = 0; i < n; i++) {
    const score = data[4 * n + i];
    if (score >= conf) c.push({ x: data[i], y: data[n + i], w: data[2 * n + i], h: data[3 * n + i], score });
  }
  return nms(c, iou).map((b) => ({ x: b.x / scale, y: b.y / scale, w: b.w / scale, h: b.h / scale, score: b.score }));
}

export function nms(boxes, iou = IOU) {
  const keep = [];
  for (const b of [...boxes].sort((p, q) => q.score - p.score)) {
    const dup = keep.some((k) => {
      const iw = Math.min(b.x + b.w / 2, k.x + k.w / 2) - Math.max(b.x - b.w / 2, k.x - k.w / 2);
      const ih = Math.min(b.y + b.h / 2, k.y + k.h / 2) - Math.max(b.y - b.h / 2, k.y - k.h / 2);
      const inter = Math.max(0, iw) * Math.max(0, ih);
      return inter > iou * (b.w * b.h + k.w * k.h - inter);
    });
    if (!dup) keep.push(b);
  }
  return keep;
}

/** 从上到下分行、行内从左到右排序，用来编号。 */
export function readingOrder(points, diameter) {
  const rows = [];
  let rowY = 0;
  for (const p of [...points].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (!rows.length || p.y - rowY > diameter * 0.6) {
      rows.push([]);
      rowY = p.y;
    }
    rows[rows.length - 1].push(p);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
}
