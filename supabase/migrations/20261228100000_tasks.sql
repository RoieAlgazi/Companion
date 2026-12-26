-- Tasks. Only adds one new table and two functions; existing tables are not touched.
-- RLS is on with no policies, like the other tables: only the app5 function (service role) can reach it.
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default 'me',
  title text not null check (title <> ''),
  due date,                                 -- a day in Israel, or null for a task without a date
  notes text,
  icon text,
  remind_at timestamptz,                    -- only when an hour was asked for
  armed_at timestamptz not null default now(), -- since when the reminder counts. A reminder from before it is never sent
  recur jsonb,                              -- {unit:'day'} | {unit:'week',weekdays:[0..6]} | {unit:'month',day:1..31}. Only the nearest time exists as a row
  done_at timestamptz,
  next_id uuid,                             -- the next time that was made when this one was marked as done
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_open on public.tasks (user_id, due) where done_at is null;
create index tasks_done on public.tasks (user_id, done_at) where done_at is not null;
create index tasks_remind on public.tasks (user_id, remind_at) where done_at is null and remind_at is not null;

alter table public.tasks enable row level security;
revoke all on public.tasks from anon, authenticated;
grant select, insert, update, delete on public.tasks to service_role;

-- Marks a task as done and makes its next time in one step, so two phones never make two of them.
-- p_seen is the updated_at that p_next was worked out from. When the task was changed since, nothing happens and the caller reads it again
create function public.task_done(p_id uuid, p_seen timestamptz, p_next jsonb default null, p_user text default 'me') returns boolean
language plpgsql set search_path = '' as $$
declare t public.tasks; n uuid;
begin
  select * into t from public.tasks where id = p_id and user_id = p_user for update;
  if not found or t.done_at is not null or t.updated_at <> p_seen then return false; end if;
  if p_next is not null then
    insert into public.tasks (user_id, title, due, notes, icon, remind_at, recur)
      values (p_user, t.title, (p_next->>'due')::date, t.notes, t.icon, (p_next->>'remind_at')::timestamptz, t.recur)
      returning id into n;
  end if;
  update public.tasks set done_at = now(), next_id = n, updated_at = now() where id = p_id;
  return true;
end $$;

-- Takes the mark back. The next time that was made by the mark goes away, unless it was already changed, done or deleted:
-- then the repeating goes on (or ended) there, and this one comes back as a single task
create function public.task_reopen(p_id uuid, p_user text default 'me') returns boolean
language plpgsql set search_path = '' as $$
declare t public.tasks; n int := 1;
begin
  select * into t from public.tasks where id = p_id and user_id = p_user for update;
  if not found or t.done_at is null then return false; end if;
  if t.next_id is not null then
    delete from public.tasks where id = t.next_id and user_id = p_user and done_at is null and updated_at = created_at;
    get diagnostics n = row_count;
  end if;
  update public.tasks set done_at = null, next_id = null, recur = case when n = 0 then null else t.recur end, armed_at = now(), updated_at = now() where id = p_id;
  return true;
end $$;

revoke all on function public.task_done(uuid, timestamptz, jsonb, text), public.task_reopen(uuid, text) from public, anon, authenticated;
grant execute on function public.task_done(uuid, timestamptz, jsonb, text), public.task_reopen(uuid, text) to service_role;
