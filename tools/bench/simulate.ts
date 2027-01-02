import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { JOINTS, type Side } from '../../src/cv/angle.ts'
import type * as Calibration from '../../src/cv/calibration.ts'
import type * as CheckBody from '../../src/cv/checkBody.ts'
import type * as Exercises from '../../src/cv/exercises.ts'
import type * as Measure from '../../src/cv/measure.ts'
import type * as RepCounter from '../../src/cv/repCounter.ts'
import type * as Stabilizer from '../../src/cv/stabilizer.ts'
import { body, HEIGHT, project, trueAngle, WIDTH, type Camera } from './body.ts'
import { between, createNoise, createRng } from './noise.ts'
import { GOALS, lengthOf, rangeOf, stanceAt, standWay, wayAt, type Kind, type Move, type Scenario, type Style } from './scenarios.ts'

export type Engine = typeof Calibration & typeof CheckBody & typeof Exercises & typeof Measure & typeof RepCounter & typeof Stabilizer

export type Set = 'main' | 'holdout'
export const FPS: Record<Set, (number | 'uneven')[]> = { main: [10, 15, 24, 30, 'uneven'], holdout: [10, 12, 20, 27, 'uneven'] }

export type Score = {
  valid: number // честных повторов
  missed: number
  extra: number // счёт там, где повтора не было
  double: number
  unsure: number // повторы с пропажей дольше 0.5 с: движок вправе бросить
  unsureLost: number
  rom: number[] // насчитал минус настоящая, градусы
  delay: number[] // мс от настоящего возврата в исходное до счёта
  hinted: number // честных засчитанных повторов, рядом с которыми горела подсказка
  attempts: number // «незасчитанных попыток» там, где упражнения не делали
  notStarted: number // калибровка не пустила к тренировке
}
export const emptyScore = (): Score =>
  ({ valid: 0, missed: 0, extra: 0, double: 0, unsure: 0, unsureLost: 0, rom: [], delay: [], hinted: 0, attempts: 0, notStarted: 0 })

const FROM = 1000 // первое движение начинается через секунду после отсчёта
const GIVE_UP = -30_000 // столько ждём, пока калибровка пустит к тренировке

