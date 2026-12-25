# Norte — desenvolvimento pessoal

App pessoal (PWA) para lembrar quem você é, decidir o que importa e transformar isso em ações.
*"Você não precisa fazer tudo. Precisa fazer primeiro o que realmente importa."*

- **Hoje**: frase da sua identidade, pergunta do dia, foco atual (até 3 metas), Meu Dia (tarefas e rotina), hábitos de hoje, projetos em andamento e a semana em uma linha.
- **Metas**: metas com área da vida, prazo, prioridade (alta/média/baixa), status e etapas (meta com etapas = projeto). Visão por prioridade (reordenável, com aviso quando há prioridades demais) e por área da vida (sua direção).
- **Hábitos**: hábitos, rotina, coisas que quer reduzir ou abandonar, desafios de N dias e metas com recompensa. Dinheiro e tempo gastos são opcionais (Ajustes → Exibição).
- **Eu**: identidade (quem sou, de onde vim, quem quero me tornar, o que não aceito mais), valores, afirmações, reflexões, revisão semanal e evolução.
- Dados no aparelho e, com conta, sincronizados no Neon (Postgres com RLS). Lembretes por notificação.

## Banco de dados
`db/schema.sql` cria tudo. Para quem já tinha o app, `db/v0.27-norte.sql` só acrescenta as tabelas novas.

## Instalar no celular
Abra o link do GitHub Pages no navegador → menu → **Adicionar à tela inicial**.

## Rodar localmente
```
python3 -m http.server 8000
```
e abra http://localhost:8000
