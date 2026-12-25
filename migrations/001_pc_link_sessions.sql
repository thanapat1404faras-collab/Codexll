create table if not exists pc_link_sessions (
  owner_sub text primary key,
  pair_code text not null unique,
  device_token text not null unique,
  pc_name text not null default '',
  last_seen bigint not null default 0,
  running_apps jsonb not null default '[]'::jsonb,
  installed_apps jsonb not null default '[]'::jsonb,
  queue jsonb not null default '[]'::jsonb,
  results jsonb not null default '[]'::jsonb,
  telemetry jsonb
);
