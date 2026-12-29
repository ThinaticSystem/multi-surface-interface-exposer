/**
 * 操作の実行の途中に、外から届いた値と、済むと成り立つこと（ensures）・操作の結果（yields）の仕様。
 * 届いた値のほうが新しいので、ensures でも結果でも、上書きしない（読み込みの答えが、後から届いた値を上書きしないのと、同じ）。
 * 届いた値が ensures と合わないときは、最後の要素に ensured: false を付ける（面は、成り立ったと伝えない）。
 * 合図だけ（tell()）が届いたときは、ensures の値は書くが、古くなった印は残す。
 */
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { z } from 'zod'
import { app, operation, present, state } from './index.js'
import { entity, fields, id, ref } from '../schema/zod.js'

const alpha = { kind: /** @type {const} */ ('person'), client: null, identity: 'alpha' }

/** 待っている Promise と、then の続きを、進める */
const settle = () => new Promise((resolve) => { setTimeout(resolve, 0) })

/**
 * @typedef {object} World 外の世界
 * @property {Map<string, (change?: unknown) => void>} tells 受ける口。鍵は、状態の名前と、ものの id
 * @property {(() => void)[]} gates 開くと、待っている操作が、先へ進む
 */

/** @returns {World} */
const worldOf = () => ({ tells: new Map(), gates: [] })

/**
 * 灯り。点いているか（lit）と、色（tone）は、ものごとに外から読み、外の変化を受ける。旗（flags）は、形を分けて読む状態を持たない一覧。
 * 外の世界は、操作では変わらない（テストが、知らせる値を決める）。
 * @param {World} world
 */
const lampsOf = (world) => app('lamps', () => {
  const lamp = entity('lamp', fields({ id: id('灯りID') }))
  const lit = entity(lamp, fields({ id: id('灯りID'), on: z.boolean().meta({ title: '点いている' }) }))
  const tone = entity(lamp, fields({ id: id('灯りID'), color: z.string().meta({ title: '色' }), level: z.number().meta({ title: '明るさ' }) }))
  const flag = entity('flag', fields({ id: id('旗ID'), up: z.boolean().meta({ title: '上がっている' }) }))
  /** @param {string} key @returns {(input: unknown, tell: (change?: unknown) => void) => () => void} */
  const listening = (key) => (input, tell) => {
    const found = /** @type {{ lamp?: { id: string } }} */ (input).lamp
    world.tells.set(found === undefined ? key : `${key} ${found.id}`, tell)
    return () => {}
  }
  const lamps = state('lamps', z.array(lamp), { read: () => [{ id: 'l1' }, { id: 'l2' }] })
  const litState = state('lit', lit, {
    input: fields({ lamp: ref(lamp, '灯り') }),
    read: async ({ lamp: pointed }) => ({ id: pointed.id, on: false }),
    watch: listening('lit'),
  })
  const toneState = state('tone', tone, {
    input: fields({ lamp: ref(lamp, '灯り') }),
    read: async ({ lamp: pointed }) => ({ id: pointed.id, color: 'white', level: 1 }),
    watch: listening('tone'),
  })
  const flags = state('flags', z.array(flag), { read: async () => [{ id: 'f1', up: false }], watch: listening('flags') })
  const gate = () => /** @type {Promise<void>} */ (new Promise((resolve) => { world.gates.push(resolve) }))
  const unlit = () => ref(lit, '灯り', z.object({ on: z.literal(false) }))
  const turnedOn = z.object({ on: z.literal(true) })
  const turnOn = operation('turnOn', { input: fields({ lamp: unlit() }), changes: [litState], ensures: { lamp: turnedOn }, run: gate })
  const turnOnBoth = operation('turnOnBoth', {
    input: fields({ first: unlit(), second: unlit() }),
    changes: [litState],
    ensures: { first: turnedOn, second: turnedOn },
    run: gate,
  })
  const turnOff = operation('turnOff', {
    input: fields({ lamp: ref(lit, '灯り', z.object({ on: z.literal(true) })) }),
    changes: [litState],
    ensures: { lamp: z.object({ on: z.literal(false) }) },
    run: gate,
  })
  // 途中と最後の結果に、点いているかの形が入る
  const warmUp = operation('warmUp', {
    input: fields({ lamp: unlit() }),
    changes: [litState],
    yields: lit,
    ensures: { lamp: turnedOn },
    run: async function* (input) {
      const pointed = /** @type {{ id: string }} */ (input.lamp)
      await gate()
      yield { id: pointed.id, on: false }
      await gate()
      return { id: pointed.id, on: true }
    },
  })
  // 一部だけが決まる（明るさは、書いていない）
  const paint = operation('paint', { input: fields({ lamp: ref(tone, '灯り') }), changes: [toneState], ensures: { lamp: z.object({ color: z.literal('red') }) }, run: gate })
  // 色の形を、changes に書いていない（済んでも、古くならない）
  const tint = operation('tint', { input: fields({ lamp: ref(tone, '灯り') }), changes: [], ensures: { lamp: z.object({ color: z.literal('red') }) }, run: gate })
  // いくつかの値のどれか
  const mix = operation('mix', { input: fields({ lamp: ref(tone, '灯り') }), changes: [toneState], ensures: { lamp: z.object({ color: z.enum(['red', 'blue']) }) }, run: gate })
  const raise = operation('raise', {
    input: fields({ flag: ref(flag, '旗', z.object({ up: z.literal(false) })) }),
    changes: [flags],
    ensures: { flag: z.object({ up: z.literal(true) }) },
    run: gate,
  })
  for (const [subject, name] of /** @type {const} */ ([
    [lamps, '灯り'], [litState, '点いているか'], [toneState, '色'], [flags, '旗'], [turnOn, '点ける'], [turnOnBoth, '2つ点ける'], [turnOff, '消す'],
    [warmUp, '温める'], [paint, '塗る'], [tint, '染める'], [mix, '混ぜる'], [raise, '揚げる'],
  ])) present(subject, { name })
})(undefined)

