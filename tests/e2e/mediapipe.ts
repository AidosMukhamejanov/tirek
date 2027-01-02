// Подставная модель вместо @mediapipe/tasks-vision. Человек нарисован формулой (tests/person.ts), живых точек здесь нет.
// Сам landmarker.ts при этом настоящий: скачивание, выбор GPU, проверка на человечке, переход на CPU
import { person } from '../person.ts'

const T = (globalThis as any).__t

// k: 0 исходное положение, 1 чуть дальше цели
function pose() {
  const { id, look, k } = T.who
  if (id === 'none') return undefined
  if (id === 'arm-raise') {
    const points = person({ look: 'front' })
    const [i, sign] = look === 'left' ? [0, 1] : [1, -1]
    const a = ((10 + 80 * k) * Math.PI) / 180
    for (const [joint, length] of [[13, 60], [15, 115]]) {
      points[joint + i].x = points[11 + i].x + (sign * length * Math.sin(a)) / 480
      points[joint + i].y = points[11 + i].y + (length * Math.cos(a)) / 640
    }
    return points
  }
  const bend = 95 * k * (look === 'left' ? -1 : 1)
  if (id === 'squat') return person({ look, thigh: [bend * 0.55, bend * 0.55], knee: [bend, bend] })
  return person({ look, knee: look === 'left' ? [bend, 0] : [0, bend] })
}

// Нарисованный человечек, на котором landmarker.ts проверяет видеокарту
const FIGURE = { 11: [150, 74], 12: [108, 74], 23: [139, 130], 24: [117, 130], 25: [143, 177], 26: [114, 177], 27: [143, 217], 28: [112, 217] } as Record<number, number[]>
const figure = () => Array.from({ length: 33 }, (_, i) => ({ x: (FIGURE[i]?.[0] ?? 0) / 256, y: (FIGURE[i]?.[1] ?? 0) / 256, z: 0, visibility: 1 }))

export const FilesetResolver = { forVisionTasks: async (url: string) => url }

export class PoseLandmarker {
  delegate: string
  constructor(delegate: string) {
    this.delegate = delegate
    T.models.push({ delegate, open: true })
    T.model = this
  }
  static async createFromOptions(_: unknown, { baseOptions, canvas }: any) {
    const response = await fetch(baseOptions.modelAssetPath) // настоящая тоже качает сама
    if (!response.ok) throw new Error(`модель: ${response.status}`)
    const model = new PoseLandmarker(baseOptions.delegate)
    if (canvas) T.gpuCanvas = canvas
    return model
  }
  detectForVideo(image: any) {
    if (!(image instanceof HTMLVideoElement)) return { landmarks: [T.badGpu && this.delegate === 'GPU' ? [] : figure()].filter((p) => p.length) }
    if (this !== T.model) T.errors.push('кадр отдан закрытой модели')
    if (!image.videoWidth) throw new Error('ROI width and height must be > 0')
    if (T.broken === this.delegate || T.broken === 'all') throw new Error('модель сломалась')
    T.detects.push(performance.now())
    const seen = pose()
    return { landmarks: seen ? [seen] : [] }
  }
  close() {
    const own = T.models.findLast((m: any) => m.open && m.delegate === this.delegate)
    if (!own) T.errors.push('модель закрыта дважды')
    else own.open = false
    if (T.model === this) T.model = null
  }
}
