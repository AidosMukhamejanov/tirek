import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Exercise } from '../src/cv/exercise.ts'
import { EXERCISES, findExercise } from '../src/cv/exercises.ts'
import { applySettings, outsidePainFree, type PatientSettings } from '../src/cv/patientSettings.ts'
import { createRepCounter } from '../src/cv/repCounter.ts'

const squat = findExercise('squat')
const armRaise = findExercise('arm-raise')

// Три повтора от угла from до угла to и обратно, исходное положение дрожит на ±2°. other: вторая нога делает то же
function reps(exercise: Exercise, from: number, to: number, fps: number, other = false) {
  const next = createRepCounter(exercise)
  let state = next(null, 0)
  for (let i = 0; i <= 9.5 * fps; i++) {
    const t = i / fps
    const k = t < 9 && t % 3 > 1 ? (1 - Math.cos((t % 3) * Math.PI - Math.PI)) / 2 : 0
    const angle = from + (to - from) * k + (i % 2 ? 2 : -2) * (1 - k)
    const checks = exercise.formRules.map((r) => (other && r.kind === 'angle' && r.otherSide ? angle : null))
    state = next({ angle, checks }, 1000 + t * 1000)
  }
  return state.reps
}

test('без настроек упражнение то же самое', () => {
  for (const e of EXERCISES) {
    assert.deepEqual(applySettings(e, {}), e)
    // Пустые поля из базы приходят как null
    const empty = { startAngle: null, painFreeFrom: null, painFreeTo: null, targetAngle: null, maxRepMs: null }
    assert.deepEqual(applySettings(e, empty as unknown as PatientSettings), e)
  }
})

test('настройки перекрывают упражнение, а само оно не меняется', () => {
  const before = structuredClone(squat)
  const e = applySettings(squat, { startAngle: 156, targetAngle: 120, maxRepMs: 40_000 })
  assert.deepEqual([e.angleThresholds, e.maxRepMs], [{ rest: 146, target: 120 }, 40_000])
  assert.deepEqual(applySettings(armRaise, { startAngle: 35 }).angleThresholds, { rest: 45, target: 80 })
  assert.deepEqual(squat, before)
})

test('исходный угол только смягчает порог покоя: ровнее обычного не требуем', () => {
  assert.equal(applySettings(squat, { startAngle: 178 }).angleThresholds.rest, 160)
  assert.equal(applySettings(armRaise, { startAngle: 5 }).angleThresholds.rest, 30)
})

for (const fps of [10, 15, 30]) {
  test(`${fps} FPS: пациент с исходным 156° (рука 35°) получает повторы`, () => {
    assert.equal(reps(squat, 156, 90, fps), 0)
    assert.equal(reps(applySettings(squat, { startAngle: 156 }), 156, 90, fps), 3)
    assert.equal(reps(armRaise, 35, 90, fps), 0)
    assert.equal(reps(applySettings(armRaise, { startAngle: 35 }), 35, 90, fps), 3)
  })

  test(`${fps} FPS: цель врача мельче обычной, приседы на двух ногах засчитаны, на одной нет`, () => {
    for (const targetAngle of [120, 135, 140]) {
      const e = applySettings(squat, { targetAngle })
      assert.equal(reps(e, 172, targetAngle - 3, fps, true), 3, `цель ${targetAngle}°`)
      assert.equal(reps(e, 172, targetAngle + 6, fps, true), 0)
      const next = createRepCounter(e)
      let state = next(null, 0)
      for (let t = 0; t <= 4000; t += 1000 / fps) {
        const angle = 172 - (172 - targetAngle + 10) * (1 - Math.cos((t / 2000) * Math.PI)) / 2
        state = next({ angle, checks: [null, 172] }, 1000 + t)
      }
      assert.deepEqual([state.reps, state.missed], [0, 1])
    }
  })
}

test('цель глубже обычной не ужесточает правило второй ноги', () => {
  const e = applySettings(squat, { targetAngle: 80 })
  const next = createRepCounter(e)
  let state = next(null, 0)
  for (let t = 0; t <= 4400; t += 33) {
    const angle = 130 + 45 * Math.cos((t / 2000) * Math.PI) // 175° → 85°: до цели не хватает
    state = next({ angle: angle - (t > 1000 && t < 3000 ? 10 : 0), checks: [null, 135] }, 1000 + t)
  }
  assert.deepEqual([state.reps, state.error], [1, null])
})

test('ошибки в настройках видны сразу', () => {
  const bad = (e: Exercise, s: object, message: RegExp) => assert.throws(() => applySettings(e, s), message)
  bad(squat, { startAngle: '156' }, /startAngle должен быть числом от 0 до 180/)
  bad(squat, { targetAngle: NaN }, /targetAngle/)
  bad(squat, { painFreeFrom: 170, painFreeTo: 200 }, /painFreeTo/)
  bad(squat, { painFreeFrom: 170 }, /painFreeFrom и painFreeTo/)
  bad(squat, { painFreeTo: 90 }, /painFreeFrom и painFreeTo/)
  bad(squat, { targetAngle: 175 }, /меньше.*на 20°/) // не в ту сторону: это уже подъём
  bad(squat, { targetAngle: 145 }, /меньше.*на 20°/) // ход слишком короткий
  bad(squat, { startAngle: 95 }, /меньше.*на 20°/) // стартует уже за целью
  bad(armRaise, { targetAngle: 20 }, /больше.*на 20°/)
  bad(squat, { maxRepMs: 15 }, /maxRepMs/) // секунды вместо миллисекунд
  bad(squat, { maxRepMs: '15000' }, /maxRepMs/)
  assert.throws(() => applySettings(squat, null as unknown as PatientSettings), /настройки/)
})

test('цель за безболезненным диапазоном это признак для врача, а не ошибка и не новая цель', () => {
  const range = { painFreeFrom: 170, painFreeTo: 110 }
  assert.deepEqual(applySettings(squat, range), squat)
  assert.equal(outsidePainFree(squat, range), true) // обычная цель 100° глубже
  assert.equal(outsidePainFree(squat, { ...range, targetAngle: 110 }), false)
  assert.equal(outsidePainFree(squat, { painFreeFrom: 110, painFreeTo: 170, targetAngle: 105 }), true)
  assert.equal(outsidePainFree(squat, { targetAngle: 60 }), false) // диапазон не задан: судить не о чем
})
