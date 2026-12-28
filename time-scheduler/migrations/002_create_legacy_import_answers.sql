create table if not exists legacy_import_answers (
  stage text not null,
  data_hash text not null,
  viewer_sub text not null,
  answer text not null,
  updated_at timestamptz not null default now(),
  primary key (stage, data_hash, viewer_sub)
);
