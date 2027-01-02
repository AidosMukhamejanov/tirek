import { createStopwatch } from './stopwatch.ts'

// Ключ фразы: текст для пациента лежит в словаре
export type CameraError =
  | 'camera-off'
  | 'camera-denied'
  | 'camera-missing'
  | 'camera-busy'
  | 'camera-no-picture'
  | 'camera-failed' // всё остальное, подробность в консоли

// Все числа наши
const PLAY_MS = 3000 // столько терпим вставшую картинку до video.play()
const STALL_MS = 6000 // потом говорим пациенту
const REOPEN_MS = 10_000 // и открываем камеру заново. Столько же ждём первый кадр
const PAUSE_MS = 500 // пауза после неудачи, каждая следующая вдвое длиннее
const MAX_PAUSE_MS = 30_000
const LIVED_MS = 5000 // картинка шла столько: прошлые попытки забываем
const AWAY_MS = 1000 // такого перерыва между вызовами на экране нет: вкладку скрывали

// Сколько раз открываем подряд. lost: камеры нет. silent: трек жив, но кадров нет.
// silent мало нарочно: заглушённый трек iOS оживляет сама, а новый запрос через минуту
// без камеры снова спросит разрешение, и пациенту придётся подойти
const TRIES = { start: { lost: 4, silent: 2 }, work: { lost: 20, silent: 3 } }

export type CameraState = 'opening' | 'live' | 'lost'

// Что делать с камерой. Без браузера: проверяется тестами. Звать на каждом requestAnimationFrame,
// в скрытой вкладке он стоит, поэтому там камеру никто не просит
//
// камера                      | ответ
// открывается                 | wait
// идут кадры                  | wait
// нет кадров 3 с / 10 с       | play / open
// трек завершён, не открылась | open сразу, потом через 0,5, 1, 2 … 30 с
// попытки кончились           | give-up. Вернулись на вкладку: считаем заново
export function createRescue() {
  let silentFor = createStopwatch()
  const flowingFor = createStopwatch()
  let started = false // первый кадр уже был
  let played = false
  let tries = 0
  let retryAt = 0
  let lastFresh = 0
  let lastTime = 0

  return {
    // Список камер изменился: если уже сдались, ещё одна попытка
    hint() {
      tries = Math.min(tries, TRIES.work.lost - 1)
    },
    next(state: CameraState, fresh: boolean, time: number): 'wait' | 'play' | 'open' | 'give-up' {
      if (time - lastTime > AWAY_MS) tries = retryAt = 0
      lastTime = time
      if (fresh) {
        started = true
        lastFresh = time
      }
      const silent = silentFor(state === 'live' && !fresh, time)
      const flowing = flowingFor(started && time - lastFresh < AWAY_MS, time)
      if (fresh && flowing >= LIVED_MS) tries = 0
      if (silent < PLAY_MS) played = false
      const pause = () => {
        retryAt = time + Math.min(PAUSE_MS * 2 ** (tries - 1), MAX_PAUSE_MS)
      }
      if (state === 'opening') {
        pause() // считаем от ответа, а не от запроса
        return 'wait'
      }
      const lost = state === 'lost'
      if (lost ? time >= retryAt : silent >= REOPEN_MS) {
        if (tries >= TRIES[started ? 'work' : 'start'][lost ? 'lost' : 'silent']) return 'give-up'
        tries++
        pause()
        silentFor = createStopwatch() // у новой камеры своё время на первый кадр
        return 'open'
      }
      if (silent < PLAY_MS || played) return 'wait'
      played = true
      return 'play'
    },
  }
}

const VIDEO = { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 } }

function request(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) return Promise.reject(new Error('камере нужен HTTPS или localhost'))
  return navigator.mediaDevices.getUserMedia({ video: VIDEO, audio: false }).catch((e) => {
    // Обязательное у нас только max: 30. Не умеет: берём, что есть
    if (e?.name !== 'OverconstrainedError') throw e
    return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
  })
}

