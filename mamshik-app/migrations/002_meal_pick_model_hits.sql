create table if not exists meal_pick_model_hits (
  id bigserial primary key,
  caller_key text not null,
  created_at timestamptz not null default now()
);

create index if not exists meal_pick_model_hits_caller_idx
  on meal_pick_model_hits (caller_key, created_at desc);
