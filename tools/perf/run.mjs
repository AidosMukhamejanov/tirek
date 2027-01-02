// Замер скорости на компьютере с замедлением процессора. Это НЕ телефон. Как запускать: README.md рядом
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { build, preview } from 'vite'
import { quantile } from './report.mjs'

const HERE = import.meta.dirname
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    label: { type: 'string', default: 'now' }, // имя файла в results/
    scene: { type: 'string', default: 'work' }, // work | rest | memory | cold | profile | size | lose-gpu | lose-exit | lose-loop | lose-hidden | bad-gpu | again | network
    cpu: { type: 'string', default: '1' },
    seconds: { type: 'string' },
    read: { type: 'string', default: '0.9' }, // сколько секунд пациент читает экран подготовки
    query: { type: 'string', default: '' }, // например delegate=gpu
    video: { type: 'string' },
    port: { type: 'string', default: '5391' },
    chrome: { type: 'string', default: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
    cores: { type: 'string' }, // маска ядер Windows, например 255: только быстрые ядра этого ноутбука
    csp: { type: 'string' }, // добавить в страницу такую Content-Security-Policy
    broken: { type: 'string', default: 'blind' }, // сцена bad-gpu: blind не узнаёт человечка, throw бросает ошибку
    limit: { type: 'string', default: '55' }, // секунд до принудительной остановки
    flag: { type: 'string', multiple: true, default: [] }, // лишний ключ Chrome
  },
})
const root = path.resolve(positionals[0] ?? path.join(HERE, '../..'))
const { scene } = opt
const cpu = Number(opt.cpu)
const seconds = Number(opt.seconds ?? { memory: 30, rest: 8 }[scene] ?? 15)
const recordings = path.join(HERE, '../../test-videos')
const video = opt.video ?? path.join(recordings, fs.readdirSync(recordings).find((f) => f.endsWith('.mp4')))
const tmp = path.join(os.tmpdir(), 'tirek-perf') // сборка и профиль Chrome с кэшем модели
const outDir = path.join(tmp, `dist-${opt.port}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const round = (x, n = 1) => Math.round(x * 10 ** n) / 10 ** n

function save(result) {
  const line = { label: opt.label, scene, cpu, query: opt.query, cores: opt.cores, read: opt.read, at: new Date().toISOString(), ...result }
  fs.mkdirSync(path.join(HERE, 'results'), { recursive: true })
  fs.appendFileSync(path.join(HERE, 'results', `${opt.label}.jsonl`), JSON.stringify(line) + '\n')
  console.log(JSON.stringify(line, null, 1))
}

// Запись отдаём только этому компьютеру. no-store: Chrome не оставит её копию в кэше на диске
const serveVideo = (server) => {
  server.middlewares.use('/__perf/video', (req, res) => {
    const size = fs.statSync(video).size
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? 'bytes=0-')
    const start = Number(from), end = to ? Number(to) : size - 1
    res.writeHead(206, { 'content-type': 'video/mp4', 'cache-control': 'no-store', 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 })
    fs.createReadStream(video, { start, end }).on('error', () => res.destroy()).pipe(res)
  })
}
// Подменяем только вход в MediaPipe, чтобы засечь detectForVideo. Код приложения тот же
const hookModel = {
  name: 'perf-hook', enforce: 'pre',
  async resolveId(id, importer) {
    if (id === '@mediapipe/tasks-vision' && !importer?.startsWith('\0perf')) return '\0perf-mediapipe'
    if (id === '@mediapipe/tasks-vision') return this.resolve(id, path.join(root, 'index.html'), { skipSelf: true })
  },
  load(id) {
    if (id === '\0perf-mediapipe') return `import { PoseLandmarker } from '@mediapipe/tasks-vision'\nexport * from '@mediapipe/tasks-vision'\nglobalThis.__perf?.wrap(PoseLandmarker)`
  },
}
const compile = (extra = {}, plugins = []) => build({ root, logLevel: 'error', plugins, build: { outDir, emptyOutDir: true, ...extra } })

// --- Размер первой загрузки: чистая сборка без подмен ---
if (scene === 'size') {
  const { output } = await compile()
  const html = String(output.find((f) => f.fileName === 'index.html').source)
  const files = output.filter((f) => /\.(js|css)$/.test(f.fileName)).map((f) => {
    const body = Buffer.from(f.code ?? f.source)
    return { file: f.fileName, first: html.includes(f.fileName), raw: body.length, gzip: gzipSync(body).length, brotli: brotliCompressSync(body).length }
  })
  const parts = {}
  for (const f of output) for (const [id, m] of Object.entries(f.modules ?? {})) {
    const name = /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(id)?.[1].replace('\\', '/') ?? path.basename(id)
    parts[name] = (parts[name] ?? 0) + m.renderedLength
  }
  save({ files, parts: Object.fromEntries(Object.entries(parts).sort((a, b) => b[1] - a[1]).slice(0, 14)) })
  process.exit()
}

const addCsp = { name: 'perf-csp', transformIndexHtml: () => (opt.csp ? [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: opt.csp }, injectTo: 'head-prepend' }] : []) }
await compile(scene === 'profile' ? { minify: false } : {}, [hookModel, addCsp])
const server = await preview({ root, logLevel: 'error', build: { outDir }, preview: { port: Number(opt.port), strictPort: true, host: '127.0.0.1' }, plugins: [{ name: 'perf-video', configurePreviewServer: serveVideo }] })

// --- Chrome через DevTools ---
const profile = path.join(tmp, 'chrome')
const portFile = path.join(profile, 'DevToolsActivePort')
fs.rmSync(portFile, { force: true })
const chrome = spawn(opt.chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', ...opt.flag, 'about:blank'], { stdio: 'ignore' })
process.on('exit', () => chrome.kill())
process.on('uncaughtException', (e) => { console.error(e); process.exit(1) })

setTimeout(async () => {
  setTimeout(() => { console.error('страница не отвечает', problems, [...requests.values()].slice(-6)); process.exit(1) }, 1500)
  console.error('стенд завис', opt.limit, problems, await js('document.body.innerText + JSON.stringify(__perf.marks)'))
}, Number(opt.limit) * 1000 - performance.now()).unref()

async function until(what, check, ms = 45_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
    const value = await check()
    if (value) return value
  }
  throw new Error(`не дождались: ${what}`)
}
const [port, wsPath] = await until('Chrome', () => { try { const l = fs.readFileSync(portFile, 'utf8').split('\n'); return l.length > 1 && l } catch { return null } })
const ws = new WebSocket(`ws://127.0.0.1:${port.trim()}${wsPath.trim()}`)
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
let id = 0, sessionId, bytes = 0
const waiting = new Map(), problems = [], recording = new Set(), requests = new Map()
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data)
  if (m.id) { const [ok, no] = waiting.get(m.id); waiting.delete(m.id); return m.error ? no(new Error(JSON.stringify(m.error))) : ok(m.result) }
  if (m.method === 'Network.requestWillBeSent' && m.params.request.url.includes('/__perf/')) recording.add(m.params.requestId)
  if (m.method === 'Network.requestWillBeSent') requests.set(m.params.requestId, { url: m.params.request.url.split('?')[0], method: m.params.request.method, sent: (m.params.request.postDataEntries ?? []).reduce((n, e) => n + Buffer.from(e.bytes ?? '', 'base64').length, 0) })
  if (m.method === 'Network.responseReceived') Object.assign(requests.get(m.params.requestId) ?? {}, { status: m.params.response.status })
  if (m.method === 'Network.loadingFailed') Object.assign(requests.get(m.params.requestId) ?? {}, { failed: m.params.blockedReason ?? m.params.errorText })
  if (m.method === 'Network.loadingFinished' && !recording.has(m.params.requestId)) bytes += m.params.encodedDataLength
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push(m.params.entry.text)
  if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
}
const call = (method, params = {}, page = true) => new Promise((ok, no) => { waiting.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params, ...(page && { sessionId }) })) })
const js = async (expression) => {
  const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description)
  return r.result.value
}
const { targetInfos } = await call('Target.getTargets', {}, false)
;({ sessionId } = await call('Target.attachToTarget', { targetId: targetInfos.find((t) => t.type === 'page').targetId, flatten: true }, false))
for (const domain of ['Page', 'Runtime', 'Performance', 'Network', 'Log']) await call(`${domain}.enable`)
await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true })
await call('Emulation.setCPUThrottlingRate', { rate: cpu })
await call('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('tirek.onboarded', '1') } catch {}
window.__perfConfig = ${JSON.stringify({ VIDEO: '/__perf/video', FROM: 16, BROKEN: scene === 'bad-gpu' && opt.broken })}\n${fs.readFileSync(path.join(HERE, 'page.js'), 'utf8')}` })
if (scene === 'cold' || scene === 'again') {
  // Первый приход: кэша нет, модель и WASM идут как по среднему 4G (10 Мбит/с). Запись не замедляем
  await call('Network.clearBrowserCache')
  await call('Network.emulateNetworkConditionsByRule', { offline: false, matchedNetworkConditions: [{ urlPattern: 'https://*:*/*', latency: 60, downloadThroughput: 10e6 / 8, uploadThroughput: 3e6 / 8 }] })
}

const button = (text) => `[...document.querySelectorAll('button')].find((b) => (b.ariaLabel ?? b.textContent.trim()) === '${text}' && getComputedStyle(b).visibility !== 'hidden')`
const system = () => os.cpus().reduce((s, c) => { const all = Object.values(c.times).reduce((a, b) => a + b); return [s[0] + all, s[1] + all - c.times.idle] }, [0, 0])
async function counters() {
  const { metrics } = await call('Performance.getMetrics')
  const { processInfo } = await call('SystemInfo.getProcessInfo', {}, false)
  return { ...Object.fromEntries(metrics.map((m) => [m.name, m.value])), processes: Object.fromEntries(processInfo.map((p) => [p.id, p])), system: system(), wall: performance.now() }
}
const heap = async () => { await call('HeapProfiler.collectGarbage'); return (await call('Runtime.getHeapUsage')).usedSize / 1e6 }

// Окно замера: что произошло за ms миллисекунд
async function measure(ms) {
  const a = await counters()
  await js('__perf.start()')
  await sleep(ms)
  const w = await js('__perf.stop()')
  const b = await counters()
  const wall = (b.wall - a.wall) / 1000
  const cpuOf = (type) => Object.values(b.processes).filter((p) => p.type === type).reduce((s, p) => s + p.cpuTime - (a.processes[p.id]?.cpuTime ?? 0), 0)
  const col = (key) => w.frames.map((f) => f[key]).filter((x) => x !== null)
  const gaps = w.frames.slice(1).map((f, i) => f.at - w.frames[i].at)
  const q = (list, p) => (list.length ? round(quantile(list, p)) : null)
  const spread = (list) => (list.length ? round(quantile(list, 0.95) - quantile(list, 0.05)) : null)
  return {
    analysed: w.frames.length, presented: w.presented,
    repeated: w.frames.length - new Set(w.frames.map((f) => f.stamp)).size, // тот же кадр камеры второй раз
    fps: q(gaps.map((g) => 1000 / g), 0.5), fpsP5: q(gaps.map((g) => 1000 / g), 0.05),
    detect: q(col('detect'), 0.5), detectP95: q(col('detect'), 0.95),
    frame: q(col('total'), 0.5), frameP95: q(col('total'), 0.95),
    rest: q(w.frames.map((f) => f.total - f.detect), 0.5), draw: round(quantile(col('draw'), 0.5) || 0, 2),
    lag: q(col('lag'), 0.5), lagP95: q(col('lag'), 0.95),
    callJitter: spread(col('called')), presentJitter: spread(col('presented')), // разброс часов кадра, мс (p95 − p5)
    longPerSec: round(w.long.length / wall), longMax: round(Math.max(0, ...w.long), 0),
    emptyPerSec: round(w.empty.length / wall), emptyMsPerSec: round(w.empty.reduce((s, x) => s + x, 0) / wall, 2),
    mainBusyPct: round(((b.TaskDuration - a.TaskDuration) / wall) * 100), scriptPct: round(((b.ScriptDuration - a.ScriptDuration) / wall) * 100),
    layoutsPerSec: round((b.LayoutCount - a.LayoutCount) / wall), stylesPerSec: round((b.RecalcStyleCount - a.RecalcStyleCount) / wall),
    rendererCpuPct: round((cpuOf('renderer') / wall) * 100), gpuCpuPct: round((cpuOf('GPU') / wall) * 100),
    wasmMb: round(w.wasm / 1e6), machineBusyPct: round(((b.system[1] - a.system[1]) / (b.system[0] - a.system[0])) * 100),
  }
}

// Windows сам переносит рендерер между быстрыми и медленными ядрами, и цифры прыгают вдвое.
// Закрепляем строго свой процесс: его номер сообщил наш же браузер. Чужие Chrome не трогаем
function pin(pid) {
  if (opt.cores) execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${Number(pid)}).ProcessorAffinity = ${Number(opt.cores)}`])
}

