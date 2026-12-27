import { DrawingUtils, PoseLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision'

const GOOD = '#00E676'
const MISTAKE = '#FF5252'
const FIRST_BODY_POINT = 11 // 0..10 это лицо, для ЛФК оно не нужно
// Два порога, чтобы точка на границе не мигала
const SHOW_ABOVE = 0.65
const HIDE_BELOW = 0.45
// Видео уходит вперёд, пока модель думает. Рисуем точку на 0.8 шага дальше по её движению
const AHEAD = 0.8

// Рисует только те части тела, которые камера действительно видит
export function createSkeletonPainter(ctx: CanvasRenderingContext2D) {
  const draw = new DrawingUtils(ctx)
  const shown: boolean[] = []
  let last: NormalizedLandmark[] = []

  return (landmarks: NormalizedLandmark[], mistake: boolean) => {
    const color = mistake ? MISTAKE : GOOD
    landmarks.forEach((point, i) => {
      const limit = shown[i] ? HIDE_BELOW : SHOW_ABOVE
      shown[i] = i >= FIRST_BODY_POINT && point.visibility > limit
    })
    const ahead = landmarks.map((p, i) => {
      const from = last[i] ?? p
      return { ...p, x: p.x + (p.x - from.x) * AHEAD, y: p.y + (p.y - from.y) * AHEAD }
    })
    last = landmarks
    const bones = PoseLandmarker.POSE_CONNECTIONS.filter((c) => shown[c.start] && shown[c.end])
    draw.drawConnectors(ahead, bones, { color, lineWidth: 4 })
    draw.drawLandmarks(
      ahead.filter((_, i) => shown[i]),
      { color: '#FFFFFF', fillColor: color, radius: 4 },
    )
  }
}
