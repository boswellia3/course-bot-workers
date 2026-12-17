# course-bot-workers（公開用アーキテクチャ・コードサンプル）

Cloudflare Workers（無料枠）＋ D1 で動く、講義・過去問・資料検索 LINE bot のシステム構成とコードサンプルです（2026年8月から制作し、本番環境で 100 人以上の学生が利用している構成を汎用化して 2026年12月に OSS 公開しました）。
**実データ・API キー・本番 ID・本番プロンプト・防御ルール詳細は含んでいません。**

## 全体構造

```
features/     利用者から見える機能ごとのコード
  care/       規約・同意・公開前チェック
  chat/       会話の振り分け・AI 検索係・LINE カード・/ai 整形
  courses/    講義データ・シラバス・修得率・Web 講義ページ
  exams/      過去問・AI 解答・重複・Web 過去問/解答ページ
  peers/      足あと・同じ学科/クラスの共有範囲
  person/     個人メモリ・時間割・自己紹介・メモ
  requests/   要望・削除申請・評価投稿
  study/      教材・段階ヒント
platform/     外部サービスとの接続だけを集めた層
  d1/         Cloudflare D1（logs 分割・差分バッチ保存・キャッシュ）
  llm/        Gemini / OpenAI 互換 API の呼び出し・鍵読込・切替
shared/       共通ユーティリティ（paths / hash / deadline / text-match）
worker/       Cloudflare Workers の入口（front.mjs / index.mjs）とビルド道具
build/        ビルド時のファイル選定・外部パス定義
migrations/   D1 スキーマ移行 SQL
prompts/      AI 指示文のサンプル（.example）
data/         データの置き場所と最小サンプル
assets/       Web ページ用 CSS / JS（外部ライブラリ・独自ロゴは未同梱）
```

## 公開版でスタブ／サンプル化している箇所

- `worker/file-guard.mjs`・`worker/people.mjs`：大量取得対策・アクセス集計の公開用スタブ（独自ポリシーを実装して使用）
- `worker/wiki-logo.mjs`：1×1 透過 PNG プレースホルダー
- `features/exams/exam-meta-ai.mjs`・`features/exams/archive-totals.mjs`・`features/courses/curated-briefs.mjs`・`features/chat/topics.mjs`：空／最小サンプルスタブ
- `prompts/`・各モジュールのシステムプロンプト・`features/care/consent.mjs` の規約文：短いサンプル文

## なぜ Worker を 2 つに分けているか

1. **`worker/front.mjs`**（`worker/front.toml`）：超軽量な受付 Worker。LINE Webhook を受けたら即 `200` を返し、裏で Service Binding（`env.BOT`）経由で本体を起こします。
2. **`worker/index.mjs`**（`worker/wrangler.toml`）：本体 Worker。初回起動（コールドスタート）に数秒かかっても LINE がタイムアウトしません。

## セットアップ（サンプルから動かすとき）

1. `npm install` で依存パッケージを入れる。
2. `worker/front.toml.example` → `worker/front.toml`、`worker/wrangler.toml.example` → `worker/wrangler.toml` にコピーして、D1/KV の ID・ドメインを書き換える。
3. `worker/.dev.vars.example` → `worker/.dev.vars` にコピーしてローカル用の鍵を入れる（本番は `wrangler secret put`）。
4. `prompts/line-response-rules.md.example` → `prompts/line-response-rules.md` にコピーする。
5. `data/sources.json.example` → `data/sources.json` にコピーし、自分のデータを `data/` に配置する（未配置の場合は `data/courses/sample-course.json` で最小起動します）。
6. D1 スキーマを `worker/schema.sql`（既存 `logs` から移行する場合は `migrations/0001-split-logs.sql`）で作成する。
7. `npm run build` で Worker バンドル（`dist/worker.mjs` 等）を生成し、`npm run preview` または `npm run deploy` で起動する。

## コントリビュート・ライセンス

- バグ報告・改善提案・Pull Request は歓迎です（実データ・個人情報・API キー等は含めないようお願いします）。
- License: [MIT](./LICENSE)
