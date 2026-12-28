create table if not exists users (
  id text primary key,
  stage text not null,
  google_sub text not null,
  email text not null,
  email_key text not null,
  name text not null default '',
  created_at timestamptz not null default now(),
  unique (stage, google_sub)
);

create table if not exists sessions (
  token_hash text primary key,
  user_id text not null references users (id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_user on sessions (user_id);

create table if not exists shares (
  id text primary key,
  stage text not null,
  owner_id text not null references users (id) on delete cascade,
  kind text not null,
  item_id text not null default '',
  email text not null,
  email_key text not null,
  member_id text references users (id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  unique (owner_id, kind, item_id, email_key)
);
create index if not exists shares_email on shares (stage, email_key);
create index if not exists shares_member on shares (member_id);

create table if not exists messages (
  id bigserial primary key,
  thread text not null,
  author_id text not null references users (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists messages_thread on messages (thread, id);
create index if not exists messages_author on messages (author_id, created_at);

create table if not exists thread_reads (
  user_id text not null references users (id) on delete cascade,
  thread text not null,
  last_id bigint not null,
  primary key (user_id, thread)
);

create table if not exists plan_links (
  stage text not null,
  viewer_sub text not null,
  user_id text not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (stage, viewer_sub)
);
