import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { blockClicks } from '../freshScreen'

type Props = { title: string; text: string; onClose: () => void; children: ReactNode }

// Вопрос поверх экрана. Первой в children идёт безопасная кнопка: фокус встаёт на неё.
// Esc закрывает без действия, «Назад» браузера шлёт сюда тот же cancel (см. App)
export default function Dialog({ title, text, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  // Layout: закрыть надо до удаления со страницы, иначе фокус не вернётся на кнопку, с которой пришли
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const unblock = blockClicks()
    return () => {
      unblock()
      dialog.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className="ui-dialog"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      // Chrome закрывает по второму Esc, не спрашивая. close приходит с опозданием: окно могли уже открыть снова
      onClose={(e) => { if (!e.currentTarget.open) onClose() }}
    >
      <h2 id={id} className="ui-h2">{title}</h2>
      <p>{text}</p>
      {children}
    </dialog>
  )
}