// Счёт на экране: «3 из 50»
const counted = () => js("Number(/(\\d+) из 50/.exec(document.body.innerText)?.[1] ?? -1)")

const reps = scene === 'rest' ? 'reps=1&sets=2&rest=60' : 'reps=50'
const opened = Date.now()
await call('Page.navigate', { url: `http://127.0.0.1:${opt.port}/?exercise=squat&side=right&lang=ru&${reps}&${opt.query}` })
await until('кнопка «Начать»', () => js(`!!${button('Начать')}`).catch(() => false))
const result = { startScreenMs: Date.now() - opened, bytesBeforeStart: bytes }
const { processInfo: mine } = await call('SystemInfo.getProcessInfo', {}, false)
mine.filter((p) => p.type === 'renderer').forEach((p) => pin(p.id))
await sleep(Number(opt.read) * 1000) // меньше 0.7 нельзя: приложение глушит касания
await js(`(__perf.clicked = performance.now(), ${button('Начать')}.click())`)
await until('первый скелет', () => js(`'first-drawn' in __perf.marks`)).catch(async (e) => { throw new Error(`${e.message}; на экране: ${await js('document.body.innerText')}; ${problems.join('\n')}`) })
result.marks = await js(`Object.fromEntries(Object.entries(__perf.marks).map(([k, v]) => [k, Math.round(v - __perf.clicked)]))`)
await sleep(300)
result.bytesAfterStart = bytes - result.bytesBeforeStart

