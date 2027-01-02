import type { ReactNode } from 'react'
import { useLang } from '../lang'
import Icon from './icons'

type Props = { title: string; sub?: ReactNode; onBack: () => void; children?: ReactNode }

// Шапка внутреннего экрана. children: одно действие справа
export default function Head({ title, sub, onBack, children }: Props) {
  const { T } = useLang()
  return (
    <header className="ui-head">
      <button type="button" className="ui-btn ui-btn--icon" aria-label={T.back} onClick={onBack}><Icon name="back" /></button>
      <div>
        <h1 tabIndex={-1} className="ui-title ui-title--inner">{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </header>
  )
}
