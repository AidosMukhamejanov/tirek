import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createCamera, createRescue } from '../src/cv/camera.ts'

// Поддельный телефон: getUserMedia, трек и <video>. Время своё, один шаг 50 мс
type Track = { readyState: string; muted: boolean; stop: () => void }
let close = () => {}
afterEach(() => close())

function phone(open: (n: number, constraints: MediaStreamConstraints) => string | void | Promise<unknown> = () => {}) {
  const tracks: Track[] = []
  const errors: string[] = []
  const listeners = new Set<() => void>()
  let calls = 0
  const video = {
    srcObject: null as { getVideoTracks: () => Track[] } | null,
    paused: false,
    plays: 0,
    readyState: 4,
    videoWidth: 640,
    currentTime: 0,
    async play() { this.plays++ },
  }
  const mediaDevices = {
    addEventListener: (_: string, f: () => void) => listeners.add(f),
    removeEventListener: (_: string, f: () => void) => listeners.delete(f),
    async getUserMedia(constraints: MediaStreamConstraints) {
      const error = await open(++calls, constraints)
      if (typeof error === 'string') throw Object.assign(new Error(error), { name: error })
      const track: Track = { readyState: 'live', muted: false, stop() { this.readyState = 'ended' } }
      tracks.push(track)
      return { getTracks: () => [track], getVideoTracks: () => [track] }
    },
  }
  Object.defineProperty(navigator, 'mediaDevices', { value: mediaDevices, configurable: true })
  const camera = createCamera(video as unknown as HTMLVideoElement, (e) => errors.push(e))
  close = camera.close
  let time = 1000
  let seen = { picture: false, stalled: false }
  let label = 0
  const at = { frames: true } // false: кадры не идут
  return {
    camera, video, tracks, errors, listeners, at,
    calls: () => calls,
    seen: () => seen,
    label: () => label,
    live: () => tracks.filter((t) => t.readyState === 'live').length,
    away: (ms: number) => { time += ms }, // вкладка скрыта: requestAnimationFrame стоит
    async run(ms: number) {
      for (const end = time + ms; time < end; ) {
        time += 50
        const track = video.srcObject?.getVideoTracks()[0]
        if (at.frames && track?.readyState === 'live' && !track.muted) video.currentTime = time
        const { frame, ...rest } = camera.watch(time)
        label = frame
        seen = rest
        await new Promise(setImmediate)
      }
    },
  }
}

test('трек завершён посреди работы: камера открывается сама, пациенту ничего не показываем', async () => {
  const p = phone()
  await p.run(3000)
  p.tracks[0].readyState = 'ended'
  await p.run(1000)
  assert.deepEqual([p.calls(), p.live(), p.seen(), p.errors], [2, 1, { picture: true, stalled: false }, []])
})

test('свернули надолго, трек завершён: в скрытой вкладке камеру не просим, на возврате открываем', async () => {
  const p = phone()
  await p.run(3000)
  p.tracks[0].readyState = 'ended'
  p.away(600_000)
  assert.equal(p.calls(), 1)
  await p.run(500)
  assert.deepEqual([p.calls(), p.seen().picture], [2, true])
})

test('iOS: звонок заглушил трек, вернулся сам: второго запроса нет', async () => {
  const p = phone()
  await p.run(3000)
  p.tracks[0].muted = true
  await p.run(7000)
  assert.equal(p.seen().stalled, true)
  p.tracks[0].muted = false
  await p.run(100)
  assert.deepEqual([p.calls(), p.seen()], [1, { picture: true, stalled: false }])
})

test('трек остался заглушённым: сначала play, потом новая камера, старая отпущена', async () => {
  const p = phone()
  await p.run(3000)
  p.tracks[0].muted = true
  await p.run(9000)
  assert.deepEqual([p.calls(), p.video.plays], [1, 2])
  await p.run(1500)
  assert.deepEqual([p.calls(), p.live(), p.seen().stalled], [2, 1, false])
})

test('новая камера медленно даёт первый кадр: ждём её, а не открываем ещё раз', async () => {
  const p = phone()
  await p.run(7000)
  p.at.frames = false
  await p.run(15_000) // на десятой секунде открыли заново, пять секунд она думает
  assert.equal(p.calls(), 2)
  p.at.frames = true
  await p.run(3000)
  assert.deepEqual([p.calls(), p.seen()], [2, { picture: true, stalled: false }])
})

test('глухо всё время: открываем не больше трёх раз и оставляем живой трек, он может ожить сам', async () => {
  const p = phone()
  await p.run(7000)
  p.at.frames = false
  await p.run(600_000)
  assert.deepEqual([p.calls(), p.live(), p.seen().stalled, p.errors], [4, 1, true, []])
  p.at.frames = true
  await p.run(100)
  assert.equal(p.seen().stalled, false)
})

