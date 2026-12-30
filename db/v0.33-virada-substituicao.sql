-- v0.33: VIRADA, fase 2 (substituição). Só cria tabelas novas; pode rodar mais de uma vez.
-- A coluna hab_vir_vontades.estrategia (fase 1) passa a guardar o id da estratégia usada.

-- Estratégias para atravessar a vontade. A taxa de sucesso é calculada no app a partir das vontades.
create table if not exists public.hab_vir_estrategias (
  id          text primary key,
  user_id     text not null default (auth.user_id()),
  titulo      text not null,
  tipo        text not null default 'substituir' check (tipo in ('substituir','adiar','sair','ligar','respirar')),
  descricao   text,
  gatilho_ids text[] not null default '{}',
  ativo       boolean not null default true,
  ordem       int not null default 0,
  criado_em   timestamptz not null default now()
);

-- Bebidas: só as personalizadas e as favoritas. O catálogo base fica no app.
create table if not exists public.hab_vir_bebidas (
  id             text primary key,
  user_id        text not null default (auth.user_id()),
  nome           text not null,
  emoji          text,
  tipo           text not null check (tipo in ('alcoolica','sem_alcool')),
  ml             numeric check (ml >= 0),
  teor           numeric check (teor between 0 and 100),
  preco          numeric check (preco >= 0),
  favorita       boolean not null default false,
  alternativa_de text,
  criado_em      timestamptz not null default now()
);

create index if not exists hab_vir_estrategias_user_idx on public.hab_vir_estrategias (user_id);
create index if not exists hab_vir_bebidas_user_idx     on public.hab_vir_bebidas (user_id);

alter table public.hab_vir_estrategias enable row level security;
alter table public.hab_vir_bebidas     enable row level security;

drop policy if exists dono on public.hab_vir_estrategias;
drop policy if exists dono on public.hab_vir_bebidas;
create policy dono on public.hab_vir_estrategias for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_vir_bebidas     for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());

grant select, insert, update, delete on public.hab_vir_estrategias, public.hab_vir_bebidas to authenticated;
