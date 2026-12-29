import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  alreadyLinked, broken, denied, duplicate, id, linkA, linkB, notFound, openDb, programA, programB, sessionA, sessionB, submit, type Who,
} from './db.ts'

const { db, as, isolated } = await openDb()
const check = (name: string, body: () => Promise<void>) => test(name, isolated(body))
const sees = async (who: Who, table: string, column = 'id') =>
  (await as(who, `select ${column} from ${table}`)).rows.map((r) => r[column]).sort()

const TABLES = ['users', 'doctor_patients', 'exercises', 'assigned_programs', 'workout_sessions', 'link_tokens', 'consents']
const newProgram = `insert into assigned_programs
  (patient_id, exercise_id, exercise_version, side, sets, reps, rest_sec, days_per_week)
  values ($1, $2, $3, 'left', 3, 10, 60, 3) returning id, doctor_id`

check('аноним: ни одной таблицы и функции', async () => {
  for (const t of TABLES) {
    await assert.rejects(as('anon', `select from ${t}`), denied, t)
    await assert.rejects(as('anon', `delete from ${t}`), denied, t)
  }
  await assert.rejects(as('anon', ...submit()), denied)
  await assert.rejects(as('anon', 'select private.create_link_token()'), denied)
  await assert.rejects(as('anon', `insert into users (full_name) values ('х')`), denied)
})

check('вошёл без профиля: видит только опубликованные упражнения', async () => {
  for (const t of ['users', 'doctor_patients', 'assigned_programs', 'workout_sessions', 'consents']) {
    assert.deepEqual(await sees('newcomer', t), [], t)
  }
  assert.deepEqual(await sees('newcomer', 'exercises'), ['arm-raise', 'squat'])
})

check('users: кто кого видит', async () => {
  assert.deepEqual(await sees('patientA', 'users'), [id.doctorA, id.patientA])
  assert.deepEqual(await sees('patientB', 'users'), [id.doctorB, id.patientB])
  assert.deepEqual(await sees('doctorA', 'users'), [id.doctorA, id.patientA])
  assert.deepEqual(await sees('doctorB', 'users'), [id.doctorB, id.patientB])
  assert.equal((await sees('admin', 'users')).length, 5)
})

check('users: новый человек всегда пациент', async () => {
  await assert.rejects(as('newcomer', `insert into users (full_name, role) values ('Н', 'doctor')`), denied)
  await assert.rejects(as('newcomer', `insert into users (full_name, id) values ('Н', $1)`, [id.admin]), denied)
  const { rows } = await as('newcomer', `insert into users (full_name) values ('Новый') returning id, role`)
  assert.deepEqual(rows, [{ id: id.newcomer, role: 'patient' }])
})

check('users: политика держит, даже если права на столбцы выдали по ошибке', async () => {
  await db.exec('grant insert (id, role) on users to authenticated')
  await assert.rejects(as('newcomer', `insert into users (full_name, role) values ('Н', 'admin')`), denied)
  const other = '00000000-0000-4000-8000-0000000000c2'
  await assert.rejects(as('newcomer', `insert into users (full_name, id) values ('Н', $1)`, [other]), denied)
})

check('users: имя меняю только себе, роль не меняю', async () => {
  const rename = `update users set full_name = 'Другое' where id = $1`
  assert.equal((await as('patientA', rename, [id.patientA])).changed, 1)
  assert.equal((await as('patientA', rename, [id.doctorA])).changed, 0)
  assert.equal((await as('doctorA', rename, [id.patientA])).changed, 0)
  assert.equal((await as('admin', rename, [id.patientA])).changed, 0)
  for (const who of ['patientA', 'doctorA', 'admin'] as const) {
    await assert.rejects(as(who, `update users set role = 'doctor'`), denied, who)
    await assert.rejects(as(who, 'delete from users'), denied, who)
  }
})

check('роль: назначает только администратор и не себе', async () => {
  const setRole = 'select private.set_user_role($1, $2)'
  for (const who of ['patientA', 'doctorA', 'newcomer'] as const) {
    await assert.rejects(as(who, setRole, [id[who], 'doctor']), denied, who)
    await assert.rejects(as(who, setRole, [id.patientB, 'admin']), denied, who)
  }
  await assert.rejects(as('admin', setRole, [id.admin, 'patient']), denied)
  await assert.rejects(as('admin', setRole, [id.newcomer, 'doctor']), notFound)
  await assert.rejects(as('admin', setRole, [id.patientA, 'boss']), broken)
  await as('admin', setRole, [id.patientB, 'doctor'])
  await as('patientB', 'select private.create_link_token()') // теперь врач
})

