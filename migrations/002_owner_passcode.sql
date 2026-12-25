create table if not exists owner_credentials (
  id integer primary key,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists app_secrets (
  id text primary key,
  secret text not null,
  created_at timestamptz not null default now()
);

alter table pc_link_sessions add column if not exists token_hash text;

create unique index if not exists pc_link_sessions_token_hash_idx
  on pc_link_sessions (token_hash);
