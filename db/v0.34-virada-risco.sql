-- v0.34: VIRADA, fase 3 (situações de risco). Só cria tabelas novas; pode rodar mais de uma vez.
-- Nenhuma tabela existente é alterada. O lembrete da rotina usa hab_lembretes (id começando com "v:pos:").

-- Modo bar: uma saída com limite de doses combinado antes.
create table if not exists public.hab_vir_bar_sessoes (
  id          text primary key,
  user_id     text not null default (auth.user_id()),
  card_id     text not null references public.hab_cards(id) on delete cascade,
  inicio      timestamptz not null default now(),
  fim         timestamptz,
  local       text,
  limite_doses numeric not null default 2 check (limite_doses >= 0),
  doses       numeric not null default 0 check (doses >= 0),
  sem_alcool  int not null default 0 check (sem_alcool >= 0),
  bebida      text,
  preco_dose  numeric check (preco_dose >= 0),
  registro_id text references public.hab_registros(id) on delete set null,
  resultado   text check (resultado in ('dentro','passou')),
  nota        text
);

-- Rotina pós-trabalho: a sequência e o horário.
create table if not exists public.hab_vir_rotinas (
  id          text primary key,
  user_id     text not null default (auth.user_id()),
  nome        text not null default 'Pós-trabalho',
  inicio      time not null default '18:00',
  dias        int[] not null default '{1,2,3,4,5}',
  passos      text[] not null default '{}',
  ativo       boolean not null default true,
  lembrete_id text,
  criado_em   timestamptz not null default now()
);

-- O que foi feito da rotina em cada dia (id = "<rotina>:<dia>").
create table if not exists public.hab_vir_rotina_dias (
  id        text primary key,
  user_id   text not null default (auth.user_id()),
  rotina_id text not null references public.hab_vir_rotinas(id) on delete cascade,
  dia       date not null,
  feitos    text[] not null default '{}',
  unique (rotina_id, dia)
);

create index if not exists hab_vir_bar_sessoes_user_idx  on public.hab_vir_bar_sessoes (user_id, inicio);
create index if not exists hab_vir_rotinas_user_idx      on public.hab_vir_rotinas (user_id);
create index if not exists hab_vir_rotina_dias_user_idx  on public.hab_vir_rotina_dias (user_id, dia);

alter table public.hab_vir_bar_sessoes enable row level security;
alter table public.hab_vir_rotinas     enable row level security;
alter table public.hab_vir_rotina_dias enable row level security;

drop policy if exists dono on public.hab_vir_bar_sessoes;
drop policy if exists dono on public.hab_vir_rotinas;
drop policy if exists dono on public.hab_vir_rotina_dias;
create policy dono on public.hab_vir_bar_sessoes for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_vir_rotinas     for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_vir_rotina_dias for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());

grant select, insert, update, delete on public.hab_vir_bar_sessoes, public.hab_vir_rotinas, public.hab_vir_rotina_dias to authenticated;
