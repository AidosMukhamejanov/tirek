import { useEffect, useRef, useState, type RefObject } from 'react'
import { FilesetResolver, PoseLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision'
import { createStabilizer } from './stabilizer.ts'

// Версия WASM должна совпадать с версией пакета в package.json
const MP_VERSION = '1.4.0'
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`
// Не чаще ~30 анализов в секунду. Запас 1/4 кадра, чтобы неровный таймер не пропускал кадры
const MIN_DETECT_GAP_MS = (1000 / 30) * 0.75
const PARAMS = new URLSearchParams(location.search)
// На тестовом видео lite теряла ногу за предметом в 19% замеров, full в 1%. Сравнить: ?model=lite
export const MODEL = ['lite', 'heavy'].find((m) => m === PARAMS.get('model')) ?? 'full'
// ?raw=1 выключает защиту скелета, чтобы сравнить до и после
const STABILIZE = PARAMS.get('raw') !== '1'
const MODEL_URL = `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${MODEL}/float16/latest/pose_landmarker_${MODEL}.task`

// GPU роняет вкладку Safari на iPhone. Только для проверки на Android: ?delegate=gpu
export const DELEGATE = PARAMS.get('delegate') === 'gpu' ? 'GPU' : 'CPU'

// Всё, что экран получает на каждом проанализированном кадре
export type PoseFrame = {
  pose: NormalizedLandmark[] | undefined // undefined: человека нет
  width: number // размер кадра камеры в пикселях
  height: number
  time: number
  stats: { fps: number; ms: number } | null // обновляется раз в секунду
}

async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('камере нужен HTTPS или localhost')
  }
  return navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: 'user',
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 30, max: 30 },
    },
    audio: false,
  })
}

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

// Что показать пациенту. Имена ошибок задаёт стандарт getUserMedia
function explain(e: unknown): string {
  const { name = '', message = String(e) } = e instanceof Error ? e : {}
  if (name === 'NotAllowedError') {
    return 'Нет доступа к камере. Откройте настройки сайта рядом с адресом страницы, разрешите камеру и нажмите «Повторить».'
  }
  if (name === 'NotFoundError') return 'Камера не найдена.'
  if (name === 'NotReadableError') {
    return 'Камера занята. Закройте другие приложения с камерой и нажмите «Повторить».'
  }
  return `Не получилось запустить. Проверьте интернет и нажмите «Повторить». (${message})`
}

// Камера + модель + цикл. Экран получает готовые кадры и только рисует
export function usePose(
  videoRef: RefObject<HTMLVideoElement | null>,
  onFrame: (frame: PoseFrame) => void,
): { ready: boolean; error: string } {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  // Храним свежий onFrame, не перезапуская камеру
  const onFrameRef = useRef(onFrame)
  useEffect(() => {
    onFrameRef.current = onFrame
  })

  useEffect(() => {
    let cancelled = false
    let rafId = 0

    // Камера и модель грузятся параллельно
    const camera = openCamera()
    const model = createLandmarker()

    // Освобождаем то, что успело открыться, даже если второе упало
    let released = false
    const release = () => {
      if (released) return
      released = true
      cancelAnimationFrame(rafId)
      camera.then((s) => s.getTracks().forEach((t) => t.stop()), () => {})
      model.then((lm) => lm.close(), () => {}) // память WASM/GPU
    }

    async function start() {
      try {
        const [stream, landmarker] = await Promise.all([camera, model])
        if (cancelled) return

        const video = videoRef.current!
        video.srcObject = stream
        await waitForFirstFrame(video)
        if (cancelled) return
        // Камеру отобрали посреди работы: звонок, другое приложение, снятое разрешение
        stream.getVideoTracks()[0].onended = () => {
          release()
          setError('Камера отключилась. Нажмите «Повторить».')
        }
        setReady(true)

        const stabilize = createStabilizer()
        let lastVideoTime = -1
        let lastDetectAt = 0
        let frames = 0
        let detectMsSum = 0 // сколько всего думала модель за окно
        let fpsWindowStart = performance.now()
        let stats: PoseFrame['stats'] = null

        const loop = () => {
          if (cancelled) return
          const now = performance.now()
          if (video.currentTime !== lastVideoTime && now - lastDetectAt >= MIN_DETECT_GAP_MS) {
            lastVideoTime = video.currentTime
            lastDetectAt = now
            const result = landmarker.detectForVideo(video, now)
            detectMsSum += performance.now() - now

            // FPS и среднее время модели на кадр
            frames++
            if (now - fpsWindowStart >= 1000) {
              stats = {
                fps: Math.round((frames * 1000) / (now - fpsWindowStart)),
                ms: Math.round(detectMsSum / frames),
              }
              frames = 0
              detectMsSum = 0
              fpsWindowStart = now
            }

            const { videoWidth: width, videoHeight: height } = video
            const raw = result.landmarks[0]
            onFrameRef.current({
              pose: STABILIZE ? stabilize(raw, width, height, now) : raw,
              width,
              height,
              time: now,
              stats,
            })
          }
          rafId = requestAnimationFrame(loop)
        }
        rafId = requestAnimationFrame(loop)
      } catch (e) {
        release()
        if (!cancelled) setError(explain(e))
      }
    }

    start()

    return () => {
      cancelled = true
      release()
    }
  }, [videoRef])

  return { ready, error }
}