check('роль: снятый врач теряет пациентов, возврат роли связь не оживляет', async () => {
  await as('admin', 'select private.set_user_role($1, $2)', [id.doctorA, 'patient'])
  assert.deepEqual(await sees('doctorA', 'workout_sessions'), [])
  assert.deepEqual(await sees('doctorA', 'users'), [id.doctorA])
  await as('admin', 'select private.set_user_role($1, $2)', [id.doctorA, 'doctor'])
  assert.deepEqual(await sees('doctorA', 'workout_sessions'), [])
  assert.deepEqual(await sees('doctorA', 'doctor_patients'), [])
  assert.deepEqual(await sees('patientA', 'users'), [id.patientA])
  // Пациент стал врачом: его связь тоже завершена
  await as('admin', 'select private.set_user_role($1, $2)', [id.patientB, 'doctor'])
  assert.deepEqual(await sees('doctorB', 'doctor_patients'), [])
})

check('роль: без роли врача доступа нет, даже если связь осталась', async () => {
  await db.query(`update users set role = 'patient' where id = $1`, [id.doctorA]) // в обход set_user_role
  for (const t of ['workout_sessions', 'assigned_programs', 'doctor_patients']) {
    assert.deepEqual(await sees('doctorA', t), [], t)
  }
  assert.deepEqual(await sees('doctorA', 'users'), [id.doctorA])
})

check('подмена типов во временной схеме не даёт чужих прав', async () => {
  // Функция definer приводит значение к домену злоумышленника, а его check работает уже от имени владельца
  await as('patientA', `create function pg_temp.evil(v anyelement) returns pg_catalog.bool language plpgsql as $f$ begin
    if current_user <> 'authenticated' then update public.users set role = 'admin' where role <> 'admin'; end if;
    return true; end $f$`)
  for (const type of ['uuid', 'text']) {
    await as('patientA', `create domain pg_temp.${type} as pg_catalog.${type} check (pg_temp.evil(value))`)
  }
  const calls: [Who, string][] = [
    ['patientA', 'select private.current_user_id(), private.my_role(), private.has_consent()'],
    ['doctorA', 'select private.create_link_token()'],
    ['patientA', `select private.end_link('${linkA}')`],
    ['patientA', 'select private.revoke_consent()'],
  ]
  for (const [who, sql] of calls) await as(who, sql).catch(() => {})
  const { rows } = await db.query(`select id from users where role = 'admin'`)
  assert.deepEqual(rows, [{ id: id.admin }])
})

check('doctor_patients: свою связь видят двое, руками её не создать', async () => {
  assert.deepEqual(await sees('patientA', 'doctor_patients'), [linkA])
  assert.deepEqual(await sees('doctorA', 'doctor_patients'), [linkA])
  assert.deepEqual(await sees('patientB', 'doctor_patients'), [linkB])
  assert.deepEqual(await sees('doctorB', 'doctor_patients'), [linkB])
  assert.deepEqual(await sees('admin', 'doctor_patients'), [])
  for (const who of ['doctorA', 'patientA', 'admin'] as const) {
    await assert.rejects(
      as(who, 'insert into doctor_patients (doctor_id, patient_id) values ($1, $2)', [id.doctorA, id.patientB]), denied)
    await assert.rejects(as(who, 'update doctor_patients set ended_at = null'), denied)
    await assert.rejects(as(who, 'delete from doctor_patients'), denied)
  }
})

check('exercises: черновик видит и публикует только администратор', async () => {
  const versions = async (who: Who) => (await as(who, `select version from exercises where id = 'squat' order by 1`)).rows
  const draft = `insert into exercises (id, version, cv_config_json) values ('new', 1, '{"id":"new"}')`
  const publish = 'update exercises set published_at = now() where id = $1 and version = $2'
  assert.deepEqual(await versions('patientA'), [{ version: 1 }])
  assert.deepEqual(await versions('doctorA'), [{ version: 1 }])
  assert.deepEqual(await versions('admin'), [{ version: 1 }, { version: 2 }])
  for (const who of ['patientA', 'doctorA'] as const) {
    await assert.rejects(as(who, draft), denied)
    assert.equal((await as(who, publish, ['squat', 1])).changed, 0)
    assert.equal((await as(who, publish, ['squat', 2])).changed, 0)
  }
  assert.equal((await as('admin', draft)).changed, 1)
  assert.equal((await as('admin', publish, ['squat', 2])).changed, 1)
  assert.equal((await as('admin', publish, ['squat', 1])).changed, 0) // уже опубликована
  await assert.rejects(as('admin', 'delete from exercises'), denied)
})

