import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseExercise } from '../src/cv/exercise.ts'
import { EXERCISES, findExercise } from '../src/cv/exercises.ts'
import { measure } from '../src/cv/measure.ts'
import { createRepCounter } from '../src/cv/repCounter.ts'
import { person } from './person.ts'

const squat = findExercise('squat')

test('все упражнения переживают путь через JSON из базы', () => {
  for (const e of EXERCISES) assert.deepEqual(parseExercise(JSON.parse(JSON.stringify(e))), e)
})

test('ошибки в настройках видны сразу', () => {
  const bad = (change: object, message: RegExp) =>
    assert.throws(() => parseExercise({ ...squat, ...change }), message)
  bad({ targetLandmarks: ['hip', 'kneee', 'ankle'] }, /неизвестный сустав «kneee»/)
  bad({ targetLandmarks: ['hip', 'knee'] }, /три сустава/)
  bad({ angleThresholds: { rest: 100, target: 100 } }, /отличаться/)
  bad({ angleThresholds: { rest: 200, target: 100 } }, /от 0 до 180/)
  bad({ angleThresholds: { rest: 160 } }, /target/)
  bad({ cameraOrientation: 'back' }, /side или front/)
  bad({ minRepMs: '800' }, /minRepMs/)
  bad({ maxRepMs: '15000' }, /maxRepMs/)
  bad({ maxRepMs: 15 }, /maxRepMs/)
  bad({ formRules: undefined }, /formRules/)
  bad({ formRules: [{ id: 'x', cue: 'x', effect: 'hint', kind: 'lean' }] }, /formRules\.x\.max/)
  bad({ formRules: [null] }, /formRules/)
  assert.throws(() => parseExercise(null), /нет поля id/)
  assert.throws(() => findExercise('jump'), /Есть: squat/)
})

test('новое упражнение (сгибание локтя) добавляется только данными', () => {
  const curl = parseExercise({
    id: 'elbow', name: 'Сгибание локтя', targetLandmarks: ['shoulder', 'elbow', 'wrist'],
    angleThresholds: { rest: 150, target: 70 }, cameraOrientation: 'side', rom: 'flexion',
    minRepMs: 500, cues: { short: 'Сильнее', rest: 'Выпрямите руку' }, formRules: [],
  })
  const next = createRepCounter(curl)
  let state = next(null, 0)
  for (let i = 0; i <= 120; i++) {
    const angle = 115 + 55 * Math.cos((i / 60) * 2 * Math.PI) // 170° → 60° → 170°, два раза
    state = next(measure(person({ elbow: angle }), curl, 'right', 480, 640), 1000 + i * 33)
  }
  assert.equal(state.reps, 2)
  assert.ok(Math.abs(state.bestRom! - 120) <= 1)
})
