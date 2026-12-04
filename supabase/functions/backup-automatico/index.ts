// Backup automático diário, no bucket privado "backups-fio", uma pasta por parte:
//   diario/fio_AAAA-MM-DD.sql              dados de todas as tabelas        (SQL gerar_backup_sql)
//   estrutura/fio_estrutura_AAAA-MM-DD.sql tabelas, funções, RLS, permissões (SQL gerar_backup_estrutura)
//   contas/fio_contas_AAAA-MM-DD.sql       contas de login                  (SQL gerar_backup_contas)
//   codigo/fio_codigo_AAAA-MM-DD.zip       código da aplicação (ramo main do GitHub)
// Compara os dados com o backup anterior (quedas suspeitas de linhas) e aplica a retenção em cada pasta (30 dias + o primeiro
// de cada mês, 12 meses). A lógica está em executar.ts. SQL: supabase/backup_automatico.sql e supabase/backup_completo.sql.
// Agendado por pg_cron (ver agendar_backup_automatico.sql); protegido pelo mesmo x-cron-secret das outras funções.
// Parâmetros de teste: ?dry=1 — gera e confere o backup, mas não grava nem apaga nada.
import { autorizado, criarDb, hojeLisboaISO, resposta } from '../_shared/comum.ts';
import { Db, executarBackup } from './executar.ts';

const REPO = Deno.env.get('REPO_CODIGO') ?? 'mcabralciteve/GestorProjetos';

Deno.serve(async (req) => {
  if (!autorizado(req)) return resposta({ erro: 'não autorizado' }, 401);
  const r = await executarBackup({
    db: criarDb() as unknown as Db, buscar: fetch, hoje: hojeLisboaISO(), repo: REPO,
    dry: new URL(req.url).searchParams.get('dry') === '1',
  });
  return resposta(r.corpo, r.estado);
});
