# Animated Image Tint Converter

Animated Image Tint Converter は、APNG / GIF / WebP 画像の色をブラウザ上で変換する静的Webアプリです。画像はサーバーへ送信されず、すべての処理はクライアント側で実行されます。

## 機能

- APNG / GIF / WebP のアップロード
- APNG / GIF の複数フレーム読み込み
- RGB係数による色変換
- カラーピッカーによる係数指定
- アルファチャンネルを維持した変換
- APNG / GIF / WebP としてのダウンロード

## 色変換

各ピクセルに対して、RGBのみを変換します。アルファ値は変更しません。

```text
R' = R * redCoefficient
G' = G * greenCoefficient
B' = B * blueCoefficient
A' = A
```

係数は `0.00` から `2.00` まで指定できます。初期値は `(0.70, 0.50, 0.10)` です。

## 対応形式

| 形式 | 入力 | 出力 |
| --- | --- | --- |
| APNG | 複数フレーム対応 | 複数フレーム対応 |
| GIF | 複数フレーム対応 | 複数フレーム対応 |
| WebP | 静止画像として対応 | 単一フレームのみ対応 |

複数フレームの Animated WebP 出力は、ブラウザ標準APIだけでは生成できないため非対応です。

## 使用ライブラリ

このアプリはビルド不要の静的HTMLとして動作します。外部ライブラリはCDNから読み込みます。

- [pako](https://github.com/nodeca/pako): PNG/APNG展開用のdeflate実装
- [UPNG.js](https://github.com/photopea/UPNG.js): PNG/APNGのデコード・エンコード
- [gifuct-js](https://github.com/matt-way/gifuct-js): GIFのデコード
- [gif.js](https://github.com/jnordberg/gif.js): GIFのエンコード

## ファイル構成

```text
index.html
assets/
  app.js
  styles.css
README.md
```

## GitHub Pagesでの公開

1. このリポジトリにファイルを配置します。
2. GitHub の `Settings` > `Pages` を開きます。
3. 公開元として `main` ブランチのルート、または `docs/` を選択します。
4. 発行されたURLにアクセスします。

## ローカルでの確認

ブラウザで直接 `index.html` を開くこともできます。ローカルサーバーで確認する場合は、プロジェクトルートで以下を実行します。

```bash
python3 -m http.server 8000
```

その後、ブラウザで `http://localhost:8000` を開きます。

## 制限事項

- GIFは形式上、半透明を保持できません。GIFとして出力する場合、透明表現はGIF仕様の範囲に制限されます。
- Animated WebPの複数フレーム入出力には対応していません。
- 大きな画像やフレーム数の多いアニメーションでは、処理に時間がかかる場合があります。
