import type { NormalizedLandmark } from '@mediapipe/tasks-vision'

const MIN_VISIBILITY = 0.5
const HOLD_MS = 500 // столько верим памяти вместо камеры
// Насколько точка может сместиться, в длинах туловища: запас на дрожание + скорость
const JITTER = 0.1
const MAX_SPEED = 8 // длин туловища в секунду. При 4 тормозились настоящие махи ногой

type Seen = { point: NormalizedLandmark; at: number }

// Защита скелета: не пускает скачки и переживает короткие перекрытия
export function createStabilizer() {
  let seen: Seen[] = [] // последнее надёжное положение каждой точки
  let body: NormalizedLandmark[] | undefined
  let bodyAt = 0
  let torso = 0 // длина туловища в пикселях

  return (
    landmarks: NormalizedLandmark[] | undefined,
    width: number,
    height: number,
    timeMs: number,
  ): NormalizedLandmark[] | undefined => {
    // Человек пропал целиком: ненадолго оставляем прошлый скелет
    if (!landmarks) {
      if (timeMs - bodyAt <= HOLD_MS) return body
      seen = []
      body = undefined
      return undefined
    }

    const scale = torso || height * 0.25
    body = landmarks.map((point, i) => {
      const last = seen[i]
      if (last && last.point.visibility > MIN_VISIBILITY && timeMs - last.at <= HOLD_MS) {
        const moved = Math.hypot(
          (point.x - last.point.x) * width,
          (point.y - last.point.y) * height,
        )
        const allowed = (JITTER + (MAX_SPEED * (timeMs - last.at)) / 1000) * scale
        // Точку заслонили или она прыгнула: держим прошлую
        if (point.visibility <= MIN_VISIBILITY || moved > allowed) return last.point
      }
      seen[i] = { point, at: timeMs }
      return point
    })
    bodyAt = timeMs

    // Туловище: от середины плеч (11, 12) до середины бёдер (23, 24)
    const [ls, rs, lh, rh] = [11, 12, 23, 24].map((i) => body![i])
    if ([ls, rs, lh, rh].some((p) => p.visibility > MIN_VISIBILITY)) {
      torso = Math.hypot(
        ((ls.x + rs.x - lh.x - rh.x) / 2) * width,
        ((ls.y + rs.y - lh.y - rh.y) / 2) * height,
      )
    }
    return body
  }
}
