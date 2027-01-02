import { useEffect, useState } from 'react'
import type { Side } from './cv/angle'
import type { Exercise } from './cv/exercise'
import { useLang } from './lang'
import { PosePair } from './ui/BodyArt'

const SLOW_MS = 15_000 // дольше молчать нельзя: пациент решит, что всё сломалось

// Перезагрузка надёжнее: Safari помнит отказ до обновления страницы
export function Retry({ main = true }: { main?: boolean }) {
  const { T } = useLang()
  return <button type="button" className={main ? 'ui-btn ui-btn--main' : 'ui-btn'} onClick={() => location.reload()}>{T.retry}</button>
}

// Пока грузятся экран, камера и модель, пациент видит, как встать. Затянулось: говорим об этом и даём «Повторить»
export function Loading({ exercise, side }: { exercise: Exercise; side: Side }) {
  const { T } = useLang()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="loading">
      <PosePair exercise={exercise} side={side} />
      <div className="ui-joints" aria-hidden><i /><i /><i /></div>
      <p role="status">{slow ? T.loadingSlow : T.loading}</p>
      {slow && <Retry />}
    </div>
  )
}
