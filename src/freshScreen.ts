import { useEffect } from 'react'

export const DOUBLE_TAP_MS = 700 // наше

// Второе касание двойного нажатия не должно нажать то, что появилось под пальцем
export function blockClicks() {
  const block = (e: Event) => {
    e.stopPropagation()
    e.preventDefault() // ссылка перешла бы и без обработчика
  }
  addEventListener('click', block, true)
  const stop = () => {
    clearTimeout(timer)
    removeEventListener('click', block, true)
  }
  const timer = setTimeout(stop, DOUBLE_TAP_MS)
  return stop
}

// Новый экран начинается сверху, программа чтения с экрана читает его заголовок. hidden: чужие шаги знакомства
export function useFreshScreen(key: string | number, block = true) {
  useEffect(() => {
    document.querySelector<HTMLElement>('h1:not([hidden] *)')?.focus({ preventScroll: true })
    scrollTo(0, history.state?.top ?? 0) // top: вернулись к списку, откуда открывали запись (App)
    if (block) return blockClicks()
    // block решается вместе с key, сам по себе экрана не меняет
    // oxlint-disable-next-line react/exhaustive-deps
  }, [key])
}
