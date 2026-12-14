# モデルと動画を再生成する

リポジトリのルートから実行します。Web 用 CAD とポスターは `public/cad`、ビルド済みページと実行コードは `out`、大きな中間ファイルは `render`、私的な比較画像と確認用スクリーンショットは `.local` に置きます。新規 clone では通常の開発とテストに必要な `public/cad` は Git 管理済みです。差分再構築では `.local/rebuild` の入力・出力ハッシュを使い、初回またはキャッシュがない環境では必要な工程を生成します。

## いつもの再生成

初回は次節の環境準備を済ませます。通常は `npm run reconstruct` でマスターを作り、`npm run reconstruct -- --target photos` で撮影します。全工程と差分指定の例は [再現手順](../docs/reconstruction.md) にあります。Python 3.11 以上を使用します。Blender を自動検出できない場合は `$env:BLENDER` に実行ファイルのフルパスを設定してください。

## 手順画面の3D読み込みを検証する

`npm run build` のあと、動画がそろった環境で `node tools/build-side.mjs` を実行します。公開用ビルドは `public/cad` のカウルと詳細部品を Three.js の標準ローダーと専用の読み込み処理で開き、階層・配置・頂点・法線・UV・面・材質・境界を比較します。両方が一致したときだけ `CAD reader static` と表示されます。頂点の配列は展開済みの元バッファを直接参照します。未対応の形式や比較の不一致があると `CAD reader general` を選びます。撮影とマスターの制作には標準ローダーを使います。

`node test/static-scenes.mjs` は現行の2ファイルと未対応形式の切り替えを検査します。通常のプレビューを起動して `node test/step-pixels.mjs` を実行すると、標準ローダーの全描画と公開用の描画を、カウル39工程の3地点ずつで往復比較できます。`node test/playback-boundaries.mjs` は手順版のプレビューを使います。最終点検の左右点滅と停止時の解像度を確認します。

## 高密度モデルと軽量モデルを個別に作る

Windows PowerShell、Blender 4.4.3、Node 24、FFmpeg と ffprobe、Python 3 の例です。Blender のインストール先が異なる環境では変数を変更します。GPU は Cycles HIP で使用可能なデバイスを確認します。CPU を指定する場合は studio.py の引数に `--cpu` を追加します。

```powershell
npm ci
npx playwright install chromium
python -m venv .venv
.venv/Scripts/python -m pip install -r tools/media/requirements.txt
.venv/Scripts/python tools/media/chassis.py
.venv/Scripts/python tools/media/fairings.py
.venv/Scripts/python tools/media/fairings.py --master
node tools/blender/export.mjs
$blender = 'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe'
& $blender -b --python-exit-code 1 --python tools/blender/studio.py -- --addons --tracks --web --width 1920 --samples 32 --shots threequarter,profile,side,upper,front,left,back,front-left,rear-left,rear-right,top,under
npm run build
npm test
```

1. `panel_surface.py` 定義の曲面を異なる細かさで分割します。軽量版は `public/cad/fairing.glb`、高密度版は `render/master.glb`。車体の量子化メッシュは `public/cad/chassis.bin`、部品の範囲は `public/cad/chassis-groups.json` です。
2. `export.mjs` はリポジトリの素材のみを一時ブラウザ内で読み、車体全体を `render/bike.glb`、脱着動作を `render/tracks.json` に書き出します。車両・シェルの階層と固定具の ID は Three.js と同じです。
3. Blender でマテリアル、スタジオ、補強部、足回り、39工程のタイムラインを組み、`render/Daytona-675R.blend` に保存します。30 fpsで毎フレームの変化を記録し、静止区間は直前の姿勢を保持します。リベット中央のピンと工具は短時間に回転するため、間引くと補間時に回転方向や回転数が変わります。毎回のマスター検査で `test/pin_spin.py` が保存済みシーンから全8本の両方向の回転を調べます。1回転半は動きの例示で、整備時の指定回転量ではありません。`test/joint_tracks.py` は取り付け下端ねじ2本の手掛け後の工具表示と、左右フック前進からスタッド着座までの保存トラックを調べます。どちらの検査もBlenderファイルを読み取り、保存しません。`--web` は追加ディテールを `public/cad/detail.glb` に出力します。スクリプトで作り直す際はファイルを上書きするため、手編集は別名で保存してください。
4. 前後車軸の投影を基準に側面写真と比較する私的 QA は `node test/compare.mjs` を使います。非公開の比較写真、OpenCV、Pillow が必要です。参考写真の権利と撮影条件を確認し、比較画像を公開ディレクトリに置かないでください。

