import type { NormalizedLandmark } from '@mediapipe/tasks-vision'

type Point = { x: number; y: number }
export type Side = 'left' | 'right' // стороны тела пациента, не экрана

// Номера точек MediaPipe: [левая, правая]
export const JOINTS = {
  shoulder: [11, 12],
  elbow: [13, 14],
  wrist: [15, 16],
  hip: [23, 24],
  knee: [25, 26],
  ankle: [27, 28],
} as const
export type Joint = keyof typeof JOINTS
export type Triple = [Joint, Joint, Joint] // вершина угла в середине

export const MIN_VISIBILITY = 0.5

export const jointIndex = (joint: Joint, side: Side) => JOINTS[joint][side === 'left' ? 0 : 1]

// Угол ABC в градусах (0..180), вершина в точке B
export function calcAngle(a: Point, b: Point, c: Point): number {
  const toA = Math.atan2(a.y - b.y, a.x - b.x) // направление B → A
  const toC = Math.atan2(c.y - b.y, c.x - b.x) // направление B → C
  const deg = (Math.abs(toA - toC) * 180) / Math.PI
  return deg > 180 ? 360 - deg : deg
}

// Угол по трём суставам одной стороны. null: хотя бы одну точку не видно
export function jointAngle(
  landmarks: NormalizedLandmark[],
  joints: Triple,
  side: Side,
  width: number,
  height: number,
): number | null {
  const points = joints.map((j) => landmarks[jointIndex(j, side)])
  if (points.some((p) => p.visibility <= MIN_VISIBILITY)) return null
  // Доли кадра → пиксели, иначе угол исказится
  const [a, b, c] = points.map((p) => ({ x: p.x * width, y: p.y * height }))
  return calcAngle(a, b, c)
}

// Наклон корпуса (бёдра → плечи) от вертикали в градусах. null: стороны не видно
export function trunkLean(
  landmarks: NormalizedLandmark[],
  side: Side,
  width: number,
  height: number,
): number | null {
  const shoulder = landmarks[jointIndex('shoulder', side)]
  const hip = landmarks[jointIndex('hip', side)]
  if (shoulder.visibility <= MIN_VISIBILITY || hip.visibility <= MIN_VISIBILITY) return null
  const dx = (shoulder.x - hip.x) * width
  const dy = (hip.y - shoulder.y) * height // вверх
  return (Math.abs(Math.atan2(dx, dy)) * 180) / Math.PI
}
