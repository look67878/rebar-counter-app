// 照片的位置和手势（不碰 DOM，方便测试）。view 是 {s, x, y}：屏幕坐标 = 图片坐标 * s + (x, y)。
export const DOUBLE_TAP_ZOOM = 2.5;
const SLOP = 10;       // 手指移动超过这么多像素就不算点按
const DOUBLE_MS = 280; // 这段时间内再点一下算双击，所以单击要等这么久才生效
const DOUBLE_PX = 28;  // 两下离得比这远，就是分别点了两处

export const fitScale = (img, box) => Math.min(box.w / img.w, box.h / img.h);
export const isZoomed = (view, img, box) => view.s > fitScale(img, box) * 1.01;

/** 不能比整张图更小；比画面宽（高）的方向不能露出空边，比画面窄的方向居中。 */
export function clampView(view, img, box) {
  const fit = fitScale(img, box), s = Math.max(fit, Math.min(Math.max(fit * 12, 2), view.s));
  const axis = (at, size, room) => (size <= room ? (room - size) / 2 : Math.max(room - size, Math.min(0, at)));
  return { s, x: axis(view.x, img.w * s, box.w), y: axis(view.y, img.h * s, box.h) };
}

export const fitView = (img, box) => clampView({ s: 0, x: 0, y: 0 }, img, box);

/** 放大 k 倍，原来在 from 下面的那一点移到 to 下面（双指中点会移动，双击时两者相同）。 */
export function zoomView(view, img, box, from, k, to = from) {
  const s = clampView({ ...view, s: view.s * k }, img, box).s, q = s / view.s;
  return clampView({ s, x: to.x - (from.x - view.x) * q, y: to.y - (from.y - view.y) * q }, img, box);
}

/** 画面大小变了（出现捆数条、旋转手机）：放大时继续看着同一处，否则重新放满。 */
export function refitView(view, img, was, box) {
  if (!was.w || !was.h || !isZoomed(view, img, was)) return fitView(img, box);
  return clampView({ s: view.s, x: view.x + (box.w - was.w) / 2, y: view.y + (box.h - was.h) / 2 }, img, box);
}

/** 分清单击、双击、单指拖、双指缩放。on 里的回调：
    down(p) 第一根手指放下；drag(p, dx, dy) 单指拖；drop() 拖完松手；abort() 变成双指或被系统打断；
    pinchStart() 双指开始；pinch(from, k, to) 从开始到现在，中点从 from 移到 to，一共放大 k 倍；tap(p) 单击；doubleTap(p) 双击。 */
export class Gestures {
  constructor(on) {
    this.on = on;
    this.fingers = new Map();
    this.moved = false;   // 这次触摸已经不可能是点按
    this.pending = null;  // 等着看是不是双击的那一下
    this.second = false;
  }

  /** 等着的单击立刻生效。画面或计数要被别的操作改变之前都要先调用。 */
  flush() {
    const p = this.pending;
    this.discard();
    if (p) this.on.tap(p);
  }

  discard() {
    clearTimeout(this.timer);
    this.pending = null;
    this.second = false;
  }

  notTap() {
    if (this.moved) return;
    this.moved = true;
    this.flush();
  }

  down(id, p) {
    if (!this.fingers.size) {
      this.moved = false;
      if (this.pending && Math.hypot(p.x - this.pending.x, p.y - this.pending.y) <= DOUBLE_PX) {
        clearTimeout(this.timer);
        this.second = true;
      } else this.flush();
      this.on.down(p);
    } else {
      this.notTap();
      this.on.abort();
    }
    this.fingers.set(id, { ...p, x0: p.x, y0: p.y });
    this.startPinch();
  }

  move(id, p) {
    const f = this.fingers.get(id);
    if (!f) return;
    if (this.fingers.size === 1) {
      if (!this.moved && Math.hypot(p.x - f.x0, p.y - f.y0) < SLOP) return;
      this.notTap();
      this.on.drag(p, p.x - f.x, p.y - f.y);
    } else {
      Object.assign(f, p);
      const now = this.pair();
      this.on.pinch(this.from.mid, now.gap / this.from.gap, now.mid);
    }
    Object.assign(f, p);
  }

  /** 前两根手指的中点和距离。 */
  pair() {
    const [a, b] = [...this.fingers.values()];
    return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, gap: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  // 始终和开始时比，而不是一步步累加：中途被边界挡住过也不会偏离手指
  startPinch() {
    if (this.fingers.size < 2) return;
    this.from = this.pair();
    this.on.pinchStart();
  }

  up(id) {
    const f = this.fingers.get(id);
    if (!f) return;
    this.fingers.delete(id);
    if (this.fingers.size) return this.startPinch();
    if (this.moved) return this.on.drop();
    const p = { x: f.x0, y: f.y0 };
    if (this.second) {
      this.discard();
      return this.on.doubleTap(p);
    }
    this.pending = p;
    this.timer = setTimeout(() => this.flush(), DOUBLE_MS);
  }

  cancel(id) {
    if (!this.fingers.delete(id)) return;
    this.notTap();
    this.on.abort();
    this.startPinch();
  }
}
