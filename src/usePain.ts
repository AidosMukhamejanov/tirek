import { useEffect, useRef, useState } from 'react'
import { STRONG_PAIN } from './PainCard'
import type { SaveResult } from './session'

type Start = { pain: number | null; comment: string; status: SaveResult }

// Боль и комментарий: балл пишем сразу, комментарий когда дописали, свернули или ушли.
// typing: в комментарии есть незаписанное. write на всё время экрана один
export function usePain(start: Start, write: (pain: number | null, comment: string) => SaveResult | 'missing') {
  const [pain, setPain] = useState(start.pain)
  const [comment, setComment] = useState(start.comment)
  const [status, setStatus] = useState<SaveResult | 'missing' | 'typing'>(start.status)
  const now = useRef({ pain, comment, dirty: start.status !== 'saved' }) // dirty: на экране есть то, чего нет в записи
  const [save] = useState(() => () => {
    const result = write(now.current.pain, now.current.comment)
    now.current.dirty = result === 'failed' || result === 'broken' // missing: записи больше нет, беречь нечего
    setStatus(result)
    return !now.current.dirty
  })
  // true: терять нечего
  const [keep] = useState(() => () => !now.current.dirty || save())

  // Кнопка под фокусом исчезла вместе с ошибкой или появилась ошибка: ведём к причине, потом к вопросу о боли
  const lost = status === 'failed' || status === 'broken' ? status : null
  const before = useRef(lost)
  useEffect(() => {
    if (before.current === lost) return
    before.current = lost
    if (document.activeElement === document.body) {
      // Боль сильная: «прекратите упражнение» важнее ошибки записи, с экрана его не уводим
      document.getElementById(lost ? 'pain-lost' : 'pain-label')?.focus({ preventScroll: (now.current.pain ?? 0) >= STRONG_PAIN })
    }
  }, [lost])

  useEffect(() => {
    addEventListener('pagehide', keep)
    document.addEventListener('visibilitychange', keep) // свёрнутую вкладку телефон может закрыть молча
    return () => {
      removeEventListener('pagehide', keep)
      document.removeEventListener('visibilitychange', keep)
      keep()
    }
  }, [keep])

  return {
    pain, comment, status, lost, save, keep,
    setPain(next: number | null) {
      now.current.pain = next
      setPain(next)
      save()
    },
    setComment(next: string) {
      Object.assign(now.current, { comment: next, dirty: true })
      setComment(next)
      setStatus((s) => (s === 'saved' ? 'typing' : s))
    },
    forget() {
      now.current.dirty = false
    },
  }
}
