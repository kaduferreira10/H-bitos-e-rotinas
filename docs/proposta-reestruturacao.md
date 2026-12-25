# Proposta de reestruturação — de "Hábitos e Rotinas" para uma central de desenvolvimento pessoal

Situação: auditoria feita e proposta pronta para avaliação. **Nenhuma linha de código foi alterada.**

---

## Fase 1 — Auditoria

### 1.1 Como o app é feito hoje

| Item | O que existe |
|---|---|
| Tecnologia | HTML + CSS + JavaScript puro (módulos ES), **sem React, sem TypeScript, sem etapa de build** |
| Tipo | PWA instalável (manifesto, service worker, funciona offline, atalhos no ícone) |
| Hospedagem | GitHub Pages, publicado direto da branch `ccr-cf11758f-5z6bsq` |
| Dados no aparelho | `localStorage` (o app funciona sem internet e sem conta) |
| Banco na nuvem | **Neon (Postgres)**, não Supabase. Acesso pela Data API do Neon |
| Login | Neon Auth (e-mail e senha) |
| Sincronização | Própria (`sync.js`): compara com a última cópia e envia só o que mudou. Tabela ainda não criada no banco não quebra o app |
| Segurança | RLS em todas as tabelas, política `dono` com `user_id = auth.user_id()`. Já validada por teste automatizado e por você no Neon |
| Notificações | GitHub Actions roda a cada 15 min `scripts/send-reminders.mjs` (web-push) |
| Proteção local | PIN opcional, cópias automáticas diárias, backup em arquivo |
| Tamanho | `app.js` 2.344 linhas · `styles.css` 755 · `index.html` 446 · `sync.js` 342 |
| Testes | Playwright (celular Pixel 7) cobrindo os fluxos, mais teste de RLS em Postgres local. Ficam fora do repositório |

**Conclusão técnica:** o documento pede para manter React/TypeScript/Supabase *se* o projeto os usasse. Ele não usa. A recomendação é **manter a base atual** (JS puro + Neon + PWA). Ela funciona, está protegida e é rápida no celular. Reescrever em React custaria semanas sem ganho para você. A única mudança técnica necessária é **dividir o `app.js` em módulos** (um arquivo por área), porque ele vai dobrar de tamanho. Isso não exige build nem troca de tecnologia.

### 1.2 Navegação atual

5 abas: **Cards · Metas · Diário · Resumo · Ajustes**, além de 13 janelas (registrar, detalhe do card, meta, desafio, humor, boas-vindas…).

### 1.3 Banco de dados atual (10 tabelas, todas com RLS)

| Tabela | Guarda | Destino na proposta |
|---|---|---|
| `hab_cards` | Vícios, hábitos ruins, hábitos bons, rotina | **Aproveitar** → Hábitos (pilar 7) |
| `hab_registros` | Cada +1 ou recaída, com valor e nota | **Aproveitar** sem mudança |
| `hab_reflexoes` | Diário com humor | **Aproveitar e ampliar** → respostas da reafirmação diária e reflexões |
| `hab_metas` | Metas de economia / dias sem / vezes, com recompensa | **Manter** como "meta do hábito" dentro do hábito. Não confundir com as novas Metas de vida |
| `hab_humor` | Check-in diário de humor | **Aproveitar** dentro da reafirmação diária |
| `hab_desafios` | Desafios de N dias ligados a um hábito | **Aproveitar** → Desafios (pilar 8) |
| `hab_lembretes` | Lembretes diários e por card | **Aproveitar** |
| `hab_push_inscricoes`, `hab_push_config` | Notificações | **Sem mudança** |

### 1.4 Funcionalidades: aproveitar, adaptar, rebaixar

| Funcionalidade | Decisão |
|---|---|
| +1 rápido, data do registro, sequências, histórico do card | **Aproveitar** |
| Checklist da rotina diária | **Adaptar:** passa a fazer parte do "Meu Dia" |
| Desafios | **Adaptar:** objetivo escrito, modelos ("21 dias de organização"), ligação com meta |
| Lembretes, PIN, sincronização, backup, atalhos no ícone | **Aproveitar** |
| Humor | **Adaptar:** vira a primeira pergunta da reafirmação diária ("Como você chega hoje?") |
| Gatilhos de recaída | **Manter**, só nos hábitos que a pessoa quer reduzir |
| Categorias "Vício" e "Hábito ruim" | **Unificar na tela** como "Quero reduzir". No banco nada muda, os dados antigos continuam válidos |
| Gastos, previsão anual, simulador, gráfico mensal | **Rebaixar:** saem do destaque e vão para uma seção opcional "Economia" na Evolução, que pode ser desligada em Ajustes. Nada é apagado |
| "Dano à saúde" (1–5) e "intensidade" (1–5) | **Esconder do formulário** (campos avançados). Valores guardados continuam |
| Aba Diário | **Descontinuar como aba:** as reflexões vão para "Eu" |
| Aba Resumo | **Descontinuar como aba:** vira "Evolução", dentro de "Eu" |
| Boas-vindas | **Refazer** para o novo conceito (ver 2.6) |
| Nome "Hábitos e Rotinas" | **Trocar o nome exibido** (decisão sua, ver Decisões). O endereço do site continua o mesmo |

