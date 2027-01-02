import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import ChooseScreen from './ChooseScreen'
import type { Exercise } from './cv/exercise'
import { DOUBLE_TAP_MS, useFreshScreen } from './freshScreen'
import HistoryScreen from './HistoryScreen'
import HomeScreen from './HomeScreen'
import { LangContext, readLang, readOnboarded, readSound, saveLang, saveOnboarded, saveSound, useLang } from './lang'
import { Loading, Retry } from './Loading'
import Onboarding from './Onboarding'
import { phrase, type Lang, type Texts } from './phrases'
import ProfileScreen from './ProfileScreen'
import ResultScreen from './ResultScreen'
import { isTab, parseRoute, routeToSearch, type Route, type Tab } from './route'
import { saveSession, type SaveResult, type Session } from './session'
import SessionScreen from './SessionScreen'
import SettingsScreen from './SettingsScreen'
import { parseSetup, setupToSearch, type Draft, type Setup } from './setup'
import StartScreen from './StartScreen'
import ErrorScreen from './ui/ErrorScreen'
import Go from './ui/Go'
import Icon from './ui/icons'
import Nav from './ui/Nav'
import { keepAwake } from './useWakeLock'
import { suspendVoice, turnVoice, warnAboutPain } from './voice'

// Камера и MediaPipe это отдельный файл: первый экран его не ждёт
const loadPoseCam = () => import('./PoseCam')
const PoseCam = lazy(loadPoseCam)

const TOAST_MS = 4000

type Place = { route: Route; setup: Omit<Draft, 'exercise'> & { exercise: Exercise | null }; error: string }

function readPlace(T: Texts): Place {
  const route = parseRoute(location.search)
  try {
    return { route, setup: parseSetup(location.search, T), error: '' }
  } catch (e) {
    return { route, setup: parseSetup('', T), error: (e as Error).message }
  }
}

export default function App() {
  const [lang, setLang] = useState(readLang)
  const [onboarded, setOnboarded] = useState(readOnboarded)
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  function choose(next: Lang) {
    saveLang(next)
    setLang(next)
  }
  function finishIntro() {
    saveOnboarded()
    setOnboarded(true)
  }
  return (
    <LangContext value={{ lang, setLang: choose }}>
      {onboarded ? <Flow /> : <Onboarding onDone={finishIntro} />}
    </LangContext>
  )
}

// Место в истории браузера. home: сколько шагов назад до главной, без него её там нет
const steps = (): number | undefined => history.state?.home
// Номер записи: по нему видно, «Назад» нажали или «Вперёд»
const at = (): number => history.state?.at ?? 0
function setUrl(mode: 'push' | 'replace', search: string, home: number | undefined) {
  // Планы списка (ChooseScreen) переезжают вместе с нами. С главной начинают заново: там план из последней записи
  const plans = parseRoute(search).screen === 'home' ? undefined : history.state?.plans
  const state = { home, at: mode === 'push' ? at() + 1 : at(), plans }
  history[mode === 'push' ? 'pushState' : 'replaceState'](state, '', location.pathname + search)
}

