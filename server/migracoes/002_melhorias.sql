-- Melhorias do banco, só acrescenta. NÃO foi executado ainda: rodar no SQL Editor do Supabase depois da aprovação.
-- Seguro rodar mais de uma vez.

-- 1. Índices para as consultas do CRM e do painel, e para as chaves entre tabelas (aviso do Supabase).
create index if not exists referrals_indicator_updated_id on referrals (indicator_id, updated_at desc, id desc);
create index if not exists referrals_updated_id on referrals (updated_at desc, id desc);
create index if not exists referrals_stage_id on referrals (stage_id);
create index if not exists referral_history_referral_id_id on referral_history (referral_id, id desc);
create index if not exists referral_history_by_user on referral_history (by_user);
create index if not exists redemptions_indicator_id on redemptions (indicator_id);
create index if not exists redemptions_by_user on redemptions (by_user);
create index if not exists sessions_user_id on sessions (user_id);
create index if not exists sessions_expires_at on sessions (expires_at);
create index if not exists users_approved_by on users (approved_by);
create index if not exists users_created_id on users (created_at desc, id desc);

-- 2. E-mail único sem diferenciar maiúscula de minúscula.
create unique index if not exists users_email_normalized_uq on users (lower(btrim(email)));

-- 3. updated_at sempre atualizado, inclusive ao salvar anotação.
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists referrals_set_updated_at on referrals;
create trigger referrals_set_updated_at before update on referrals
  for each row execute function set_updated_at();

-- 4. Registro do consentimento (data e versão do texto aceito). O programa precisa passar a gravar esses campos.
alter table users add column if not exists consented_at timestamptz;
alter table users add column if not exists consent_version text;
alter table referrals add column if not exists consented_at timestamptz;
alter table referrals add column if not exists consent_version text;

-- 5. Baixa de desconto dentro de 1 a 100.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'redemptions_percent_chk') then
    alter table redemptions add constraint redemptions_percent_chk check (percent between 1 and 100);
  end if;
end
$$;
