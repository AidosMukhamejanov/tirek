import { JOINTS, type Joint, type Triple } from './angle.ts'
import type { View } from './view.ts'

// Формат упражнения: чистые данные, позже это exercises.cv_config_json из базы.
// Ключ фразы: по нему берут текст из словаря и голос public/audio/<язык>/<ключ>.mp3
export type FormRule = {
  id: string
  cue: string // ключ фразы: что сказать пациенту
  effect: 'hint' | 'reject' // подсказать или не засчитать повтор
} & (
  | {
      kind: 'angle'
      joints: Triple
      otherSide?: boolean // смотреть на нерабочую сторону
      min?: number
      max?: number
      // moment: нарушение в любой момент. rep: судим по рабочей части всего повтора
      judge: 'moment' | 'rep'
    }
  | { kind: 'lean'; max: number } // наклон корпуса от вертикали
)

export type Exercise = {
  id: string
  name: string // ключ фразы
  targetLandmarks: Triple
  angleThresholds: { rest: number; target: number } // target < rest: сгибание, иначе подъём
  cameraOrientation: View
  rom: 'flexion' | 'angle' // амплитуда = 180 − угол или сам угол
  minRepMs: number
  maxRepMs?: number // сколько можно подряд быть дальше середины пути к цели. Нет поля: нет предела
  cues: { short: string; rest: string } // ключи фраз «не дошёл до цели» и «вернись в исходное»
  formRules: FormRule[]
}

export const HYSTERESIS = 10 // градусов между выходом из покоя и возвратом в него

// Настройки придут из базы: лучше понятная ошибка, чем молчаливый ноль повторов
export function parseExercise(data: unknown): Exercise {
  const e = (data ?? {}) as Partial<Exercise>
  const fail = (what: string): never => {
    throw new Error(`Упражнение «${e.id ?? '?'}»: ${what}`)
  }
  const degrees = (v: unknown, field: string) => {
    if (typeof v !== 'number' || !(v >= 0 && v <= 180)) fail(`${field} должен быть числом от 0 до 180`)
    return v as number
  }
  const text = (v: unknown, field: string) => {
    if (typeof v !== 'string' || !v) fail(`нет поля ${field}`)
  }
  const oneOf = (v: unknown, list: string[], field: string) => {
    if (!list.includes(v as string)) fail(`${field}: ожидается ${list.join(' или ')}`)
  }
  const triple = (v: unknown, field: string) => {
    if (!Array.isArray(v) || v.length !== 3) fail(`${field}: нужно три сустава`)
    for (const j of v as Joint[]) if (!Object.hasOwn(JOINTS, j)) fail(`${field}: неизвестный сустав «${j}»`)
  }

  text(e.id, 'id')
  text(e.name, 'name')
  triple(e.targetLandmarks, 'targetLandmarks')
  const rest = degrees(e.angleThresholds?.rest, 'angleThresholds.rest')
  const target = degrees(e.angleThresholds?.target, 'angleThresholds.target')
  if (Math.abs(target - rest) < 2 * HYSTERESIS) {
    fail(`rest и target должны отличаться хотя бы на ${2 * HYSTERESIS}°`)
  }
  oneOf(e.cameraOrientation, ['side', 'front'], 'cameraOrientation')
  oneOf(e.rom, ['flexion', 'angle'], 'rom')
  if (typeof e.minRepMs !== 'number' || !(e.minRepMs >= 0)) fail('minRepMs должен быть числом от 0')
  if (e.maxRepMs !== undefined && !(typeof e.maxRepMs === 'number' && e.maxRepMs > e.minRepMs!)) {
    fail('maxRepMs должен быть числом больше minRepMs, в миллисекундах')
  }
  text(e.cues?.short, 'cues.short')
  text(e.cues?.rest, 'cues.rest')
  if (!Array.isArray(e.formRules)) fail('formRules должен быть списком')
  for (const r of e.formRules!) {
    if (!r) fail('formRules: пустое правило')
    text(r.id, 'formRules.id')
    text(r.cue, `formRules.${r.id}.cue`)
    oneOf(r.effect, ['hint', 'reject'], `formRules.${r.id}.effect`)
    oneOf(r.kind, ['angle', 'lean'], `formRules.${r.id}.kind`)
    if (r.kind === 'lean') degrees(r.max, `formRules.${r.id}.max`)
    else {
      triple(r.joints, `formRules.${r.id}.joints`)
      oneOf(r.judge, ['moment', 'rep'], `formRules.${r.id}.judge`)
      if (r.min === undefined && r.max === undefined) fail(`formRules.${r.id}: нужен min или max`)
      if (r.min !== undefined) degrees(r.min, `formRules.${r.id}.min`)
      if (r.max !== undefined) degrees(r.max, `formRules.${r.id}.max`)
    }
  }
  return e as Exercise
}
