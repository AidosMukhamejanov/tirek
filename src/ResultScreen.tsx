import { useState } from 'react'
import { formatDuration, saveSession, type SaveResult, type Session } from './session'
import type { Setup } from './setup'
import { T } from './texts'
import Track from './Track'

const PAIN = Array.from({ length: 11 }, (_, i) => i) // 0 не болело: «не ответил» это null
const STRONG_PAIN = 7 // наше
const STATUS = { auto: T.onlyHere, saved: T.savedHere, failed: T.saveFailed, broken: T.saveBroken }

// saved: удалось ли записать подход до открытия экрана
type Props = Setup & { session: Session; saved: SaveResult; onAgain: () => void; onChoose: () => void }

export default function ResultScreen({ exercise, side, session, saved, onAgain, onChoose }: Props) {
  const [pain, setPain] = useState<number | null>(null)
  const [comment, setComment] = useState('')
  // auto: повторы записаны, боль и комментарий ещё нет
  const [status, setStatus] = useState<keyof typeof STATUS>(saved === 'saved' ? 'auto' : saved)
  const edited = () => setStatus((s) => (s === 'saved' ? 'auto' : s))
  const failed = status === 'failed' || status === 'broken'
  const [set] = session.sets
  // Попытка без засчитанных повторов могла быть другим движением: амплитудой упражнения её не называем
  const best = set.rom.length ? Math.max(...set.rom) : set.best_attempt

  function save() {
    setStatus(saveSession({ ...session, pain, pain_comment: comment.trim() || null }))
  }

  return (
    <main className="split">
      <section className="dark stage">
        <h1 tabIndex={-1}>{T.results}</h1>
        <p style={{ color: 'var(--muted)' }}>{exercise.name}, {T.side[side].toLowerCase()} сторона</p>
        <p className="count" style={{ margin: '12px 0 16px' }}>
          <span style={{ fontSize: 112 }}>{set.reps}</span> {T.of} {set.goal}
        </p>
        <Track reps={set.reps} goal={set.goal} />
        <dl className="facts">
          {best !== null && <div><dt>{set.rom.length ? T.bestRom : T.bestAttempt}</dt><dd>{best}°</dd></div>}
          <div><dt>{T.time}</dt><dd>{formatDuration(set.duration_ms)}</dd></div>
          {set.missed > 0 && <div><dt>{T.missed}</dt><dd>{set.missed}</dd></div>}
        </dl>
      </section>

      <section className="sheet">
        <div role="group" aria-labelledby="pain-label" aria-describedby="pain-hint">
          <h2 id="pain-label">{T.pain}</h2>
          <p id="pain-hint" style={{ fontSize: 15, color: 'var(--muted)' }}>{T.painHint}</p>
          <div className="pain">
            {PAIN.map((n) => (
              <button
                key={n}
                type="button"
                className="btn"
                aria-pressed={n === pain}
                onClick={() => {
                  setPain(n === pain ? null : n) // второе нажатие снимает ответ
                  edited()
                }}
              >
                {n || T.noPain}
              </button>
            ))}
          </div>
          <div role="alert">
            {pain !== null && pain >= STRONG_PAIN && (
              <p className="warning" style={{ marginTop: 12 }}><strong>{T.acutePain}</strong></p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="comment">{T.comment}</label>
          <textarea
            id="comment"
            rows={2}
            maxLength={500}
            value={comment}
            onChange={(e) => {
              setComment(e.target.value)
              edited()
            }}
          />
        </div>

        <p role="status" className={failed ? 'warning' : undefined} style={{ fontSize: 15, lineHeight: 1.35 }}>
          {STATUS[status]}
        </p>
        {status !== 'broken' && (
          <button type="button" className={status === 'saved' ? 'btn' : 'btn main'} onClick={save}>
            {status === 'saved' ? T.saved : T.save}
          </button>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="btn" style={{ flex: '1 0 120px' }} onClick={onAgain}>{T.again}</button>
          <button type="button" className="btn" style={{ flex: '1 0 120px' }} onClick={onChoose}>{T.toChoice}</button>
        </div>
      </section>
    </main>
  )
}
