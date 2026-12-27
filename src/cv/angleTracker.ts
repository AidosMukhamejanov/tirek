import { createOneEuro } from './oneEuro.ts'

// Подобрано на имитации приседа с шумом и выбросами
const FILTER = { minCutoff: 0.7, beta: 0.02, dCutoff: 1 }
export const HOLD_MS = 500 // столько прощаем пропажу сустава из виду

// Следит за углом между кадрами
// median: без одиночных выбросов и почти без отставания, по нему считаем повторы и амплитуду
// smooth: ещё сглажен, только чтобы цифра на экране не прыгала
export function createAngleTracker() {
  const filter = createOneEuro(FILTER)
  let recent: number[] = [] // три последних замера
  let value: { median: number; smooth: number } | null = null
  let seenAt = 0

  return (angle: number | null, timeMs: number) => {
    const late = timeMs - seenAt > HOLD_MS
    if (angle === null) {
      // Короткий сбой: держим прошлое значение. Долгий: забываем всё
      if (late) value = null
      return value
    }
    // После долгого перерыва старая история не годится
    if (late) {
      filter.reset()
      recent = []
    }
    seenAt = timeMs

    // Медиана из трёх выкидывает одиночный скачок
    recent = [...recent.slice(-2), angle]
    const median = [...recent].sort((a, b) => a - b)[Math.floor(recent.length / 2)]
    value = { median, smooth: filter.next(median, timeMs) }
    return value
  }
}
