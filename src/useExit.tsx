import { useEffect, useState, type RefObject } from 'react'
import { useLang } from './lang'
import Dialog from './ui/Dialog'
import type { usePain } from './usePain'

export type HoldBack = RefObject<(() => boolean) | null> // «Назад» браузера. true: остаёмся здесь

// Итоги и запись: боль не записалась, а с экрана уходят. Пробуем ещё раз, не вышло: спрашиваем
export function useExit({ keep, forget }: ReturnType<typeof usePain>, holdBackRef: HoldBack, onExit: () => void) {
  const { T } = useLang()
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    holdBackRef.current = () => {
      if (keep()) return false
      setAsking(true)
      return true
    }
    return () => {
      holdBackRef.current = null
    }
  }, [holdBackRef, keep])
  const dialog = asking && (
    <Dialog title={T.exitAsk} text={T.exitWhat} onClose={() => setAsking(false)}>
      <button type="button" className="ui-btn ui-btn--main" onClick={() => setAsking(false)}>{T.stay}</button>
      <button
        type="button"
        className="ui-btn ui-btn--danger"
        onClick={() => {
          forget()
          setAsking(false) // переход назад не мгновенный, а открытый вопрос App принял бы за «закрыть»
          onExit()
        }}
      >
        {T.exit}
      </button>
    </Dialog>
  )
  return { dialog, ask: () => setAsking(true) }
}
