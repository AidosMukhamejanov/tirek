import type { Side } from './cv/angle.ts'
import type { Progress } from './cv/repCounter.ts'
import type { Setup } from './setup.ts'

const KEY = 'tirek.sessions'
const MAX_GAP_MS = 1000 // кадров не было дольше: пауза, свёрнутая вкладка или вставшая камера, это не тренировка

export type SetResult = {
  n: number
  goal: number
  reps: number
  duration_ms: number
  rom: number[] // амплитуда каждого засчитанного повтора
  missed: number
  best_attempt: number | null
}

// Поля как в будущем контракте сервера. Видео и точек тела здесь нет
export type Session = {
  id: string
  exercise_id: string
  exercise_version: number
  side: Side
  started_at: string
  ended_at: string
  duration_ms: number
  status: 'completed' | 'stopped'
  pain: number | null
  pain_comment: string | null
  sets: SetResult[]
}

export type RecordedSet = { startedAt: number; endedAt: number; set: SetResult }

// Копит подход кадр за кадром. На паузе его не зовут
export function createSetRecorder(goal: number) {
  const set: SetResult = { n: 1, goal, reps: 0, duration_ms: 0, rom: [], missed: 0, best_attempt: null }
  let startedAt = 0
  let endedAt = 0
  let last: number | null = null

  return {
    // time: часы кадров, wall: Date.now()
    add(now: Pick<Progress, 'reps' | 'lastRom' | 'missed' | 'bestAttempt'>, time: number, wall: number) {
      if (last === null) startedAt = wall
      else if (time - last <= MAX_GAP_MS) set.duration_ms += time - last
      last = time
      endedAt = Math.max(startedAt, wall) // часы телефона могут перевести назад
      if (now.reps > set.reps && now.lastRom !== null) set.rom.push(now.lastRom)
      set.reps = now.reps
      set.missed = now.missed
      set.best_attempt = now.bestAttempt
    },
    // null: не было ни повтора, ни попытки, показывать нечего
    result(): RecordedSet | null {
      if (!set.reps && !set.missed) return null
      return { startedAt, endedAt, set: { ...set, rom: [...set.rom], duration_ms: Math.round(set.duration_ms) } }
    },
  }
}

export function createSession(id: string, { exercise, side }: Setup, { startedAt, endedAt, set }: RecordedSet): Session {
  return {
    id,
    exercise_id: exercise.id,
    exercise_version: 1,
    side,
    started_at: new Date(startedAt).toISOString(),
    ended_at: new Date(endedAt).toISOString(),
    duration_ms: set.duration_ms,
    status: set.reps >= set.goal ? 'completed' : 'stopped',
    pain: null,
    pain_comment: null,
    sets: [set],
  }
}

// broken: старые записи не читаются, повторять бесполезно. failed: браузер не дал записать
export type SaveResult = 'saved' | 'broken' | 'failed'

// Та же тренировка заменяет свою запись, а не добавляет вторую. getStorage: сам доступ к localStorage может бросить ошибку
export function saveSession(
  session: Session,
  getStorage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage,
): SaveResult {
  try {
    const storage = getStorage()
    const all = parseSessions(storage.getItem(KEY))
    if (!all) return 'broken' // старое не затираем
    const at = all.findIndex((s) => s?.id === session.id)
    if (at < 0) all.push(session)
    else all[at] = session
    storage.setItem(KEY, JSON.stringify(all))
    return 'saved'
  } catch (e) {
    console.error(e)
    return 'failed'
  }
}

function parseSessions(raw: string | null): (Session | null)[] | null {
  try {
    const all: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(all) ? all : null
  } catch {
    return null
  }
}

export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  return minutes ? `${minutes} мин ${seconds % 60} с` : `${seconds} с`
}
