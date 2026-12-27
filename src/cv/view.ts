import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { MIN_VISIBILITY, type Side } from './angle.ts'

export type View = 'side' | 'front'
export type ViewProblem = 'not-side' | 'not-front' | 'wrong-side'

const SIDE_SHIFT = 0.03 // нос впереди ушей на эту долю туловища: уверенно профиль

// Плечи широкие относительно туловища: человек стоит лицом или спиной. null: торс не виден
function isWide(lm: NormalizedLandmark[], width: number, height: number): boolean | null {
  const [ls, rs, lh, rh] = [11, 12, 23, 24].map((i) => lm[i])
  if ([ls, rs, lh, rh].some((p) => p.visibility <= MIN_VISIBILITY)) return null
  const shoulders = Math.hypot((ls.x - rs.x) * width, (ls.y - rs.y) * height)
  const torso = Math.hypot(
    ((ls.x + rs.x - lh.x - rh.x) / 2) * width,
    ((ls.y + rs.y - lh.y - rh.y) / 2) * height,
  )
  return shoulders > torso * 0.35 // лицом около 0.7, боком до 0.25
}

// Какая сторона тела ближе к камере, если стоим боком. null: непонятно
// Нос смотрит вправо по кадру: к камере повёрнут правый бок
export function nearSide(lm: NormalizedLandmark[], width: number, height: number): Side | null {
  const [nose, le, re, ls, rs, lh, rh] = [0, 7, 8, 11, 12, 23, 24].map((i) => lm[i])
  if (nose.visibility <= MIN_VISIBILITY) return null
  const torso = Math.hypot(
    ((ls.x + rs.x - lh.x - rh.x) / 2) * width,
    ((ls.y + rs.y - lh.y - rh.y) / 2) * height,
  )
  const shift = (nose.x - (le.x + re.x) / 2) * width
  if (Math.abs(shift) < torso * SIDE_SHIFT) return null
  return shift > 0 ? 'right' : 'left'
}

// Что не так с ракурсом. null: всё верно или по кадру судить нельзя
export function viewProblem(
  lm: NormalizedLandmark[],
  width: number,
  height: number,
  view: View,
  side: Side,
): ViewProblem | null {
  const wide = isWide(lm, width, height)
  if (wide === null) return null
  if (view === 'front') {
    // Лицом: левое плечо человека в кадре правее правого. Спиной наоборот
    return wide && lm[11].x > lm[12].x ? null : 'not-front'
  }
  if (wide) return 'not-side'
  const near = nearSide(lm, width, height)
  return near && near !== side ? 'wrong-side' : null
}
