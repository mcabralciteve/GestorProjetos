-- Bucket do backup automático (Edge Function "backup-automatico", ver supabase/functions/backup-automatico/LEIAME.md).
-- Correr primeiro este ficheiro e depois backup_completo.sql, que cria as funções que geram o backup.
-- Só cria coisas novas e é seguro correr mais do que uma vez.
--
-- Um bucket PRIVADO ("backups-fio") no Storage do Supabase, onde a função guarda os ficheiros de cada dia. Sem políticas de
-- acesso de propósito: só a service role (a própria função) e quem tem acesso ao painel do Supabase conseguem ler/escrever.

insert into storage.buckets (id, name, public, file_size_limit)
values ('backups-fio', 'backups-fio', false, 104857600)
on conflict (id) do nothing;

notify pgrst, 'reload schema';
