import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { interessesARever, type Interesse } from './interesses.ts';
import { aplicarPreferencias, resumoDoDia, resumoVazio, totalItens, type ContextoResumo } from './logica.ts';
import { assuntoDoResumo, montarEmail } from './email.ts';

const HOJE = '2026-12-10';
const int = (titulo: string, extra: Partial<Interesse> = {}): Interesse => ({
  id: titulo, titulo, conta_id: null, empresa_nome: 'Malhas Lda', natureza: 'necessidade_condicionada', responsavel_id: 'r1',
  rever_em: HOJE, estado: 'aberto', ...extra,
});
const eu = { id: 'r1', nome: 'Ana Silva' };

Deno.test('interesses a rever: só os em aberto desta pessoa com a data a chegar, o mais antigo primeiro', () => {
  const lista = [
    int('hoje'), int('antigo', { rever_em: '2026-11-01', conta_id: 'c1' }), int('futuro', { rever_em: '2026-12-11' }),
    int('semData', { rever_em: null }), int('arquivado', { estado: 'arquivado', rever_em: '2026-10-01' }),
    int('deOutra', { responsavel_id: 'r2' }),
  ];
  const itens = interessesARever(eu, HOJE, lista, [{ id: 'c1', nome: 'Têxteis Norte' }]);
  assertEquals(itens.map(i => i.titulo), ['antigo', 'hoje']);
  assertEquals(itens.map(i => [i.empresa, i.atrasado]), [['Têxteis Norte', true], ['Malhas Lda', false]]);
});

Deno.test('resumo: a secção entra mesmo sem CRM, conta no total, desliga-se nas preferências e aparece no email', () => {
  const c: ContextoResumo = {
    indice: new Map(), ausencias: [], passos: [], projetos: [], tarefas: [], registadas: new Map(),
    interesses: { lista: [int('Reciclar malha')], contas: [] },
  };
  const r = resumoDoDia(eu, HOJE, c);
  assertEquals(r.interesses?.length, 1);
  assertEquals(resumoVazio(r), false);
  assertEquals(totalItens(r), 1);
  assertEquals(resumoVazio(aplicarPreferencias(r, { interesses: false })), true);
  assertStringIncludes(assuntoDoResumo(r), '1 interesse(s) de I&D');
  const e = montarEmail(eu.nome, 'quinta, 10/12', r, 'https://app');
  assertStringIncludes(e.texto, 'INTERESSES DE I&D PARA REVER (1)');
  assertStringIncludes(e.html, 'Malhas Lda');
  assertStringIncludes(e.html, 'Interesses de I&amp;D para rever');
});

Deno.test('resumo: de férias não leva interesses', () => {
  const c: ContextoResumo = {
    indice: new Map(), ausencias: [{ recurso_id: 'r1', data_inicio: HOJE, data_fim: HOJE, estado: 'aprovada', tipo: 'Férias' }],
    passos: [], projetos: [], tarefas: [], registadas: new Map(), interesses: { lista: [int('x')], contas: [] },
  };
  assertEquals(resumoVazio(resumoDoDia(eu, HOJE, c)), true);
});
