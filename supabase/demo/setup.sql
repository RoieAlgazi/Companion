-- The trial's own Supabase project. NOT for the project of the app itself: that one must not have these tables.
-- Kept on the server: a hash of each code, dates and numbers. Never a message, a name or a code.
-- Run once, all of it, in the SQL editor. Running it again changes nothing that is already saved.

create table if not exists public.trial_codes (
  no int generated always as identity primary key,
  hash text not null unique,
  kind text not null check (kind in ('friend', 'test')),
  active boolean not null default true
);
create table if not exists public.trial_days (
  no int not null references public.trial_codes (no),
  day date not null,
  opened boolean not null default false,
  messages int not null default 0,
  calls int not null default 0,
  pictures int not null default 0,
  turns int[] not null default '{}', -- how many times Google was asked for each message of the day
  primary key (no, day)
);
create table if not exists public.trial_tries (hour timestamptz primary key, n int not null);
create table if not exists public.trial_settings (
  id int primary key check (id = 1),
  chat_on boolean not null default true,
  pepper text not null default (gen_random_uuid()::text || gen_random_uuid()::text),
  max_code int not null default 30,       -- messages a day for one code
  max_all int not null default 100,       -- messages a day for everyone
  max_calls int not null default 250,     -- requests to Google a day for everyone
  max_pictures int not null default 100,  -- pictures sent to Google a day for everyone
  max_steps int not null default 6,       -- requests to Google for one message
  max_tries int not null default 20       -- wrong codes in one hour
);
insert into public.trial_settings (id) values (1) on conflict (id) do nothing;

alter table public.trial_codes enable row level security;
alter table public.trial_days enable row level security;
alter table public.trial_tries enable row level security;
alter table public.trial_settings enable row level security;
revoke all on public.trial_codes, public.trial_days, public.trial_tries, public.trial_settings from public, anon, authenticated;

create or replace function public.trial_hash(what text) returns text language sql stable set search_path = '' as
$$ select encode(sha256(convert_to(s.pepper || what, 'UTF8')), 'hex') from public.trial_settings s where s.id = 1 $$;

-- Is this a known code? The row of settings is locked first, so that requests wait for each other and nobody passes a limit together.
-- k = the key of the phone. When it is null this is the first time, and wrong tries can close it for an hour.
create or replace function public.trial_who(h text, k text, out no int, out error text) language plpgsql security definer set search_path = '' as
$$
declare s public.trial_settings; c public.trial_codes; hr timestamptz := date_trunc('hour', now()); tries int;
begin
  select * into s from public.trial_settings where id = 1 for update;
  select coalesce((select t.n from public.trial_tries t where t.hour = hr), 0) into tries;
  if k is null and tries >= s.max_tries then error := 'locked'; return; end if;
  select * into c from public.trial_codes x where x.hash = public.trial_hash(':code:' || h);
  if c.no is null or (k is not null and k <> public.trial_hash(':device:' || h)) then
    insert into public.trial_tries as t (hour, n) values (hr, 1) on conflict (hour) do update set n = least(t.n + 1, 1000000);
    delete from public.trial_tries t where t.hour < hr - interval '2 days';
    error := 'code'; return;
  end if;
  if not c.active then error := 'stopped'; return; end if;
  no := c.no;
end $$;

create or replace function public.trial_join(h text) returns jsonb language plpgsql security definer set search_path = '' as
$$
declare w record;
begin
  select * into w from public.trial_who(h, null);
  if w.error is not null then return jsonb_build_object('ok', false, 'error', w.error); end if;
  return jsonb_build_object('ok', true, 'key', public.trial_hash(':device:' || h));
end $$;

-- days on which the app was opened. Days that waited on the phone can come later
create or replace function public.trial_open(h text, k text, days date[]) returns jsonb language plpgsql security definer set search_path = '' as
$$
declare w record; today date := (now() at time zone 'Asia/Jerusalem')::date;
begin
  select * into w from public.trial_who(h, coalesce(k, ''));
  if w.error is not null then return jsonb_build_object('ok', false, 'error', w.error); end if;
  insert into public.trial_days as t (no, day, opened)
    select distinct w.no, d, true from unnest(days) d where d between today - 60 and today
    on conflict (no, day) do update set opened = true;
  return jsonb_build_object('ok', true);
end $$;

-- One request to Google: everything is checked and counted here, in one step, before Google is asked.
-- turn_day and turn_no: the message this request belongs to. Without them it is a new message.
create or replace function public.trial_gate(h text, k text, turn_day date, turn_no int, pics int, ask boolean) returns jsonb language plpgsql security definer set search_path = '' as
$$
declare
  w record; s public.trial_settings; r public.trial_days; a record; fresh boolean := turn_no is null; n int; steps int;
  today date := (now() at time zone 'Asia/Jerusalem')::date; d date := coalesce(turn_day, today);
