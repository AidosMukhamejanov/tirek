import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { Exercise } from '../src/cv/exercise.ts'
import { HOLD_MS } from '../src/cv/angleTracker.ts'
import { findExercise } from '../src/cv/exercises.ts'
import { measure } from '../src/cv/measure.ts'
import { createRepCounter } from '../src/cv/repCounter.ts'
import { person } from './person.ts'

const squat = findExercise('squat')
const armRaise = findExercise('arm-raise')
const kneeFlexion = findExercise('knee-flexion')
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

for (const exercise of [squat, armRaise, kneeFlexion]) {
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
      const run = start(exercise, fps).to(full, 1000).freeze(100 + 2 * HOLD_MS).to(REST, 1000).hold(300)
      assert.equal(run.now.reps, 0)
      assert.equal(run.rep(full).now.reps, 1)
    })

    test(name('слишком быстрый повтор не засчитан'), () => {
      const run = start(exercise, fps).to(full, 200).hold(100).to(REST, 100).hold(400)
      assert.equal(run.now.reps, 0)
      assert.deepEqual([...run.errors], ['slower'])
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
  assert.deepEqual([...run.errors], ['squat-lean'])
})

test('нарушение на один кадр не подсвечивается, а подсказка потом держится', () => {
  const run = start(squat).to(30, 500).hold(1000 / 30, [60, null]).hold(300)
  assert.equal(run.now.error, null)
  run.hold(400, [60, null]).hold(500)
  assert.equal(run.now.error, 'squat-lean')
  assert.equal(run.hold(1500).now.error, null)
})

test('вторая нога: видна и прямая это не присед, согнута или не видна это присед', () => {
  const straight = start(squat).rep(80, 2000, [10, 175])
  assert.equal(straight.now.reps, 0)
  assert.deepEqual([...straight.errors], ['squat-both-legs'])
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
  assert.equal(run.now.error, 'squat-low')
})

test('правило с последствием reject отменяет повтор в любой момент', () => {
  const strict: Exercise = { ...squat, formRules: [{ id: 'lean', kind: 'lean', max: 45, effect: 'reject', cue: 'Спина' }] }
  const run = start(strict).to(80, 1000).hold(300, [60]).to(REST, 1000).hold(300)
  assert.equal(run.now.reps, 0)
  assert.equal(run.rep(80).now.reps, 1)
})

for (const exercise of [squat, armRaise, kneeFlexion]) {
  const range = Math.abs(exercise.angleThresholds.target - exercise.angleThresholds.rest)
  for (const fps of RATES) {
    test(`${exercise.id}, ${fps} FPS: не вернулся в исходное, есть подсказка`, () => {
      const run = start(exercise, fps).to(range + 10, 1000)
      for (let i = 0; i < 9; i++) run.to(3, 1000).to(range + 10, 1000)
      assert.equal(run.now.reps, 0)
      assert.deepEqual([...run.errors], [exercise.cues.rest])
      // Застыл у самого верха: подсказка горит ровно, а после возврата гаснет вместе со счётом
      const stuck = start(exercise, fps).to(range + 10, 1000).to(5, 1000).shake(5, 2, 2000)
      for (let i = 0; i < 10; i++) assert.equal(stuck.shake(5, 2, 200).now.error, exercise.cues.rest)
      stuck.to(REST, 300).hold(200)
      assert.deepEqual([stuck.now.reps, stuck.now.error], [1, null])
    })

    test(`${exercise.id}, ${fps} FPS: медленный подъём и пауза внизу без подсказки`, () => {
      const run = start(exercise, fps).to(range + 10, 1000).shake(range + 10, 3, 5000).to(REST, 15_000).hold(300)
      assert.equal(run.now.reps, 1)
      assert.deepEqual([...run.errors], [])
    })
  }
}

