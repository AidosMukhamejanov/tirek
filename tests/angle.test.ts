import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calcAngle } from '../src/cv/angle.ts'

const knee = { x: 0, y: 0 }

test('прямая нога: 180°', () => {
  assert.equal(Math.round(calcAngle({ x: 0, y: -1 }, knee, { x: 0, y: 1 })), 180)
})

test('прямой угол в обе стороны: 90°', () => {
  assert.equal(Math.round(calcAngle({ x: 0, y: -1 }, knee, { x: 1, y: 0 })), 90)
  assert.equal(Math.round(calcAngle({ x: 0, y: -1 }, knee, { x: -1, y: 0 })), 90)
})

test('переход через ±180° не даёт угол больше развёрнутого', () => {
  assert.equal(Math.round(calcAngle({ x: -1, y: 0.1 }, knee, { x: -1, y: -0.1 })), 11)
})
