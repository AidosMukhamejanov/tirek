// Headless Chrome через DevTools Protocol, без библиотек: рендер графики и снимки экранов
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'

export async function openChrome(flags = []) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tirek-art-'))
  const child = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--allow-file-access-from-files', ...flags, 'about:blank'], { stdio: 'ignore' })
  const portFile = path.join(profile, 'DevToolsActivePort')
  for (let i = 0; !(fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').includes('\n')); i++) {
    if (i > 100) { child.kill(); throw new Error('Chrome не открылся') }
    await new Promise((r) => setTimeout(r, 100))
  }
  const [port] = fs.readFileSync(portFile, 'utf8').split('\n')
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  const waits = new Map(), listeners = new Map()
  let id = 0
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (!m.id) return listeners.get(m.method)?.(m.params)
    const { ok, no } = waits.get(m.id)
    waits.delete(m.id)
    if (m.error) no(new Error(m.error.message)); else ok(m.result)
  }
  const send = (method, params = {}) => new Promise((ok, no) => { waits.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params })) })
  await send('Page.enable')
  return {
    send,
    on: (method, fn) => listeners.set(method, fn),
    async open(url) {
      const loaded = new Promise((ok) => listeners.set('Page.loadEventFired', ok))
      await send('Page.navigate', { url })
      await loaded
    },
    async run(expression) {
      const { result, exceptionDetails: e } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (e) throw new Error(e.exception?.description ?? e.text)
      return result.value
    },
    async close() {
      await send('Browser.close').catch(() => {})
      await new Promise((r) => (child.exitCode === null ? child.once('exit', r) : r()))
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    },
  }
}