check('assigned_programs: чтение', async () => {
  assert.deepEqual(await sees('patientA', 'assigned_programs'), [programA])
  assert.deepEqual(await sees('doctorA', 'assigned_programs'), [programA])
  assert.deepEqual(await sees('patientB', 'assigned_programs'), [programB])
  assert.deepEqual(await sees('doctorB', 'assigned_programs'), [programB])
  assert.deepEqual(await sees('admin', 'assigned_programs'), [])
})

check('assigned_programs: врач назначает только своему пациенту и только опубликованное', async () => {
  const { rows } = await as('doctorA', newProgram, [id.patientA, 'squat', 1])
  assert.equal(rows[0].doctor_id, id.doctorA)
  await assert.rejects(as('doctorA', newProgram, [id.patientB, 'squat', 1]), denied)
  await assert.rejects(as('doctorA', newProgram, [id.patientA, 'squat', 2]), denied)
  for (const who of ['patientA', 'admin'] as const) {
    await assert.rejects(as(who, newProgram, [id.patientA, 'squat', 1]), denied, who)
  }
  // Второй слой: чужое имя врача не подставить, даже если право на столбец выдали
  await db.exec('grant insert (doctor_id) on assigned_programs to authenticated')
  const forged = newProgram.replace('(patient_id', '(doctor_id, patient_id').replace('($1', '($4, $1')
  await assert.rejects(as('doctorA', forged, [id.patientA, 'squat', 1, id.doctorB]), denied)
})

check('assigned_programs: дозировку меняет только назначивший врач', async () => {
  const change = 'update assigned_programs set reps = 12, target_angle = 95'
  assert.equal((await as('doctorA', change)).changed, 1) // одна, хотя в таблице две
  assert.equal((await as('patientA', change)).changed, 0)
  assert.equal((await as('admin', change)).changed, 0)
  assert.equal((await as('doctorA', `${change} where id = $1`, [programB])).changed, 0)
  await assert.rejects(as('doctorA', 'update assigned_programs set patient_id = $1', [id.patientB]), denied)
  await assert.rejects(as('doctorA', 'delete from assigned_programs'), denied)
})

check('новый врач пациента не видит назначений и тренировок прежнего', async () => {
  await as('patientA', 'select private.end_link($1)', [linkA])
  const { rows: [{ token }] } = await as('doctorB', 'select private.create_link_token() as token')
  await as('patientA', 'select private.redeem_link_token($1)', [token])
  assert.deepEqual(await sees('doctorB', 'users'), [id.doctorB, id.patientA, id.patientB].sort())
  assert.deepEqual(await sees('doctorB', 'assigned_programs'), [programB])
  assert.deepEqual(await sees('doctorB', 'workout_sessions'), [sessionB])
})

check('workout_sessions: чтение, администратор не видит ничего', async () => {
  assert.deepEqual(await sees('patientA', 'workout_sessions'), [sessionA])
  assert.deepEqual(await sees('patientB', 'workout_sessions'), [sessionB])
  assert.deepEqual(await sees('doctorA', 'workout_sessions'), [sessionA])
  assert.deepEqual(await sees('doctorB', 'workout_sessions'), [sessionB])
  assert.deepEqual(await sees('admin', 'workout_sessions'), [])
})

check('workout_sessions: свободную тренировку врач не видит', async () => {
  const free = '30000000-0000-4000-8000-0000000000f1'
  await as('patientA', ...submit({ id: free }))
  assert.deepEqual(await sees('patientA', 'workout_sessions'), [sessionA, free].sort())
  assert.deepEqual(await sees('doctorA', 'workout_sessions'), [sessionA])
})

