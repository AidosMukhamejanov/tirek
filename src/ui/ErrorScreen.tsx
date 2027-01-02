import type { ReactNode } from 'react'
import Icon from './icons'

// Причина заголовком, что делать под ней. Текст ошибки это одна строка: делим по первой точке
export default function ErrorScreen({ text, children }: { text: string; children: ReactNode }) {
  const end = text.indexOf('. ') + 1
  return (
    <main className="page message">
      <section className="ui-scene dark"><Icon name="warning" size={88} /></section>
      <section className="ui-sheet">
        <div role="alert">
          <h1 tabIndex={-1} className="ui-title ui-title--inner">{end ? text.slice(0, end) : text}</h1>
          {end > 0 && <p>{text.slice(end + 1)}</p>}
        </div>
        {children}
      </section>
    </main>
  )
}
