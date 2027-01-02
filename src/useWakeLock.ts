const CHECK_MS = 15_000 // наше: как часто проверяем, что экран ещё не гаснет

// Не даёт экрану погаснуть, пока не позвали возвращённую функцию
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null
  let asking = false
  let done = false

  // Блокировку снимает браузер, когда вкладку сворачивают, и система, когда экономит заряд
  const request = async () => {
    if (asking || document.visibilityState !== 'visible' || (lock && !lock.released)) return
    asking = true
    try {
      lock = await navigator.wakeLock.request('screen')
      if (done) lock.release().catch(() => {})
    } catch {
      // Старый браузер или режим энергосбережения: тренировка работает и без этого, спросим ещё раз
    } finally {
      asking = false
    }
  }
  request()
  const timer = setInterval(request, CHECK_MS)
  document.addEventListener('visibilitychange', request)
  // Safari даёт первую блокировку только в течение 5 секунд после нажатия
  document.addEventListener('click', request)

  return () => {
    done = true
    clearInterval(timer)
    document.removeEventListener('visibilitychange', request)
    document.removeEventListener('click', request)
    lock?.release().catch(() => {})
  }
}
