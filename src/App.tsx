import { useState } from 'react'
import PoseCam from './PoseCam'
import StartScreen from './StartScreen'

export default function App() {
  // Пока не нажали «Начать», PoseCam не создан: камера и модель не стартуют
  const [started, setStarted] = useState(false)
  return started ? <PoseCam /> : <StartScreen onStart={() => setStarted(true)} />
}
