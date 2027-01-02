import type { Side } from '../../src/cv/angle.ts'
import type { Build, Camera, Pair, Stance } from './body.ts'
import { between, type Noise, type Rng } from './noise.ts'

export type Kind = 'squat' | 'arm-raise' | 'knee-flexion'
export const KINDS: Kind[] = ['squat', 'arm-raise', 'knee-flexion']

// Пороги повторены нарочно: стенд судит по ним обе версии движка, даже если версия их поменяет
export const GOALS = {
  squat: { rest: 160, target: 100, min: 800, stand: 176, joints: ['hip', 'knee', 'ankle'], flexion: true },
  'arm-raise': { rest: 30, target: 80, min: 800, stand: 17, joints: ['hip', 'shoulder', 'elbow'], flexion: false },
  'knee-flexion': { rest: 160, target: 100, min: 500, stand: 176, joints: ['hip', 'knee', 'ankle'], flexion: true },
} as const
export const rangeOf = (kind: Kind) => Math.abs(GOALS[kind].target - GOALS[kind].rest)
export const standWay = (kind: Kind) => -Math.abs(GOALS[kind].stand - GOALS[kind].rest)

// Одно движение. depth и back: путь от rest к цели в градусах, как в счётчике
export type Move = {
  name?: string // чужое движение из OTHER, без имени: само упражнение
  depth: number
  down: number
  hold: number
  up: number
  gap: number
  back: number
}
// from: момент движения 0 → 4: вниз 0–1, остановка 1–2, вверх 2–3, отдых 3–4
export type Drop = { move: number; from: number; ms: number; stall: boolean } // stall: кадров нет вовсе, иначе нет человека

export type Scenario = {
  id: string
  title: string
  kinds?: Kind[]
  heavy?: boolean // долгий: меньше прогонов
  hint?: boolean // подсказка здесь уместна
  moves: (rng: Rng, kind: Kind) => Move[]
  noise?: Partial<Noise>
  camera?: (rng: Rng) => Partial<Camera>
  yaw?: (rng: Rng) => number // насколько повернулся от нужного ракурса
  drift?: (rng: Rng, kind: Kind) => { x: number; atMove: number } // шаг в сторону между повторами
  drops?: (rng: Rng, moves: Move[]) => Drop[]
}

const times = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i))
const LEGS: Kind[] = ['squat', 'knee-flexion']

function usual(rng: Rng, kind: Kind, change: Partial<Move> = {}): Move {
  return {
    depth: rangeOf(kind) + between(rng, 12, 28),
    down: between(rng, 900, 1500),
    hold: between(rng, 50, 500),
    up: between(rng, 900, 1500),
    gap: between(rng, 500, 1400),
    back: standWay(kind) + between(rng, -2, 4),
    ...change,
  }
}
// Весь повтор за долю от предела minRepMs, внизу почти без остановки
const timed = (rng: Rng, kind: Kind, from: number, to: number): Partial<Move> => {
  const half = (GOALS[kind].min * between(rng, from, to)) / 2
  return { down: half, hold: 0, up: half, gap: between(rng, 700, 1400) }
}
const reps = (change: (rng: Rng, kind: Kind, i: number) => Partial<Move> = () => ({}), n = 5) =>
  (rng: Rng, kind: Kind) => times(n, (i) => usual(rng, kind, change(rng, kind, i)))
const others = (name: string, change: (rng: Rng) => Partial<Move> = () => ({}), n = 5) =>
  (rng: Rng, kind: Kind) => times(n, () => usual(rng, kind, { name, depth: 1, ...change(rng) }))

