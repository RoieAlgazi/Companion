-- Chat history and automatic backups. Only adds new tables; existing tables are not touched.
-- RLS is on with no policies, like the other tables: only the app5 function (service role) can reach them.

create table public.chat_messages (
  id text primary key,                      -- made on the phone from time + role + text, so a re-upload is never a duplicate
  user_id text not null default 'me',
  t timestamptz not null,                   -- when the message was written, by the phone's clock
  role text not null check (role in ('user', 'assistant', 'wipe')), -- 'wipe' marks "history deleted up to t"
  text text not null default '',
  created_at timestamptz not null default now()
);
create index chat_messages_user_t on public.chat_messages (user_id, t desc);

create table public.backups (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default 'me',
  created_at timestamptz not null default now(),
  reason text not null check (reason in ('daily', 'manual', 'before_import', 'before_reset', 'before_restore')),
  day date,                                 -- set only on daily backups
  info jsonb not null default '{}',         -- counts for the list in the profile
  data jsonb not null,                      -- events, state, memories, settings
  unique (user_id, day)                     -- one daily backup per day
);
create index backups_user_created on public.backups (user_id, created_at desc);

alter table public.chat_messages enable row level security;
alter table public.backups enable row level security;
revoke all on public.chat_messages, public.backups from anon, authenticated;
grant select, insert, update, delete on public.chat_messages, public.backups to service_role;
