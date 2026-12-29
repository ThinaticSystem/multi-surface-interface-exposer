/**
 * 済んだが、済むと成り立つことが成り立っていない操作（最後の要素の ensured: false）を、面が「成り立った」と伝えないことの仕様。
 * 実行の途中に、外から、ensures と合わない値が届く小さな定義を使う。dom の要件の木と、cli・rest・webmcp を、それぞれ確かめる。
 */
import { afterEach, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { z } from 'zod'
import { app, operation, present, state } from '../core/index.js'
import { entity, fields, id, ref } from '../schema/zod.js'
import { runCli } from './arranged.fixture.js'
import { cli } from './cli.js'
import { requirementsOf } from './dom.requirement.js'
import { rest } from './rest.js'
import { webmcp } from './webmcp.js'

const person = { kind: /** @type {const} */ ('person'), client: null, identity: 'me' }

/** @typedef {{ stays: boolean, tell: ((change?: unknown) => void) | null }} World 外の世界。stays が真なら、点ける操作の途中に、点いていないと届く */

/**
 * 灯り。点けるは、実行の途中に、点いたか（stays が偽）・点いていないか（真）が、外から届く。
 * @param {World} world
 */
const lampsOf = (world) => app('lamps', () => {
  const lamp = entity('lamp', fields({ id: id('灯りID') }))
  const lit = entity(lamp, fields({ id: id('灯りID'), on: z.boolean().meta({ title: '点いている' }) }))
  const lamps = state('lamps', z.array(lamp), { read: () => [{ id: 'l1' }] })
  const litState = state('lit', lit, {
    input: fields({ lamp: ref(lamp, '灯り') }),
    read: async ({ lamp: pointed }) => ({ id: pointed.id, on: false }),
    watch: (_input, tell) => {
      world.tell = tell
      return () => {}
    },
  })
  const tellNow = () => { world.tell?.({ value: { id: 'l1', on: !world.stays } }) }
  const unlit = () => fields({ lamp: ref(lit, '灯り', z.object({ on: z.literal(false) })) })
  const ensures = { lamp: z.object({ on: z.literal(true) }) }
  const turnOn = operation('turnOn', { input: unlit(), changes: [litState], ensures, run: tellNow })
  const report = operation('report', {
    input: unlit(),
    changes: [litState],
    yields: z.string(),
    ensures,
    run: () => {
      tellNow()
      return '報告'
    },
  })
  const blink = operation('blink', { changes: [], run: () => {} })
  present(lamps, { name: '灯り' })
  present(litState, { name: '点いているか' })
  present(turnOn, { name: '点ける', done: '点けました' })
  present(report, { name: '点けて知らせる', done: '知らせました' })
  present(blink, { name: '瞬く' })
})(undefined)

/**
 * 灯り l1 の様子を見ているセッションを置く（外から届く変化を受ける口が、始まる）。
 * @param {World} world
 */
async function watched(world) {
  const definition = lampsOf(world)
  const session = definition.connect(person)
  session.subscribe(() => {})
  await session.load('lit', { lamp: 'l1' })
  return { definition, session }
}

/**
 * @param {import('../core/app.js').Session} session
 * @param {Map<string, import('./dom.requirement.js').FormState>} forms
 * @param {string} name 操作の名前
 * @returns {import('./dom.requirement.js').FormRequirement}
 */
function formOf(session, forms, name) {
  const surface = requirementsOf({ ...session, appName: 'lamps', views: session.describe(), zones: session.arrange(), forms, isOpen: () => true })
  /** @type {import('./dom.requirement.js').FormRequirement[]} */
  const found = []
  /** @param {unknown} node */
  const walk = (node) => {
    if (typeof node !== 'object' || node === null) return
    const facts = /** @type {{ type?: unknown, atom?: unknown }} */ (node)
    if (facts.type === 'form' && facts.atom === name) found.push(/** @type {import('./dom.requirement.js').FormRequirement} */ (node))
    else Object.values(node).forEach(walk)
  }
  walk(surface)
  assert.ok(found.length > 0, `${name} のフォームが無い`)
  return found[0]
}

/** @param {World} world @param {string} name @returns {Promise<import('./dom.requirement.js').FormRequirement>} 実行し終えたあとの、フォームの要件 */
async function formAfter(world, name) {
  const { session } = await watched(world)
  const { key } = formOf(session, new Map(), name)
  /** @type {import('../core/app.js').Element | null} */
  let element = null
  for await (const found of session.invoke(name, { lamp: 'l1' })) element = found
  return formOf(session, new Map([[key, { busy: false, element, issues: [], downloadUrl: null }]]), name)
}

/** @type {import('./rest.js').RestAdapter[]} */
const servers = []
afterEach(async () => { await Promise.all(servers.splice(0).map((server) => server.close())) })

/** @param {World} world @returns {Promise<string>} 灯りを見ているセッションがある所で、待ち受けた URL */
async function serve(world) {
  const { definition } = await watched(world)
  const server = rest()
  servers.push(server)
  await server.mount(definition)
  return /** @type {string} */ (server.url())
}

/** @param {string} url @param {string} name @param {Record<string, string>} [headers] */
const post = async (url, name, headers = {}) => {
  const response = await fetch(`${url}/operations/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(name === 'blink' ? {} : { lamp: 'l1' }) })
  return { status: response.status, text: await response.text() }
}

/**
 * @param {import('node:test').TestContext} t
 * @param {World} world
 */
async function tools(t, world) {
  const { definition } = await watched(world)
  /** @type {import('./webmcp.js').Tool[]} */
  const registered = []
  const adapter = webmcp({ modelContext: { registerTool: async (tool) => { registered.push(tool) } } })
  await adapter.mount(definition, {})
  t.after(adapter.close)
  return (/** @type {string} */ name) => {
    const found = registered.find((candidate) => candidate.name === name)
    assert.ok(found, `${name} が登録されていない`)
    return found
  }
}

describe('済んだが成り立っていない操作を、面は、成り立ったと伝えない', () => {
  describe('dom の要件の木', () => {
    test('値を返さない操作は、済んだ印（result）も、知らせる文（done）も持たず、ensured: false を持つ', async () => {
      const form = await formAfter({ stays: true, tell: null }, 'turnOn')

      assert.deepEqual([form.busy, form.result, form.failure, form.ensured, Object.hasOwn(form, 'done')], [false, null, null, false, false])
    })

    test('値を返す操作は、値を出すが、知らせる文は持たない', async () => {
      const form = await formAfter({ stays: true, tell: null }, 'report')

      assert.deepEqual([form.result?.show, form.ensured, Object.hasOwn(form, 'done')], ['value', false, false])
    })

    test('届いた値が合えば、前と同じ（済んだ印と、知らせる文を持ち、ensured の鍵は無い）', async () => {
      const form = await formAfter({ stays: false, tell: null }, 'turnOn')

      assert.deepEqual([form.result?.show, form.done, Object.hasOwn(form, 'ensured')], ['done', '点けました', false])
    })
  })

  describe('cli', () => {
    const commands = 'lamps\nlit --lamp l1\nturn-on --lamp l1\n'

    test('「完了しました」を出さず、成り立っていないことを標準エラーへ出して、失敗のコードで終わる', async () => {
      const result = await runCli(cli, lampsOf({ stays: true, tell: null }), ['--interactive'], { stdin: commands })

      assert.equal(result.stdout.includes('完了しました'), false)
      assert.equal(result.stderr, '成り立っていません: 実行は終わりましたが、済むと成り立つはずのことが、成り立っていません\n')
      assert.equal(result.exitCode, 1)
    })

    test('届いた値が合えば、前と同じ（完了しました）', async () => {
      const result = await runCli(cli, lampsOf({ stays: false, tell: null }), ['--interactive'], { stdin: commands })

      assert.equal(result.stdout.includes('完了しました'), true)
      assert.deepEqual([result.stderr, result.exitCode], ['', 0])
    })
  })

  describe('rest', () => {
    test('成り立っていなければ 202（値の無い操作は本文も無い。値を返す操作は、値を返す）', async () => {
      const url = await serve({ stays: true, tell: null })

      assert.deepEqual(await post(url, 'turnOn'), { status: 202, text: '' })
      assert.deepEqual(await post(url, 'report'), { status: 202, text: '"報告"' })
    })

    test('途中の要素も返す形（NDJSON）は、202 で、最後の要素が ensured: false', async () => {
      const url = await serve({ stays: true, tell: null })

      const response = await post(url, 'turnOn', { accept: 'application/x-ndjson' })

      assert.equal(response.status, 202)
      assert.deepEqual(JSON.parse(response.text.trim()), { last: true, value: null, ensured: false })
    })

    test('届いた値が合えば、前と同じ（204）', async () => {
      const url = await serve({ stays: false, tell: null })

      assert.deepEqual(await post(url, 'turnOn'), { status: 204, text: '' })
    })

    test('OpenAPI は、済むと成り立つことを書いた操作にだけ、202 の応答を持つ', async () => {
      const url = await serve({ stays: true, tell: null })

      const document = await (await fetch(`${url}/openapi.json`)).json()

      assert.deepEqual(['turnOn', 'report', 'blink'].map((name) => Object.hasOwn(document.paths[`/operations/${name}`].post.responses, '202')), [true, true, false])
    })
  })

  describe('webmcp', () => {
    test('結果に ensured: false を添える。結果のスキーマが ensured を持つのは、済むと成り立つことを書いた操作だけ', async (t) => {
      const tool = await tools(t, { stays: true, tell: null })

      assert.deepEqual(await tool('lamps_turnOn').execute({ lamp: 'l1' }), { ok: true, value: null, ensured: false })
      const properties = (/** @type {string} */ name) => /** @type {{ properties: Record<string, unknown> }} */ (tool(name).outputSchema).properties
      assert.deepEqual([Object.hasOwn(properties('lamps_turnOn'), 'ensured'), Object.hasOwn(properties('lamps_blink'), 'ensured')], [true, false])
    })

    test('届いた値が合えば、前と同じ（ensured の鍵は無い）', async (t) => {
      const tool = await tools(t, { stays: false, tell: null })

      assert.deepEqual(await tool('lamps_turnOn').execute({ lamp: 'l1' }), { ok: true, value: null })
    })
  })
})
