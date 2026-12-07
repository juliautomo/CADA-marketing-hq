-- PIN brute-force rate limiting table
create table if not exists cada_login_attempts (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references cada_clients(id) on delete cascade,
  success     boolean not null default false,
  ip          text,
  attempted_at timestamptz not null default now()
);

-- Index for fast rate-limit queries (client + failed + recent)
create index if not exists cada_login_attempts_client_time
  on cada_login_attempts (client_id, success, attempted_at desc);

-- Auto-purge rows older than 24 hours to keep the table small
-- (Vercel cron or pg_cron; alternatively let the app handle cleanup)
-- For now, the query window is 15 min so old rows are harmless.
