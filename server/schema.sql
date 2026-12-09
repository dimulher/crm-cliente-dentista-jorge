-- Postgres. Roda local (PGlite) e em um Postgres comum (ex.: Supabase).
create table if not exists users (
  id serial primary key,
  role text not null check (role in ('dono','equipe','indicador')),
  name text not null,
  phone text not null default '',
  phone_digits text not null default '',
  email text not null unique,
  pass_hash text not null,
  status text not null default 'pendente' check (status in ('pendente','aprovado','recusado','inativo')),
  code text unique,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by int references users(id)
);

create unique index if not exists users_indicator_phone on users (phone_digits) where role = 'indicador';

create table if not exists stages (
  id serial primary key,
  name text not null,
  kind text not null check (kind in ('inicio','andamento','pagamento','fechado','perdido')),
  position int not null
);

create table if not exists referrals (
  id serial primary key,
  indicator_id int not null references users(id),
  name text not null,
  phone text not null,
  phone_digits text not null unique,
  email text not null default '',
  stage_id int not null references stages(id),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists referral_history (
  id serial primary key,
  referral_id int not null references referrals(id) on delete cascade,
  from_stage text not null,
  to_stage text not null,
  by_user int references users(id),
  at timestamptz not null default now()
);

create table if not exists tiers (
  closed int primary key check (closed > 0),
  percent int not null check (percent between 1 and 100)
);

create table if not exists redemptions (
  id serial primary key,
  indicator_id int not null references users(id),
  percent int not null,
  by_user int references users(id),
  at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id int not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

create table if not exists settings (
  key text primary key,
  value text not null
);

-- Nada é lido direto pelo navegador: se o banco for o Supabase, a API pública fica fechada.
alter table users enable row level security;
alter table stages enable row level security;
alter table referrals enable row level security;
alter table referral_history enable row level security;
alter table tiers enable row level security;
alter table redemptions enable row level security;
alter table sessions enable row level security;
alter table settings enable row level security;
