import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calcAngle } from '../src/cv/angle.ts'
import { EXERCISES } from '../src/cv/exercises.ts'
import { buildBody, poseAngles } from '../src/figure.ts'
import { createSession, createSetRecorder, formatDuration, saveSession } from '../src/session.ts'
import { parseSetup, searchWithoutExercise, setupToSearch } from '../src/setup.ts'

const progress = (reps: number, lastRom: number | null, missed = 0, bestAttempt = lastRom) => ({ reps, lastRom, missed, bestAttempt })
const setup = { exercise: EXERCISES[0], side: 'left' as const, goal: 2 }
const WALL = Date.UTC(2026, 0, 1)

test('подход: ROM каждого повтора, время без паузы, статус', () => {
  const recorder = createSetRecorder(2)
  recorder.add(progress(0, null), 1000, WALL)
  recorder.add(progress(1, 85), 1500, WALL + 500)
  recorder.add(progress(1, 85), 2000, WALL + 1000)
  recorder.add(progress(1, 85, 1, 90), 62_000, WALL + 61_000) // минута паузы
  recorder.add(progress(2, 85, 1, 90), 62_500, WALL + 61_500) // та же амплитуда, но новый повтор
  const session = createSession('id', setup, recorder.result()!)
  assert.deepEqual(session, {
    id: 'id', exercise_id: 'squat', exercise_version: 1, side: 'left',
    started_at: '2026-01-01T00:00:00.000Z', ended_at: '2026-01-01T00:01:01.500Z',
    duration_ms: 1500, status: 'completed', pain: null, pain_comment: null,
    sets: [{ n: 1, goal: 2, reps: 2, duration_ms: 1500, rom: [85, 85], missed: 1, best_attempt: 90 }],
  })
})

test('подход: часы перевели назад, конец не раньше начала', () => {
  const recorder = createSetRecorder(2)
  recorder.add(progress(0, null), 0, WALL)
  recorder.add(progress(1, 85), 500, WALL - 3_600_000)
  const { startedAt, endedAt } = recorder.result()!
  assert.equal(endedAt, startedAt)
})

test('подход: без попыток итогов нет, с одной попыткой есть', () => {
  const recorder = createSetRecorder(2)
  assert.equal(recorder.result(), null)
  recorder.add(progress(0, null), 0, WALL)
  assert.equal(recorder.result(), null)
  recorder.add(progress(0, null, 1, 60), 30, WALL)
  assert.equal(createSession('id', setup, recorder.result()!).status, 'stopped')
})

test('сохранение: без дублей, чужие данные не затираются, ошибка видна', (t) => {
  t.mock.method(console, 'error', () => {})
  let stored: string | null = null
  const storage = { getItem: () => stored, setItem: (_: string, v: string) => { stored = v } }
  const recorder = createSetRecorder(2)
  recorder.add(progress(1, 85), 0, WALL)
  const session = createSession('a', setup, recorder.result()!)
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

test('время словами', () => {
  assert.equal(formatDuration(45_400), '45 с')
  assert.equal(formatDuration(59_700), '1 мин 0 с')
  assert.equal(formatDuration(125_000), '2 мин 5 с')
})

test('адрес: предзаполняет выбор, неверное значение даёт ошибку', () => {
  assert.deepEqual(parseSetup(''), { exercise: null, side: 'right', goal: 10 })
  const search = setupToSearch('?model=lite&side=right', setup)
  assert.match(search, /model=lite/)
  assert.deepEqual(parseSetup(search), setup)
  assert.equal(searchWithoutExercise('?model=lite&exercise=squat&reps=5'), '?model=lite&reps=5')
  for (const bad of ['?side=up', '?reps=0', '?reps=51', '?reps=2.5', '?reps=x', '?exercise=nope']) {
    assert.throws(() => parseSetup(bad), /«/)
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
