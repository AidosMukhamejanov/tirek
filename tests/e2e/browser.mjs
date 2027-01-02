// Сквозной стенд: собранное приложение в headless Chrome на этом компьютере. Это НЕ телефон.
// Модель и камера подставные, всё остальное настоящее. Каждая страница в своём чистом профиле
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { build, preview } from 'vite'

const HERE = import.meta.dirname
export const root = process.env.E2E_ROOT ?? path.join(HERE, '../..') // другая копия проекта, например снимок «до»
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
export const PHONES = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
}

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(what, check, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) {
    const value = await check()
    if (value) return value
  }
  throw new Error(`не дождались: ${typeof what === 'string' ? what : await what()}`)
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tirek-e2e-'))
const outDir = path.join(temp, 'dist')
const fakeModel = { name: 'e2e-model', enforce: 'pre', resolveId: (id) => (id === '@mediapipe/tasks-vision' ? path.join(HERE, 'mediapipe.ts') : null) }
const servers = []
async function serve(from, to) {
  await build({ root: from, logLevel: 'error', plugins: [fakeModel], build: { outDir: to, emptyOutDir: true } })
  const server = await preview({ root: from, logLevel: 'error', build: { outDir: to }, preview: { port: 0, host: '127.0.0.1' } })
  servers.push(server)
  return `http://127.0.0.1:${server.httpServer.address().port}`
}
export const voiced = fs.existsSync(path.join(root, 'public/audio/ru')) // в чистой копии из git голоса нет
const home = await serve(root, outDir)
// Та же сборка, но как из git: без public/audio. Собираем, только если попросили
let mute
const muteHome = () => (mute ??= (async () => {
  const copy = path.join(temp, 'mute')
  for (const name of ['src', 'public', 'index.html', 'package.json', 'vite.config.ts', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json']) {
    fs.cpSync(path.join(root, name), path.join(copy, name), { recursive: true, filter: (file) => path.basename(file) !== 'audio' })
  }
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(copy, 'node_modules'), 'junction')
  const cwd = process.cwd()
  process.chdir(copy) // vite.config.ts ищет голос от текущей папки
  try { return await serve(copy, path.join(temp, 'mute-dist')) } finally { process.chdir(cwd) }
})())

