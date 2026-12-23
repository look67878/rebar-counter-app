# 点数相机 · Rebar Counter

**打开 / Open: https://look67878.github.io/rebar-counter-app/**

## 中文

拍一张钢筋端面照片，自动标出每一根并数出总数。数错了，点空白处加一根，点圆点去掉一根。识别在手机上完成，照片不会上传。

- **安装**：安卓用 Chrome 打开，点菜单里的"添加到主屏幕"或"安装应用"；iPhone 用 Safari 打开，点"分享 → 添加到主屏幕"。
- **离线**：第一次联网打开，等到显示"准备好了"（约下载 18 MB），以后没网也能用。
- **拍照**：正对端面，让一捆钢筋占满画面。截图四周的黑边会自动裁掉。
- **多捆**：按"圈一捆"，绕着一捆画一圈或斜着拖一个方框，只数圈里的。可以圈多捆，分别计数并合计。
- **准确率**：大约三分之一的照片一根不差，其余多数差一两根，用总数前请看一眼圆点。

**仅供测试和个人使用。** 不保证数目准确，不要直接作为结算依据。

- 模型用公开数据集 [RebarDSC](https://github.com/Armin1337/RebarDSC) 和 [RebarCountDataset](https://github.com/linghugoogle/RebarCountDataset) 训练，**这两个数据集都没有写明许可**。本仓库不包含数据集图片。
- 检测器是 [Ultralytics YOLO11](https://github.com/ultralytics/ultralytics)（AGPL-3.0）。
- 本网站的源码就是这个仓库，按 [AGPL-3.0](LICENSE) 发布。
- `vendor/` 里是 [onnxruntime-web](https://github.com/microsoft/onnxruntime)（MIT，见 `vendor/LICENSE-onnxruntime.txt`）。

## English

Photograph the cut ends of a rebar bundle; the app marks every bar and shows the total. Tap empty space to add a bar, tap a dot to remove it. Detection runs on the phone and photos are never uploaded.

- **Install**: Chrome on Android: menu → "Add to Home screen" / "Install app". Safari on iPhone: Share → "Add to Home Screen".
- **Offline**: open it once online and wait for "准备好了" (ready; about 18 MB). After that it works without a network.
- **Photo tips**: face the bar ends and fill the frame with one bundle. Borders around screenshots are trimmed automatically.
- **Several bundles**: tap "圈一捆", then draw a loop around one bundle or drag a box. Only bars inside are counted; several outlines each keep their own count plus a total.
- **Accuracy**: about a third of test photos were counted exactly and most others were off by one or two, so check the dots before relying on the total.

**For testing and personal use only.** Counts are not guaranteed.

- The model was trained on the public datasets [RebarDSC](https://github.com/Armin1337/RebarDSC) and [RebarCountDataset](https://github.com/linghugoogle/RebarCountDataset), **neither of which states a license**. No dataset images are included here.
- The detector is [Ultralytics YOLO11](https://github.com/ultralytics/ultralytics) (AGPL-3.0).
- The source of this site is this repository, released under [AGPL-3.0](LICENSE).
- `vendor/` contains [onnxruntime-web](https://github.com/microsoft/onnxruntime) (MIT, see `vendor/LICENSE-onnxruntime.txt`).
