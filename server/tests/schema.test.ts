import assert from 'node:assert/strict'
import { test } from 'node:test'
import { broken, denied, duplicate, id, oneSet, openDb, programA, programB, submit, wrongRef } from './db.ts'

const { db, as, isolated } = await openDb()
const check = (name: string, body: () => Promise<void>) => test(name, isolated(body))

check('новая таблица без RLS или функция без замков не пройдёт', async () => {
  const names = async (sql: string) => (await db.query<{ name: string }>(sql)).rows.map((r) => r.name)
  assert.deepEqual(await names(`select relname as name from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`), [])
  // definer только в закрытой схеме, временная схема в search_path последняя
  assert.deepEqual(await names(`select proname as name from pg_proc
    where pronamespace = 'public'::regnamespace and prosecdef`), [])
  assert.deepEqual(await names(`select proname as name from pg_proc
    where pronamespace = 'private'::regnamespace and not coalesce('search_path=pg_catalog, pg_temp' = any(proconfig), false)`), [])
  assert.deepEqual(await names(`select proname as name from pg_proc
    where pronamespace = 'private'::regnamespace and has_function_privilege('anon', oid, 'execute')`), [])
  assert.deepEqual(await names(`select policyname as name from pg_policies
    where schemaname = 'public' and (roles <> '{authenticated}' or cmd = 'ALL')`), [])
})

// Полный список прав всех, кроме владельца. Меняешь grant в миграции: меняй и здесь
const GRANTS = [
  'assigned_programs INSERT (days_per_week, ends_on, exercise_id, exercise_version, max_rep_ms, pain_free_from, pain_free_to, patient_id, reps, rest_sec, sets, side, start_angle, starts_on, target_angle)',
  'assigned_programs SELECT',
  'assigned_programs UPDATE (days_per_week, ends_on, max_rep_ms, pain_free_from, pain_free_to, reps, rest_sec, sets, start_angle, starts_on, target_angle)',
  'consents INSERT (doc_version)',
  'consents SELECT',
  'doctor_patients SELECT',
  'exercises INSERT (cv_config_json, id, version)',
  'exercises SELECT',
  'exercises UPDATE (cv_config_json, published_at)',
  'users INSERT (full_name)',
  'users SELECT',
  'users UPDATE (full_name)',
  'workout_sessions INSERT (app_version, assigned_program_id, duration_ms, ended_at, exercise_id, exercise_version, id, pain, pain_comment, sets, side, started_at, status)',
  'workout_sessions SELECT',
].map((g) => `authenticated ${g}`)

for (const [server, base] of [['Supabase', db], ['чистый PostgreSQL', (await openDb(false)).db]] as const) {
  test(`права на таблицы и столбцы совпадают с эталоном: ${server}`, async () => {
    const { rows } = await base.query<{ g: string }>(`
      with acl as (
        select relname, relowner, null::name as attname, a.* from pg_class, aclexplode(relacl) a
        where relnamespace = 'public'::regnamespace
        union all
        select relname, relowner, attname, a.* from pg_class join pg_attribute on attrelid = pg_class.oid, aclexplode(attacl) a
        where relnamespace = 'public'::regnamespace
      )
      select concat_ws(' ', coalesce(rolname, 'PUBLIC'), relname, privilege_type,
        '(' || string_agg(attname, ', ' order by attname) || ')') as g
      from acl left join pg_roles on pg_roles.oid = grantee
      where grantee <> relowner group by rolname, relname, privilege_type`)
    assert.deepEqual(rows.map((r) => r.g).sort(), GRANTS)
  })
}

check('таблица из будущей миграции закрыта, пока права не выданы явно', async () => {
  await db.exec('set local role migrator; create table later (secret text); reset role')
  for (const who of ['anon', 'patientA'] as const) await assert.rejects(as(who, 'select from later'), denied, who)
})

check('sets: верные данные принимаются', async () => {
  const good = [[], [oneSet], [{ ...oneSet, rom: [], reps: 0, best_attempt: 70 }], [oneSet, { ...oneSet, n: 2, missed: 0, best_attempt: null }]]
  for (const [i, sets] of good.entries()) {
    const uuid = `40000000-0000-4000-8000-00000000000${i}`
    assert.equal((await as('patientA', ...submit({ id: uuid, sets }))).changed, 1, JSON.stringify(sets))
  }
})

