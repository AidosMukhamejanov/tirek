import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jointAngle } from '../src/cv/angle.ts'
import { createStabilizer } from '../src/cv/stabilizer.ts'
import { person } from './person.ts'

for (const fps of [10, 15, 30]) {
  test(`ноги сгибаются поочерёдно, ${fps} FPS: защита скелета не меняет их местами и не тормозит`, () => {
    const stabilize = createStabilizer()
    for (let t = 0; t <= 6000; t += 1000 / fps) {
      const bend = (from: number) => 45 * (1 - Math.cos((2 * Math.PI * Math.max(0, (t % 1000) - from)) / 500)) * (t % 1000 >= from && t % 1000 < from + 500 ? 1 : 0)
      const [left, right] = [bend(0), bend(500)]
      const pose = stabilize(person({ knee: [left, right] }), 480, 640, 5000 + t)!
      for (const [side, knee] of [['left', left], ['right', right]] as const) {
        const angle = jointAngle(pose, ['hip', 'knee', 'ankle'], side, 480, 640)!
        assert.ok(Math.abs(180 - knee - angle) < 1, `${side}, ${t} мс: ${angle}, а не ${180 - knee}`)
      }
    }
  })
}
