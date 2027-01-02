import { useEffect, useRef, useState, type RefObject } from 'react'
import { HOLD_MS } from './cv/angleTracker'
import { createCalibration, type Phase } from './cv/calibration'
import { checkBody, type BodyCheck } from './cv/checkBody'
import { createSkeletonPainter } from './cv/drawPose'
import { MODEL } from './cv/landmarker'
import { measure } from './cv/measure'
import { createRepCounter } from './cv/repCounter'
import { usePose, type PoseFrame } from './cv/usePose'
import { blockClicks } from './freshScreen'
import { useLang } from './lang'
import { Loading, Retry } from './Loading'
import { phrase } from './phrases'
import RestTimer from './RestTimer'
import { clock, createSession, createSetRecorder, saveSession, type SaveResult, type Session } from './session'
import type { Setup } from './setup'
import Body from './ui/BodyArt'
import { Ring, Track } from './ui/charts'
import Cue from './ui/Cue'
import Dialog from './ui/Dialog'
import ErrorScreen from './ui/ErrorScreen'
import Icon, { type IconName } from './ui/icons'
import Note from './ui/Note'
import { hasVoice, hush, resumeVoice, sayEvent, sayFrame, suspendVoice } from './voice'

// ?debug=1: угол, ROM, FPS и модель поверх видео. Для автора, пациент их не видит
const DEBUG = new URLSearchParams(location.search).get('debug') === '1'

// Куда двигаться, видно и без слов. Фразы здесь нет: общий знак внимания
const CUE_ICONS: Record<string, IconName | undefined> = {
  'no-body': 'frame', 'too-close': 'frame', 'cut-off': 'frame', 'not-side': 'turn', 'not-front': 'turn', 'wrong-side': 'turn',
  'squat-low': 'lower', 'squat-rest': 'higher', 'arm-high': 'higher', 'arm-rest': 'lower',
}

type Props = Setup & {
  sound: boolean
  onSound: () => void
  onFinish: (session: Session | null) => void // null: не было ни повтора, ни попытки
  onHome: () => void
  holdBackRef: RefObject<(() => boolean) | null> // «Назад» браузера. true: остаёмся здесь
}

