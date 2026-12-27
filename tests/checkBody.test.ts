import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Side } from '../src/cv/angle.ts'
import { checkBody } from '../src/cv/checkBody.ts'
import { findExercise } from '../src/cv/exercises.ts'
import { measure } from '../src/cv/measure.ts'
import { person } from './person.ts'

const squat = findExercise('squat')
const armRaise = findExercise('arm-raise')
const check = (pose: Parameters<typeof checkBody>[0], exercise = squat, side: Side = 'right') =>
  checkBody(pose, 480, 640, exercise, side)

test('присед: нужен вид сбоку и рабочая сторона ближе к камере', () => {
  assert.equal(check(undefined), 'no-body')
  assert.equal(check(person()), 'ok')
  assert.equal(check(person({ look: 'front' })), 'not-side')
  assert.equal(check(person({ look: 'back' })), 'not-side')
  assert.equal(check(person({ look: 'left' })), 'wrong-side')
  assert.equal(check(person({ look: 'left' }), squat, 'left'), 'ok')
})

test('подъём руки: лицом, но не спиной и не боком', () => {
  assert.equal(check(person({ look: 'front' }), armRaise), 'ok')
  assert.equal(check(person({ look: 'back' }), armRaise), 'not-front')
  assert.equal(check(person(), armRaise), 'not-front')
})

test('дальняя нога закрыта телом: присед это не блокирует', () => {
  const pose = person()
  for (const i of [25, 27]) pose[i].visibility = 0.3
  assert.equal(check(pose), 'ok')
  assert.deepEqual(measure(pose, squat, 'right', 480, 640), { angle: 180, checks: [0, null] })
})

test('слишком близко и не в центре', () => {
  assert.equal(check(person({ scale: 1.9 })), 'too-close')
  assert.equal(check(person({ dx: -240, look: 'right' }).map((p, i) => (i === 28 || i === 27 ? { ...p, x: -0.1 } : p))), 'cut-off')
})

test('неверный ракурс или невидимый сустав: мерить нечего', () => {
  assert.equal(measure(person({ look: 'front' }), squat, 'right', 480, 640), null)
  const pose = person()
  pose[26].visibility = 0.2
  assert.equal(measure(pose, squat, 'right', 480, 640), null)
})