export const SCENARIOS: Scenario[] = [
  { id: 'usual', title: 'Обычные повторы', moves: reps() },
  { id: 'fast', title: 'Быстрые, 0.95–1.2 с', moves: reps((r) => ({ down: between(r, 450, 560), hold: between(r, 30, 80), up: between(r, 450, 560) })) },
  { id: 'limit', title: 'На 0–19% дольше предела: 0.8–0.95 с, колено 0.5–0.6 с', moves: reps((r, k) => timed(r, k, 1, 1.19)) },
  { id: 'uneven-rep', title: 'Быстро вниз, спокойно вверх, 1.1–1.5 с', moves: reps((r) => {
    const [ms, down] = [between(r, 1100, 1500), between(r, 0.2, 0.33)]
    return { down: ms * down, hold: 0, up: ms * (1 - down) }
  }) },
  { id: 'slow', title: 'Медленные, 6–10 с', heavy: true, moves: reps((r) => ({ down: between(r, 3000, 5000), up: between(r, 3000, 5000) }), 3) },
  { id: 'small', title: 'Малая амплитуда, на 5–9° глубже цели', moves: reps((r, k) => ({ depth: rangeOf(k) + between(r, 5, 9) })) },
  { id: 'large', title: 'Большая амплитуда', moves: reps((r, k) => ({ depth: rangeOf(k) + between(r, 32, 45), down: between(r, 1200, 1800), up: between(r, 1200, 1800) })) },
  { id: 'partial', title: 'Неполные, не дошёл 10–25°', moves: reps((r, k) => ({ depth: rangeOf(k) - between(r, 10, 25) })) },
  { id: 'hold', title: 'Остановка внизу 3–6 с', heavy: true, moves: reps((r) => ({ hold: between(r, 3000, 6000) }), 3) },
  { id: 'quick-gap', title: 'Повторы подряд без отдыха', moves: reps((r) => ({ hold: 50, gap: between(r, 0, 120) })) },
  { id: 'half-back', title: 'Вернулся не до конца, на 12–22° мимо', hint: true, moves: reps((r, k, i) => ({ back: i % 3 === 2 ? standWay(k) : between(r, 12, 22), gap: between(r, 200, 900) }), 6) },
  { id: 'soft-rest', title: 'Стоит на 4–8° дальше порога покоя', moves: reps((r) => ({ back: between(r, -8, -4) })) },
  { id: 'edge-rest', title: 'Покачивание у исходного между повторами', moves: (r, k) => reps()(r, k).flatMap((m) => [m, ...times(2, () => usual(r, k, { depth: between(r, 5, 20), down: 350, up: 350, gap: 200 }))]) },
  { id: 'edge-target', title: 'Дрожит у цели, ±8°', moves: (r, k) => reps(undefined, 4)(r, k).flatMap((m) => times(4, (i) => ({ ...m, depth: rangeOf(k) + 8, hold: 0, gap: 0, ...(i < 3 && { back: rangeOf(k) - 8, up: 300 }), ...(i && { down: 300 }), ...(i === 3 && { gap: m.gap }) }))) },
  { id: 'noisy', title: 'Шум точек вдвое сильнее', moves: reps(), noise: { level: 2 } },
  { id: 'noisy-partial', title: 'Неполные при шуме вдвое сильнее', moves: reps((r, k) => ({ depth: rangeOf(k) - between(r, 12, 25) })), noise: { level: 2 } },
  { id: 'outliers', title: 'Выбросы точек, 2% кадров', moves: reps(), noise: { outliers: 0.02 } },
  { id: 'swaps', title: 'Модель путает левую и правую ногу', kinds: LEGS, moves: reps(), noise: { swaps: 0.6 } },
  { id: 'drop-short', title: 'Пропажа 0.1–0.45 с', moves: reps(), drops: (r, m) => m.map((_, move) => ({ move, from: between(r, 0, 3.5), ms: between(r, 100, 450), stall: r() < 0.5 })) },
  { id: 'drop-long', title: 'Пропажа 0.6–2 с', moves: reps(), drops: (r, m) => m.map((_, move) => ({ move, from: between(r, 0, 3.5), ms: between(r, 600, 2000), stall: r() < 0.5 })) },
  { id: 'stall', title: 'Заминка кадров 0.3–0.4 с в каждом повторе 1.2–1.8 с', moves: reps((r) => ({ down: between(r, 580, 880), hold: 40, up: between(r, 580, 880) })), drops: (r, m) => m.map((_, move) => ({ move, from: between(r, 0, 3), ms: between(r, 300, 400), stall: true })) },
  { id: 'dark', title: 'Плохой свет, видимость около 0.6', moves: reps(), noise: { light: 0.65 } },
  { id: 'combo', title: 'Всё сразу: темно, выбросы, путаница, короткие пропажи', moves: reps(), noise: { light: 0.75, outliers: 0.01, swaps: 0.2 }, drops: (r, m) => m.map((_, move) => ({ move, from: between(r, 0, 3.5), ms: between(r, 100, 450), stall: r() < 0.5 })) },
  { id: 'far', title: 'Далеко, туловище 11–13% кадра', moves: reps(), noise: { level: 1.3 }, camera: (r) => ({ distance: between(r, 7.7, 9) }) },
  { id: 'near', title: 'Близко, туловище 22–23% кадра', moves: reps(), camera: (r) => ({ distance: between(r, 4.35, 4.55) }) },
  { id: 'tilt', title: 'Камера снизу и с наклоном', moves: reps(), camera: (r) => ({ height: 0.3, pitch: between(r, 10, 14), roll: between(r, -10, 10) }) },
  { id: 'yaw', title: 'Стоит вполоборота, 15–25°', moves: reps(), yaw: (r) => between(r, 15, 25) * (r() < 0.5 ? -1 : 1) },
  { id: 'step', title: 'Шаг в сторону посреди подхода', moves: reps((_, __, i) => (i === 2 ? { name: 'walk', depth: 1 } : {})), drift: (r) => ({ x: between(r, 0.4, 0.8) * (r() < 0.5 ? -1 : 1), atMove: 2 }) },
  { id: 'x-jerk', title: 'Рывок короче предела: 0.5–0.8 с, колено 0.31–0.5 с', moves: reps((r, k) => timed(r, k, 0.62, 1)) },
  { id: 'x-creep', title: 'Сполз на 12–24° за 1 с, потом рывок', moves: (r, k) => reps(undefined, 5)(r, k).flatMap((m) => {
    const crept = standWay(k) + between(r, 12, 24)
    return [{ ...m, depth: crept, back: crept, down: 1000, hold: 0, up: 1, gap: 0 }, { ...m, ...timed(r, k, 0.5, 0.88) }]
  }) },
  { id: 'swaps-long', title: 'Путаница ног 0.3–2 с с миганием', kinds: LEGS, moves: reps(), noise: { swaps: 0.15, swapMs: [300, 2000], flicker: 0.1 } },
  { id: 'x-other-curl', title: 'Сгибает другую ногу', kinds: LEGS, moves: others('curl-other') },
  { id: 'x-other-swaps', title: 'Сгибает другую ногу, модель путает', kinds: LEGS, moves: others('curl-other'), noise: { swaps: 0.6 } },
  { id: 'x-other-long', title: 'Сгибает другую ногу, путаница 0.3–2 с с миганием', kinds: LEGS, moves: others('curl-other'), noise: { swaps: 0.15, swapMs: [300, 2000], flicker: 0.1 } },
  { id: 'alternate', title: 'Ноги поочерёдно без пауз, 0.9–1.3 с каждая', kinds: ['knee-flexion'], moves: (r, k) => times(10, (i) => {
    const half = between(r, 450, 650)
    return usual(r, k, { down: half, hold: 0, up: half, gap: 0, ...(i % 2 && { name: 'curl-other', depth: 1 }) })
  }) },
  { id: 'x-march', title: 'Подъём колена рабочей ноги', kinds: LEGS, moves: others('march') },
  { id: 'x-march-other', title: 'Подъём колена второй ноги', kinds: LEGS, moves: others('march-other') },
  { id: 'x-curl', title: 'Пятка к ягодице вместо приседа', kinds: ['squat'], moves: others('curl') },
  { id: 'x-squat', title: 'Присед вместо сгибания колена', kinds: ['knee-flexion'], moves: others('squat') },
  { id: 'x-bend', title: 'Наклон вперёд', moves: others('bend') },
  { id: 'x-walk', title: 'Ходьба на месте', moves: others('walk', (r) => ({ down: 300, hold: 0, up: 300, gap: between(r, 0, 100) }), 14) },
  { id: 'x-sit', title: 'Сел на стул на 33 с и встал', kinds: LEGS, heavy: true, moves: others('sit', () => ({ hold: 33_000 }), 1) },
  { id: 'x-other-arm', title: 'Подъём другой руки', kinds: ['arm-raise'], moves: others('other-arm') },
  { id: 'x-reach', title: 'Рука вперёд, а не в сторону', kinds: ['arm-raise'], moves: others('reach') },
  { id: 'x-diagonal', title: 'Рука под 60–80° к «в сторону»', kinds: ['arm-raise'], moves: others('diagonal') },
  { id: 'x-biceps', title: 'Сгибание локтя вместо подъёма', kinds: ['arm-raise'], moves: others('biceps') },
]