test('камеру не отдают: попытки всё реже и с пределом, возврат на вкладку даёт новые', async () => {
  let busy = false
  const p = phone(() => (busy ? 'NotReadableError' : undefined))
  await p.run(7000)
  busy = true
  p.tracks[0].readyState = 'ended'
  await p.run(10_000)
  assert.ok(p.calls() <= 6, `${p.calls()} запросов за 10 с`)
  await p.run(3_600_000)
  assert.deepEqual([p.calls(), p.seen().stalled, p.errors], [21, true, []])
  for (const f of p.listeners) f() // devicechange
  await p.run(120_000)
  assert.equal(p.calls(), 22)
  busy = false
  p.away(5000)
  await p.run(500)
  assert.deepEqual([p.calls(), p.seen()], [23, { picture: true, stalled: false }])
})

test('отказали в доступе посреди тренировки: одно сообщение и больше ни одного запроса', async () => {
  const p = phone((n) => (n > 1 ? 'NotAllowedError' : undefined))
  await p.run(3000)
  p.tracks[0].readyState = 'ended'
  await p.run(60_000)
  assert.deepEqual([p.calls(), p.errors, p.listeners.size], [2, ['camera-denied'], 0])
})

test('камера мигает: открылась и тут же отвалилась, паузы всё равно растут', async () => {
  const p = phone()
  await p.run(3000)
  for (let t = 0; t < 60_000; t += 100) {
    p.tracks.at(-1)!.readyState = 'ended'
    await p.run(100)
  }
  assert.ok(p.calls() < 12, `${p.calls()} запросов за минуту`)
})

test('старт: занята сразу после закрытия, со второй попытки открылась', async () => {
  const p = phone((n) => (n < 3 ? 'NotReadableError' : undefined))
  await p.run(3000)
  assert.deepEqual([p.calls(), p.seen().picture, p.errors], [3, true, []])
})

for (const [name, error, calls] of [
  ['NotReadableError', 'camera-busy', 4],
  ['NotAllowedError', 'camera-denied', 1],
  ['NotFoundError', 'camera-missing', 1],
] as const) {
  test(`старт: ${name} навсегда даёт «${error}»`, async () => {
    const p = phone(() => name)
    await p.run(10_000)
    assert.deepEqual([p.errors, p.calls()], [[error], calls])
  })
}

test('старт: первого кадра нет, одна повторная попытка и «camera-no-picture»', async () => {
  const p = phone()
  p.at.frames = false
  p.video.readyState = 0
  await p.run(25_000)
  assert.deepEqual([p.errors, p.calls(), p.live()], [['camera-no-picture'], 2, 0])
})

test('OverconstrainedError: просим камеру без обязательных условий', async () => {
  const asked: MediaStreamConstraints[] = []
  const p = phone((_, c) => { asked.push(c); return asked.length < 2 ? 'OverconstrainedError' : undefined })
  await p.run(500)
  assert.equal(p.seen().picture, true)
  assert.deepEqual(asked[1].video, { facingMode: 'user' })
})

test('камера открылась уже после выхода с экрана: трек остановлен', async () => {
  let give = () => {}
  const p = phone(() => new Promise<void>((resolve) => { give = resolve }))
  await p.run(100)
  p.camera.close()
  give()
  await new Promise(setImmediate)
  assert.deepEqual([p.tracks.length, p.live(), p.listeners.size, p.video.srcObject], [1, 0, 0, null])
})

test('размер кадра ещё 0: кадр не отдаём на анализ', async () => {
  const p = phone()
  p.video.videoWidth = 0
  await p.run(1000)
  assert.equal(p.seen().picture, false)
})

test('Safari: часы видео идут без кадров, верим счётчику кадров', async () => {
  const p = phone()
  let count: (() => void) | null = null
  Object.assign(p.video, { requestVideoFrameCallback: (f: () => void) => { count = f; return 1 }, cancelVideoFrameCallback: () => { count = null } })
  for (let t = 0; t < 3000; t += 50) {
    count?.()
    await p.run(50)
  }
  assert.equal(p.seen().stalled, false)
  const last = p.label()
  await p.run(100) // currentTime растёт, кадров нет
  assert.equal(p.label(), last) // тот же кадр: модель второй раз его не разбирает
  count!()
  await p.run(50)
  assert.notEqual(p.label(), last)
  await p.run(6500)
  assert.equal(p.seen().stalled, true)
  await p.run(4000)
  assert.equal(p.calls(), 2)
  p.camera.close()
  assert.equal(count, null)
})

for (const fps of [10, 15, 30]) {
  test(`${fps} FPS экрана: решения зависят от времени, а не от числа кадров`, () => {
    const rescue = createRescue()
    const log: [string, number][] = []
    for (let t = 1000; t < 25_000; t += 1000 / fps) {
      const step = rescue.next('live', t < 3000, t)
      if (step !== 'wait') log.push([step, Math.round(t / 1000)])
    }
    assert.deepEqual(log.slice(0, 2), [['play', 6], ['open', 13]])
  })
}
