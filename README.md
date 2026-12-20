# Tier表

Link: https://tier-table.chilu.workers.dev/

黒を基調にした、日本語のTier表エディター。表・ランク・項目の名前、ランクの色と並び順を編集できます。作成した表はこのブラウザに自動保存されます。共有リンクを作成した場合だけ、その表をCloudflare D1に保存します。

- 項目名を入力して追加し、ランクまでドラッグします。タップやキーボードの場合は項目を開いて「移動先」を選びます。
- 各ランク右の「…」から、名前・色・上下の順番を変更できます。ランクを削除すると、その中の項目は未分類に戻ります。
- 上部のファイル操作からMarkdownの読み込み／書き出し、PNGの書き出しができます。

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
