-- Limite de tentativas guardado no banco (a hospedagem em funções não tem memória compartilhada entre pedidos).
create table if not exists rate_limits (
  key text primary key,
  hits int not null,
  reset_at timestamptz not null
);
alter table rate_limits enable row level security;
create index if not exists rate_limits_reset_at on rate_limits (reset_at);