if (scene === 'again') {
  // «Повторить» перезагружает страницу. Сколько придётся скачать второй раз
  const before = bytes
  await call('Page.reload')
  await sleep(1500)
  await until('кнопка «Начать» снова', () => js(`!!${button('Начать')}`).catch(() => false))
  await sleep(1500)
  await js(`${button('Начать')}.click()`)
  await until('первый скелет снова', () => js(`'first-drawn' in __perf.marks`))
  result.bytesAgain = bytes - before
} else if (scene === 'lose-gpu') {
  // Система отобрала видеокарту посреди подхода: счёт должен продолжиться на процессоре
  const seek = (s) => js(`new Promise((r) => { __perf.source.onseeked = r; __perf.source.currentTime = ${s} })`)
  await until('тренировка', () => js(`!!${button('Пауза')}`), 25_000)
  await seek(17.5)
  await until('первый повтор', async () => (await counted()) === 1, 15_000)
  await js('__perf.lost = performance.now(), __perf.after = 0, __perf.gl.getExtension("WEBGL_lose_context").loseContext()')
  await until('скелет после потери', () => js('__perf.after > 0'), 25_000)
  result.backMs = await js('Math.round(__perf.after - __perf.lost)')
  result.repsKept = await counted()
  await seek(17.5)
  await until('второй повтор', async () => (await counted()) === 2, 15_000)
  result.repsNext = await counted()
  result.models = await js('__perf.models')
  await js(`${button('Пауза')}.click()`)
  await until('«Завершить»', () => js(`!!${button('Завершить')}`))
  await sleep(900)
  await js(`${button('Завершить')}.click()`)
  await sleep(2500)
  result.modelsAfterExit = await js('__perf.models')
} else if (scene === 'lose-loop') {
  // Видеокарту отбирают у каждой новой модели: после третьей замены приложение должно сдаться, а не грузить без конца
  await until('тренировка', () => js(`!!${button('Пауза')}`), 25_000)
  await until('ошибка на экране', () => js(`(() => {
    if (document.body.innerText.includes('Видеокарта отключилась')) return true
    if (__perf.total > (__perf.seen ?? 0) + 3) { __perf.seen = __perf.total; __perf.gl.getExtension('WEBGL_lose_context').loseContext() }
  })()`), 25_000)
  await sleep(2500)
  result.models = await js('__perf.models')
} else if (scene === 'lose-hidden') {
  // Телефон заблокировали, видеокарту отобрали: новая модель создаётся только после возвращения
  const hide = (on) => js(`(Object.defineProperty(document, 'hidden', { value: ${on}, configurable: true }), Object.defineProperty(document, 'visibilityState', { value: '${on ? 'hidden' : 'visible'}', configurable: true }), document.dispatchEvent(new Event('visibilitychange')))`)
  await until('тренировка', () => js(`!!${button('Пауза')}`), 25_000)
  await hide(true)
  await js('__perf.gl.getExtension("WEBGL_lose_context").loseContext()')
  await sleep(2500)
  result.modelsHidden = await js('__perf.models')
  await js('(__perf.lost = performance.now(), __perf.after = 0)')
  await hide(false)
  await until('скелет после возвращения', () => js('__perf.after > 0'), 25_000)
  result.backMs = await js('Math.round(__perf.after - __perf.lost)')
  result.models = await js('__perf.models')
} else if (scene === 'bad-gpu') {
  // GPU сломан. Вкладку свернули, метка должна остаться: иначе сломанный GPU пробуется каждый раз
  await js("document.dispatchEvent(new Event('visibilitychange'))")
  result.mark = await js("localStorage.getItem('tirek-gpu-starting')")
  result.models = await js('__perf.models')
  await js("localStorage.removeItem('tirek-gpu-starting')")
} else if (scene === 'lose-exit') {
  // Гонка: видеокарта пропала, и в ту же миллисекунду ушли с экрана. Открытых моделей остаться не должно
  await until('тренировка', () => js(`!!${button('Пауза')}`), 25_000)
  await js(`${button('Пауза')}.click()`)
  await until('«Завершить»', () => js(`!!${button('Завершить')}`))
  await sleep(900)
  await js(`(__perf.gl.getExtension("WEBGL_lose_context").loseContext(), setTimeout(() => ${button('Завершить')}.click(), 30))`)
  await sleep(5000)
  result.modelsAfterExit = await js('__perf.models')
} else if (scene === 'network') {
  // Обычная тренировка подольше: куда ходит приложение
  await sleep(seconds * 1000)
  result.analysed = await js('__perf.total')
  result.reps = await counted()
  await js(`${button('Пауза')}.click()`)
  await until('«Завершить»', () => js(`!!${button('Завершить')}`))
  await sleep(900)
  await js(`${button('Завершить')}.click()`)
  await sleep(3000)
} else if (scene !== 'cold') {
  await until('тренировка после калибровки', () => js(`!!${button('Пауза')}`), 25_000).catch(async (e) => { throw new Error(`${e.message}; на экране: ${await js('document.body.innerText')}; ${problems.join('\n')}`) })
  const seek = (s) => js(`new Promise((r) => { __perf.source.onseeked = r; __perf.source.currentTime = ${s} })`)
  if (scene === 'rest') {
    await seek(17.5) // отсюда в записи приседание
    await until('отдых', () => js(`!!${button('Начать сейчас')}`))
    await sleep(1000)
    result.rest = await measure(seconds * 1000)
  } else {
    await seek(22) // окно замера всегда на одном и том же куске записи
    await sleep(1000)
    if (scene === 'memory') result.heapFromMb = round(await heap(), 2)
    if (scene === 'profile') { await call('Profiler.enable'); await call('Profiler.setSamplingInterval', { interval: 200 }); await call('Profiler.start') }
    result.work = await measure(seconds * 1000)
    if (scene === 'memory') { result.heapToMb = round(await heap(), 2); result.heapPerMinuteMb = round(((result.heapToMb - result.heapFromMb) * 60) / seconds, 2) }
    if (scene === 'profile') result.profile = whereTimeGoes((await call('Profiler.stop')).profile, result.work.analysed)
    if (scene === 'work') {
      await js(`${button('Пауза')}.click()`)
      await sleep(1000)
      result.pause = await measure(5000)
    }
  }
  result.video = await js(`(() => { const v = document.querySelector('video'); return v.videoWidth + 'x' + v.videoHeight })()`)
}
result.gpu = await js(`(() => { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl?.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'нет WebGL' })()`)
if (scene === 'network') result.requests = [...requests.values()].filter((r) => !r.url.includes('/__perf/') && !r.url.startsWith('data:'))
if (problems.length) result.problems = problems
save(result)
await call('Browser.close', {}, false).catch(() => {})
await server.close()
process.exit()

