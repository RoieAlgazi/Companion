-- Notifications. Adds one empty column to events and three new tables. No existing row is changed.
-- RLS is on with no policies, like the other tables: only the app5 function (service role) can reach them.

-- minutes before the event. null = the default from the notification settings, -1 = no reminder, 1440 = the day before at the same hour
alter table public.events add column reminder integer check (reminder between -1 and 1440);

create table public.notify_settings (
  user_id text primary key default 'me',
  settings jsonb not null default '{}',     -- what is chosen in the profile
  meta jsonb not null default '{}',         -- when each kind was turned on, so nothing older is sent
  seen text,                                -- the last expenses state that was checked, so it is read again only when it changes
  updated_at timestamptz not null default now()
);
-- one phone at a time: a second icon on the same phone must not bring every notification twice
create table public.push_subscriptions (
  user_id text primary key default 'me',
  device text not null,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
-- every notification is written here before it is sent, and a key that is already here is never sent again
create table public.push_sent (
  key text primary key,
  user_id text not null default 'me',
  sent_at timestamptz not null default now()
);

alter table public.notify_settings enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.push_sent enable row level security;
revoke all on public.notify_settings, public.push_subscriptions, public.push_sent from anon, authenticated;
grant select, insert, update, delete on public.notify_settings, public.push_subscriptions, public.push_sent to service_role;

-- true only for the one caller that wrote all the keys. Two checks at the same moment: the second one gets false
create function public.push_claim(p_keys text[], p_at timestamptz) returns boolean
language plpgsql set search_path = '' as $$
declare n int;
begin
  insert into public.push_sent (key, sent_at) select k, p_at from unnest(p_keys) k order by k on conflict (key) do nothing;
  get diagnostics n = row_count;
  return n = cardinality(p_keys);
end $$;

-- the key pair of the notifications lives only in the Vault. p_new is saved only when there is none yet
create function public.push_vapid(p_new text default null) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p_new is not null then
    begin
      perform vault.create_secret(p_new, 'push_vapid');
    exception when unique_violation then null;
    end;
  end if;
  return (select decrypted_secret from vault.decrypted_secrets where name = 'push_vapid');
end $$;

-- is this the secret of the scheduled job? The secret itself never leaves the database this way
create function public.push_cron_ok(p_secret text) returns boolean
language sql security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'push_cron_secret' and decrypted_secret = p_secret)
$$;

revoke all on function public.push_claim(text[], timestamptz), public.push_vapid(text), public.push_cron_ok(text) from public, anon, authenticated;
grant execute on function public.push_claim(text[], timestamptz), public.push_vapid(text), public.push_cron_ok(text) to service_role;
