import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calcAngle } from '../src/cv/angle.ts'
import { EXERCISES } from '../src/cv/exercises.ts'
import { PHRASES } from '../src/phrases.ts'
import { buildBody, poseAngles } from '../src/figure.ts'
import { createSession, createSetRecorder, elapsed, formatDuration, savePain, saveSession, type Session } from '../src/session.ts'
import { isTab, parseRoute, routeToSearch } from '../src/route.ts'
import { exerciseName, parseSetup, planFor, searchWithoutExercise, setupFromSession, setupToSearch } from '../src/setup.ts'

const progress = (reps: number, lastRom: number | null, missed = 0, bestAttempt = lastRom) => ({ reps, lastRom, missed, bestAttempt })
const setup = { exercise: EXERCISES[0], side: 'left' as const, goal: 2, sets: 1, rest: 60 }
const WALL = Date.UTC(2026, 0, 1)

test('подход: ROM каждого повтора, время без паузы, статус', () => {
  const recorder = createSetRecorder(1, 2)
  recorder.add(progress(0, null), 1000, WALL)
  recorder.add(progress(1, 85), 1500, WALL + 500)
  recorder.add(progress(1, 85), 2000, WALL + 1000)
  recorder.add(progress(1, 85, 1, 90), 62_000, WALL + 61_000) // минута паузы
  recorder.add(progress(2, 85, 1, 90), 62_500, WALL + 61_500) // та же амплитуда, но новый повтор
  const session = createSession('id', setup, [recorder.result()!])
  assert.deepEqual(session, {
    id: 'id', exercise_id: 'squat', exercise_version: 1, side: 'left',
    started_at: '2026-01-01T00:00:00.000Z', ended_at: '2026-01-01T00:01:01.500Z',
    duration_ms: 1500, status: 'completed', pain: null, pain_comment: null, planned_sets: 1, rest: 60,
    sets: [{ n: 1, goal: 2, reps: 2, duration_ms: 1500, rom: [85, 85], missed: 1, best_attempt: 90 }],
  })
})

test('подход: часы перевели назад, конец не раньше начала', () => {
  const recorder = createSetRecorder(1, 2)
  recorder.add(progress(0, null), 0, WALL)
  recorder.add(progress(1, 85), 500, WALL - 3_600_000)
  const { startedAt, endedAt } = recorder.result()!
  assert.equal(endedAt, startedAt)
})

test('подход: без попыток итогов нет, с одной попыткой есть', () => {
  const recorder = createSetRecorder(1, 2)
  assert.equal(recorder.result(), null)
  recorder.add(progress(0, null), 0, WALL)
  assert.equal(recorder.result(), null)
  recorder.add(progress(0, null, 1, 60), 30, WALL)
  assert.equal(createSession('id', setup, [recorder.result()!]).status, 'stopped')
})

test('тренировка: подходы по порядку, время без отдыха, завершена только целиком', () => {
  const record = (n: number, reps: number, at: number) => {
    const recorder = createSetRecorder(n, 2)
    recorder.add(progress(0, null), at, WALL + at)
    for (let i = 1; i <= reps; i++) recorder.add(progress(i, 80 + n), at + i * 500, WALL + at + i * 500)
    return recorder.result()!
  }
  const three = { ...setup, sets: 3 }
  const all = [record(1, 2, 0), record(2, 2, 60_000), record(3, 2, 120_000)]
  const full = createSession('id', three, all)
  assert.equal(full.status, 'completed')
  assert.equal(full.duration_ms, 3000)
  assert.equal(full.ended_at, new Date(WALL + 121_000).toISOString())
  assert.deepEqual(full.sets.map((s) => [s.n, s.reps, s.rom]), [[1, 2, [81, 81]], [2, 2, [82, 82]], [3, 2, [83, 83]]])
  assert.equal(createSession('id', three, all.slice(0, 2)).status, 'stopped') // третий не начат
  assert.equal(createSession('id', three, [all[0], all[1], record(3, 1, 120_000)]).status, 'stopped')
})

