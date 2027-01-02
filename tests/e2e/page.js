// Выполняется в странице до кода приложения: поддельная камера, часы, память, журнал звука.
// __cfg приходит из browser.mjs
{
  const cfg = window.__cfg
  const T = (window.__t = {
    who: { id: cfg.who ?? 'squat', look: cfg.look ?? 'right', k: 0 },
    models: [], model: null, detects: [], errors: [], broken: cfg.broken ?? '', badGpu: cfg.badGpu ?? false,
    asked: [], tracks: [], answers: cfg.camera ?? [], always: null, frozen: false,
    sounds: [], wakes: [], skew: cfg.skew ?? 0,
  })


  // Приложение глушит нажатия после смены экрана (freshScreen.ts). Стенд ждёт конца защиты, а не наугад
  const guards = new Set()
  T.guarded = () => guards.size > 0
  const [add, remove] = [window.addEventListener, window.removeEventListener]
  const isGuard = (type, options) => type === 'click' && options === true
  window.addEventListener = function (type, f, options) {
    if (isGuard(type, options)) guards.add(f)
    return add.call(this, type, f, options)
  }
  window.removeEventListener = function (type, f, options) {
    if (isGuard(type, options)) guards.delete(f)
    return remove.call(this, type, f, options)
  }

  // --- Память ---
  if (cfg.closed) Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('закрыта', 'SecurityError') } })
  else if (!sessionStorage.getItem('e2e')) {
    sessionStorage.setItem('e2e', '1')
    for (const [key, value] of Object.entries(cfg.storage)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))
  }
  T.full = false // полная память: место кончилось
  const setItem = Storage.prototype.setItem
  Storage.prototype.setItem = function (key, value) {
    if (T.full && this !== sessionStorage) throw new DOMException('полна', 'QuotaExceededError')
    return setItem.call(this, key, value)
  }

  // --- Часы телефона. Кадры идут по performance.now(), их не трогаем ---
  const Clock = Date
  window.Date = class extends Clock {
    constructor(...args) {
      if (args.length) super(...args)
      else super(Clock.now() + T.skew)
    }
    static now() { return Clock.now() + T.skew }
  }

  // --- Скрытая вкладка: requestAnimationFrame стоит ---
  const raf = window.requestAnimationFrame.bind(window)
  let hidden = false
  const held = []
  window.requestAnimationFrame = (f) => (hidden ? (held.push(f), -1) : raf((t) => (hidden ? held.push(f) : f(t))))
  T.show = (visible) => {
    hidden = !visible
    Object.defineProperty(document, 'visibilityState', { value: visible ? 'visible' : 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    if (visible) held.splice(0).forEach((f) => raf(f))
  }

  // --- Камера. answers: чем ответить на следующие запросы, always: на все остальные ---
  // Часы видео в Safari идут и без кадров
  if (cfg.ios) Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { get() { return this.srcObject && !this.paused ? performance.now() / 1000 : 0 }, set() {} })
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    T.asked.push(constraints)
    const answer = T.answers.shift() ?? T.always ?? 'ok'
    if (answer === 'wait') await new Promise((done) => { T.give = done })
    else if (answer !== 'ok') throw new DOMException(answer, answer)
    const canvas = (T.canvas = document.createElement('canvas'))
    canvas.width = 120 // мелкий кадр: на стенде много страниц сразу, а точки тела всё равно в долях кадра
    canvas.height = 160
    const g = canvas.getContext('2d')
    const stream = canvas.captureStream(20)
    const [track] = stream.getVideoTracks()
    let muted = false
    Object.defineProperty(track, 'muted', { get: () => muted })
    track.setMuted = (value) => {
      muted = value
      track.dispatchEvent(new Event(value ? 'mute' : 'unmute'))
    }
    track.end = () => { // завершила система, а не приложение
      track.stop()
      track.dispatchEvent(new Event('ended'))
    }
    T.tracks.push(track)
    T.frozen = false
    const timer = setInterval(() => {
      if (track.readyState === 'ended') return clearInterval(timer)
      if (T.frozen || muted) return
      g.fillStyle = '#5d6f73'
      g.fillRect(0, 0, canvas.width, canvas.height)
      g.fillStyle = '#fff'
      g.fillText(performance.now(), 5, 100)
    }, 50)
    return stream
  }
  T.live = () => T.tracks.filter((t) => t.readyState === 'live').length
  T.open = () => T.models.filter((m) => m.open).length

  // --- Экран не гаснет ---
  Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => {
    if (T.noWake) throw new DOMException('энергосбережение', 'NotAllowedError')
    const lock = { released: false, release: async () => { lock.released = true } }
    T.wakes.push(lock)
    return lock
  } } })

  // --- Журнал звука: что, когда началось и чем кончилось. shown: счёт на экране сразу после ---
  const names = new WeakMap()
  const load = window.fetch.bind(window)
  window.fetch = async (url, options) => {
    if (cfg.silent && String(url).includes('/audio/')) throw new TypeError('нет сети')
    const response = await load(url, options)
    if (String(url).includes('/audio/')) {
      const read = response.arrayBuffer.bind(response)
      response.arrayBuffer = async () => {
        const bytes = await read()
        names.set(bytes, String(url).split('/').pop().replace('.mp3', ''))
        return bytes
      }
    }
    return response
  }
  const decode = AudioContext.prototype.decodeAudioData
  AudioContext.prototype.decodeAudioData = async function (bytes) {
    const name = names.get(bytes)
    const buffer = await decode.call(this, bytes)
    names.set(buffer, name)
    return buffer
  }
  window.AudioContext = class extends AudioContext {
    constructor(...args) {
      super(...args)
      T.audio = this
      let state = null // null: настоящее состояние
      Object.defineProperty(this, 'state', { get: () => state ?? Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state').get.call(this) })
      const resume = this.resume.bind(this)
      this.resume = async () => {
        T.resumed = (T.resumed ?? 0) + 1
        if (T.callOn) return // звонок ещё идёт
        const was = state
        state = null
        await resume()
        if (was) this.dispatchEvent(new Event('statechange'))
      }
      // Звонок на iOS: состояние interrupted, которого Chrome не знает
      T.interrupt = () => {
        state = 'interrupted'
        T.callOn = true
        this.dispatchEvent(new Event('statechange'))
      }
    }
  }
  const { start } = AudioBufferSourceNode.prototype
  const { stop } = AudioScheduledSourceNode.prototype
  const spoken = new WeakMap()
  AudioBufferSourceNode.prototype.start = function (at) {
    const from = performance.now() + Math.max(0, at - this.context.currentTime) * 1000
    const sound = { name: names.get(this.buffer), from, to: from + this.buffer.duration * 1000 }
    spoken.set(this, sound)
    T.sounds.push(sound)
    setTimeout(() => { sound.shown = shown() }, 60)
    return start.call(this, at)
  }
  AudioBufferSourceNode.prototype.stop = function () {
    const sound = spoken.get(this)
    if (sound) sound.to = Math.min(sound.to, Math.max(performance.now(), sound.from))
    return stop.call(this)
  }

  // Плавное движение туда и обратно, ms на весь повтор
  const move = (ms, peak) => new Promise((done) => {
    const began = performance.now()
    const timer = setInterval(() => {
      const part = Math.min(1, (performance.now() - began) / ms)
      T.who.k = part === 1 ? 0 : peak * Math.sin(Math.PI * part)
      if (part < 1) return
      clearInterval(timer)
      setTimeout(done, 350)
    }, 16)
  })
  // Кадров не было дольше 0,5 с: приложение бросает повтор, так и задумано. Если стенд сам подвис, делаем движение ещё раз
  const shown = () => document.querySelector('.live .ui-ring .ui-num')?.textContent
  T.rep = async (ms = 1400, peak = 1) => {
    for (let tries = 0; tries < 3; tries++) {
      const [was, from] = [shown(), T.detects.length]
      await move(ms, peak)
      const seen = [...T.detects.slice(Math.max(0, from - 1)), performance.now()]
      if (T.detects.length === from || !seen.some((t, i) => i && t - seen[i - 1] > 450) || shown() !== was) return
    }
  }
}
