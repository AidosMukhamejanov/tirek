import type { BodyCheck } from './cv/checkBody.ts'
import type { Phase } from './cv/calibration.ts'

// Что сказать и когда. Без AudioContext: проверяется тестами.
//
// что                                                          | пока звучит другое
// событие: число повтора, «Начали», пауза, конец, отдых, камера | обрывает всё
// подсказки, 3-2-1, предупреждение о боли при загрузке          | ждут тишины
//
// Очереди нет: ждущая подсказка спрашивается заново на каждом кадре, поэтому устаревшая пропадает сама
const REPEAT_MS = 5000 // наше: та же подсказка не чаще
const SETTLE_MS = 700 // наше: подсказка должна продержаться, иначе говорим на случайные кадры

export type Moment = {
  phase: Phase
  check: BodyCheck
  count: number // 3-2-1
  reps: number
  ending: string[] // чем закончить последний повтор
  error: string | null
  waiting: string | null // почему счёт стоит
}

// 21–49 без записи: «двадцать» + «один»
export const numberFiles = (n: number) => (n <= 20 || n % 10 === 0 ? [`n${n}`] : [`n${n - (n % 10)}`, `n${n % 10}`])

// Что сказать, если часть файлов не загрузилась. Число целиком или никак: «двадцать два» без n20 это «два»
export function playable(files: string[], has: (file: string) => boolean) {
  const isNumber = (file: string) => /^n\d/.test(file)
  const whole = files.filter(isNumber).every(has)
  return files.filter((file) => (isNumber(file) ? whole : has(file)))
}

// Звук заглушила система (баннер звонка, Siri, наушники), а не мы: пора ли просить его обратно.
// По одной просьбе на 'interrupted' и 'suspended'. Снова просим, только если звук прожил секунду: иначе вечный цикл
export function createReviver() {
  let asked = ''
  let runningSince = 0
  return (state: string, time: number): boolean => {
    if (state === 'running') {
      runningSince = time
      return false
    }
    if (runningSince && time - runningSince >= 1000) asked = ''
    runningSince = 0
    if (asked.includes(state)) return false
    asked += state
    return true
  }
}

// msOf: сколько звучат эти файлы, null: сказать нечем
export function createSpeech(msOf: (files: string[]) => number | null) {
  let until = 0 // до какого времени звучит сказанное
  let phase: Phase = 'search'
  let count = 0
  let reps = 0
  let hint = ''
  let hintSince = 0
  const saidAt = new Map<string, number>()

  function say(files: string[], time: number, event = false): string[] | null {
    if (time < until && !event) return null
    const ms = msOf(files)
    if (ms === null) return null
    until = time + ms
    return files
  }

  function sayHint(key: string | null, time: number, settled: boolean): string[] | null {
    if (key !== hint) {
      hint = key ?? ''
      hintSince = time
    }
    if (!key || (!settled && time - hintSince < SETTLE_MS)) return null
    if (time - (saidAt.get(key) ?? -Infinity) < REPEAT_MS) return null
    const files = say([key], time)
    if (files) saidAt.set(key, time)
    return files
  }

  return {
    // Все ответы: файлы, которые начать сейчас, оборвав звучащее. null: ничего не менять
    event: (files: string[], time: number) => say(files, time, true),
    warn: (time: number) => say(['pain'], time),
    // Звучащее оборвали снаружи
    hush() {
      until = 0
    },
    // Каждый кадр калибровки и тренировки. На паузе и отдыхе не звать
    frame(now: Moment, time: number): string[] | null {
      const started = now.phase === 'workout' && phase !== 'workout'
      const counted = now.reps > reps
      phase = now.phase
      reps = now.reps

      if (now.phase === 'countdown') {
        if (now.count === count) return null
        const files = say(numberFiles(now.count), time)
        if (files) count = now.count
        return files
      }
      count = 0
      // «Стойте так» сразу: через полсекунды начнётся отсчёт
      if (now.phase !== 'workout') return sayHint(now.check === 'ok' ? 'hold' : now.check, time, now.check === 'ok')
      if (started) return say(['start'], time, true)
      if (counted) return say([...numberFiles(now.reps), ...now.ending], time, true)
      return now.error ? sayHint(now.error, time, true) : sayHint(now.waiting, time, false)
    },
  }
}