## 整備動画と確認用画像

`npm run preview` を起動した状態で別の端末から実行します。WebGL2 と libx264 を使います。

```powershell
npm run test:ui
node test/diagram.mjs
node test/views.mjs
npm run render -- --width 1920 --height 1080 --fps 30
npm run test:movie
```

`render/off.mp4` と `render/on.mp4` は毎フレームの3D描画から作成します。`render/chapters.json` は startFrame を含み endFrame を含まない範囲を記録します。別ディレクトリでは `--out render/review` と環境変数 `PITGUIDE_RENDER_DIR=render/review` を指定します。4K は幅3840、高さ2160、60 fps は `--fps 60` です。書き出し後は全編デコードおよび `.local/qa/movie` の各工程の先頭・中央・最終フレームを目視します。字幕の重なりは描画に使われたフォントで幅を測り、画面外へのはみ出しと併せて `node test/views.mjs` で検査します。カメラ固定時の確認用画像は `.local/qa/views` に出力します。

`npm run reconstruct -- --target movies` の本編は `render/procedure/` に出力されます。動画タスクが再生成された場合は、再構成処理が `test/chapter-keyframes.mjs` を実行し、各章の startFrame がキーフレームか確認します。キャッシュから再利用した動画ではこの検査を省略します。直接 `npm run render` した場合は、出力先に合わせて `PITGUIDE_RENDER_DIR` を設定し、同じ検査を手動で実行してください。例：`$env:PITGUIDE_RENDER_DIR='render'; node test/chapter-keyframes.mjs`。

通常は Playwright 同梱の Chromium で撮影します。インストール済み Chrome を D3D11/GPU 有効で使う場合のみ、PowerShell で `$env:PITGUIDE_RENDER_CHROME='1'` を設定してからレンダーを実行し、終わったら `Remove-Item Env:PITGUIDE_RENDER_CHROME` で解除します。この設定は `tools/render.mjs` の撮影ブラウザーだけに適用し、Cycles の GPU 設定は変えません。GPU 撮影と別の GPU レンダーを同時に行わないでください。

特定の工程だけを高解像度で確認する場合、工程IDは[脱着工程表](../docs/side-matrix.md)で探します。次の例は取り外しの右上フックだけを4K・60 fpsで出力します。

```powershell
npm run render -- --phase off --chapter fairing-hook-off-r --width 3840 --height 2160 --fps 60
```

出力は `render/clips/off/fairing-hook-off-r/off.mp4` と同じフォルダーの章情報です。先行工程で外した部品の状態と元の工程番号を保持します。両編の一括出力では、双方のエンコードが終わるまで既存の動画と章情報を残します。片方の全編を試作する場合は、既存の両編と別の `--out` を指定します。

### 別の外装を検証用に撮影する

複数コースをまとめて生成するときは、次のコマンドで先に対象と出力先を確認できます。実行するときは `--dry-run` を外します。プレビューの起動と終了は自動です。

```powershell
npm run reconstruct -- --target movies --guides screen front rear chain --dry-run
npm run reconstruct -- --target movies --all-guides --dry-run
```

指定順に1コースずつ描画します。同じコースを複数回指定しても重複して実行しません。`--guides all` は「外装まとめ」の1コース、`--all-guides` はカタログの全コースです。省略時は従来どおりサイドだけです。途中で止まった場合は同じコマンドを再実行します。入力・出力と生成条件が変わらない完成済みの動画は再利用し、デコードと章順検査は毎回行います。再生成する場合は `--force` を指定します。

サイドの動画は `render/procedure/`、他の動画は `render/guides/<キー>/` に分かれます。工程一覧画像はそれぞれ `.local/qa/movie/` と `.local/qa/guide-films/<キー>/` に保存します。合否は各工程の開始・中間・終了と、接触や切り替えの瞬間を目視で判断します。検証用動画は自動公開されません。

前ウインカーの一連作業（`indicator`）は、乗車姿勢から見た左右で金具の扱いが異なります。`reconstruct -- --target movies --guides indicator` は右と左を順に処理し、`render/guides/indicator/sides/R/` と `sides/L/` に動画と章情報を分けます。灯体単体の `lamp` は左右を個別の章に持つため側の指定は不要です。

個別に出力するときはローカルプレビューの起動後に `--side R` または `--side L` で選びます。次の例はカウルの着脱を再出力せず、灯体を扱う章だけを確認します。

