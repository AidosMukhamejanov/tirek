import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Exercise } from '../src/cv/exercise.ts'
import { findExercise } from '../src/cv/exercises.ts'
import { createRepCounter } from '../src/cv/repCounter.ts'

const squat = findExercise('squat')
const armRaise = findExercise('arm-raise')
const RATES = [10, 15, 30]
const REST = -10 // путь от rest: чуть дальше исходного положения

// Подаёт счётчику движение. Путь в градусах от rest к цели, поэтому тест один для обоих направлений
function start(exercise: Exercise, fps = 30) {
  const { rest, target } = exercise.angleThresholds
  const next = createRepCounter(exercise)
  const none = exercise.formRules.map((): number | null => null)
  let time = 5000
  let way = REST
  let state = next(null, time)
  const errors = new Set<string>()
  const feed = (w: number | null, checks = none) => {
    time += 1000 / fps
    state = next(w === null ? null : { angle: rest + Math.sign(target - rest) * w, checks }, time)
    if (state.error) errors.add(state.error)
  }
  const run = {
    errors,
    get now() { return state },
    // Плавно перейти в точку за ms
    to(end: number, ms: number, checks = none) {
      const from = way
      const steps = Math.round((ms * fps) / 1000)
      for (let i = 1; i <= steps; i++) feed(from + ((end - from) * i) / steps, checks)
      way = end
      return run
    },
    hold: (ms: number, checks = none) => run.to(way, ms, checks),
    // Дрожание ±size вокруг точки
    shake(center: number, size: number, ms: number) {
      for (let i = 0; i < (ms * fps) / 1000; i++) feed(center + (Math.floor(i / 2) % 2 ? size : -size))
      way = center
      return run
    },
    gone(ms: number) {
      for (let i = 0; i < (ms * fps) / 1000; i++) feed(null)
      return run
    },
    freeze(ms: number) {
      time += ms
      return run
    },
    rep: (depth: number, ms = 2000, checks = none) =>
      run.to(depth, ms / 2, checks).hold(200, checks).to(REST, ms / 2, checks).hold(400),
  }
  return run.hold(600)
}

for (const exercise of [squat, armRaise]) {
  const range = Math.abs(exercise.angleThresholds.target - exercise.angleThresholds.rest)
  const full = range + 10

  for (const fps of RATES) {
    const name = (what: string) => `${exercise.id}, ${fps} FPS: ${what}`

    test(name('три полных повтора'), () => {
      const run = start(exercise, fps).rep(full).rep(full).rep(full)
      assert.equal(run.now.reps, 3)
      assert.deepEqual([...run.errors], [])
    })

    test(name('неполный повтор не засчитан, есть подсказка'), () => {
      const run = start(exercise, fps).rep(range - 12)
      assert.equal(run.now.reps, 0)
      assert.deepEqual([...run.errors], [exercise.cues.short])
    })

    test(name('покачивание: ни счёта, ни подсказки'), () => {
      const run = start(exercise, fps).rep(range * 0.35)
      assert.equal(run.now.reps, 0)
      assert.deepEqual([...run.errors], [])
    })

    test(name('дрожание у порогов не меняет счёт'), () => {
      const run = start(exercise, fps).shake(0, 2, 2000).shake(10, 2, 2000)
      assert.equal(run.now.reps, 0)
      run.to(range, 800).shake(range, 1, 2000) // замер внизу, для приседа это 99–101°
      run.to(10, 800).shake(10, 2, 1000).to(0, 200).shake(0, 2, 2000)
      assert.equal(run.now.reps, 1)
      assert.deepEqual([...run.errors], [])
    })

    test(name('короткая пропажа не мешает, долгая сбрасывает повтор'), () => {
      const run = start(exercise, fps)
      run.to(full, 1000).gone(300).to(REST, 1000).hold(300)
      assert.equal(run.now.reps, 1)
      run.to(full, 1000).gone(900)
      assert.equal(run.now.state, 'wait')
      run.to(REST, 1000).hold(300)
      assert.equal(run.now.reps, 1)
      assert.equal(run.rep(full).now.reps, 2)
    })

    test(name('свёрнутая вкладка сбрасывает повтор'), () => {
      const run = start(exercise, fps).to(full, 1000).freeze(20_000).to(REST, 1000).hold(300)
      assert.equal(run.now.reps, 0)
      assert.equal(run.rep(full).now.reps, 1)
    })

    test(name('слишком быстрый повтор не засчитан'), () => {
      const run = start(exercise, fps).to(full, 200).hold(200).to(REST, 200).hold(400)
      assert.equal(run.now.reps, 0)
      assert.deepEqual([...run.errors], ['Медленнее'])
    })
  }

  test(`${exercise.id}: старт из конечной точки, первый возврат не повтор`, () => {
    const next = createRepCounter(exercise)
    const { rest, target } = exercise.angleThresholds
    const checks = exercise.formRules.map(() => null)
    let time = 5000
    let state = next({ angle: target, checks }, time)
    for (let i = 0; i <= 60; i++) state = next({ angle: target + ((rest - target) * i) / 50, checks }, (time += 33))
    assert.deepEqual([state.reps, state.state], [0, 'rest'])
  })
}

