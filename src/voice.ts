import { PHRASES, type Lang } from './phrases.ts'
import { createReviver, createSpeech, numberFiles, playable, type Moment } from './speech.ts'

const VOICED: Lang[] = import.meta.env?.VOICED ?? ['ru'] // языки, для которых есть public/audio, см. vite.config.ts. В тестах сборки нет: ru

export const hasVoice = (lang: Lang) => VOICED.includes(lang)

// Предупреждение о боли запрашиваем первым. Названия упражнений пока не звучат
const FILES = [...new Set([
  'pain',
  ...Array.from({ length: 50 }, (_, i) => numberFiles(i + 1)).filter((f) => f.length === 1).flat(),
  ...Object.keys(PHRASES.ru.say).filter((key) => !key.startsWith('name-')),
])]

// Один на всё приложение: живёт дольше экрана тренировки
let ctx: AudioContext | null = null
let lang: Lang | null = null // null: молчим
let warning = false // ждём, когда загрузится предупреждение о боли
let playing: AudioBufferSourceNode[] = []
let wanted = false // false: заглушили сами, оживлять не надо
const buffers = new Map<string, AudioBuffer>()
let shouldRevive = createReviver()

const loaded = (files: string[]) =>
  playable(files, (file) => buffers.has(`${lang}/${file}`)).map((file) => buffers.get(`${lang}/${file}`)!)

const speech = createSpeech((files) => {
  const found = loaded(files)
  if (ctx?.state !== 'running' || !found.length) return null
  return found.reduce((ms, buffer) => ms + buffer.duration * 1000, 0)
})

export function hush() {
  for (const source of playing) source.stop()
  playing = []
  speech.hush()
}

function play(files: string[] | null) {
  if (!files || !ctx) return
  for (const source of playing) source.stop()
  let at = ctx.currentTime
  playing = loaded(files).map((buffer) => {
    const source = ctx!.createBufferSource()
    source.buffer = buffer
    source.connect(ctx!.destination)
    source.start(at)
    at += buffer.duration
    return source
  })
}

function tryWarn() {
  if (!warning) return
  const files = speech.warn(performance.now())
  if (files) warning = false
  play(files)
}

async function load(path: string) {
  if (buffers.has(path)) return
  try {
    const response = await fetch(`/audio/${path}.mp3`)
    if (!response.ok) return
    buffers.set(path, await ctx!.decodeAudioData(await response.arrayBuffer()))
    tryWarn()
  } catch { /* этой фразы не будет, тренировка идёт молча */ }
}

// Звать прямо в обработчике нажатия, до любого await: иначе iOS не разрешит звук
export function turnVoice(next: Lang | null) {
  hush()
  lang = next && hasVoice(next) ? next : null
  if (!lang) return suspendVoice()
  try {
    // playback: iPhone играет и в беззвучном режиме. Чужая музыка при этом встаёт на паузу.
    // Тип с записью не нужен: микрофон мы не включаем. https://bugs.webkit.org/show_bug.cgi?id=237322#c6
    const { audioSession } = navigator as { audioSession?: { type: string } }
    if (audioSession) audioSession.type = 'playback'
    if (!ctx) {
      ctx = new AudioContext()
      // Звонок на iOS: состояние 'interrupted'. Недосказанное после него не доигрываем
      ctx.onstatechange = () => {
        const { state } = ctx!
        const revive = wanted && shouldRevive(state, performance.now())
        if (state === 'running') return tryWarn()
        hush()
        if (revive) wake()
      }
    }
  } catch {
    return // звука нет
  }
  resumeVoice()
  for (const file of FILES) load(`${lang}/${file}`)
}

const wake = () => ctx?.resume().catch(() => {}) // не разрешили: попробуем на следующем нажатии

// Нажатие или возврат на вкладку: попытки оживить звук считаем заново
export function resumeVoice() {
  if (!lang) return
  wanted = true
  shouldRevive = createReviver()
  wake()
}

export function suspendVoice() {
  wanted = false
  hush()
  ctx?.suspend().catch(() => {})
}

// Пока грузится модель. Не успело начаться до первого кадра: не звучит, начатое договаривает
export function warnAboutPain() {
  warning = true
  tryWarn()
}

export const sayEvent = (...files: string[]) => play(speech.event(files, performance.now()))

export function sayFrame(now: Moment) {
  warning = false
  play(speech.frame(now, performance.now()))
}