// Калибровка → подход → отдых → снова калибровка. Камера одна на всё и не перезапускается
export default function PoseCam({ exercise, side, goal, sets, rest, sound, onSound, onFinish, onHome, holdBackRef }: Props) {
  const { lang, T } = useLang()
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const shotRef = useRef<HTMLDivElement>(null) // видео с рамкой: форма как у кадра
  const fpsRef = useRef<HTMLDivElement>(null) // меняется каждый кадр: пишем прямо в DOM
  const angleRef = useRef<HTMLDivElement>(null)
  const painterRef = useRef<ReturnType<typeof createSkeletonPainter> | null>(null)
  // Счётчик и калибровка свои на каждый подход
  const [current, setCurrent] = useState(() => ({ n: 1, countReps: createRepCounter(exercise), calibrate: createCalibration() }))
  const [recorders] = useState(() => [createSetRecorder(1, goal)]) // по одному на начатый подход
  const [snapshot] = useState(() => {
    // Один id на тренировку: сколько бы раз ни писали, запись одна. randomUUID нужен HTTPS, но без него не было бы и камеры
    const id = crypto.randomUUID()
    return () => {
      const recorded = recorders.flatMap((r) => r.result() ?? [])
      return recorded.length ? createSession(id, { exercise, side, goal, sets, rest }, recorded) : null
    }
  })
  // Меняются редко, а на одинаковое значение React не перерисовывает
  const [phase, setPhase] = useState<Phase>('search')
  const [check, setCheck] = useState<BodyCheck>('no-body')
  const [count, setCount] = useState(0)
  const [reps, setReps] = useState(0)
  const [message, setMessage] = useState('') // ключ фразы
  const [paused, setPaused] = useState(false)
  const [asking, setAsking] = useState<false | 'leaveSaved' | 'leaveUnsaved' | 'leaveNothing'>(false) // «Завершить тренировку?»: анализ стоит, отдых идёт
  const [restFrom, setRestFrom] = useState<ReturnType<typeof clock> | null>(null) // null: не отдыхаем
  const [kept, setKept] = useState<SaveResult>('saved') // записался ли сделанный подход
  const pauseShift = useRef(0) // насколько часы счётчика впереди часов кадров
  const { n, countReps, calibrate } = current
  const resting = restFrom !== null
  const done = reps >= goal // подход
  const allDone = done && n >= sets

  // Вкладку свернули, закрыли или обновили: она может не вернуться, поэтому тренировку пишем сейчас
  useEffect(() => {
    document.querySelector('h1')?.focus() // заголовок загрузки сменился на наш, фокус пропал вместе с ним
    resumeVoice()
    const save = () => {
      const session = snapshot()
      if (session) saveSession(session)
    }
    const toggle = () => {
      save()
      if (document.visibilityState === 'visible') resumeVoice()
      else suspendVoice()
    }
    document.addEventListener('visibilitychange', toggle)
    addEventListener('pagehide', save)
    return () => {
      document.removeEventListener('visibilitychange', toggle)
      removeEventListener('pagehide', save)
      suspendVoice()
    }
  }, [snapshot])

  function togglePause() {
    // Последний повтор уже засчитан, но экран ещё не перерисован
    if (recorders[n - 1].result()?.set.reps === goal) return
    // Счётчик бросает начатый повтор, если кадров не было дольше HOLD_MS. Так это верно и для короткой паузы
    if (paused) pauseShift.current += 2 * HOLD_MS
    setPaused(!paused)
    resumeVoice() // после звонка iOS может ждать нажатия
    sayEvent(paused ? 'resume' : 'pause')
  }

  function startNextSet() {
    if (recorders.length > n) return // нажали в тот же миг, когда вышло время
    recorders.push(createSetRecorder(n + 1, goal))
    setCurrent({ n: n + 1, countReps: createRepCounter(exercise), calibrate: createCalibration() })
    setPhase('search')
    setCheck('no-body')
    setReps(0)
    setMessage('')
    setRestFrom(null)
    setPaused(false) // «Пауза» могла попасть в тот же кадр, что и последний повтор
  }

  function skipRest() {
    hush() // «Отдыхайте» уже неправда
    resumeVoice()
    startNextSet()
  }

  function drawFrame({ pose, width, height, time, stats }: PoseFrame) {
    const canvas = canvasRef.current!
    // Размер холста = размер кадра. Меняется, например, при повороте телефона
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      shotRef.current!.style.setProperty('--ratio', String(width / height))
    }
    const ctx = canvas.getContext('2d')!
    painterRef.current ??= createSkeletonPainter(ctx, { exercise, side })

    let mistake = false
    let angle: number | null = null
    if (!paused && !done && !asking) {
      const seen = checkBody(pose, width, height, exercise, side)
      const step = calibrate(seen, time)
      setPhase(step.phase)
      setCheck(step.check)
      setCount(step.count)
      if (step.phase === 'workout') {
        const now = countReps(measure(pose, exercise, side, width, height), time + pauseShift.current)
        recorders[n - 1].add(now, time, Date.now())
        const waiting = now.state !== 'wait' ? null : seen === 'ok' ? exercise.cues.rest : seen // счёт стоит: говорим почему
        const setDone = now.reps >= goal
        mistake = now.error !== null
        angle = now.angle
        setReps(now.reps)
        setMessage(now.error ?? waiting ?? '')
        if (setDone) setKept(saveSession(snapshot()!)) // сразу: телефон может убить вкладку без единого события
        if (setDone && n < sets) setRestFrom(clock())
        sayFrame({ ...step, reps: now.reps, ending: !setDone ? [] : n < sets ? ['set-done', 'rest'] : ['workout-done'], error: now.error, waiting })
        if (DEBUG) {
          const shown = angle === null ? '–' : `${Math.round(angle)}°`
          angleRef.current!.textContent = now.bestRom === null ? shown : `${shown} · ROM ${now.bestRom}°`
        }
      } else sayFrame({ ...step, reps: 0, ending: [], error: null, waiting: null })
    }

    ctx.clearRect(0, 0, width, height) // под холстом живое видео, оно идёт плавно
    if (pose) painterRef.current(pose, mistake, angle)
    else painterRef.current = null // человек ушёл, пауза или отдых: забыть его движение

    if (DEBUG && stats) {
      fpsRef.current!.textContent = `${stats.fps} FPS · ${stats.ms} ms · ${MODEL} · ${stats.delegate}`
    }
  }

  const { ready, error, stalled } = usePose(videoRef, drawFrame, paused || done || !!asking)

  // Кнопки сменились под пальцем: второе касание «Паузы» не должно попасть в «Завершить» или отменить отдых
  useEffect(() => blockClicks(), [paused, resting, allDone, n, asking, stalled, error])

  // Поломка анализа для человека в 2 метрах звучит так же: своей записи у неё нет
  const cameraStopped = stalled || error === 'camera-off' || (ready && error !== '')
  useEffect(() => {
    if (cameraStopped) sayEvent('camera-stopped')
  }, [cameraStopped])

  // «Повторить» начинает заново, поэтому сначала предлагаем итоги
  const session = error || stalled ? snapshot() : null
  const wayOut = (
    <>
      {session && (
        <>
          <p>{sets > 1 && `${T.setOf(n, sets)}. `}{T.doneOf(reps, goal)} {T.retryLoses}</p>
          <button type="button" className="ui-btn ui-btn--main" onClick={() => onFinish(session)}>{T.results}</button>
        </>
      )}
      <Retry main={!session} />
    </>
  )

  // Анализ стоит, пока вопрос открыт. Обещаем только то, что уже записано
  function askToLeave() {
    const made = snapshot()
    setAsking(!made ? 'leaveNothing' : saveSession(made) === 'saved' ? 'leaveSaved' : 'leaveUnsaved')
  }

  // Рук у телефона нет: случайный жест от края не должен стоить подхода
  useEffect(() => {
    holdBackRef.current = () => {
      if (!ready || error) {
        const saved = snapshot()
        if (saved) onFinish(saved)
        return saved !== null
      }
      if (allDone) onFinish(snapshot())
      else {
        if (phase === 'workout' && !paused && !resting) togglePause()
        askToLeave()
      }
      return true
    }
    return () => {
      holdBackRef.current = null
    }
  })

  if (error) {
    return (
      <ErrorScreen text={T.errors[error]}>
        {wayOut}
        {!session && <button type="button" className="ui-btn" onClick={onHome}>{T.toHome}</button>}
      </ErrorScreen>
    )
  }

  const workout = phase === 'workout'
  const searching = !workout && phase !== 'countdown' // ищем человека и нужную позу
  const good = check === 'ok'
  const hint = phrase(T, message)
  const heard = !ready || stalled ? '' // без кадров подсказка устарела
    : resting ? `${T.say.rest}. ${T.nextSet(n + 1, sets)}`
    : allDone ? T.say['workout-done']
    : workout ? `${reps} ${T.of} ${goal}. ${paused ? T.say.pause : hint}`
    : phase === 'countdown' ? String(count)
    : T.say[good ? 'hold' : check]

  return (
    <main className="workout dark">
      <h1 tabIndex={-1} className="sr">{phrase(T, exercise.name)}</h1>
      {/* Одно место для чтения с экрана: видимый счёт и подсказка ниже повторяют его */}
      <p aria-live="polite" className="sr">{heard}</p>

      <div className="video" inert={resting}>
        <div ref={shotRef} className="shot">
          <video ref={videoRef} playsInline muted autoPlay />
          <canvas ref={canvasRef} />
          {ready && !workout && <div className={good ? 'frame good' : 'frame'} />}
        </div>
        {DEBUG && <div className="debug" hidden={!ready}><div ref={angleRef} /><div ref={fpsRef} /></div>}
        <div className="over">
          {/* При поиске позы подход назван ниже, крупнее */}
          {sets > 1 && !searching ? <strong className="ui-plate">{T.setOf(n, sets)}</strong> : <span />}
          {hasVoice(lang) && (
            <button type="button" className="ui-btn ui-btn--icon ui-btn--glass" aria-label={sound ? T.soundOn : T.soundOff} onClick={onSound}>
              <Icon name={sound ? 'soundOn' : 'soundOff'} />
            </button>
          )}
        </div>
        {/* В подходе «Завершить» только на паузе. Из калибровки и с отдыха через вопрос: опоздавшее
            второе нажатие «Начать сейчас» не должно закончить тренировку */}
        {workout && paused && !allDone && <button type="button" className="ui-btn ui-btn--glass leave" onClick={() => onFinish(snapshot())}>{T.finish}</button>}
      </div>

      {/* Высота у всех фаз одна: видео не прыгает */}
      <div className={searching ? 'live search' : 'live'}>
        {workout ? (
          <>
            {allDone ? <Cue tone="go" icon="done" text={T.say['workout-done']} />
              : paused ? <Cue tone="warn" icon="pause" text={T.say.pause} />
              : hint && !stalled ? <Cue tone="warn" icon={CUE_ICONS[message] ?? 'warning'} text={hint} />
              : <Cue tone="quiet" text={phrase(T, exercise.name)} />}
            <Ring hidden value={reps / goal} width={12} className="ui-ring--far"><p className="ui-num">{reps}</p><small>{T.of} {goal}</small></Ring>
            {!resting && (
              <div className="actions">
                {allDone ? <button type="button" className="ui-btn ui-btn--main" onClick={() => onFinish(snapshot())}>{T.results}</button> : (
                  // key: кнопка та же, фокус на ней остаётся
                  <button
                    key="toggle"
                    type="button"
                    className={paused ? 'ui-btn ui-btn--main' : 'ui-btn ui-btn--shutter'}
                    aria-label={paused ? undefined : T.pause}
                    onClick={togglePause}
                  >
                    {paused ? <><Icon name="play" />{T.resume}</> : <Icon name="pause" size={46} />}
                  </button>
                )}
              </div>
            )}
          </>
        ) : searching ? (
          <>
            <Cue tone={good ? 'go' : 'warn'} icon={good ? 'done' : CUE_ICONS[check]} text={T.say[good ? 'hold' : check]} />
            <div className="pose" aria-hidden>
              <Body exercise={exercise} side={side} at="start" />
              <strong>{sets > 1 ? T.setOf(n, sets) : phrase(T, exercise.name)}</strong>
            </div>
            <div className="actions"><button type="button" className="ui-btn" onClick={askToLeave}>{T.finish}</button></div>
          </>
        ) : (
          <>
            <Cue tone="go" icon="done" text={T.say.hold} />
            <p className="ui-num three" aria-hidden>{count}</p>
          </>
        )}
      </div>

      {/* Поверх видео: камеру не перезапускаем */}
      {resting && (
        <div className="rest">
          <strong>{T.say.rest}</strong>
          <RestTimer from={restFrom} seconds={rest} onEnd={startNextSet} />
          <div className="next">
            {kept !== 'saved' && <Note tone="bad">{T.setNotSaved}</Note>}
            <p>{T.nextSet(n + 1, sets)}<small>{T.auto}</small></p>
            <Track done={n} total={sets} />
            <button type="button" className="ui-btn ui-btn--main" onClick={skipRest}>{T.startNow}</button>
            <button type="button" className="ui-btn" onClick={askToLeave}>{T.finish}</button>
          </div>
        </div>
      )}
      {!ready && <Loading exercise={exercise} side={side} />}
      {/* Поверх всего экрана: пока нет кадров, «Пауза» и счёт ничего не дают. Ожила камера: слой уходит сам */}
      {stalled && (
        <div role="alert" className="page message stopped">
          <section className="ui-scene"><Icon name="warning" size={88} /></section>
          <section className="ui-sheet">
            <h2 className="ui-title ui-title--inner">{T.say['camera-stopped']}</h2>
            {wayOut}
          </section>
        </div>
      )}
      {asking && (
        <Dialog title={T.leaveAsk} text={T[asking]} onClose={() => setAsking(false)}>
          <button type="button" className="ui-btn ui-btn--main" onClick={() => setAsking(false)}>{T.stay}</button>
          <button type="button" className="ui-btn" onClick={() => onFinish(snapshot())}>{T.finishWorkout}</button>
        </Dialog>
      )}
    </main>
  )
}