// Имена ошибок задаёт стандарт getUserMedia
const ERRORS: Record<string, CameraError> = {
  NotAllowedError: 'camera-denied',
  NotFoundError: 'camera-missing',
  NotReadableError: 'camera-busy', // и ещё не освободилась после прошлого раза
  AbortError: 'camera-busy',
}

// Держит камеру открытой, пока не позвали close(): открывает, следит за кадрами, оживляет
export function createCamera(video: HTMLVideoElement, onFail: (reason: CameraError) => void) {
  const rescue = createRescue()
  const stuckFor = createStopwatch()
  let stream: MediaStream | null = null
  let opening = false
  let closed = false
  let started = false
  let stalled = false
  let reason: CameraError = 'camera-off'
  let shownFrames = 0 // счётчик браузера. 0: он кадры не считает
  let lastFrames = 0
  let lastVideoTime = -1
  let frameId = 0

  // currentTime у камеры в Safari это часы, они идут и без кадров. Поэтому кадры считает сам браузер
  const countFrame = () => {
    shownFrames++
    frameId = video.requestVideoFrameCallback(countFrame)
  }
  const forgetFrames = () => {
    if (frameId) video.cancelVideoFrameCallback(frameId)
    frameId = shownFrames = 0
  }

  const stop = () => {
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
  }
  const fail = (why: CameraError) => {
    close()
    onFail(why)
  }

  async function open() {
    stop() // старую отпускаем до запроса: Android отдаёт камеру одному
    opening = true
    reason = 'camera-off'
    try {
      const next = await request()
      if (closed) return next.getTracks().forEach((t) => t.stop()) // с экрана уже ушли
      stream = next
      video.srcObject = next
      forgetFrames()
      if ('requestVideoFrameCallback' in video) frameId = video.requestVideoFrameCallback(countFrame)
      video.play().catch(() => {}) // не вышло: повторим через PLAY_MS
      reason = 'camera-no-picture'
    } catch (e) {
      if (closed) return
      const name = (e as Error | null)?.name ?? ''
      reason = ERRORS[name] ?? 'camera-failed'
      if (reason === 'camera-failed') console.error(e)
      // Отказали: больше не спрашиваем. Посреди тренировки остальное может пройти само, на старте только занятая камера
      if (reason === 'camera-denied' || (!started && reason !== 'camera-busy')) fail(reason)
    } finally {
      opening = false
    }
  }

  navigator.mediaDevices?.addEventListener?.('devicechange', rescue.hint)

  function close() {
    if (closed) return
    closed = true
    navigator.mediaDevices?.removeEventListener?.('devicechange', rescue.hint)
    forgetFrames()
    stop()
    video.srcObject = null
  }

  return {
    close,
    // Каждый requestAnimationFrame. picture: на экране живой кадр, его можно анализировать.
    // frame: метка кадра, у нового другая. Одинаковая: этот кадр уже разобран
    watch(time: number): { picture: boolean; frame: number; stalled: boolean } {
      if (closed) return { picture: false, frame: 0, stalled }
      const track = stream?.getVideoTracks()[0]
      const live = track?.readyState === 'live'
      // iOS при звонке или перегреве глушит камеру без события ended
      const picture = live && !track.muted && !video.paused && video.readyState >= 2 && video.videoWidth > 0
      const moved = shownFrames ? shownFrames !== lastFrames : video.currentTime !== lastVideoTime
      const fresh = picture && moved
      lastFrames = shownFrames
      lastVideoTime = video.currentTime
      started ||= fresh

      const step = rescue.next(opening ? 'opening' : live ? 'live' : 'lost', fresh, time)
      if (step === 'open') open()
      if (step === 'play') video.play().catch(() => {})
      if (step === 'give-up' && !started) fail(reason)

      // Гаснет только от нового кадра, а не от возврата на вкладку
      const stuck = stuckFor(!fresh, time)
      stalled = stalled ? !fresh : started && stuck >= STALL_MS
      return { picture, frame: shownFrames || video.currentTime, stalled }
    },
  }
}
