import type { ReactNode } from 'react'
import Icon from './icons'

// Уведомление в потоке страницы. Ошибку программа чтения с экрана произносит сразу
export default function Note({ tone, children }: { tone: 'warn' | 'bad'; children: ReactNode }) {
  return (
    <div className={`ui-note ui-note--${tone}`} role={tone === 'bad' ? 'alert' : undefined}>
      <Icon name="warning" />
      <p>{children}</p>
    </div>
  )
}