test('сохранение: без дублей, чужие данные не затираются, ошибка видна', (t) => {
  t.mock.method(console, 'error', () => {})
  let stored: string | null = null
  const storage = { getItem: () => stored, setItem: (_: string, v: string) => { stored = v } }
  const recorder = createSetRecorder(1, 2)
  recorder.add(progress(1, 85), 0, WALL)
  const session = createSession('a', setup, [recorder.result()!])
  assert.equal(saveSession(session, () => storage), 'saved')
  assert.equal(saveSession({ ...session, id: 'b' }, () => storage), 'saved')
  assert.equal(saveSession({ ...session, pain: 3 }, () => storage), 'saved')
  assert.deepEqual(JSON.parse(stored!).map((s: { id: string; pain: number }) => [s.id, s.pain]), [['a', 3], ['b', null]])

  for (const old of ['{"x":1}', '{битые', 'null']) {
    stored = old
    assert.equal(saveSession(session, () => storage), 'broken')
    assert.equal(stored, old)
  }
  assert.equal(saveSession(session, () => ({ getItem: () => null, setItem: () => { throw new Error('quota') } })), 'failed')
  assert.equal(saveSession(session, () => { throw new Error('SecurityError') }), 'failed')
})

test('подход за подходом: одна запись, до конца она «не до конца»', () => {
  let stored: string | null = null
  const storage = { getItem: () => stored, setItem: (_: string, v: string) => { stored = v } }
  const record = (n: number) => {
    const recorder = createSetRecorder(n, 2)
    recorder.add(progress(1, 85), n * 1000, WALL + n * 1000)
    recorder.add(progress(2, 86), n * 1000 + 500, WALL + n * 1000 + 500)
    return recorder.result()!
  }
  const three = { ...setup, sets: 3, rest: 90 }
  const seen = [1, 2, 3].map((done) => {
    assert.equal(saveSession(createSession('a', three, [1, 2, 3].slice(0, done).map(record)), () => storage), 'saved')
    const all = JSON.parse(stored!) as Session[]
    return [all.length, all[0].sets.length, all[0].status, all[0].planned_sets, all[0].rest]
  })
  assert.deepEqual(seen, [[1, 1, 'stopped', 3, 90], [1, 2, 'stopped', 3, 90], [1, 3, 'completed', 3, 90]])
})

test('боль задним числом: меняет только её, соседей и незнакомые поля не трогает', (t) => {
  t.mock.method(console, 'error', () => {})
  const recorder = createSetRecorder(1, 2)
  recorder.add(progress(1, 85), 0, WALL)
  const a = { ...createSession('a', setup, [recorder.result()!]), later: 'поле новой версии' }
  let stored = JSON.stringify([null, a, { ...a, id: 'b' }])
  const before = stored
  const storage = { getItem: () => stored, setItem: (_: string, v: string) => { stored = v } }
  assert.equal(savePain('a', 0, '  тянуло ', () => storage), 'saved')
  assert.deepEqual(JSON.parse(stored), [null, { ...a, pain: 0, pain_comment: 'тянуло' }, { ...a, id: 'b' }])
  assert.equal(savePain('a', null, '  ', () => storage), 'saved')
  assert.equal(stored, before)
  assert.equal(savePain('c', 5, '', () => storage), 'missing')
  assert.equal(stored, before)
  assert.equal(savePain('a', 5, '', () => ({ getItem: () => before, setItem: () => { throw new Error('quota') } })), 'failed')
  stored = '{битые'
  assert.equal(savePain('a', 5, '', () => storage), 'broken')
  assert.equal(stored, '{битые')
})

test('отдых: часы назад и сон телефона не ломают отсчёт', () => {
  const from = { wall: WALL, steady: 1000 }
  assert.equal(elapsed(from, { wall: WALL + 5000, steady: 6000 }), 5000)
  assert.equal(elapsed(from, { wall: WALL - 300_000, steady: 6000 }), 5000) // перевели назад
  assert.equal(elapsed(from, { wall: WALL + 40_000, steady: 2000 }), 40_000) // телефон спал
})

test('время словами', () => {
  assert.equal(formatDuration(45_400), '45 с')
  assert.equal(formatDuration(59_700), '1 мин 0 с')
  assert.equal(formatDuration(125_000), '2 мин 5 с')
})

