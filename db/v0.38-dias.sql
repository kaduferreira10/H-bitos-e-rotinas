-- v0.38: hábitos com dias escolhidos (ex.: seg, qua e sex). Pode rodar mais de uma vez.
-- Só acrescenta uma coluna; nada existente é alterado. Vazio (null) = todos os dias.
-- 0 = domingo, 1 = segunda … 6 = sábado.
alter table public.hab_cards add column if not exists dias smallint[];
