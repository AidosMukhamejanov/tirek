-- Таблицы и проверки данных. Права: 0002, функции: 0003.
-- Имена ролей как в Supabase; на обычном PostgreSQL создаём их сами.
do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end $$;

-- Supabase сразу открывает новые таблицы всем: отключаем, права выдаём только явно
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- Закрытая схема: Supabase не показывает её наружу
create schema private;

-- У всех функций search_path = pg_catalog, pg_temp. При пустом пути временная схема ищется первой,
-- и подменённый в ней тип выполнил бы чужой код с правами владельца

-- Единственное место, где узнаём, кто делает запрос.
-- Supabase кладёт сюда данные токена сам; свой API: set_config('request.jwt.claims', '{"sub":"<id>"}', true)
create function private.current_user_id() returns uuid
language sql stable set search_path = pg_catalog, pg_temp as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;

create table public.users (
  id uuid primary key default private.current_user_id(),
  role text not null default 'patient' check (role in ('admin', 'doctor', 'patient')),
  full_name text not null check (length(full_name) between 1 and 200),
  created_at timestamptz not null default now()
);

create table public.doctor_patients (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.users,
  patient_id uuid not null references public.users on delete cascade,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check (doctor_id <> patient_id)
);
-- Не решено автором: пока у пациента один действующий врач.
-- Чтобы разрешить нескольких: (patient_id, doctor_id) вместо (patient_id)
create unique index doctor_patients_one_active on public.doctor_patients (patient_id) where ended_at is null;
create index on public.doctor_patients (patient_id);
create index on public.doctor_patients (doctor_id) where ended_at is null;

create table public.exercises (
  id text not null,
  version int not null check (version > 0),
  -- Полную проверку делает parseExercise: и перед публикацией, и на телефоне
  cv_config_json jsonb not null check (jsonb_typeof(cv_config_json) = 'object'),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (id, version),
  constraint exercises_config_id check ((cv_config_json ->> 'id') is not distinct from id)
);

-- Триггер действует и на владельца базы, политики его не остановят
create function private.keep_published() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if old.published_at is not null then
    raise exception 'Опубликованная версия упражнения неизменна: создайте новую' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger keep_published before update or delete on public.exercises
  for each row execute function private.keep_published();

create table public.assigned_programs (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.users on delete cascade,
  doctor_id uuid not null default private.current_user_id() references public.users,
  exercise_id text not null,
  exercise_version int not null,
  side text not null check (side in ('left', 'right')),
  sets int not null check (sets between 1 and 20),
  reps int not null check (reps between 1 and 50), -- предел как в приложении
  rest_sec int not null check (rest_sec between 0 and 600),
  days_per_week int not null check (days_per_week between 1 and 7),
  starts_on date not null default current_date,
  ends_on date,
  -- Настройки специалиста, градусы сустава. База их не выводит друг из друга
  start_angle real check (start_angle between 0 and 180),
  pain_free_from real check (pain_free_from between 0 and 180),
  pain_free_to real check (pain_free_to between 0 and 180),
  target_angle real check (target_angle between 0 and 180),
  max_rep_ms int check (max_rep_ms between 1000 and 600000), -- чтобы не прошло 15 вместо 15000
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check (isfinite(starts_on) and isfinite(ends_on)),
  check ((pain_free_from is null) = (pain_free_to is null)), -- задаются вместе, порядок любой
  foreign key (exercise_id, exercise_version) references public.exercises (id, version),
  unique (id, patient_id, exercise_id, exercise_version) -- для ссылки из тренировок
);
create index on public.assigned_programs (patient_id);
create index on public.assigned_programs (doctor_id);

-- Только итоги подходов. Лишний ключ (например, точки тела) отклоняется
create function private.valid_sets(s jsonb) returns boolean
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select case when jsonb_typeof(s) <> 'array' or length(s::text) > 50000 then false
  else jsonb_array_length(s) <= 20 and not exists (
    select from jsonb_array_elements(s) x
    where not case when jsonb_typeof(x) <> 'object' then false
      else x - array['n', 'goal', 'reps', 'duration_ms', 'rom', 'missed', 'best_attempt'] = '{}'
        -- Нет поля или не тот тип: jsonpath даёт null, то есть отказ
        and coalesce(jsonb_path_match(x, 'strict
          $.n >= 1 && $.n <= 20 && $.n.floor() == $.n
          && $.goal >= 1 && $.goal <= 50 && $.goal.floor() == $.goal
          && $.reps >= 0 && $.reps <= 1000 && $.reps.floor() == $.reps
          && $.missed >= 0 && $.missed <= 1000 && $.missed.floor() == $.missed
          && $.duration_ms >= 0 && $.duration_ms <= 86400000
          && ($.best_attempt == null || ($.best_attempt >= 0 && $.best_attempt <= 180))'), false)
        -- В rom остались только числа 0..180, значит других там не было
        and coalesce(jsonb_path_query_array(x, '$.rom[*] ? (@ >= 0 && @ <= 180)') = x -> 'rom', false)
      end
  ) end
$$;

create table public.workout_sessions (
  id uuid not null, -- придумывает телефон, поэтому ключ вместе с пациентом:
  patient_id uuid not null default private.current_user_id() references public.users on delete cascade,
  assigned_program_id uuid,
  exercise_id text not null,
  exercise_version int not null,
  side text not null check (side in ('left', 'right')),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  duration_ms int not null check (duration_ms between 0 and 86400000),
  status text not null check (status in ('completed', 'stopped')),
  pain int check (pain between 0 and 10),
  pain_comment text check (length(pain_comment) <= 500),
  app_version text not null check (length(app_version) <= 50),
  sets jsonb not null check (private.valid_sets(sets)),
  received_at timestamptz not null default now(),
  -- чужой такой же id не мешает и ничем себя не выдаёт
  primary key (patient_id, id),
  -- Порядок времён не проверяем: часы телефона переводят, а длительность хранится отдельно
  check (isfinite(started_at) and isfinite(ended_at)),
  foreign key (exercise_id, exercise_version) references public.exercises (id, version),
  -- Назначение должно быть этого пациента и на это упражнение
  constraint workout_sessions_own_program
    foreign key (assigned_program_id, patient_id, exercise_id, exercise_version)
    references public.assigned_programs (id, patient_id, exercise_id, exercise_version)
);
create index on public.workout_sessions (patient_id, started_at);
create index on public.workout_sessions (assigned_program_id);

-- Токен из QR. Сам токен не хранится, погашенный удаляется
create table public.link_tokens (
  token_hash bytea primary key,
  doctor_id uuid not null references public.users on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  check (expires_at <= created_at + interval '10 minutes')
);
create index on public.link_tokens (doctor_id);

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default private.current_user_id() references public.users on delete cascade,
  doc_version text not null check (length(doc_version) between 1 and 50),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index consents_one_active on public.consents (user_id, doc_version) where revoked_at is null;
create index on public.consents (user_id);