**Nada será excluído do banco.** Todas as mudanças são *adicionar* tabelas e colunas.

---

## Fase 2 — Arquitetura

### 2.1 Princípio de desenho

Nove pilares não viram nove telas. Viram **4 abas + Ajustes**, porque o seu pedido anterior continua valendo: *o mais fácil de usar possível*. Cada pilar tem um lugar claro, e nenhuma ligação é obrigatória (dá para criar uma tarefa solta, um hábito sem meta etc.).

```
 IDENTIDADE ─► DIREÇÃO ─► METAS ─► PRIORIDADES ─► (PROJETOS) ─► TAREFAS
     ▲                      │                                    │
     │                      └──── HÁBITOS ◄── DESAFIOS ◄─────────┘
     └──────────────── REVISÃO E HISTÓRICO ◄─────────────────────┘
```

### 2.2 Navegação nova

| Aba | Pilares | O que tem |
|---|---|---|
| **Hoje** (painel principal) | 4, 6, 7 + resumo de 1 e 9 | Ver 2.4 |
| **Metas** | 2, 3, 4, 5 | Lista de metas com dois modos: **Por prioridade** (alta/média/baixa, reordenável) e **Por área da vida** (com a "visão" de cada área no topo = Direção). Detalhe da meta: descrição, resultado esperado, prazo, etapas, tarefas ligadas, hábitos ligados, progresso, status |
| **Hábitos** | 7, 8 | Os cards atuais, em dois grupos: "Quero fazer" e "Quero reduzir". Desafios ativos no topo |
| **Eu** | 1, 9 | Manifesto (Quem sou · De onde vim · Quem quero me tornar · O que não aceito mais), Valores, Afirmações, Revisão semanal, Linha do tempo (histórico) e Evolução (indicadores e, opcional, economia) |
| **Ajustes** | — | Como hoje, mais "Mostrar economia" e o horário da revisão semanal |

### 2.3 Projetos: proposta de simplificação (decisão sua)

O próprio exemplo do documento ("Meta: nova fonte de renda → Projeto: escolher, desenvolver, validar…") mostra que, no uso real, **um projeto é uma meta com etapas**. A recomendação é **não criar uma entidade separada**:

- toda meta pode ter **etapas** (opcional);
- "**Projetos em andamento**" no painel = metas em andamento que têm etapas, com a barra de progresso das etapas;
- tarefas se ligam à meta e, se quiser, a uma etapa.

Assim a pessoa não precisa decidir se algo é "meta" ou "projeto", e o resultado é o mesmo. Se você preferir projetos separados, dá para fazer: muda só uma tabela e uma tela.

### 2.4 Painel "Hoje" (central de comando)

De cima para baixo, poucos elementos:

1. **Identidade (1 linha):** uma frase do *seu* manifesto ou afirmação, alternando por dia. Abaixo, "Responder a pergunta de hoje" (reafirmação, ~30 s). Some depois de respondida.
2. **Foco atual:** até 3 metas que você fixou como foco, com o progresso de cada uma. Sem foco escolhido, aparece a pergunta: *"Se pudesse avançar em apenas um objetivo hoje, qual seria?"*
3. **Meu Dia:** tarefas de hoje e atrasadas (as de prioridade alta primeiro), mais a rotina diária. Toque = feito. Arrastar ou "Amanhã" = reagendar. Campo para adicionar tarefa em 1 linha.
4. **Hábitos de hoje:** os +1 dos hábitos "Quero fazer" ainda não feitos hoje.
5. **Projetos em andamento:** até 3, com a barra de etapas.
6. **Evolução (1 linha):** "Esta semana: 8 tarefas · 5 de 7 dias de hábito · 1 etapa concluída".

As prioridades completas ficam na aba Metas. O painel mostra só o que pede ação hoje.

### 2.5 Sistema de foco (regras simples e transparentes, sem IA)

| Situação | O app mostra (sugestão, nunca bloqueio) |
|---|---|
| Mais de 3 metas com prioridade **alta** | "Você tem 5 metas em prioridade alta. Quer revisar quais são realmente as primeiras?" → abre a lista para reordenar |
| Meta em andamento sem nenhum avanço (tarefa, etapa ou progresso) há 14 dias | Selo "parada" e, na revisão semanal: "Continuar, pausar ou ajustar?" |
| Tarefas da semana | Na revisão: "6 de 10 tarefas concluídas estavam ligadas às suas metas." Fica como informação, sem julgamento |
| Meu Dia com mais de 7 tarefas | "Dia cheio. Qual é a mais importante?" → permite marcar 1 como principal |
| Meta de foco sem tarefa para hoje | "Qual é o próximo passo de *X*?" → cria a tarefa ali mesmo |

Tom: perguntas, nunca cobrança. Nada de "Você falhou".

### 2.6 Boas-vindas novas (1 minuto, tudo pulável)

