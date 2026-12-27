import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { jointIndex, MIN_VISIBILITY, type Joint, type Side } from './angle.ts'
import type { Exercise } from './exercise.ts'
import { viewProblem, type ViewProblem } from './view.ts'

export type BodyCheck = 'no-body' | 'too-close' | 'cut-off' | ViewProblem | 'ok'

const SIDES: Side[] = ['left', 'right']
// Туловище выше этой доли кадра: человек целиком не поместится
const MAX_TORSO = 0.24

// Точка уверенно видна и лежит внутри кадра
function inFrame(p: NormalizedLandmark): boolean {
  return p.visibility > MIN_VISIBILITY && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
}

// Отвечает по одному кадру, что мешает начать упражнение
export function checkBody(
  landmarks: NormalizedLandmark[] | undefined,
  width: number,
  height: number,
  exercise: Exercise,
  side: Side,
): BodyCheck {
  const sees = (joints: Joint[], s: Side) => joints.every((j) => inFrame(landmarks![jointIndex(j, s)]))
  if (!landmarks || !SIDES.some((s) => sees(['shoulder'], s))) return 'no-body'

  // Туловище нужно всегда: по нему судим о ракурсе
  const needed: Joint[] = ['shoulder', 'hip', ...exercise.targetLandmarks]
  for (const r of exercise.formRules) if (r.kind === 'angle' && !r.otherSide) needed.push(...r.joints)

  // Сначала хватает любой стороны целиком: в профиль вторая закрыта телом
  if (!SIDES.some((s) => sees(needed, s))) {
    // Виден торс: по его размеру решаем, близко человек или сбоку от кадра
    const torso = SIDES.find((s) => sees(['shoulder', 'hip'], s))
    if (!torso) return 'too-close' // есть плечи, но нет бёдер
    const [shoulder, hip] = [landmarks[jointIndex('shoulder', torso)], landmarks[jointIndex('hip', torso)]]
    const length = Math.hypot((shoulder.x - hip.x) * width, (shoulder.y - hip.y) * height)
    return length / height > MAX_TORSO ? 'too-close' : 'cut-off'
  }

  const problem = viewProblem(landmarks, width, height, exercise.cameraOrientation, side)
  if (problem) return problem
  return sees(needed, side) ? 'ok' : 'cut-off'
}
