# Rendering sampling QA

`test/sampling.mjs` captures the same 390 × 844 CSS viewport with DPR 1 and 3, once using the old `min(devicePixelRatio, 1.8)` rule and once using current `drawingScale()`. The esbuild bundles differ only in that function. Each run saves the DOM view for context and a `*-canvas-*.png` from the WebGL canvas.

For sampling analysis, pass the `legacy` and `current` folders to `test/edges.py`. It automatically selects paired `*-canvas-*.png` files, excludes DOM screenshots, and measures the complete canvas image. ORB/RANSAC reports whether image features support a same-view comparison: enough inliers, low residual, spatially distributed matches, and a near-identity transform. If those checks or pixel dimensions differ, the report marks the pair non-comparable or cautionary.

The edge counts, blur persistence ratio, and contour micro-roughness describe raster changes; they are not standalone image-quality scores. Contrast, materials, shadows, geometry, browser/GPU implementation, and raster size can also change them. Matching ORB features cannot prove every render condition is identical. Review the canvas pair and recorded drawing-buffer scale together; do not infer an AA improvement from a single metric.

## 再現コマンド

ローカルのプレビューを起動し、別の端末で実行する。固定カメラでシートと右サイドの固定点を比較する。3D以外のボタンや操作表示は比較の対象から外している。

```powershell
$env:PITGUIDE_URL='http://127.0.0.1:8000/triumph/daytona-675r/2014/'
node test/sampling.mjs
.venv/Scripts/python test/edges.py --before-dir .local/qa/sampling/legacy --after-dir .local/qa/sampling/current --output .local/qa/sampling/edges
node test/front.mjs
node test/partviews.mjs
```

正面の実写基準写真を私的な作業場所に用意した場合のみ `node test/front.mjs --compare` で左右比較と重ね合わせを保存できる。画像名と出典は [写真の照合記録](visual-evidence.md) に記載。配布対象に比較画像は含めない。部品の撮影用スクリプトは公開画面と同じ分解図の部品選択・単体表示・方向ボタンを操作する。