// Управляем через канал, а не через порт: упал или остановлен стенд, закрылся и Chrome.
// Без видеокарты: иначе страницы ждут друг друга в общей очереди GPU, и кадры встают на полсекунды
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${path.join(temp, 'chrome')}`, '--no-first-run', '--mute-audio', '--hide-scrollbars', '--disable-gpu',
  '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
const [, , , toChrome, fromChrome] = chrome.stdio
toChrome.on('error', () => {}) // Chrome уже закрылся

let lastId = 0
const waiting = new Map()
const listeners = new Map() // sessionId → обработчик событий страницы
let rest = ''
fromChrome.setEncoding('utf8').on('data', (chunk) => {
  const parts = (rest + chunk).split('\0')
  rest = parts.pop()
  for (const part of parts) receive(JSON.parse(part))
})
function receive(m) {
  if (!m.id) return listeners.get(m.sessionId)?.(m.method, m.params)
  const [ok, no] = waiting.get(m.id)
  waiting.delete(m.id)
  if (m.error) no(new Error(`${m.error.message} ${m.error.data ?? ''}`))
  else ok(m.result)
}
const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
  waiting.set(++lastId, [ok, no])
  toChrome.write(`${JSON.stringify({ id: lastId, method, params, sessionId })}\0`)
})

export async function closeBrowser() {
  const gone = new Promise((done) => { chrome.once('exit', done) })
  await send('Browser.close').catch(() => {})
  await gone
  for (const server of servers) await server.close()
  if (mute) fs.unlinkSync(path.join(temp, 'mute/node_modules')) // сначала ссылка, а не то, на что она указывает
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}

const PAGE = fs.readFileSync(path.join(HERE, 'page.js'), 'utf8')

// options: width, height, phone, storage, who, look, camera, closed, silent, noVoice (сборка без public/audio), network(url) → 'ok' | 'fail', reducedMotion, timezone
export async function openPage(search = '', options = {}) {
  const { width = 375, height = 660, phone, storage = {}, network = () => 'ok', reducedMotion, timezone, onboarded = true, noVoice, ...cfg } = options
  const origin = noVoice ? await muteHome() : home
  const { browserContextId } = await send('Target.createBrowserContext')
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const call = (method, params) => send(method, params, sessionId)
  const problems = [] // исключения, ошибки консоли и CSP
  const requests = []
  listeners.set(sessionId, (method, p) => {
    if (method === 'Runtime.exceptionThrown') problems.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text)
    if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(p.type)) problems.push(p.args.map((a) => a.value ?? a.description).join(' '))
    if (method === 'Log.entryAdded' && p.entry.level === 'error') problems.push(`${p.entry.text} ${p.entry.url ?? ''}`)
    if (method === 'Fetch.requestPaused') {
      const { url } = p.request
      requests.push(url)
      const own = url.startsWith(origin)
      if (network(url) === 'fail') call('Fetch.failRequest', { requestId: p.requestId, errorReason: 'InternetDisconnected' }).catch(() => {})
      else if (own) call('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {})
      else call('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'access-control-allow-origin', value: '*' }], body: '' }).catch(() => {})
    }
  })
  for (const domain of ['Page', 'Runtime', 'Log', 'Accessibility']) await call(`${domain}.enable`)
  await call('Fetch.enable', { patterns: [{ urlPattern: 'http*' }] })
  await call('Emulation.setFocusEmulationEnabled', { enabled: true })
  if (phone) await call('Emulation.setUserAgentOverride', { userAgent: PHONES[phone] })
  if (timezone) await call('Emulation.setTimezoneOverride', { timezoneId: timezone })
  if (reducedMotion) await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  const known = onboarded ? { 'tirek.onboarded': '1', ...storage } : storage
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `window.__cfg = ${JSON.stringify({ ...cfg, ios: phone === 'iphone', storage: known })}\n${PAGE}` })

  const js = async (expression, userGesture = false) => {
    const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const text = () => js(`document.body.innerText.replace(/\\s+/g, ' ').trim()`)
  // Кнопка, ссылка или строка по доступному имени: точное, иначе начало. Диалог закрывает всё под собой
  const find = (name) => `(() => {
    const root = document.querySelector('dialog[open]') ?? document
    const all = [...root.querySelectorAll('button, a, [role=switch], select, input, textarea')].filter((e) => e.checkVisibility({ visibilityProperty: true }))
    const nameOf = (e) => (e.ariaLabel ?? (e.labels?.[0] ?? e).innerText ?? '').replace(/\\s+/g, ' ').trim()
    return all.find((e) => nameOf(e) === ${JSON.stringify(name)}) ?? all.find((e) => nameOf(e).startsWith(${JSON.stringify(name)}))
  })()`
  const mouse = (type, x, y, clickCount) => call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount, buttons: type === 'mousePressed' ? 1 : 0 })

  const page = {
    call, js, text, problems, requests, sleep,
    size: (w, h) => call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true }),
    async open(query = '') {
      await call('Page.navigate', { url: `${origin}/${query}` })
      await page.ready()
    },
    async reload() {
      await call('Page.reload')
      await sleep(300)
      await page.ready()
    },
    ready: () => until('первый экран', () => js(`!!document.querySelector('h1')`).catch(() => false), 20_000),
    sees: (what, ms) => until(async () => `«${what}». На экране: ${(await text()).slice(0, 400)}`, async () => (await text()).includes(what), ms),
    waitFor: (expression, ms) => until(async () => `${expression}. На экране: ${(await text()).slice(0, 300)}`, () => js(expression), ms),
    has: (name) => js(`!!${find(name)}`),
    // Настоящее нажатие мышью в середину. Бросает ошибку, если кнопку что-то закрывает. times: двойное и тройное.
    // low: куда по высоте кнопки. hurry: не ждать, пока кончится защита от двойного нажатия
    async tap(name, { hurry = false, times = 1, gap = 90, low = 0.5 } = {}) {
      await until(async () => `кнопка «${name}». На экране: ${(await text()).slice(0, 400)}`, () => js(`!!${find(name)}`))
      await sleep(60)
      if (!hurry) await until('защита от двойного нажатия кончилась', () => js('!__t.guarded()'))
      const at = await js(`(() => {
        const e = ${find(name)}
        if (!e) return null
        e.scrollIntoView({ block: 'center' })
        const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height * ${low}
        const top = document.elementFromPoint(x, y)
        return { x, y, covered: e.contains(top) || top?.closest('label')?.control === e ? '' : top?.outerHTML.slice(0, 120) ?? 'за краем экрана' }
      })()`)
      if (!at) throw new Error(`кнопка «${name}» пропала до нажатия`)
      if (at.covered) throw new Error(`кнопку «${name}» закрывает ${at.covered}`)
      // Ответа не ждём: на занятой машине тройное нажатие растянулось бы дольше защиты в 700 мс
      const sent = []
      for (let i = 0; i < times; i++) {
        if (i) await sleep(gap)
        sent.push(mouse('mousePressed', at.x, at.y, 1), mouse('mouseReleased', at.x, at.y, 1))
      }
      await Promise.all(sent)
    },
    async type(name, value) {
      await js(`(${find(name)}).focus()`)
      await call('Input.insertText', { text: value })
    },
    async key(key, code = key) {
      const named = { Escape: 27, Tab: 9, Enter: 13 }[key]
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: named, ...(key === 'Enter' && { text: '\r' }) })
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: named })
    },
    // «Назад» браузера
    async back() {
      await js('history.back()')
      await sleep(250)
    },
    stored: () => js(`JSON.parse(localStorage.getItem('tirek.sessions') ?? '[]')`),
    // Калибровка от входа до «0 из N». Пауза: счётчик должен увидеть исходное положение, человек тоже начинает не в тот же миг
    async workout(goal, ms = 20_000) {
      await page.sees(`0 из ${goal}`, ms)
      await sleep(400)
    },
    async rep(times = 1, ms) {
      for (let i = 0; i < times; i++) await js(`__t.rep(${ms ?? 1400})`)
    },
    sounds: () => js(`__t.sounds.map((s) => ({ ...s }))`),
    async close() {
      listeners.delete(sessionId)
      await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
    },
  }
  await page.size(width, height)
  await page.open(search)
  return page
}
