import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCalibration } from '../src/cv/calibration.ts'
import type { BodyCheck } from '../src/cv/checkBody.ts'
import { createReviver, createSpeech, numberFiles, playable, type Moment } from '../src/speech.ts'

const MS: Record<string, number> = { pain: 3700, start: 555, hold: 787, 'no-body': 1056, n20: 631, 'set-done': 1100, rest: 848, 'workout-done': 1415 }
const msOf = (files: string[]) => files.reduce((sum, f) => sum + (MS[f] ?? (f[0] === 'n' ? 500 : 1200)), 0)
const WORKOUT: Moment = { phase: 'workout', check: 'ok', count: 0, reps: 0, ending: [], error: null, waiting: null }

// Журнал [когда, что] при заданном FPS. at: что видно в момент t
function run(fps: number, ms: number, at: (t: number) => Moment, speech = createSpeech(msOf)) {
  const log: [number, string][] = []
  for (let t = 0; t <= ms; t += 1000 / fps) {
    const files = speech.frame(at(t), t)
    if (files) log.push([t, files.join('+')])
  }
  return log
}
const words = (log: [number, string][]) => log.map(([, what]) => what)

test('числа: 21–49 из двух файлов', () => {
  assert.deepEqual([1, 20, 21, 30, 49, 50].map(numberFiles), [['n1'], ['n20'], ['n20', 'n1'], ['n30'], ['n40', 'n9'], ['n50']])
})

test('файл не загрузился: число целиком или никак, конец фразы остаётся', () => {
  const phrase = [...numberFiles(22), 'set-done', 'rest']
  const without = (...missing: string[]) => playable(phrase, (file) => !missing.includes(file))
  assert.deepEqual(without(), phrase)
  assert.deepEqual(without('n20'), ['set-done', 'rest'])
  assert.deepEqual(without('n2'), ['set-done', 'rest'])
  assert.deepEqual(without('rest'), ['n20', 'n2', 'set-done'])
  assert.deepEqual(playable(['no-body'], () => true), ['no-body'])
})

for (const fps of [10, 30]) {
  const frame = 1000 / fps + 1

  test(`${fps} FPS: калибровка, отсчёт и «Начали» по порядку и без наложений`, () => {
    const calibrate = createCalibration()
    // Две секунды никого, потом человек стоит верно
    const seen = (t: number): BodyCheck => (t < 2000 ? 'no-body' : 'ok')
    const log = run(fps, 8000, (t) => ({ ...WORKOUT, ...calibrate(seen(t), t + 5000) }))
    assert.deepEqual(words(log), ['no-body', 'hold', 'n3', 'n2', 'n1', 'start'])
    for (const [i, [t]] of log.slice(1).entries()) assert.ok(t >= log[i][0] + msOf(log[i][1].split('+')), `${log[i + 1]} поверх ${log[i]}`)
  })

  test(`${fps} FPS: число звучит в кадр повтора и обрывает подсказку, замечание идёт следом`, () => {
    const log = run(fps, 4000, (t) => ({ ...WORKOUT, reps: t < 2000 ? 0 : 1, error: t > 1500 && t < 1900 ? 'squat-low' : t >= 2000 && t < 3500 ? 'squat-lean' : null }))
    assert.deepEqual(words(log), ['start', 'squat-low', 'n1', 'squat-lean'])
    assert.ok(log[2][0] - 2000 < frame)
    assert.ok(log[3][0] >= 2500 && log[3][0] - 2500 < 2 * frame)
  })

  test(`${fps} FPS: быстрые повторы, каждое число вовремя`, () => {
    const log = run(fps, 6500, (t) => ({ ...WORKOUT, reps: 20 + Math.floor(t / 600) }))
    assert.equal(log.length, 11) // «Начали» и 21–30
    for (const [i, [t]] of log.slice(1).entries()) assert.ok(t - (i + 1) * 600 < frame)
  })

  test(`${fps} FPS: та же подсказка раз в пять секунд, мигнувшая молчит`, () => {
    const same = run(fps, 12_000, () => ({ ...WORKOUT, phase: 'position', check: 'cut-off' }))
    assert.deepEqual(same.map(([t]) => Math.round(t / 1000)), [1, 6, 11])
    const blink = run(fps, 3000, (t) => ({ ...WORKOUT, waiting: t > 1000 && t < 1500 ? 'no-body' : null }))
    assert.deepEqual(words(blink), ['start'])
  })
}

test('устаревшая подсказка не звучит: пока шло число, её убрали с экрана', () => {
  const log = run(30, 4000, (t) => ({ ...WORKOUT, reps: t < 1000 ? 0 : 1, error: t >= 1000 && t < 1400 ? 'squat-lean' : null }))
  assert.deepEqual(words(log), ['start', 'n1'])
})

test('предупреждение о боли договаривается: подсказки и отсчёт ждут, событие обрывает', () => {
  const speech = createSpeech(msOf)
  assert.deepEqual(speech.warn(0), ['pain'])
  assert.equal(speech.frame({ ...WORKOUT, phase: 'position' }, 1000), null)
  assert.equal(speech.frame({ ...WORKOUT, phase: 'countdown', count: 3 }, 2000), null)
  assert.deepEqual(speech.frame({ ...WORKOUT, phase: 'countdown', count: 2 }, 3800), ['n2'])
  assert.equal(speech.warn(3900), null)

  const other = createSpeech(msOf)
  other.warn(0)
  assert.deepEqual(other.event(['pause'], 1000), ['pause'])
  assert.deepEqual(other.event(['resume'], 1100), ['resume'])
})

test('звук заглушила система: просим обратно по разу, без вечного цикла', () => {
  const ask = createReviver()
  assert.equal(ask('running', 100), false)
  assert.equal(ask('interrupted', 5000), true)
  assert.equal(ask('interrupted', 5100), false)
  assert.equal(ask('suspended', 9000), true) // звонок кончился, но звук сам не вернулся
  assert.equal(ask('running', 9100), false)
  assert.equal(ask('suspended', 9200), false) // тут же заглушили снова
  assert.equal(ask('running', 20_000), false)
  assert.equal(ask('interrupted', 30_000), true) // звук прожил долго: это новый звонок
})

test('последний повтор: число и конец подхода одной фразой, следующий подход считается с единицы', () => {
  const speech = createSpeech(msOf)
  const say = (t: number, now: Partial<Moment>) => speech.frame({ ...WORKOUT, ...now }, t)
  say(0, {})
  assert.deepEqual(say(2000, { reps: 1, ending: ['set-done', 'rest'] }), ['n1', 'set-done', 'rest'])
  say(60_000, { phase: 'search', check: 'no-body' })
  assert.deepEqual(say(70_000, {}), ['start'])
  assert.deepEqual(say(72_000, { reps: 1 }), ['n1'])
})

test('без звука повторы не копятся: включили посреди подхода, старое не звучит', () => {
  let on = false
  const speech = createSpeech((files) => (on ? msOf(files) : null))
  for (let t = 0; t < 5000; t += 100) assert.equal(speech.frame({ ...WORKOUT, reps: Math.floor(t / 1000) }, t), null)
  on = true
  assert.equal(speech.frame({ ...WORKOUT, reps: 4 }, 5000), null)
  assert.deepEqual(speech.frame({ ...WORKOUT, reps: 5 }, 6000), ['n5'])
})
