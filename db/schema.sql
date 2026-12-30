-- Hábitos e Rotinas — cole no SQL Editor do Neon (projeto "Hábitos e rotinas").
-- Requer Neon Auth e Data API ativados (eles criam a função auth.user_id()).

create table if not exists public.hab_cards (
  id          text primary key,
  user_id     text not null default (auth.user_id()),
  emoji       text,
  name        text not null,
  kind        text not null check (kind in ('vicio','habito_ruim','habito','rotina')),
  level       int  not null default 3 check (level between 1 and 5),
  goal        text not null default 'reduzir',
  unit        text not null default 'vez',
  cost        numeric(12,2) not null default 0,
  daily_limit numeric,
  health      int  not null default 0 check (health between 0 and 5),
  why         text,
  created_at  timestamptz not null default now()
);

create table if not exists public.hab_registros (
  id       text primary key,
  user_id  text not null default (auth.user_id()),
  card_id  text not null references public.hab_cards(id) on delete cascade,
  ts       timestamptz not null default now(),
  qty      numeric not null default 1,
  cost     numeric(12,2),
  note     text
);

create table if not exists public.hab_reflexoes (
  id       text primary key,
  user_id  text not null default (auth.user_id()),
  card_id  text references public.hab_cards(id) on delete set null,
  ts       timestamptz not null default now(),
  mood     int not null default 3 check (mood between 1 and 5),
  text     text not null
);

create index if not exists hab_cards_user_idx     on public.hab_cards (user_id);
create index if not exists hab_registros_user_idx on public.hab_registros (user_id, ts);
create index if not exists hab_reflexoes_user_idx on public.hab_reflexoes (user_id, ts);

-- Cada pessoa só enxerga e altera os próprios dados.
alter table public.hab_cards     enable row level security;
alter table public.hab_registros enable row level security;
alter table public.hab_reflexoes enable row level security;

drop policy if exists dono on public.hab_cards;
drop policy if exists dono on public.hab_registros;
drop policy if exists dono on public.hab_reflexoes;
create policy dono on public.hab_cards     for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_registros for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_reflexoes for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());

grant select, insert, update, delete on public.hab_cards, public.hab_registros, public.hab_reflexoes to authenticated;

-- v0.4: metas com recompensa
create table if not exists public.hab_metas (
  id            text primary key,
  user_id       text not null default (auth.user_id()),
  card_id       text references public.hab_cards(id) on delete cascade,
  type          text not null check (type in ('economia','dias_sem','vezes')),
  target        numeric not null,
  baseline_week numeric,
  reward        text not null,
  reward_emoji  text,
  started_at    timestamptz not null default now(),
  completed_at  timestamptz,
  claimed_at    timestamptz
);
create index if not exists hab_metas_user_idx on public.hab_metas (user_id);
alter table public.hab_metas enable row level security;
drop policy if exists dono on public.hab_metas;
create policy dono on public.hab_metas for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
grant select, insert, update, delete on public.hab_metas to authenticated;

-- v0.5: tempo gasto por vez (minutos)
alter table public.hab_cards add column if not exists minutes numeric not null default 0;

-- v0.7: lembretes diários (notificações)
create table if not exists public.hab_lembretes (
  id        text primary key,
  user_id   text not null default (auth.user_id()),
  hora      time not null,
  dias      int[] not null default '{0,1,2,3,4,5,6}',
  texto     text,
  ativo     boolean not null default true,
  tz        text not null default 'America/Sao_Paulo',
  last_sent date
);
create table if not exists public.hab_push_inscricoes (
  endpoint   text primary key,
  user_id    text not null default (auth.user_id()),
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
-- chaves de envio: criadas pelo envio automático; o app só enxerga a pública (pela view)
create table if not exists public.hab_push_config (
  id          int primary key check (id = 1),
  public_key  text not null,
  private_key text not null
);
alter table public.hab_lembretes       enable row level security;
alter table public.hab_push_inscricoes enable row level security;
alter table public.hab_push_config     enable row level security;
drop policy if exists dono on public.hab_lembretes;
drop policy if exists dono on public.hab_push_inscricoes;
create policy dono on public.hab_lembretes       for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
create policy dono on public.hab_push_inscricoes for all to authenticated using (user_id = auth.user_id()) with check (user_id = auth.user_id());
grant select, insert, update, delete on public.hab_lembretes, public.hab_push_inscricoes to authenticated;
create or replace view public.hab_push_chave as select public_key from public.hab_push_config;
grant select on public.hab_push_chave to authenticated;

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

-- v0.17: cor por card
alter table public.hab_cards add column if not exists color text;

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


-- v0.27 (Norte): identidade, metas com etapas, tarefas e revisões semanais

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

-- v0.32: VIRADA, fase 1 (gatilhos, vontades e episódios de consumo)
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

-- v0.33: VIRADA, fase 2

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

-- v0.34: VIRADA, fase 3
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
