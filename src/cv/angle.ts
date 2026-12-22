import type { NormalizedLandmark } from '@mediapipe/tasks-vision'

type Point = { x: number; y: number }

// Номера точек MediaPipe: [бедро, колено, лодыжка]
const LEGS = [
  [23, 25, 27], // левая
  [24, 26, 28], // правая
]

const MIN_VISIBILITY = 0.5

// Угол ABC в градусах (0..180), вершина в точке B
export function calcAngle(a: Point, b: Point, c: Point): number {
  const toA = Math.atan2(a.y - b.y, a.x - b.x) // направление B → A
  const toC = Math.atan2(c.y - b.y, c.x - b.x) // направление B → C
  const deg = (Math.abs(toA - toC) * 180) / Math.PI
  return deg > 180 ? 360 - deg : deg
}

// Угол в колене той ноги, которую видно лучше. null: ноги не видно
export function kneeAngle(
  landmarks: NormalizedLandmark[],
  width: number,
  height: number,
): number | null {
  let best: number[] | null = null
  let bestScore = MIN_VISIBILITY

  for (const leg of LEGS) {
    // Нога видна настолько, насколько видна её худшая точка
    const score = Math.min(...leg.map((i) => landmarks[i].visibility))
    if (score > bestScore) {
      best = leg
      bestScore = score
    }
  }
  if (!best) return null

  // Доли кадра → пиксели, иначе угол исказится
  const [hip, knee, ankle] = best.map((i) => ({
    x: landmarks[i].x * width,
    y: landmarks[i].y * height,
  }))
  return calcAngle(hip, knee, ankle)
}
