import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useLang } from './lang'
import Item from './ui/Item'
import Note from './ui/Note'
import type { usePain } from './usePain'

const PAIN = Array.from({ length: 10 }, (_, i) => i + 1) // 0 не болело: «не ответил» это null
export const STRONG_PAIN = 7 // наше
const BLUR_MS = 300 // наше

// Итоги и запись тренировки. children: записан ли ответ
export default function PainCard({ state, children }: { state: ReturnType<typeof usePain>; children?: ReactNode }) {
  const { T } = useLang()
  const { pain, comment, setPain, setComment, keep } = state
  const [writing, setWriting] = useState(comment !== '')
  const field = useRef<HTMLTextAreaElement>(null)
  // Второе нажатие снимает ответ
  const score = (n: number) => <button key={n} type="button" aria-pressed={n === pain} onClick={() => setPain(n === pain ? null : n)}>{n || T.noPain}</button>
  // Ответили «сильно»: предупреждение встаёт над закреплённой кнопкой, а не под ней. При открытии экрана не двигаем
  const strong = pain !== null && pain >= STRONG_PAIN
  const wasStrong = useRef(strong)
  const warning = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (strong && !wasStrong.current) {
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
      warning.current!.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' })
    }
    wasStrong.current = strong
  }, [strong])
  return (
    <section className="ui-group">
      <div className="painhead">
        <h2 id="pain-label" tabIndex={-1} className="ui-h2">{T.pain}</h2>
        <p id="pain-hint" className="ui-small ui-muted">{T.painOptional}</p>
      </div>
      <div className="ui-pain" role="group" aria-labelledby="pain-label" aria-describedby="pain-hint">
        {score(0)}
        <p>{T.painWeak}</p>
        <div>{PAIN.map(score)}</div>
        <p>{T.painStrong}</p>
      </div>
      {strong && <div ref={warning} role="alert"><Note tone="warn"><strong>{T.say.pain}</strong></Note></div>}
      {writing ? (
        <div className="ui-field ui-field--stack">
          <label htmlFor="comment">{T.commentTitle}</label>
          {/* Пишем чуть позже: надпись о записи сдвинула бы кнопку, на которую как раз нажимают */}
          <textarea
            ref={field}
            id="comment"
            className="ui-input"
            rows={2}
            maxLength={500}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            onBlur={() => setTimeout(keep, BLUR_MS)}
          />
        </div>
      ) : (
        <div className="comment">
          <Item
            onClick={() => {
              flushSync(() => setWriting(true)) // iOS открывает клавиатуру только внутри нажатия
              field.current!.focus()
            }}
          >
            {T.addComment}
          </Item>
        </div>
      )}
      {children}
    </section>
  )
}
