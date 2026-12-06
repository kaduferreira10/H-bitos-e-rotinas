-- Verificação de segurança (só leitura: não altera nada).
-- Rode no SQL Editor do Neon. Resultado esperado, em todas as linhas:
--   rls_ligado = true · politicas >= 1 (hab_push_config: 0, de propósito) · acesso_sem_login = nenhum
select
  c.relname as tabela,
  c.relrowsecurity as rls_ligado,
  (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as politicas,
  coalesce((
    select string_agg(distinct g.privilege_type, ', ')
    from information_schema.role_table_grants g
    where g.table_schema = 'public' and g.table_name = c.relname
      and g.grantee in ('anonymous', 'anon', 'PUBLIC')
  ), 'nenhum') as acesso_sem_login
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'hab\_%'
order by 1;
