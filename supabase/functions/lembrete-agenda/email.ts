// Montagem do email do resumo diário (texto + HTML) — pura, para se poder testar sem enviar nada.
import type { ItemAgenda, ItemPasso, ResumoDia } from './logica.ts';
import type { ItemAprovacao, ItemFollowup, ItemOportunidade } from './extras.ts';
import type { ItemAcao } from './reunioes.ts';
import type { ItemInteresse } from './interesses.ts';

export interface EmailMontado { assunto: string; texto: string; html: string }

const MAX_TAREFAS = 8;
const MAX_PASSOS = 10;

const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const dm = (iso: string) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
export const horas = (n: number) => `${(Math.round(n * 10) / 10).toString().replace('.', ',')}h`;

interface Linha { titulo: string; detalhe: string; destaque?: boolean }

function linhaTarefa(i: ItemAgenda, extra: string): Linha {
  const partes = [i.projeto, `${dm(i.inicio)} a ${dm(i.fim)}`, `${i.progresso}% concluída`];
  if (extra) partes.splice(1, 0, extra);
  if (i.horasPrevistas !== null) partes.push(`${horas(i.horasPrevistas)} previstas`);
  if (i.registadas > 0) partes.push(`${horas(i.registadas)} registadas`);
  return { titulo: i.tarefa, detalhe: partes.join(' · ') };
}

function linhaPasso(p: ItemPasso): Linha {
  const partes = [p.projeto];
  if (p.tarefa) partes.push(p.tarefa);
  if (p.prazo) partes.push(p.atrasado ? `prazo ${dm(p.prazo)} — em atraso` : `prazo ${dm(p.prazo)}`);
  if (p.estado === 'em_curso') partes.push('em curso');
  return { titulo: p.descricao, detalhe: partes.join(' · '), destaque: p.atrasado };
}

function linhaAcao(a: ItemAcao): Linha {
  const prazo = a.atrasado ? `prazo ${dm(a.prazo)} — em atraso` : a.hoje ? 'prazo hoje' : `prazo ${dm(a.prazo)}`;
  return { titulo: a.descricao, detalhe: [prazo, a.contexto].filter(Boolean).join(' · '), destaque: a.atrasado };
}

const euro = (v: number) => `${Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} €`;

function linhaAprovacao(a: ItemAprovacao): Linha {
  const periodo = a.inicio === a.fim ? dm(a.inicio) : `${dm(a.inicio)} a ${dm(a.fim)}`;
  return { titulo: a.pessoa, detalhe: `${a.tipo} · ${periodo}` };
}

function linhaFollowup(f: ItemFollowup): Linha {
  return { titulo: f.descricao, detalhe: [f.contexto, f.atrasado ? `prazo ${dm(f.prazo)} — em atraso` : 'prazo hoje'].filter(Boolean).join(' · '), destaque: f.atrasado };
}

function linhaOportunidade(o: ItemOportunidade): Linha {
  const fecho = o.ultrapassado ? `fecho previsto ${dm(o.fecho)} — ultrapassado` : `fecho previsto ${dm(o.fecho)}`;
  return { titulo: o.titulo, detalhe: [o.conta, o.etapa, euro(o.valor), fecho].filter(Boolean).join(' · '), destaque: o.ultrapassado };
}

function linhaInteresse(i: ItemInteresse): Linha {
  const rever = i.atrasado ? `rever desde ${dm(i.rever)}` : 'rever hoje';
  return { titulo: i.titulo, detalhe: [i.empresa, i.natureza, rever].filter(Boolean).join(' · '), destaque: i.atrasado };
}

interface Seccao { titulo: string; linhas: Linha[]; total: number }

