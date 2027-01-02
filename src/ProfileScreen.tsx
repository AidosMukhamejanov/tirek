import { Fragment, useState } from 'react'
import type { Side } from './cv/angle'
import { EXERCISES } from './cv/exercises'
import { bestByJoint, newestFirst, pairsOf, repsOf } from './history'
import { MAX_NAME, readName, saveName, useLang } from './lang'
import type { Route } from './route'
import { readSessions } from './session'
import { exerciseName, sideOf } from './setup'
import StorageNote from './StorageNote'
import { BODIES } from './ui/body'
import { Picture } from './ui/BodyArt'
import Item from './ui/Item'
import Stat from './ui/Stat'

const JOINTS = [...new Set(EXERCISES.map((e) => e.targetLandmarks[1]))]
const SIDES: Side[] = ['left', 'right']

// Аккаунта нет. Имя необязательное и дальше телефона не уходит
export default function ProfileScreen({ onOpen }: { onOpen: (route: Route) => void }) {
  const { T } = useLang()
  const [stored] = useState(readSessions)
  const [name, setName] = useState(readName)
  const sessions = stored.state === 'ok' ? newestFirst(stored.sessions) : []
  const pairs = pairsOf(sessions)
  const reps = sessions.reduce((sum, s) => sum + repsOf(s), 0)
  return (
    <main className="split">
      <section className="ui-scene dark">
        <h1 tabIndex={-1} className="ui-title top">{T.tabs.profile}</h1>
        {stored.state === 'ok' && <p className="ui-muted under">{sessions.length} {T.workouts(sessions.length)}, {reps} {T.reps(reps)}</p>}
        <BodyMap pairs={pairs} />
      </section>
      <section className="ui-sheet">
        <StorageNote stored={stored} />
        {pairs.length > 0 && (
          <section className="ui-group ui-group--list">
            <h2 className="ui-h2">{T.best}</h2>
            <ul>{pairs.map((p) => <Stat key={p.exercise_id + p.side} label={exerciseName(T, p.exercise_id)} note={sideOf(T, p)}>{p.best}°</Stat>)}</ul>
          </section>
        )}
        <section className="ui-group">
          <div className="ui-field ui-field--stack">
            <label htmlFor="name">{T.name}</label>
            <input
              id="name"
              className="ui-input"
              maxLength={MAX_NAME}
              autoComplete="given-name"
              enterKeyHint="done"
              aria-describedby="name-note"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                saveName(e.target.value)
              }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} // убрать клавиатуру
            />
            <p id="name-note" className="ui-small ui-muted">{T.nameNote}</p>
          </div>
        </section>
        <section className="ui-group ui-group--list">
          <Item icon="settings" onClick={() => onOpen({ screen: 'settings' })}>{T.settings}</Item>
          <Item icon="phone" onClick={() => onOpen({ screen: 'onboarding' })}>{T.howToPlace}</Item>
        </section>
        <section className="ui-group">
          <h2 className="ui-h2">{T.about}</h2>
          <p>{T.tagline} {T.notMedical}</p>
          <p className="ui-small ui-muted">{T.privacy}</p>
          {/* Указать автора требует лицензия CC BY 4.0 */}
          <div className="ui-small ui-muted">
            <p>{T.artFrom} BodyParts3D, © The Database Center for Life Science</p>
            <a className="license" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC Attribution 4.0 International</a>
          </div>
        </section>
      </section>
    </main>
  )
}

// Карта тела врачебная: пациент стоит лицом к вам, его левая сторона справа на экране. Видео и показ упражнений, наоборот, зеркальные.
// Всё то же самое словами есть в списке ниже
function BodyMap({ pairs }: { pairs: ReturnType<typeof pairsOf> }) {
  const { T } = useLang()
  const best = bestByJoint(pairs)
  const { points } = BODIES['stand-front'] // нарисована сторона справа на экране, то есть левая
  const spots = JOINTS.flatMap((joint) => SIDES.map((side) => {
    const [x, y] = points[joint]
    return { key: joint + side, x: side === 'left' ? x : 100 - x, y, edge: side === 'left' ? 'right' : 'left', found: best.find((b) => b.joint === joint && b.side === side) }
  }))
  return (
    <div className="map" aria-hidden>
      <Picture pose="stand-front">
        {spots.map(({ key, x, y, edge, found }) => (
          <Fragment key={key}>
            <i className={found ? 'dot' : 'dot off'} style={{ left: `${x}%`, top: `${y}%` }} />
            {found && <i className={`lead ${edge}`} style={{ left: `${x}%`, top: `${y}%` }} />}
          </Fragment>
        ))}
      </Picture>
      {spots.map(({ key, y, edge, found }) => found && (
        <p key={key} className={`pin ${edge}`} style={{ top: `${y}%` }}><span className="ui-num">{found.best}°</span>{sideOf(T, found)}</p>
      ))}
    </div>
  )
}
