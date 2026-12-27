import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStopwatch } from '../src/cv/stopwatch.ts'

test('секундомер: считает подряд, сбрасывается сам и не засчитывает скрытую вкладку', () => {
  const next = createStopwatch()
  let time = 5000
  const run = (on: boolean, ms: number) => {
    let passed = 0
    for (const end = time + ms; time < end; ) passed = next(on, (time += 50))
    return passed
  }
  assert.equal(run(true, 3050), 3000)
  assert.equal(run(false, 50), 0) // камера ожила
  assert.equal(run(true, 2050), 2000)
  time += 60_000 // свернули на минуту
  assert.equal(run(true, 50), 0)
  assert.equal(run(true, 1000), 1000)
})
