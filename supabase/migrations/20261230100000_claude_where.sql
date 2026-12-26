-- Repairs three functions of the connection to Claude. The API of Supabase refuses a DELETE without a WHERE, also inside a function,
-- so "allow a new connection", the approval screen and "disconnect" failed. Only the text of the functions changes: no table and no row is touched.

create or replace function public.claude_window(p_user text default 'me') returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from auth.oauth_authorizations where status <> 'pending';
  delete from auth.oauth_consents where id is not null;
  insert into public.claude_link (user_id, window_at) values (p_user, clock_timestamp())
    on conflict (user_id) do update set window_at = excluded.window_at;
end $$;

create or replace function public.claude_request(p_auth text, p_resource text, p_user text default 'me') returns text
language plpgsql security definer set search_path = '' as $$
declare a auth.oauth_authorizations;
begin
  select * into a from auth.oauth_authorizations where authorization_id = p_auth and status = 'pending' and expires_at > clock_timestamp();
  if not found then return 'expired'; end if;
  if public.claude_client(a.client_id) is null or a.redirect_uri <> 'https://claude.ai/api/mcp/auth_callback'
    or a.code_challenge_method::text <> 's256' or coalesce(a.resource, p_resource) <> p_resource then return 'other'; end if;
  if not exists (select 1 from public.claude_link where user_id = p_user and window_at > clock_timestamp() - interval '10 minutes') then return 'window'; end if;
  delete from auth.oauth_consents where id is not null;
  return 'ok';
end $$;

create or replace function public.claude_cut(p_user text default 'me') returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.claude_link set session_id = null, linked_at = null, window_at = null where user_id = p_user;
  delete from auth.oauth_authorizations where id is not null;
  delete from auth.oauth_consents where id is not null;
  delete from auth.sessions where oauth_client_id is not null;
end $$;
