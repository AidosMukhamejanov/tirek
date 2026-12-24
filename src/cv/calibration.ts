import type { BodyCheck } from './checkBody.ts'

export type Phase = 'search' | 'position' | 'countdown' | 'workout'

const HOLD_MS = 400 // новая проверка должна продержаться столько, иначе подсказка мигает
const READY_MS = 600 // вместе с HOLD_MS поза верна около секунды
const COUNTDOWN_MS = 3000
const MAX_GAP_MS = 1000 // кадров не было: свернули вкладку или позвонили

// Ведёт пациента от поиска тела до начала тренировки
export function createCalibration() {
  let phase: Phase = 'search'
  let check: BodyCheck = 'no-body' // проверка, которой уже верим
  let differsSince: number | null = null
  let since = 0 // когда началось текущее состояние
  let lastTime = 0

  return (seen: BodyCheck, time: number): { phase: Phase; check: BodyCheck; count: number } => {
    const gap = time - lastTime
    lastTime = time
    if (phase === 'workout') return { phase, check, count: 0 }

    if (gap > MAX_GAP_MS) {
      phase = 'search'
      check = 'no-body'
      differsSince = null
    }

    if (seen === check) differsSince = null
    else if (time - (differsSince ??= time) >= HOLD_MS) {
      check = seen
      differsSince = null
      since = time
    }

    if (check === 'no-body') phase = 'search'
    else if (check !== 'ok') phase = 'position'
    else if (phase !== 'countdown') {
      phase = 'position'
      if (time - since >= READY_MS) {
        phase = 'countdown'
        since = time
      }
    } else if (time - since >= COUNTDOWN_MS) phase = 'workout'

    const left = phase === 'countdown' ? COUNTDOWN_MS - (time - since) : 0
    return { phase, check, count: Math.ceil(left / 1000) }
  }
}
