import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'

// Версия WASM должна совпадать с версией пакета в package.json
const MP_VERSION = '1.4.0'
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`
const PARAMS = new URLSearchParams(location.search)
// На тестовом видео lite теряла ногу за предметом в 19% замеров, full в 1%. Сравнить: ?model=lite
export const MODEL = ['lite', 'heavy'].find((m) => m === PARAMS.get('model')) ?? 'full'
const MODEL_URL = `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${MODEL}/float16/latest/pose_landmarker_${MODEL}.task`

export type Delegate = 'CPU' | 'GPU'

// Метка живёт, пока GPU запускается. Осталась с прошлого раза: вкладка упала, больше GPU не берём
const GPU_STARTING = 'tirek-gpu-starting'
const CRASH_WINDOW_MS = 10_000

// Только Android: на iPhone GPU роняет вкладку Safari. Вручную: ?delegate=gpu или ?delegate=cpu
function gpuAllowed(): boolean {
  const forced = PARAMS.get('delegate')
  if (forced) return forced === 'gpu'
  return /Android/.test(navigator.userAgent) && !localStorage.getItem(GPU_STARTING)
}

// Суставы нарисованного человечка: плечи, бёдра, колени, лодыжки
const FIGURE_JOINTS: [index: number, x: number, y: number][] = [
  [11, 150, 74], [12, 108, 74], [23, 139, 130], [24, 117, 130],
  [25, 143, 177], [26, 114, 177], [27, 143, 217], [28, 112, 217],
]
const FIGURE_SIZE = 256
const MAX_MISS = 20 // в пикселях рисунка

function drawFigure(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = FIGURE_SIZE
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ddd'
  ctx.fillRect(0, 0, FIGURE_SIZE, FIGURE_SIZE)
  ctx.lineCap = 'round'

  const line = (color: string, width: number, ...points: [number, number][]) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    points.forEach(([x, y]) => ctx.lineTo(x, y))
    ctx.stroke()
  }
  const oval = (color: string, y: number, rx: number, ry: number) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(128, y, rx, ry, 0, 0, 2 * Math.PI)
    ctx.fill()
  }
  const [skin, hair, shirt, jeans, shoes] = ['#c98f6b', '#321', '#a33', '#346', '#222']

  line(jeans, 15, [118, 130], [114, 175], [112, 222])
  line(jeans, 15, [138, 130], [142, 175], [144, 222])
  line(shoes, 10, [111, 226], [104, 230])
  line(shoes, 10, [145, 226], [152, 230])
  line(skin, 9, [106, 74], [92, 104], [86, 132])
  line(skin, 9, [150, 74], [164, 104], [170, 132])
  line(shirt, 26, [117, 78], [119, 122])
  line(shirt, 26, [139, 78], [137, 122])
  line(skin, 10, [128, 66], [128, 54])
  oval(skin, 42, 13, 17)
  oval(hair, 32, 14, 9)
  ctx.fillRect(121, 40, 4, 3) // глаза и рот
  ctx.fillRect(131, 40, 4, 3)
  ctx.fillRect(124, 51, 8, 2)
  return canvas
}

// Сломанный GPU не падает, а молча отдаёт пустоту или чушь. Поэтому сверяем с известным ответом.
// Заодно GPU готовит шейдеры, и первый кадр камеры не подвисает
function seesFigure(landmarker: PoseLandmarker): boolean {
  const pose = landmarker.detectForVideo(drawFigure(), performance.now()).landmarks[0]
  return !!pose && FIGURE_JOINTS.every(([i, x, y]) =>
    Math.hypot(pose[i].x * FIGURE_SIZE - x, pose[i].y * FIGURE_SIZE - y) < MAX_MISS,
  )
}

// Создаём «анатома»: на GPU, если телефон его тянет, иначе на CPU
export async function createLandmarker(
  onGpuLost: () => void,
): Promise<{ landmarker: PoseLandmarker; delegate: Delegate }> {
  const vision = await FilesetResolver.forVisionTasks(WASM_URL)
  const create = (delegate: Delegate, canvas?: HTMLCanvasElement) =>
    PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      canvas,
      runningMode: 'VIDEO',
      numPoses: 1,
    })

  try {
    if (gpuAllowed()) {
      const unmark = () => localStorage.removeItem(GPU_STARTING)
      localStorage.setItem(GPU_STARTING, '1')
      // Человек сам свернул или закрыл вкладку: это не падение
      document.addEventListener('visibilitychange', unmark, { once: true })

      const canvas = document.createElement('canvas')
      const landmarker = await create('GPU', canvas).catch((e) => {
        unmark() // могла не скачаться модель, GPU тут ни при чём
        throw e
      })
      if (seesFigure(landmarker)) {
        setTimeout(unmark, CRASH_WINDOW_MS)
        canvas.addEventListener('webglcontextlost', onGpuLost)
        return { landmarker, delegate: 'GPU' }
      }
      landmarker.close() // метку оставляем: в следующий раз сразу CPU
    }
  } catch (e) {
    console.warn('GPU не запустился, беру CPU', e)
  }
  return { landmarker: await create('CPU'), delegate: 'CPU' }
}
