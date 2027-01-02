import { useEffect } from 'react'
import { blockClicks } from './freshScreen'
import { useLang } from './lang'
import PainCard from './PainCard'
import { phrase } from './phrases'
import SavedLine from './SavedLine'
import { saveSession, withPain, type SaveResult, type Session } from './session'
import { SessionDetails, SessionRing } from './SessionSummary'
import { sideOf, type Setup } from './setup'
import Note from './ui/Note'
import { useExit, type HoldBack } from './useExit'
import { usePain } from './usePain'

type Props = Setup & {
  session: Session
  saved: SaveResult // удалось ли записать тренировку до открытия экрана
  onAgain: () => void
  onHome: () => void
  holdBackRef: HoldBack
}

export default function ResultScreen({ exercise, session, saved, onAgain, onHome, holdBackRef }: Props) {
  const { T } = useLang()
  const state = usePain({ pain: null, comment: '', status: saved }, (pain, comment) => saveSession(withPain(session, pain, comment)))
  const { status, lost, save, keep } = state
  const { dialog, ask } = useExit(state, holdBackRef, onHome)
  const repsKept = saved === 'saved'

  useEffect(() => blockClicks(), [lost]) // кнопки сменились под пальцем

  return (
    <div className="page">
      <main className="split">
        <section className="ui-scene dark">
          <div className="sumup">
            <div>
              <h1 tabIndex={-1} className="ui-title">{T.results}</h1>
              <p>{phrase(T, exercise.name)},<br />{sideOf(T, session)}</p>
              <SavedLine status={status} repsKept={repsKept} />
            </div>
            <SessionRing session={session} grow />
          </div>
        </section>

        <section className="ui-sheet">
          {lost && (
            <section className="ui-group">
              <div id="pain-lost" tabIndex={-1}><Note tone="bad"><strong>{T.notSavedWhy[lost][0]}</strong> {repsKept ? T.repsKept : T.notSavedWhy[lost][1]}</Note></div>
              {/* Повреждённую память ещё одна попытка не починит */}
              {lost === 'failed' && <button type="button" className="ui-btn ui-btn--main" onClick={save}>{T.saveAgain}</button>}
              <button type="button" className="ui-btn" onClick={ask}>{T.exit}</button>
            </section>
          )}
          <PainCard state={state} />
          <SessionDetails session={session}>{!lost && <p className="ui-small ui-muted">{T.recordsNote}</p>}</SessionDetails>
          {/* Последняя правка не записалась: остаёмся, экран скажет об этом сам. Поле не теряет фокус раньше нажатия: иначе кнопка уезжает из-под пальца */}
          {!lost && (
            <div className="ui-foot" onMouseDown={(e) => e.preventDefault()}>
              <button type="button" className="ui-btn" onClick={() => { if (keep()) onAgain() }}>{T.again}</button>
              <button type="button" className="ui-btn ui-btn--main" onClick={() => { if (keep()) onHome() }}>{T.done}</button>
            </div>
          )}
        </section>
      </main>
      {dialog}
    </div>
  )
}
