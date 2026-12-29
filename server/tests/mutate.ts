// Проверка самих тестов: ломаем базу по одному месту и ждём, что тесты упадут.
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { openDb } from './db.ts'

const { db } = await openDb()
const { rows: policies } = await db.query<{ p: string; t: string; cmd: string }>(
  `select policyname as p, tablename as t, cmd from pg_policies where schemaname = 'public' order by t, p`)
const { rows: tables } = await db.query<{ t: string }>(
  `select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`)

type Mutation = { name: string; sql: string; files: string[] }

// Убрать политику: должен упасть разрешающий случай. Открыть её всем: запрещающий.
// Только access.test.ts: заметить должно поведение, а не список в schema.test.ts
const open: Record<string, string> = {
  SELECT: 'using (true)', INSERT: 'with check (true)', UPDATE: 'using (true) with check (true)',
}
const rls: Mutation[] = [
  ...tables.map(({ t }) => `alter table ${t} disable row level security`),
  ...policies.flatMap(({ p, t, cmd }) => [`drop policy ${p} on ${t}`, `alter policy ${p} on ${t} ${open[cmd]}`]),
].map((sql) => ({ name: sql, sql, files: ['access'] }))

// Заменить кусок тела функции. Нет такого куска: ошибка, поломка устарела
const inFunction = (fn: string, from: string, to = '') => `do $m$
  declare
    old_def text := pg_get_functiondef(
      (select oid from pg_proc where proname = '${fn}' and pronamespace = 'private'::regnamespace));
    new_def text := replace(old_def, $a$${from}$a$, $b$${to}$b$);
  begin
    if new_def = old_def then raise exception 'нечего ломать'; end if;
    execute new_def;
  end $m$`
const other: Mutation[] = Object.entries({
  'my_patients: без проверки роли': inFunction('my_patients', `and private.my_role() = 'doctor'`),
  'my_patients: и завершённые связи': inFunction('my_patients', 'and ended_at is null'),
  'my_doctors: и завершённые связи': inFunction('my_doctors', 'and ended_at is null'),
  'has_consent: и отозванное': inFunction('has_consent', 'and revoked_at is null'),
  'set_user_role: зовёт любой': inFunction('set_user_role', `private.my_role() is distinct from 'admin'`, 'false'),
  'set_user_role: можно себе': inFunction('set_user_role', 'target = private.current_user_id()', 'false'),
  'set_user_role: связи врача остаются': inFunction('set_user_role', `(doctor_id = target and new_role <> 'doctor')`, 'false'),
  'set_user_role: связи пациента остаются': inFunction('set_user_role', `(patient_id = target and new_role <> 'patient')`, 'false'),
  'create_link_token: зовёт любой': inFunction('create_link_token', `private.my_role() is distinct from 'doctor'`, 'false'),
  'create_link_token: старый QR живёт': inFunction('create_link_token', 'delete from public.link_tokens where doctor_id = me;'),
  'redeem: любая роль': inFunction('redeem_link_token', `my_role is distinct from 'patient'`, 'false'),
  'redeem: без согласия': inFunction('redeem_link_token', 'not private.has_consent()', 'false'),
  'redeem: просроченный': inFunction('redeem_link_token', 'and t.expires_at > now()'),
  'redeem: врач снят с роли': inFunction('redeem_link_token', `and role = 'doctor'`),
  'redeem: врач уже есть': inFunction('redeem_link_token', 'patient_id = me and ended_at is null', 'false'),
  'end_link: чужая связь': inFunction('end_link', 'and private.current_user_id() in (doctor_id, patient_id)'),
  'end_link: повторно': inFunction('end_link', 'and ended_at is null'),
  'revoke_consent: чужие согласия': inFunction('revoke_consent', 'where user_id = me and', 'where'),
  'revoke_consent: чужие связи': inFunction('revoke_consent', 'where patient_id = me and', 'where'),
  'revoke_consent: связь остаётся': inFunction('revoke_consent', 'where patient_id = me and ended_at is null', 'where false'),
  'подмена типов: revoke_consent': `alter function private.revoke_consent() set search_path = ''`,
  'подмена типов: create_link_token': `alter function private.create_link_token() set search_path = ''`,
  'право менять роль': 'grant update (role) on users to authenticated',
  'право менять пациента в назначении': 'grant update (patient_id) on assigned_programs to authenticated',
  'право удалять тренировки': 'grant delete on workout_sessions to authenticated',
  'право снимать отзыв согласия': 'grant update (revoked_at) on consents to authenticated',
  'аноним читает users': 'grant select on users to anon',
  'новые таблицы открыты': 'alter default privileges in schema public grant select on tables to anon, authenticated',
  'два врача у пациента (индекс)': 'drop index doctor_patients_one_active',
  'чужое назначение в тренировке': 'alter table workout_sessions drop constraint workout_sessions_own_program',
  'опубликованное упражнение меняется': 'drop trigger keep_published on exercises',
}).map(([name, sql]) => ({ name, sql, files: ['access', 'schema'] }))

const mutations = [...rls, ...other]

const path = (file: string) => fileURLToPath(new URL(`${file}.test.ts`, import.meta.url))
const run = ({ name, sql, files }: Mutation) =>
  new Promise<boolean>((done) => {
    execFile(process.execPath, ['--test', '--test-reporter=tap', ...files.map(path)], { env: { ...process.env, MUTATE: sql } }, (_, out) => {
      const count = (word: string) => Number(out.match(new RegExp(`^# ${word} (\\d+)`, 'm'))?.[1] ?? 0)
      // Меньше 10 прошло: не поднялась база или устарела сама поломка, это не «поймано»
      const caught = count('fail') > 0 && count('pass') > 10
      console.log(`${caught ? 'поймано  ' : 'ПРОПУЩЕНО'} упало ${count('fail')}, прошло ${count('pass')}: ${name}`)
      done(caught)
    })
  })

let missed = 0
for (let i = 0; i < mutations.length; i += 6) {
  const caught = await Promise.all(mutations.slice(i, i + 6).map(run))
  missed += caught.filter((c) => !c).length
}
console.log(`\nПоломок: ${mutations.length}, пропущено: ${missed}`)
process.exitCode = missed ? 1 : 0
