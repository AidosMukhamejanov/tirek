import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { closeBrowser, openPage, sleep, voiced } from './browser.mjs'

export const DAY = 86_400_000

let busy = 0
const AT_ONCE = 6 // страниц одновременно: больше, и таймеры начинают опаздывать
// Один сценарий: своя страница, чистая память. В конце проверяем, что страница ни на что не жаловалась.
// expect: какие жалобы консоли тут уместны. needsVoice: без public/audio проверять нечего
export function scenario(name, { search = '', limit = 50, expect, needsVoice, ...options }, run) {
  test(name, { timeout: 300_000, skip: needsVoice && !voiced }, async () => {
    while (busy >= AT_ONCE) await sleep(50)
    busy++
    let page
    let timer
    try {
      page = await openPage(search, options)
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`дольше ${limit} с`)), limit * 1000) })
      await Promise.race([run(page), late])
      const problems = page.problems.filter((text) => !expect?.test(text))
      assert.deepEqual(problems, [], 'ошибки в консоли')
      assert.deepEqual(await page.js('__t.errors'), [], 'ошибки работы с моделью')
    } catch (e) {
      if (page?.problems.length) e.message += `\nконсоль: ${page.problems.join('\n').slice(0, 600)}`
      throw e
    } finally {
      clearTimeout(timer)
      await page?.close()
      busy--
    }
  })
}

after(closeBrowser)

// Запись о тренировке, как её пишет приложение
export function session({ sets = [{ goal: 5, reps: 5 }], ...rest } = {}) {
  const at = rest.started_at ?? new Date().toISOString()
  return {
    id: 'id', exercise_id: 'squat', exercise_version: 1, side: 'right', started_at: at, ended_at: at,
    duration_ms: 60_000, status: 'completed', pain: null, pain_comment: null, planned_sets: sets.length,
    sets: sets.map((s, i) => ({ n: i + 1, duration_ms: 30_000, rom: Array.from({ length: s.reps }, (_, k) => 85 + (k % 9)), missed: 0, best_attempt: 90, ...s })),
    ...rest,
  }
}
