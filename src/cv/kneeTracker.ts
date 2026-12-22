import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { kneeAngle, type Side } from './angle.ts'
import { createOneEuro } from './oneEuro.ts'

// Подобрано на имитации приседа с шумом и выбросами
const FILTER = { minCutoff: 0.7, beta: 0.02, dCutoff: 1 }
const HOLD_MS = 500 // столько прощаем пропажу ноги из виду

// Следит за коленом между кадрами: выбирает ногу, убирает выбросы, сглаживает
export function createKneeTracker() {
  const filter = createOneEuro(FILTER)
  let recent: number[] = [] // три последних замера
  let side: Side | null = null
  let angle: number | null = null
  let seenAt = 0

  return (
    landmarks: NormalizedLandmark[] | undefined,
    width: number,
    height: number,
    timeMs: number,
  ): number | null => {
    const leg = landmarks ? kneeAngle(landmarks, width, height, side) : null

    if (!leg) {
      // Короткий сбой: держим прошлое значение. Долгий: забываем всё
      if (timeMs - seenAt > HOLD_MS) {
        side = null
        angle = null
      }
      return angle
    }

    // После долгого перерыва старая история не годится.
    // При смене ноги не сбрасываем: цифра переходит плавно, без скачка
    if (timeMs - seenAt > HOLD_MS) {
      filter.reset()
      recent = []
    }
    side = leg.side
    seenAt = timeMs

    // Медиана из трёх выкидывает одиночный скачок
    recent = [...recent.slice(-2), leg.angle]
    const median = [...recent].sort((a, b) => a - b)[Math.floor(recent.length / 2)]
    angle = filter.next(median, timeMs)
    return angle
  }
}