export type Style = { profile: 'cosine' | 'jerk'; build: Build; thighShare: number; leanShare: number; elbow: number }

// 0 → 1 плавно
const ease = (u: number, style: Style) =>
  style.profile === 'cosine' ? (1 - Math.cos(Math.PI * u)) / 2 : u * u * u * (10 - 15 * u + 6 * u * u)

export const lengthOf = (m: Move) => m.down + m.hold + m.up + m.gap

// Путь в момент t движения. before: откуда начали
export function wayAt(m: Move, before: number, t: number, style: Style): number {
  if (t < m.down) return before + (m.depth - before) * ease(t / m.down, style)
  if (t < m.down + m.hold) return m.depth
  const u = Math.min(1, (t - m.down - m.hold) / m.up)
  return m.depth + (m.back - m.depth) * ease(u, style)
}

// Чужие движения: k от 0 до 1. work: номер рабочей стороны, n: номер движения подряд
type Change = (s: Stance, k: number, work: 0 | 1, n: number, style: Style) => void
const both = (a: number): Pair => [a, a]
const march = (s: Stance, k: number, leg: 0 | 1, size = 1) => {
  s.thigh[leg] = 75 * k * size
  s.knee[leg] = 4 + 88 * k * size
}
const squat = (s: Stance, flex: number, style: Style) => {
  s.knee = both(flex)
  s.thigh = both(flex * style.thighShare)
  s.lean = flex * style.leanShare
}
const OTHER: Record<string, Change> = {
  march: (s, k, work) => march(s, k, work),
  'march-other': (s, k, work) => march(s, k, work ? 0 : 1),
  curl: (s, k, work) => { s.knee[work] = 4 + 90 * k },
  'curl-other': (s, k, work) => { s.knee[work ? 0 : 1] = 4 + 95 * k },
  squat: (s, k, _, __, style) => squat(s, 4 + 91 * k, style),
  sit: (s, k, _, __, style) => squat(s, 4 + 91 * k, { ...style, thighShare: 0.85 }),
  bend: (s, k) => { s.lean = 70 * k; s.knee = both(4 + 12 * k); s.reach = both(70 * k) },
  walk: (s, k, work, n) => march(s, k, n % 2 ? work : work ? 0 : 1, 0.7),
  'other-arm': (s, k, work) => { s.arm[work ? 0 : 1] = 10 + 90 * k },
  reach: (s, k, work) => { s.reach[work] = 90 * k; s.arm[work] = 10 * (1 - k) },
  // Рука идёт вверх в плоскости между «в сторону» и «вперёд», у каждого движения своя: 60, 65, 70, 75, 80°
  diagonal: (s, k, work, n) => {
    const [turn, up] = [((60 + (n % 5) * 5) * Math.PI) / 180, ((9 + 88 * k) * Math.PI) / 180]
    s.arm[work] = (Math.asin(Math.sin(up) * Math.cos(turn)) * 180) / Math.PI
    s.reach[work] = (Math.atan2(Math.sin(up) * Math.sin(turn), Math.cos(up)) * 180) / Math.PI
  },
  biceps: (s, k, work) => { s.elbow[work] = 8 + 125 * k },
}

export function stanceAt(kind: Kind, side: Side, m: Move | null, n: number, value: number, style: Style): Stance {
  const work = side === 'left' ? 0 : 1
  const s: Stance = {
    thigh: [0, 0], knee: [4, 4], lean: 2, arm: [10, 10], reach: [0, 0], elbow: both(style.elbow), x: 0,
    yaw: kind === 'arm-raise' ? 0 : side === 'right' ? 90 : -90,
  }
  if (m?.name) OTHER[m.name](s, value, work, n, style)
  else {
    const goal = GOALS[kind]
    const angle = goal.rest + Math.sign(goal.target - goal.rest) * value
    if (kind === 'squat') squat(s, 180 - angle, style)
    else if (kind === 'knee-flexion') s.knee[work] = 180 - angle
    else s.arm[work] = angle - 8.5 // плечи шире таза: опущенная рука уже даёт угол 8.5°
  }
  return s
}
