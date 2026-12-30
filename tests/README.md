# Testes de regressão

Conferem, num celular simulado, que o que já funciona continua funcionando. Rode antes de cada publicação.

```
node tests/rodar.cjs            # todos
node tests/rodar.cjs nuvem      # só os testes cujo nome contém "nuvem"
```

Requisitos: Node 18+ e o Playwright com o Chromium (`npm i -g playwright && npx playwright install chromium`).
Não instala nada no projeto e não usa a internet: um servidor local entrega os arquivos do app e a nuvem
é simulada por `tests/mock-neon.js` (nenhum dado real é lido ou alterado).

## O que é testado

| Área | Confere |
|---|---|
| Primeiro uso | Boas-vindas abre e pode ser pulada |
| Hábitos | +1 num hábito; registro com valor em "Dias sem" |
| Metas e tarefas | Criar meta, etapa e tarefa, concluir, reabrir o app |
| Backup | Exportar devolve exatamente os dados; importar restaura |
| Espaço no aparelho | Com o aparelho cheio, cópias automáticas antigas saem e o registro novo é salvo; com pouco espaço, guarda só 2 cópias |
| Nuvem | Envio, aparelho novo recebe tudo, alterações voltam para a nuvem |
| Paginação | Aparelho novo recebe 2.345 registros mesmo com o servidor limitando a 1.000 ou 300 por pedido |
| Lotes | Envio de 1.200 registros em lotes de até 500 |
| Falha na leitura | Erro no meio do download não altera o aparelho nem apaga nada na nuvem |
| VIRADA | Desligado por padrão; ligar/desligar não muda telas nem dados (Fase 0) |
| PWA | Abre sem internet depois da primeira visita |

Todos os testes também falham se a página tiver qualquer erro de JavaScript.

## Simulador da nuvem (`mock-neon.js`)

Chaves de `localStorage` usadas só no navegador de teste:
`MOCKDB` (tabelas), `MOCK_MAXROWS` (limite de linhas por pedido), `MOCK_FAIL` (`"tabela:página"` que falha)
e `MOCK_STATS` (pedidos feitos).
