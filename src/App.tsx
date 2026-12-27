import { useState } from 'react'
import type { Side } from './cv/angle'
import type { Exercise } from './cv/exercise'
import { findExercise } from './cv/exercises'
import PoseCam from './PoseCam'
import StartScreen from './StartScreen'

// Пока нет экрана программы, упражнение берём из адреса: ?exercise=squat&side=right
function readUrl(): { exercise: Exercise; side: Side } | string {
  const params = new URLSearchParams(location.search)
  const side = params.get('side') ?? 'right'
  if (side !== 'left' && side !== 'right') return `Сторона «${side}»: ожидается left или right`
  try {
    return { exercise: findExercise(params.get('exercise') ?? 'squat'), side }
  } catch (e) {
    return (e as Error).message
  }
}

export default function App() {
  // Пока не нажали «Начать», PoseCam не создан: камера и модель не стартуют
  const [started, setStarted] = useState(false)
  const [setup] = useState(readUrl)
  if (typeof setup === 'string') return <main role="alert" style={{ margin: 'auto', padding: 24 }}>{setup}</main>
  return started ? <PoseCam {...setup} /> : <StartScreen onStart={() => setStarted(true)} />
}
