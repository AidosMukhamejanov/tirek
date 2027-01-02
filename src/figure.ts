import type { Joint, Side } from './cv/angle.ts'
import type { Exercise } from './cv/exercise.ts'

export type Point = { x: number; y: number }
type Limbs = Record<Joint | 'toe', Point>
export type Body = { head: Point; nose: Point; work: Limbs; other: Limbs }

// Длины частей тела в единицах рисунка. Пол: y = 0, вверх отрицательные
const TRUNK = 50
const THIGH = 40
const SHANK = 40
const UPPER_ARM = 28
const FOREARM = 26
const FOOT = 11

const step = (from: Point, deg: number, length: number): Point => ({
  x: from.x + length * Math.sin((deg * Math.PI) / 180),
  y: from.y + length * Math.cos((deg * Math.PI) / 180),
})

// Исходное и конечное положение. rest это порог, сама поза покоя чуть дальше него
export function poseAngles({ angleThresholds: { rest, target } }: Exercise) {
  const start = rest + Math.sign(rest - target) * 20
  return { start: Math.min(180, Math.max(0, start)), target }
}

// Человечек с нужным углом в рабочем суставе. На экране он как в зеркале, то есть как видео с камеры
export function buildBody(exercise: Exercise, side: Side, angle: number): Body {
  const { targetLandmarks, formRules, cameraOrientation } = exercise
  const joint = targetLandmarks[1]
  const bend = 180 - angle
  const front = cameraOrientation === 'front'
  // Правило требует согнуть и вторую ногу: двигаются обе стороны
  const both = formRules.some(
    (r) => r.kind === 'angle' && r.otherSide && r.max !== undefined && r.joints[1] === joint,
  )
  const squat = both && joint === 'knee'
  const lean = squat ? bend * 0.35 : 0

  // Градусы от направления вниз, вперёд (или в сторону от тела, если лицом)
  const limbs = (moves: boolean, out: number): Limbs => {
    let [arm, elbow, thigh, knee] = [front ? 8 : 0, 0, 0, 0]
    if (squat) [arm, thigh, knee] = [bend * 0.9, bend * 0.6, bend]
    else if (moves && joint === 'knee') knee = bend
    else if (moves && joint === 'hip') thigh = bend
    else if (moves && joint === 'shoulder') arm = angle
    else if (moves && joint === 'elbow') elbow = bend
    const hip = { x: front ? 8 * out : 0, y: 0 }
    const neck = step({ x: 0, y: 0 }, 180 - lean, TRUNK)
    const shoulder = { x: neck.x + (front ? 15 * out : 0), y: neck.y }
    const elbowAt = step(shoulder, arm * out, UPPER_ARM)
    const kneeAt = step(hip, thigh * out, THIGH)
    const ankle = step(kneeAt, (thigh - knee) * out, SHANK)
    // Поднятая стопа поворачивается вместе с голенью
    const toe = front ? ankle : step(ankle, squat ? 90 : 90 + thigh - knee, FOOT)
    return {
      shoulder, hip, ankle, toe,
      elbow: elbowAt, wrist: step(elbowAt, (arm + elbow) * out, FOREARM),
      knee: kneeAt,
    }
  }
  const right = side === 'right'
  const work = limbs(true, front && !right ? -1 : 1)
  const other = limbs(both, front && right ? -1 : 1)
  const head = step({ x: 0, y: 0 }, 180 - lean, TRUNK + 18)
  const nose = { x: head.x + (front ? 0 : 10), y: head.y }

  // Правым боком к камере в зеркале человек смотрит влево
  const flip = !front && right ? -1 : 1
  const floor = Math.max(work.ankle.y, other.ankle.y)
  const place = (p: Point): Point => ({ x: p.x * flip, y: p.y - floor })
  const placeAll = (l: Limbs) => Object.fromEntries(Object.entries(l).map(([k, p]) => [k, place(p)])) as Limbs
  return { head: place(head), nose: place(nose), work: placeAll(work), other: placeAll(other) }
}

// Цель в тех же градусах, что и амплитуда: их видит пациент
export const romTarget = ({ rom, angleThresholds: { target } }: Exercise) => (rom === 'flexion' ? 180 - target : target)
