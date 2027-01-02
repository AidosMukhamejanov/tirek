import { useEffect, useRef, useState, type RefObject } from 'react'
import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { createCamera, type CameraError } from './camera.ts'
import { createLandmarker, type Delegate } from './landmarker.ts'
import { createStabilizer } from './stabilizer.ts'

// Не чаще ~30 анализов в секунду. Запас 1/4 кадра, чтобы неровный таймер не пропускал кадры
const MIN_DETECT_GAP_MS = (1000 / 30) * 0.75
// Видеокарту отбирают снова и снова, каждый раз быстрее чем через минуту: после третьего раза сдаёмся
const MAX_LOSSES = 3 // наше
const LOSS_WINDOW_MS = 60_000 // наше
// ?raw=1 выключает защиту скелета, чтобы сравнить до и после
const STABILIZE = new URLSearchParams(location.search).get('raw') !== '1'

// Ключ фразы: текст для пациента лежит в словаре
export type PoseError = CameraError | 'gpu-off' | 'analysis-stopped'

// Всё, что экран получает на каждом проанализированном кадре
export type PoseFrame = {
  pose: NormalizedLandmark[] | undefined // undefined: человека нет или idle
  width: number // размер кадра камеры в пикселях
  height: number
  time: number
  stats: { fps: number; ms: number; delegate: Delegate } | null // обновляется раз в секунду, null: ещё не считали или idle
}

// Камера + модель + цикл. Экран получает готовые кадры и только рисует
export function usePose(
  videoRef: RefObject<HTMLVideoElement | null>,
  onFrame: (frame: PoseFrame) => void,
  idle = false, // пауза или отдых: камера живёт, модель не греет телефон
): { ready: boolean; error: PoseError | ''; stalled: boolean } {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<PoseError | ''>('')
  const [stalled, setStalled] = useState(false) // камера молчит, но может ожить сама

  // Храним свежие onFrame и idle, не перезапуская камеру
  const onFrameRef = useRef(onFrame)
  const idleRef = useRef(idle)
  useEffect(() => {
    onFrameRef.current = onFrame
    idleRef.current = idle
  })

  useEffect(() => {
    let rafId = 0
    const video = videoRef.current!

    // Камера и модель грузятся параллельно
    const camera = createCamera(video, (reason) => fail(reason))
    let model: Awaited<ReturnType<typeof createLandmarker>> | null = null
    const load = (cpuOnly: boolean) =>
      createLandmarker(toCpu, cpuOnly).then((m) => {
        if (released) m.close()
        else model = m
      }).catch((e) => {
        console.error(e)
        fail(cpuOnly ? 'gpu-off' : 'camera-failed')
      })
    // Память WASM/GPU. Сломанная модель может бросить ошибку и здесь: закрывать уже нечего
    const closeModel = () => {
      try { model?.close() } catch (e) { console.warn(e) }
      model = null
    }
    // Система отобрала видеокарту: та же тренировка на новой CPU-модели, счёт цел
    let losses = 0
    let lostAt = -Infinity
    const toCpu = () => {
      if (released || !model) return
      const now = performance.now()
      losses = now - lostAt < LOSS_WINDOW_MS ? losses + 1 : 1
      lostAt = now
      if (losses > MAX_LOSSES) return fail('gpu-off')
      closeModel()
      shot = '' // защита скелета и FPS с нуля
      onFrameRef.current({ pose: undefined, width: video.videoWidth, height: video.videoHeight, time: now, stats: null }) // старый скелет не висит, пока грузится новая
      // Телефон заблокирован: у новой модели видеокарту отберут снова, ждём возвращения
      if (!document.hidden) return void load(true)
      document.addEventListener('visibilitychange', () => { if (!released) load(true) }, { once: true })
    }

    // Освобождаем то, что успело открыться, даже если второе упало
    let released = false
    const release = () => {
      if (released) return
      released = true
      cancelAnimationFrame(rafId)
      camera.close()
      closeModel() // не догрузилась: закроет load
    }

    // Поломка посреди работы. После release() сюда приходят и штатные события закрытия
    const fail = (reason: PoseError) => {
      if (released) return
      release()
      setError(reason)
    }

    let stabilize = createStabilizer()
    let shot = '' // какая камера и какой размер кадра
    let isReady = false
    let shown = false // что сейчас в stalled
    let lastFrame = -1
    let lastDetectAt = 0
    let frames = 0
    let detectMsSum = 0 // сколько всего думала модель за окно
    let fpsWindowStart = performance.now()
    let stats: PoseFrame['stats'] = null

    const loop = () => {
      if (released) return
      const now = performance.now()
      const { picture, frame, stalled } = camera.watch(now)
      if (released) return // камера сдалась
      if (picture && model && !isReady) {
        isReady = true
        setReady(true)
      }
      if (isReady && stalled !== shown) {
        shown = stalled
        setStalled(shown)
      }
      if (picture && model && frame !== lastFrame && now - lastDetectAt >= MIN_DETECT_GAP_MS) {
        lastFrame = frame
        lastDetectAt = now
        const { videoWidth: width, videoHeight: height } = video
        let pose: NormalizedLandmark[] | undefined
        // После перерыва, поворота экрана и новой камеры всё с нуля: старый скелет и простой в FPS не попадут
        const next = `${(video.srcObject as MediaStream).id} ${width}x${height}`
        if (idleRef.current || next !== shot) {
          shot = next
          stabilize = createStabilizer()
          stats = null
          frames = 0
          detectMsSum = 0
          fpsWindowStart = now
        }
        if (!idleRef.current) {
          try {
            pose = model.landmarker.detectForVideo(video, now).landmarks[0]
          } catch (e) {
            console.error(e)
            if (model.delegate !== 'GPU') return fail('analysis-stopped')
            toCpu() // событие webglcontextlost приходит позже этой ошибки
            rafId = requestAnimationFrame(loop)
            return
          }
          detectMsSum += performance.now() - now
          if (STABILIZE) pose = stabilize(pose, width, height, now)

          // FPS и среднее время модели на кадр
          frames++
          if (now - fpsWindowStart >= 1000) {
            stats = {
              fps: Math.round((frames * 1000) / (now - fpsWindowStart)),
              ms: Math.round(detectMsSum / frames),
              delegate: model.delegate,
            }
            frames = 0
            detectMsSum = 0
            fpsWindowStart = now
          }
        }

        onFrameRef.current({
          pose,
          width,
          height,
          time: now,
          stats,
        })
      }
      rafId = requestAnimationFrame(loop)
    }
    load(false)
    rafId = requestAnimationFrame(loop)

    return release
  }, [videoRef])

  return { ready, error, stalled }
}
