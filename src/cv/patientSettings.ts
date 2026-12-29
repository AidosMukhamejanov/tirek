import { HYSTERESIS, parseExercise, type Exercise } from './exercise.ts'

// Назначает специалист, приложение само ничего не выводит. Углы в тех же градусах, что angleThresholds
export type PatientSettings = {
  startAngle?: number // исходный угол, это НЕ предел безопасного разгибания
  painFreeFrom?: number // безболезненный диапазон: на счёт не влияет
  painFreeTo?: number
  targetAngle?: number
  maxRepMs?: number
}

const START_MARGIN = 10 // наше: исходный угол дрожит, камера ошибается в среднем на 8.6° (см. exercises.ts)

// Накладывает настройки пациента и возвращает обычное упражнение: движок о пациентах не знает
export function applySettings(exercise: Exercise, settings: PatientSettings): Exercise {
  const fail = (what: string): never => {
    throw new Error(`Упражнение «${exercise.id}», настройки пациента: ${what}`)
  }
  if (typeof settings !== 'object' || !settings) fail('настройки должны быть объектом')
  for (const field of ['startAngle', 'painFreeFrom', 'painFreeTo', 'targetAngle'] as const) {
    const v: unknown = settings[field] ?? undefined // пустое поле из базы это null
    if (v !== undefined && (typeof v !== 'number' || !(v >= 0 && v <= 180))) fail(`${field} должен быть числом от 0 до 180`)
  }
  const { startAngle, painFreeFrom, painFreeTo, targetAngle, maxRepMs } = settings
  if ([painFreeFrom, painFreeTo].filter((v) => typeof v === 'number').length === 1) fail('painFreeFrom и painFreeTo задаются вместе')

  const usual = exercise.angleThresholds
  const flexion = usual.target < usual.rest
  // Порог покоя только смягчаем: требовать разогнуться сильнее обычного не будем
  let rest = usual.rest
  if (typeof startAngle === 'number') {
    rest = flexion ? Math.min(rest, startAngle - START_MARGIN) : Math.max(rest, startAngle + START_MARGIN)
  }
  const target = targetAngle ?? usual.target
  if ((flexion ? rest - target : target - rest) < 2 * HYSTERESIS) {
    fail(`цель ${target}° должна быть ${flexion ? 'меньше' : 'больше'} порога покоя ${rest}° хотя бы на ${2 * HYSTERESIS}°`)
  }

  // Правило «вторая сторона делает то же» настроено на обычную цель. При цели мельче оно отменяло бы честные повторы
  // Ограничение: правило «опорная нога прямая» (min) не сдвигаем. Если она не выпрямляется, решают врач и автор
  const middle = (rest + target) / 2
  const formRules = exercise.formRules.map((r) => {
    const same = r.kind === 'angle' && r.otherSide && r.joints.join() === exercise.targetLandmarks.join()
    return flexion && same && r.max !== undefined ? { ...r, max: Math.max(r.max, middle + HYSTERESIS) } : r
  })

  // maxRepMs проверит parseExercise
  return parseExercise({ ...exercise, angleThresholds: { rest, target }, formRules, ...((maxRepMs ?? null) !== null && { maxRepMs }) })
}

// Цель вне безболезненного диапазона. Решает специалист: экран врача его предупредит, счёт не меняется
export function outsidePainFree(exercise: Exercise, settings: PatientSettings): boolean {
  const { painFreeFrom: from, painFreeTo: to } = settings
  if (typeof from !== 'number' || typeof to !== 'number') return false
  const target = settings.targetAngle ?? exercise.angleThresholds.target
  return target < Math.min(from, to) || target > Math.max(from, to)
}
