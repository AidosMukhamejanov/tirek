import { useLang } from './lang'
import Icon from './ui/icons'
import type { usePain } from './usePain'

// Записано ли то, что на экране. repsKept: сами повторы уже в памяти, потеряться могла только боль
export default function SavedLine({ status, repsKept }: { status: ReturnType<typeof usePain>['status']; repsKept: boolean }) {
  const { T } = useLang()
  const saved = status === 'saved' || status === 'typing'
  return (
    <p role="status" className={saved ? 'saved' : 'saved no'}>
      <Icon name={status === 'saved' ? 'done' : saved ? 'info' : 'warning'} size={20} />
      <span>{status === 'saved' ? T.savedHere : saved ? T.commentLater : repsKept ? T.painNotSaved : T.notSaved}</span>
    </p>
  )
}
