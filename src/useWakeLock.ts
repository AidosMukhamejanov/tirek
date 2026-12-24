import { useEffect } from 'react'

// Не даёт экрану погаснуть, пока компонент на экране
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined
    let done = false

    // Браузер снимает блокировку, когда вкладку сворачивают: просим снова
    const request = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const next = await navigator.wakeLock.request('screen')
        if (done) next.release()
        else lock = next
      } catch {
        // Старый браузер или режим энергосбережения: тренировка работает и без этого
      }
    }
    request()
    document.addEventListener('visibilitychange', request)

    return () => {
      done = true
      document.removeEventListener('visibilitychange', request)
      lock?.release()
    }
  }, [])
}
