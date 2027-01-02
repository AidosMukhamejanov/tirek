import { useEffect, useState } from 'react'
import { elapsed, formatClock, type clock } from './session'
import { Ring } from './ui/charts'

type Props = { from: ReturnType<typeof clock>; seconds: number; onEnd: () => void }

// Отдельно от PoseCam: раз в секунду перерисовывается только кольцо
export default function RestTimer({ from, seconds, onEnd }: Props) {
  const [left, setLeft] = useState(seconds)
  useEffect(() => {
    const timer = setInterval(() => {
      // По часам, а не по тикам: в свёрнутой вкладке таймеры почти стоят
      const now = Math.max(0, Math.ceil(seconds - elapsed(from) / 1000))
      setLeft(now)
      if (now === 0) onEnd()
    }, 200)
    return () => clearInterval(timer)
  }, [from, seconds, onEnd])
  return (
    <Ring value={left / seconds} width={12} className="ui-ring--far">
      <p role="timer" className="ui-num">{formatClock(left)}</p>
    </Ring>
  )
}
