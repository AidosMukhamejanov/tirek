import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { isFacingCamera } from './angle.ts'

export type BodyCheck = 'no-body' | 'too-close' | 'cut-off' | 'not-side' | 'ok'

const SHOULDERS = [11, 12]
// Точки одного бока: плечо, бедро, колено, лодыжка
const BODY_SIDES = [
  [11, 23, 25, 27], // левый
  [12, 24, 26, 28], // правый
]
const MIN_VISIBILITY = 0.5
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
): BodyCheck {
  if (!landmarks || !SHOULDERS.some((i) => inFrame(landmarks[i]))) return 'no-body'

  // Хватает одного бока целиком: второй в профиль закрыт телом
  if (!BODY_SIDES.some((side) => side.every((i) => inFrame(landmarks[i])))) {
    // Виден торс: по его размеру решаем, близко человек или сбоку от кадра
    const torso = BODY_SIDES.find(([s, h]) => inFrame(landmarks[s]) && inFrame(landmarks[h]))
    if (!torso) return 'too-close' // есть плечи, но нет бёдер
    const [shoulder, hip] = [landmarks[torso[0]], landmarks[torso[1]]]
    const length = Math.hypot((shoulder.x - hip.x) * width, (shoulder.y - hip.y) * height)
    return length / height > MAX_TORSO ? 'too-close' : 'cut-off'
  }

  return isFacingCamera(landmarks, width, height) ? 'not-side' : 'ok'
}
