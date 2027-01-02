import { useEffect, useState } from 'react'
import { isSameDay } from './history'

// Вкладку оставляют открытой на ночь: вернулись, и «сегодня» уже другое.
// shortcut: полночь при включённом экране не заметим, понадобится таймер, если на экран будут смотреть ночью
export function useToday() {
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const check = () => setToday((old) => (isSameDay(old, new Date()) ? old : new Date()))
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  return today
}
