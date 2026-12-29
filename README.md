# multi-surface-interface-exposer

アプリの操作と状態を1回だけ宣言し、画面（DOM）、コマンドライン、REST、WebMCP から同じ定義として使うためのライブラリです。略して MSIE と呼びます。

## 入れ方

npm にはまだ登録していません。Git から、`msie` という別名で入れます。

```sh
# npm 12
npm install --allow-git=all "msie@git+https://github.com/ThinaticSystem/multi-surface-interface-exposer.git" zod
```

pnpm は 12.30.1 以上が要ります（このリポジトリは SHA-256 形式です）。入れるときに型を作るので、`pnpm-workspace.yaml` の `allowBuilds` で許可します。

```yaml
allowBuilds:
  "multi-surface-interface-exposer@git+https://github.com/ThinaticSystem/multi-surface-interface-exposer.git#<コミットの全桁>": true
```

```sh
pnpm add "msie@git+https://github.com/ThinaticSystem/multi-surface-interface-exposer.git#<コミットの全桁>" zod
```

`zod`・`valibot`・`arktype` は、使う検証ライブラリだけを入れます。
入口は `msie`・`msie/core/…`・`msie/schema/…`・`msie/adapter/…` の4つです。

ほかに、ブラウザーの試験の土台を `msie/test-browser/harness.js` から読めます。使うには、`playwright-core` と `esbuild` も入れます。自分のページは、置き場を `openPage` の `pageDirectory` に渡して開きます。

```js
import { join } from 'node:path'
import { openPage } from 'msie/test-browser/harness.js'

const pageDirectory = join(import.meta.dirname, 'page')
// page/counter.js を束ねて開く
const { page } = await openPage(t, 'counter', { pageDirectory })
```

ページのスクリプトは、描く要素 `msie-surface` を置き終えたら解決する約束を `globalThis.started` に入れます。

## 使い方

```js
import { z } from 'zod'
import { app, operation, present, start, state } from 'msie'
import { dom } from 'msie/adapter/dom.js'

const counter = app('counter', () => {
  let count = 0
  const current = state('count', z.number(), { read: () => count })
  const increment = operation('increment', { changes: [current], run: () => { count += 1 } })
  present(current, { name: '回数' })
  present(increment, { name: '増やす' })
})

void start(counter(undefined), {}, { embedded: [dom()] })
```

同じ定義を `msie/adapter/cli.js`・`msie/adapter/rest.js`・`msie/adapter/webmcp.js` にも渡せます。動く例は、このリポジトリの `app/` にあります。

## 操作の実行の途中に届いた値

操作に `ensures`（済むと成り立つこと）を書くと、コアは、最後の結果が出たあと、その値を覚えます。実行の途中に、外から値が届いたとき（状態の `watch` の `tell({ value })`）は、届いた値のほうが新しいので、`ensures` でも、操作の結果でも、上書きしません。`tell()`（古くなった、の合図だけ）が届いたときは、`ensures` の値を覚えて、古くなった印は残します。

届いた値が `ensures` と合わなければ、操作は失敗にはならず、最後の要素に `ensured: false` が付きます。どの面も「成り立った」とは伝えません。

| 面 | `ensured: false` のとき |
| --- | --- |
| dom | 済んだ印を出さず、済んだことを知らせる文（`done`）を持たない。フォームの要件が `ensured: false` を持つ |
| cli | 「完了しました」を出さず、標準エラーに理由を出して、終了コード 1 |
| rest | 200・204 の代わりに 202。NDJSON の最後の行に `ensured: false` |
| webmcp | 結果に `ensured: false` |

値を知らせるときは、その時点の値にします。まだ変わる前の値を実行の途中に知らせると、操作が成り立っても、そうとは伝えられません。

自分で見た目の部品を作るときは、`result` も `failure` も無く `busy` でもないフォームの要件を、実行の途中とは扱わないでください。

## 試験

```sh
npm install
npx playwright-core install chromium
npm test
```

ブラウザーを使う試験は Chromium が要ります。別の場所の Chromium は、環境変数 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` で指定します。

`playwright-core install` は、Node 24.16 以降と 26 では展開の途中で止まります。Node 24.15.0 で流してください。

字体も決めて流します。日本語は WenQuanYi Zen Hei、欧文は DejaVu です。ほかの字体（Noto Sans CJK など）では、行末の空白が数 px はみ出したと判定されて、配置を確かめる試験が落ちることがあります。Ubuntu では次のとおりです。

```sh
sudo apt-get install -y fonts-wqy-zenhei fonts-dejavu-core
FONTCONFIG_FILE="$PWD/.github/fonts.conf" npm test
```

GitHub Actions（`.github/workflows/test.yml`）は、push と pull request のたびに、同じ手順を流します。

## ライセンス

MIT
