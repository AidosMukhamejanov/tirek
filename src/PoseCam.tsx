import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { HOLD_MS } from './cv/angleTracker'
import { createCalibration, type Phase } from './cv/calibration'
import { checkBody, type BodyCheck } from './cv/checkBody'
import { createSkeletonPainter } from './cv/drawPose'
import { MODEL } from './cv/landmarker'
import { measure } from './cv/measure'
import { createRepCounter } from './cv/repCounter'
import { usePose, type PoseFrame } from './cv/usePose'
import Poses from './Poses'
import { createSession, createSetRecorder, saveSession, type Session } from './session'
import type { Setup } from './setup'
import { T } from './texts'
import Track from './Track'
import { useWakeLock } from './useWakeLock'

// Коротко: читать с 2 метров
const HINTS: Record<BodyCheck, string> = {
  'no-body': 'Встаньте в кадр',
  'too-close': 'Отойдите на 2 метра',
  'cut-off': 'Шагните в центр',
  'not-side': 'Встаньте боком',
  'not-front': 'Встаньте лицом',
  'wrong-side': 'Повернитесь другим боком',
  ok: 'Стойте так',
}

const SLOW_MS = 15_000 // дольше молчать нельзя: пациент решит, что всё сломалось

// Перезагрузка надёжнее: Safari помнит отказ до обновления страницы
const Retry = ({ main = true }: { main?: boolean }) => (
  <button type="button" className={main ? 'btn main' : 'btn'} style={{ width: '100%' }} onClick={() => location.reload()}>
    Повторить
  </button>
)

// null: не было ни повтора, ни попытки
type Props = Setup & { onFinish: (session: Session | null) => void }

