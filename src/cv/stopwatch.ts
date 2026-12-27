const GAP_MS = 1000 // такого перерыва между кадрами экрана нет: вкладку скрывали

// Сколько мс подряд длится состояние, пока страница на экране.
// Вызывать на каждом requestAnimationFrame: в скрытой вкладке он стоит, и после возврата отсчёт идёт заново
export function createStopwatch() {
  let since: number | null = null
  let lastTime = 0

  return (on: boolean, time: number): number => {
    if (!on || time - lastTime > GAP_MS) since = null
    lastTime = time
    return on ? time - (since ??= time) : 0
  }
}
