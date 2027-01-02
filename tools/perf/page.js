// Работает внутри страницы до кода приложения: подменяет камеру записью и засекает время. В саму сборку не попадает
{
  const P = (window.__perf = { on: false, frames: [], empty: [], long: [], marks: {}, wasm: null, presented: 0, source: null })
  const mark = (name) => (P.marks[name] ??= performance.now())
  const { VIDEO, FROM } = window.__perfConfig
  P.broken = window.__perfConfig.BROKEN
  let frame = null // замер кадра, который считается прямо сейчас
  let shown = null // последний кадр, показанный в <video> приложения

  // Камера: запись играет в отдельном <video>, приложение получает её поток
  navigator.mediaDevices.getUserMedia = async () => {
    mark('camera-asked')
    const video = (P.source = document.createElement('video'))
    Object.assign(video, { src: VIDEO, muted: true, loop: true, playsInline: true })
    await new Promise((ok, no) => { video.onloadeddata = ok; video.onerror = () => no(new Error('запись не играет')) })
    video.currentTime = FROM
    await video.play()
    mark('camera-ready')
    return new MediaStream(video.captureStream().getVideoTracks())
  }

  // Какой кадр камеры сейчас на экране: от него считаем задержку скелета
  const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject')
  const rvfc = HTMLVideoElement.prototype.requestVideoFrameCallback
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
    ...src,
    set(stream) {
      src.set.call(this, stream)
      const next = (_, meta) => { shown = P.shown = meta; P.first ??= meta.presentedFrames; P.presented = meta.presentedFrames - P.first; rvfc.call(this, next) }
      if (stream) rvfc.call(this, next)
    },
  })

  // Любой цикл кадров: и requestAnimationFrame, и requestVideoFrameCallback
  const timed = (original) => function (callback) {
    return original.call(this, (...args) => {
      const start = performance.now()
      frame = null
      try { callback(...args) } finally {
        const end = performance.now()
        if (frame) {
          mark('first-drawn')
          if (P.on) P.frames.push({ at: frame.start, detect: frame.detect, total: end - start, draw: frame.clear ? end - frame.clear : 0, lag: frame.shown ? end - frame.shown.presentationTime : null, stamp: frame.stamp, called: frame.start - frame.stamp / 1000, presented: frame.shown ? frame.shown.presentationTime - frame.stamp / 1000 : null })
        } else if (P.on) P.empty.push(end - start)
        frame = null
      }
    })
  }
  window.requestAnimationFrame = timed(window.requestAnimationFrame)
  HTMLVideoElement.prototype.requestVideoFrameCallback = timed(rvfc)

  // Рисунок начинается с очистки холста и длится до конца кадра
  const clear = CanvasRenderingContext2D.prototype.clearRect
  CanvasRenderingContext2D.prototype.clearRect = function (...args) {
    if (frame) frame.clear ??= performance.now()
    return clear.apply(this, args)
  }

  // Метка времени кадра, который сейчас лежит в <video>. Две одинаковые: модель разобрала один кадр дважды
  const stampOf = (P.stampOf = (video) => { const f = new VideoFrame(video), t = f.timestamp; f.close(); return t })

  // Модель: сюда её приводит плагин из run.mjs
  P.models = { created: 0, closed: 0 }
  P.total = 0
  for (const { prototype } of [HTMLCanvasElement, OffscreenCanvas]) {
    const getContext = prototype.getContext
    prototype.getContext = function (...args) {
      const context = getContext.apply(this, args)
      if (args[0] === 'webgl2') P.gl = context // холст последней модели
      return context
    }
  }
  P.wrap = (PoseLandmarker) => {
    const create = PoseLandmarker.createFromOptions, close = PoseLandmarker.prototype.close
    PoseLandmarker.createFromOptions = async function (...args) {
      const model = await create.apply(this, args)
      P.models.created++
      return model
    }
    PoseLandmarker.prototype.close = function () {
      P.models.closed++
      return close.call(this)
    }
    const detect = PoseLandmarker.prototype.detectForVideo
    PoseLandmarker.prototype.detectForVideo = function (image, ...rest) {
      const camera = image instanceof HTMLVideoElement
      mark(camera ? 'first-detect' : 'warm-up')
      const stamp = camera && P.on ? stampOf(image) : null
      const start = performance.now()
      // Сцена bad-gpu: первая модель (GPU) не узнаёт человечка или бросает ошибку
      if (P.broken && P.models.created === 1) { if (P.broken === 'throw') throw new Error('сломанный GPU'); return { landmarks: [] } }
      const result = detect.call(this, image, ...rest)
      if (camera) { P.total++; if (P.lost && result.landmarks[0]) P.after ||= performance.now() }
      if (camera) frame = { start, detect: performance.now() - start, shown, stamp }
      return result
    }
  }

  for (const name of ['instantiate', 'instantiateStreaming']) {
    const original = WebAssembly[name]
    WebAssembly[name] = async (source, imports) => {
      const result = await original(source, imports)
      const all = [...Object.values((result.instance ?? result).exports ?? {}), ...Object.values(imports ?? {}).flatMap(Object.values)]
      P.wasm = all.find((x) => x instanceof WebAssembly.Memory) ?? P.wasm
      mark('wasm-ready')
      return result
    }
  }
  new PerformanceObserver((list) => { if (P.on) P.long.push(...list.getEntries().map((e) => e.duration)) }).observe({ entryTypes: ['longtask'] })
  P.start = () => { Object.assign(P, { on: true, frames: [], empty: [], long: [], presented: 0, first: shown?.presentedFrames }) }
  P.stop = () => { P.on = false; return { frames: P.frames, empty: P.empty, long: P.long, presented: P.presented, wasm: P.wasm?.buffer.byteLength ?? 0 } }
}
