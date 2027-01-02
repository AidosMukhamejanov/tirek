import { useState } from 'react'
import { EXERCISES } from './cv/exercises'
import { dailyReps, formatDay, formatTime, goalOf, lastDays, newestFirst, repsOf } from './history'
import { readName, useLang } from './lang'
import { phrase } from './phrases'
import type { Route } from './route'
import { readSessions, type Session } from './session'
import { exerciseName, setupFromSession, sideOf, type Setup } from './setup'
import StorageNote from './StorageNote'
import Body from './ui/BodyArt'
import { Bars, Ring } from './ui/charts'
import Go from './ui/Go'
import Icon from './ui/icons'
import Item from './ui/Item'
import { useToday } from './useToday'

type Props = { onStart: (setup: Setup) => void; onOpen: (route: Route) => void; onPick: () => void }

// Одна кнопка к делу и что было недавно. Календарь и график в истории
export default function HomeScreen({ onStart, onOpen, onPick }: Props) {
  const { T } = useLang()
  const [stored] = useState(readSessions)
  const [name] = useState(readName)
  const today = useToday()
  const sessions = stored.state === 'ok' ? newestFirst(stored.sessions) : []
  const again = sessions.map(setupFromSession).find((setup) => setup !== null)
  const week = lastDays(sessions, today, 7)
  return (
    <main className="split">
      <section className="ui-scene dark">
        <div className="brand"><Logo />{name && <p>{T.hello(name)}</p>}</div>
        <div className={again ? 'hero' : 'hero first'}>
          <Body exercise={again?.exercise ?? EXERCISES[0]} side={again?.side ?? 'right'} at="target" dot />
          <h1 tabIndex={-1} className="ui-title">{again ? phrase(T, again.exercise.name) : T.firstStart}</h1>
          {again && <p>{T.lastTime} <strong>{T.plan(again.sets, again.goal)}, {sideOf(T, { exercise_id: again.exercise.id, side: again.side })}</strong></p>}
        </div>
        {again ? <Go onClick={() => onStart(again)}>{T.toWorkout}</Go> : <Go onClick={onPick}>{T.pick}</Go>}
      </section>
      <section className="ui-sheet">
        <StorageNote stored={stored} />
        {sessions.length > 0 ? (
          <>
            <section className="ui-group">
              <h2 className="ui-h2">{T.week}</h2>
              <div className="week">
                <div>
                  <p className="ui-num">{week.reps}</p>
                  <p>{T.reps(week.reps)}</p>
                  <p className="ui-small ui-muted">{week.workouts} {T.workouts(week.workouts)}</p>
                </div>
                <Bars values={dailyReps(sessions, today, 7)} today={today} />
              </div>
            </section>
            <Last session={sessions[0]} today={today} onOpen={onOpen} />
          </>
        ) : (
          <>
            {stored.state === 'ok' && <section className="ui-group"><p>{T.emptyHistory}</p></section>}
            <section className="ui-group ui-group--list"><Item icon="phone" onClick={() => onOpen({ screen: 'onboarding' })}>{T.howToPlace}</Item></section>
          </>
        )}
      </section>
    </main>
  )
}

function Last({ session, today, onOpen }: { session: Session; today: Date; onOpen: (route: Route) => void }) {
  const { T } = useLang()
  const at = new Date(session.started_at)
  const [reps, goal] = [repsOf(session), goalOf(session)]
  return (
    <section className="ui-group">
      <h2 className="ui-h2">{T.lastWorkout}</h2>
      <button type="button" className="ui-item last" onClick={() => onOpen({ screen: 'session', id: session.id })}>
        <Ring value={reps / goal} width={16}><span className="ui-num">{reps}</span><small>{T.of} {goal}</small></Ring>
        <span className="ui-item__text">
          <strong>{exerciseName(T, session.exercise_id)}</strong>{' '}
          <span className="ui-small ui-muted">{sideOf(T, session)}</span>{' '}
          <span className="ui-small ui-muted">{formatDay(at, T, today)}, {formatTime(at)}</span>
        </span>
        <Icon name="next" size={20} />
      </button>
    </section>
  )
}

// Знак из favicon.svg без подложки
const Logo = () => (
  <svg width="34" height="34" viewBox="0 0 32 32" role="img" aria-label="Tirek">
    <path d="M11 6l10 9-8 11" fill="none" stroke="var(--go-text)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    <g fill="var(--text)"><circle cx="11" cy="6" r="3" /><circle cx="21" cy="15" r="3" /><circle cx="13" cy="26" r="3" /></g>
  </svg>
)