```powershell
foreach ($side in 'R','L') {
  foreach ($phase in 'off','on') {
    node tools/render.mjs --guide indicator --side $side --phase $phase --chapter "indicator-$phase-indy"
    if ($LASTEXITCODE) { throw "Indicator render failed for $side $phase" }
  }
}
```

`--guide` に [コース表](../docs/exterior-coverage.md) のキーを指定します。出力は `render/guides/<キー>/` に分け、主手順と混ぜません。工程単体はその下の `clips/<off または on>/<工程ID>/` に保存します。補助ガイドの未確認箇所は現車での作業前に照合してください。キーの指定がない場合はサイド・アンダーの脱着を選びます。

```powershell
npm run render -- --guide screen --phase off --chapter screen-off-glass
npm run render -- --guide screen
$env:PITGUIDE_RENDER_DIR = 'render/guides/screen'
$env:PITGUIDE_MOVIE_QA_DIR = '.local/qa/movie-screen'
node test/movie.mjs
Remove-Item Env:PITGUIDE_RENDER_DIR,Env:PITGUIDE_MOVIE_QA_DIR
$env:PITGUIDE_URL = 'http://127.0.0.1:8000/triumph/daytona-675r/2014/'
node test/guide-capture.mjs
$env:PITGUIDE_GUIDE_CAPTURE_FRAMES = 'unique'
node test/guide-capture.mjs
```

プレビューを起動した状態で実行します。`test/movie.mjs` は脱着両方の動画がある場合に車種データ内の対象コースと章IDの並びを照合し、全編をデコードして各章の開始・中間・終了を一覧化します。`test/guide-capture.mjs` の初回は11コースの章IDと順序を比較します。`unique` はサイド39工程と他コースで検査済みの同じIDを除き、79工程でそれぞれ開始・中間・終了を描きます。同じ工程が別の順序・状態で使われる場合の見え方は個別に確認します。全ガイドの代表画像を1枚ずつ得るには `unique` を `1` に変更します。画像と映像は検証用で配信物には含めません。

### 主手順の動画とオフライン確認

ローカルの動画再生検査は2本と章インデックスを `out/media` に置き、再ビルドしてから `node test/media.mjs http://127.0.0.1:8000/triumph/daytona-675r/2014/` で行います。動画は Git 管理とオフラインキャッシュから除外します。独立レビューが完了するまで公開しません。旧動画は配信マニフェストから除外されています。

動画を含むビルドでは FFmpeg が両方の MP4 から各章1枚を抽出し、`out/media/preview.webp` にまとめます。WebGL を利用できないときは、この画像から今の工程を表示します。画像はオフライン保存対象です。キャッシュは入力動画と章データから計算したハッシュで分けます。

先行版の `node tools/build-side.mjs` では、サイド・アンダーの章画像を同じ入力フレームから3枚のWebPに分けます。取り外しと取り付けにそれぞれ先頭と予習4工程を含めた `open-off.webp` と `open-on.webp` を作り、それ以外の工程を `steps.webp` に収めます。予習の対象は `film-focus.json` で指定します。選択した章の番号と順序もキャッシュキーに含め、`media.js` に画像と工程の対応を書き出します。旧版で開いたタブのため元の `media/preview.webp` は配信を続けます。新版がオフライン用に保存するのは分割後の3枚です。

一括生成した動画で動作を調べる場合は次のようにします。先にローカルのプレビューサーバーを起動してください。

```powershell
New-Item -ItemType Directory -Force out/media
Copy-Item -LiteralPath render/procedure/off.mp4,render/procedure/on.mp4,render/procedure/chapters.json -Destination out/media
npm run build
$env:PITGUIDE_URL='http://127.0.0.1:8000/triumph/daytona-675r/2014/'
node test/media.mjs
node test/previews.mjs
```

## Blender の固定カメラによる移動検証

```powershell
& $blender -b --python-exit-code 1 --python tools/blender/film.py -- --test --width 1280 --samples 8
& $blender -b --python-exit-code 1 --python tools/blender/film.py -- --width 1920 --samples 16
```

右カウルの配線を切り離した後、車体から離す区間を確認します。出力は `render/film-off-R` 。`--side L`、`--phase on` も選べます。既存の連番は再開用に保持されるため、異なるモデルの連番を同じディレクトリに混ぜないでください。

## 旧版の参考 CAD

`tools/cad/regenerate.sh` は旧版の CadQuery 参考形状、`body.bin`、`index.json`、STEP アーカイブの再生成用です。旧シェルの一部は現在も内板やテールなどの基礎形状に使います。旧版の模式図・動画・ポスター用スクリプトは新しいビルドでは実行しません。