export function simulate(engine: Engine, scenario: Scenario, kind: Kind, side: Side, fps: number | 'uneven', set: Set, seed: number): Score {
  const rng = createRng([scenario.id, kind, side, fps, set === 'main' ? set : 'holdout-3', seed].join('|')) // 3: прежние отложенные наборы уже видели
  const holdout = set === 'holdout'
  // Отложенный набор: другое тело, другая манера двигаться, другая «память» шума и сила
  const style: Style = holdout
    ? { profile: 'jerk', build: { thigh: between(rng, 0.68, 0.84), shank: between(rng, 0.68, 0.84), arm: between(rng, 0.48, 0.6) }, thighShare: between(rng, 0.52, 0.7), leanShare: between(rng, 0.2, 0.42), elbow: between(rng, 2, 14) }
    : { profile: 'cosine', build: { thigh: 0.76, shank: 0.75, arm: 0.54 }, thighShare: 0.6, leanShare: 0.3, elbow: 8 }
  const noise = { level: 1, memory: 130, outliers: 0, swaps: 0, swapMs: [60, 260] as [number, number], flicker: 0, light: 1, ...scenario.noise }
  if (holdout) {
    noise.level *= between(rng, 0.8, 1.25)
    noise.memory = between(rng, 80, 220)
    noise.outliers *= 1.5
    noise.swaps *= 1.3
    if (noise.light < 1) noise.light = 0.7
  }
  const camera: Camera = { distance: between(rng, 4.8, 5.8), height: 1.4, pitch: 0, roll: 0, ...scenario.camera?.(rng) }
  const yaw = scenario.yaw?.(rng) ?? 0
  const drift = scenario.drift?.(rng, kind)
  const moves = scenario.moves(rng, kind)
  const starts: number[] = []
  let end = FROM
  for (const m of moves) {
    starts.push(end)
    end += lengthOf(m)
  }
  const phaseAt = (m: Move, from: number) => {
    const parts = [m.down, m.hold, m.up, m.gap]
    const n = Math.floor(from)
    return parts.slice(0, n).reduce((a, b) => a + b, 0) + (from - n) * parts[n]
  }
  const drops = (scenario.drops?.(rng, moves) ?? []).map((d) => {
    const from = starts[d.move] + phaseAt(moves[d.move], d.from)
    return { ...d, from, to: from + d.ms }
  })

  // Что должно получиться. Повтор честный: дошёл до цели и вернулся. Не вернулся: продолжается в следующем
  const range = rangeOf(kind)
  const rest = standWay(kind)
  const before = (i: number) => {
    const last = moves[i - 1]
    return moves[i].name ? 0 : last && !last.name ? last.back : rest
  }
  let deepest = 0
  let began = 0
  const truth = moves.map((m, i) => {
    if (m.name) return { expect: 0, rom: 0, back: 0 }
    if (!deepest) began = starts[i]
    deepest = Math.max(deepest, m.depth)
    if (m.back > 0) return { expect: 0, rom: 0, back: 0 }
    const top = deepest
    deepest = 0
    const upAt = m.down + m.hold
    let [lo, hi] = [upAt, upAt + m.up]
    for (let n = 0; n < 20; n++) {
      const mid = (lo + hi) / 2
      if (wayAt(m, before(i), mid, style) > 0) lo = mid
      else hi = mid
    }
    const back = starts[i] + hi
    const unsure = drops.some((d) => d.ms > 500 && d.from < back + 100 && d.to > began)
    const angle = GOALS[kind].rest + Math.sign(GOALS[kind].target - GOALS[kind].rest) * top
    const jerk = m.down + m.hold + m.up < GOALS[kind].min
    return { expect: top < range || jerk ? 0 : unsure ? null : 1, rom: GOALS[kind].flexion ? 180 - angle : angle, back }
  })

  const exercise = engine.findExercise(kind)
  const stabilize = engine.createStabilizer()
  const calibrate = engine.createCalibration()
  const count = engine.createRepCounter(exercise)
  const blur = createNoise(rng, noise)
  const far: Side | null = kind === 'arm-raise' ? null : side === 'right' ? 'left' : 'right'

  const counts = moves.map(() => 0)
  const hints = moves.map(() => false)
  const score = emptyScore()
  // До нуля стоит и ждёт отсчёта, ноль: тренировка началась. shift переводит в часы движка: они идут без скачков
  let [working, reps, missed, time, index, shift] = [false, 0, 0, GIVE_UP, -1, 40_000]
  const step = () => {
    if (fps !== 'uneven') return (1000 / fps) * between(rng, 0.92, 1.08)
    return rng() < 0.03 ? between(rng, 250, 400) : between(rng, 33, 120)
  }
  while (working ? time < end + 800 : time < 0) {
    let dt = step()
    const stall = working && drops.find((d) => d.stall && time + dt >= d.from && time + dt < d.to)
    if (stall) dt = stall.to - time
    time += dt
    while (index + 1 < moves.length && time >= starts[index + 1]) index++
    const m = index < 0 ? null : moves[index]
    const value = m ? wayAt(m.name ? { ...m, back: 0 } : m, before(index), time - starts[index], style) : rest
    const stance = stanceAt(kind, side, m, index, value, style)
    stance.yaw += yaw
    if (drift && index >= drift.atMove) stance.x = drift.x * Math.min(1, (time - starts[drift.atMove]) / lengthOf(moves[drift.atMove]))
    const points = body(stance, style.build)
    const seen = blur(project(points, camera), dt, far, Math.abs(stance.knee[0] - stance.knee[1]) > 30)
    const lost = working && drops.some((d) => !d.stall && time >= d.from && time < d.to)
    const pose: NormalizedLandmark[] | undefined = stabilize(lost ? undefined : seen, WIDTH, HEIGHT, time + shift)

    if (!working) {
      working = calibrate(engine.checkBody(pose, WIDTH, HEIGHT, exercise, side), time + shift).phase === 'workout'
      if (working) {
        shift += time
        time = 0
      }
      continue
    }
    const now = count(engine.measure(pose, exercise, side, WIDTH, HEIGHT), time + shift)
    // Счёт относим к последнему движению, которое уже пошло обратно
    const turned = index >= 0 && time >= starts[index] + moves[index].down * 0.9 ? index : index - 1
    if (now.error && turned >= 0) hints[turned] = true
    if (now.missed > missed) {
      missed = now.missed
      if (turned < 0 || moves[turned].name) score.attempts++
    }
    if (now.reps > reps) {
      reps = now.reps
      if (turned < 0) score.extra++
      else if (counts[turned]++ === 0 && truth[turned].expect !== 0) {
        score.rom.push(now.lastRom! - truth[turned].rom)
        if (truth[turned].expect) score.delay.push(time - truth[turned].back)
      }
    }
  }
  if (!working) score.notStarted++
  truth.forEach(({ expect }, i) => {
    if (expect === 0) return void (score.extra += counts[i])
    score.double += Math.max(0, counts[i] - 1)
    if (expect === null) {
      score.unsure++
      if (!counts[i]) score.unsureLost++
      return
    }
    score.valid++
    if (!counts[i]) score.missed++
    else if (hints[i] && !scenario.hint) score.hinted++
  })
  return score
}

// Настоящий угол и угол по чистой проекции: проверка самого стенда
export function selfCheck(kind: Kind, side: Side, way: number, style: Style): [asked: number, real: number, seen: NormalizedLandmark[]] {
  const goal = GOALS[kind]
  const points = body(stanceAt(kind, side, { depth: way } as Move, 0, way, style), style.build)
  const [a, b, c] = goal.joints.map((j) => JOINTS[j][side === 'left' ? 0 : 1])
  return [goal.rest + Math.sign(goal.target - goal.rest) * way, trueAngle(points, a, b, c), project(points, { distance: 5, height: 1.4, pitch: 0, roll: 0 })]
}
