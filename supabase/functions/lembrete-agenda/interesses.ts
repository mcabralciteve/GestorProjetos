// Interesses de I&D (Comercial → Interesses I&D, supabase/crm_interesses.sql) cuja data "Rever em" já chegou: entram no
// resumo diário de quem é o RESPONSÁVEL — tenha ou não acesso ao CRM (qualquer pessoa pode registar e acompanhar interesses).
// Lógica pura. Espelha a app (js/interesses-logica.js, aRever): só os "em aberto", com rever_em até hoje, o mais antigo primeiro.

export interface Interesse {
  id: string; titulo: string; conta_id: string | null; empresa_nome: string | null; natureza: string;
  responsavel_id: string | null; rever_em: string | null; estado: string;
}
export interface ItemInteresse { titulo: string; empresa: string; natureza: string; rever: string; atrasado: boolean }

const NATUREZAS: Record<string, string> = {
  quer_id: 'Quer fazer I&D', necessidade_condicionada: 'Só investe com financiamento', call_concreta: 'Call concreta',
};

export function interessesARever(rec: { id: string }, hojeISO: string, lista: Interesse[], contas: { id: string; nome: string }[]): ItemInteresse[] {
  const conta = new Map(contas.map(c => [c.id, c.nome]));
  return lista
    .filter(i => i.estado === 'aberto' && i.responsavel_id === rec.id && !!i.rever_em && i.rever_em <= hojeISO)
    .sort((a, b) => (a.rever_em as string).localeCompare(b.rever_em as string) || a.titulo.localeCompare(b.titulo, 'pt'))
    .map(i => ({
      titulo: i.titulo, empresa: (i.conta_id ? conta.get(i.conta_id) : i.empresa_nome) || '',
      natureza: NATUREZAS[i.natureza] ?? '', rever: i.rever_em as string, atrasado: (i.rever_em as string) < hojeISO,
    }));
}
