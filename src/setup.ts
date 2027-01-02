import type { Side } from './cv/angle.ts'
import type { Exercise } from './cv/exercise.ts'
import { EXERCISES, findExercise } from './cv/exercises.ts'
import { phrase, type Texts } from './phrases.ts'
import type { Session } from './session.ts'

export const MAX_REPS = 50
export const MAX_SETS = 20
export const RESTS = [30, 60, 90, 120] // секунд между подходами
const REST = 60

export type Setup = { exercise: Exercise; side: Side; goal: number; sets: number; rest: number }
// Подготовка. side null: пациент ещё не выбрал, начинать нельзя
export type Draft = Omit<Setup, 'side'> & { side: Side | null }
const ASK = 'ask' // «сторона не выбрана» в адресе: перезагрузка не превратит её в правую

// ?exercise=squat&side=right&reps=10&sets=3&rest=60. Без exercise пациент выбирает сам
export function parseSetup(search: string, T: Texts): Omit<Draft, 'exercise'> & { exercise: Exercise | null } {
  const params = new URLSearchParams(search)
  const read = (name: string, fallback: string, ok: (value: string) => boolean, want: string) => {
    const value = params.get(name) ?? fallback
    if (!ok(value)) throw new Error(T.badUrl(`${name}=${value}`, want))
    return value
  }
  const count = (name: string, fallback: string, max: number) =>
    Number(read(name, fallback, (v) => Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= max, `1–${max}`))

  const side = read('side', 'right', (v) => v === 'left' || v === 'right' || v === ASK, 'left, right') as Side | typeof ASK
  const goal = count('reps', '10', MAX_REPS)
  const sets = count('sets', '1', MAX_SETS)
  const rest = Number(read('rest', String(REST), (v) => RESTS.includes(Number(v)), RESTS.join(', ')))
  const ids = EXERCISES.map((e) => e.id)
  const exercise = params.has('exercise') ? findExercise(read('exercise', '', (v) => ids.includes(v), ids.join(', '))) : null
  return { exercise, side: side === ASK ? null : side, goal, sets, rest }
}

// Остальные параметры (?model, ?delegate, ?lang) не трогаем
export function setupToSearch(search: string, { exercise, side, goal, sets, rest }: Draft): string {
  const params = new URLSearchParams(search)
  params.set('exercise', exercise.id)
  params.set('side', side ?? ASK)
  params.set('reps', String(goal))
  params.set('sets', String(sets))
  params.set('rest', String(rest))
  return `?${params}`
}

// Вернулись к списку: перезагрузка должна открыть его, а не прошлое упражнение
export function searchWithoutExercise(search: string): string {
  const params = new URLSearchParams(search)
  params.delete('exercise')
  return `?${params}`
}

// Сколько подходов было задумано. Старая или странная запись: сколько начали
export function setsOf({ planned_sets, sets }: Session): number {
  const valid = Number.isInteger(planned_sets) && planned_sets! > sets.length && planned_sets! <= MAX_SETS
  return valid ? planned_sets! : sets.length
}

// «Как в прошлый раз». null: такого упражнения больше нет.
// Отдыха в записи нет или он странный: берём обычный
export function setupFromSession(session: Session): Setup | null {
  const exercise = EXERCISES.find((e) => e.id === session.exercise_id)
  if (!exercise) return null
  const goal = Math.min(MAX_REPS, Math.max(1, Math.round(session.sets[0].goal)))
  const rest = RESTS.find((s) => s === session.rest) ?? REST
  return { exercise, side: session.side, goal, sets: Math.min(MAX_SETS, setsOf(session)), rest }
}

// Упражнение выбрали в списке: что в ссылке на список, то оттуда, остальное из его последней записи.
// Чужие сторона и подходы не годятся, а без записей сторону выбирает пациент. Ждёт порядок newestFirst
export function planFor(exercise: Exercise, sorted: Session[], search: string, T: Texts): Draft {
  const last = sorted.find((s) => s.exercise_id === exercise.id)
  const plan = (last && setupFromSession(last)) ?? { ...parseSetup('', T), side: null }
  const link = parseSetup(search, T)
  const params = new URLSearchParams(search)
  return {
    exercise,
    side: params.has('side') ? link.side : plan.side,
    goal: params.has('reps') ? link.goal : plan.goal,
    sets: params.has('sets') ? link.sets : plan.sets,
    rest: params.has('rest') ? link.rest : plan.rest,
  }
}

// Чем работают: у подъёма руки это рука. Упражнения здесь нет: говорим про бок
const PARTS = new Map<string, keyof Texts['part']>([['arm-raise', 'arm'], ['knee-flexion', 'leg']])
export const partOf = (T: Texts, id: string) => T.part[PARTS.get(id) ?? 'side']
export const sideOf = (T: Texts, { exercise_id, side }: { exercise_id: string; side: Side }) => partOf(T, exercise_id).of[side]

// Незнакомое упражнение показываем ключом
export function exerciseName(T: Texts, id: string): string {
  const exercise = EXERCISES.find((e) => e.id === id)
  return exercise ? phrase(T, exercise.name) : id
}