test('адрес: предзаполняет выбор, неверное значение даёт ошибку', () => {
  assert.deepEqual(parseSetup('', PHRASES.ru), { exercise: null, side: 'right', goal: 10, sets: 1, rest: 60 })
  const search = setupToSearch('?model=lite&side=right', { ...setup, sets: 3, rest: 90 })
  assert.match(search, /model=lite/)
  assert.deepEqual(parseSetup(search, PHRASES.ru), { ...setup, sets: 3, rest: 90 })
  assert.deepEqual(parseSetup('?exercise=squat&side=left&reps=2', PHRASES.ru), setup) // старая ссылка
  const ask = setupToSearch('', { ...setup, side: null }) // «не выбрана» переживает перезагрузку
  assert.equal(parseSetup(ask, PHRASES.ru).side, null)
  assert.equal(searchWithoutExercise('?model=lite&exercise=squat&reps=5'), '?model=lite&reps=5')
  for (const bad of ['?side=up', '?reps=0', '?reps=51', '?reps=2.5', '?reps=x', '?exercise=nope', '?exercise=', '?sets=0', '?sets=21', '?sets=', '?rest=45', '?rest=']) {
    for (const T of Object.values(PHRASES)) assert.throws(() => parseSetup(bad, T), new RegExp(`«${bad.slice(1)}».*: .`))
  }
})

test('фигура: угол на рисунке равен углу упражнения', () => {
  for (const exercise of EXERCISES) {
    for (const side of ['left', 'right'] as const) {
      for (const angle of Object.values(poseAngles(exercise))) {
        const { work } = buildBody(exercise, side, angle)
        const [a, b, c] = exercise.targetLandmarks.map((j) => work[j])
        // Плечи шире бёдер, поэтому лицом угол к бедру отличается на несколько градусов
        const slack = exercise.cameraOrientation === 'front' ? 10 : 0.01
        const drawn = calcAngle(a, b, c)
        assert.ok(Math.abs(drawn - angle) <= slack, `${exercise.id} ${side}: ${drawn} вместо ${angle}`)
      }
    }
  }
})

test('маршруты: старые ссылки, вкладки, чужие параметры целы', () => {
  assert.deepEqual(parseRoute(''), { screen: 'home' })
  assert.deepEqual(parseRoute('?lang=kk&model=lite'), { screen: 'home' })
  assert.deepEqual(parseRoute('?exercise=squat&side=left&reps=2'), { screen: 'prepare' })
  assert.deepEqual(parseRoute('?exercise='), { screen: 'prepare' }) // ошибку покажет parseSetup
  assert.deepEqual(parseRoute('?reps=5'), { screen: 'exercises' }) // выбор с готовыми повторами, как раньше
  assert.deepEqual(parseRoute('?screen=session&id=a%26b'), { screen: 'session', id: 'a&b' })
  assert.deepEqual(parseRoute('?screen=workout'), { screen: 'home' }) // камеру ссылкой не открыть

  const from = '?lang=kk&debug=1&exercise=squat&side=left&reps=5&sets=2&rest=30'
  assert.equal(routeToSearch(from, { screen: 'home' }), '?lang=kk&debug=1')
  assert.equal(routeToSearch(from, { screen: 'exercises' }), '?lang=kk&debug=1&side=left&reps=5&sets=2&rest=30&screen=exercises')
  assert.equal(routeToSearch('?screen=session&id=a', { screen: 'home' }), '')
  for (const route of [{ screen: 'session', id: 'a&b' }, { screen: 'history' }, { screen: 'onboarding' }] as const) {
    assert.deepEqual(parseRoute(routeToSearch(from, route)), route)
  }
  assert.deepEqual(['home', 'profile', 'settings', 'workout'].map(isTab), [true, true, false, false])
})

