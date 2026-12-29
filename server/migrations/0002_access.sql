-- Права. Правило: сначала отнять всё, потом выдать нужное по одному.

-- Функции для политик. definer: иначе политики users и doctor_patients вызывали бы друг друга по кругу
create function private.my_role() returns text
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select role from public.users where id = private.current_user_id()
$$;

create function private.has_consent() returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (
    select from public.consents where user_id = private.current_user_id() and revoked_at is null)
$$;

-- Действующие пациенты врача. Снятый с роли врач не получит никого
create function private.my_patients() returns setof uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select patient_id from public.doctor_patients
  where doctor_id = private.current_user_id() and ended_at is null and private.my_role() = 'doctor'
$$;

create function private.my_doctors() returns setof uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select doctor_id from public.doctor_patients
  where patient_id = private.current_user_id() and ended_at is null
$$;

alter table public.users enable row level security;
alter table public.doctor_patients enable row level security;
alter table public.exercises enable row level security;
alter table public.assigned_programs enable row level security;
alter table public.workout_sessions enable row level security;
alter table public.link_tokens enable row level security; -- политик нет: только через функции
alter table public.consents enable row level security;

-- Supabase по умолчанию выдаёт права на таблицы public, PostgreSQL на запуск функций
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on schema private from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;

grant usage on schema public, private to authenticated;
grant execute on function
  private.current_user_id(), private.my_role(), private.has_consent(),
  private.my_patients(), private.my_doctors(), private.valid_sets(jsonb)
  to authenticated;

grant select on public.users, public.doctor_patients, public.exercises,
  public.assigned_programs, public.workout_sessions, public.consents to authenticated;

-- Права на столбцы: role, patient_id, doctor_id, received_at человек не пишет никогда

-- users
grant insert (full_name), update (full_name) on public.users to authenticated;
create policy users_select_own on public.users for select to authenticated
  using (id = (select private.current_user_id()));
create policy users_select_my_patients on public.users for select to authenticated
  using (id in (select private.my_patients()));
create policy users_select_my_doctor on public.users for select to authenticated
  using (id in (select private.my_doctors()));
create policy users_select_admin on public.users for select to authenticated
  using ((select private.my_role()) = 'admin');
create policy users_insert_self on public.users for insert to authenticated
  with check (id = (select private.current_user_id()) and role = 'patient');
create policy users_update_own on public.users for update to authenticated
  using (id = (select private.current_user_id()))
  with check (id = (select private.current_user_id()));

-- doctor_patients: только чтение, изменения через функции
create policy doctor_patients_select_patient on public.doctor_patients for select to authenticated
  using (patient_id = (select private.current_user_id()));
create policy doctor_patients_select_doctor on public.doctor_patients for select to authenticated
  using (doctor_id = (select private.current_user_id()) and ended_at is null
    and (select private.my_role()) = 'doctor');

-- exercises
grant insert (id, version, cv_config_json), update (cv_config_json, published_at)
  on public.exercises to authenticated;
create policy exercises_select_published on public.exercises for select to authenticated
  using (published_at is not null);
create policy exercises_select_admin on public.exercises for select to authenticated
  using ((select private.my_role()) = 'admin');
create policy exercises_insert_admin on public.exercises for insert to authenticated
  with check ((select private.my_role()) = 'admin');
create policy exercises_update_admin_draft on public.exercises for update to authenticated
  using ((select private.my_role()) = 'admin' and published_at is null)
  with check ((select private.my_role()) = 'admin');

-- assigned_programs: упражнение, сторона и пациент после создания не меняются
grant insert (patient_id, exercise_id, exercise_version, side, sets, reps, rest_sec, days_per_week,
    starts_on, ends_on, start_angle, pain_free_from, pain_free_to, target_angle, max_rep_ms),
  update (sets, reps, rest_sec, days_per_week, starts_on, ends_on,
    start_angle, pain_free_from, pain_free_to, target_angle, max_rep_ms)
  on public.assigned_programs to authenticated;
create policy programs_select_patient on public.assigned_programs for select to authenticated
  using (patient_id = (select private.current_user_id()));
create policy programs_select_doctor on public.assigned_programs for select to authenticated
  using (doctor_id = (select private.current_user_id()) and patient_id in (select private.my_patients()));
create policy programs_insert_doctor on public.assigned_programs for insert to authenticated
  with check (doctor_id = (select private.current_user_id())
    and patient_id in (select private.my_patients())
    and exists (select from public.exercises e
      where e.id = exercise_id and e.version = exercise_version and e.published_at is not null));
create policy programs_update_doctor on public.assigned_programs for update to authenticated
  using (doctor_id = (select private.current_user_id()) and patient_id in (select private.my_patients()))
  with check (doctor_id = (select private.current_user_id()) and patient_id in (select private.my_patients()));

-- workout_sessions: результат не меняют и не удаляют
-- Повторная отправка: insert ... on conflict (patient_id, id) do nothing
grant insert (id, assigned_program_id, exercise_id, exercise_version, side, started_at, ended_at,
    duration_ms, status, pain, pain_comment, app_version, sets)
  on public.workout_sessions to authenticated;
create policy sessions_select_patient on public.workout_sessions for select to authenticated
  using (patient_id = (select private.current_user_id()));
-- Не решено автором: врач видит тренировки только по своим назначениям, пока связь действует.
-- Чтобы видел все тренировки своего пациента: убрать условие про assigned_program_id.
-- Политики для admin нет намеренно: боль и тренировки он не видит (предложение, автор не решил)
create policy sessions_select_doctor on public.workout_sessions for select to authenticated
  using (patient_id in (select private.my_patients())
    and assigned_program_id in (
      select p.id from public.assigned_programs p where p.doctor_id = (select private.current_user_id())));
create policy sessions_insert_patient on public.workout_sessions for insert to authenticated
  with check (patient_id = (select private.current_user_id())
    and (select private.my_role()) = 'patient'
    and (select private.has_consent()));

-- consents: отзыв через функцию
grant insert (doc_version) on public.consents to authenticated;
create policy consents_select_own on public.consents for select to authenticated
  using (user_id = (select private.current_user_id()));
create policy consents_insert_own on public.consents for insert to authenticated
  with check (user_id = (select private.current_user_id()));
