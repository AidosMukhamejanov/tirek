import { dayMonth, formatTime, goalOf, isSameDay, repsOf } from './history'
import { useLang } from './lang'
import type { Session } from './session'
import { exerciseName } from './setup'
import Icon from './ui/icons'

// Строка в списке тренировок. Год стоит в заголовке месяца
export default function SessionRow({ session, today, onOpen }: { session: Session; today: Date; onOpen: (id: string) => void }) {
  const { T } = useLang()
  const at = new Date(session.started_at)
  return (
    <button type="button" className="ui-item ui-item--record" onClick={() => onOpen(session.id)}>
      <strong>{exerciseName(T, session.exercise_id)}</strong>{' '}
      <span className="ui-num">{repsOf(session)}<small> {T.of} {goalOf(session)}</small></span>{' '}
      <span className="ui-small ui-muted">
        {isSameDay(at, today) ? T.today : dayMonth(at, T)}, {formatTime(at)}
        {session.pain !== null && <>, <span className="nowrap">{T.painIs(session.pain)}</span></>}
        {session.status === 'stopped' && `, ${T.notFinished}`}
      </span>
      <Icon name="next" size={20} />
    </button>
  )
}
