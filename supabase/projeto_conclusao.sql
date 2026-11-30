-- ============================================================================
-- Data real de conclusão do projeto
--
-- Quem dá um projeto por concluído indica a data em que ele terminou de facto (não o fim previsto). A partir desse mês, o valor
-- vendido que as horas registadas não cobriram passa a contar como reconhecido (ver js/analise-financeira.js).
--
-- SÓ ACRESCENTA uma coluna a "projetos". Não apaga nem reescreve nada do que já existe: os projetos já concluídos ficam sem data
-- (a app assinala-os) até alguém a indicar.
--   projetos.data_conclusao   data real de conclusão; vazio = não concluído, ou concluído sem a data indicada
-- Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.projetos add column if not exists data_conclusao date;

notify pgrst, 'reload schema';
