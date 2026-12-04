# Backup automático diário

Todos os dias, de madrugada (03:00 UTC), a função `backup-automatico` guarda no bucket **privado** `backups-fio` do Storage:

- `diario/fio_AAAA-MM-DD.sql` — **dados** de todas as tabelas do schema `public`
- `estrutura/fio_estrutura_AAAA-MM-DD.sql` — **estrutura** (tabelas, funções, regras de acesso, permissões…)
- `contas/fio_contas_AAAA-MM-DD.sql` — **contas de login**, com as passwords cifradas
- `codigo/fio_codigo_AAAA-MM-DD.zip` — **código** da aplicação (ramo `main` do GitHub)

Como restaurar, o que fica de fora e como ensaiar: [../../RESTAURAR.md](../../RESTAURAR.md).

- **Onde ver/descarregar:** painel do Supabase → Storage → `backups-fio`. Na app, as Definições mostram a última cópia de cada
  parte e descarregam um backup completo (`backup_completo_admin`, só Administrador, sem passwords).
- **Retenção (por pasta):** todos os dos últimos 30 dias + o primeiro de cada mês durante 12 meses. Só se apaga depois de o novo estar guardado.
- **Como é gerado:** dados, estrutura e contas saem de dentro do Postgres (funções em `supabase/backup_completo.sql`), por isso
  vêm sempre completos e uma tabela nova entra sozinha. Um ficheiro sem a marca de fim nunca é guardado.
- **Falhas:** os dados são o essencial; se falharem, nada mais é feito. Estrutura, contas e código são independentes: a que
  falhar fica em `erros` na resposta e nos logs, e a app avisa o Administrador quando a cópia passa das 26 horas.
- **Alerta de quedas:** uma tabela (com 10+ linhas) que perca mais de 20% em relação ao backup anterior fica assinalada em `quedas`
  na resposta e num aviso nos logs da função.
- Fica no **mesmo** projeto Supabase: protege contra apagões e erros de dados, não contra a perda do próprio projeto — para isso,
  de vez em quando, descarregar o backup completo pela app e guardá-lo fora.

## Instalação (uma vez)

1. **SQL**: `supabase/backup_automatico.sql` (bucket) e depois `supabase/backup_completo.sql` (funções) no SQL Editor.
2. **Publicar a função** (usa o `CRON_SECRET` que já existe):
   ```bash
   supabase functions deploy backup-automatico --no-verify-jwt
   ```
3. **Testar sem gravar nada** (gera e confere tudo, diz o que apagaria):
   ```bash
   curl -H "x-cron-secret: <CRON_SECRET>" "https://<ref>.supabase.co/functions/v1/backup-automatico?dry=1"
   ```
4. **Agendar**: `agendar_backup_automatico.sql` (nesta pasta), depois de trocar `<ref>` e `<CRON_SECRET>`.
