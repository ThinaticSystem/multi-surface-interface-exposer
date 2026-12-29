/**
 * 使う側のパッケージが、この土台で自分のページを開けることを確かめる。
 * 読み込みは、公開している入口（package.json の exports）の名前で行う。
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openPage } from 'multi-surface-interface-exposer/test-browser/harness.js'

/**
 * @param {import('node:test').TestContext} t
 * @param {string} heading
 * @returns {string} shared.js だけを持つ、ページの置き場。テストの終わりに消す
 */
function directoryWithPage(t, heading) {
  const directory = mkdtempSync(join(tmpdir(), 'msie-harness-pages-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  writeFileSync(join(directory, 'shared.js'), `
globalThis.started = new Promise((resolve) => {
  addEventListener('DOMContentLoaded', () => {
    const surface = document.createElement('msie-surface')
    surface.updateComplete = Promise.resolve()
    surface.attachShadow({ mode: 'open' }).innerHTML = '<h1>${heading}</h1>'
    document.body.append(surface)
    resolve()
  })
})
`)
  return directory
}

describe('使う側のページを開く', () => {
  test('pageDirectory を渡すと、そこの同じ題のページを、置き場ごとに束ねて開く', async (t) => {
    for (const heading of ['1つめの置き場', '2つめの置き場']) {
      const { page } = await openPage(t, 'shared', { pageDirectory: directoryWithPage(t, heading) })

      assert.equal(await page.getByRole('heading').innerText(), heading)
    }
  })
})
