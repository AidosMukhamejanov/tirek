import { useEffect, useRef, useState, type RefObject } from 'react'
import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { createLandmarker, type Delegate } from './landmarker.ts'
import { createStabilizer } from './stabilizer.ts'
import { createStopwatch } from './stopwatch.ts'

// Не чаще ~30 анализов в секунду. Запас 1/4 кадра, чтобы неровный таймер не пропускал кадры
const MIN_DETECT_GAP_MS = (1000 / 30) * 0.75
// Наше. Столько ждём первый кадр и столько терпим вставшую камеру до попытки оживить и ещё раз до stalled
const FIRST_FRAME_MS = 10_000
const STALL_MS = 3000
const CAMERA_OFF = 'Камера отключилась. Нажмите «Повторить».'
// ?raw=1 выключает защиту скелета, чтобы сравнить до и после
const STABILIZE = new URLSearchParams(location.search).get('raw') !== '1'

// Всё, что экран получает на каждом проанализированном кадре
export type PoseFrame = {
  pose: NormalizedLandmark[] | undefined // undefined: человека нет
  width: number // размер кадра камеры в пикселях
  height: number
  time: number
  stats: { fps: number; ms: number; delegate: Delegate } | null // обновляется раз в секунду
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
): { ready: boolean; error: string; stalled: boolean } {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [stalled, setStalled] = useState(false) // камера молчит, но может ожить сама

  // Храним свежий onFrame, не перезапуская камеру
  const onFrameRef = useRef(onFrame)
  useEffect(() => {
    onFrameRef.current = onFrame
  })

  useEffect(() => {
    let rafId = 0

    // Камера и модель грузятся параллельно
    const camera = openCamera()
    const model = createLandmarker(() => fail('Видеокарта отключилась. Нажмите «Повторить».'))

    // Освобождаем то, что успело открыться, даже если второе упало
    let released = false
    const release = () => {
      if (released) return
      released = true
      cancelAnimationFrame(rafId)
      camera.then((s) => s.getTracks().forEach((t) => t.stop()), () => {})
      model.then(({ landmarker }) => landmarker.close(), () => {}) // память WASM/GPU
    }

    // Поломка посреди работы. После release() сюда приходят и штатные события закрытия
    const fail = (message: string) => {
      if (released) return
      release()
      setError(message)
    }

    // Камеру могут отобрать, пока грузится модель: звонок, другое приложение, снятое разрешение
    camera.then((s) => { s.getVideoTracks()[0].onended = () => fail(CAMERA_OFF) }, () => {})

    // Ждём, пока у видео появится первый кадр. Не дождались: fail, и дальше start не идёт
    const waitForFirstFrame = (video: HTMLVideoElement) =>
      new Promise<void>((resolve) => {
        const waited = createStopwatch()
        const tick = () => {
          if (released) return
          if (video.readyState >= 2) return resolve() // HAVE_CURRENT_DATA
          if (waited(true, performance.now()) >= FIRST_FRAME_MS) {
            return fail('Камера не показывает картинку. Нажмите «Повторить».')
          }
          rafId = requestAnimationFrame(tick)
        }
        tick()
      })

    async function start() {
      try {
        const [stream, { landmarker, delegate }] = await Promise.all([camera, model])
        if (released) return

        const track = stream.getVideoTracks()[0]
        if (track.readyState === 'ended') return fail(CAMERA_OFF)
        const video = videoRef.current!
        video.srcObject = stream
        await waitForFirstFrame(video)
        if (released) return
        setReady(true)

        const stabilize = createStabilizer()
        const stuckFor = createStopwatch()
        let revived = false
        let shown = false // что сейчас в stalled
        let lastVideoTime = -1
        let lastDetectAt = 0
        let frames = 0
        let detectMsSum = 0 // сколько всего думала модель за окно
        let fpsWindowStart = performance.now()
        let stats: PoseFrame['stats'] = null

        const loop = () => {
          if (released) return
          const now = performance.now()
          // iOS при звонке или перегреве глушит камеру без события ended. Ничего не закрываем: она может ожить
          const silent = track.muted || video.paused
          const still = silent || video.currentTime === lastVideoTime
          const stall = stuckFor(still, now)
          if (stall < STALL_MS) revived = false
          else if (!revived) {
            revived = true
            video.play().catch(() => {}) // не вышло: через STALL_MS скажем экрану
          }
          // Гаснет только от нового кадра, а не от возврата на вкладку
          if (shown ? !still : stall >= 2 * STALL_MS) {
            shown = !shown
            setStalled(shown)
          }
          if (!silent && video.currentTime !== lastVideoTime && now - lastDetectAt >= MIN_DETECT_GAP_MS) {
            lastVideoTime = video.currentTime
            lastDetectAt = now
            let raw: NormalizedLandmark[] | undefined
            try {
              raw = landmarker.detectForVideo(video, now).landmarks[0]
            } catch (e) {
              console.error(e)
              return fail('Анализ видео остановился. Нажмите «Повторить».')
            }
            detectMsSum += performance.now() - now

            // FPS и среднее время модели на кадр
            frames++
            if (now - fpsWindowStart >= 1000) {
              stats = {
                fps: Math.round((frames * 1000) / (now - fpsWindowStart)),
                ms: Math.round(detectMsSum / frames),
                delegate,
              }
              frames = 0
              detectMsSum = 0
              fpsWindowStart = now
            }

            const { videoWidth: width, videoHeight: height } = video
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
        fail(explain(e))
      }
    }

    start()

    return release
  }, [videoRef])

  return { ready, error, stalled }
}
