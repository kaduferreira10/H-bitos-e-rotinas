-- v0.27 (Norte): identidade, metas com etapas, tarefas e revisões semanais.
-- Só acrescenta tabelas e colunas: nenhum dado existente é alterado ou apagado.

create table if not exists public.hab_identidade (
  id            text primary key,
  user_id       text not null default (auth.user_id()),
  secao         text not null,              -- quem_sou | de_onde_vim | quero_ser | padroes | valor | afirmacao | direcao
  pergunta      text,                       -- a pergunta respondida (ou a área, em "direcao")
  texto         text not null,
  diario        boolean not null default false, -- aparece no painel Hoje
  ordem         int not null default 0,
  atualizado_em timestamptz not null default now()
);

create table if not exists public.hab_objetivos (
  id            text primary key,
  user_id       text not null default (auth.user_id()),
  titulo        text not null,
  descricao     text,
  area          text,
  resultado     text,
  prioridade    text not null default 'media' check (prioridade in ('alta','media','baixa')),
  ordem         int not null default 0,
  foco          boolean not null default false,
  status        text not null default 'andamento' check (status in ('nao_iniciada','andamento','concluida','pausada','cancelada')),
  inicio        date,
  prazo         date,
  progresso     int check (progresso between 0 and 100),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  concluido_em  timestamptz
);

create table if not exists public.hab_etapas (
  id          text primary key,
  user_id     text not null default (auth.user_id()),
  objetivo_id text not null references public.hab_objetivos(id) on delete cascade,
  titulo      text not null,
  ordem       int not null default 0,
  feito_em    timestamptz
);

create table if not exists public.hab_tarefas (
  id          text primary key,
  user_id     text not null default (auth.user_id()),
  titulo      text not null,
  data        date,
  prioridade  text not null default 'media' check (prioridade in ('alta','media','baixa')),
  objetivo_id text,                          -- meta ligada (opcional)
  feito_em    timestamptz,
  criado_em   timestamptz not null default now()
);

create table if not exists public.hab_revisoes (
  id        text primary key,
  user_id   text not null default (auth.user_id()),
  semana    date not null,                   -- segunda-feira da semana revisada
  respostas jsonb not null default '{}',
  criado_em timestamptz not null default now()
);

-- hábitos ligados a uma meta e a um valor
alter table public.hab_cards add column if not exists objetivo_id text;
alter table public.hab_cards add column if not exists valor text;

create index if not exists hab_identidade_user_idx on public.hab_identidade (user_id);
create index if not exists hab_objetivos_user_idx  on public.hab_objetivos (user_id);
create index if not exists hab_etapas_user_idx     on public.hab_etapas (user_id);
create index if not exists hab_tarefas_user_idx    on public.hab_tarefas (user_id, data);
create index if not exists hab_revisoes_user_idx   on public.hab_revisoes (user_id);

alter table public.hab_identidade enable row level security;
alter table public.hab_objetivos  enable row level security;
alter table public.hab_etapas     enable row level security;
alter table public.hab_tarefas    enable row level security;
alter table public.hab_revisoes   enable row level security;

drop policy if exists dono on public.hab_identidade;
drop policy if exists dono on public.hab_objetivos;
drop policy if exists dono on public.hab_etapas;
drop policy if exists dono on public.hab_tarefas;
drop policy if exists dono on public.hab_revisoes;
create policy dono on public.hab_identidade for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_objetivos  for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_etapas     for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_tarefas    for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_revisoes   for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());

grant select, insert, update, delete on public.hab_identidade, public.hab_objetivos, public.hab_etapas, public.hab_tarefas, public.hab_revisoes to authenticated;