/**
 * 灯り l1・l2 を見ているセッション。
 * @param {World} world
 */
async function watching(world) {
  const definition = lampsOf(world)
  const session = definition.connect(alpha)
  session.subscribe(() => {})
  for (const lamp of ['l1', 'l2']) {
    await session.load('lit', { lamp })
    await session.load('tone', { lamp })
  }
  await session.load('flags')
  return { definition, session }
}

/**
 * 操作を始めて、run が待つ所まで進める。
 * @param {import('./app.js').Session} session
 * @param {string} name
 * @param {Record<string, unknown>} [input]
 */
async function begin(session, name, input = { lamp: 'l1' }) {
  /** @type {import('./app.js').Element[]} */
  const elements = []
  const done = (async () => {
    for await (const element of session.invoke(name, input)) elements.push(element)
  })()
  await settle()
  return { elements, done }
}

/** @param {World} world @param {string} key @param {unknown} [change] */
const tell = (world, key, change) => {
  const found = world.tells.get(key)
  assert.ok(found !== undefined, `${key} の受ける口が無い`)
  found(change)
}

/** 待っている操作を、1段進める */
async function open(/** @type {World} */ world) {
  const gates = world.gates.splice(0)
  for (const gate of gates) gate()
  await settle()
}

/** @param {import('./app.js').Session} session @param {string} [lamp] */
const lit = (session, lamp = 'l1') => {
  const { value, stale } = session.loaded('lit', { lamp })
  return { value, stale }
}

