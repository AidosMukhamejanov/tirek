import type { ReactNode } from 'react'
import { EXERCISES } from './cv/exercises'
import { romTarget } from './figure'
import { bestRom, goalOf, repsOf } from './history'
import { useLang } from './lang'
import { formatClock, formatDuration, type Session } from './session'
import { Fan, Ring, Threshold } from './ui/charts'
import Stat from './ui/Stat'

// Сколько повторов из задуманных. grow: кольцо один раз растёт, на Итогах
export function SessionRing({ session, grow }: { session: Session; grow?: boolean }) {
  const { T } = useLang()
  const [reps, goal] = [repsOf(session), goalOf(session)]
  return <Ring value={reps / goal} width={14} className={grow ? 'ui-ring--grow' : ''}><p className="ui-num">{reps}</p><small>{T.of} {goal}</small></Ring>
}

// Угол, подходы, время, не вошло в счёт. children: что внизу группы
export function SessionDetails({ session, children }: { session: Session; children?: ReactNode }) {
  const { T } = useLang()
  const { sets } = session
  const rom = bestRom(session)
  const attempts = sets.flatMap((s) => s.best_attempt ?? [])
  const exercise = EXERCISES.find((e) => e.id === session.exercise_id)
  const target = exercise ? romTarget(exercise) : null
  const missed = sets.reduce((total, s) => total + s.missed, 0)
  return (
    <section className="ui-group">
      <h2 className="ui-h2">{T.details}</h2>
      {rom !== null ? (
        <>
          <div className="fanrow">
            <div>
              <p>{exercise ? T.bestIn[exercise.targetLandmarks[1]] : T.best}</p>
              <p className="ui-num">{rom}°</p>
            </div>
            <Fan roms={sets.flatMap((s) => s.rom)} target={target} />
          </div>
          {target !== null && <Threshold>{T.threshold(target)}</Threshold>}
        </>
      ) : attempts.length > 0 && (
        // Попытка могла быть другим движением: углом упражнения её не называем
        <div><p>{T.bestAttempt}</p><p className="ui-num">{Math.max(...attempts)}°</p></div>
      )}
      <ul className="stats">
        {goalOf(session) !== sets[0].goal && sets.map((s) => <Stat key={s.n} label={T.set(s.n)}>{s.reps}<small> {T.of} {s.goal}</small></Stat>)}
        <Stat label={sets.length > 1 ? T.timeNoRest : T.time}>
          <span aria-hidden>{formatClock(Math.round(session.duration_ms / 1000))}</span><span className="sr">{formatDuration(session.duration_ms)}</span>
        </Stat>
        <Stat label={T.missed} note={missed ? T.missedWhy : undefined}>{missed}</Stat>
      </ul>
      {children}
    </section>
  )
}
