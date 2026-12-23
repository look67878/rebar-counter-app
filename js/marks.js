// 圆点的增删与编号（不碰 DOM，方便测试）。
import { readingOrder } from './postprocess.js';

const median = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];

export class Marks {
  constructor(detections = [], imageSize = 1000) {
    // 没有检测结果时，手动加的点用图片长边的 1.5% 当半径
    this.radius = detections.length ? median(detections.map((d) => (d.w + d.h) / 4)) : imageSize * 0.015;
    this.items = detections.map((d) => ({ x: d.x, y: d.y, r: (d.w + d.h) / 4, manual: false }));
    this.history = [];
    this.renumber();
  }

  get count() { return this.items.length; }

  /** 点在圆点上则删除，点在空处则添加。minHit 是手指能点准的最小半径（图片像素）。 */
  tap(x, y, minHit = 0) {
    this.history.push(this.items);
    let hit = null, best = Infinity;
    for (const m of this.items) {
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < best && d <= Math.max(m.r * 0.8, minHit)) { best = d; hit = m; }
    }
    this.items = hit ? this.items.filter((m) => m !== hit) : [...this.items, { x, y, r: this.radius, manual: true }];
    this.renumber();
    return hit ? 'removed' : 'added';
  }

  undo() {
    if (!this.history.length) return false;
    this.items = this.history.pop();
    this.renumber();
    return true;
  }

  renumber() { this.items = readingOrder(this.items, this.radius * 2); }
}
