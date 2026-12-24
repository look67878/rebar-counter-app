// 一张照片的计数状态：整图的圆点，或者若干个圈、每圈各自的圆点（不碰 DOM，方便测试）。
// 有圈时只数圈里的；圈全部删掉后回到整图计数。
import { readingOrder } from './postprocess.js';
import { inside } from './region.js';

const median = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
const sizeOf = (d) => (d.w + d.h) / 4;

function makeSet(detections, fallbackRadius) {
  const radius = detections.length ? median(detections.map(sizeOf)) : fallbackRadius;
  return number({ radius, items: detections.map((d) => ({ x: d.x, y: d.y, r: sizeOf(d), manual: false })) });
}
const number = (set) => ({ ...set, items: readingOrder(set.items, set.radius * 2) });

export class Session {
  constructor(detections = [], imageSize = 1000) {
    // 没有检测结果时，手动加的点用图片长边的 1.5% 当半径
    this.whole = makeSet(detections, imageSize * 0.015);
    this.endSize = detections.length ? this.whole.radius * 2 : 0;
    this.regions = [];
    this.nextId = 1;
    this.history = [];
  }

  /** 正在计数的几组点：没有圈时是整图一组。 */
  get sets() { return this.regions.length ? this.regions : [this.whole]; }

  get count() { return this.sets.reduce((n, s) => n + s.items.length, 0); }

  save() { this.history.push({ whole: this.whole, regions: this.regions }); }

  /** 加一个圈。圈外的、已经属于前面某个圈的检测结果不要，避免重复计数。 */
  addRegion(poly, detections) {
    const mine = detections.filter((d) => inside(poly, d.x, d.y) && !this.regions.some((r) => inside(r.poly, d.x, d.y)));
    this.save();
    const region = { id: this.nextId++, poly, ...makeSet(mine, this.whole.radius) };
    this.regions = [...this.regions, region];
    return region;
  }

  removeRegion(id) {
    this.save();
    this.regions = this.regions.filter((r) => r.id !== id);
  }

  /** 点在圆点上则删除，点在空处则添加；有圈时点在圈外返回 'outside'。
      minHit 是手指能点准的最小半径（图片像素）。canAdd 为 false（点在照片外或黑边上）时只能删，否则返回 'border'。 */
  tap(x, y, minHit = 0, canAdd = true) {
    const home = this.regions.length ? this.regions.find((r) => inside(r.poly, x, y)) : this.whole;
    let hit = null, owner = home, best = Infinity;
    for (const set of home ? [home] : this.sets) {
      for (const m of set.items) {
        const d = Math.hypot(m.x - x, m.y - y);
        if (d < best && d <= Math.max(m.r * 0.8, minHit)) { best = d; hit = m; owner = set; }
      }
    }
    if (!hit && !canAdd) return 'border';
    if (!owner) return 'outside';
    this.save();
    const items = hit ? owner.items.filter((m) => m !== hit) : [...owner.items, { x, y, r: owner.radius, manual: true }];
    const next = number({ ...owner, items });
    if (owner === this.whole) this.whole = next;
    else this.regions = this.regions.map((r) => (r === owner ? next : r));
    return hit ? 'removed' : 'added';
  }

  undo() {
    if (!this.history.length) return false;
    Object.assign(this, this.history.pop());
    return true;
  }
}
