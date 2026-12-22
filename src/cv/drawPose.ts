import { DrawingUtils, PoseLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision'

const FIRST_BODY_POINT = 11 // 0..10 это лицо, для ЛФК оно не нужно
// Два порога, чтобы точка на границе не мигала
const SHOW_ABOVE = 0.65
const HIDE_BELOW = 0.45

// Рисует только те части тела, которые камера действительно видит
export function createSkeletonPainter(ctx: CanvasRenderingContext2D) {
  const draw = new DrawingUtils(ctx)
  const shown: boolean[] = []

  return (landmarks: NormalizedLandmark[]) => {
    landmarks.forEach((point, i) => {
      const limit = shown[i] ? HIDE_BELOW : SHOW_ABOVE
      shown[i] = i >= FIRST_BODY_POINT && point.visibility > limit
    })
    const bones = PoseLandmarker.POSE_CONNECTIONS.filter((c) => shown[c.start] && shown[c.end])
    draw.drawConnectors(landmarks, bones, { color: '#00E676', lineWidth: 4 })
    draw.drawLandmarks(
      landmarks.filter((_, i) => shown[i]),
      { color: '#FFFFFF', fillColor: '#00E676', radius: 4 },
    )
  }
}
