import type { ReactNode } from 'react'
import { useLang } from './lang'
import type { Stored } from './session'
import Note from './ui/Note'

// Почему истории не видно или видно не всю. Отдельной группой, children: что с этим сделать
export default function StorageNote({ stored, children }: { stored: Stored; children?: ReactNode }) {
  const { T } = useLang()
  if (stored.state === 'ok' && !stored.unread) return null
  return (
    <section className="ui-group">
      {stored.state === 'ok' ? <Note tone="warn">{T.unread(stored.unread)}</Note>
        : <Note tone="bad">{stored.state === 'broken' ? T.historyBroken : T.historyClosed}</Note>}
      {children}
    </section>
  )
}
