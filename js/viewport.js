// 有些安卓手机从桌面图标打开时，浏览器报的页面高度比屏幕还高（实测多约 80 像素），
// 底部按钮会被挤出屏幕。所以高度不能只信 100dvh，还要用屏幕高度封顶。

/** 真正看得见的高度（CSS 像素）。 */
export function visibleHeight({ inner, visual = inner, scale = 1, width, screenW, screenH, touch }) {
  let h = scale > 1.01 ? inner : Math.min(inner, visual || inner); // 双指放大网页时 visual 会变小，不能用
  if (touch && screenW && screenH) {
    // iPhone 横屏时 screen 的宽高不会对调，自己按方向取
    h = Math.min(h, width > inner ? Math.min(screenW, screenH) : Math.max(screenW, screenH));
  }
  return Math.floor(h);
}

export function measure() {
  const v = window.visualViewport;
  return {
    inner: innerHeight, visual: v?.height, scale: v?.scale, width: innerWidth,
    screenW: screen.width, screenH: screen.height, touch: matchMedia('(pointer: coarse)').matches,
  };
}

/** 让 el 的高度始终等于看得见的高度。 */
export function fitToScreen(el) {
  const apply = () => { el.style.height = `${visibleHeight(measure())}px`; };
  apply();
  for (const ev of ['resize', 'orientationchange', 'pageshow']) addEventListener(ev, () => { apply(); setTimeout(apply, 300); });
  window.visualViewport?.addEventListener('resize', apply);
}
