import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hush, resumeVoice, sayEvent, suspendVoice, turnVoice } from '../src/voice.ts'

// Поддельный AudioContext. allow: разрешает ли система звук прямо сейчас
class FakeContext {
  static last: FakeContext
  state = 'suspended'
  currentTime = 0
  destination = {}
  allow = true
  resumes = 0
  started = 0
  onstatechange = () => {}
  constructor() { FakeContext.last = this }
  set(state: string) {
    if (this.state === state) return
    this.state = state
    this.onstatechange()
  }
  async resume() {
    this.resumes++
    if (this.allow) this.set('running')
  }
  async suspend() { this.set('suspended') }
  async decodeAudioData() { return { duration: 0.5 } }
  createBufferSource() {
    const start = () => { this.started++ }
    return { buffer: null, connect() {}, start, stop() {} }
  }
}
Object.assign(globalThis, { AudioContext: FakeContext })
globalThis.fetch = (async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })) as unknown as typeof fetch

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('звонок, блокировка, возврат: звук оживает сам, вечного цикла нет', async () => {
  turnVoice('ru')
  await sleep(20)
  const ctx = FakeContext.last
  assert.equal(ctx.state, 'running')

  // Звонок: пока идёт, звука не дают. Кончился: 'suspended', просим и получаем
  ctx.allow = false
  ctx.set('interrupted')
  await sleep(5)
  assert.equal(ctx.state, 'interrupted')
  ctx.allow = true
  ctx.set('suspended')
  await sleep(5)
  assert.equal(ctx.state, 'running')

  // Во время следующего звонка экран заблокировали и открыли: возврат на вкладку это новый счёт попыток
  ctx.set('interrupted')
  suspendVoice()
  resumeVoice()
  await sleep(5)
  assert.equal(ctx.state, 'running')
  ctx.set('interrupted') // конец того же звонка, меньше секунды спустя
  await sleep(5)
  assert.equal(ctx.state, 'running')

  // Система глушит сразу после каждого ответа: останавливаемся
  const before = ctx.resumes
  for (let i = 0; i < 20; i++) {
    ctx.set('interrupted')
    await sleep(1)
  }
  assert.ok(ctx.resumes - before <= 2, `${ctx.resumes - before} просьб`)

  // Нажатие «Продолжить» возвращает звук и фразы
  resumeVoice()
  await sleep(5)
  sayEvent('resume')
  assert.equal(ctx.started, 1)

  // Ушли с экрана: сами не просим
  suspendVoice()
  const asked = ctx.resumes
  ctx.set('interrupted')
  await sleep(5)
  assert.equal(ctx.resumes, asked)
  hush()
})