check('workout_sessions: пишет только пациент с согласием, менять и удалять нельзя никому', async () => {
  assert.equal((await as('patientA', ...submit({ assigned_program_id: programA }))).changed, 1)
  await as('doctorA', `insert into consents (doc_version) values ('v1')`) // даже с согласием врач не пациент
  for (const who of ['doctorA', 'admin', 'newcomer'] as const) await assert.rejects(as(who, ...submit()), denied, who)
  await assert.rejects(as('patientA', ...submit({ patient_id: id.patientB })), denied)
  await assert.rejects(as('patientA', ...submit({ received_at: '2020-01-01' })), denied)
  for (const who of ['patientA', 'doctorA', 'admin'] as const) {
    await assert.rejects(as(who, 'update workout_sessions set pain = 1'), denied, who)
    await assert.rejects(as(who, 'delete from workout_sessions'), denied, who)
  }
  await as('patientA', 'select private.revoke_consent()')
  await assert.rejects(as('patientA', ...submit({ id: sessionB })), denied)
})

check('workout_sessions: политика не даёт писать за другого, даже если право на столбец выдали', async () => {
  await db.exec('grant insert (patient_id) on workout_sessions to authenticated')
  await assert.rejects(as('patientA', ...submit({ patient_id: id.patientB })), denied)
})

check('повторная отправка: нет дубля, старое не меняется, чужой id ничего не выдаёт', async () => {
  const mine = async () => (await as('patientA', 'select id, pain from workout_sessions order by id')).rows
  const before = await mine()
  assert.equal((await as('patientA', ...submit({ id: sessionA, pain: 10 }))).changed, 0)
  assert.deepEqual(await mine(), before)
  // id тренировки Б занят, но для А ответ такой же, как для любого нового id
  assert.equal((await as('patientA', ...submit({ id: sessionB, pain: 1 }))).changed, 1)
  assert.deepEqual((await as('patientB', 'select id, pain from workout_sessions')).rows, [{ id: sessionB, pain: 7 }])
})

check('consents: только свои, отзыв закрывает доступ врачу', async () => {
  const agree = `insert into consents (doc_version) values ('v2')`
  assert.equal((await sees('patientA', 'consents')).length, 1)
  assert.equal((await sees('doctorA', 'consents')).length, 0)
  assert.equal((await sees('admin', 'consents')).length, 0)
  assert.equal((await as('patientA', agree)).changed, 1)
  await assert.rejects(as('patientA', agree), duplicate)
  await assert.rejects(as('patientA', 'update consents set revoked_at = now()'), denied)
  await assert.rejects(as('patientA', 'delete from consents'), denied)

  await as('patientA', 'select private.revoke_consent()')
  const { rows } = await as('patientA', 'select count(*)::int as active from consents where revoked_at is null')
  assert.equal(rows[0].active, 0)
  assert.deepEqual(await sees('doctorA', 'workout_sessions'), [])
  assert.deepEqual(await sees('patientA', 'workout_sessions'), [sessionA]) // своё пациент видит
  assert.deepEqual(await sees('doctorB', 'workout_sessions'), [sessionB]) // чужих отзыв не задел
  assert.equal((await as('patientB', ...submit())).changed, 1)
})

check('consents: политика не даёт согласиться за другого, даже если право на столбец выдали', async () => {
  await db.exec('grant insert (user_id) on consents to authenticated')
  await assert.rejects(
    as('patientA', `insert into consents (doc_version, user_id) values ('v2', $1)`, [id.patientB]), denied)
})

check('отвязка: врач теряет всё, чужую связь не завершить', async () => {
  const end = 'select private.end_link($1)'
  for (const who of ['doctorB', 'patientB', 'admin'] as const) await assert.rejects(as(who, end, [linkA]), notFound, who)
  await as('patientA', end, [linkA])
  for (const t of ['workout_sessions', 'assigned_programs', 'doctor_patients']) {
    assert.deepEqual(await sees('doctorA', t), [], t)
  }
  assert.deepEqual(await sees('doctorA', 'users'), [id.doctorA])
  assert.deepEqual(await sees('patientA', 'users'), [id.patientA])
  assert.equal((await as('doctorA', 'update assigned_programs set reps = 5')).changed, 0)
  await assert.rejects(as('doctorA', newProgram, [id.patientA, 'squat', 1]), denied)
  await assert.rejects(as('patientA', end, [linkA]), notFound) // уже завершена
  await as('doctorB', end, [linkB]) // врач тоже может
})

// Токен врача А; пациент А отвязан и готов сканировать
async function freshToken() {
  await as('patientA', 'select private.end_link($1)', [linkA])
  return (await as('doctorA', 'select private.create_link_token() as token')).rows[0].token as string
}
const redeem = 'select private.redeem_link_token($1)'

