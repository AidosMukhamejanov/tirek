import { useEffect, useState } from 'react'
import type { Exercise } from './cv/exercise'
import { EXERCISES } from './cv/exercises'
import { newestFirst } from './history'
import { useLang } from './lang'
import { phrase, type Texts } from './phrases'
import { readSessions } from './session'
import { parseSetup, partOf, planFor, setupToSearch, type Draft } from './setup'
import Body from './ui/BodyArt'
import Icon from './ui/icons'

type Props = { current: Omit<Draft, 'exercise'> & { exercise: Exercise | null }; onChoose: (setup: Draft) => void }

// Планы с подготовки живут в записи списка в истории браузера: перезагрузка не теряет план из ссылки врача
function keptPlan(exercise: Exercise, T: Texts): Draft | null {
  const search = history.state?.plans?.[exercise.id]
  if (!search) return null
  try {
    const plan = parseSetup(search, T)
    return plan.exercise === exercise ? { ...plan, exercise } : null
  } catch {
    return null // записала другая версия сайта
  }
}

// Список строится из EXERCISES: новое упражнение появится само.
// План у каждого свой. current: что уже настроили на подготовке, возврат к списку этого не теряет
export default function ChooseScreen({ current, onChoose }: Props) {
  const { T } = useLang()
  const [plans] = useState(() => {
    const stored = readSessions()
    const sorted = stored.state === 'ok' ? newestFirst(stored.sessions) : []
    return EXERCISES.map((exercise) => (
      exercise === current.exercise ? { ...current, exercise } : keptPlan(exercise, T) ?? planFor(exercise, sorted, location.search, T)
    ))
  })
  useEffect(() => {
    const { exercise } = current
    if (!exercise) return
    const plans = { ...history.state?.plans, [exercise.id]: setupToSearch('', { ...current, exercise }) }
    history.replaceState({ ...history.state, plans }, '')
  }, [current])
  return (
    <main className="split picks-page">
      <section className="ui-scene dark">
        <h1 tabIndex={-1} className="ui-title top">{T.choose}</h1>
        <p className="ui-small ui-muted under">{T.tagline}</p>
        <ul className="picks">
          {plans.map((plan, i) => {
            const { exercise: e, side, sets, goal } = plan
            return (
              <li key={e.id}>
                <button type="button" className="ui-item pick" onClick={() => onChoose(plan)}>
                  <span className="stage"><Body exercise={e} side={side ?? 'right'} at="target" dot lazy={i > 2} /></span>
                  <span className="ui-item__text">
                    <strong className="ui-title">{phrase(T, e.name)}</strong>{' '}
                    <span>{T.plan(sets, goal)}{side && <>, {partOf(T, e.id).of[side]}</>}</span>
                  </span>
                  <Icon name="next" size={20} />
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    </main>
  )
}
