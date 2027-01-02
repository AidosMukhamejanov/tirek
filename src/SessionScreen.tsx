import { useState } from 'react'
import { flushSync } from 'react-dom'
import DeleteButton from './DeleteButton'
import { formatDay, formatTime } from './history'
import { useLang } from './lang'
import PainCard from './PainCard'
import SavedLine from './SavedLine'
import { deleteSession, readSessions, savePain, type Session } from './session'
import { SessionDetails, SessionRing } from './SessionSummary'
import { exerciseName, sideOf } from './setup'
import ErrorScreen from './ui/ErrorScreen'
import Go from './ui/Go'
import Head from './ui/Head'
import Item from './ui/Item'
import Note from './ui/Note'
import { useExit, type HoldBack } from './useExit'
import { usePain } from './usePain'

type Leave = { onBack: () => void; onDeleted: () => void; holdBackRef: HoldBack }
type Props = Leave & { id: string; onHistory: () => void }

export default function SessionScreen({ id, onHistory, ...rest }: Props) {
  const { T } = useLang()
  const [session] = useState(() => {
    const stored = readSessions()
    return stored.state === 'ok' ? stored.sessions.find((s) => s.id === id) : undefined
  })
  if (!session) return <ErrorScreen text={T.sessionMissing}><Go onClick={onHistory}>{T.toHistory}</Go></ErrorScreen>
  return <Found session={session} {...rest} />
}

function Found({ session, onBack, onDeleted, holdBackRef }: Leave & { session: Session }) {
  const { T } = useLang()
  const state = usePain(
    { pain: session.pain, comment: session.pain_comment ?? '', status: 'saved' },
    (pain, comment) => savePain(session.id, pain, comment),
  )
  const { pain, comment, status, lost, save, keep } = state
  const { dialog, ask } = useExit(state, holdBackRef, onBack)
  const [editing, setEditing] = useState(false)
  const at = new Date(session.started_at)
  return (
    <div className="page">
      <main className="split">
        <section className="ui-scene dark">
          <Head
            title={exerciseName(T, session.exercise_id)}
            sub={<>{formatDay(at, T)}, {formatTime(at)}, {sideOf(T, session)}{session.status === 'stopped' && `, ${T.notFinished}`}</>}
            onBack={() => (keep() ? onBack() : ask())}
          />
          <div className="sumup">
            <div>
              <p className="ui-muted">{T.pain}</p>
              <p className="ui-h2">{pain === null ? T.painUnknown : T.painTen(pain)}</p>
            </div>
            <SessionRing session={session} />
          </div>
        </section>
        <section className="ui-sheet">
          {editing ? (
            <PainCard state={state}>
              {(lost || status === 'missing') && <div id="pain-lost" tabIndex={-1}><Note tone="bad">{lost ? T.notSavedWhy[lost][0] : T.sessionMissing}</Note></div>}
              {lost === 'failed' && <button type="button" className="ui-btn" onClick={save}>{T.saveAgain}</button>}
              <SavedLine status={status} repsKept={status !== 'missing'} />
            </PainCard>
          ) : (
            <section className={comment ? 'ui-group' : 'ui-group ui-group--list'}>
              {comment && <><h2 className="ui-h2">{T.commentTitle}</h2><p className="keep-lines">{comment}</p></>}
              <div className={comment ? 'comment' : undefined}>
                <Item
                  onClick={() => {
                    flushSync(() => setEditing(true)) // нажатая кнопка исчезла: фокус ведём к вопросу
                    document.getElementById('pain-label')!.focus()
                  }}
                >
                  {pain === null && !comment ? T.addPain : T.editPain}
                </Item>
              </div>
            </section>
          )}
          <SessionDetails session={session}>
            <DeleteButton button={T.deleteOne} ask={T.deleteOneAsk} what={T.deleteOneWhat} remove={() => deleteSession(session.id)} onDeleted={onDeleted} />
          </SessionDetails>
        </section>
      </main>
      {dialog}
    </div>
  )
}
