import { createAngleTracker, HOLD_MS } from './angleTracker.ts'
import { HYSTERESIS, type Exercise, type FormRule } from './exercise.ts'
import type { Measurement } from './measure.ts'

// wait: ждём исходное положение → rest → move: пошёл → peak: дошёл до цели → назад в rest, +1
export type RepState = 'wait' | 'rest' | 'move' | 'peak'

export type Progress = {
  state: RepState
  reps: number
  angle: number | null // для экрана
  error: string | null // что исправить, держится чуть дольше самой ошибки
  lastRom: number | null // амплитуда последнего засчитанного повтора
  bestRom: number | null // лучшая за подход
}

const NOTICEABLE = 0.5 // доля пути до цели: меньше это покачивание, а не попытка
const DEEP = 0.5 // с этой доли пути начинается рабочая часть повтора
const VIOLATION_MS = 200 // столько нарушение должно длиться, чтобы поверить
const ERROR_HOLD_MS = 1500 // подсказку успевают прочитать, скелет не мигает
const TOO_FAST = 'Медленнее'

export function createRepCounter(exercise: Exercise) {
  const { rest, target } = exercise.angleThresholds
  const direction = Math.sign(target - rest) // −1 сгибание, +1 подъём
  const range = Math.abs(target - rest)
  const rules = exercise.formRules
  const track = createAngleTracker()

  let state: RepState = 'wait'
  let reps = 0
  let error: string | null = null
  let errorUntil = 0
  let lastRom: number | null = null
  let bestRom: number | null = null
  let lastTime = 0

  // Память о текущем повторе
  let startedAt = 0
  let extreme = 0 // самый дальний путь от rest, в градусах
  let rejected: string | null = null
  let deepOk: number[] = [] // мс в норме по каждому правилу judge: 'rep'
  let deepBad: number[] = []
  const badSince: (number | null)[] = rules.map(() => null)

  const show = (cue: string, time: number) => {
    error = cue
    errorUntil = time + ERROR_HOLD_MS
  }

  // Начатый повтор сбрасываем, посчитанное остаётся
  const pause = () => {
    state = 'wait'
    badSince.fill(null)
  }

  // Правило нарушено большую часть рабочей части повтора. Один кадр ничего не решает
  const brokenForRep = (effect: FormRule['effect']) =>
    rules.find((r, i) =>
      r.kind === 'angle' && r.judge === 'rep' && r.effect === effect &&
      deepBad[i] >= VIOLATION_MS && deepBad[i] > deepOk[i],
    )?.cue

  function finish(time: number) {
    const reject = brokenForRep('reject') ?? rejected ?? (time - startedAt < exercise.minRepMs ? TOO_FAST : null)
    if (reject) return show(reject, time)
    reps++
    const angle = rest + direction * extreme
    lastRom = Math.round(exercise.rom === 'flexion' ? 180 - angle : angle)
    bestRom = Math.max(bestRom ?? 0, lastRom)
    const hint = brokenForRep('hint')
    if (hint) show(hint, time)
  }

  return (m: Measurement | null, time: number): Progress => {
    const dt = time - lastTime
    lastTime = time
    if (dt > HOLD_MS) pause() // вкладку свернули или позвонили
    if (time > errorUntil) error = null

    const angle = track(m?.angle ?? null, time)
    if (!angle) pause()
    else if (m) {
      const way = direction * (angle.median - rest) // путь от rest к цели

      if (state === 'wait' && way <= 0) state = 'rest'
      else if (state === 'rest' && way > HYSTERESIS) {
        state = 'move'
        startedAt = time
        extreme = way
        rejected = null
        deepOk = rules.map(() => 0)
        deepBad = rules.map(() => 0)
        error = null
      }

      const moving = state === 'move' || state === 'peak'
      if (moving) extreme = Math.max(extreme, way)

      for (const [i, rule] of rules.entries()) {
        const value = m.checks[i]
        const bad =
          value !== null &&
          (rule.kind === 'lean' ? value > rule.max : value < (rule.min ?? 0) || value > (rule.max ?? 180))

        if (rule.kind === 'angle' && rule.judge === 'rep') {
          if (value !== null && moving && way >= range * DEEP) (bad ? deepBad : deepOk)[i] += dt
          continue
        }
        if (!bad) badSince[i] = null
        else if (time - (badSince[i] ??= time) >= VIOLATION_MS && state !== 'wait') {
          show(rule.cue, time)
          if (moving && rule.effect === 'reject') rejected = rule.cue
        }
      }

      if (state === 'move' && way >= range) state = 'peak'
      else if (moving && way <= 0) {
        if (state === 'peak') finish(time)
        else if (extreme >= range * NOTICEABLE) show(exercise.cues.short, time)
        state = 'rest'
      }
    }

    return { state, reps, angle: angle?.smooth ?? null, error, lastRom, bestRom }
  }
}
