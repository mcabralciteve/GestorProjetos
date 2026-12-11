// Resumo diário por email — todos os dias úteis, cada pessoa com conta recebe: tarefas de hoje (as
// mesmas do cartão "A minha agenda de hoje" do Início, com horas previstas/registadas), tarefas em
// atraso, next steps abertos de que é responsável e o que começa nos próximos dias. Cada secção só
// aparece se tiver conteúdo. Mesma proteção e parâmetros de teste do lembrete-horas (ver o cabeçalho
// desse index.ts): ?dry=1, ?apenas=, ?destino=, ?forcar=1. Nada é enviado a quem não tem nada para
// ver, nem a quem está ausente/de férias. Hora configurável pelo Administrador (lembrete_agenda_hora) e um só envio por
// dia (lembrete_agenda_ultimo_envio) — mesmo mecanismo de polling pelo pg_cron do lembrete-horas.
import {
  APP_URL, autorizado, criarDb, despachar, elegiveis, lerParametros, lerTudo, resposta,
  type Recurso, type Resultado,
} from '../_shared/comum.ts';
import { ehDiaUtil, formatarDia, hojeEmLisboa, horaAtualEmLisboa } from '../lembrete-horas/logica.ts';
import { montarEmail } from './email.ts';
import type { CrmConta, CrmEtapa, CrmOportunidade, CrmTarefa, Departamento, Equipa } from './extras.ts';
import type { Reuniao } from './reunioes.ts';
import type { Interesse } from './interesses.ts';
import {
  aplicarPreferencias, indexarAgenda, indexarRegistadas, resumoDoDia, resumoVazio, totalItens,
  type Ausencia, type Passo, type Projeto, type RegistoHoras, type Tarefa, type TarefaRecurso,
} from './logica.ts';

