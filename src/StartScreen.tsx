import { useRef, useState } from 'react'
import type { Side } from './cv/angle'
import { romTarget } from './figure'
import { newestFirst } from './history'
import { useLang } from './lang'
import { phrase } from './phrases'
import Safety from './Safety'
import { readSessions } from './session'
import { MAX_REPS, MAX_SETS, partOf, RESTS, setupFromSession, type Draft } from './setup'
import { PosePair } from './ui/BodyArt'
import Go from './ui/Go'
import Head from './ui/Head'
import Icon from './ui/icons'
import Seg from './ui/Seg'
import Select from './ui/Select'
import { hasVoice } from './voice'

const SIDES: Side[] = ['left', 'right']
const upTo = (max: number) => Array.from({ length: max }, (_, i) => i + 1)

type Props = Draft & {
  onChange: (part: Partial<Draft>) => void
  sound: boolean
  onSound: () => void
  onStart: () => void
  onBack: () => void
  onHelp: () => void
}

// Последний экран перед камерой: сторона, повторы, подходы и дисклеймер из ТЗ
export default function StartScreen({ exercise, side, goal, sets, rest, onChange, sound, onSound, onStart, onBack, onHelp }: Props) {
  const { lang, T } = useLang()
  const voiced = hasVoice(lang)
  const part = partOf(T, exercise.id)
  const sideRef = useRef<HTMLButtonElement>(null)
  const [asked, setAsked] = useState(false) // нажали «Начать» без стороны
  const [last] = useState(() => {
    const stored = readSessions()
    const session = stored.state === 'ok' && newestFirst(stored.sessions).find((s) => s.exercise_id === exercise.id)
    return session ? setupFromSession(session) : null
  })
  const same = last && last.side === side && last.goal === goal && last.sets === sets && (sets === 1 || last.rest === rest)

  // Синхронно: onStart здесь же разрешает звук на iOS. Кнопку не гасим: она объясняет, чего не хватает
  function startOrAsk() {
    if (side) return onStart()
    setAsked(true)
    sideRef.current!.focus({ preventScroll: true })
    sideRef.current!.scrollIntoView({ block: 'center' })
  }

  return (
    <div className="page">
      <main className="split prep">
        <section className="ui-scene dark">
          <Head title={phrase(T, exercise.name)} sub={same && T.lastTime} onBack={onBack}>
            <button type="button" className="ui-btn ui-btn--icon" aria-label={sound && voiced ? T.soundOn : T.soundOff} disabled={!voiced} onClick={onSound}>
              <Icon name={sound && voiced ? 'soundOn' : 'soundOff'} />
            </button>
          </Head>
          <div className="stance">
            <Icon name="phone" />
            <p aria-live="polite">{T.stance[exercise.cameraOrientation === 'side' && side ? side : exercise.cameraOrientation]}</p>
            <button type="button" onClick={onHelp}>{T.howToPlace}</button>
          </div>
          <PosePair exercise={exercise} side={side ?? 'right'} />
        </section>

        <section className="ui-sheet">
          <Safety />
          <section className="ui-group">
            <div className={side ? 'ui-field' : 'ui-field ui-field--ask'}>
              <strong id="side-label">{side ? part.label : part.ask}</strong>
              <Seg
                labelledBy="side-label"
                describedBy={asked && !side ? 'side-ask' : undefined}
                items={SIDES.map((s) => ({ value: s, text: part.pick[s] }))}
                value={side}
                onPick={(s) => onChange({ side: s })}
                firstRef={sideRef}
              />
              {asked && !side && <p role="alert" id="side-ask" className="ui-error"><Icon name="warning" size={20} />{T.sideAsk}</p>}
            </div>
            <div className="ui-field">
              <label htmlFor="goal">{T.goal}</label>
              <div className="ui-step">
                <button type="button" aria-label={T.less} disabled={goal <= 1} onClick={() => onChange({ goal: goal - 1 })}><Icon name="minus" /></button>
                <select id="goal" value={goal} onChange={(e) => onChange({ goal: Number(e.target.value) })}>
                  {upTo(MAX_REPS).map((n) => <option key={n}>{n}</option>)}
                </select>
                <button type="button" aria-label={T.more} disabled={goal >= MAX_REPS} onClick={() => onChange({ goal: goal + 1 })}><Icon name="plus" /></button>
                <span role="status" className="sr">{T.goal}: {goal}</span>
              </div>
            </div>
            <div className="ui-field">
              <label htmlFor="sets">{T.sets}</label>
              <Select id="sets" value={sets} options={upTo(MAX_SETS).map((n) => ({ value: n, text: String(n) }))} onChange={(n) => onChange({ sets: n })} />
            </div>
            {sets > 1 && (
              <div className="ui-field">
                <label htmlFor="rest">{T.rest}</label>
                <Select id="rest" value={rest} options={RESTS.map((s) => ({ value: s, text: T.restFor(s) }))} onChange={(s) => onChange({ rest: s })} />
              </div>
            )}
            <p className="ui-small"><strong>{T.countsFrom(romTarget(exercise))}</strong> {T.countsWhy}</p>
            {!voiced && <p className="ui-small voice"><Icon name="soundOff" size={20} />{T.noVoice}</p>}
            <p className="ui-small ui-muted">{T.privacy}</p>
          </section>
          <div className="ui-foot"><Go onClick={startOrAsk}>{T.start}</Go></div>
        </section>
      </main>
    </div>
  )
}
