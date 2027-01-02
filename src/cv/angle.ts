import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import type { View } from './view.ts'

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

// Наше. Отрезок короче этой доли туловища направлен почти в камеру: угол по нему это шум.
// На живой записи в профиль плечо от 0.41, бедро и голень от 0.67. Лицом плечо укорачивалось до 0.28: рука шла к камере
// Ловит только руку почти точно в объектив: под 70° к «в сторону» отрезок ещё длинный
const MIN_SEGMENT = 0.25

// Угол по трём суставам одной стороны. null: точку не видно или отрезок направлен в камеру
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
  const pixels = (p: Point) => ({ x: p.x * width, y: p.y * height })
  const [a, b, c] = points.map(pixels)
  const [shoulder, hip] = (['shoulder', 'hip'] as const).map((j) => pixels(landmarks[jointIndex(j, side)]))
  const length = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y)
  if (Math.min(length(a, b), length(b, c)) < MIN_SEGMENT * length(shoulder, hip)) return null
  return calcAngle(a, b, c)
}

// Наклон корпуса (бёдра → плечи) от вертикали в градусах. null: не видно
// Лицом берём середины плеч и бёдер: плечи шире, и по одной стороне прямой человек «наклонён» на 7°
export function trunkLean(
  landmarks: NormalizedLandmark[],
  side: Side,
  width: number,
  height: number,
  view: View,
): number | null {
  const sides: Side[] = view === 'front' ? ['left', 'right'] : [side]
  const shoulders = sides.map((s) => landmarks[jointIndex('shoulder', s)])
  const hips = sides.map((s) => landmarks[jointIndex('hip', s)])
  if ([...shoulders, ...hips].some((p) => p.visibility <= MIN_VISIBILITY)) return null
  const mean = (points: Point[], axis: 'x' | 'y') => points.reduce((sum, p) => sum + p[axis], 0) / points.length
  const dx = (mean(shoulders, 'x') - mean(hips, 'x')) * width
  const dy = (mean(hips, 'y') - mean(shoulders, 'y')) * height // вверх
  return (Math.abs(Math.atan2(dx, dy)) * 180) / Math.PI
}
