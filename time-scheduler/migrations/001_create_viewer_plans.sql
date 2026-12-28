create table if not exists viewer_plans (
  viewer_sub text not null,
  stage text not null,
  seed_revision integer not null,
  blocks jsonb not null,
  events jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (viewer_sub, stage)
);