test('«не дошёл до цели» видно 1.5 с, даже если уже начат новый повтор', () => {
  const run = start(squat).to(40, 800).to(REST, 800).to(20, 1200)
  assert.equal(run.now.error, 'squat-low')
  // Дошёл до цели: старая подсказка гаснет, рядом с верным повтором её нет
  const good = start(squat).to(40, 800).to(REST, 800).to(80, 600)
  assert.deepEqual([good.now.state, good.now.error], ['peak', null])
})

test('вторая нога: один кадр после заминки или при 5 FPS не отменяет присед', () => {
  const hidden = [10, null]
  const stall = start(squat).to(80, 1000, hidden).hold(100, hidden).freeze(300).hold(1000 / 30, [10, 175])
  assert.equal(stall.hold(200, hidden).to(REST, 1000, hidden).hold(300).now.reps, 1)
  const slow = start(squat, 5).to(80, 1000, hidden).hold(200, [10, 175]).to(REST, 1000, hidden).hold(400)
  assert.equal(slow.now.reps, 1)
  assert.equal(start(squat, 5).rep(80, 2000, [10, 175]).now.reps, 0) // настоящее нарушение видно и так
})

// Один присед через measure. nose: где нос относительно ушей, пока человек внизу. turned: внизу встал лицом
function squatMove(fps: number, { nose = 14, turned = false }) {
  const next = createRepCounter(squat)
  let state = next(null, 0)
  for (let t = 0; t <= 4500; t += 1000 / fps) {
    const k = t < 500 || t > 3500 ? 0 : (1 - Math.cos(((t - 500) / 1500) * Math.PI)) / 2
    const low = k > 0.5
    const pose = person({ look: low && turned ? 'front' : 'right', thigh: [50 * k, 50 * k], knee: [95 * k, 95 * k] })
    if (low && !turned) pose[0].x = (240 + nose) / 480
    state = next(measure(pose, squat, 'right', 480, 640), 1000 + t)
  }
  return state.reps
}

for (const fps of RATES) {
  test(`поворот головы внизу, ${fps} FPS: повтор не теряется, а поворот тела его сбрасывает`, () => {
    assert.equal(squatMove(fps, {}), 1)
    assert.equal(squatMove(fps, { nose: -5 }), 1)
    assert.equal(squatMove(fps, { turned: true }), 0)
  })
}

test('в покое чужой бок не меряем', () => {
  const next = createRepCounter(squat)
  let state = next(null, 0)
  for (let t = 0; t <= 1000; t += 33) state = next(measure(person({ look: 'left' }), squat, 'right', 480, 640), 1000 + t)
  assert.deepEqual([state.state, state.angle], ['wait', null])
})

// Три движения рабочей (правой) ногой на 90° в колене. Точки идут через measure, как на телефоне
// thigh, lean: бедро и корпус вперёд. other: вторая нога делает то же. far: видимость второй ноги
function kneeMoves(fps: number, { thigh = 0, lean = 0, other = false, far = 0.3 }) {
  const next = createRepCounter(kneeFlexion)
  let state = next(null, 0)
  const errors = new Set<string>()
  for (let t = 0; t <= 6500; t += 1000 / fps) {
    const k = t < 6000 ? (1 - Math.cos((t / 1000) * Math.PI)) / 2 : 0 // 0 → 1 → 0 за 2 с
    const pose = person({ thigh: [other ? thigh * k : 0, thigh * k], knee: [other ? 90 * k : 0, 90 * k], lean: lean * k })
    for (const i of [25, 27]) pose[i].visibility = far
    state = next(measure(pose, kneeFlexion, 'right', 480, 640), 1000 + t)
    if (state.error) errors.add(state.error)
  }
  return { reps: state.reps, errors: [...errors] }
}
const THIGH = 'knee-thigh'
const BACK = 'knee-back'
const HIP = 'knee-hip'
const STANDING = 'knee-standing-leg'

