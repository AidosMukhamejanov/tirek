import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { kneeAngle, type Side } from './angle.ts'
import { createOneEuro } from './oneEuro.ts'

// Подобрано на имитации приседа: дрожание ±1°, отставание около 40 мс
const FILTER = { minCutoff: 1, beta: 0.03, dCutoff: 1 }
const HOLD_MS = 500 // столько прощаем пропажу ноги из виду

// Следит за коленом между кадрами: выбирает ногу и сглаживает угол
export function createKneeTracker() {
  const filter = createOneEuro(FILTER)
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

    // Другая нога или долгий перерыв: старая история фильтра не годится
    if (leg.side !== side || timeMs - seenAt > HOLD_MS) filter.reset()
    side = leg.side
    seenAt = timeMs
    angle = filter.next(leg.angle, timeMs)
    return angle
  }
}
