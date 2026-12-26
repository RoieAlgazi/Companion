-- Quick entry from outside the app (now: the iPhone shortcut). Only adds two new tables and one function; existing tables are not touched.
-- RLS is on with no policies, like the other tables: only the app5 function (service role) can reach them.

-- the key of the iPhone shortcut, one at a time. Only the SHA-256 of the key is kept, so the key itself can never be read back
create table public.quick_keys (
  user_id text primary key default 'me',
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  used_at timestamptz
);
-- the last requests: for a repeated request, a question that waits for an answer, the undo and the hourly limit.
-- Rows older than a day are deleted by quick_begin
create table public.quick_requests (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default 'me',
  source text not null,                     -- who asked: 'siri'. The limit, the repeats and the undo are separate for each one
  at timestamptz not null default now(),
  said text,                                -- without punctuation, to recognise the same sentence. null = the test button
  status text not null default 'working' check (status in ('working', 'done')),
  hits int not null default 1,              -- how many times the same request was sent
  reply text,
  ask jsonb,                                -- the question that waits for an answer: {turns, at}
  actions jsonb not null default '[]',      -- ids of what was added: {type, id, ok}
  done_at timestamptz,
  undone_at timestamptz
);
create index quick_requests_user_at on public.quick_requests (user_id, source, at desc);

alter table public.quick_keys enable row level security;
alter table public.quick_requests enable row level security;
revoke all on public.quick_keys, public.quick_requests from anon, authenticated;
grant select, insert, update, delete on public.quick_keys, public.quick_requests to service_role;

-- Checks the limit and the repeated request in one step. Requests of the same source wait for each other here,
-- so the same sentence that arrives twice at the same moment is always written once
create function public.quick_begin(p_source text, p_said text, p_limit int, p_user text default 'me') returns jsonb
language plpgsql set search_path = '' as $$
declare
  r public.quick_requests; prev public.quick_requests; n int;
begin
  perform pg_advisory_xact_lock(hashtext('quick:' || p_user || ':' || p_source));
  delete from public.quick_requests where user_id = p_user and at < clock_timestamp() - interval '1 day';
  select coalesce(sum(hits), 0) into n from public.quick_requests
    where user_id = p_user and source = p_source and at > clock_timestamp() - interval '1 hour';
  if n >= p_limit then return '{"state":"limit"}'; end if;
  if p_said is not null then
    select * into r from public.quick_requests
      where user_id = p_user and source = p_source and said = p_said and at > clock_timestamp() - interval '20 seconds' order by at desc limit 1;
    if found then
      update public.quick_requests set hits = hits + 1 where id = r.id;
      return jsonb_build_object('state', 'again', 'id', r.id);
    end if;
    select * into prev from public.quick_requests where user_id = p_user and source = p_source and said is not null order by at desc limit 1;
  end if;
  insert into public.quick_requests (user_id, source, at, said, status, done_at)
    values (p_user, p_source, clock_timestamp(), p_said, case when p_said is null then 'done' else 'working' end, case when p_said is null then clock_timestamp() end)
    returning * into r;
  return jsonb_build_object('state', 'new', 'id', r.id, 'ask', prev.ask);
end $$;
revoke all on function public.quick_begin(text, text, int, text) from public, anon, authenticated;
grant execute on function public.quick_begin(text, text, int, text) to service_role;
