-- Atendimento: nomes de quem atende na clínica (a equipe usa um login só) e a etiqueta "atendida por" em cada indicação.
create table if not exists attendants (
  id serial primary key,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists attendants_name_uq on attendants (lower(btrim(name)));
alter table attendants enable row level security;

alter table referrals add column if not exists attended_by int references attendants(id) on delete set null;
alter table referrals add column if not exists attended_at timestamptz;
create index if not exists referrals_attended_by on referrals (attended_by);

-- Histórico: tipo do registro e quem estava atendendo na hora.
alter table referral_history add column if not exists kind text not null default 'etapa';
alter table referral_history add column if not exists by_attendant text;