// Экран: калибровка, затем тренировка. Камера у них общая и не перезапускается
export default function PoseCam({ exercise, side, goal, onFinish }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fpsRef = useRef<HTMLDivElement>(null) // меняется каждый кадр: пишем прямо в DOM
  const angleRef = useRef<HTMLDivElement>(null)
  const painterRef = useRef<ReturnType<typeof createSkeletonPainter> | null>(null)
  const [countReps] = useState(() => createRepCounter(exercise)) // один на весь подход
  const [recorder] = useState(() => createSetRecorder(goal))
  const [snapshot] = useState(() => {
    // Один id на подход: сколько бы раз ни писали, запись одна. randomUUID нужен HTTPS, но без него не было бы и камеры
    const id = crypto.randomUUID()
    return () => {
      const recorded = recorder.result()
      return recorded && createSession(id, { exercise, side, goal }, recorded)
    }
  })
  const [calibrate] = useState(createCalibration)
  // Меняются редко, а на одинаковое значение React не перерисовывает
  const [phase, setPhase] = useState<Phase>('search')
  const [check, setCheck] = useState<BodyCheck>('no-body')
  const [count, setCount] = useState(0)
  const [reps, setReps] = useState(0)
  const [message, setMessage] = useState('')
  const [paused, setPaused] = useState(false)
  const pauseShift = useRef(0) // насколько часы счётчика впереди часов кадров
  const done = reps >= goal

  // Вкладку свернули, закрыли или обновили: она может не вернуться, поэтому подход пишем сейчас
  useEffect(() => {
    const save = () => {
      const session = snapshot()
      if (session) saveSession(session)
    }
    document.addEventListener('visibilitychange', save)
    addEventListener('pagehide', save)
    return () => {
      document.removeEventListener('visibilitychange', save)
      removeEventListener('pagehide', save)
    }
  }, [snapshot])

  function togglePause() {
    // Счётчик бросает начатый повтор, если кадров не было дольше HOLD_MS. Так это верно и для короткой паузы
    if (paused) pauseShift.current += 2 * HOLD_MS
    setPaused(!paused)
  }

  function drawFrame({ pose, width, height, time, stats }: PoseFrame) {
    const canvas = canvasRef.current!
    // Размер холста = размер кадра. Меняется, например, при повороте телефона
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    const ctx = canvas.getContext('2d')!
    painterRef.current ??= createSkeletonPainter(ctx)

    const seen = checkBody(pose, width, height, exercise, side)
    const step = calibrate(seen, time)
    setPhase(step.phase)
    setCheck(step.check)
    setCount(step.count)

    let mistake = false
    if (step.phase === 'workout' && !paused && !done) {
      const now = countReps(measure(pose, exercise, side, width, height), time + pauseShift.current)
      recorder.add(now, time, Date.now())
      const waiting = seen === 'ok' ? exercise.cues.rest : HINTS[seen] // счёт стоит: говорим почему
      mistake = now.error !== null
      setReps(now.reps)
      setMessage(now.error ?? (now.state === 'wait' ? waiting : ''))
      const angle = now.angle === null ? '–' : `${Math.round(now.angle)}°`
      angleRef.current!.textContent = now.bestRom === null ? angle : `${angle} · ROM ${now.bestRom}°`
    }

    ctx.clearRect(0, 0, width, height) // под холстом живое видео, оно идёт плавно
    if (pose) painterRef.current(pose, mistake)
    else painterRef.current = null // человек ушёл: забыть его движение

    if (stats) {
      fpsRef.current!.textContent = `${stats.fps} FPS · ${stats.ms} мс · ${MODEL} · ${stats.delegate}`
    }
  }

  const { ready, error, stalled } = usePose(videoRef, drawFrame)
  useWakeLock()

  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (ready) return
    const timer = setTimeout(() => setSlow(true), SLOW_MS)
    return () => clearTimeout(timer)
  }, [ready])

  // «Повторить» начинает заново, поэтому сначала предлагаем итоги
  const session = error || stalled ? snapshot() : null
  const wayOut = (
    <>
      {session && (
        <>
          <p>Сделано {reps} из {goal}. «Повторить» начнёт подход заново.</p>
          <button type="button" className="btn main" onClick={() => onFinish(session)}>{T.results}</button>
        </>
      )}
      <Retry main={!session} />
    </>
  )

  if (error) {
    return (
      <main className="message" role="alert">
        <h1>{error}</h1>
        {wayOut}
      </main>
    )
  }

  const mirror = { transform: 'scaleX(-1)' }
  const good = check === 'ok'
  const workout = phase === 'workout'
  // Видео вписано в свободное место, холст вписан так же и совпадает с ним
  const fill: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }
  const status = done ? 'Подход завершён' : paused ? 'Пауза' : stalled ? '' : message // без кадров подсказка устарела

  return (
    <main className="workout dark">
      <h1 tabIndex={-1} className="sr">{exercise.name}</h1>
      <div style={{ position: 'relative', background: '#000' }}>
        <video ref={videoRef} playsInline muted autoPlay style={{ ...fill, ...mirror }} />
        <canvas ref={canvasRef} style={{ ...fill, ...mirror }} />
        {/* Пока модель грузится, пациент видит, как встать */}
        {!ready && (
          <div className="dark" style={{ position: 'absolute', inset: 0, padding: 24, display: 'flex', alignItems: 'center' }}>
            <Poses exercise={exercise} side={side} />
          </div>
        )}
        {ready && !workout && (
          <div style={{ position: 'absolute', inset: 0, border: `8px ${good ? 'solid #00E676' : 'dashed #FFB300'}` }} />
        )}
        {/* Отладка: угол, ROM, FPS */}
        <div
          style={{
            position: 'absolute', bottom: 8, left: 8, padding: '2px 8px', visibility: ready ? 'visible' : 'hidden',
            background: 'rgba(0,0,0,0.6)', color: '#00E676', font: 'bold 12px monospace',
          }}
        >
          <div ref={angleRef} />
          <div ref={fpsRef} />
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <div
          aria-live="polite"
          style={{
            flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: 'min(12px, 2svh)', padding: 'min(12px, 2svh) 8px min(8px, 1svh)', textAlign: 'center',
            font: '800 min(44px, 10.5vw)/1.15 system-ui, sans-serif',
            // Место на две строки занято всегда, чтобы видео не прыгало
            ...(!workout && { minHeight: 'calc(2.4em + 20px)' }),
          }}
        >
          {!ready ? (
            <span style={{ fontSize: 22, fontWeight: 700 }}>
              {slow ? 'Загрузка идёт дольше обычного. Если телефон спрашивает про камеру, разрешите' : 'Включаю камеру и загружаю модель…'}
            </span>
          ) : workout ? (
            <>
              <div className="count">
                <span style={{ fontSize: 'min(168px, 34svh, 44vw)' }}>{reps}</span> {T.of} {goal}
              </div>
              <Track reps={reps} goal={goal} />
              {/* Полоса от края до края: заметна боковым зрением и не похожа на кнопку. Две строки заняты всегда */}
              <div
                style={{
                  alignSelf: 'stretch', margin: '0 -8px', minHeight: '2.5em', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  padding: '0 8px', fontSize: 'min(44px, 10.5vw, 11svh)',
                  ...(status && { background: done ? '#00E676' : '#FFB300', color: '#06230F' }),
                }}
              >
                {status}
              </div>
            </>
          ) : stalled ? null : phase === 'countdown' ? (
            <span style={{ fontSize: 100, lineHeight: 0.95 }}>{count}</span>
          ) : (
            HINTS[check]
          )}
        </div>

        {!ready && slow && <div style={{ padding: 8 }}><Retry /></div>}

        {/* «Пауза» справа, «Завершить» слева: двойное нажатие не закончит подход */}
        {workout && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '0 8px max(8px, env(safe-area-inset-bottom))' }}>
            <button
              type="button"
              className="btn"
              onClick={() => onFinish(snapshot())}
              style={{
                flex: '1 1 140px', minHeight: 64, fontSize: 20, visibility: paused || done ? 'visible' : 'hidden',
                ...(done && { background: '#fff', borderColor: '#fff', color: '#0f2724' }),
              }}
            >
              {done ? T.results : 'Завершить'}
            </button>
            {!done && (
              <button
                type="button"
                className={paused ? 'btn main' : 'btn'}
                onClick={togglePause}
                style={{ flex: '1 1 140px', minHeight: 64, fontSize: 20 }}
              >
                {paused ? 'Продолжить' : 'Пауза'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Поверх всего экрана: пока нет кадров, «Пауза» и счёт ничего не дают. Ожила камера: слой уходит сам */}
      {stalled && (
        <div role="alert" className="stopped">
          <strong>{T.cameraStopped}</strong>
          {wayOut}
        </div>
      )}
    </main>
  )
}
