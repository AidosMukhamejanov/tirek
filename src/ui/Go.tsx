import type { ReactNode } from 'react'

// Главная кнопка: одна на экран
export default function Go({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" className="ui-btn ui-btn--main" onClick={onClick}>{children}</button>
}
