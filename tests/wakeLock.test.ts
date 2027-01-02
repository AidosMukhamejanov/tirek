import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { keepAwake } from '../src/useWakeLock.ts'

// Поддельная страница. answer: что ответит браузер на просьбу не гасить экран
function page(t: TestContext, answer: () => string | void | Promise<void> = () => {}) {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const locks: { released: boolean; release: () => Promise<void> }[] = []
  let calls = 0
  const wakeLock = {
    async request() {
      calls++
      const error = await answer()
      if (typeof error === 'string') throw Object.assign(new Error(error), { name: error })
      const lock = { released: false, async release() { this.released = true } }
      locks.push(lock)
      return lock
    },
  }
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true })
  Object.defineProperty(navigator, 'wakeLock', { value: wakeLock, configurable: true })
  const settle = () => new Promise(setImmediate)
  return {
    doc, locks, settle,
    calls: () => calls,
    held: () => locks.filter((l) => !l.released).length,
    show: async (visibilityState: string) => {
      doc.visibilityState = visibilityState
      if (visibilityState === 'hidden') for (const l of locks) l.released = true // так велит стандарт
      doc.dispatchEvent(new Event('visibilitychange'))
      await settle()
    },
    wait: async (ms: number) => {
      t.mock.timers.tick(ms)
      await settle()
    },
  }
}

test('Wake Lock: свернули и вернулись, блокировка снова есть и она одна', async (t) => {
  const p = page(t)
  const stop = keepAwake()
  await p.settle()
  await p.show('hidden')
  assert.equal(p.held(), 0)
  await p.show('visible')
  await p.show('visible') // iOS может прислать событие дважды
  assert.deepEqual([p.held(), p.calls()], [1, 2])
  stop()
  assert.equal(p.held(), 0)
})

test('Wake Lock: система сняла блокировку на открытой вкладке, просим снова', async (t) => {
  const p = page(t)
  const stop = keepAwake()
  await p.settle()
  p.locks[0].released = true
  await p.wait(15_000)
  assert.equal(p.held(), 1)
  stop()
})

test('Wake Lock: отказ в энергосбережении. Нажатие или 15 секунд, и пробуем ещё', async (t) => {
  let low = true
  const p = page(t, () => (low ? 'NotAllowedError' : undefined))
  const stop = keepAwake()
  await p.settle()
  await p.wait(15_000)
  assert.deepEqual([p.held(), p.calls()], [0, 2])
  low = false
  p.doc.dispatchEvent(new Event('click'))
  await p.settle()
  assert.equal(p.held(), 1)
  stop()
})

test('Wake Lock: ушли с экрана раньше ответа, ничего не держим и не просим', async (t) => {
  let give = () => {}
  const p = page(t, () => new Promise<void>((resolve) => { give = resolve }))
  keepAwake()()
  give()
  await p.settle()
  await p.wait(60_000)
  p.doc.dispatchEvent(new Event('click'))
  await p.show('visible')
  assert.deepEqual([p.held(), p.calls()], [0, 1])
})

test('Wake Lock: старый браузер без него не падает', async (t) => {
  const p = page(t)
  Object.defineProperty(navigator, 'wakeLock', { value: undefined, configurable: true })
  const stop = keepAwake()
  await p.wait(30_000)
  stop()
})
