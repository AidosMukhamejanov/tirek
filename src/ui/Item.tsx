import type { ReactNode } from 'react'
import Icon, { type IconName } from './icons'

// Строка, которая куда-то ведёт
export default function Item({ icon, onClick, children }: { icon?: IconName; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="ui-item" onClick={onClick}>
      {icon && <Icon name={icon} />}<strong className="ui-item__text">{children}</strong><Icon name="next" size={20} />
    </button>
  )
}