begin
  select * into w from public.trial_who(h, coalesce(k, ''));
  if w.error is not null then return jsonb_build_object('ok', false, 'error', w.error); end if;
  if not ask then return jsonb_build_object('ok', false, 'error', 'size'); end if;
  select * into s from public.trial_settings where id = 1;
  if not s.chat_on then return jsonb_build_object('ok', false, 'error', 'off'); end if;
  insert into public.trial_days (no, day) values (w.no, today) on conflict (no, day) do nothing;
  if d not in (today, today - 1) then return jsonb_build_object('ok', false, 'error', 'turn'); end if;
  select * into r from public.trial_days t where t.no = w.no and t.day = d;
  select coalesce(sum(t.messages), 0) m, coalesce(sum(t.calls), 0) c, coalesce(sum(t.pictures), 0) p into a from public.trial_days t where t.day = d;
  if fresh then
    if r.messages >= s.max_code or a.m >= s.max_all then return jsonb_build_object('ok', false, 'error', 'limit'); end if;
    n := r.messages + 1; steps := 1;
  else
    if r.no is null or turn_no < 1 or turn_no > r.messages then return jsonb_build_object('ok', false, 'error', 'turn'); end if;
    n := turn_no; steps := r.turns[n] + 1;
    if steps > s.max_steps then return jsonb_build_object('ok', false, 'error', 'turn'); end if;
  end if;
  if a.c >= s.max_calls then return jsonb_build_object('ok', false, 'error', 'limit'); end if;
  if pics > 0 and a.p + pics > s.max_pictures then return jsonb_build_object('ok', false, 'error', 'pictures'); end if;
  r.turns[n] := steps;
  update public.trial_days t set messages = greatest(t.messages, n), calls = t.calls + 1, pictures = t.pictures + greatest(pics, 0), turns = r.turns where t.no = w.no and t.day = d;
  return jsonb_build_object('ok', true, 'turn', jsonb_build_object('day', d, 'no', n), 'left', greatest(s.max_code - greatest(r.messages, n), 0), 'last', steps >= s.max_steps);
end $$;

-- ---------- for the owner, only in the SQL editor ----------
-- 12 random characters. No letters or digits that look alike (0 O, 1 I L, 5 S, 2 Z, 8 B, U V, G 6)
create or replace function public.trial_new_code(what text default 'friend') returns text language plpgsql set search_path = '' as
$$
declare abc constant text := 'ACDEFHJKMNPQRTVWXY34679'; b bytea; code text := ''; i int;
begin
  while length(code) < 12 loop
    b := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8'));
    for i in 0..31 loop
      if length(code) < 12 and get_byte(b, i) < 253 then code := code || substr(abc, get_byte(b, i) % 23 + 1, 1); end if;
    end loop;
  end loop;
  insert into public.trial_codes (hash, kind) values (public.trial_hash(':code:' || encode(sha256(convert_to('orion-demo:' || code, 'UTF8')), 'hex')), what);
  return substr(code, 1, 4) || '-' || substr(code, 5, 4) || '-' || substr(code, 9, 4);
end $$;

-- five codes for friends and one for tests. They are shown only this once
create or replace function public.trial_make_codes() returns table ("מי" text, "הקוד" text) language plpgsql set search_path = '' as
$$
declare i int;
begin
  if exists (select 1 from public.trial_codes) then raise exception 'כבר יש קודים. קוד נוסף: select trial_new_code();'; end if;
  for i in 1..5 loop "מי" := 'חבר ' || i; "הקוד" := public.trial_new_code('friend'); return next; end loop;
  "מי" := 'בדיקות'; "הקוד" := public.trial_new_code('test'); return next;
end $$;

create or replace view public.trial_usage with (security_invoker = true) as
  select case c.kind when 'test' then 'בדיקות (לא נספר עם החברים)' else 'חבר ' || c.no end as "מי",
    count(d.day) as "ימי שימוש", coalesce(sum(d.messages), 0) as "הודעות", max(d.day) as "שימוש אחרון",
    case when c.active then 'פעיל' else 'מבוטל' end as "הקוד"
  from public.trial_codes c left join public.trial_days d on d.no = c.no and (d.opened or d.messages > 0)
  group by c.no, c.kind, c.active order by c.kind, c.no;

create or replace function public.trial_stop(which int) returns text language plpgsql set search_path = '' as
$$ begin update public.trial_codes c set active = false where c.no = which; return case when found then 'הקוד בוטל' else 'אין קוד כזה' end; end $$;
create or replace function public.trial_chat(on_ boolean) returns text language plpgsql set search_path = '' as
$$ begin update public.trial_settings s set chat_on = on_ where s.id = 1; return case when on_ then 'הצ''אט פועל' else 'הצ''אט כבוי לכולם' end; end $$;

revoke all on public.trial_usage from public, anon, authenticated;
revoke all on function public.trial_hash(text), public.trial_who(text, text), public.trial_join(text), public.trial_open(text, text, date[]), public.trial_gate(text, text, date, int, int, boolean),
  public.trial_new_code(text), public.trial_make_codes(), public.trial_stop(int), public.trial_chat(boolean) from public, anon, authenticated, service_role;
revoke all on public.trial_codes, public.trial_days, public.trial_tries, public.trial_settings, public.trial_usage from service_role;
grant execute on function public.trial_join(text), public.trial_open(text, text, date[]), public.trial_gate(text, text, date, int, int, boolean) to service_role;