function seccoes(r: ResumoDia): Seccao[] {
  const corta = <T>(l: T[], max: number) => l.slice(0, max);
  const todas: Seccao[] = [
    { titulo: 'Tarefas de hoje', linhas: corta(r.hoje, MAX_TAREFAS).map(i => linhaTarefa(i, '')), total: r.hoje.length },
    { titulo: 'Em atraso', linhas: corta(r.atrasadas, MAX_TAREFAS).map(i => linhaTarefa(i, `devia terminar a ${dm(i.fim)}`)), total: r.atrasadas.length },
    { titulo: 'Next steps abertos', linhas: corta(r.passos, MAX_PASSOS).map(linhaPasso), total: r.passos.length },
    { titulo: 'Ações de reuniões', linhas: corta(r.acoes ?? [], MAX_PASSOS).map(linhaAcao), total: (r.acoes ?? []).length },
    { titulo: 'Pedidos de ausência por aprovar', linhas: corta(r.aprovacoes ?? [], MAX_PASSOS).map(linhaAprovacao), total: (r.aprovacoes ?? []).length },
    { titulo: 'Comercial — follow-ups', linhas: corta(r.followups ?? [], MAX_PASSOS).map(linhaFollowup), total: (r.followups ?? []).length },
    { titulo: 'Comercial — oportunidades a fechar', linhas: corta(r.oportunidades ?? [], MAX_PASSOS).map(linhaOportunidade), total: (r.oportunidades ?? []).length },
    { titulo: 'Interesses de I&D para rever', linhas: corta(r.interesses ?? [], MAX_PASSOS).map(linhaInteresse), total: (r.interesses ?? []).length },
    { titulo: 'Nos próximos dias', linhas: corta(r.proximas, MAX_TAREFAS).map(i => linhaTarefa(i, `começa a ${dm(i.inicio)}`)), total: r.proximas.length },
  ];
  return todas.filter(s => s.total > 0);
}

export function assuntoDoResumo(r: ResumoDia): string {
  const partes: string[] = [];
  if (r.hoje.length) partes.push(`${r.hoje.length} tarefa(s) hoje`);
  if (r.atrasadas.length) partes.push(`${r.atrasadas.length} em atraso`);
  if (r.passos.length) partes.push(`${r.passos.length} next step(s)`);
  if (r.acoes?.length) partes.push(`${r.acoes.length} ação(ões) de reuniões`);
  if (r.aprovacoes?.length) partes.push(`${r.aprovacoes.length} por aprovar`);
  if (r.followups?.length) partes.push(`${r.followups.length} follow-up(s)`);
  if (r.interesses?.length) partes.push(`${r.interesses.length} interesse(s) de I&D`);
  return `O teu resumo de hoje${partes.length ? ' — ' + partes.join(', ') : ''}`;
}

export function montarEmail(nome: string, diaTexto: string, r: ResumoDia, appUrl: string): EmailMontado {
  const primeiro = nome.split(' ')[0];
  const rodape = 'Mensagem automática do FIO — podes desligá-la em "A minha conta".';
  const sec = seccoes(r);
  const resto = (s: Seccao) => s.total > s.linhas.length ? s.total - s.linhas.length : 0;

  const txt = sec.map(s =>
    `${s.titulo.toUpperCase()} (${s.total})\n` +
    s.linhas.map(l => `  • ${l.titulo}\n      ${l.detalhe}`).join('\n') +
    (resto(s) ? `\n  … e mais ${resto(s)} (abre a app)` : '')).join('\n\n');
  const texto = `Olá ${primeiro},\n\nO teu resumo de ${diaTexto}:\n\n${txt}\n\nAbre a app: ${appUrl}\n\n(${rodape})`;

  const html = sec.map(s =>
    `<h3 style="margin:18px 0 6px;font-size:15px">${escapar(s.titulo)} <span style="color:#888;font-weight:400">(${s.total})</span></h3><ul style="margin:0;padding-left:20px">` +
    s.linhas.map(l =>
      `<li style="margin-bottom:6px"><b${l.destaque ? ' style="color:#b91c1c"' : ''}>${escapar(l.titulo)}</b><br><span style="color:#666">${escapar(l.detalhe)}</span></li>`).join('') +
    (resto(s) ? `<li style="color:#888">… e mais ${resto(s)} (abre a app)</li>` : '') + '</ul>').join('');
  const corpo = `<p>Olá ${escapar(primeiro)},</p><p>O teu resumo de <b>${escapar(diaTexto)}</b>:</p>${html}` +
    `<p style="margin-top:20px"><a href="${appUrl}">Abrir a app</a></p><p style="color:#888;font-size:12px">${rodape}</p>`;
  return { assunto: assuntoDoResumo(r), texto, html: corpo };
}
