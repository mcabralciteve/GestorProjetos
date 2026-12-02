-- ============================================================================
-- Nº GIAF da conta (cliente)
--
-- Número da entidade no sistema interno do CITEVE (GIAF). Não confundir com a referência GIAF das oportunidades e dos
-- projetos (ano/obra). Texto, para guardar tal como vem (zeros à esquerda incluídos).
--
-- SÓ ACRESCENTA uma coluna (vazia) a "crm_contas" e um índice. Não apaga nem reescreve nada do que já existe.
-- Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.crm_contas add column if not exists numero_giaf text;
create index if not exists crm_contas_numero_giaf_idx on public.crm_contas(numero_giaf);

notify pgrst, 'reload schema';
