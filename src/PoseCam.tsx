import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { Side } from './cv/angle'
import { HOLD_MS } from './cv/angleTracker'
import { createCalibration, type Phase } from './cv/calibration'
import { checkBody, type BodyCheck } from './cv/checkBody'
import { createSkeletonPainter } from './cv/drawPose'
import type { Exercise } from './cv/exercise'
import { MODEL } from './cv/landmarker'
import { measure } from './cv/measure'
import { createRepCounter } from './cv/repCounter'
import { usePose, type PoseFrame } from './cv/usePose'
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

// Телефон вертикально: видео над счётом. Горизонтально: рядом, иначе кнопки не влезут. В style медиазапрос не написать
const WORKOUT_CSS = `
.workout { display: grid; height: 100svh; grid-template: minmax(0, 1fr) auto / minmax(0, 1fr) }
@media (orientation: landscape) {
  .workout { grid-template: minmax(0, 1fr) / repeat(2, minmax(0, 1fr)) }
}`

const BUTTON: CSSProperties = {
  flex: '1 1 0', minHeight: 64, border: '2px solid var(--text-h)', borderRadius: 12, touchAction: 'manipulation',
  background: 'transparent', color: 'var(--text-h)', font: 'bold 20px system-ui, sans-serif',
}

const SLOW_MS = 15_000 // дольше молчать нельзя: пациент решит, что всё сломалось

// Перезагрузка надёжнее: Safari помнит отказ до обновления страницы
const RETRY = (
  <button
    type="button"
    onClick={() => location.reload()}
    style={{
      width: '100%', minHeight: 56, border: 'none', borderRadius: 12,
      background: '#00E676', color: '#06230F', font: 'bold 20px system-ui, sans-serif',
    }}
  >
    Повторить
  </button>
)

type Props = { exercise: Exercise; side: Side; goal: number; onExit: () => void }

// Экран: калибровка, затем тренировка. Камера у них общая и не перезапускается
export default function PoseCam({ exercise, side, goal, onExit }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fpsRef = useRef<HTMLDivElement>(null) // меняется каждый кадр: пишем прямо в DOM
  const angleRef = useRef<HTMLDivElement>(null)
  const painterRef = useRef<ReturnType<typeof createSkeletonPainter> | null>(null)
  const [countReps] = useState(() => createRepCounter(exercise)) // один на весь подход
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

  if (error) {
    return (
      <main role="alert" style={{ margin: 'auto', padding: 24, maxWidth: 360, color: 'var(--text-h)' }}>
        <p style={{ fontSize: 20, lineHeight: 1.4 }}>{error}</p>
        <div style={{ marginTop: 24 }}>{RETRY}</div>
      </main>
    )
  }

  const mirror = { transform: 'scaleX(-1)' }
  const good = check === 'ok'
  const workout = phase === 'workout'
  // На тренировке видео вписано в свободное место, холст вписан так же и совпадает с ним
  const fill: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }
  const status = done ? 'Подход завершён' : paused ? 'Пауза' : stalled ? '' : message // без кадров подсказка устарела

  return (
    <>
      <style>{WORKOUT_CSS}</style>
      <main
        className={workout ? 'workout' : undefined}
        style={workout ? undefined : { flex: 1, display: 'flex', flexDirection: 'column' }}
      >
        {/* 58svh: под видео остаётся место для крупной подсказки */}
        <div
          style={{
            position: 'relative',
            ...(!workout && { width: '100%', maxWidth: 'min(640px, 58svh)', margin: '0 auto' }),
          }}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            style={{ ...(workout ? fill : { width: '100%', display: 'block' }), background: '#000', ...mirror }}
          />
          <canvas ref={canvasRef} style={{ ...fill, ...mirror }} />
          {!workout && (
            <div
              style={{
                position: 'absolute', inset: 0, borderRadius: 8,
                border: `8px ${good ? 'solid #00E676' : 'dashed #FFB300'}`,
              }}
            />
          )}
          {/* Отладка: угол, ROM, FPS */}
          <div
            style={{
              position: 'absolute', bottom: 8, left: 8, padding: '2px 8px', textAlign: 'left',
              background: 'rgba(0,0,0,0.6)', color: '#00E676', font: 'bold 12px monospace',
            }}
          >
            <div ref={angleRef} />
            <div ref={fpsRef} />
          </div>
          {/* Поверх видео, далеко от «Продолжить»: перезагрузка стирает счёт */}
          {stalled && (
            <div
              role="alert"
              style={{
                position: 'absolute', inset: 0, padding: '0 8px', background: 'rgba(0,0,0,0.8)', color: '#fff',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8,
                font: 'bold max(20px, min(32px, 5svh))/1.1 system-ui, sans-serif',
              }}
            >
              Камера остановилась
              <div style={{ width: '100%', maxWidth: 240 }}>{RETRY}</div>
            </div>
          )}
        </div>

        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div
            aria-live="polite"
            style={{
              flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              gap: 8, padding: '0 8px', color: 'var(--text-h)', font: 'bold 44px/1.1 system-ui, sans-serif',
            }}
          >
            {!ready ? (
              <span style={{ fontSize: 24 }}>
                {slow ? 'Загрузка идёт дольше обычного. Если телефон спрашивает про камеру, разрешите' : 'Включаю камеру и загружаю модель…'}
              </span>
            ) : workout ? (
              <>
                <div style={{ whiteSpace: 'nowrap', lineHeight: 0.9 }}>
                  <span style={{ fontSize: 'min(160px, 34svh)' }}>{reps}</span> из {goal}
                </div>
                <div
                  aria-hidden
                  style={{
                    width: '100%', maxWidth: 480, height: 16, boxSizing: 'border-box',
                    border: '2px solid var(--text-h)', borderRadius: 8, overflow: 'hidden',
                  }}
                >
                  <div style={{ width: `${(reps / goal) * 100}%`, height: '100%', background: '#00E676' }} />
                </div>
                {/* Место на две строки занято всегда, чтобы экран не прыгал */}
                <div
                  style={{
                    minHeight: '2.4em', display: 'flex', alignItems: 'center',
                    fontSize: 'min(44px, 10.5vw, 11svh)',
                  }}
                >
                  {status && (
                    <span
                      style={{
                        padding: '0.05em 0.3em', borderRadius: 8,
                        background: done ? '#00E676' : '#FFB300', color: '#08060d',
                      }}
                    >
                      {status}
                    </span>
                  )}
                </div>
              </>
            ) : stalled ? null : phase === 'countdown' ? (
              <span style={{ fontSize: 140, lineHeight: 1 }}>{count}</span>
            ) : (
              HINTS[check]
            )}
          </div>

          {!ready && slow && <div style={{ padding: 8 }}>{RETRY}</div>}

          {/* Места кнопок не меняются: двойное нажатие на «Паузу» не попадёт в «Выйти» */}
          {workout && (
            <div style={{ display: 'flex', gap: 8, padding: '8px 8px max(8px, env(safe-area-inset-bottom))' }}>
              <button
                type="button"
                onClick={onExit}
                style={{ ...BUTTON, visibility: paused || done ? 'visible' : 'hidden' }}
              >
                Выйти
              </button>
              <button
                type="button"
                onClick={togglePause}
                style={{
                  ...BUTTON,
                  ...(paused && { background: '#00E676', color: '#06230F', border: '2px solid #00E676' }),
                  visibility: done ? 'hidden' : 'visible',
                }}
              >
                {paused ? 'Продолжить' : 'Пауза'}
              </button>
            </div>
          )}
        </div>
      </main>
    </>
  )
}
