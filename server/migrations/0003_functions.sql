-- Действия, которым мало одной политики. Все definer, поэтому каждая сама проверяет, кто зовёт.

create function private.set_user_role(target uuid, new_role text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if private.my_role() is distinct from 'admin' then
    raise exception 'Роль меняет только администратор' using errcode = '42501';
  end if;
  -- Иначе можно остаться без единого администратора
  if target = private.current_user_id() then
    raise exception 'Свою роль менять нельзя' using errcode = '42501';
  end if;
  update public.users set role = new_role where id = target;
  if not found then
    raise exception 'Пользователь не найден' using errcode = 'P0002';
  end if;
  -- Старые связи не должны ожить, если роль потом вернут
  update public.doctor_patients set ended_at = now()
  where ended_at is null
    and ((doctor_id = target and new_role <> 'doctor') or (patient_id = target and new_role <> 'patient'));
end $$;

-- Не решено автором: QR показывает врач, пациент сканирует и этим сам открывает доступ
create function private.create_link_token() returns text
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  me uuid := private.current_user_id();
  token text := gen_random_uuid()::text; -- 122 случайных бита
begin
  if private.my_role() is distinct from 'doctor' then
    raise exception 'QR создаёт только врач' using errcode = '42501';
  end if;
  delete from public.link_tokens where doctor_id = me; -- действует только последний QR
  insert into public.link_tokens (token_hash, doctor_id) values (sha256(convert_to(token, 'UTF8')), me);
  return token;
end $$;

create function private.redeem_link_token(token text) returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  me uuid := private.current_user_id();
  my_role text;
  doctor uuid;
  link uuid;
begin
  -- Блокировка: отзыв согласия в ту же секунду не разминётся с привязкой
  select u.role into my_role from public.users u where u.id = me for update;
  if my_role is distinct from 'patient' then
    raise exception 'QR сканирует только пациент' using errcode = '42501';
  end if;
  if not private.has_consent() then
    raise exception 'Сначала нужно согласие на обработку данных' using errcode = '42501';
  end if;
  if exists (select from public.doctor_patients where patient_id = me and ended_at is null) then
    raise exception 'У вас уже есть врач: сначала завершите связь с ним' using errcode = '55000';
  end if;
  -- Проверка и погашение одним действием: два одновременных запроса не пройдут оба
  delete from public.link_tokens t
  where t.token_hash = sha256(convert_to(token, 'UTF8')) and t.expires_at > now()
  returning t.doctor_id into doctor;
  -- Блокировка: роль врача не снимут, пока связь создаётся
  perform from public.users where id = doctor and role = 'doctor' for share;
  if not found then
    raise exception 'QR недействителен или устарел' using errcode = 'P0002'; -- причину не уточняем
  end if;
  insert into public.doctor_patients (doctor_id, patient_id) values (doctor, me) returning id into link;
  return link;
end $$;

create function private.end_link(link uuid) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  update public.doctor_patients set ended_at = now()
  where id = link and ended_at is null and private.current_user_id() in (doctor_id, patient_id);
  if not found then
    raise exception 'Связь не найдена' using errcode = 'P0002';
  end if;
end $$;

-- Вместе с согласием закрывается доступ врача. Сами данные не удаляются: это вопрос юристу
create function private.revoke_consent() returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  me uuid := private.current_user_id();
begin
  perform from public.users where id = me for update;
  update public.consents set revoked_at = now() where user_id = me and revoked_at is null;
  update public.doctor_patients set ended_at = now() where patient_id = me and ended_at is null;
end $$;

revoke execute on all functions in schema private from public, anon;
grant execute on function
  private.set_user_role(uuid, text), private.create_link_token(),
  private.redeem_link_token(text), private.end_link(uuid), private.revoke_consent()
  to authenticated;
