-- «Моя ЗП» для проджекта: калькулятор на живых данных.
-- 1) Алена в команде с ролью «Проджект».
-- 2) У клиента поле «Проджект» (как тимлид). Менять может только владелец — проверяет сама база.
-- 3) Ставки, допродажи, отметки «тест / пауза / закрыл бизнес» — отдельные таблицы, доступ только владельцу.
--    Проджект их напрямую не читает: сервер CRM считает ЗП и отдаёт ей только её цифры.
-- Идемпотентно: можно запускать повторно.
-- Нужна миграция ролей от 26.11 (MIGRATION_2026-11-26_team_roles.sql) — её блок повторён ниже, вреда не будет.

-- 0. Роли (повтор миграции 26.11, на случай если она не запускалась)
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('owner', 'admin', 'assistant', 'project', 'teamlead', 'sales', 'montager', 'scriptwriter'));
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.team_members'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ilike '%member_type%'
  loop
    execute format('alter table public.team_members drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.team_members add constraint team_members_member_type_check
  check (member_type in ('admin', 'assistant', 'project', 'teamlead', 'sales', 'montager')) not valid;
create or replace function public.is_strategy_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('owner', 'admin', 'assistant', 'project'));
$$;

-- 1. Алена — проджект
insert into public.team_members (name, role_title, member_type)
select 'Алена', 'Проджект-менеджер', 'project'
where not exists (select 1 from public.team_members where member_type = 'project' and name = 'Алена');

-- 2. Проджект у клиента
alter table public.clients add column if not exists project_id bigint references public.team_members(id) on delete set null;
create index if not exists clients_project_id_idx on public.clients(project_id);

create or replace function public.guard_client_project() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- служебный ключ (auth.uid() пустой) и владелец — можно; остальным нельзя
  if auth.uid() is not null and not public.is_owner() then
    if tg_op = 'INSERT' and new.project_id is not null then
      raise exception 'Проджекта клиента назначает только владелец';
    elsif tg_op = 'UPDATE' and new.project_id is distinct from old.project_id then
      raise exception 'Проджекта клиента назначает только владелец';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists clients_project_guard on public.clients;
create trigger clients_project_guard before insert or update on public.clients
  for each row execute function public.guard_client_project();

-- Стартовый список клиентов Алены (Бориса, 42, не трогаем)
update public.clients
set project_id = (select id from public.team_members where member_type = 'project' and name = 'Алена' order by id limit 1)
where id in (37, 40, 41, 49, 50, 51, 53, 54, 55, 56, 57, 59, 60) and project_id is null;

-- 3. Ставки (одна строка). Меняет только владелец, в CRM есть форма.
create table if not exists public.project_pay_settings (
  id          int primary key default 1 check (id = 1),
  rates       jsonb not null,
  updated_at  timestamptz not null default now()
);
insert into public.project_pay_settings (id, rates) values (1, '{
  "fix": 400,
  "ren1": 0.05,
  "ren2": 0.03,
  "upNew": 0.10,
  "upRec": 0.05,
  "retention": [{"min": 90, "bonus": 200}, {"min": 80, "bonus": 100}, {"min": 65, "bonus": 0}],
  "retLow": -50,
  "windowDays": 7,
  "startYm": "2026-12",
  "services": [
    {"id": "target", "name": "Таргет: ведение рекламы", "price": 900, "recurring": true},
    {"id": "upg", "name": "Апгрейд 20 → 30 роликов", "price": 500, "firstPrice": 300, "recurring": true},
    {"id": "car", "name": "Карусели, 10 шт", "price": 500, "recurring": false},
    {"id": "cre", "name": "Видеокреатив", "price": 50, "recurring": false},
    {"id": "site", "name": "Сайт или лендинг", "price": 500, "recurring": false}
  ]
}'::jsonb)
on conflict (id) do nothing;

-- 4. Допродажи. Строка = одна оплата. first = первая оплата услуги (10%), иначе ежемесячное продолжение (5%).
--    status: draft (внесла проджект) → confirmed (подтвердил владелец) | rejected.
create table if not exists public.project_upsells (
  id          bigserial primary key,
  project_id  bigint not null references public.team_members(id) on delete cascade,
  client_id   bigint not null references public.clients(id) on delete cascade,
  service     text not null,
  amount      numeric not null check (amount >= 0),
  paid_date   date not null,
  first       boolean not null default true,
  status      text not null default 'draft' check (status in ('draft', 'confirmed', 'rejected')),
  note        text,
  created_by  uuid,
  created_at  timestamptz not null default now()
);
create index if not exists project_upsells_project_idx on public.project_upsells(project_id, paid_date);

-- 5. Отметки по клиентскому месяцу:
--    trial  — это тестовый период: переход с него = как 1 → 2, в удержание не входит;
--    pause  — пауза, согласованная с Ярославом: ни бонуса, ни в удержание;
--    closed — клиент закрыл бизнес: ни бонуса, ни в удержание.
create table if not exists public.project_pay_marks (
  id            bigserial primary key,
  client_id     bigint not null references public.clients(id) on delete cascade,
  month_number  int not null,
  kind          text not null check (kind in ('trial', 'pause', 'closed')),
  note          text,
  created_at    timestamptz not null default now(),
  unique (client_id, month_number)
);
-- Клиент 55 сейчас на тесте: отмечаем его первый месяц
insert into public.project_pay_marks (client_id, month_number, kind, note)
select 55, coalesce((select min(month_number) from public.client_months where client_id = 55), 1), 'trial', 'на тесте'
where exists (select 1 from public.clients where id = 55)
on conflict (client_id, month_number) do nothing;

-- Доступ: только владелец/админ. Сервер CRM работает служебным ключом, правила его не касаются.
alter table public.project_pay_settings enable row level security;
alter table public.project_upsells      enable row level security;
alter table public.project_pay_marks    enable row level security;
drop policy if exists pps_owner on public.project_pay_settings;
drop policy if exists pu_owner  on public.project_upsells;
drop policy if exists ppm_owner on public.project_pay_marks;
create policy pps_owner on public.project_pay_settings for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy pu_owner  on public.project_upsells      for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy ppm_owner on public.project_pay_marks    for all to authenticated using (public.is_owner()) with check (public.is_owner());
revoke all on public.project_pay_settings, public.project_upsells, public.project_pay_marks from anon;
grant select, insert, update, delete on public.project_pay_settings, public.project_upsells, public.project_pay_marks to authenticated, service_role;
grant usage, select on sequence public.project_upsells_id_seq, public.project_pay_marks_id_seq to authenticated, service_role;

-- Проверка
select t.id, t.name, t.member_type,
       (select count(*) from public.clients c where c.project_id = t.id) as "клиентов",
       (select string_agg(c.name, ', ' order by c.id) from public.clients c where c.project_id = t.id) as "кто"
from public.team_members t where t.member_type = 'project';
