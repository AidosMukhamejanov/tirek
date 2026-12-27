import type { NormalizedLandmark } from '@mediapipe/tasks-vision'

type Look = 'right' | 'left' | 'front' | 'back' // куда смотрит человек, right: вправо по кадру

// Нарисованный человек в кадре 480×640: туловище 140 пикселей
export function person({ look = 'right', elbow = 180, scale = 1, dx = 0 }: { look?: Look; elbow?: number; scale?: number; dx?: number } = {}): NormalizedLandmark[] {
  const half = { right: 0, left: 0, front: 45, back: -45 }[look] // левое плечо в кадре справа, если лицом
  const nose = { right: 14, left: -14, front: 0, back: 0 }[look]
  const bend = (elbow * Math.PI) / 180
  const at: Record<number, [number, number]> = { 0: [nose, -170], 7: [0, -172], 8: [0, -172] }
  for (const [i, sign] of [[0, 1], [1, -1]]) {
    const x = half * sign
    at[11 + i] = [x, -140]
    at[13 + i] = [x, -80]
    at[15 + i] = [x + 55 * Math.sin(bend), -80 - 55 * Math.cos(bend)]
    at[23 + i] = [x * 0.6, 0]
    at[25 + i] = [x * 0.6, 90]
    at[27 + i] = [x * 0.6, 180]
  }
  return Array.from({ length: 33 }, (_, i) => {
    const [x, y] = at[i] ?? [0, 0]
    return { x: (240 + dx + x * scale) / 480, y: (320 + y * scale) / 640, z: 0, visibility: 1 }
  })
}
