import type { Side } from './cv/angle.ts'
import type { Exercise } from './cv/exercise.ts'
import { findExercise } from './cv/exercises.ts'

export const MAX_REPS = 50

export type Setup = { exercise: Exercise; side: Side; goal: number }

// ?exercise=squat&side=right&reps=10. Без exercise пациент выбирает сам
export function parseSetup(search: string): Omit<Setup, 'exercise'> & { exercise: Exercise | null } {
  const params = new URLSearchParams(search)
  const side = params.get('side') ?? 'right'
  if (side !== 'left' && side !== 'right') throw new Error(`Сторона «${side}»: ожидается left или right`)
  const reps = params.get('reps') ?? '10'
  const goal = Number(reps)
  if (!Number.isInteger(goal) || goal < 1 || goal > MAX_REPS) {
    throw new Error(`Повторы «${reps}»: ожидается целое число от 1 до ${MAX_REPS}`)
  }
  const id = params.get('exercise')
  return { exercise: id === null ? null : findExercise(id), side, goal }
}

// Остальные параметры (?model, ?delegate) не трогаем
export function setupToSearch(search: string, { exercise, side, goal }: Setup): string {
  const params = new URLSearchParams(search)
  params.set('exercise', exercise.id)
  params.set('side', side)
  params.set('reps', String(goal))
  return `?${params}`
}

// Вернулись к списку: перезагрузка должна открыть его, а не прошлое упражнение
export function searchWithoutExercise(search: string): string {
  const params = new URLSearchParams(search)
  params.delete('exercise')
  return `?${params}`
}
