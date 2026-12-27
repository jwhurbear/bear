create table if not exists gov_recipe_cache (
  seq text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);

create table if not exists gov_fetch_meta (
  id integer primary key,
  source text not null,
  fetched_at timestamptz not null,
  recipe_count integer not null,
  note text not null default ''
);

create table if not exists shared_recipes (
  id text primary key,
  nickname text not null,
  title text not null,
  age_note text not null default '',
  ingredients text not null,
  steps text not null,
  allergy_notes text not null default '',
  photo_mime text,
  photo_bytes bytea,
  created_at timestamptz not null default now()
);

create table if not exists shared_comments (
  id text primary key,
  recipe_id text not null references shared_recipes (id),
  nickname text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists shared_recipes_created_at_idx
  on shared_recipes (created_at desc);

create index if not exists shared_comments_recipe_id_idx
  on shared_comments (recipe_id, created_at);