1. "Em uma frase: quem você quer se tornar?"
2. Escolha até 3 valores (lista sugerida + escrever o seu).
3. Uma meta que importa agora (nome + área).
4. Um hábito que ajuda nessa meta (opcional).
5. Lembrete diário (opcional).

### 2.7 Banco de dados: só acréscimos

Todas as tabelas novas seguem o padrão atual: `id text`, `user_id default auth.user_id()`, RLS `dono`, índice por usuário. Você roda **um único SQL** no Neon. Antes disso o app já funciona, com os dados só no aparelho, como acontece hoje com tabelas novas.

```text
hab_identidade   id, secao, texto, diario bool, ordem, atualizado_em
                 secao: quem_sou | de_onde_vim | quero_ser | padroes | valor | afirmacao | direcao:<area>
hab_objetivos    id, titulo, descricao, area, resultado, prioridade (alta|media|baixa), ordem,
                 foco bool, status (nao_iniciada|andamento|concluida|pausada|cancelada),
                 inicio date, prazo date, progresso int null, criado_em, concluido_em
hab_etapas       id, objetivo_id → hab_objetivos (cascade), titulo, ordem, feito_em
hab_tarefas      id, titulo, data date null, prioridade, objetivo_id null, etapa_id null,
                 feito_em, criado_em
hab_revisoes     id, semana date, respostas jsonb, criado_em

alter hab_cards      add objetivo_id (null, set null ao apagar a meta), add valor text
alter hab_desafios   add objetivo text, add objetivo_id
alter hab_reflexoes  add tipo text default 'livre', add pergunta text   (reafirmação diária)
```

- O progresso da meta é calculado pelas etapas. Sem etapas, vale o valor manual, com um controle deslizante.
- O histórico **não precisa de tabela**: ele é montado a partir das datas de conclusão (`concluido_em`, `feito_em`, desafios concluídos, revisões, reflexões).
- Isolamento entre usuários: as tabelas novas entram no teste automatizado de RLS que já existe, antes de qualquer entrega.

### 2.8 Fluxos principais

- **Planejar:** Metas → nova meta (nome, área, prioridade, todo o resto opcional) → adicionar etapas → "Próximo passo" vira tarefa no Meu Dia.
- **Executar:** Hoje → tocar tarefas, dar +1 nos hábitos. Leva 10 segundos.
- **Lembrar quem sou:** Hoje → frase do manifesto → pergunta do dia → resposta salva em "Eu".
- **Revisar:** domingo (horário configurável), uma notificação → 7 perguntas, com os dados da semana já preenchidos ao lado (concluídas, pendentes, metas paradas) → "O que muda na próxima semana" pode virar tarefas.

---

## Plano de implementação (fases 3 a 8, em entregas usáveis)

Cada entrega é publicada sozinha, testada no celular (claro e escuro), com os testes antigos passando. Os seus dados atuais continuam funcionando em todas as etapas.

| Entrega | Conteúdo | SQL? |
|---|---|---|
| **0** | Dividir `app.js` em módulos, sem mudança visível. SQL único com todas as tabelas novas | Sim (o único) |
| **1** (Fase 3) | Aba **Eu**: manifesto, valores, afirmações, visão por área (Direção), reafirmação diária | — |
| **2** (Fase 4) | Aba **Metas**: metas, etapas, prioridades (reordenar), foco, alertas de excesso | — |
| **3** (Fase 5) | **Tarefas** e **Meu Dia** (rotina incluída). Hábitos reposicionados ("Quero fazer / Quero reduzir", ligação com meta e valor). Desafios com objetivo e modelos | — |
| **4** (Fase 6) | Revisão semanal, linha do tempo, Evolução (economia opcional) | — |
| **5** (Fase 7) | Painel **Hoje**, boas-vindas novas, novo nome, textos revisados | — |
| **6** (Fase 8) | Revisão geral: fluxos, sincronização entre aparelhos, RLS, tela pequena, desempenho | — |

---

## Riscos e como evitar

- **Complicar o app.** O escopo praticamente dobra. Para evitar: 4 abas, tudo opcional, telas vazias que explicam em 1 linha, e nenhum campo obrigatório além do nome.
- **Perder dados.** Para evitar: só acréscimos no banco, cópias automáticas que já existem, e testes de sincronização para cada tabela nova.
- **Privacidade.** O manifesto é muito pessoal. Ele fica só no seu banco, com RLS, e nunca no repositório. O PIN ganha importância, e vale ativá-lo.

---

## Decisões que preciso de você

1. **Projetos:** unir com Metas (meta com etapas, recomendado) ou criar uma entidade separada?
2. **Nome do app:** manter "Hábitos e Rotinas" ou trocar? Sugestões: **Prumo**, **Rumo**, **Norte**. O endereço do site não muda.
3. **Humor diário:** levar para dentro da reafirmação diária (recomendado) ou manter o check-in separado no painel?
4. **Por onde começar:** pela ordem acima (Identidade primeiro) ou pelo que você mais usaria já (Tarefas e Meu Dia)?
