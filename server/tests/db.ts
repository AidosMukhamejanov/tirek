import { readdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const dir = new URL('../migrations/', import.meta.url)

// Все люди выдуманы
export const id = {
  admin: '00000000-0000-4000-8000-000000000001',
  doctorA: '00000000-0000-4000-8000-00000000000a',
  doctorB: '00000000-0000-4000-8000-00000000000b',
  patientA: '00000000-0000-4000-8000-0000000000a1',
  patientB: '00000000-0000-4000-8000-0000000000b1',
  newcomer: '00000000-0000-4000-8000-0000000000c1', // вошёл, но профиля ещё нет
}
export type Who = keyof typeof id | 'anon'

export const linkA = '10000000-0000-4000-8000-0000000000a1'
export const linkB = '10000000-0000-4000-8000-0000000000b1'
export const programA = '20000000-0000-4000-8000-0000000000a1'
export const programB = '20000000-0000-4000-8000-0000000000b1'
export const sessionA = '30000000-0000-4000-8000-0000000000a1'
export const sessionB = '30000000-0000-4000-8000-0000000000b1'

// supabase: роли уже есть, и новые таблицы public сразу открыты всем. false: чистый PostgreSQL
export async function openDb(supabase = true) {
  const db = new PGlite()
  // Миграции идут без суперправ, как на настоящем сервере
  await db.exec(`
    create role migrator createrole;
    grant create on database postgres to migrator;
    grant usage, create on schema public to migrator;
  `)
  if (supabase) await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    alter default privileges for role migrator in schema public grant all on tables to anon, authenticated;
    alter default privileges for role migrator in schema public grant all on functions to anon, authenticated;
  `)
  await db.exec('set role migrator')
  for (const file of readdirSync(dir).sort()) {
    if (file.endsWith('.sql')) await db.exec(readFileSync(new URL(file, dir), 'utf8'))
  }
  await db.exec(`
    insert into users (id, role, full_name) values
      ('${id.admin}', 'admin', 'Админ'), ('${id.doctorA}', 'doctor', 'Врач А'), ('${id.doctorB}', 'doctor', 'Врач Б'),
      ('${id.patientA}', 'patient', 'Пациент А'), ('${id.patientB}', 'patient', 'Пациент Б');
    insert into consents (user_id, doc_version) values ('${id.patientA}', 'v1'), ('${id.patientB}', 'v1');
    insert into doctor_patients (id, doctor_id, patient_id) values
      ('${linkA}', '${id.doctorA}', '${id.patientA}'), ('${linkB}', '${id.doctorB}', '${id.patientB}');
    insert into exercises (id, version, cv_config_json, published_at) values
      ('squat', 1, '{"id":"squat"}', now()), ('squat', 2, '{"id":"squat"}', null), ('arm-raise', 1, '{"id":"arm-raise"}', now());
    insert into assigned_programs (id, patient_id, doctor_id, exercise_id, exercise_version, side, sets, reps, rest_sec, days_per_week) values
      ('${programA}', '${id.patientA}', '${id.doctorA}', 'squat', 1, 'left', 3, 10, 60, 3),
      ('${programB}', '${id.patientB}', '${id.doctorB}', 'squat', 1, 'left', 3, 10, 60, 3);
    insert into workout_sessions (id, patient_id, assigned_program_id, exercise_id, exercise_version, side,
      started_at, ended_at, duration_ms, status, pain, app_version, sets) values
      ('${sessionA}', '${id.patientA}', '${programA}', 'squat', 1, 'left', now(), now(), 1000, 'completed', 3, 't', '[]'),
      ('${sessionB}', '${id.patientB}', '${programB}', 'squat', 1, 'left', now(), now(), 1000, 'completed', 7, 't', '[]');
  `)
  if (process.env.MUTATE) await db.exec(process.env.MUTATE) // см. mutate.ts
  await db.exec('reset role')

  // Запрос от имени человека. Ошибка откатывает только его, тест продолжается
  async function as(who: Who, sql: string, params: unknown[] = []) {
    await db.exec('savepoint s')
    try {
      const claims = who === 'anon' ? '' : JSON.stringify({ sub: id[who] })
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [claims])
      await db.exec(`set local role ${who === 'anon' ? 'anon' : 'authenticated'}`)
      const result = await db.query<Record<string, unknown>>(sql, params)
      await db.exec('reset role')
      return { rows: result.rows, changed: result.affectedRows ?? 0 }
    } catch (e) {
      await db.exec('rollback to savepoint s')
      throw e
    }
  }

  // Каждый тест видит исходные данные
  const isolated = (body: () => Promise<void>) => async () => {
    await db.exec('begin')
    try {
      await body()
    } finally {
      await db.exec('rollback')
    }
  }

  return { db, as, isolated }
}

export const denied = { code: '42501' } // нет права или не пустила политика
export const broken = { code: '23514' } // не прошла проверка данных
export const notFound = { code: 'P0002' }
export const duplicate = { code: '23505' }
export const wrongRef = { code: '23503' }
export const alreadyLinked = { code: '55000' }

export const oneSet = { n: 1, goal: 10, reps: 10, duration_ms: 30000, rom: [88, 90.5], missed: 1, best_attempt: 91 }

// Отправка результата так, как её сделает телефон
export function submit(over: Record<string, unknown> = {}): [string, unknown[]] {
  const row: Record<string, unknown> = {
    id: '30000000-0000-4000-8000-0000000000ff', assigned_program_id: null, exercise_id: 'squat', exercise_version: 1,
    side: 'left', started_at: '2026-12-28T10:00:00Z', ended_at: '2026-12-28T10:05:00Z', duration_ms: 300000,
    status: 'completed', pain: 2, pain_comment: null, app_version: 'test', sets: [oneSet], ...over,
  }
  const keys = Object.keys(row)
  return [
    `insert into workout_sessions (${keys}) values (${keys.map((k, i) => (k === 'sets' ? `$${i + 1}::text::jsonb` : `$${i + 1}`))})
     on conflict (patient_id, id) do nothing`,
    keys.map((k) => (k === 'sets' ? JSON.stringify(row[k]) : row[k])),
  ]
}
