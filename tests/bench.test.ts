import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jointAngle, type Side } from '../src/cv/angle.ts'
import * as calibration from '../src/cv/calibration.ts'
import * as checkBody from '../src/cv/checkBody.ts'
import * as exercises from '../src/cv/exercises.ts'
import * as measure from '../src/cv/measure.ts'
import * as repCounter from '../src/cv/repCounter.ts'
import * as stabilizer from '../src/cv/stabilizer.ts'
import { HEIGHT, WIDTH } from '../tools/bench/body.ts'
import { createNoise, createRng } from '../tools/bench/noise.ts'
import { GOALS, KINDS, SCENARIOS } from '../tools/bench/scenarios.ts'
import { selfCheck, simulate } from '../tools/bench/simulate.ts'

const engine = { ...calibration, ...checkBody, ...exercises, ...measure, ...repCounter, ...stabilizer }
const style = { profile: 'cosine', build: { thigh: 0.76, shank: 0.75, arm: 0.54 }, thighShare: 0.6, leanShare: 0.3, elbow: 8 } as const
const run = (id: string, kind: (typeof KINDS)[number], side: Side, fps: number) =>
  simulate(engine, SCENARIOS.find((s) => s.id === id)!, kind, side, fps, 'main', 0)

test('стенд: угол нарисованного тела и в пространстве, и в кадре равен заданному', () => {
  for (const kind of KINDS) for (const side of ['left', 'right'] as Side[]) for (const way of [0, 30, 60]) {
    const [asked, real, pose] = selfCheck(kind, side, way, style)
    assert.ok(Math.abs(asked - real) < 0.1, `${kind} ${asked} ${real}`)
    assert.ok(Math.abs(asked - jointAngle(pose, [...GOALS[kind].joints], side, WIDTH, HEIGHT)!) < 0.5)
  }
})

test('стенд: угол колена в движении дрожит как на живой записи, около 3°', () => {
  const [clean, , pose] = selfCheck('squat', 'right', 60, style)
  const noise = createNoise(createRng('test'), { level: 1, memory: 130, outliers: 0, swaps: 0, swapMs: [60, 260], flicker: 0, light: 1 })
  let sum = 0
  for (let i = 0; i < 5000; i++) {
    const moving = pose.map((p) => ({ ...p, x: p.x + (i % 2) * 0.03 }))
    sum += (jointAngle(noise(moving, 33, 'left', false), ['hip', 'knee', 'ankle'], 'right', WIDTH, HEIGHT)! - clean) ** 2
  }
  const spread = Math.sqrt(sum / 5000)
  assert.ok(spread > 2.5 && spread < 3.5, `${spread}`)
})

test('стенд: честные повторы засчитаны, чужие движения нет', () => {
  for (const fps of [10, 30]) for (const kind of KINDS) {
    const usual = run('usual', kind, 'right', fps)
    assert.deepEqual([usual.valid, usual.missed, usual.extra, usual.double], [5, 0, 0, 0])
    assert.equal(run('x-bend', kind, 'right', fps).extra, 0)
  }
  assert.equal(run('x-reach', 'arm-raise', 'right', 30).extra, 0)
})