Deno.serve(async (req) => {
  if (!autorizado(req)) return resposta({ erro: 'não autorizado' }, 401);
  const p = lerParametros(new URL(req.url));
  const db = criarDb();
  const hoje = hojeEmLisboa();

  const { data: cfg, error: erroCfg } = await db.from('configuracoes')
    .select('lembrete_agenda_ativo,lembretes_piloto_ativo,lembrete_agenda_hora,lembrete_agenda_ultimo_envio').eq('id', 1).maybeSingle();
  if (erroCfg) return resposta({ erro: String(erroCfg.message ?? erroCfg) }, 500);
  if (!cfg?.lembrete_agenda_ativo && !p.forcar) return resposta({ hoje, enviados: 0, motivo: 'interruptor desligado nas Definições' });

  const horaConfigurada = cfg?.lembrete_agenda_hora || '07:30';
  const jaEnviadoHoje = cfg?.lembrete_agenda_ultimo_envio === hoje;
  if (!p.forcar) {
    if (jaEnviadoHoje) return resposta({ hoje, enviados: 0, motivo: 'já enviado hoje' });
    if (horaAtualEmLisboa() < horaConfigurada) {
      return resposta({ hoje, enviados: 0, motivo: `ainda não é a hora configurada (${horaConfigurada})` });
    }
  }

  const { data: feriadosRaw } = await db.from('feriados').select('data');
  const feriados = new Set((feriadosRaw ?? []).map((f: { data: string }) => f.data));
  if (!ehDiaUtil(hoje, feriados) && !p.forcar) return resposta({ hoje, enviados: 0, motivo: 'hoje não é dia útil' });

  const [ausencias, recursos, projetos, tarefas, atribuicoes, passos, registos] = await Promise.all([
    lerTudo<Ausencia>((de, ate) => db.from('ausencias').select('recurso_id,data_inicio,data_fim,estado,tipo').range(de, ate)),
    // resumo_secoes (escolhas de cada pessoa) só existe depois de correr supabase/resumo_preferencias.sql —
    // sem a coluna, lê-se sem ela e todos recebem tudo, como antes.
    // ativo/data_saida (supabase/pessoas_inativas.sql) idem: sem as colunas lê-se como antes.
    // crm_acesso (supabase/crm_acesso_pessoas.sql) idem.
    lerTudo<Recurso>((de, ate) => db.from('recursos').select('id,nome,email,auth_user_id,lembretes_email,piloto_lembretes,acesso,equipa_id,resumo_secoes,ativo,data_saida,crm_acesso').range(de, ate))
      .catch(() => lerTudo<Recurso>((de, ate) => db.from('recursos').select('id,nome,email,auth_user_id,lembretes_email,piloto_lembretes,acesso,equipa_id,resumo_secoes,ativo,data_saida').range(de, ate)))
      .catch(() => lerTudo<Recurso>((de, ate) => db.from('recursos').select('id,nome,email,auth_user_id,lembretes_email,piloto_lembretes,acesso,equipa_id,resumo_secoes').range(de, ate)))
      .catch(() => lerTudo<Recurso>((de, ate) => db.from('recursos').select('id,nome,email,auth_user_id,lembretes_email,piloto_lembretes,acesso,equipa_id').range(de, ate))),
    lerTudo<Projeto>((de, ate) => db.from('projetos').select('id,id_interno,nome,cliente,ativo').range(de, ate)),
    lerTudo<Tarefa>((de, ate) => db.from('tarefas').select('id,projeto_id,parent_id,nome,inicio,fim,progresso').range(de, ate)),
    lerTudo<TarefaRecurso>((de, ate) => db.from('tarefa_recursos').select('tarefa_id,recurso_id,horas').range(de, ate)),
    lerTudo<Passo>((de, ate) => db.from('proximos_passos').select('id,projeto_id,tarefa_id,descricao,estado,fechado,data_prevista,responsavel_id').range(de, ate)),
    lerTudo<RegistoHoras>((de, ate) => db.from('registos').select('tarefa_id,pessoa,horas').not('tarefa_id', 'is', null).range(de, ate)),
  ]);
  // Organização (para "por aprovar" e para saber quem vê o Comercial) e dados do CRM. Se o CRM ainda
  // não existir (ou falhar), o resumo segue sem a secção Comercial — nunca bloqueia o email.
  const [equipas, departamentos] = await Promise.all([
    lerTudo<Equipa>((de, ate) => db.from('equipas').select('id,lider_id,departamento_id').range(de, ate)),
    lerTudo<Departamento>((de, ate) => db.from('departamentos').select('id,diretor_id').range(de, ate)),
  ]);
  let comercial;
  try {
    const [ctarefas, oportunidades, etapas, contas] = await Promise.all([
      lerTudo<CrmTarefa>((de, ate) => db.from('crm_tarefas').select('id,conta_id,oportunidade_id,descricao,responsavel_id,data_limite,concluida').eq('concluida', false).range(de, ate)),
      lerTudo<CrmOportunidade>((de, ate) => db.from('crm_oportunidades').select('id,conta_id,titulo,etapa_id,valor_estimado,data_prevista_fecho,responsavel_id').range(de, ate)),
      lerTudo<CrmEtapa>((de, ate) => db.from('crm_etapas').select('id,nome,categoria').range(de, ate)),
      lerTudo<CrmConta>((de, ate) => db.from('crm_contas').select('id,nome').range(de, ate)),
    ]);
    comercial = { tarefas: ctarefas, oportunidades, etapas, contas };
  } catch (_) { comercial = undefined; }
  // Ações decididas em reuniões (supabase/reunioes.sql). Sem a tabela (ou se falhar), o resumo segue sem a secção — nunca bloqueia o email.
  let reunioes: Reuniao[] | undefined;
  try {
    reunioes = await lerTudo<Reuniao>((de, ate) => db.from('reunioes').select('id,titulo,data_hora,estado,projeto_id,projeto_nome,cliente,oportunidade_titulo,pontos').neq('estado', 'cancelada').range(de, ate));
  } catch (_) { reunioes = undefined; }
  // Interesses de I&D a rever (supabase/crm_interesses.sql). Sem a tabela (ou se falhar), o resumo segue sem a secção.
  let interesses;
  try {
    const [lista, contas] = await Promise.all([
      lerTudo<Interesse>((de, ate) => db.from('crm_interesses').select('id,titulo,conta_id,empresa_nome,natureza,responsavel_id,rever_em,estado')
        .eq('estado', 'aberto').lte('rever_em', hoje).range(de, ate)),
      comercial ? Promise.resolve(comercial.contas) : lerTudo<CrmConta>((de, ate) => db.from('crm_contas').select('id,nome').range(de, ate)),
    ]);
    interesses = { lista, contas };
  } catch (_) { interesses = undefined; }
  const contexto = {
    indice: indexarAgenda(projetos, tarefas, atribuicoes), ausencias, passos, projetos, tarefas, registadas: indexarRegistadas(registos),
    org: { recursos, equipas, departamentos }, comercial, reunioes, interesses,
  };

  const candidatos = elegiveis(recursos, p.apenas, cfg?.lembretes_piloto_ativo === true);
  const resultado: Resultado[] = [];
  for (const r of candidatos) {
    const resumo = aplicarPreferencias(resumoDoDia(r, hoje, contexto), r.resumo_secoes);
    if (resumoVazio(resumo)) continue;
    resultado.push(await despachar(r, totalItens(resumo), montarEmail(r.nome, formatarDia(hoje), resumo, APP_URL), p));
  }
  // Só uma chamada "a sério" marca o dia como feito — ver a mesma nota em lembrete-horas/index.ts.
  if (!p.dry && !p.forcar) await db.from('configuracoes').update({ lembrete_agenda_ultimo_envio: hoje }).eq('id', 1);
  return resposta({ hoje, dry: p.dry, horaConfigurada, candidatos: candidatos.length, enviados: resultado.filter(x => x.estado === 'enviado').length, resultado });
});
