import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { bestByJoint, bestRom, byMonth, dailyReps, dayLevel, formatDay, formatTime, goalOf, isSameDay, lastDays, newestFirst, pairsOf, repsOf, trend, weekLevels } from '../src/history.ts'
import { PHRASES } from '../src/phrases.ts'
import { deleteAllSessions, deleteSession, formatClock, readSessions, saveSession, type Session } from '../src/session.ts'

const zone = process.env.TZ
afterEach(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

let id = 0
// reps: повторы по подходам, цель каждого 10
function session(at: Date | string, reps: number[] = [10], change: Partial<Session> = {}): Session {
  const started_at = new Date(at).toISOString()
  return {
    id: `s${id++}`, exercise_id: 'squat', exercise_version: 1, side: 'right', started_at, ended_at: started_at,
    duration_ms: 60_000, status: 'completed', pain: null, pain_comment: null,
    sets: reps.map((r, i) => ({ n: i + 1, goal: 10, reps: r, duration_ms: 1000, rom: Array(r).fill(80 + i), missed: 0, best_attempt: r ? 80 + i : null })),
    ...change,
  }
}
const TUESDAY = new Date(2026, 11, 29, 12)

test('ступень дня: по выполненным подходам, начатая тренировка тоже день', () => {
  assert.deepEqual([undefined, 0, 1, 2, 3, 4, 6, 7, 40].map(dayLevel), [0, 1, 1, 2, 2, 3, 3, 4, 4])
})

test('цель тренировки: с подходами, до которых не дошли', () => {
  assert.equal(goalOf(session(TUESDAY, [10, 4])), 20) // старая запись
  assert.equal(goalOf(session(TUESDAY, [10, 4], { planned_sets: 3 })), 30)
})

test('отдых в записи: читается и со странным значением, сама запись не пропадает', () => {
  const list = [{ rest: 90 }, {}, { rest: 'x' as unknown as number }].map((change) => session(TUESDAY, [10], change))
  const stored = readSessions(() => ({ getItem: () => JSON.stringify(list) }))
  assert.deepEqual(stored, { state: 'ok', sessions: list, unread: 0 })
})

test('повторы по дням: сегодня последний, пустой день это 0', () => {
  const sessions = [session(new Date(2026, 11, 29, 0, 5), [10, 2]), session(new Date(2026, 11, 29, 20), [3]), session(new Date(2026, 11, 27, 23, 59), [7]), session(new Date(2026, 11, 26), [9])]
  assert.deepEqual(dailyReps(sessions, TUESDAY, 3), [7, 0, 15])
})

test('недели: с понедельника, текущая до сегодня, подходы дня складываются', () => {
  const sessions = [
    session(new Date(2026, 11, 29, 9), [10, 10]),
    session(new Date(2026, 11, 29, 20), [10, 10, 9]), // 9 из 10 не выполнен
    session(new Date(2026, 11, 27, 9), [3]), // воскресенье прошлой недели
    session(new Date(2026, 11, 30, 9), Array(9).fill(10)), // завтра: часы переводили
  ]
  assert.deepEqual(weekLevels(sessions, TUESDAY, 2), [[0, 3], [0, 0, 0, 0, 0, 0, 1]])
  assert.deepEqual(weekLevels([], new Date(2026, 11, 27), 1), [[0, 0, 0, 0, 0, 0, 0]]) // воскресенье это конец недели
})

test('день местный: ночная тренировка в Алматы не уходит на вчера, смена пояса сдвигает день', () => {
  const night = [session('2026-12-28T21:30:00Z')]
  process.env.TZ = 'Asia/Almaty' // 29 декабря, 2:30
  assert.deepEqual(weekLevels(night, new Date('2026-12-29T07:00:00Z'), 1), [[0, 1]])
  process.env.TZ = 'Europe/London' // тот же миг, 28 декабря
  assert.deepEqual(weekLevels(night, new Date('2026-12-29T07:00:00Z'), 1), [[1, 0]])
})

test('полночь: день начала, а не конца', () => {
  const late = session(new Date(2026, 11, 28, 23, 59), [10], { ended_at: new Date(2026, 11, 29, 0, 20).toISOString() })
  assert.deepEqual(weekLevels([late], TUESDAY, 1), [[1, 0]])
  assert.equal(isSameDay(new Date(late.started_at), TUESDAY), false)
})

test('перевод часов: ни один день не теряется и не двоится', () => {
  process.env.TZ = 'Europe/Berlin' // 29 марта 23 часа, 25 октября 25 часов
  for (const [month, last] of [[2, 31], [9, 31]]) {
    const all = Array.from({ length: last }, (_, i) => session(new Date(2026, month, i + 1, 0, 5)))
    const today = new Date(2026, month, last, 23, 50)
    assert.equal(lastDays(all, today, last).days, last)
    assert.equal(lastDays(all, today, 7).workouts, 7)
    assert.equal(weekLevels(all, today, 7).flat().filter(Boolean).length, last)
  }
})

test('7 дней: сегодня и шесть до него, только засчитанные повторы', () => {
  const sessions = [
    session(new Date(2026, 11, 29, 9), [10, 4]),
    session(new Date(2026, 11, 29, 10), [1]),
    session(new Date(2026, 11, 23, 0, 0), [5]),
    session(new Date(2026, 11, 22, 23, 59), [10]),
    session(new Date(2027, 0, 5), [10]),
  ]
  assert.deepEqual(lastDays(sessions, TUESDAY, 7), { workouts: 3, reps: 20, days: 2 })
})

test('пустая история', () => {
  assert.deepEqual(lastDays([], TUESDAY, 7), { workouts: 0, reps: 0, days: 0 })
  assert.deepEqual(weekLevels([], TUESDAY, 2).flat(), Array(9).fill(0))
  assert.deepEqual([pairsOf([]), trend([], { exercise_id: 'squat', side: 'left' }), byMonth([])], [[], [], []])
})

test('график: упражнение и сторона отдельно, последняя версия, старые слева, без пустых', () => {
  const day = (d: number) => new Date(2026, 11, d, 9)
  const sessions = [
    session(day(5), [10, 10]),
    session(day(1), [10], { exercise_version: 0 }),
    session(day(3), [10]),
    session(day(6), [0]),
    session(day(7), [10], { side: 'left' }),
    session(day(8), [10], { exercise_id: 'arm-raise' }),
  ]
  const right = { exercise_id: 'squat', side: 'right' as const }
  assert.deepEqual(trend(sessions, right).map((p) => [p.at.getDate(), p.rom]), [[3, 80], [5, 81]])
  assert.deepEqual(trend(sessions, right, 1).map((p) => p.at.getDate()), [5])
  assert.deepEqual(pairsOf(sessions), [
    { exercise_id: 'arm-raise', side: 'right', best: 80 },
    { exercise_id: 'squat', side: 'left', best: 80 },
    { exercise_id: 'squat', side: 'right', best: 81 },
  ])
  assert.equal(bestRom(sessions[3]), null)
})

test('карта тела: на сустав и сторону один лучший угол, неизвестное упражнение пропущено', () => {
  const pair = (exercise_id: string, side: 'left' | 'right', best: number) => ({ exercise_id, side, best })
  assert.deepEqual(
    bestByJoint([pair('squat', 'right', 92), pair('knee-flexion', 'right', 97), pair('squat', 'left', 60), pair('arm-raise', 'left', 140), pair('gone', 'left', 170)])
      .map((j) => [j.joint, j.side, j.best, j.exercise_id]),
    [['knee', 'right', 97, 'knee-flexion'], ['knee', 'left', 60, 'squat'], ['shoulder', 'left', 140, 'arm-raise']],
  )
})

test('список: новые сверху, месяцы разных лет не слипаются', () => {
  const dates = [new Date(2025, 11, 30), new Date(2026, 11, 1), new Date(2026, 10, 30), new Date(2026, 11, 28)]
  const sorted = newestFirst(dates.map((d) => session(d, [10, 7])))
  assert.deepEqual(byMonth(sorted).map((g) => [g.month.getFullYear(), g.month.getMonth(), g.sessions.length]), [[2026, 11, 2], [2026, 10, 1], [2025, 11, 1]])
  assert.deepEqual([repsOf(sorted[0]), goalOf(sorted[0])], [17, 20])
})

test('чтение: повреждённые записи пропущены, но из памяти не пропадают', (t) => {
  t.mock.method(console, 'error', () => {})
  const good = session(TUESDAY)
  const junk = [null, 5, 'x', {}, { ...good, sets: null }, { ...good, started_at: 'вчера' }, { ...good, sets: [{ ...good.sets[0], rom: null }] }]
  let stored: string | null = JSON.stringify([...junk, good])
  const storage = { getItem: () => stored, setItem: (_: string, v: string) => { stored = v }, removeItem: () => { stored = null } }
  assert.deepEqual(readSessions(() => storage), { state: 'ok', sessions: [good], unread: junk.length })

  const added = session(TUESDAY)
  assert.equal(saveSession(added, () => storage), 'saved')
  assert.equal(deleteSession(added.id, () => storage), true)
  assert.deepEqual(JSON.parse(stored), [...junk, good])

  stored = '{битые'
  assert.deepEqual(readSessions(() => storage), { state: 'broken' })
  assert.equal(deleteSession(good.id, () => storage), false)
  assert.equal(stored, '{битые')
  assert.equal(deleteAllSessions(() => storage), true)
  assert.deepEqual(readSessions(() => storage), { state: 'ok', sessions: [], unread: 0 })

  const closed = () => { throw new Error('SecurityError') }
  assert.deepEqual(readSessions(closed), { state: 'closed' })
  assert.deepEqual([deleteSession('a', closed), deleteAllSessions(closed)], [false, false])
})

test('время цифрами', () => {
  assert.deepEqual([0, 45, 252, 3600].map(formatClock), ['0:00', '0:45', '4:12', '60:00'])
})

test('дата словами: сегодня, этот год, прошлый год', () => {
  assert.equal(formatDay(new Date(2026, 11, 29, 0, 1), PHRASES.ru, TUESDAY), 'Сегодня')
  assert.equal(formatDay(new Date(2026, 11, 28, 23, 59), PHRASES.ru, TUESDAY), '28 декабря')
  assert.equal(formatDay(new Date(2025, 0, 6), PHRASES.kk, TUESDAY), '6 қаңтар 2025')
  assert.equal(formatTime(new Date(2026, 0, 1, 9, 5)), '9:05')
})
