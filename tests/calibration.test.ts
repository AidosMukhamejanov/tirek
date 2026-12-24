import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCalibration } from '../src/cv/calibration.ts'
import type { BodyCheck } from '../src/cv/checkBody.ts'

// Прогоняет отрезки [проверка, длительность в мс] при 20 кадрах в секунду
function start() {
  const next = createCalibration()
  let time = 5000
  return (check: BodyCheck, ms: number) => {
    let state = next(check, time)
    for (const end = time + ms; time < end; ) state = next(check, (time += 50))
    return state
  }
}

test('верная поза ведёт к отсчёту 3, 2, 1 и тренировке', () => {
  const run = start()
  assert.equal(run('ok', 900).phase, 'position')
  assert.deepEqual(run('ok', 150), { phase: 'countdown', check: 'ok', count: 3 })
  assert.equal(run('ok', 1000).count, 2)
  assert.equal(run('ok', 1000).count, 1)
  assert.equal(run('ok', 1000).phase, 'workout')
})

test('мигание короче 0.4 с не сбивает отсчёт', () => {
  const run = start()
  run('ok', 2000)
  assert.equal(run('cut-off', 300).phase, 'countdown')
})

test('поза потеряна: подсказка, а затем отсчёт заново с 3', () => {
  const run = start()
  run('ok', 3500)
  assert.deepEqual(run('not-side', 500), { phase: 'position', check: 'not-side', count: 0 })
  assert.deepEqual(run('ok', 1050), { phase: 'countdown', check: 'ok', count: 3 })
})

test('человек ушёл: снова поиск', () => {
  const run = start()
  run('ok', 2000)
  assert.equal(run('no-body', 500).phase, 'search')
})

test('свёрнутая вкладка не доматывает отсчёт', () => {
  const next = createCalibration()
  for (let t = 5000; t <= 6500; t += 50) next('ok', t)
  assert.equal(next('ok', 6500).phase, 'countdown')
  assert.equal(next('ok', 60000).phase, 'search')
})
