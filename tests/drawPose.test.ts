import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSkeletonPainter } from '../src/cv/drawPose.ts'
import { findExercise } from '../src/cv/exercises.ts'
import { person } from './person.ts'

// Холст, который только запоминает вызовы
function fakeCanvas() {
  const calls: { name: string; args: unknown[]; color?: unknown }[] = []
  const state: Record<string, unknown> = { canvas: { width: 480, height: 640 } }
  const ctx = new Proxy(state, {
    get: (_, name: string) => state[name] ?? ((...args: unknown[]) => void calls.push({ name, args, color: state.strokeStyle })),
    set: (_, name: string, value) => ((state[name] = value), true),
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls }
}
const colors = (calls: { name: string; color?: unknown }[]) => new Set(calls.filter((c) => c.name === 'stroke').map((c) => c.color))

test('старый вызов без новых параметров рисует скелет цветом состояния', () => {
  const { ctx, calls } = fakeCanvas()
  const paint = createSkeletonPainter(ctx)
  paint(person(), false)
  assert.ok(colors(calls).has('#00E676') && !colors(calls).has('#FF5252'))
  calls.length = 0
  paint(person(), true)
  assert.ok(colors(calls).has('#FF5252') && !colors(calls).has('#00E676'))
})

test('дуга заполняется к цели, ошибку видно не только по цвету, чисел NaN нет', () => {
  for (const [id, look, atRest, atTarget] of [['squat', 'right', 160, 100], ['knee-flexion', 'right', 160, 100], ['arm-raise', 'front', 30, 80]] as const) {
    const { ctx, calls } = fakeCanvas()
    const paint = createSkeletonPainter(ctx, { exercise: findExercise(id), side: 'right' })
    const pose = person({ look, thigh: [50, 50], knee: [90, 90] })
    if (id === 'arm-raise') pose[14] = { ...pose[12], x: pose[12].x - 60 / 480 }
    const arcs = (angle: number, mistake = false) => {
      calls.length = 0
      paint(pose, mistake, angle)
      for (const c of calls) for (const v of c.args) assert.ok(typeof v !== 'number' || Number.isFinite(v), `${id}: ${c.name}(${c.args})`)
      return calls.filter((c) => c.name === 'arc').map((c) => Math.abs((c.args[4] as number) - (c.args[3] as number)))
    }
    assert.equal(arcs(atRest).length, 2, id) // дорожка и сустав, пройденного пути ещё нет
    const [track, done] = arcs((atRest + atTarget) / 2)
    assert.ok(Math.abs(done / track - 0.5) < 0.01, id)
    const [all, full] = arcs(atTarget)
    assert.ok(Math.abs(full / all - 1) < 0.01, id)
    const strokes = calls.filter((c) => c.name === 'stroke').length
    arcs(atTarget, true)
    assert.ok(calls.filter((c) => c.name === 'stroke').length > strokes, id) // добавился «!»
  }
})

test('невидимая рабочая конечность: дуги и сустава нет', () => {
  const { ctx, calls } = fakeCanvas()
  const pose = person({ thigh: [50, 50], knee: [90, 90] })
  pose[28].visibility = 0.2
  createSkeletonPainter(ctx, { exercise: findExercise('squat'), side: 'right' })(pose, false, 90)
  assert.equal(calls.filter((c) => c.name === 'arc').length, 0)
})
