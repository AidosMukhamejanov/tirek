import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { jointIndex, type Side } from './angle.ts'
import type { Exercise } from './exercise.ts'

const GOOD = '#00E676'
const MISTAKE = '#FF5252'
const CALM = '#FFFFFF'
const EDGE = '#1C2B29' // тёмный край: линия видна и на белой стене
// Два порога, чтобы точка на границе не мигала
const SHOW_ABOVE = 0.65
const HIDE_BELOW = 0.45
// Видео уходит вперёд, пока модель думает. Рисуем точку на 0.8 шага дальше по её движению
const AHEAD = 0.8
const POINTS = 33

// Кости: туловище и стороны [левая, правая]. Лицо и пальцы для ЛФК не нужны
const TRUNK = [[11, 12], [23, 24], [11, 23], [12, 24]]
const SIDES = [
  [[11, 13], [13, 15], [23, 25], [25, 27], [27, 31]],
  [[12, 14], [14, 16], [24, 26], [26, 28], [28, 32]],
]

// Без focus рисует спокойный скелет одним цветом, с ним выделяет рабочую конечность.
// angle: угол от счётчика, по нему дуга показывает путь от исходного к цели
export function createSkeletonPainter(ctx: CanvasRenderingContext2D, focus?: { exercise: Exercise; side: Side }) {
  const shown: boolean[] = new Array(POINTS).fill(false)
  const [x, y, lastX, lastY] = Array.from({ length: 4 }, () => new Float32Array(POINTS))
  let started = false
  let torso = 0
  let turn = 0 // куда сгибается сустав: 1 или −1 по кадру, 0 ещё не знаем

  const [a, b, c] = focus ? focus.exercise.targetLandmarks.map((j) => jointIndex(j, focus.side)) : [-1, -1, -1]
  const { rest, target } = focus?.exercise.angleThresholds ?? { rest: 0, target: 1 }
  const working = (bone: number[]) => (bone[0] === a && bone[1] === b) || (bone[0] === b && bone[1] === c)
  const [left, right] = SIDES.map((bones) => bones.filter((bone) => !working(bone)))
  const [near, far] = focus?.side === 'left' ? [left, right] : [right, left]
  // Туловище входит в рабочий угол у плеча (бедро → плечо), красим его вместе с рукой
  const trunk = TRUNK.filter((bone) => !working(bone) && !(bone[0] === b && bone[1] === a))

  const add = (bones: number[][]) => {
    for (const [from, to] of bones) {
      if (!shown[from] || !shown[to]) continue
      ctx.moveTo(x[from], y[from])
      ctx.lineTo(x[to], y[to])
    }
  }
  const stroke = (color: string, width: number, edge = false) => {
    if (edge) {
      ctx.strokeStyle = EDGE
      ctx.lineWidth = width * 1.5
      ctx.stroke()
    }
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.stroke()
  }

  return (landmarks: NormalizedLandmark[], mistake: boolean, angle?: number | null) => {
    const { width, height } = ctx.canvas
    for (let i = 0; i < POINTS; i++) {
      const p = landmarks[i]
      shown[i] = p.visibility > (shown[i] ? HIDE_BELOW : SHOW_ABOVE)
      const px = p.x * width
      const py = p.y * height
      x[i] = started ? px + (px - lastX[i]) * AHEAD : px
      y[i] = started ? py + (py - lastY[i]) * AHEAD : py
      lastX[i] = px
      lastY[i] = py
    }
    started = true
    if (shown[11] && shown[12] && shown[23] && shown[24]) {
      torso = Math.hypot(x[11] + x[12] - x[23] - x[24], y[11] + y[12] - y[23] - y[24]) / 2
    }

    // Толщина от размера тела, но не тоньше и не толще, чем читается на этом холсте
    const small = Math.min(width, height)
    const line = Math.min(small * 0.035, Math.max(small * 0.014, torso * 0.085))
    const color = mistake ? MISTAKE : GOOD
    const calm = focus ? CALM : color
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    ctx.beginPath()
    add(far)
    stroke(calm, line * (focus ? 0.35 : 0.5))
    ctx.beginPath()
    add(trunk)
    add(near)
    stroke(calm, line * 0.5, true)
    if (!focus || !shown[a] || !shown[b] || !shown[c]) return

    // Рабочая конечность
    ctx.beginPath()
    ctx.moveTo(x[a], y[a])
    ctx.lineTo(x[b], y[b])
    ctx.lineTo(x[c], y[c])
    stroke(color, line, true)

    // Дуга: где нижняя кость стояла в исходном, где цель и сколько уже пройдено
    const cross = (x[a] - x[b]) * (y[c] - y[b]) - (y[a] - y[b]) * (x[c] - x[b])
    const reach = Math.hypot(x[a] - x[b], y[a] - y[b]) * Math.hypot(x[c] - x[b], y[c] - y[b])
    // Почти прямой сустав качается в обе стороны: сторону помним с прошлого сгибания
    if (Math.abs(cross) > reach * 0.25) turn = Math.sign(cross)
    if (typeof angle === 'number' && turn && torso) {
      const base = Math.atan2(y[a] - y[b], x[a] - x[b])
      const at = (degrees: number) => base + (turn * degrees * Math.PI) / 180
      const done = Math.max(0, Math.min(1, (angle - rest) / (target - rest)))
      const back = target < rest === turn > 0 // дугу ведём от исходного к цели
      const radius = torso * 0.42
      ctx.beginPath()
      ctx.arc(x[b], y[b], radius, at(rest), at(target), back)
      stroke('rgba(255,255,255,0.75)', line * 0.3)
      if (done > 0) {
        ctx.beginPath()
        ctx.arc(x[b], y[b], radius, at(rest), at(rest + (target - rest) * done), back)
        stroke(color, line * (done < 1 ? 0.6 : 0.95)) // дошёл до цели: дуга толще
      }
    }

    // Главный сустав. Ошибка: он крупнее и с «!», чтобы понял и тот, кто не различает цвета
    ctx.beginPath()
    ctx.arc(x[b], y[b], line * (mistake ? 1.7 : 0.95), 0, 2 * Math.PI)
    ctx.fillStyle = CALM
    ctx.fill()
    stroke(color, line * 0.4)
    if (mistake) {
      // «!» симметричен: холст на экране зеркальный
      ctx.beginPath()
      ctx.moveTo(x[b], y[b] - line * 0.9)
      ctx.lineTo(x[b], y[b] + line * 0.15)
      ctx.moveTo(x[b], y[b] + line * 0.85)
      ctx.lineTo(x[b], y[b] + line * 0.86)
      stroke(color, line * 0.5)
    }
  }
}
