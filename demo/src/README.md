# Orion trial

`demo/` is made from `companion.html`, `expenses.html` and the server code of `app5`. Do not edit the files in `demo/` by hand.

- `npm ci && npm run build` writes `demo/index.html`, `demo/expenses.html`, `demo/engine.js`, `demo/money.js`, `demo/manifest.webmanifest` and `supabase/functions/demo/tools.js`. A change in the app reaches the trial only after a build, and the build stops when a line that it replaces is not there any more.
- `src/page.mjs` says what is different, `src/app.js` is only the trial, `src/engine/` runs on the phone instead of the server.
- `src/server.mjs` holds the public address of the trial's server. Empty = no chat, everything else works.
- When the shape of the saved data changes: raise `DATA_VERSION` in `src/engine/migrate.js` and add a step. Data is never deleted by an update.
- Server: `supabase/functions/demo` and `supabase/demo/setup.sql`, in a Supabase project of their own. Never in the project of the app itself.
- Tests: `npm test`. With an empty Postgres that has the roles `anon`, `authenticated`, `service_role`: `PG=… node test/server.mjs`, and after `setup.sql` `PG=… node test/browser.mjs`.
