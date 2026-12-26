-- The connection to Claude. Only adds two new tables and seven functions; existing tables are not touched.
-- RLS is on with no policies, like the other tables: only the server functions (service role) can reach them.
-- The sign-in itself is Supabase Auth. Here is only which one sign-in is allowed, and what was written through it.

-- one row: the connection. A key that Supabase signed is not enough, it also has to belong to this session
create table public.claude_link (
  user_id text primary key default 'me',
  session_id uuid,                          -- the one session of Claude that is allowed. null = not connected
  linked_at timestamptz,
  used_at timestamptz,
  window_at timestamptz,                    -- "allow a new connection" was tapped in the profile. Counts for 10 minutes and for one connection
  can_write boolean not null default true
);
-- what Claude wrote, for the list in the profile and for the notifications
create table public.claude_log (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default 'me',
  at timestamptz not null default now(),
  kind text not null check (kind in ('expense', 'event', 'task', 'tick', 'undo')),
  item text,                                -- the id of what was written
  what jsonb not null default '{}',         -- name, amount and time, as they were saved
  ok boolean,                               -- true: it was read back from the database. null: nobody knows yet
  undone_at timestamptz,
  told_at timestamptz                       -- a notification was sent about it
);
create index claude_log_at on public.claude_log (user_id, at desc);

alter table public.claude_link enable row level security;
alter table public.claude_log enable row level security;
revoke all on public.claude_link, public.claude_log from anon, authenticated;
grant select, insert, update, delete on public.claude_link, public.claude_log to service_role;

-- the only app that may connect: its one return address is the official one of Claude
create function public.claude_client(p_client uuid default null) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.oauth_clients
    where deleted_at is null and redirect_uris = 'https://claude.ai/api/mcp/auth_callback' and (p_client is null or id = p_client)
    order by created_at desc limit 1
$$;

-- for the card in the profile. `client` is the public id that is pasted in Claude
create function public.claude_state(p_user text default 'me') returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'connected', s.id is not null, 'linked_at', case when s.id is not null then l.linked_at end, 'used_at', l.used_at,
    'window_until', case when l.window_at > clock_timestamp() - interval '10 minutes' then l.window_at + interval '10 minutes' end,
    'can_write', coalesce(l.can_write, true), 'client', public.claude_client())
  from (select 1) x left join public.claude_link l on l.user_id = p_user
    left join auth.sessions s on s.id = l.session_id and s.oauth_client_id is not null and (s.not_after is null or s.not_after > clock_timestamp())
$$;

-- Opens the 10 minutes. Old approvals are forgotten, so the approval screen is always shown and an approval from before never counts.
-- A sign-in that still waits for an approval stays, so it does not matter if Claude or the profile was opened first
create function public.claude_window(p_user text default 'me') returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.oauth_authorizations where status <> 'pending';
  delete from auth.oauth_consents;
  insert into public.claude_link (user_id, window_at) values (p_user, clock_timestamp())
    on conflict (user_id) do update set window_at = excluded.window_at;
end $$;

-- Is this sign-in request one that may be approved now? For the approval screen, before anything is approved.
-- An approval from a try that did not finish is forgotten, otherwise Supabase would approve this one without asking
create function public.claude_request(p_auth text, p_resource text, p_user text default 'me') returns text
language plpgsql security definer set search_path = '' as $$
declare a auth.oauth_authorizations;
begin
  select * into a from auth.oauth_authorizations where authorization_id = p_auth and status = 'pending' and expires_at > clock_timestamp();
  if not found then return 'expired'; end if;
  if public.claude_client(a.client_id) is null or a.redirect_uri <> 'https://claude.ai/api/mcp/auth_callback'
    or a.code_challenge_method::text <> 's256' or coalesce(a.resource, p_resource) <> p_resource then return 'other'; end if;
  if not exists (select 1 from public.claude_link where user_id = p_user and window_at > clock_timestamp() - interval '10 minutes') then return 'window'; end if;
  delete from auth.oauth_consents;
  return 'ok';
end $$;

