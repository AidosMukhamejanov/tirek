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
  planned_sets?: number // задумано подходов. В старых записях поля нет: читать через setsOf
  rest?: number // секунд между подходами. В старых записях поля нет: читать через setupFromSession
  sets: SetResult[]
}

export type RecordedSet = { startedAt: number; endedAt: number; set: SetResult }

// Копит подход кадр за кадром. На паузе его не зовут
export function createSetRecorder(n: number, goal: number) {
  const set: SetResult = { n, goal, reps: 0, duration_ms: 0, rom: [], missed: 0, best_attempt: null }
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

// recorded: хотя бы один подход, по порядку
export function createSession(id: string, { exercise, side, sets, rest }: Setup, recorded: RecordedSet[]): Session {
  const done = recorded.map((r) => r.set)
  const { startedAt } = recorded[0]
  const { endedAt } = recorded.at(-1)!
  return {
    id,
    exercise_id: exercise.id,
    exercise_version: 1,
    side,
    started_at: new Date(startedAt).toISOString(),
    ended_at: new Date(Math.max(startedAt, endedAt)).toISOString(),
    duration_ms: done.reduce((sum, s) => sum + s.duration_ms, 0), // без отдыха
    status: done.length === sets && done.every((s) => s.reps >= s.goal) ? 'completed' : 'stopped',
    pain: null,
    pain_comment: null,
    planned_sets: sets,
    rest,
    sets: done,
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
    const at = all.findIndex((s) => idOf(s) === session.id)
    if (at < 0) all.push(session)
    else all[at] = session
    storage.setItem(KEY, JSON.stringify(all))
    return 'saved'
  } catch (e) {
    console.error(e)
    return 'failed'
  }
}

// Боль и комментарий, как их хранит запись. Пустой комментарий это null
export const withPain = <S extends object>(session: S, pain: number | null, comment: string) =>
  ({ ...session, pain, pain_comment: comment.trim() || null })

// Боль задним числом: меняем только её, остальное в записи как было. missing: записи на телефоне нет
export function savePain(
  id: string,
  pain: number | null,
  comment: string,
  getStorage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage,
): SaveResult | 'missing' {
  try {
    const storage = getStorage()
    const all = parseSessions(storage.getItem(KEY))
    if (!all) return 'broken'
    const at = all.findIndex((s) => idOf(s) === id)
    if (at < 0) return 'missing'
    all[at] = withPain(all[at] as Session, pain, comment)
    storage.setItem(KEY, JSON.stringify(all))
    return 'saved'
  } catch (e) {
    console.error(e)
    return 'failed'
  }
}

function parseSessions(raw: string | null): unknown[] | null {
  try {
    const all: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(all) ? all : null
  } catch {
    return null
  }
}
const idOf = (entry: unknown) => (entry as Session | null)?.id // запись может быть повреждена

// broken: память читается, а записи нет. closed: браузер не дал прочитать.
// unread: сколько записей повреждено. Экраны их пропускают, в памяти они остаются
export type Stored = { state: 'ok'; sessions: Session[]; unread: number } | { state: 'broken' } | { state: 'closed' }

export function readSessions(getStorage: () => Pick<Storage, 'getItem'> = () => localStorage): Stored {
  let raw
  try {
    raw = getStorage().getItem(KEY)
  } catch {
    return { state: 'closed' }
  }
  const all = parseSessions(raw)
  if (!all) return { state: 'broken' }
  const sessions = all.filter(isSession)
  return { state: 'ok', sessions, unread: all.length - sessions.length }
}

// Есть ли всё, что показывают экраны
function isSession(data: unknown): data is Session {
  const count = (v: unknown) => typeof v === 'number' && v >= 0
  const s = data as Session | null
  return (
    typeof s?.id === 'string' && typeof s.exercise_id === 'string' && (s.side === 'left' || s.side === 'right') &&
    typeof s.started_at === 'string' && !Number.isNaN(Date.parse(s.started_at)) && count(s.duration_ms) &&
    (s.pain === null || count(s.pain)) && (s.pain_comment === null || typeof s.pain_comment === 'string') &&
    Array.isArray(s.sets) && s.sets.length > 0 &&
    s.sets.every((r) => (
      r && count(r.n) && count(r.goal) && count(r.reps) && count(r.missed) &&
      (r.best_attempt === null || count(r.best_attempt)) && Array.isArray(r.rom) && r.rom.every(count)
    ))
  )
}

// false: браузер не дал удалить. Повреждённые соседние записи остаются как были
export function deleteSession(id: string, getStorage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage): boolean {
  try {
    const storage = getStorage()
    const all = parseSessions(storage.getItem(KEY))
    if (!all) return false
    storage.setItem(KEY, JSON.stringify(all.filter((s) => idOf(s) !== id)))
    return true
  } catch (e) {
    console.error(e)
    return false
  }
}

// Удаляет и то, что не читается: другого выхода из broken нет
export function deleteAllSessions(getStorage: () => Pick<Storage, 'removeItem'> = () => localStorage): boolean {
  try {
    getStorage().removeItem(KEY)
    return true
  } catch (e) {
    console.error(e)
    return false
  }
}

// Date.now() переводят назад, performance.now() на iPhone стоит во сне: верим тем часам, что ушли дальше
export const clock = () => ({ wall: Date.now(), steady: performance.now() })
export const elapsed = (from: ReturnType<typeof clock>, now = clock()) => Math.max(now.wall - from.wall, now.steady - from.steady)

// 4:12
export const formatClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  return minutes ? `${minutes} мин ${seconds % 60} с` : `${seconds} с`
}
