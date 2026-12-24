import { useRef, useState } from 'react'
import { checkBody, type BodyCheck } from './cv/checkBody'
import { createSkeletonPainter } from './cv/drawPose'
import { createKneeTracker } from './cv/kneeTracker'
import { DELEGATE, MODEL, usePose, type PoseFrame } from './cv/usePose'

const HINTS: Record<BodyCheck, string> = {
  'no-body': 'Встаньте в кадр',
  'too-close': 'Отойдите на 2 метра',
  'cut-off': 'Нужно видеть всё тело: шагните в центр',
  'not-side': 'Встаньте боком',
  ok: 'Отлично, так и стойте',
}

// Экран: только рисует то, что присылает usePose
export default function PoseCam() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fpsRef = useRef<HTMLDivElement>(null) // FPS пишем прямо в DOM, без useState
  const angleRef = useRef<HTMLDivElement>(null) // угол в колене, тоже без useState
  const hintRef = useRef<HTMLDivElement>(null)
  const painterRef = useRef<ReturnType<typeof createSkeletonPainter> | null>(null)
  const [trackKnee] = useState(createKneeTracker) // один на всё время, помнит прошлые кадры

  function drawFrame({ pose, width, height, time, stats }: PoseFrame) {
    const canvas = canvasRef.current!
    // Размер холста = размер кадра. Меняется, например, при повороте телефона
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    const ctx = canvas.getContext('2d')!
    painterRef.current ??= createSkeletonPainter(ctx)

    ctx.clearRect(0, 0, width, height) // под холстом живое видео, оно идёт плавно
    if (pose) painterRef.current(pose)
    else painterRef.current = null // человек ушёл: забыть его движение

    const check = checkBody(pose, width, height)
    hintRef.current!.textContent = HINTS[check]

    // Угол верен только сбоку и когда нога видна целиком
    const angle = trackKnee(check === 'ok' ? pose : undefined, width, height, time)
    angleRef.current!.textContent = angle === null ? '' : `${Math.round(angle)}°`

    if (stats) {
      fpsRef.current!.textContent = `${stats.fps} FPS · ${stats.ms} мс · ${MODEL} · ${DELEGATE}`
    }
  }

  const status = usePose(videoRef, drawFrame)

  const mirror = { transform: 'scaleX(-1)' }

  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: 640, margin: '0 auto' }}>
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
      <div
        ref={fpsRef}
        style={{
          position: 'absolute', bottom: 8, left: 8, padding: '2px 8px',
          background: 'rgba(0,0,0,0.6)', color: '#00E676', font: 'bold 16px monospace',
        }}
      />
      <div
        ref={angleRef}
        style={{
          position: 'absolute', top: 8, right: 8, padding: '4px 12px',
          background: 'rgba(0,0,0,0.6)', color: '#00E676', font: 'bold 40px monospace',
        }}
      />
      <div
        ref={hintRef}
        style={{
          position: 'absolute', top: 72, left: 8, right: 8, padding: '0 8px', textAlign: 'center',
          background: 'rgba(0,0,0,0.6)', color: '#FFD600', font: 'bold 18px sans-serif',
        }}
      />
      {status && (
        <p style={{ position: 'absolute', bottom: 8, left: 8, right: 8, color: '#fff', background: 'rgba(0,0,0,0.6)', padding: 8 }}>
          {status}
        </p>
      )}
    </div>
  )
}
