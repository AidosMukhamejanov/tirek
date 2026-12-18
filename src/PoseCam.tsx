import { useEffect, useRef, useState } from 'react'
import {
  DrawingUtils,
  FilesetResolver,
  PoseLandmarker,
} from '@mediapipe/tasks-vision'

// Версия WASM должна совпадать с версией пакета в package.json
const MP_VERSION = '1.4.0'
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task'

async function createLandmarker(): Promise<{ lm: PoseLandmarker; delegate: string }> {
  const vision = await FilesetResolver.forVisionTasks(WASM_URL)
  const options = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO' as const,
    numPoses: 1,
  })
  const forceCpu = new URLSearchParams(location.search).has('cpu')
  if (!forceCpu) {
    try {
      return { lm: await PoseLandmarker.createFromOptions(vision, options('GPU')), delegate: 'GPU' }
    } catch {
    }
  }
  return { lm: await PoseLandmarker.createFromOptions(vision, options('CPU')), delegate: 'CPU' }
}
// ждем первый кадр
function waitForFirstFrame(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2) return Promise.resolve() // HAVE_CURRENT_DATA
  return new Promise((resolve) =>
    video.addEventListener('loadeddata', () => resolve(), { once: true }),
  )
}

export default function PoseCam() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fpsRef = useRef<HTMLDivElement>(null) // FPS пишем прямо в DOM, без useState
  const [status, setStatus] = useState('Включаю камеру и загружаю модель…')

  useEffect(() => {
    let cancelled = false
    let stream: MediaStream | null = null
    let landmarker: PoseLandmarker | null = null
    let rafId = 0

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Камера недоступна: нужен HTTPS или localhost')
        }
        const video = videoRef.current!
        const canvas = canvasRef.current!

        // Камера и модель грузятся параллельно
        const [s, { lm, delegate }] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: 'user',
              width: { ideal: 640 },
              height: { ideal: 480 },
              frameRate: { ideal: 30, max: 30 },
            },
            audio: false,
          }),
          createLandmarker(),
        ])
        stream = s
        landmarker = lm

        if (cancelled) {
          s.getTracks().forEach((t) => t.stop())
          lm.close()
          return
        }

        video.srcObject = s
        await waitForFirstFrame(video)
        if (cancelled) return

        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        const ctx = canvas.getContext('2d')!
        const draw = new DrawingUtils(ctx)
        setStatus('')

        let lastVideoTime = -1
        let frames = 0
        let fpsWindowStart = performance.now()

        const loop = () => {
          if (cancelled) return
          // Анализируем кадр, только если камера дала НОВЫЙ кадр
          if (video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime
            const result = landmarker!.detectForVideo(video, performance.now())

            ctx.clearRect(0, 0, canvas.width, canvas.height)
            for (const landmarks of result.landmarks) {
              draw.drawConnectors(landmarks, PoseLandmarker.POSE_CONNECTIONS, {
                color: '#00E676',
                lineWidth: 4,
              })
              draw.drawLandmarks(landmarks, { color: '#FFFFFF', fillColor: '#00E676', radius: 4 })
            }

            // FPS счетчик
            frames++
            const now = performance.now()
            if (now - fpsWindowStart >= 1000) {
              const fps = Math.round((frames * 1000) / (now - fpsWindowStart))
              if (fpsRef.current) fpsRef.current.textContent = `${fps} FPS · ${delegate}`
              frames = 0
              fpsWindowStart = now
            }
          }
          rafId = requestAnimationFrame(loop)
        }
        rafId = requestAnimationFrame(loop)
      } catch (e) {
        if (!cancelled) {
          setStatus(e instanceof Error ? `Ошибка: ${e.name}: ${e.message}` : String(e))
        }
      }
    }

    start()

    return () => {
      cancelled = true
      cancelAnimationFrame(rafId)
      stream?.getTracks().forEach((t) => t.stop())
      landmarker?.close() // освобождаем память 
    }
  }, [])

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
          position: 'absolute', top: 8, left: 8, padding: '2px 8px',
          background: 'rgba(0,0,0,0.6)', color: '#00E676', font: 'bold 16px monospace',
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
