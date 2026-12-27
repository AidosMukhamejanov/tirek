import { useState } from 'react'
import type { Side } from './cv/angle'
import type { Exercise } from './cv/exercise'
import { findExercise } from './cv/exercises'
import PoseCam from './PoseCam'
import StartScreen from './StartScreen'

// Пока нет экрана программы, упражнение берём из адреса: ?exercise=squat&side=right&reps=10
function readUrl(): { exercise: Exercise; side: Side; goal: number } | string {
  const params = new URLSearchParams(location.search)
  const side = params.get('side') ?? 'right'
  if (side !== 'left' && side !== 'right') return `Сторона «${side}»: ожидается left или right`
  const reps = params.get('reps') ?? '10'
  const goal = Number(reps)
  if (!Number.isInteger(goal) || goal < 1 || goal > 50) return `Повторы «${reps}»: ожидается целое число от 1 до 50`
  try {
    return { exercise: findExercise(params.get('exercise') ?? 'squat'), side, goal }
  } catch (e) {
    return (e as Error).message
  }
}

export default function App() {
  // Пока не нажали «Начать», PoseCam не создан: камера и модель не стартуют
  const [started, setStarted] = useState(false)
  const [setup] = useState(readUrl)
  if (typeof setup === 'string') return <main role="alert" style={{ margin: 'auto', padding: 24 }}>{setup}</main>
  if (!started) return <StartScreen onStart={() => setStarted(true)} />
  return <PoseCam {...setup} onExit={() => setStarted(false)} />
}
