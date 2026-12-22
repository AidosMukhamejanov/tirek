// Фильтр One Euro: экспоненциальное сглаживание, где α зависит от скорости.
// Стоишь: сглаживаем сильно. Двигаешься: слабо, чтобы не отставать.

export type OneEuroParams = {
  minCutoff: number // Гц: меньше = спокойнее в покое
  beta: number // больше = меньше отставание в движении
  dCutoff: number // Гц: сглаживание самой скорости
}

// α (доля нового замера) с учётом паузы между кадрами dt в секундах
function alpha(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff)
  return 1 / (1 + tau / dt)
}

export function createOneEuro({ minCutoff, beta, dCutoff }: OneEuroParams) {
  let value: number | null = null
  let speed = 0 // градусов в секунду
  let lastTime = 0

  return {
    next(raw: number, timeMs: number): number {
      if (value === null) {
        value = raw
        speed = 0
        lastTime = timeMs
        return value
      }
      const dt = (timeMs - lastTime) / 1000
      if (dt <= 0) return value
      lastTime = timeMs

      speed += alpha(dCutoff, dt) * ((raw - value) / dt - speed)
      const cutoff = minCutoff + beta * Math.abs(speed)
      value += alpha(cutoff, dt) * (raw - value)
      return value
    },
    reset() {
      value = null
    },
  }
}
