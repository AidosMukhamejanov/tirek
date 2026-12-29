import { useEffect, useState } from 'react'
import ChooseScreen from './ChooseScreen'
import PoseCam from './PoseCam'
import ResultScreen from './ResultScreen'
import { saveSession, type SaveResult, type Session } from './session'
import { parseSetup, searchWithoutExercise, setupToSearch, type Setup } from './setup'
import StartScreen from './StartScreen'
import { T } from './texts'

type Screen = 'choose' | 'start' | 'workout' | 'result'

const DOUBLE_TAP_MS = 700 // наше

function readUrl() {
  try {
    return parseSetup(location.search)
  } catch (e) {
    return (e as Error).message
  }
}

export default function App() {
  const [initial] = useState(readUrl)
  if (typeof initial === 'string') {
    return (
      <main className="message" role="alert">
        <h1>{initial}</h1>
        <a className="btn main" href={location.pathname}>{T.choose}</a>
      </main>
    )
  }
  return <Flow initial={initial} />
}

// choose → start → workout → result. PoseCam есть только в workout: раньше камера и модель не стартуют
function Flow({ initial }: { initial: ReturnType<typeof parseSetup> }) {
  const [setup, setSetup] = useState(initial)
  const [screen, setScreen] = useState<Screen>(initial.exercise ? 'start' : 'choose')
  const [result, setResult] = useState<{ session: Session; saved: SaveResult } | null>(null)

  // Новый экран начинается сверху, программа чтения с экрана читает его заголовок
  useEffect(() => {
    document.querySelector('h1')?.focus()
    scrollTo(0, 0)
    // Второе касание двойного нажатия не должно нажать кнопку нового экрана
    const block = (e: Event) => e.stopPropagation()
    addEventListener('click', block, true)
    const timer = setTimeout(() => removeEventListener('click', block, true), DOUBLE_TAP_MS)
    return () => {
      clearTimeout(timer)
      removeEventListener('click', block, true)
    }
  }, [screen])

  function toChoice() {
    history.replaceState(null, '', searchWithoutExercise(location.search))
    setScreen('choose')
  }

  const { exercise, side, goal } = setup
  if (screen === 'choose' || !exercise) {
    return (
      <ChooseScreen
        side={side}
        onChoose={(chosen) => {
          setSetup({ ...setup, exercise: chosen })
          setScreen('start')
        }}
      />
    )
  }

  const ready: Setup = { exercise, side, goal }

  function start() {
    // «Повторить» перезагружает страницу: выбор переживёт это в адресе
    history.replaceState(null, '', setupToSearch(location.search, ready))
    setScreen('workout')
  }

  // Пишем сразу: итоги легко закрыть, не нажав «Сохранить»
  function finish(session: Session | null) {
    if (!session) return toChoice()
    setResult({ session, saved: saveSession(session) })
    setScreen('result')
  }

  if (screen === 'workout') return <PoseCam {...ready} onFinish={finish} />
  if (screen === 'result' && result) {
    return (
      <ResultScreen {...ready} {...result} onAgain={() => setScreen('start')} onChoose={toChoice} />
    )
  }
  return (
    <StartScreen
      {...ready}
      onChange={(change) => setSetup({ ...setup, ...change })}
      onStart={start}
      onBack={toChoice}
    />
  )
}
