# tsukibito

芸人に付くマネージャーのように動く、自分専用のエージェントアプリです。自分のPCで起動し、ブラウザで使います。

今できること:

- モデルを選んで会話する。会話はPCの中に保存され、URLを開き直すと続きから話せる
- 専門家を何人でも持ち、tsukibitoに振り分けてもらうか、直接話す。専門家は知識と手順を自分のフォルダーに書きためる
- 過去の会話と依頼を一覧から開き、本文で検索する
- 画像、PDF、文章のファイルを添付する。ボタンのほか、ドラッグと貼り付けでも渡せる。ExcelやWordのファイルにはまだ対応していない
- MCPサーバーをつないで、社内外のツールを使う。実行する前に確認が出る
- 公開されているWebページを開いて、最新の情報を調べる。開く前に毎回確認が出る。社内のページは開けない

## 始め方

Node.js 22.18以上が必要です。

```sh
npm install
npm run login   # GitHub Copilotを使う場合だけ
npm start
```

起動したら <http://localhost:4321> を開きます。

## モデルの供給元

GitHub CopilotとAzure OpenAIを使えます。両方を用意すると、会話ごとに、または会話の途中でも切り替えられます。

- **GitHub Copilot**: `npm run login` でログインすると、契約で使えるモデルが並びます。GitHub Copilotの利用枠を使います。
- **Azure OpenAI**: 下の設定を書くと並びます。GitHubへのログインは不要で、GitHub Copilotの利用枠も使いません。

## 専門家

同じ種類の仕事を任せる相手です。1人が1つのフォルダーで、中身は普通のMarkdownです。

```
experts/
  stock/
    EXPERT.md               紹介と設定
    knowledge/index.md      知識の索引。専門家は仕事の前に必ず読む
    knowledge/apple.md      確かめた事実。1つの物に1ファイル
    skills/count/SKILL.md   手順。どんなときに使うかと、進め方
```

`EXPERT.md` の例です。

```markdown
---
name: 在庫担当
description: 倉庫の在庫と、数が合わないときの調査
folders: [~/work/stock-batch]
mcpServers: [files]
---

倉庫は東と西の2つ。月末の数は翌月2日に確定する。
```

| 項目 | 意味 | 省略すると |
| --- | --- | --- |
| `name` | 画面に出す名前 | 省略できない |
| `description` | 任せる仕事。tsukibitoはこれを読んで振り分ける | 省略できない |
| `folders` | 読んでよいフォルダー。コードや結果ファイルの場所など | 自分のフォルダーだけ |
| `mcpServers` | 使うMCPサーバー | つないであるものすべて |
| `model` | 使うモデル。例: `azure/gpt-5` | 頼んだ会話と同じ |

**作り方**は3つあります。

- 「専門家を作る」を押して、任せたい仕事を話す。tsukibitoが下書きを見せ、許可すると保存される
- 新しい種類の仕事が片付いたあとに、tsukibitoの提案を受けて残す
- フォルダーを自分で書く。起動し直さなくても一覧に出る

**頼み方**は2つです。tsukibitoに話すと合う専門家に任せてくれます。専門家の名前を開くと直接頼めます。どちらも依頼1件が1つの会話になり、題名、状態、日付、結論が専門家ごとの一覧に並びます。

専門家が書き込めるのは自分の `knowledge/` と `skills/` だけで、書く前に確認が出ます。

業務の知識を置くときは、`expertsDirectory` で会社のリポジトリなど、置いてよい場所を指してください。

## 設定

`~/.tsukibito/config.json` に書きます。変えたら起動し直してください。すべて省略できます。

```json
{
  "instructions": "敬語は使わず、短く答えて。",
  "azure": {
    "baseUrl": "https://<リソース名>.openai.azure.com",
    "models": [{ "id": "gpt-5", "deployment": "<デプロイ名>" }]
  }
}
```

| 項目 | 意味 | 既定の値 |
| --- | --- | --- |
| `instructions` | 毎回の会話に効かせたい口調や前提 | なし |
| `defaultModel` | 新しい会話で最初に選ぶモデル。例: `azure/gpt-5`、`auto` | Azure OpenAI、GitHub Copilotの順 |
| `expertsDirectory` | 専門家のフォルダーを並べる場所。下を参照 | `~/.tsukibito/experts` |
| `mcpServers` | つなぐMCPサーバー。下を参照 | なし |
| `port` | 使うポート | `4321` |
| `copilot.host` | GitHubのアドレス | `https://github.com` |
| `azure.baseUrl` | Azure OpenAIのエンドポイント | なし |
| `azure.models` | モデルの名前(`id`)とデプロイ名(`deployment`) | なし |
| `azure.wireApi` | `responses` または `completions` | `responses` |
| `azure.apiVersion` | APIのバージョン | v1 API |
| `azure.apiKeyEnv` | APIキーを入れる環境変数の名前 | `AZURE_OPENAI_API_KEY` |

APIキーは設定ファイルではなく環境変数に入れます。`.env.example` を `.env` にコピーして書くこともできます。

### MCPサーバー

VS Codeの `mcp.json` の `servers` と同じ形で、`mcpServers` に書きます。

```json
{
  "mcpServers": {
    "files": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/me/Documents"]
    },
    "example": {
      "type": "http",
      "url": "https://mcp.example.com/mcp",
      "headers": { "Authorization": "Bearer ${env:EXAMPLE_TOKEN}" }
    }
  }
}
```

トークンなどは `${env:名前}` と書くと、環境変数や `.env` の値に置き換わります。ブラウザでのログイン(OAuth)が必要なサーバーにはまだ対応していません。

### 保存場所

設定、ログイン情報の一部、会話の履歴、依頼の記録は `~/.tsukibito` にまとまっています。環境変数 `TSUKIBITO_HOME` で別のフォルダーを指すと、アカウントや設定ごと切り替わります。

## 開発

```sh
npm run dev:server   # サーバー。変更すると起動し直す
npm run dev:web      # 画面。http://localhost:5173 を開く
npm run typecheck
npm test             # 本物のSDKと、偽のAzure OpenAIで確かめる。外部には接続しない
```

- `server/`: Copilot SDKを動かし、画面にAPIを出す
- `web/`: チャット画面
- `shared/`: 両方で使う会話の状態