describe('実行の途中に届いた値と ensures', () => {
  describe('基本', () => {
    test('届いた値が ensures と合わなければ、済んでも上書きせず、最後の要素に ensured: false を付ける', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'turnOn')
      tell(world, 'lit l1', { value: { id: 'l1', on: false } })

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null, ensured: false }])
      // 届いた値が残る。古くなった印は、changes の宣言のとおり
      assert.deepEqual(lit(session), { value: { id: 'l1', on: false }, stale: true })
    })

    test('届いた値が ensures と合えば、前と同じ（新しい値として覚え、ensured は付けない）', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'turnOn')
      tell(world, 'lit l1', { value: { id: 'l1', on: true } })

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null }])
      assert.deepEqual(lit(session), { value: { id: 'l1', on: true }, stale: false })
    })

    test('合わない値のあとに、合う値が届けば、後の値で決める', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'turnOn')
      tell(world, 'lit l1', { value: { id: 'l1', on: false } })
      tell(world, 'lit l1', { value: { id: 'l1', on: true } })

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null }])
      assert.deepEqual(lit(session), { value: { id: 'l1', on: true }, stale: false })
    })

    test('実行を始める前に届いた値は、ensures が書き換える', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      tell(world, 'lit l1', { value: { id: 'l1', on: false } })
      const running = await begin(session, 'turnOn')

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null }])
      assert.deepEqual(lit(session), { value: { id: 'l1', on: true }, stale: false })
    })
  })

  describe('通常: 合図だけが届く', () => {
    test('tell() が届いたら、ensures の値は書くが、古くなった印は残す', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'turnOn')
      tell(world, 'lit l1')

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null }])
      assert.deepEqual(lit(session), { value: { id: 'l1', on: true }, stale: true })
    })
  })

  describe('通常: 複数の入力', () => {
    test('値が届いた入力の覚えだけを残し、ほかの入力には ensures を書く', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'turnOnBoth', { first: 'l1', second: 'l2' })
      tell(world, 'lit l2', { value: { id: 'l2', on: false } })

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null, ensured: false }])
      assert.deepEqual(lit(session, 'l1'), { value: { id: 'l1', on: true }, stale: false })
      assert.deepEqual(lit(session, 'l2'), { value: { id: 'l2', on: false }, stale: true })
    })
  })

  describe('通常: 操作の結果（yields）', () => {
    test('届いた値を、途中の結果でも、最後の結果でも、ensures でも上書きしない', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'warmUp')
      tell(world, 'lit l1', { value: { id: 'l1', on: true } })

      await open(world)
      assert.deepEqual(lit(session).value, { id: 'l1', on: true }, '途中の結果（点いていない）で、上書きしない')
      tell(world, 'lit l1', { value: { id: 'l1', on: false } })
      await open(world)
      await running.done

      assert.deepEqual(running.elements.map((element) => ('ensured' in element ? element.ensured : null)), [null, false])
      assert.deepEqual(lit(session), { value: { id: 'l1', on: false }, stale: true })
    })

    test('何も届かなければ、前と同じ（途中の結果も、最後の結果も、覚えに入る）', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'warmUp')

      await open(world)
      assert.deepEqual(lit(session), { value: { id: 'l1', on: false }, stale: false })
      await open(world)
      await running.done

      assert.deepEqual(lit(session), { value: { id: 'l1', on: true }, stale: false })
    })
  })

  describe('通常: 値の一部だけ、いくつかの値のどれか', () => {
    test('一部だけが決まる ensures は、合わない値が届いていたら、書き換えない', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'paint')
      tell(world, 'tone l1', { value: { id: 'l1', color: 'green', level: 5 } })

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null, ensured: false }])
      assert.deepEqual(session.loaded('tone', { lamp: 'l1' }).value, { id: 'l1', color: 'green', level: 5 })
    })

    test('いくつかの値のどれか、としか決まらない ensures は、そのどれでもない値が届いていたら、ensured: false', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'mix')
      tell(world, 'tone l1', { value: { id: 'l1', color: 'green', level: 5 } })

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null, ensured: false }])
    })

    test('どれかに合う値が届いていれば、ensured は付けない', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'mix')
      tell(world, 'tone l1', { value: { id: 'l1', color: 'blue', level: 5 } })

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null }])
    })
  })

  describe('通常: 形を分けて読む状態を持たないもの（一覧）', () => {
    test('届いた一覧の中のものが ensures と合わなければ、ensured: false', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'raise', { flag: 'f1' })
      tell(world, 'flags', { value: [{ id: 'f1', up: false }] })

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null, ensured: false }])
    })

    test('届いた一覧に、指したものが無ければ、合わないとは言わない', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const running = await begin(session, 'raise', { flag: 'f1' })
      tell(world, 'flags', { value: [] })

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null }])
    })
  })

  describe('特殊: 組になった操作と、同じ状態への操作の重なり', () => {
    test('点ける途中に、点いたと届いて、消す。先に始めた「点ける」は、ensured: false で、覚えに書かない', async () => {
      const world = worldOf()
      const { session } = await watching(world)
      const on = await begin(session, 'turnOn')
      tell(world, 'lit l1', { value: { id: 'l1', on: true } })
      const off = await begin(session, 'turnOff')
      const [onGate, offGate] = world.gates.splice(0)
      tell(world, 'lit l1', { value: { id: 'l1', on: false } })
      offGate()
      await off.done
      onGate()
      await on.done

      assert.deepEqual(off.elements, [{ last: true, value: null }])
      assert.deepEqual(on.elements, [{ last: true, value: null, ensured: false }])
      assert.deepEqual(lit(session).value, { id: 'l1', on: false })
    })
  })

  describe('特殊: ほかのセッション', () => {
    test('見ているのが、ほかのセッションでも、届いた値が勝つ。呼んだセッションは、古い ensures を、新しい値として覚えない', async () => {
      const world = worldOf()
      const { definition } = await watching(world)
      const other = definition.connect({ ...alpha, identity: 'beta' })
      await other.load('lit', { lamp: 'l1' })
      const running = await begin(other, 'turnOn')
      tell(world, 'lit l1', { value: { id: 'l1', on: false } })

      await open(world)
      await running.done

      assert.deepEqual(running.elements, [{ last: true, value: null, ensured: false }])
      assert.deepEqual(lit(other), { value: { id: 'l1', on: false }, stale: true })
    })

    test('changes に書いていない形でも、届いた値と違う、呼んだセッションの前の値は、新しい値として残さない', async () => {
      const world = worldOf()
      const { definition } = await watching(world)
      const other = definition.connect({ ...alpha, identity: 'beta' })
      await other.load('tone', { lamp: 'l1' })
      const running = await begin(other, 'tint')
      tell(world, 'tone l1', { value: { id: 'l1', color: 'green', level: 5 } })

      await open(world)
      await running.done

      const { value, stale } = other.loaded('tone', { lamp: 'l1' })
      assert.deepEqual({ value, stale }, { value: { id: 'l1', color: 'white', level: 1 }, stale: true })
    })
  })
})
