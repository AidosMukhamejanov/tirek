import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { jointAngle, trunkLean, type Side } from './angle.ts'
import type { Exercise } from './exercise.ts'
import { viewProblem } from './view.ts'

// Всё, что счётчику нужно знать об одном кадре
export type Measurement = {
  angle: number // основной угол рабочей стороны
  checks: (number | null)[] // значение для каждого правила, null: не видно
  wrongSide?: boolean // похоже, стоит другим боком: счётчик решает, верить ли
}

const OTHER = { left: 'right', right: 'left' } as const

// null: мерить нечего (нет человека, не тот ракурс, сустав не виден)
export function measure(
  pose: NormalizedLandmark[] | undefined,
  exercise: Exercise,
  side: Side,
  width: number,
  height: number,
): Measurement | null {
  if (!pose) return null
  const problem = viewProblem(pose, width, height, exercise.cameraOrientation, side)
  if (problem && problem !== 'wrong-side') return null
  const angle = jointAngle(pose, exercise.targetLandmarks, side, width, height)
  if (angle === null) return null
  const checks = exercise.formRules.map((r) =>
    r.kind === 'lean'
      ? trunkLean(pose, side, width, height, exercise.cameraOrientation)
      : jointAngle(pose, r.joints, r.otherSide ? OTHER[side] : side, width, height),
  )
  return problem ? { angle, checks, wrongSide: true } : { angle, checks }
}
