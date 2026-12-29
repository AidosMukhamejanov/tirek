import type { Side } from './cv/angle'
import Poses from './Poses'
import { MAX_REPS, type Setup } from './setup'
import { T } from './texts'

const SIDES: Side[] = ['left', 'right']
const REPS = Array.from({ length: MAX_REPS }, (_, i) => i + 1)

type Props = Setup & {
  onChange: (change: Partial<Setup>) => void
  onStart: () => void
  onBack: () => void
}

// Последний экран перед камерой: сторона, цель и дисклеймер из ТЗ
export default function StartScreen({ exercise, side, goal, onChange, onStart, onBack }: Props) {
  const view = exercise.cameraOrientation
  return (
    <main className="split">
      <section className="dark stage">
        <button type="button" className="quiet" onClick={onBack}>{T.allExercises}</button>
        <h1 tabIndex={-1}>{exercise.name}</h1>
        <div className="how">
          <div>
            <Poses exercise={exercise} side={side} />
            <div aria-hidden className="poses-names"><span>{T.startPose}</span><span>{T.targetPose}</span></div>
          </div>
          <p aria-live="polite">
            {T.view[view]}{view === 'side' && `, ${T.near[side]}`}
          </p>
        </div>
      </section>

      <section className="sheet">
        <div role="group" aria-labelledby="side-label" className="field">
          <span id="side-label">{T.sideLabel}</span>
          <div className="control">
            {SIDES.map((s) => (
              <button key={s} type="button" className="btn" aria-pressed={s === side} onClick={() => onChange({ side: s })}>
                {T.side[s]}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label htmlFor="goal">{T.goal}</label>
          <div className="control">
            <button type="button" className="btn" aria-label={T.less} disabled={goal <= 1} onClick={() => onChange({ goal: goal - 1 })}>−</button>
            <select id="goal" className="btn" value={goal} onChange={(e) => onChange({ goal: Number(e.target.value) })}>
              {REPS.map((n) => <option key={n}>{n}</option>)}
            </select>
            <button type="button" className="btn" aria-label={T.more} disabled={goal >= MAX_REPS} onClick={() => onChange({ goal: goal + 1 })}>+</button>
            <span role="status" className="sr">{T.goal}: {goal}</span>
          </div>
        </div>

        <div className="warning">
          <p><strong>{T.acutePain}</strong></p>
          <p style={{ marginTop: 4 }}>{T.notMedical}</p>
        </div>
        {/* Обработчик синхронный: здесь же iOS разрешит звук */}
        <button type="button" className="btn main" onClick={onStart}>{T.start}</button>
        <p style={{ fontSize: 15, lineHeight: 1.35, color: 'var(--muted)' }}>{T.privacy}</p>
      </section>
    </main>
  )
}