-- Every request of Claude passes here, after its key was checked. The session has to be alive, of the owner and of Claude, and it has to be
-- the connected one. A new session is connected only when it was both approved and made inside the 10 minutes, and it uses them up
create function public.claude_check(p_owner uuid, p_session uuid, p_client uuid, p_user text default 'me') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.claude_link; s auth.sessions;
begin
  select * into s from auth.sessions
    where id = p_session and user_id = p_owner and oauth_client_id = p_client and (not_after is null or not_after > clock_timestamp());
  if not found or public.claude_client(p_client) is null then return '{"ok":false}'; end if;
  select * into l from public.claude_link where user_id = p_user for update;
  if not found then return '{"ok":false}'; end if;
  if l.session_id is distinct from p_session then
    if l.window_at is null or s.created_at < l.window_at or s.created_at >= l.window_at + interval '10 minutes'
      or not exists (select 1 from auth.oauth_consents c where c.user_id = p_owner and c.client_id = p_client and c.revoked_at is null
        and c.granted_at >= l.window_at and c.granted_at < l.window_at + interval '10 minutes')
    then return '{"ok":false}'; end if;
    update public.claude_link set session_id = p_session, linked_at = clock_timestamp(), window_at = null where user_id = p_user;
  end if;
  update public.claude_link set used_at = clock_timestamp() where user_id = p_user;
  return jsonb_build_object('ok', true, 'write', l.can_write);
end $$;

-- Disconnects. The next request is already refused, and the keys can not be renewed
create function public.claude_cut(p_user text default 'me') returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.claude_link set session_id = null, linked_at = null, window_at = null where user_id = p_user;
  delete from auth.oauth_authorizations;
  delete from auth.oauth_consents;
  delete from auth.sessions where oauth_client_id is not null;
end $$;

-- The limits and the repeated request, in one step. p_said null: only counts a call of any tool, up to 120 an hour.
-- Otherwise it is something to write: up to 20 an hour and 60 a day, and the same words within 10 minutes are the same request,
-- unless that one failed or was taken back
create function public.claude_begin(p_said text default null, p_user text default 'me') returns jsonb
language plpgsql set search_path = '' as $$
declare r public.quick_requests; h int; d int; t timestamptz := clock_timestamp();
begin
  perform pg_advisory_xact_lock(hashtext('quick:' || p_user || ':claude'));
  delete from public.quick_requests where user_id = p_user and at < t - interval '1 day';
  if p_said is null then
    select count(*) into h from public.quick_requests where user_id = p_user and source = 'claude-call' and at > t - interval '1 hour';
    if h >= 120 then return '{"state":"limit","per":"calls"}'; end if;
    insert into public.quick_requests (user_id, source, at, status, done_at) values (p_user, 'claude-call', t, 'done', t);
    return '{"state":"ok"}';
  end if;
  select * into r from public.quick_requests
    where user_id = p_user and source = 'claude' and said = p_said and at > t - interval '10 minutes' and undone_at is null
      and (status = 'working' or actions @> '[{"ok":true}]' or actions @? '$[*] ? (!exists(@.ok))') order by at desc limit 1;
  if found then return jsonb_build_object('state', 'again', 'id', r.id, 'at', r.at); end if;
  select count(*) filter (where at > t - interval '1 hour'), count(*) into h, d from public.quick_requests
    where user_id = p_user and source = 'claude' and (status = 'working' or actions @> '[{"ok":true}]' or actions @? '$[*] ? (!exists(@.ok))');
  if h >= 20 then return '{"state":"limit","per":"hour"}'; end if;
  if d >= 60 then return '{"state":"limit","per":"day"}'; end if;
  insert into public.quick_requests (user_id, source, at, said) values (p_user, 'claude', t, p_said) returning * into r;
  return jsonb_build_object('state', 'new', 'id', r.id);
end $$;

revoke all on function public.claude_client(uuid), public.claude_state(text), public.claude_window(text), public.claude_request(text, text, text),
  public.claude_check(uuid, uuid, uuid, text), public.claude_cut(text), public.claude_begin(text, text) from public, anon, authenticated;
grant execute on function public.claude_client(uuid), public.claude_state(text), public.claude_window(text), public.claude_request(text, text, text),
  public.claude_check(uuid, uuid, uuid, text), public.claude_cut(text), public.claude_begin(text, text) to service_role;
