import { useEffect, useRef, useState } from 'react'
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import { isFacingCamera } from './cv/angle'
import { createSkeletonPainter } from './cv/drawPose'
import { createKneeTracker } from './cv/kneeTracker'

// Версия WASM должна совпадать с версией пакета в package.json
const MP_VERSION = '1.4.0'
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`
const DETECT_INTERVAL_MS = 1000 / 30
// full точнее и меньше дрожит, чем lite, но тяжелее. Сравнить: ?model=lite в адресе
const MODEL = new URLSearchParams(location.search).get('model') === 'lite' ? 'lite' : 'full'
const MODEL_URL = `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${MODEL}/float16/latest/pose_landmarker_${MODEL}.task`

// вариант с CPU не роняет вкладку и грузится быстрее чем GPU
const DELEGATE = 'CPU' as const

// Создаём «анатома»
async function createLandmarker(): Promise<PoseLandmarker> {
  const vision = await FilesetResolver.forVisionTasks(WASM_URL)
  return PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: DELEGATE },
    runningMode: 'VIDEO',
    numPoses: 1,
  })
}

// Ждём, пока у видео появится первый кадр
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
  const angleRef = useRef<HTMLDivElement>(null) // угол в колене, тоже без useState
  const hintRef = useRef<HTMLDivElement>(null)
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
        const [s, lm] = await Promise.all([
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

        // Размер «плёнки» в пикселях = размер кадра камеры
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        const ctx = canvas.getContext('2d')!
        const drawSkeleton = createSkeletonPainter(ctx)
        setStatus('')

        const trackKnee = createKneeTracker()
        let lastVideoTime = -1
        let lastDetectAt = 0
        let frames = 0
        let fpsWindowStart = performance.now()

        const loop = () => {
          if (cancelled) return
          const now = performance.now()
          if (video.currentTime !== lastVideoTime && now - lastDetectAt >= DETECT_INTERVAL_MS - 2) {
            lastVideoTime = video.currentTime
            lastDetectAt = now
            const result = landmarker!.detectForVideo(video, now)

            ctx.clearRect(0, 0, canvas.width, canvas.height)
            const pose = result.landmarks[0]
            if (pose) drawSkeleton(pose)

            // Угол в колене
            const angle = trackKnee(pose, canvas.width, canvas.height, now)
            if (angleRef.current) {
              angleRef.current.textContent = angle === null ? 'Ногу не видно' : `${Math.round(angle)}°`
            }

            if (hintRef.current) {
              const facing = pose && isFacingCamera(pose, canvas.width, canvas.height)
              hintRef.current.textContent = facing ? 'Встань боком: так угол точнее' : ''
            }

            // FPS 
            frames++
            if (now - fpsWindowStart >= 1000) {
              const fps = Math.round((frames * 1000) / (now - fpsWindowStart))
              if (fpsRef.current) fpsRef.current.textContent = `${fps} FPS · ${MODEL}`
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
      landmarker?.close() // освобождаем память WASM/GPU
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
          position: 'absolute', top: 72, right: 8, padding: '0 8px',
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