// Собственное время функций по файлам проекта. Сборка без сжатия пишет имя файла перед его кодом
function whereTimeGoes({ nodes, samples, timeDeltas }, frames) {
  const regions = {}
  for (const name of fs.readdirSync(path.join(outDir, 'assets')).filter((f) => f.endsWith('.js'))) {
    let current = 'сборка'
    regions[name] = fs.readFileSync(path.join(outDir, 'assets', name), 'utf8').split('\n').map((line) => (current = /^\/\/ (\S+\.[cm]?[jt]sx?)$/.exec(line)?.[1] ?? current))
  }
  const byId = new Map(nodes.map((n) => [n.id, n])), parent = new Map()
  for (const n of nodes) for (const c of n.children ?? []) parent.set(c, n.id)
  const label = (nodeId) => {
    const { callFrame: f } = byId.get(nodeId)
    if (f.functionName.startsWith('(')) return f.functionName
    if (f.url.startsWith('wasm') || f.functionName.startsWith('wasm-')) return 'модель: WASM'
    if (!f.url) { // встроенная функция браузера: имя и кто позвал
      let up = parent.get(nodeId)
      while (up && !byId.get(up).callFrame.url) up = parent.get(up)
      return `${up ? label(up).split(' → ')[0] : '?'} → ${f.functionName}`
    }
    const file = path.basename(new URL(f.url).pathname)
    return regions[file]?.[f.lineNumber]?.replace(/^.*node_modules\//, '') ?? file
  }
  const ms = {}
  samples.forEach((s, i) => { const l = label(s); ms[l] = (ms[l] ?? 0) + timeDeltas[i] / 1000 })
  return Object.fromEntries(Object.entries(ms).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => [k, round(v / frames, 3)])) // мс на один анализ
}
