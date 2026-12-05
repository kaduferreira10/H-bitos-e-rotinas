-- v0.12: humor (check-in do dia e "como se sente depois" de um registro)
create table if not exists public.hab_humor (
  id          text primary key,
  user_id     text not null default (auth.user_id()),
  card_id     text references public.hab_cards(id) on delete cascade,
  registro_id text references public.hab_registros(id) on delete cascade,
  ts          timestamptz not null default now(),
  mood        int not null check (mood between 1 and 5)
);
create index if not exists hab_humor_user_idx on public.hab_humor (user_id, ts);
alter table public.hab_humor enable row level security;
drop policy if exists dono on public.hab_humor;
create policy dono on public.hab_humor for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
grant select, insert, update, delete on public.hab_humor to authenticated;
