# Suíte de segurança contra o Neon (branch temporária)

Scripts usados em 2026-12-03 para os resultados da seção 4.3 de `../revisao-seguranca.md`.
Rodam **somente** numa branch temporária, sem dados reais e com expiração.

- `suite.mjs`: semeia usuários sintéticos e roda S-01..08, R, P, G, C-01..03, C-05, C-07 e O-01.
- `better-auth-e2e.mts`: S-09 e S-10 com Better Auth + Prisma 7 (`PrismaNeonHttp`), via `tsx`.
- `c04-restauracao.mjs`: depois de restaurar a branch para antes da exclusão, confere se os dados voltaram e reaplica o registro de exclusões.

Recebem um diretório com `owner.url`, `app_auth.url` e `app_runtime.url` (strings de conexão, fora do repositório, permissão 700).
Exigem `NODE_USE_ENV_PROXY=1` neste ambiente. Ainda não são o teste de CI definitivo: viram a suíte do CI quando o código da aplicação existir.
