import type { Joint, Side } from './cv/angle.ts'
import { EXERCISES } from './cv/exercises.ts'
import type { Texts } from './phrases.ts'
import type { Session } from './session.ts'
import { setsOf } from './setup.ts'

// Статистика по записям. День везде местный: по часам и поясу телефона сейчас.
// Дни сдвигаем через new Date(y, m, d + 1): при переводе часов в сутках 23 или 25 часов

const startOfDay = (at: Date, shift = 0) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + shift)
// Тренировка через полночь относится ко дню начала
const dayOf = (s: Session) => startOfDay(new Date(s.started_at)).getTime()

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0)
export const repsOf = (s: Session) => sum(s.sets.map((r) => r.reps))
// Вместе с подходами, до которых не дошли
export const goalOf = (s: Session) => sum(s.sets.map((r) => r.goal)) + (setsOf(s) - s.sets.length) * s.sets[0].goal

// Амплитуда только засчитанных повторов. null: их не было
export function bestRom(s: Session): number | null {
  const roms = s.sets.flatMap((r) => r.rom)
  return roms.length ? Math.max(...roms) : null
}

export const newestFirst = (sessions: Session[]) =>
  [...sessions].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))

export const isSameDay = (a: Date, b: Date) => startOfDay(a).getTime() === startOfDay(b).getTime()

// Ступень дня по выполненным подходам, пороги наши. undefined: тренировки не было
export const dayLevel = (doneSets: number | undefined) =>
  doneSets === undefined ? 0 : doneSets < 2 ? 1 : doneSets < 4 ? 2 : doneSets < 7 ? 3 : 4

// Ступени по неделям, новые первыми. Неделя с понедельника, в текущей дни только до сегодня
export function weekLevels(sessions: Session[], today: Date, count: number): number[][] {
  const doneSets = new Map<number, number>()
  for (const s of sessions) {
    const day = dayOf(s)
    doneSets.set(day, (doneSets.get(day) ?? 0) + s.sets.filter((r) => r.reps >= r.goal).length)
  }
  const sinceMonday = (today.getDay() + 6) % 7
  return Array.from({ length: count }, (_, week) =>
    Array.from({ length: week ? 7 : sinceMonday + 1 }, (_, day) =>
      dayLevel(doneSets.get(startOfDay(today, day - sinceMonday - 7 * week).getTime())),
    ),
  )
}

// Последние days дней вместе с сегодняшним. Записи из будущего (часы переводили) не считаем
export function lastDays(sessions: Session[], today: Date, days: number) {
  const from = startOfDay(today, 1 - days).getTime()
  const to = startOfDay(today).getTime()
  const inside = sessions.filter((s) => dayOf(s) >= from && dayOf(s) <= to)
  return { workouts: inside.length, reps: sum(inside.map(repsOf)), days: new Set(inside.map(dayOf)).size }
}

// Повторы по дням, сегодня последний
export function dailyReps(sessions: Session[], today: Date, days: number): number[] {
  return Array.from({ length: days }, (_, i) => {
    const day = startOfDay(today, i - days + 1).getTime()
    return sum(sessions.filter((s) => dayOf(s) === day).map(repsOf))
  })
}

export type Pair = { exercise_id: string; side: Side }
export const samePair = (a: Pair, b: Pair) => a.exercise_id === b.exercise_id && a.side === b.side

// Пары «упражнение + сторона» с засчитанными повторами, последняя тренировка первой
export function pairsOf(sessions: Session[]): (Pair & { best: number })[] {
  const pairs: (Pair & { best: number })[] = []
  for (const s of newestFirst(sessions)) {
    const best = bestRom(s)
    if (best === null) continue
    const known = pairs.find((p) => samePair(p, s))
    if (known) known.best = Math.max(known.best, best)
    else pairs.push({ exercise_id: s.exercise_id, side: s.side, best })
  }
  return pairs
}

// Лучший угол каждого измеренного сустава: колено меряют два упражнения, на карте тела точка одна
export function bestByJoint(pairs: (Pair & { best: number })[]) {
  const joints: (Pair & { best: number; joint: Joint })[] = []
  for (const p of pairs) {
    const joint = EXERCISES.find((e) => e.id === p.exercise_id)?.targetLandmarks[1]
    if (!joint) continue // упражнение убрали, запись осталась
    const i = joints.findIndex((j) => j.joint === joint && j.side === p.side)
    if (i < 0) joints.push({ ...p, joint })
    else if (joints[i].best < p.best) joints[i] = { ...p, joint }
  }
  return joints
}

// График: лучшая амплитуда тренировки, старые слева. Разные версии упражнения сравнивать нельзя: берём последнюю
export function trend(sessions: Session[], pair: Pair, limit = 10): { at: Date; rom: number }[] {
  const same = newestFirst(sessions).filter((s) => samePair(s, pair) && bestRom(s) !== null)
  return same
    .filter((s) => s.exercise_version === same[0].exercise_version)
    .slice(0, limit)
    .map((s) => ({ at: new Date(s.started_at), rom: bestRom(s)! }))
    .reverse()
}

// Для списка: подряд идущие записи одного месяца. Ждёт порядок newestFirst
export function byMonth(sorted: Session[]): { month: Date; sessions: Session[] }[] {
  const groups: { month: Date; sessions: Session[] }[] = []
  for (const s of sorted) {
    const at = new Date(s.started_at)
    const last = groups.at(-1)
    if (last && last.month.getFullYear() === at.getFullYear() && last.month.getMonth() === at.getMonth()) last.sessions.push(s)
    else groups.push({ month: at, sessions: [s] })
  }
  return groups
}

export const dayMonth = (at: Date, T: Texts) => `${at.getDate()} ${T.months[at.getMonth()]}`
// «Сегодня», «28 декабря», «28 декабря 2025». Intl на старом телефоне может не знать казахского
export function formatDay(at: Date, T: Texts, today = new Date()): string {
  if (isSameDay(at, today)) return T.today
  return at.getFullYear() === today.getFullYear() ? dayMonth(at, T) : `${dayMonth(at, T)} ${at.getFullYear()}`
}
export const formatTime = (at: Date) => `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