test('амплитуда: лучшая из засчитанных, одиночный выброс не считается', () => {
  const run = start(squat).rep(70).rep(90).rep(75)
  assert.deepEqual([run.now.lastRom, run.now.bestRom], [95, 110])
  run.rep(140, 300) // слишком быстрый: не засчитан, в амплитуду не идёт
  assert.equal(run.now.bestRom, 110)
  run.to(80, 1000).to(150, 1000 / 30).to(80, 1000 / 30).to(REST, 1000).hold(400)
  assert.deepEqual([run.now.reps, run.now.lastRom, run.now.bestRom], [4, 100, 110])
  assert.equal(start(armRaise).rep(60).now.bestRom, 90)
})

test('наклон корпуса в приседе: подсказка, но повтор засчитан', () => {
  const run = start(squat).rep(80, 2000, [60, null])
  assert.equal(run.now.reps, 1)
  assert.deepEqual([...run.errors], ['Держите спину ровнее'])
})

test('нарушение на один кадр не подсвечивается, а подсказка потом держится', () => {
  const run = start(squat).to(30, 500).hold(1000 / 30, [60, null]).hold(300)
  assert.equal(run.now.error, null)
  run.hold(400, [60, null]).hold(500)
  assert.equal(run.now.error, 'Держите спину ровнее')
  assert.equal(run.hold(1500).now.error, null)
})

test('вторая нога: видна и прямая это не присед, согнута или не видна это присед', () => {
  const straight = start(squat).rep(80, 2000, [10, 175])
  assert.equal(straight.now.reps, 0)
  assert.deepEqual([...straight.errors], ['Приседайте на обеих ногах'])
  assert.equal(start(squat).rep(80, 2000, [10, 90]).now.reps, 1)
  assert.equal(start(squat).rep(80, 2000, [10, null]).now.reps, 1)
  // Решает большая часть повтора: и ошибка модели, и один уверенный кадр ничего не меняют
  const down = () => start(squat).to(80, 1000, [10, 90])
  assert.equal(down().hold(300, [10, 175]).to(REST, 1000, [10, 90]).hold(300).now.reps, 1)
  const hidden = start(squat).to(80, 1000, [10, null]).hold(1000 / 30, [10, 175])
  assert.equal(hidden.to(REST, 1000, [10, null]).hold(300).now.reps, 1)
})

test('дрожание в исходном положении не стирает подсказку', () => {
  const run = start(squat).to(40, 800).to(0, 800).shake(0, 3, 500)
  assert.equal(run.now.error, 'Ниже')
})

test('правило с последствием reject отменяет повтор в любой момент', () => {
  const strict: Exercise = { ...squat, formRules: [{ id: 'lean', kind: 'lean', max: 45, effect: 'reject', cue: 'Спина' }] }
  const run = start(strict).to(80, 1000).hold(300, [60]).to(REST, 1000).hold(300)
  assert.equal(run.now.reps, 0)
  assert.equal(run.rep(80).now.reps, 1)
})

// Углы с тестового видео: [мс, правое колено, левое колено, наклон, ракурс верный для правой стороны]
type Row = [number, number | null, number | null, number | null, number]
const replay: Record<string, Row[]> = JSON.parse(readFileSync(new URL('./replay.json', import.meta.url), 'utf8'))
const legRaise: Exercise = { ...findExercise('knee-flexion'), id: 'leg-raise', formRules: [] }

for (const fps of RATES) {
  test(`видео, ${fps} FPS: присед боком 1, присед лицом и подъёмы ног не засчитаны`, () => {
    const next = createRepCounter(squat)
    let state = next(null, 0)
    for (const [time, right, left, lean, viewOk] of replay[fps]) {
      state = next(viewOk && right !== null ? { angle: right, checks: [lean, left] } : null, time)
    }
    assert.equal(state.reps, 1)
    // Эталон (модель heavy) 135°. Модель full сама видит на 4° меньше
    assert.ok(state.bestRom! >= 129 && state.bestRom! <= 135, `ROM ${state.bestRom}`)
  })

  test(`видео, ${fps} FPS: подъёмы ног, правая 3, левая 2`, () => {
    const count = (column: 1 | 2) => {
      const next = createRepCounter(legRaise)
      let state = next(null, 0)
      for (const row of replay[fps]) {
        const angle = row[column]
        if (row[0] >= 23_000) state = next(angle === null ? null : { angle, checks: [] }, row[0])
      }
      return state.reps
    }
    assert.deepEqual([count(1), count(2)], [3, 2])
  })
}
