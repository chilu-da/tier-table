# Tier表

Link: https://tier-table.chilu.workers.dev/

Markdownで出力・リンクで出力できるtier表メーカーです。
ランクの追加や色変更などができます。


- 「新規作成」で空の表を作成します。現在の表は元に戻す操作で復元できます。共有表には影響しません。
- 項目名を入力して追加し、ランクまでドラッグします。タップやキーボードの場合は項目を開いて「移動先」を選びます。
- 各ランク右の「…」から、名前・色・上下の順番を変更できます。ランクを削除すると、その中の項目は未分類に戻ります。
- 「Markdownを読み込む」でテキストを貼り付けるか、ファイルを選びます。箇条書きだけを貼り付けると未分類に追加され、今の表は残ります。見出しや表を読み込んで既存の表を置き換えるときは確認が表示されます。
- 「Markdownを書き出す」ではテキストをコピーするか、ファイルに保存できます。画像はPNGアイコンから書き出せます。

リンクは「閲覧のみ」または「編集可」を選べます。リンクの権限を変更できるのは、作成時と同じブラウザだけです。共有表で編集したら保存アイコンを押してください。自分の元の表とは別に保存されます。

## Markdownの例

```markdown
# よく聴く曲

## S
- 朝の曲

## A
- 帰り道

## 候補
- 夕焼け
- 夜更け
```

「候補」（または「未分類」）は、あとでランクに入れる項目の一覧です。見出しの並びがランクの順番です。色を含めて保存するには、画面からMarkdownを書き出してください。

## 開発・公開

Node.js 24推奨。React、[shadcn/ui](https://ui.shadcn.com/)、Tailwind CSSで実装しています。

```sh
npm ci
npm test
npm run build
npm run preview
```

`npm run preview` は編集画面のみの静的プレビューです。共有も試す場合はビルド後、`npx wrangler d1 migrations apply tier-table --local`、`npx wrangler dev` を実行してください。

公開時は `wrangler.jsonc` のD1バインディングを対象アカウントの `tier-table` に合わせ、`npx wrangler d1 migrations apply tier-table --remote`、`npx wrangler deploy` の順に実行します。WorkerがAPIを、Static Assetsが `dist/` を配信します。

本番環境は Cloudflare Workers Builds と GitHub の `main` ブランチを連携し、テストとビルドの成功後に自動デプロイします。既存の D1 バインディングと環境変数は維持します。DB スキーマ変更がある場合は別途マイグレーションを確認して適用してください。
