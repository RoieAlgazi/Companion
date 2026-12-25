-- Weekly and monthly summaries. Only adds a new table; existing tables are not touched.
-- RLS is on with no policies, like the other tables: only the app5 function (service role) can reach it.
create table public.summaries (
  user_id text not null default 'me',
  kind text not null check (kind in ('week', 'month')),
  period text not null check (period ~ '^\d{4}-\d{2}(-\d{2})?$'), -- a month: YYYY-MM. A week: the date of its Sunday
  data jsonb not null default '{}',         -- the numbers, written again when the summary is opened
  marks jsonb not null default '{}',        -- what was marked by hand as exceptional or not
  tip jsonb,                                -- the suggestion, and the totals it was written from
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, period)
);

alter table public.summaries enable row level security;
revoke all on public.summaries from anon, authenticated;
grant select, insert, update, delete on public.summaries to service_role;
