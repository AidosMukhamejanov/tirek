import { useState } from 'react'
import { EXERCISES } from './cv/exercises'
import DeleteButton from './DeleteButton'
import { romTarget } from './figure'
import { byMonth, formatDay, lastDays, newestFirst, pairsOf, trend, weekLevels, type Pair } from './history'
import { useLang } from './lang'
import { readSessions, type Session } from './session'
import SessionRow from './SessionRow'
import { exerciseName, sideOf } from './setup'
import StorageNote from './StorageNote'
import { Days, Threshold, Trend } from './ui/charts'
import Go from './ui/Go'
import Select from './ui/Select'
import { useToday } from './useToday'

const PAGE = 10 // наше: длинный список на старом телефоне рисуется долго

type Props = { onOpen: (id: string) => void; onPick: () => void; onDeleted: () => void }

export default function HistoryScreen({ onOpen, onPick, onDeleted }: Props) {
  const { T } = useLang()
  const [stored, setStored] = useState(readSessions)
  const [shown, setShown] = useState<number>(() => history.state?.shown ?? PAGE)
  const today = useToday()
  const sessions = stored.state === 'ok' ? newestFirst(stored.sessions) : []
  const pairs = pairsOf(sessions).filter((p) => EXERCISES.some((e) => e.id === p.exercise_id))

  function showMore() {
    history.replaceState({ ...history.state, shown: shown + PAGE }, '') // открыли запись и вернулись: список той же длины
    setShown(shown + PAGE)
  }

  return (
    <main className="split">
      <section className="ui-scene dark">
        <h1 tabIndex={-1} className="ui-title top">{T.tabs.history}</h1>
        {stored.state === 'ok' && (
          <>
            <p className="ui-muted under">{sessions.length ? T.daysIn4Weeks(lastDays(sessions, today, 28).days) : T.emptyHistory}</p>
            <Days weeks={weekLevels(sessions, today, 20)} />
          </>
        )}
      </section>
      <section className="ui-sheet">
        <StorageNote stored={stored}>
          {stored.state === 'broken' && (
            <DeleteButton
              button={T.deleteBroken}
              ask={T.deleteBrokenAsk}
              what={T.deleteBrokenWhat}
              onDeleted={() => {
                setStored(readSessions())
                onDeleted()
              }}
            />
          )}
        </StorageNote>
        {stored.state === 'ok' && !sessions.length && <section className="ui-group"><Go onClick={onPick}>{T.pick}</Go></section>}
        {byMonth(sessions.slice(0, shown)).map(({ month, sessions: list }) => (
          <section key={month.getTime()} className="ui-group ui-group--list">
            <h2 className="ui-h2">{T.monthTitles[month.getMonth()]} {month.getFullYear()}</h2>
            {list.map((s, i) => <SessionRow key={`${s.id}-${i}`} session={s} today={today} onOpen={onOpen} />)}
          </section>
        ))}
        {sessions.length > shown && <button type="button" className="ui-btn" onClick={showMore}>{T.showMore}</button>}
        {pairs.length > 0 && <BestRom sessions={sessions} pairs={pairs} today={today} />}
      </section>
    </main>
  )
}

// Угол от тренировки к тренировке: одно упражнение, одна сторона
function BestRom({ sessions, pairs, today }: { sessions: Session[]; pairs: Pair[]; today: Date }) {
  const { T } = useLang()
  const [picked, setPicked] = useState(0)
  const pair = pairs[picked]
  const points = trend(sessions, pair)
  const target = romTarget(EXERCISES.find((e) => e.id === pair.exercise_id)!)
  const name = (p: Pair) => `${exerciseName(T, p.exercise_id)}, ${sideOf(T, p)}`
  return (
    <section className="ui-group">
      <h2 className="ui-h2">{T.best}</h2>
      {pairs.length > 1
        ? <Select label={T.exerciseAndSide} value={picked} options={pairs.map((p, i) => ({ value: i, text: name(p) }))} onChange={setPicked} />
        : <p className="ui-muted">{name(pair)}</p>}
      {points.length > 1 ? (
        <>
          <Trend points={points.map((p) => p.rom)} target={target} from={formatDay(points[0].at, T, today)} to={formatDay(points.at(-1)!.at, T, today)} />
          <ul className="sr">{points.map((p) => <li key={p.at.getTime()}>{formatDay(p.at, T, today)}: {p.rom}°</li>)}</ul>
          <Threshold>{T.threshold(target)}, {T.notDoctor}</Threshold>
          <p className="ui-small">{T.band}</p>
        </>
      ) : (
        <>
          <p className="ui-num">{points[0].rom}°</p>
          <p className="ui-small ui-muted">{T.trendSoon}</p>
        </>
      )}
    </section>
  )
}
