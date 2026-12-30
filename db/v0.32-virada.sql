-- v0.32: VIRADA, fase 1 (gatilhos, vontades e episódios de consumo).
-- Só acrescenta tabelas; não altera nem apaga nada do que existe. Pode ser rodado mais de uma vez.

-- Catálogo de gatilhos de cada pessoa (começa com os gatilhos que o app já usava).
create table if not exists public.hab_vir_gatilhos (
  id         text primary key,
  user_id    text not null default (auth.user_id()),
  nome       text not null,
  emoji      text,
  categoria  text not null default 'outro',
  ativo      boolean not null default true,
  ordem      int not null default 0,
  criado_em  timestamptz not null default now()
);

-- Episódio de VONTADE: a vontade de beber, com ou sem consumo depois.
create table if not exists public.hab_vir_vontades (
  id           text primary key,
  user_id      text not null default (auth.user_id()),
  card_id      text not null references public.hab_cards(id) on delete cascade,
  ts           timestamptz not null default now(),
  intensidade  int not null check (intensidade between 0 and 10),
  gatilho_ids  text[] not null default '{}',
  local        text,
  companhia    text,
  humor        int check (humor between 1 and 5),
  estrategia   text,
  duracao_min  int check (duracao_min >= 0),
  resultado    text check (resultado in ('resisti','reduzi','bebi')),
  resolvido_em timestamptz,
  registro_id  text references public.hab_registros(id) on delete set null,
  nota         text
);

-- Episódio de CONSUMO: detalhes de um registro do card de bebida (1 para 1 com hab_registros).
-- O registro continua sendo a fonte dos "dias sem", gastos, desafios e metas.
create table if not exists public.hab_vir_episodios (
  id            text primary key,
  user_id       text not null default (auth.user_id()),
  registro_id   text not null unique references public.hab_registros(id) on delete cascade,
  card_id       text not null references public.hab_cards(id) on delete cascade,
  doses         numeric check (doses >= 0),
  bebida        text,
  planejado     boolean,
  vontade_antes int check (vontade_antes between 0 and 10),
  local         text,
  companhia     text,
  gatilho_ids   text[] not null default '{}',
  criado_em     timestamptz not null default now()
);

create index if not exists hab_vir_gatilhos_user_idx  on public.hab_vir_gatilhos (user_id);
create index if not exists hab_vir_vontades_user_idx  on public.hab_vir_vontades (user_id, ts);
create index if not exists hab_vir_episodios_user_idx on public.hab_vir_episodios (user_id);

alter table public.hab_vir_gatilhos  enable row level security;
alter table public.hab_vir_vontades  enable row level security;
alter table public.hab_vir_episodios enable row level security;

drop policy if exists dono on public.hab_vir_gatilhos;
drop policy if exists dono on public.hab_vir_vontades;
drop policy if exists dono on public.hab_vir_episodios;
create policy dono on public.hab_vir_gatilhos  for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_vir_vontades  for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_vir_episodios for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());

grant select, insert, update, delete on public.hab_vir_gatilhos, public.hab_vir_vontades, public.hab_vir_episodios to authenticated;
