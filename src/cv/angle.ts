import type { NormalizedLandmark } from '@mediapipe/tasks-vision'

type Point = { x: number; y: number }
export type Side = 'left' | 'right'

// Номера точек MediaPipe: [бедро, колено, лодыжка]
const LEGS = {
  left: [23, 25, 27],
  right: [24, 26, 28],
}

const MIN_VISIBILITY = 0.5
const SWITCH_MARGIN = 0.15 // на другую ногу переходим, только если она заметно виднее

// Угол ABC в градусах (0..180), вершина в точке B
export function calcAngle(a: Point, b: Point, c: Point): number {
  const toA = Math.atan2(a.y - b.y, a.x - b.x) // направление B → A
  const toC = Math.atan2(c.y - b.y, c.x - b.x) // направление B → C
  const deg = (Math.abs(toA - toC) * 180) / Math.PI
  return deg > 180 ? 360 - deg : deg
}

// Угол в колене. preferred: нога с прошлого кадра. null: ногу не видно
export function kneeAngle(
  landmarks: NormalizedLandmark[],
  width: number,
  height: number,
  preferred: Side | null = null,
): { angle: number; side: Side } | null {
  // Нога видна настолько, насколько видна её худшая точка
  const score = (s: Side) => Math.min(...LEGS[s].map((i) => landmarks[i].visibility))

  let side: Side = score('right') > score('left') ? 'right' : 'left'
  // Держимся прошлой ноги, чтобы угол не прыгал между левой и правой
  if (preferred && score(preferred) > MIN_VISIBILITY && score(side) - score(preferred) < SWITCH_MARGIN) {
    side = preferred
  }
  if (score(side) <= MIN_VISIBILITY) return null

  // Доли кадра → пиксели, иначе угол исказится
  const [hip, knee, ankle] = LEGS[side].map((i) => ({
    x: landmarks[i].x * width,
    y: landmarks[i].y * height,
  }))
  return { angle: calcAngle(hip, knee, ankle), side }
}

// Человек стоит лицом (или спиной) к камере: плечи широкие относительно туловища
export function isFacingCamera(
  landmarks: NormalizedLandmark[],
  width: number,
  height: number,
): boolean {
  // Плечи: 11, 12. Бёдра: 23, 24
  const [ls, rs, lh, rh] = [11, 12, 23, 24].map((i) => landmarks[i])
  if ([ls, rs, lh, rh].some((p) => p.visibility <= MIN_VISIBILITY)) return false

  const shoulders = Math.hypot((ls.x - rs.x) * width, (ls.y - rs.y) * height)
  const torso = Math.hypot(
    ((ls.x + rs.x - lh.x - rh.x) / 2) * width,
    ((ls.y + rs.y - lh.y - rh.y) / 2) * height,
  )
  return shoulders > torso * 0.35 // лицом около 0.7, боком до 0.25
}
