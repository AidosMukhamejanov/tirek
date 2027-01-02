import { createAngleTracker, HOLD_MS } from './angleTracker.ts'
import { HYSTERESIS, type Exercise, type FormRule } from './exercise.ts'
import type { Measurement } from './measure.ts'

// wait: ждём исходное положение → rest → move: пошёл → peak: дошёл до цели → назад в rest, +1
export type RepState = 'wait' | 'rest' | 'move' | 'peak'

export type Progress = {
  state: RepState
  reps: number
  angle: number | null // для экрана
  error: string | null // ключ фразы: что исправить, держится чуть дольше самой ошибки
  lastRom: number | null // амплитуда последнего засчитанного повтора
  bestRom: number | null // лучшая за подход
  missed: number // заметных попыток не засчитано
  bestAttempt: number | null // лучшая амплитуда среди всех завершённых попыток, засчитанных или нет
}

const NOTICEABLE = 0.5 // доля пути до цели: меньше это покачивание, а не попытка
const DEEP = 0.5 // с этой доли пути начинается рабочая часть повтора
const VIOLATION_MS = 200 // столько нарушение должно длиться, чтобы поверить
const ERROR_HOLD_MS = 1500 // подсказку успевают прочитать, скелет не мигает
const STUCK_MS = 1500 // наше: столько стоит на обратном пути, значит в исходное уже не идёт
const MAX_EDGE = 0.3 // наше: край плавного повтора не дольше этой доли глубокой части. Дольше: пациент сползал, а потом рванул
const STILL = 2 // градусов: меньше это дрожание, а не движение
const TOO_FAST = 'slower'
const TOO_LONG = 'too-long'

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
  let missed = 0
  let bestAttempt: number | null = null
  let lastTime = 0

  // Память о текущем повторе
  let startedAt = 0
  // Для длительности: когда прошёл rest, середину туда, середину обратно. Моменты между кадрами, иначе при 10 FPS ошибка 100 мс
  let [leftAt, deepAt, backAt] = [0, 0, 0]
  let stand = 0 // самое спокойное место перед повтором, путь меньше нуля
  let last = { way: 0, at: 0 } // прошлый замер
  let seenAt = 0
  let deepSince: number | null = null // с какого времени непрерывно в рабочей части
  let deepLongest = 0 // мс, самый долгий такой отрезок: отдых у исходного в предел не входит
  let extreme = 0 // самый дальний путь от rest, в градусах
  let rejected: string | null = null
  let deepOk: number[] = [] // мс в норме по каждому правилу judge: 'rep'
  let deepBad: number[] = []
  let nearest = Infinity // после цели: самое близкое к rest место
  let nearestAt = 0
  const lastBad: (boolean | null)[] = rules.map(() => null) // оценка прошлого кадра, null: не видно
  const badSince: (number | null)[] = rules.map(() => null)

  const show = (cue: string, time: number) => {
    error = cue
    errorUntil = time + ERROR_HOLD_MS
  }

  // Начатый повтор сбрасываем, посчитанное остаётся
  const pause = () => {
    state = 'wait'
    seenAt = 0
    badSince.fill(null)
  }

  // Правило нарушено большую часть рабочей части повтора. Один кадр ничего не решает
  const brokenForRep = (effect: FormRule['effect']) =>
    rules.find((r, i) =>
      r.kind === 'angle' && r.judge === 'rep' && r.effect === effect &&
      deepBad[i] >= VIOLATION_MS && deepBad[i] > deepOk[i],
    )?.cue

  // Длительность всего повтора. Начало движения в шуме не видно, поэтому края считаем по скорости у середины
  // Из двух краёв верим короткому: медленное сползание перед рывком время не прибавит
  function lasted(endAt: number) {
    const deep = backAt - deepAt
    const edge = Math.min(deepAt - leftAt, endAt - backAt, deep * MAX_EDGE)
    return deep + 2 * edge * (1 - stand / (range * DEEP))
  }

  // Почему попытка не засчитана. null: засчитана
  function rejection(endAt: number, time: number) {
    if (state !== 'peak') return exercise.cues.short
    const byRule = brokenForRep('reject') ?? rejected
    if (byRule) return byRule
    // Большая из двух оценок: заминка кадров и быстрый спуск занижают первую, быстрый повтор вторую
    if (Math.max(lasted(endAt), time - startedAt) < exercise.minRepMs) return TOO_FAST
    return deepLongest > (exercise.maxRepMs ?? Infinity) ? TOO_LONG : null
  }

  // Вернулся в исходное после заметной попытки. seenMs: от начала до последнего кадра вне исходного
  function finish(time: number, seenMs: number, endAt: number) {
    const angle = rest + direction * extreme
    const rom = Math.round(exercise.rom === 'flexion' ? 180 - angle : angle)
    const reject = rejection(endAt, time)
    // Наше: короткий недоход это шаг, а мелькнувшая цель это сбой модели. Подсказка есть, попытки нет
    const attempt = state === 'peak' ? seenMs >= VIOLATION_MS : time - startedAt >= exercise.minRepMs
    if (!reject || attempt) bestAttempt = Math.max(bestAttempt ?? 0, rom)
    if (reject) {
      if (attempt) missed++
      return show(reject, time)
    }
    reps++
    if (error === exercise.cues.rest) error = null // уже вернулся
    lastRom = rom
    bestRom = Math.max(bestRom ?? 0, lastRom)
    const hint = brokenForRep('hint')
    if (hint) show(hint, time)
  }

  return (seen: Measurement | null, time: number): Progress => {
    // Начатый повтор не бросаем: чаще это поворот головы, а не тела
    const m = seen?.wrongSide && (state === 'wait' || state === 'rest') ? null : seen
    const dt = time - lastTime
    lastTime = time
    if (dt > HOLD_MS) pause() // вкладку свернули или позвонили
    if (time > errorUntil) error = null

    if (!m) lastBad.fill(null)
    const angle = track(m?.angle ?? null, time)
    if (!angle) pause()
    else if (m) {
      const way = direction * (angle.median - rest) // путь от rest к цели

      const at = seenAt || time // медиана из трёх это угол среднего кадра, а не последнего: после заминки разница велика
      seenAt = time
      // Когда путь прошёл отметку level между прошлым замером и этим
      const passed = (level: number) => last.at + ((at - last.at) * (level - last.way)) / (way - last.way)
      const up = (level: number) => last.way <= level && way > level

      if (state === 'wait' && way <= 0) {
        state = 'rest'
        stand = way
      } else if (state === 'rest') {
        stand = Math.min(stand, way)
        if (up(0)) leftAt = passed(0)
      }
      if (state === 'rest' && way > HYSTERESIS) {
        state = 'move'
        startedAt = time
        deepSince = null
        deepLongest = 0
        deepAt = 0
        extreme = way
        rejected = null
        deepOk = rules.map(() => 0)
        deepBad = rules.map(() => 0)
      }

      const moving = state === 'move' || state === 'peak'
      if (moving) {
        extreme = Math.max(extreme, way)
        if (up(range * DEEP)) deepAt ||= passed(range * DEEP)
        else if (way < range * DEEP && last.way >= range * DEEP) backAt = passed(range * DEEP)
      }
      if (way < range * DEEP) deepSince = null
      else deepLongest = Math.max(deepLongest, time - (deepSince ??= time))

      for (const [i, rule] of rules.entries()) {
        const value = m.checks[i]
        const bad =
          value !== null &&
          (rule.kind === 'lean' ? value > rule.max : value < (rule.min ?? 0) || value > (rule.max ?? 180))

        if (rule.kind === 'angle' && rule.judge === 'rep') {
          // Время между кадрами засчитываем, только если оба говорят одно и то же
          const verdict = value === null ? null : bad
          if (verdict !== null && verdict === lastBad[i] && moving && way >= range * DEEP) (bad ? deepBad : deepOk)[i] += dt
          lastBad[i] = verdict
          continue
        }
        if (!bad) badSince[i] = null
        else if (time - (badSince[i] ??= time) >= VIOLATION_MS && state !== 'wait') {
          show(rule.cue, time)
          if (moving && rule.effect === 'reject') rejected = rule.cue
        }
      }

      // Дошёл до цели и возвращается, но в исходное не попал: снова пошёл к цели или застыл
      if (state === 'peak') {
        if (way < nearest - STILL) {
          nearest = way
          nearestAt = time
        }
        const back = nearest < range * DEEP
        if (back && (way > nearest + HYSTERESIS || time - nearestAt >= STUCK_MS)) show(exercise.cues.rest, time)
        if (way >= range * DEEP) nearest = Infinity
      }

      if (state === 'move' && way >= range) {
        state = 'peak'
        nearest = Infinity
        if (errorUntil - ERROR_HOLD_MS < startedAt) error = null // подсказка от прошлого повтора
      } else if (moving && way <= 0) {
        if (extreme >= range * NOTICEABLE) finish(time, time - dt - startedAt, passed(0)) // меньше: покачивание
        state = 'rest'
        stand = way
      }
      last = { way, at }
    }

    return { state, reps, angle: angle?.smooth ?? null, error, lastRom, bestRom, missed, bestAttempt }
  }
}