for (const fps of RATES) {
  test(`сгибание колена, ${fps} FPS: присед и подъём колена не засчитаны`, () => {
    // Дальняя нога не видна: присед с наклоном и марш выдаёт бедро
    assert.deepEqual(kneeMoves(fps, { thigh: 50, lean: 25, other: true }), { reps: 0, errors: [THIGH, BACK, HIP] })
    assert.deepEqual(kneeMoves(fps, { thigh: 80 }), { reps: 0, errors: [THIGH, HIP] })
    // Неглубокий вынос бедра: его выдаёт вторая нога, если видна
    assert.deepEqual(kneeMoves(fps, { thigh: 35, other: true, far: 0.8 }), { reps: 0, errors: [THIGH, STANDING] })
  })

  test(`сгибание колена, ${fps} FPS: честный повтор засчитан, даже если бедро чуть впереди`, () => {
    for (const far of [0.3, 0.8]) {
      assert.deepEqual(kneeMoves(fps, { thigh: 10, lean: 5, far }), { reps: 3, errors: [] })
      assert.deepEqual(kneeMoves(fps, { thigh: 25, lean: 10, far }), { reps: 3, errors: [THIGH] })
      // Сильно налёг на опору: про спину говорим и пока повтор засчитан, и до отмены
      assert.deepEqual(kneeMoves(fps, { lean: 27, far }), { reps: 3, errors: [BACK] })
      const { reps, errors } = kneeMoves(fps, { thigh: 15, lean: 35, far })
      assert.deepEqual([reps, errors.includes(BACK), errors.at(-1)], [0, true, HIP])
    }
  })
}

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

  test(`видео, ${fps} FPS: сгибание колена, присед (бедро оценено) 0, подъёмы ног 3`, () => {
    const next = createRepCounter(kneeFlexion)
    let state = next(null, 0)
    const reps = { squat: 0, all: 0 }
    for (const [time, right, left, lean, viewOk] of replay[fps]) {
      // Бедра в записи нет. Присед: оцениваем с запасом в пользу счёта, голень наклонена до 45° (наше). Подъёмы: не знаем
      const flexion = 180 - (right ?? 180)
      const thigh = time < 23_000 && lean !== null ? 180 - lean - Math.max(0, flexion - 45) : null
      const checks = kneeFlexion.formRules.map((r) => (r.kind === 'lean' ? lean : r.otherSide ? left : thigh))
      state = next(viewOk && right !== null ? { angle: right, checks } : null, time)
      if (time < 23_000) reps.squat = state.reps
      reps.all = state.reps
    }
    assert.deepEqual(reps, { squat: 0, all: 3 })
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

for (const exercise of [squat, armRaise, kneeFlexion]) {
  const { rest, target } = exercise.angleThresholds
  const range = Math.abs(target - rest)
  const rom = (way: number) => {
    const angle = rest + Math.sign(target - rest) * way
    return exercise.rom === 'flexion' ? 180 - angle : angle
  }

  for (const fps of RATES) {
    test(`${exercise.id}, ${fps} FPS: незасчитанные попытки и лучшая амплитуда`, () => {
      const run = start(exercise, fps)
      const stats = () => [run.now.reps, run.now.missed, run.now.bestAttempt, run.now.bestRom]
      assert.deepEqual(stats(), [0, 0, null, null])
      run.rep(range * 0.35) // покачивание
      assert.deepEqual(stats(), [0, 0, null, null])
      run.rep(range - 15).rep(range - 15).rep(range - 15)
      assert.deepEqual(stats(), [0, 3, rom(range - 15), null])
      run.rep(range + 5)
      assert.deepEqual(stats(), [1, 3, rom(range + 5), rom(range + 5)])
      run.to(range + 10, 200).hold(100).to(REST, 100).hold(400) // слишком быстро
      assert.deepEqual(stats(), [1, 4, rom(range + 10), rom(range + 5)])
    })

    test(`${exercise.id}, ${fps} FPS: брошенный повтор не попытка`, () => {
      const run = start(exercise, fps).to(range + 10, 1000).gone(900).to(REST, 1000).hold(300)
      run.to(range + 10, 1000).freeze(100 + 2 * HOLD_MS).to(REST, 1000).hold(300)
      assert.deepEqual([run.now.reps, run.now.missed, run.now.bestAttempt], [0, 0, null])
    })
  }
}

test('повтор, отменённый правилом, это незасчитанная попытка', () => {
  const run = start(squat).rep(80, 2000, [10, 175])
  assert.deepEqual([run.now.reps, run.now.missed, run.now.bestAttempt, run.now.bestRom], [0, 1, 100, null])
})

for (const exercise of [squat, armRaise, kneeFlexion]) {
  const full = Math.abs(exercise.angleThresholds.target - exercise.angleThresholds.rest) + 10
  const limit = exercise.maxRepMs!
  for (const fps of RATES) {
    test(`${exercise.id}, ${fps} FPS: «сел, посидел, встал» не повтор, предел задают данные`, () => {
      const run = start(exercise, fps).to(full, 1000).hold(limit).to(REST, 1000).hold(300)
      assert.deepEqual([run.now.reps, run.now.missed, [...run.errors]], [0, 1, ['too-long']])
      assert.equal(run.rep(full).now.reps, 1)

      const sit = (maxRepMs?: number) =>
        start({ ...exercise, maxRepMs }, fps).to(full, 1000).hold(8000).to(REST, 1000).hold(300).now.reps
      assert.deepEqual([sit(5000), sit(15_000), sit(undefined)], [0, 1, 1])
    })

    test(`${exercise.id}, ${fps} FPS: начало повтора потерялось из виду, отдых перед ним в предел не входит`, () => {
      const run = start(exercise, fps).rep(full).hold(limit).gone(300).to(full, 1000 / fps).hold(1000).to(REST, 1000).hold(300)
      assert.deepEqual([run.now.reps, run.now.missed], [2, 0])
    })

    test(`${exercise.id}, ${fps} FPS: долгая стойка чуть дальше исходного в предел не входит`, () => {
      const run = start(exercise, fps).to(15, 500).hold(limit).to(full, 1000).to(REST, 1000).hold(300)
      assert.equal(run.now.reps, 1)
    })
  }
}

for (const exercise of [squat, armRaise, kneeFlexion]) {
  const range = Math.abs(exercise.angleThresholds.target - exercise.angleThresholds.rest)
  const limit = exercise.maxRepMs!
  for (const fps of RATES) {
    const stats = (run: ReturnType<typeof start>) => [run.now.reps, run.now.missed, run.now.bestAttempt]

    test(`${exercise.id}, ${fps} FPS: отдых у самого исходного в предел времени не входит`, () => {
      const after = start(exercise, fps).to(range + 10, 1000).to(3, 1000).hold(limit + 1000).to(REST, 300).hold(300)
      assert.deepEqual([after.now.reps, after.now.missed], [1, 0])
      const between = start(exercise, fps).to(range - 12, 1000).to(3, 1000).hold(limit + 1000)
      between.to(range + 10, 1000).to(REST, 1000).hold(300)
      assert.deepEqual([between.now.reps, between.now.missed], [1, 0])
    })

    test(`${exercise.id}, ${fps} FPS: шаги и сбои модели не попытки, быстрый полный повтор попытка`, () => {
      const steps = start(exercise, fps)
      for (let i = 0; i < 6; i++) steps.to(range * 0.7, 100).hold(100).to(REST, 100).hold(600)
      assert.deepEqual(stats(steps), [0, 0, null])
      assert.ok(steps.errors.has(exercise.cues.short)) // подсказка прежняя
      const frame = 1000 / fps
      const glitch = start(exercise, fps).to(range + 10, frame).hold(frame).to(REST, frame).hold(500)
      assert.deepEqual(stats(glitch), [0, 0, null])
      const fast = start(exercise, fps).to(range + 10, 200).hold(100).to(REST, 100).hold(400)
      assert.deepEqual([fast.now.reps, fast.now.missed, fast.now.bestAttempt === null], [0, 1, false])
    })
  }
}

// Плавные движения с дрожанием в полтора градуса. Кадры попадают в разные моменты. Сколько из 20 засчитано
// down: доля времени на путь к цели. creep: секунду сползает на столько градусов, потом рывок. stall: один раз столько мс нет кадров
function counted(exercise: Exercise, fps: number, ms: number, { down = 0.5, creep = 0, stall = 0 } = {}) {
  const { rest, target } = exercise.angleThresholds
  const checks = exercise.formRules.map(() => null)
  const depth = Math.abs(target - rest) + 20
  const wave = (u: number) => (1 - Math.cos(Math.PI * u)) / 2
  let total = 0
  for (let n = 0; n < 20; n++) {
    const next = createRepCounter(exercise)
    const stallAt = (n / 20) * Math.max(0, ms - stall)
    let state = next(null, 0)
    for (let i = 0; i < 6 * fps; i++) {
      const t = ((i + (n % 10) / 10) * 1000) / fps - 1500
      if (t > stallAt && t < stallAt + stall - 1000 / fps) continue
      const u = Math.min(1, Math.max(0, t / ms))
      const from = u < down ? creep * Math.min(1, Math.max(0, 1 + t / 1000)) - 15 : -15
      const way = from + (depth - from) * wave(u < down ? u / down : (1 - u) / (1 - down))
      const shiver = 1.5 * Math.sin(i * 1.9 + n) // соседние кадры в разные стороны
      state = next({ angle: rest + Math.sign(target - rest) * (way + shiver), checks }, 5000 + t)
    }
    total += state.reps
  }
  return total
}

for (const exercise of [squat, armRaise, kneeFlexion]) {
  const min = exercise.minRepMs
  for (const fps of [10, 15, 24, 30]) {
    test(`${exercise.id}, ${fps} FPS: рывок не засчитан на любой частоте, даже после сползания`, () => {
      const jerks = exercise === kneeFlexion ? [0.6, 0.75, 0.85].map((part) => min * part) : [300, 400, 500, 600, 700]
      for (const ms of jerks) {
        for (const creep of [0, 12, 20]) assert.equal(counted(exercise, fps, ms, { creep }), 0, `сполз на ${creep}°, рывок ${ms} мс`)
      }
    })

    test(`${exercise.id}, ${fps} FPS: повтор от 1.25 предела и от секунды засчитан всегда`, () => {
      // При 10 FPS повтор короче 0.7 с это 6 кадров: дно между ними теряется
      for (const ms of [Math.max(min * 1.25, fps < 15 ? 700 : 0), 1000, 1200, 2000]) assert.equal(counted(exercise, fps, ms), 20, `${ms} мс`)
    })

    test(`${exercise.id}, ${fps} FPS: быстро вниз, спокойно вверх`, () => {
      // При 15 FPS 1.2 с засчитано не всегда, как и до правок
      for (const ms of [fps === 15 ? 1300 : 1200, 1500]) assert.equal(counted(exercise, fps, ms, { down: 0.2 }), 20, `${ms} мс`)
    })
  }

  test(`${exercise.id}, 30 FPS: заминка кадров не отменяет обычный повтор и не удлиняет рывок`, () => {
    for (const stall of [300, 400]) {
      for (const ms of [1400, 1600, 2000]) assert.equal(counted(exercise, 30, ms, { stall }), 20, `${ms} мс, заминка ${stall} мс`)
      assert.equal(counted(exercise, 30, min * 0.85, { stall }), 0, `рывок, заминка ${stall} мс`)
    }
  })
}
