import type { ReactNode } from 'react'

// Показатель в списке: слово слева, число справа
export default function Stat({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <li className="ui-stat">
      <span>{label}{note && <span className="ui-small ui-muted block">{note}</span>}</span>
      <strong className="ui-num">{children}</strong>
    </li>
  )
}