check('sets: неверные данные и точки тела отклоняются', async () => {
  const { rom: _, ...noRom } = oneSet
  const bad: unknown[] = [
    {}, null, 'x', [1], [null], [[oneSet]], [noRom], [{ ...oneSet, landmarks: [[0.1, 0.2]] }],
    [{ ...oneSet, n: 0 }], [{ ...oneSet, goal: 0 }], [{ ...oneSet, reps: -1 }], [{ ...oneSet, reps: 2.5 }],
    [{ ...oneSet, reps: '10' }], [{ ...oneSet, reps: [10] }], [{ ...oneSet, reps: null }], [{ ...oneSet, reps: 1e12 }],
    [{ ...oneSet, duration_ms: -1 }], [{ ...oneSet, missed: -1 }], [{ ...oneSet, missed: null }], [{ ...oneSet, best_attempt: 181 }],
    [{ ...oneSet, rom: [181] }], [{ ...oneSet, rom: ['90'] }], [{ ...oneSet, rom: [null] }],
    [{ ...oneSet, rom: [[90]] }], [{ ...oneSet, rom: 90 }], [{ ...oneSet, rom: null }],
    Array(21).fill(oneSet), [{ ...oneSet, rom: Array(20000).fill(90) }],
  ]
  for (const sets of bad) await assert.rejects(as('patientA', ...submit({ sets })), broken, JSON.stringify(sets).slice(0, 80))
})

check('тренировка: неверные поля отклоняются', async () => {
  const bad = [
    { pain: -1 }, { pain: 11 }, { pain_comment: 'я'.repeat(501) }, { status: 'paused' }, { side: 'both' },
    { duration_ms: -1 }, { started_at: 'infinity', ended_at: 'infinity' }, { started_at: '-infinity' }, { app_version: 'v'.repeat(51) },
  ]
  for (const over of bad) await assert.rejects(as('patientA', ...submit(over)), broken, JSON.stringify(over).slice(0, 60))
  assert.equal((await as('patientA', ...submit({ id: '40000000-0000-4000-8000-0000000000d0', pain: 0 }))).changed, 1) // не болело
  await as('patientA', ...submit({ pain: null, pain_comment: 'я'.repeat(500), status: 'stopped' }))
  // Часы телефона перевели назад: результат всё равно честный
  const back = submit({ id: '40000000-0000-4000-8000-0000000000c0', ended_at: '2026-12-28T09:00:00Z' })
  assert.equal((await as('patientA', ...back)).changed, 1)
})

check('тренировка: чужое назначение, другое или неизвестное упражнение отклоняются', async () => {
  const bad = [
    { assigned_program_id: programB }, { assigned_program_id: programA, exercise_id: 'arm-raise' },
    { exercise_id: 'нет' }, { exercise_version: 99 },
  ]
  for (const over of bad) await assert.rejects(as('patientA', ...submit(over)), wrongRef, JSON.stringify(over))
})

check('назначение: неверные числа отклоняются, настройки специалиста хранятся раздельно', async () => {
  const set = (what: string) => as('doctorA', `update assigned_programs set ${what} returning *`)
  for (const what of [
    'sets = 0', 'reps = 51', 'rest_sec = -1', 'days_per_week = 8', 'ends_on = starts_on - 1', `ends_on = 'infinity'`, 'max_rep_ms = 15',
    'start_angle = 181', 'pain_free_from = -1, pain_free_to = 90', 'pain_free_from = 90, pain_free_to = 200',
    'pain_free_from = 90', 'pain_free_to = 90', `target_angle = 'NaN'`,
  ]) await assert.rejects(set(what), broken, what)
  const { rows: [r] } = await set('target_angle = 95')
  assert.deepEqual([r.target_angle, r.start_angle, r.pain_free_from, r.pain_free_to, r.max_rep_ms], [95, null, null, null, null])
  // Порядок границ любой, цель вне диапазона решает врач
  await set('pain_free_from = 170, pain_free_to = 110, max_rep_ms = 15000')
  await set('pain_free_from = 110, pain_free_to = 170')
})

check('упражнение: опубликованную версию не изменит даже владелец базы', async () => {
  for (const sql of [
    `update exercises set cv_config_json = '{"id":"squat","x":1}' where version = 1`,
    `update exercises set published_at = null where version = 1`,
    `delete from exercises where version = 1`,
  ]) {
    await db.exec('savepoint s')
    await assert.rejects(db.exec(sql), broken, sql)
    await db.exec('rollback to savepoint s')
  }
  await db.exec(`update exercises set cv_config_json = '{"id":"squat","x":1}' where version = 2`)
  await assert.rejects(db.exec(`update exercises set cv_config_json = '{"id":"other"}' where version = 2`), broken)
})

check('удаление пациента стирает все его данные и не трогает чужие', async () => {
  await db.query('delete from users where id = $1', [id.patientA])
  for (const [table, column] of [
    ['doctor_patients', 'patient_id'], ['assigned_programs', 'patient_id'], ['workout_sessions', 'patient_id'], ['consents', 'user_id'],
  ]) {
    const { rows } = await db.query<Record<string, unknown>>(`select ${column} from ${table}`)
    assert.deepEqual(rows.map((r) => r[column]), [id.patientB], table)
  }
})

check('второго действующего врача не даст и сама таблица', async () => {
  const link = 'insert into doctor_patients (doctor_id, patient_id, ended_at) values ($1, $2, $3)'
  await db.query(link, [id.doctorB, id.patientA, '2026-01-01']) // завершённых сколько угодно
  await assert.rejects(db.query(link, [id.doctorB, id.patientA, null]), duplicate)
})