// Экран берём из адреса (route.ts). Тренировка и итоги идут поверх prepare, адрес у них его же.
// PoseCam есть только в workout: раньше камера и модель не стартуют
//
// Сейчас            | «Назад» браузера
// открыт диалог     | закрыть диалог, остаться
// тренировка        | решает PoseCam: пауза и вопрос. Терять нечего: подготовка
// итоги             | главная. Не записалось: вопрос (ResultScreen)
// знакомство        | прошлый шаг (Onboarding), с первого прошлый адрес
// запись            | прошлый адрес. Правка боли не записалась: вопрос (SessionScreen)
// остальное         | прошлый адрес
function Flow() {
  const { lang, T } = useLang()
  const [{ route, setup, error }, setPlace] = useState(() => readPlace(T))
  const [stage, setStage] = useState<'workout' | 'result' | null>(null)
  const [sound, setSound] = useState(readSound)
  const [result, setResult] = useState<{ session: Session; saved: SaveResult } | null>(null)
  const [toast, setToast] = useState('')
  const holdBackRef = useRef<(() => boolean) | null>(null) // ставят PoseCam, ResultScreen и SessionScreen. true: уходить нельзя
  const leftAt = useRef(-Infinity)
  const letSleep = useRef(() => {}) // разрешает экрану гаснуть

  const draft = setup.exercise && (setup as Draft)
  const screen = stage ?? route.screen
  const [last, setLast] = useState(screen)
  const [fromTab, setFromTab] = useState(false)
  if (screen !== last) {
    setLast(screen)
    setFromTab(isTab(last))
  }
  // По вкладкам ходят быстро: там защита от двойного нажатия съела бы нужное
  useFreshScreen(`${screen} ${route.id ?? ''}`, !(fromTab && isTab(screen)))

  useEffect(() => {
    if (steps() === undefined && parseRoute(location.search).screen === 'home') setUrl('replace', location.search, 0)
  }, [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast])
  // Камеру начнут просить через минуту: успеем скачать экран заранее. Не вышло: попробуем ещё раз на «Начать»
  useEffect(() => {
    if (screen === 'prepare') loadPoseCam().catch(() => {})
  }, [screen])

  function go(to: Route, mode: 'push' | 'replace' = 'push', next: Place['setup'] = setup) {
    // С экрана ошибки уходим без её параметров: иначе перезагрузка покажет ту же ошибку.
    // И с подготовки: сторона и подходы одного упражнения другому не годятся
    const base = routeToSearch(error || route.screen === 'prepare' ? routeToSearch(location.search, { screen: 'home' }) : location.search, to)
    const home = steps()
    setUrl(
      mode,
      to.screen === 'prepare' ? setupToSearch(base, next as Draft) : base,
      mode === 'replace' || home === undefined ? home : home + 1,
    )
    setPlace({ route: to, setup: next, error: '' })
  }

  function goHome() {
    const back = steps()
    if (back) {
      // Переход не мгновенный: второе нажатие ушло бы с сайта
      if (performance.now() - leftAt.current < DOUBLE_TAP_MS) return
      leftAt.current = performance.now()
      return history.go(-back) // дальше popstate
    }
    setUrl('replace', routeToSearch(location.search, { screen: 'home' }), 0)
    setStage(null)
    setPlace({ route: { screen: 'home' }, setup, error: '' })
  }

  // С вкладки на вкладку адрес заменяем: «Назад» с любой из них ведёт на главную
  function openTab(tab: Tab) {
    if (tab === screen) return scrollTo(0, 0)
    if (tab === 'home') goHome()
    else go({ screen: tab }, isTab(screen) && screen !== 'home' ? 'replace' : 'push')
  }

  const shown = location.search // адрес нынешнего экрана: после popstate он уже другой
  useEffect(() => {
    let here = at()
    const stay = () => {
      setUrl('push', shown, steps() === undefined ? undefined : steps()! + 1)
      here = at()
    }
    const onPopState = () => {
      const from = here
      here = at()
      const dialog = document.querySelector('dialog[open]')
      if (dialog) {
        stay()
        dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
        return
      }
      if (holdBackRef.current?.()) return stay()
      if (stage === 'workout') suspendVoice() // PoseCam мог ещё не загрузиться, а предупреждение уже звучит
      if (stage === 'result') return goHome()
      const place = readPlace(T)
      if (route.screen === 'onboarding' && place.route.screen === 'onboarding') return // шаг сменит сам Onboarding
      // Запись о том же экране (была тренировка или знакомство): нажатие будто не сработало, поэтому идём дальше
      // в ту же сторону. Она крайняя: остаёмся, forward() с последней и сам никуда не уходит
      if (!stage && !error && place.route.screen === route.screen && place.route.id === route.id) {
        if (draft && route.screen === 'prepare') setUrl('replace', setupToSearch(location.search, draft), steps()) // выбор мог смениться после той записи
        if (here > from) history.forward()
        else if (here > 0) history.back()
        return
      }
      const params = new URLSearchParams(location.search)
      if (params.has('lang') && params.get('lang') !== lang) saveLang(lang) // язык сменили позже, чем открыли тот экран
      setStage(null)
      setPlace(place.route.screen === 'prepare' ? place : { ...place, setup })
    }
    addEventListener('popstate', onPopState)
    return () => removeEventListener('popstate', onPopState)
  })

  useEffect(() => {
    if (stage === 'workout') return () => letSleep.current()
  }, [stage])

  // Адрес меняем вместе с выбором: перезагрузка и «Вперёд» его не потеряют
  function change(next: Draft) {
    setPlace({ route, setup: next, error })
    setUrl('replace', setupToSearch(location.search, next), steps())
  }

  function toggleSound() {
    setSound(!sound)
    saveSound(!sound)
    if (stage === 'workout') turnVoice(sound ? null : lang)
  }

  function start() {
    turnVoice(sound ? lang : null) // первым: iOS разрешает звук только внутри нажатия
    warnAboutPain()
    letSleep.current = keepAwake() // Safari даёт первую блокировку только сразу после нажатия
    // «Повторить» перезагружает страницу: выбор переживёт это в адресе
    go(route, 'replace')
    // Лишняя запись: «Назад» придёт к нам, а не уйдёт с тренировки
    go(route)
    setStage('workout')
  }

  // Пишем сразу: итоги легко закрыть, ничего там не нажав
  function finish(session: Session | null) {
    if (!session) {
      setStage(null)
      return go({ screen: 'exercises' }, 'replace')
    }
    setResult({ session, saved: saveSession(session) })
    setStage('result')
  }

  if (error) {
    return (
      <ErrorScreen text={error}>
        <Go onClick={() => go({ screen: 'exercises' }, 'replace')}>{T.pick}</Go>
      </ErrorScreen>
    )
  }

  const ready = draft?.side && (draft as Setup)
  if (stage === 'workout' && ready) {
    return (
      <WorkoutBoundary
        onError={() => {
          suspendVoice()
          letSleep.current()
        }}
        fallback={(
          <ErrorScreen text={T.screenFailed}>
            <Retry />
            <button type="button" className="ui-btn" onClick={goHome}>{T.toHome}</button>
          </ErrorScreen>
        )}
      >
        <Suspense fallback={<WorkoutLoading {...ready} />}>
          <PoseCam {...ready} sound={sound} onSound={toggleSound} onFinish={finish} onHome={goHome} holdBackRef={holdBackRef} />
        </Suspense>
      </WorkoutBoundary>
    )
  }
  if (stage === 'result' && ready && result) {
    return <ResultScreen {...ready} {...result} onAgain={() => setStage(null)} onHome={goHome} holdBackRef={holdBackRef} />
  }
  if (route.screen === 'prepare' && draft) {
    return (
      <StartScreen
        {...draft}
        onChange={(part) => change({ ...draft, ...part })}
        sound={sound}
        onSound={toggleSound}
        onStart={start}
        onBack={() => back({ screen: 'exercises' })}
        onHelp={() => go({ screen: 'onboarding' })}
      />
    )
  }
  if (route.screen === 'onboarding') {
    // at: открыли из приложения, вернёмся туда же. Подготовка по ссылке про главную не знает, поэтому не back()
    return <Onboarding onDone={() => (at() ? history.back() : go({ screen: 'profile' }, 'replace'))} />
  }

  const pick = () => openTab('exercises')
  const openSession = (id: string) => {
    history.replaceState({ ...history.state, top: scrollY }, '') // «Назад» вернёт на то же место списка
    go({ screen: 'session', id })
  }
  return (
    <>
      {route.screen === 'settings' ? (
        <SettingsScreen
          sound={sound}
          onSound={toggleSound}
          onBack={() => back({ screen: 'profile' })}
          onDeleted={() => setToast(T.deletedAll)}
        />
      ) : route.screen === 'session' ? (
        <SessionScreen
          key={route.id}
          id={route.id!}
          holdBackRef={holdBackRef}
          onBack={() => back({ screen: 'history' })}
          onHistory={() => go({ screen: 'history' }, 'replace')}
          onDeleted={() => {
            setToast(T.deletedOne)
            go({ screen: 'history' }, 'replace')
          }}
        />
      ) : (
        <div className="page has-nav">
          {route.screen === 'exercises' && <ChooseScreen current={setup} onChoose={(plan) => go({ screen: 'prepare' }, 'push', plan)} />}
          {route.screen === 'history' && <HistoryScreen onOpen={openSession} onPick={pick} onDeleted={() => setToast(T.deletedAll)} />}
          {route.screen === 'profile' && <ProfileScreen onOpen={go} />}
          {route.screen === 'home' && <HomeScreen onStart={(again) => go({ screen: 'prepare' }, 'push', again)} onOpen={go} onPick={pick} />}
          <Nav at={isTab(route.screen) ? route.screen : 'home'} onOpen={openTab} />
        </div>
      )}
      <div role="status" className={toast ? 'ui-toast' : 'sr'}>{toast && <><Icon name="done" /><span>{toast}</span></>}</div>
    </>
  )

  // Кнопка «Назад» на экране: туда, откуда пришли. Открыли по ссылке: приходить было неоткуда
  function back(otherwise: Route) {
    if (steps()) history.back()
    else go(otherwise, 'replace')
  }
}

// Пока качается файл с камерой. Выглядит как загрузка внутри PoseCam
function WorkoutLoading({ exercise, side }: Setup) {
  const { T } = useLang()
  return (
    <main className="workout dark">
      <h1 tabIndex={-1} className="sr">{phrase(T, exercise.name)}</h1>
      <Loading exercise={exercise} side={side} />
    </main>
  )
}

// Файл не скачался (нет сети, на сайте уже новая версия) или экран упал. Ловить это React умеет только классом
class WorkoutBoundary extends Component<{ children: ReactNode; fallback: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.onError()
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
