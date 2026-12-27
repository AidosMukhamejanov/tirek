import type { NormalizedLandmark } from '@mediapipe/tasks-vision'

type Look = 'right' | 'left' | 'front' | 'back' // куда смотрит человек, right: вправо по кадру

type Options = {
  look?: Look
  elbow?: number
  scale?: number
  dx?: number
  // Градусы от прямой стойки, вперёд: вправо по кадру. Ноги: [левая, правая]
  thigh?: [number, number]
  knee?: [number, number]
  lean?: number
}

const rad = (deg: number) => (deg * Math.PI) / 180

// Нарисованный человек в кадре 480×640: туловище 140 пикселей
export function person({ look = 'right', elbow = 180, scale = 1, dx = 0, thigh = [0, 0], knee = [0, 0], lean = 0 }: Options = {}): NormalizedLandmark[] {
  const half = { right: 0, left: 0, front: 45, back: -45 }[look] // левое плечо в кадре справа, если лицом
  const nose = { right: 14, left: -14, front: 0, back: 0 }[look]
  const bend = rad(elbow)
  const at: Record<number, [number, number]> = { 0: [nose, -170], 7: [0, -172], 8: [0, -172] }
  for (const [i, sign] of [[0, 1], [1, -1]]) {
    const x = half * sign
    at[11 + i] = [x, -140]
    at[13 + i] = [x, -80]
    at[15 + i] = [x + 55 * Math.sin(bend), -80 - 55 * Math.cos(bend)]
    at[23 + i] = [x * 0.6, 0]
    const [up, low] = [rad(thigh[i]), rad(thigh[i] - knee[i])]
    at[25 + i] = [x * 0.6 + 90 * Math.sin(up), 90 * Math.cos(up)]
    at[27 + i] = [at[25 + i][0] + 90 * Math.sin(low), at[25 + i][1] + 90 * Math.cos(low)]
  }
  for (const p of Object.values(at)) if (p[1] < 0) p[0] -= p[1] * Math.tan(rad(lean)) // всё выше бёдер
  return Array.from({ length: 33 }, (_, i) => {
    const [x, y] = at[i] ?? [0, 0]
    return { x: (240 + dx + x * scale) / 480, y: (320 + y * scale) / 640, z: 0, visibility: 1 }
  })
}
