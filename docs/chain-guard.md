# チェーンガード手順の根拠と限界

対象は2014 Daytona 675R、VIN 564948以降の公道仕様。ここでいうチェーンガードはスイングアーム上の細長いガードで、リアハガーやチェーン擦れ止めとは別部品です。

## 整備書で確認できること

Daytona 675／675R向けスイングアーム分解図（3856909、13.2）は、ハガー、長いチェーンガード、チェーン擦れ止めを別々に描き、各固定の締付値を示します。ただし、図の位置関係だけでは実車でのねじ頭の向きや工具アクセス方向を決められません。

チェーン摩耗点検（13.10）は、点検前にチェーンガードを外し、車体を安定させ適切に支持するよう警告します。点検後の復旧（13.11）はガード固定具を9 N·mで締めると指定しますが、この本文に本数、ねじ頭、前後どちらを先に扱うかの指定はありません。一般締付表（1.42）は「Chain guard bolts」と「Chain rubbing strip to swinging arm」を別項目として、どちらも9 N·mと記載。スイングアーム組立（13.17）はチェーン擦れ止めを取り付け、その固定具を9 N·mで締めると記載します。

## EPCと部品形状の照合

公開EPCの2013–2014 Daytona 675R VIN 564948以降「Rear Swingarm」図では、item 7がT2050400 Chain Guardを1個、item 9がT2050410 Chain Rubbing Stripを1個、item 8がT3330727のM6×20ねじをアセンブリ合計3本として掲載します。単体部品の形状と整備書の図を合わせると、長い2脚のガードの2穴と、擦れ止め側の1固定で3本が使われる配置と整合します。EPCの数量欄だけでは3本の個別割当や、実車の穴位置・アクセス方向までは確定しません。

- [Adept Powersports: Daytona 675R from VIN 564948, Rear Swingarm](https://www.adeptpowersports.com/oem-parts/0000-triumph-daytona-675r-from-vin-564948-rear-swingarm-2-assembly.html)
- [Adept Powersports: T2050400 Chain Guard](https://www.adeptpowersports.com/oem-parts/triumph-chain-guard-t2050400-part.html)
- [Adept Powersports: T2050410 Chain Rubbing Strip](https://www.adeptpowersports.com/oem-parts/triumph-rubbing-strip-chain-t2050410-part.html)
- [Mototech: Daytona 675 / 675R from VIN 564948, Rear Swingarm fiche](https://www.mototech.com.au/partFinder/fiche/triumph/0/daytona-675-daytona-675r-from-vin-564948/rear-swingarm)

## 手順表示の範囲

取り外しはT2050400に対応する2本だけを外し、T2050410とそのねじ1本を残します。取り付けはガード固定2本を整備書どおり各9 N·mで締めます。T3330727の「3本」はガードだけの本数として表示しません。工具規格、ねじ頭へ当てる側、前後の順序、細部の移動軌跡は資料で指定されないため、動画・3Dはその例示に留めます。現車の部品・固定点が図と合わない、識別できない、抵抗がある場合は中止してください。

本コースはガードの脱着だけです。チェーンの摩耗測定、調整、後輪やスイングアームの取り外しは含みません。後輪を回さず、チェーンと歯車の間に手を入れないでください。車体を安定して支持できない場合は作業を始めないでください。

## 形状の推定と照合

[2013年式675R取り外し品の複数面](https://www.piratemx.com/products/2014-triumph-daytona-675r-chain-guard-2628a)と[2014年式675R ABSの左側面](https://motohunt.com/l/10035292/2014-Triumph-Daytona-675R-ABS)を参照しました。前者はURLに2014とありますが、出品説明は2013年式です。出品車のVIN、改造歴、工場出荷時からの装着は確認できません。掲載画像は比較用にのみ参照し、配布物に含めません。

1. 側面の前後車軸を結ぶ直線で水平と縮尺を合わせます。前方を +x、下向きを +h、乗車右を +z とし、形状用グリッド上の後輪中心 (260, 533) と前輪中心 (1105, 533) の距離をホイールベース 1375 mm に換算します。3D 内部では後輪中心が原点、上が +y です。
2. 単体写真の画面左右とは独立に、整備書13.2の車軸とピボットを手掛かりに前後を定めます。短端の小耳を前、補強ボスと長い延長を後として登録しました。取り外し品の側面写真で両端を結ぶ線に穴中心を投影し、前端から約2割と約5割の位置を目安に脚の間隔を調整しました。上面と裏面でも斜めの端、縁の切り欠き、補強リブの位置を比較します。単眼写真からは奥行きとレンズ歪みを解消できません。
3. `vehicles/daytona-675r-2014/chain-guard.json` の断面列、脚の中心・向きと左アーム断面を更新します。形状、裏面、受け、ねじの座標は推定データです。実測データはありません。ねじの回転数と短い工具先端は動作の説明用です。
4. `src/chain-guard.ts` の断面掃引で外面と内面を生成します。同じ中心と軸を3Dモデル、表示番号、アニメーションに使います。赤い長い部品のみが移動し、青い短い部品は車体側に残ります。透過した後輪と左アームも車体側に残ります。アームとハガーの受けの橋は一体の鋳物を重ねて作った近似形状です。
5. 回帰試験ではねじ軸と外周の通過、受けの上縁とガードの干渉、支持部の静止、仮掛け後の本締め、任意シークを確認します。車輪装着状態での実際の工具アクセス、取り出し方向、指定外の固定具の有無は現物確認が必要です。

## ローカル試写の再生成

[通常ビルドと試写の準備](front-mudguard.md)を参照し、通常プレビューを8000番で起動します。作業ツリー直下の別のPowerShellで実行します。試写MP4と比較画像はコミットしません。

```powershell
node test/chain-motion.mjs
$env:PITGUIDE_URL='http://127.0.0.1:8000/triumph/daytona-675r/2014/?capture=1&guide=chain'
$env:PITGUIDE_VIEWS_OUT='.local/qa/views-chain'
node test/views.mjs
node tools/render.mjs --guide chain --phase both --url $env:PITGUIDE_URL --out render
$env:PITGUIDE_RENDER_DIR='render/guides/chain'
node test/movie.mjs
node test/chapter-keyframes.mjs
node tools/review-films.mjs chain
$env:PITGUIDE_PORT='8046'
python tools/preview.py --films
```

前後の泥よけも生成済みなら試写の準備コマンドを `node tools/review-films.mjs front rear chain` とします。試写サーバー起動後、別のPowerShellで実行します。

```powershell
$env:PITGUIDE_URL='http://127.0.0.1:8046/triumph/daytona-675r/2014/'
node test/chain-player.mjs
```

公開用の構成を検査する場合は全コース分の動画を用意し、`node tools/build-side.mjs`、`node test/side-release.mjs`、`python tools/preview.py --side` を実行します。試験時のURLは末尾に `side/` を付けます。

`?guide=chain` で取り外し、`?guide=chain&phase=on` で取り付けを開けます。試写用サーバーの動画はオフラインキャッシュ対象外です。