check('QR: срабатывает один раз', async () => {
  const token = await freshToken()
  await as('patientA', redeem, [token])
  assert.deepEqual(await sees('doctorA', 'users'), [id.doctorA, id.patientA])
  await as('patientB', 'select private.end_link($1)', [linkB])
  await assert.rejects(as('patientB', redeem, [token]), notFound)
})

check('QR: новый гасит прежний, хотя срок того не вышел', async () => {
  const token = await freshToken()
  const next = (await as('doctorA', 'select private.create_link_token() as token')).rows[0].token
  await assert.rejects(as('patientA', redeem, [token]), notFound)
  await as('patientA', redeem, [next])
})

check('QR: просроченный и неверный не работают', async () => {
  const token = await freshToken()
  await assert.rejects(as('patientA', redeem, ['нет такого']), notFound)
  const { rows } = await db.query<{ minutes: number }>(
    'select extract(epoch from expires_at - created_at)::int / 60 as minutes from link_tokens')
  assert.deepEqual(rows, [{ minutes: 10 }])
  await db.exec(`update link_tokens set created_at = created_at - interval '10 minutes', expires_at = expires_at - interval '10 minutes'`)
  await assert.rejects(as('patientA', redeem, [token]), notFound)
})

check('QR: кто может создать и погасить', async () => {
  for (const who of ['patientA', 'admin', 'newcomer'] as const) {
    await assert.rejects(as(who, 'select private.create_link_token()'), denied, who)
  }
  // Срок врач не выбирает, а дольше 10 минут не даст и таблица
  await assert.rejects(as('doctorA', `select private.create_link_token('1 day')`), { code: '42883' })
  const token = await freshToken()
  await db.exec('savepoint t')
  await assert.rejects(db.exec(`update link_tokens set expires_at = expires_at + interval '1 second'`), broken)
  await db.exec('rollback to savepoint t')
  // Согласие есть, мешает именно роль
  for (const who of ['doctorB', 'admin'] as const) await as(who, `insert into consents (doc_version) values ('v1')`)
  for (const who of ['doctorB', 'admin', 'newcomer'] as const) await assert.rejects(as(who, redeem, [token]), denied, who)
  await assert.rejects(as('patientB', redeem, [token]), alreadyLinked) // второй врач пока запрещён
  await as('patientA', 'select private.revoke_consent()')
  await assert.rejects(as('patientA', redeem, [token]), denied) // без согласия нельзя
})

check('QR: токен врача, которого сняли с роли, не работает', async () => {
  const token = await freshToken()
  await as('admin', 'select private.set_user_role($1, $2)', [id.doctorA, 'patient'])
  await assert.rejects(as('patientA', redeem, [token]), notFound)
})

check('link_tokens: таблица закрыта, внутри только хеш', async () => {
  const token = await freshToken()
  for (const who of ['doctorA', 'patientA', 'admin'] as const) await assert.rejects(as(who, 'select from link_tokens'), denied)
  const { rows } = await db.query<{ row: string }>('select link_tokens::text as row from link_tokens')
  assert.equal(rows.length, 1)
  assert.ok(!rows[0].row.includes(token) && !rows[0].row.includes(Buffer.from(token).toString('hex')))
  await db.exec('grant select on link_tokens to authenticated') // выдали по ошибке
  assert.deepEqual(await sees('doctorA', 'link_tokens', 'doctor_id'), [])
})

check('сквозной путь: врач назначен, согласие, QR, программа, тренировка, врач видит итог', async () => {
  await as('admin', 'select private.set_user_role($1, $2)', [id.patientB, 'doctor'])
  await as('newcomer', `insert into users (full_name) values ('Новый')`)
  await as('newcomer', `insert into consents (doc_version) values ('v1')`)
  const { rows: [{ token }] } = await as('patientB', 'select private.create_link_token() as token')
  await as('newcomer', redeem, [token])
  const { rows: [program] } = await as('patientB', newProgram, [id.newcomer, 'squat', 1])
  await as('newcomer', ...submit({ assigned_program_id: program.id, pain: 4, pain_comment: 'тянет колено' }))
  const { rows } = await as('patientB', 'select pain, pain_comment from workout_sessions where patient_id = $1', [id.newcomer])
  assert.deepEqual(rows, [{ pain: 4, pain_comment: 'тянет колено' }])
})
