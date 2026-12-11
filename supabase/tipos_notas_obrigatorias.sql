-- ============================================================================
-- Tipos de trabalho com "Notas obrigatórias"
--
-- SÓ ACRESCENTA uma coluna. Não altera nenhum tipo nem nenhum registo existente:
--   tipos_trabalho.notas_obrigatorias   quando marcada, o registo de horas deste tipo (ex.: "Outras atividades") só se
--                                       grava com o campo Notas preenchido, para se saber em que foi gasto o tempo.
-- Por omissão fica desmarcada em todos os tipos; marca-se em Configurações → Tipos de Trabalho.
-- Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.tipos_trabalho add column if not exists notas_obrigatorias boolean not null default false;

notify pgrst, 'reload schema';
