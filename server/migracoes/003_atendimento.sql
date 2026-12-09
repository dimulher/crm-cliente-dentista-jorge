-- Histórico: tipo do registro e quem estava atendendo na hora. (A estrutura de "quem atende" está na 005.)
alter table referral_history add column if not exists kind text not null default 'etapa';
alter table referral_history add column if not exists by_attendant text;
