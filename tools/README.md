# 参考CAD・工程図・動画の再生成

以下のコマンドはリポジトリのルートから実行する。配布用データは生成済み。通常のサイト開発では作り直す必要はない。

## 環境

Linux と Python 3.12 で動作を確認。CAD のみなら CadQuery と NumPy、車体のみなら NumPy と SciPy が必要。図・動画ではさらに Pillow、g++、Noto Sans CJK、動画の書き出しには libx264 付きの FFmpeg を使う。

```sh
python -m venv /tmp/pitguide-venv
. /tmp/pitguide-venv/bin/activate
python -m pip install cadquery==2.7.0 numpy==2.3.5 scipy==1.17.0 Pillow==13.0.0
g++ -O3 -shared -fPIC tools/media/render.cpp -o r.so
```

フォントは Linux の `/usr/share/fonts/opentype/noto/` にある `NotoSansCJK-Bold.ttc` と `NotoSansCJK-Regular.ttc` を参照する。

## 外装の参考CAD

```sh
sh tools/cad/regenerate.sh
```

`shell.py` で左右の主面を作り、`body1.py` でロフト、`body.py` で厚みのある曲面を生成する。`buildcad.py` が各部をまとめて STEP を再読込し、49 グループと 76 ソリッドの整合性を検査する。ログの `Reimport True 76` は立体の検査結果を示す。実車の板厚・曲率・穴位置・ツメ寸法や干渉は未検証で、加工用に使えない。

- 出力は `out/cad/body.bin`、`out/cad/index.json`、`out/cad/Daytona675R-reference.zip`
- 中間形状は `solids/` に生成する

## 車体と工程図

```sh
mkdir -p out/cad
python tools/media/chassis.py
python tools/media/illustrate.py
```

`chassis.py` は車体とミラーを `out/cad/chassis.bin` に書き出す。外装の再生成から独立している。`illustrate.py` は外装の `body.bin` と `index.json` を使って `out/fig/` に 47 枚の模式図を作る。

## 動画

```sh
python tools/media/movie.py
python tools/media/clips.py
```

`movie_model.py` が車体と外装を読み込む。`movie.py` は工程図も使い、サイド動画とポスターを生成する。`clips.py` は短編 3 本をまとめて生成する。個別更新には次のうち必要な行だけを実行する。

```sh
python tools/media/clips.py nose
python tools/media/clips.py screen
python tools/media/clips.py tail
```

サイドは 117 秒・24 fps、短編は各 10.5 秒・20 fps。秒数や章構成を変えた場合は、手順からの再生開始時刻も合わせる。公開前に字幕と図の対応、動く方向、各章の冒頭を目視確認する。

生成物を変更したら `npm run build` でサイトの配信情報を更新し、`npm test` で確認する。`r.so`、中間形状、プレビュー画像は配信しない。

## 車種選択のポスター

Blender 4.3 と Cycles を使い、車体と外装をまとめてレンダリングする。blender コマンドが使える環境で次を実行する。

```sh
python tools/media/poster.py
```