test('с экрана ошибки уходим с чистым адресом: перезагрузка не вернёт ошибку', () => {
  for (const bad of ['?exercise=squat&reps=999&lang=kk', '?exercise=squat&reps=&lang=kk', '?exercise=&lang=kk', '?rest=7&side=up&sets=&lang=kk']) {
    assert.throws(() => parseSetup(bad, PHRASES.ru), bad)
    const next = routeToSearch(routeToSearch(bad, { screen: 'home' }), { screen: 'exercises' }) // так делает go() в App
    assert.equal(next, '?lang=kk&screen=exercises')
    assert.equal(parseSetup(next, PHRASES.ru).goal, 10)
  }
})

test('как в прошлый раз: выбор из записи, незнакомое упражнение не роняет', () => {
  const recorder = createSetRecorder(1, 2)
  recorder.add(progress(1, 85), 0, WALL)
  const session = createSession('a', setup, [recorder.result()!])
  assert.deepEqual(setupFromSession(session), { exercise: EXERCISES[0], side: 'left', goal: 2, sets: 1, rest: 60 })
  assert.equal(setupFromSession({ ...session, sets: [{ ...session.sets[0], goal: 999 }] })?.goal, 50)
  assert.equal(setupFromSession({ ...session, exercise_id: 'plank' }), null)
  assert.equal(setupFromSession(createSession('a', { ...setup, sets: 3 }, [recorder.result()!]))?.sets, 3) // бросил после первого
  assert.equal(setupFromSession({ ...session, rest: 90 })?.rest, 90)
  for (const rest of [undefined, 0, 45, NaN, '90' as unknown as number, null as unknown as number]) {
    assert.equal(setupFromSession({ ...session, rest })?.rest, 60, `${rest}`) // старая или странная запись
  }
  const { planned_sets: _, ...old } = session
  for (const planned_sets of [undefined, 0, 1.5, 1e9, '3' as unknown as number]) {
    assert.equal(setupFromSession({ ...old, planned_sets })?.sets, 1, `${planned_sets}`) // старая или странная запись
  }
  assert.equal(exerciseName(PHRASES.ru, 'plank'), 'plank')
  assert.equal(exerciseName(PHRASES.ru, 'squat'), 'Приседание')
})

test('план из списка: свой у каждого упражнения, чужой не подходит', () => {
  const [squat, arm] = EXERCISES
  const recorder = createSetRecorder(1, 7)
  recorder.add(progress(1, 85), 0, WALL)
  const record = (change: Partial<Session>) => ({ ...createSession('a', { ...setup, goal: 7, sets: 3, rest: 90 }, [recorder.result()!]), ...change })
  const sorted = [record({ exercise_id: arm.id }), record({ exercise_id: arm.id, side: 'right', rest: 30 })]
  const T = PHRASES.ru
  assert.deepEqual(planFor(arm, sorted, '', T), { exercise: arm, side: 'left', goal: 7, sets: 3, rest: 90 }) // последняя, а не любая
  assert.deepEqual(planFor(squat, sorted, '?screen=exercises', T), { exercise: squat, side: null, goal: 10, sets: 1, rest: 60 })
  // Ссылка на список с готовыми числами важнее записей, но только в том, что в ней есть
  assert.deepEqual(planFor(arm, sorted, '?reps=5', T), { exercise: arm, side: 'left', goal: 5, sets: 3, rest: 90 })
  assert.deepEqual(planFor(squat, [], '?reps=5&sets=2', T), { exercise: squat, side: null, goal: 5, sets: 2, rest: 60 })
  assert.equal(planFor(squat, [], '?side=right', T).side, 'right')
})

test('русские числа: 1 подход, 3 подхода, 12 тренировок', () => {
  const { plan, workouts, reps, daysIn4Weeks } = PHRASES.ru
  assert.deepEqual([1, 3, 5, 21].map((n) => plan(n, 10)), ['1 подход по\u00a010', '3 подхода по\u00a010', '5 подходов по\u00a010', '21 подход по\u00a010'])
  assert.deepEqual([0, 1, 2, 12, 22].map(workouts), ['тренировок', 'тренировка', 'тренировки', 'тренировок', 'тренировки'])
  assert.deepEqual([1, 4, 11].map(reps), ['повтор', 'повтора', 'повторов'])
  assert.equal(daysIn4Weeks(2), '2 дня за последние 4 недели')
})
