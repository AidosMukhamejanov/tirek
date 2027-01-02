import type { NormalizedLandmark } from '@mediapipe/tasks-vision'

// Объёмный человечек перед камерой. Единица длины: туловище. Пропорции сняты с живой записи
export type Pair = [left: number, right: number]
export type Stance = {
  thigh: Pair // градусы вперёд от вертикали
  knee: Pair // сгибание
  lean: number // корпус вперёд
  arm: Pair // руки в стороны
  reach: Pair // руки вперёд
  elbow: Pair // сгибание
  x: number // сдвиг вбок по кадру
  yaw: number // 0: лицом к камере, 90: правым боком, −90: левым
}
export type Camera = { distance: number; height: number; pitch: number; roll: number }
export type Build = { thigh: number; shank: number; arm: number }

type Vec = [x: number, y: number, z: number] // вправо по кадру, вверх, к камере
export const WIDTH = 480
export const HEIGHT = 640

const rad = (deg: number) => (deg * Math.PI) / 180
const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]

export function body(s: Stance, build: Build): Vec[] {
  const yaw = rad(s.yaw)
  const forward: Vec = [Math.sin(yaw), 0, Math.cos(yaw)]
  const left: Vec = [Math.cos(yaw), 0, -Math.sin(yaw)]
  // Точка в осях тела: вперёд, влево, вверх
  const at = (f: number, l: number, u: number): Vec => add(add([0, u, 0], forward, f), left, l)
  const points: Vec[] = Array.from({ length: 33 }, () => [0, 0, 0])
  const lean = rad(s.lean)
  // Точка на корпусе: up вдоль позвоночника, front от него вперёд
  const trunk = (up: number, l: number, front = 0) =>
    at(up * Math.sin(lean) + front * Math.cos(lean), l, up * Math.cos(lean) - front * Math.sin(lean))

  points[0] = trunk(1.35, 0, 0.12)
  for (const [i, sign] of [[0, 1], [1, -1]]) {
    points[7 + i] = trunk(1.37, 0.12 * sign)
    points[11 + i] = trunk(1, 0.33 * sign)
    const [side, fwd, bend] = [rad(s.arm[i]), rad(s.reach[i]), rad(s.elbow[i])]
    const down = Math.cos(side) * Math.cos(fwd)
    const elbow: Vec = [Math.cos(side) * Math.sin(fwd), Math.sin(side) * sign, 1 - build.arm * down]
    points[13 + i] = trunk(elbow[2], 0.33 * sign + build.arm * elbow[1], build.arm * elbow[0])
    // Предплечье сгибается вперёд
    const [fu, ff] = [-down * Math.cos(bend) + elbow[0] * Math.sin(bend), elbow[0] * Math.cos(bend) + down * Math.sin(bend)]
    points[15 + i] = trunk(elbow[2] + build.arm * fu, 0.33 * sign + build.arm * elbow[1] * (1 + Math.cos(bend)), build.arm * (elbow[0] + ff))
    points[23 + i] = at(0, 0.18 * sign, 0)
    const [up, low] = [rad(s.thigh[i]), rad(s.thigh[i] - s.knee[i])]
    const [kf, ku] = [build.thigh * Math.sin(up), -build.thigh * Math.cos(up)]
    points[25 + i] = at(kf, 0.18 * sign, ku)
    points[27 + i] = at(kf + build.shank * Math.sin(low), 0.18 * sign, ku - build.shank * Math.cos(low))
  }
  // Опорная стопа стоит на месте: та, что ниже. Почти вровень: обе
  const [l, r] = [points[27], points[28]]
  const w = Math.min(1, Math.max(0, 0.5 + (r[1] - l[1]) * 5)) // доля левой
  const mix = (n: number) => l[n] * w + r[n] * (1 - w)
  return points.map((p) => [p[0] - mix(0) + s.x, p[1] - mix(1), p[2] - mix(2)])
}

// Настоящий угол ABC в пространстве
export function trueAngle(p: Vec[], a: number, b: number, c: number): number {
  const u = add(p[a], p[b], -1)
  const v = add(p[c], p[b], -1)
  const dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  return (Math.acos(Math.max(-1, Math.min(1, dot / Math.hypot(...u) / Math.hypot(...v)))) * 180) / Math.PI
}

// Проекция в доли кадра. Туловище на расстоянии distance занимает 1/distance высоты кадра
export function project(points: Vec[], c: Camera): NormalizedLandmark[] {
  const [cp, sp, cr, sr] = [Math.cos(rad(c.pitch)), Math.sin(rad(c.pitch)), Math.cos(rad(c.roll)), Math.sin(rad(c.roll))]
  return points.map(([x, y, z]) => {
    const [up, far] = [y - c.height, c.distance - z]
    const depth = far * cp + up * sp
    const [px, py] = [(HEIGHT * x) / depth, (-HEIGHT * (up * cp - far * sp)) / depth]
    return { x: 0.5 + (px * cr - py * sr) / WIDTH, y: 0.5 + (px * sr + py * cr) / HEIGHT, z: 0, visibility: 1 }
  })
}
