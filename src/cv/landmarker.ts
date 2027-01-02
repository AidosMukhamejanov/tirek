import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'

// Версия WASM должна совпадать с версией пакета в package.json
const MP_VERSION = '1.4.0'
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`
const PARAMS = new URLSearchParams(location.search)
// На тестовом видео lite теряла ногу за предметом в 19% замеров, full в 1%. Сравнить: ?model=lite
export const MODEL = ['lite', 'heavy'].find((m) => m === PARAMS.get('model')) ?? 'full'
const MODEL_URL = `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${MODEL}/float16/latest/pose_landmarker_${MODEL}.task`

export type Delegate = 'CPU' | 'GPU'

// Модуль приезжает вместе с экраном тренировки, а его качают уже на подготовке. Поэтому модель качаем
// прямо здесь, в кэш браузера. Только качаем: готовая модель занимает около 100 МБ, её создаёт тренировка.
// Байты самой модели в библиотеку не передаём: на GPU это лишние 38 МБ памяти
const downloaded = Promise.allSettled(
  [MODEL_URL, `${WASM_URL}/vision_wasm_internal.js`, `${WASM_URL}/vision_wasm_internal.wasm`]
    .map((url) => fetch(url).then((r) => r.arrayBuffer()).then(() => {})), // сами байты не держим: это 24 МБ
)

// Метка живёт, пока GPU запускается. Осталась с прошлого раза: вкладка упала, больше GPU не берём
const GPU_STARTING = 'tirek-gpu-starting'
const CRASH_WINDOW_MS = 10_000
const unmark = () => localStorage.removeItem(GPU_STARTING)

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
  onContextLost: () => void,
  cpuOnly = false,
): Promise<{ landmarker: PoseLandmarker; delegate: Delegate; close: () => void }> {
  await downloaded // иначе библиотека начала бы качать то же самое второй раз. Не вышло: она попробует сама
  const vision = await FilesetResolver.forVisionTasks(WASM_URL)
  // Холст всегда свой: на CPU кадр видео тоже идёт через WebGL, и без него модель молча отдаёт пустоту
  const create = async (delegate: Delegate) => {
    const canvas = document.createElement('canvas')
    const landmarker = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      canvas,
      runningMode: 'VIDEO',
      numPoses: 1,
    })
    const watched = () => {
      let closed = false // событие от закрытой модели опаздывает и не должно трогать новую
      const lost = () => { if (!closed) onContextLost() }
      canvas.addEventListener('webglcontextlost', lost)
      // Отобрали ещё при загрузке: событие уже прошло мимо
      if (canvas.getContext('webgl2')?.isContextLost()) setTimeout(lost)
      const close = () => {
        closed = true
        landmarker.close()
      }
      return { landmarker, delegate, close }
    }
    return { landmarker, watched }
  }

  try {
    if (!cpuOnly && gpuAllowed()) {
      localStorage.setItem(GPU_STARTING, '1')
      // Человек сам свернул или закрыл вкладку: это не падение
      document.addEventListener('visibilitychange', unmark, { once: true })

      const { landmarker, watched } = await create('GPU').catch((e) => {
        unmark() // могла не скачаться модель, GPU тут ни при чём
        throw e
      })
      let works = false
      try { works = seesFigure(landmarker) } catch (e) { console.warn(e) }
      if (works) {
        setTimeout(unmark, CRASH_WINDOW_MS)
        return watched()
      }
      // GPU сломан. Метку оставляем, даже если вкладку свернут: в следующий раз сразу CPU
      document.removeEventListener('visibilitychange', unmark)
      landmarker.close()
    }
  } catch (e) {
    console.warn('GPU не запустился, беру CPU', e)
  }
  const { landmarker, watched } = await create('CPU')
  // Прогрев: иначе первый кадр камеры подвесит уже открытый экран
  try { seesFigure(landmarker) } catch (e) {
    landmarker.close()
    throw e
  }
  return watched()
}
