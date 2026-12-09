-- Quem atende passa a ser a própria pessoa da equipe (usuário), sem lista separada de nomes.
alter table referrals add column if not exists attended_user int references users(id) on delete set null;
alter table referrals add column if not exists attended_at timestamptz;
create index if not exists referrals_attended_user on referrals (attended_user);

-- Leva o que já existia (por nome) e remove a estrutura antiga. Só roda se a antiga ainda existir.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'attendants') then
    update referrals r set attended_user = u.id
      from attendants a join users u on lower(btrim(u.name)) = lower(btrim(a.name)) and u.role in ('dono','equipe')
     where r.attended_by = a.id and r.attended_user is null;
    alter table referrals drop column if exists attended_by;
    drop table attendants;
  end if;
end
$$;
