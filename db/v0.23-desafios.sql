-- Rode no SQL Editor do Neon (uma vez).
-- v0.23: desafios ("30 dias sem X" ou "30 dias seguidos de Y")
create table if not exists public.hab_desafios (
  id           text primary key,
  user_id      text not null default (auth.user_id()),
  card_id      text not null references public.hab_cards(id) on delete cascade,
  dias         int not null check (dias between 1 and 1000),
  inicio       timestamptz not null,
  encerrado_em timestamptz
);
create index if not exists hab_desafios_user_idx on public.hab_desafios (user_id);
alter table public.hab_desafios enable row level security;
drop policy if exists dono on public.hab_desafios;
create policy dono on public.hab_desafios for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
grant select, insert, update, delete on public.hab_desafios to authenticated;
