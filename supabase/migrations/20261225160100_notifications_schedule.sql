-- The check that runs every minute, also when the app is closed. Run only after app5 with the notifications is deployed.
-- Needs one more Vault secret that is not written here: app5_url, the address of the app5 function.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- a random secret, made inside the database and never shown
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'push_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_cron_secret');
  end if;
end $$;

-- nothing is called while no phone is registered
select cron.schedule('notify-every-minute', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app5_url'),
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000)
  where exists (select 1 from public.push_subscriptions)
$$);

-- keeps the logs small. 70 days, because a budget notification is sent once a month
select cron.schedule('notify-cleanup', '30 1 * * *', $$
  delete from public.push_sent where sent_at < now() - interval '70 days';
  delete from cron.job_run_details where end_time < now() - interval '3 days';
$$);
