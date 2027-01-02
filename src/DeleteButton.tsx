import { useState } from 'react'
import { useLang } from './lang'
import { deleteAllSessions } from './session'
import Dialog from './ui/Dialog'
import Icon from './ui/icons'
import Note from './ui/Note'

type Props = { button: string; ask: string; what: string; onDeleted: () => void; remove?: () => boolean }

// Кнопка и вопрос. Удалить не вышло: говорим рядом с кнопкой, запись цела
export default function DeleteButton({ button, ask, what, onDeleted, remove = deleteAllSessions }: Props) {
  const { T } = useLang()
  const [asking, setAsking] = useState(false)
  const [failed, setFailed] = useState(false)
  function confirm() {
    setAsking(false)
    const deleted = remove()
    setFailed(!deleted)
    if (deleted) onDeleted()
  }
  return (
    <>
      {failed && <Note tone="bad">{T.deleteFailed}</Note>}
      <button type="button" className="ui-btn" onClick={() => setAsking(true)}><Icon name="trash" />{button}</button>
      {asking && (
        <Dialog title={ask} text={what} onClose={() => setAsking(false)}>
          <button type="button" className="ui-btn" onClick={() => setAsking(false)}>{T.deleteNo}</button>
          <button type="button" className="ui-btn ui-btn--danger" onClick={confirm}><Icon name="trash" />{T.deleteYes}</button>
        </Dialog>
      )}
    </>
  )
}
