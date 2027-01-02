import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import type { Side } from '../../src/cv/angle.ts'
import { HEIGHT, WIDTH } from './body.ts'

export type Rng = () => number

export function createRng(key: string): Rng {
  let a = 2166136261
  for (const ch of key) a = Math.imul(a ^ ch.charCodeAt(0), 16777619)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const between = (rng: Rng, a: number, b: number) => a + (b - a) * rng()
const gauss = (rng: Rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng())

export type Noise = {
  level: number // 1: как на живой записи
  memory: number // мс, за сколько ошибка «забывается»
  outliers: number // доля кадров, где точка прыгает
  swaps: number // путаниц левой и правой ноги в секунду
  swapMs: [number, number] // сколько длится одна
  flicker: number // доля кадров, где модель на миг передумывает
  light: number // 1: хороший свет. Меньше: видимость падает и гуляет
}

// Живая запись, модель full против heavy: общая ошибка точки 0.026 туловища, колена 3°, память 130 мс.
// Стоя углы дрожат втрое меньше, чем в движении. Разбор: docs/reports/cv-engineer.md
const COMMON = 0.017
const own = (visibility: number) => (visibility > 0.8 ? 0.02 : visibility > 0.5 ? 0.027 : visibility > 0.3 ? 0.057 : 0.07)

const LEG = [23, 24, 25, 26, 27, 28]
const USED = [0, 7, 8, 11, 12, 13, 14, 15, 16, ...LEG]

// Видимость с той же записи: лицом всё около 0.98, боком дальняя сторона закрыта телом
function visibility(i: number, far: Side | null, legsApart: boolean): number {
  const farPoint = far && i >= 11 && (i % 2 === 1) === (far === 'left')
  if (!farPoint) return i === 25 || i === 26 || i === 27 || i === 28 ? 0.96 : 0.98
  if (i <= 12 || i === 23 || i === 24) return 0.98
  if (i <= 16) return 0.15
  return (i < 27 ? 0.34 : 0.48) + (legsApart ? 0.4 : 0)
}

export function createNoise(rng: Rng, noise: Noise) {
  const wander = () => {
    let v = gauss(rng)
    return (dt: number, memory: number) => {
      const keep = Math.exp(-dt / memory)
      return (v = v * keep + gauss(rng) * Math.sqrt(1 - keep * keep))
    }
  }
  const common = [wander(), wander()]
  const mine = Array.from({ length: 33 }, () => [wander(), wander(), wander()])
  const shade = wander() // тень и свет меняются медленно
  let last: NormalizedLandmark[] | null = null
  let swapLeft = 0

  return (clean: NormalizedLandmark[], dt: number, far: Side | null, legsApart: boolean): NormalizedLandmark[] => {
    const torso = Math.hypot(((clean[11].x + clean[12].x - clean[23].x - clean[24].x) / 2) * WIDTH, ((clean[11].y + clean[12].y - clean[23].y - clean[24].y) / 2) * HEIGHT)
    const cx = common[0](dt, noise.memory) * COMMON
    const cy = common[1](dt, noise.memory) * COMMON
    const dark = shade(dt, 600)
    if (swapLeft > 0) swapLeft -= dt
    else if (rng() < (noise.swaps * dt) / 1000) swapLeft = between(rng, ...noise.swapMs)
    const flicked = noise.flicker > 0 && rng() < noise.flicker

    const seen = clean.map((p, i) => {
      if (!USED.includes(i)) return { ...p, visibility: 0 }
      const [nx, ny, nv] = [mine[i][0](dt, noise.memory), mine[i][1](dt, noise.memory), mine[i][2](dt, 200)]
      let v = visibility(i, far, legsApart) * noise.light + nv * (noise.light < 1 ? 0.07 : 0.03) + dark * (1 - noise.light) * 0.25
      v = Math.max(0.02, Math.min(1, v))
      const from = last?.[i] ?? p
      const speed = Math.hypot((p.x - from.x) * WIDTH, (p.y - from.y) * HEIGHT) / torso / (dt / 1000)
      const size = own(v) * (0.4 + 0.6 * Math.min(1, speed)) * noise.level * (noise.light < 1 ? 1.5 : 1)
      let [x, y] = [nx * size + cx * noise.level, ny * size + cy * noise.level]
      if (rng() < noise.outliers) {
        x += gauss(rng) * 0.4
        y += gauss(rng) * 0.4
      }
      return { x: p.x + (x * torso) / WIDTH, y: p.y + (y * torso) / HEIGHT, z: 0, visibility: v }
    })
    last = clean
    // Модель путает ноги: точки меняются местами вместе с видимостью
    if (swapLeft > 0 !== flicked) for (const i of [25, 27]) [seen[i], seen[i + 1]] = [seen[i + 1], seen[i]]
    return seen
  }
}
