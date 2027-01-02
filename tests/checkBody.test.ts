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

test('рабочая сторона закрыта телом: повернуться, а обрезана кадром: шагнуть в центр', () => {
  const change = (look: 'left' | 'right', ids: number[], to: object) =>
    person({ look }).map((p, i) => (ids.includes(i) ? { ...p, ...to } : p))
  const hidden = { visibility: 0.3 }
  for (const ids of [[26, 28], [12, 26, 28], [24, 26, 28]]) assert.equal(check(change('left', ids, hidden)), 'wrong-side')
  assert.equal(check(change('left', [12, 28], { x: -0.1, visibility: 0.3 })), 'cut-off')
  // Стоит верно, но стопу не видно: разворачивать нельзя
  assert.equal(check(change('right', [12, 28], hidden)), 'cut-off')
  const straight = change('right', [12, 28], hidden) // нос по центру: каким боком стоит, неясно
  straight[0].x = straight[7].x
  assert.equal(check(straight), 'cut-off')
})

test('наклон лицом: прямо это 0°, влево и вправо одинаково', () => {
  for (const side of ['left', 'right'] as const) {
    for (const lean of [-15, -5, 0, 5, 15]) {
      const seen = measure(person({ look: 'front', lean }), armRaise, side, 480, 640)!.checks[1]!
      assert.ok(Math.abs(seen - Math.abs(lean)) < 0.5, `${side} ${lean}°: ${seen}`)
    }
  }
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

test('рука направлена в камеру: угла не видно, повтор вперёд вместо стороны не насчитать', () => {
  // Локоть в кадре почти на плече, чуть выше: по картинке это «рука поднята на 170°»
  const pose = person({ look: 'front' })
  pose[14] = { ...pose[12], y: pose[12].y - 0.02 }
  assert.equal(measure(pose, armRaise, 'right', 480, 640), null)
  // Рука в сторону и немного вперёд ещё видна: плечо короче на треть
  pose[14] = { ...pose[12], x: pose[12].x - 40 / 480 }
  assert.ok(Math.abs(measure(pose, armRaise, 'right', 480, 640)!.angle - 90) < 10)
})
