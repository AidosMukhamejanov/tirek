import { useRef, useState } from 'react'
import type { Side } from './cv/angle'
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

// Экран: калибровка, затем тренировка. Камера у них общая и не перезапускается
export default function PoseCam({ exercise, side }: { exercise: Exercise; side: Side }) {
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
    if (step.phase === 'workout') {
      const now = countReps(measure(pose, exercise, side, width, height), time)
      const waiting = seen === 'ok' ? exercise.cues.rest : HINTS[seen] // счёт стоит: говорим почему
      mistake = now.error !== null
      setReps(now.reps)
      setMessage(now.error ?? (now.state === 'wait' ? waiting : ''))
      if (angleRef.current) {
        const angle = now.angle === null ? '–' : `${Math.round(now.angle)}°`
        angleRef.current.textContent = now.bestRom === null ? angle : `${angle} · ROM ${now.bestRom}°`
      }
    }

    ctx.clearRect(0, 0, width, height) // под холстом живое видео, оно идёт плавно
    if (pose) painterRef.current(pose, mistake)
    else painterRef.current = null // человек ушёл: забыть его движение

    if (stats) {
      fpsRef.current!.textContent = `${stats.fps} FPS · ${stats.ms} мс · ${MODEL} · ${stats.delegate}`
    }
  }

  const { ready, error } = usePose(videoRef, drawFrame)
  useWakeLock()

  if (error) {
    return (
      <main role="alert" style={{ margin: 'auto', padding: 24, maxWidth: 360, color: 'var(--text-h)' }}>
        <p style={{ fontSize: 20, lineHeight: 1.4 }}>{error}</p>
        {/* Перезагрузка надёжнее: Safari помнит отказ до обновления страницы */}
        <button
          type="button"
          onClick={() => location.reload()}
          style={{
            width: '100%', minHeight: 56, marginTop: 24, border: 'none', borderRadius: 12,
            background: '#00E676', color: '#06230F', font: 'bold 20px system-ui, sans-serif',
          }}
        >
          Повторить
        </button>
      </main>
    )
  }

  const mirror = { transform: 'scaleX(-1)' }
  const good = check === 'ok'

  return (
    <>
      {/* 58svh: под видео остаётся место для крупной подсказки */}
      <div style={{ position: 'relative', width: '100%', maxWidth: 'min(640px, 58svh)', margin: '0 auto' }}>
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          style={{ width: '100%', display: 'block', background: '#000', ...mirror }}
        />
        <canvas
          ref={canvasRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', ...mirror }}
        />
        {phase !== 'workout' && (
          <div
            style={{
              position: 'absolute', inset: 0, borderRadius: 8,
              border: `8px ${good ? 'solid #00E676' : 'dashed #FFB300'}`,
            }}
          />
        )}
        <div
          ref={fpsRef}
          style={{
            position: 'absolute', bottom: 8, left: 8, padding: '2px 8px',
            background: 'rgba(0,0,0,0.6)', color: '#00E676', font: 'bold 12px monospace',
          }}
        />
      </div>

      <div
        aria-live="polite"
        style={{
          flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 8px',
          color: 'var(--text-h)', font: 'bold 44px/1.1 system-ui, sans-serif',
        }}
      >
        {!ready ? (
          <span style={{ fontSize: 24 }}>Включаю камеру и загружаю модель…</span>
        ) : phase === 'workout' ? (
          // Отладочный вид, настоящий экран будет в 2.9
          <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
            <span style={{ fontSize: 120, lineHeight: 1 }}>{reps}</span>
            <div style={{ fontSize: 28, textAlign: 'left' }}>
              <div ref={angleRef} aria-live="off" />
              <div style={{ minHeight: '2.2em', color: '#FFB300' }}>{message}</div>
            </div>
          </div>
        ) : phase === 'countdown' ? (
          <span style={{ fontSize: 140, lineHeight: 1 }}>{count}</span>
        ) : (
          HINTS[check]
        )}
      </div>
    </>
  )
}
