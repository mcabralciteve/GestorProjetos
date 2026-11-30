// "Sugerir Gantt" — correr com: node --test tests/sugestao-gantt-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../js/sugestao-gantt-logica.js');
const A = require('../js/agendamento-logica.js');

const FERIADOS = new Set(['2026-12-01', '2026-12-08', '2026-12-25', '2027-01-01']);
const PESSOAS = S.codificarPessoas([{ id: 'r-carlos', nome: 'Carlos', equipa: 'DSA' }, { id: 'r-ana', nome: 'Ana', equipa: 'DCS', gestor: true }]);
const T = (id, nome, extra) => Object.assign({ id, nome, pai: null, semana_inicio: 1, duracao_dias: 5, depende_de: [], pessoas: [] }, extra || {});
const resposta = (tarefas, extra) => 'Aqui está:\n```json\n' + JSON.stringify(Object.assign({ tarefas }, extra || {})) + '\n```\nEspero que ajude.';
const ler = (tarefas, extra) => S.lerResposta(resposta(tarefas, extra), PESSOAS);
const agendar = (tarefas, inicio) => S.agendar(tarefas, { inicio: inicio || '2026-12-01', feriados: FERIADOS });
const porNome = (plano, nome) => plano.itens.find(x => x.tarefa.nome === nome);
const datas = (plano, nome) => [porNome(plano, nome).inicio, porNome(plano, nome).fim];

test('linhas do orçamento: só horas (formação soma preparação e sessão), sem produtos nem valores', () => {
  const linhas = S.linhasDoOrcamento({ areas: [{ linhas: [
    { seccao: 'consultoria', descricao: 'Levantamento', recurso_id: 'r-ana', dados: { horas: 32, valor_hora: 55 } },
    { seccao: 'formacao', descricao: 'Formação', recurso_id: 'r-carlos', dados: { horas_prep: 8, horas_sessao: 4 } },
    { seccao: 'deslocacao', descricao: 'Visitas', recurso_id: 'r-carlos', dados: { horas: 0, km: 80 } },
    { seccao: 'produto', descricao: 'Módulo', dados: { preco_venda: 6000 } }
  ] }] });
  assert.deepEqual(linhas.map(l => [l.descricao, l.recursoId, l.horas]), [['Levantamento', 'r-ana', 32], ['Formação', 'r-carlos', 12]]);
  assert.ok(!JSON.stringify(linhas).includes('55') && !JSON.stringify(linhas).includes('6000'));
});

test('cópia das horas guardada no projeto: linhas, total e estado', () => {
  const copia = { total: 240, orcamentos: [{ id: 'o', versao: 1, estado: 'rascunho' }], linhas: [
    { descricao: 'Implementação', recurso_id: 'r-carlos', horas: 180 }, { descricao: '', recurso_id: null, horas: '60' }, { descricao: 'Vazia', horas: 0 }] };
  const o = S.orcamentoDaCopia(copia);
  assert.deepEqual([o.versao, o.estado, o.total, o.linhas.length], ['1', 'rascunho', 240, 2]);
  assert.deepEqual(o.linhas[1], { descricao: 'Sem descrição', recursoId: null, horas: 60, detalhe: '' });
  assert.equal(S.orcamentoDaCopia({ orcamentos: [{ versao: 1, estado: 'validado' }, { versao: 2, estado: 'validado' }], linhas: copia.linhas }).estado, 'validado');
  assert.equal(S.orcamentoDaCopia(null), null);
  assert.equal(S.orcamentoDaCopia({ linhas: [] }), null);
});

test('sem orçamento, as tarefas comparam-se com as horas vendidas do projeto', () => {
  const r = ler([T('A', 'A', { pessoas: [{ codigo: 'P1', horas: 40 }] })]);
  const v = S.verificar(agendar(r.tarefas), { projeto: { horasVendidas: 100 }, nomeDe: () => 'Ana', feriados: FERIADOS });
  assert.match(v.avisos.join(' '), /o projeto tem 100 h vendidas/);
});

test('orçamento escolhido: validado, senão o da proposta em vigor, nunca um rejeitado', () => {
  const r = [{ id: 'a', proposta_id: 'p1', versao: 1, estado: 'rascunho' }, { id: 'b', proposta_id: 'p2', versao: 3, estado: 'rejeitado' }, { id: 'c', proposta_id: 'p2', versao: 2, estado: 'enviado' }];
  assert.equal(S.escolherOrcamento(r, 'p2').id, 'c');
  assert.equal(S.escolherOrcamento(r, 'p1').id, 'a');
  assert.equal(S.escolherOrcamento(r.concat({ id: 'v', proposta_id: 'p1', versao: 1, estado: 'validado' }), 'p2').id, 'v');
  assert.equal(S.escolherOrcamento([], 'p1'), null);
});

test('quem já teve um código mantém-no, mesmo que a lista de pessoas mude', () => {
  const primeiro = S.codificarPessoas([{ id: 'r-carlos', nome: 'Carlos' }]);
  assert.equal(primeiro[0].codigo, 'P1');
  const depois = S.codificarPessoas([{ id: 'r-ana', nome: 'Ana' }, { id: 'r-carlos', nome: 'Carlos' }], { 'r-carlos': 'P1' });
  assert.deepEqual(depois.map(p => [p.id, p.codigo]), [['r-carlos', 'P1'], ['r-ana', 'P2']]);
  // quem saiu do pedido continua a reservar o seu número
  assert.equal(S.codificarPessoas([{ id: 'r-rui', nome: 'Rui' }], { 'r-carlos': 'P1', 'r-ana': 'P2' })[0].codigo, 'P3');
});

test('o pedido leva códigos em vez de nomes, horas e prazos, e nenhum nome de pessoa', () => {
  assert.deepEqual(PESSOAS.map(p => [p.codigo, p.id]), [['P1', 'r-ana'], ['P2', 'r-carlos']]);
  const pedido = S.montarPedido({
    projeto: { nome: 'FabricFinder', inicio: '2026-12-02', fim: '2027-05-31', horasVendidas: 176 }, pessoas: PESSOAS,
    linhas: [{ descricao: 'Implementação', recursoId: 'r-carlos', horas: 180 }], faturas: [{ percentagem: 25, data: '2026-12-02' }]
  });
  assert.match(pedido, /L1: Implementação — P2 — 180 h/);
  assert.match(pedido, /Horas vendidas registadas no projeto: 176/);
  assert.match(pedido, /P1 — equipa DCS — gestor de projeto/);
  assert.match(pedido, /25% a 2026-12-02/);
  assert.ok(!/Carlos|Ana\b/.test(pedido));
  assert.match(S.lerResposta(pedido, PESSOAS).erro, /é o pedido/);
});

test('resposta: lê o JSON no meio do texto, traduz códigos e assinala o que não reconhece', () => {
  const r = ler([T('T1', 'Fase 1', { pessoas: [{ codigo: 'p1', horas: '16,5' }, { codigo: 'P9', horas: 4 }] }), T('T2', 'Fase 2', { depende_de: ['T1', 'T7'], duracao_dias: null })],
    { faturacao: [{ percentagem: 25, marco: 'Adjudicação', tarefa: 'T1' }], avisos: ['Prazo contraditório'] });
  assert.deepEqual(r.tarefas[0].atribuicoes, [{ recursoId: 'r-ana', horas: 16.5 }, { recursoId: '', horas: 4 }]);
  assert.deepEqual(r.tarefas[1].dependeDe, [r.tarefas[0].id]);
  assert.equal(r.tarefas[1].duracao, 5);
  assert.deepEqual(r.faturacao, [{ percentagem: 25, marco: 'Adjudicação', tarefaId: r.tarefas[0].id }]);
  assert.deepEqual(r.avisos, ['Prazo contraditório']);
  assert.ok(r.problemas.some(p => p.includes('P9')) && r.problemas.some(p => p.includes('T7')) && r.problemas.some(p => p.includes('sem duração')));
});

test('resposta: erros claros e tolerância a vírgulas a mais', () => {
  assert.match(S.lerResposta('', PESSOAS).erro, /Cola primeiro/);
  assert.match(S.lerResposta('não sei', PESSOAS).erro, /JSON/);
  assert.match(S.lerResposta('{"tarefas": []}', PESSOAS).erro, /não tem tarefas/);
  assert.equal(S.lerResposta('{"tarefas": [ {"nome": "A",}, ]}', PESSOAS).tarefas.length, 1);
});

test('datas: exemplo de quatro fases salta fins de semana e feriados', () => {
  const r = ler([
    T('F1', 'Fase 1'), T('F2', 'Fase 2', { depende_de: ['F1'], duracao_dias: 10 }), T('F3', 'Fase 3', { depende_de: ['F2'] }),
    T('F4', 'Fase 4', { depende_de: ['F3'], duracao_dias: 10 }), T('G', 'Gestão', { todo_o_projeto: true }), T('I', 'Integração', { semana_inicio: 5 })
  ]);
  const plano = agendar(r.tarefas);
  assert.deepEqual(datas(plano, 'Fase 1'), ['2026-12-02', '2026-12-09']);
  assert.deepEqual(datas(plano, 'Fase 2'), ['2026-12-10', '2026-12-23']);
  assert.deepEqual(datas(plano, 'Fase 3'), ['2026-12-24', '2026-12-31']);
  assert.deepEqual(datas(plano, 'Fase 4'), ['2027-01-04', '2027-01-15']);
  assert.deepEqual(datas(plano, 'Gestão'), ['2026-12-02', '2027-01-15']);
  assert.equal(porNome(plano, 'Integração').inicio, '2027-01-04');
  assert.deepEqual(plano.problemas, []);
});

test('subtarefas: o resumo abrange-as e a dependência do resumo passa para a primeira subtarefa', () => {
  const r = ler([
    T('F1', 'Fase 1'), T('F2', 'Fase 2', { depende_de: ['F1'] }),
    T('A', 'Sub A', { pai: 'F2', duracao_dias: 2 }), T('B', 'Sub B', { pai: 'F2', duracao_dias: 3, depende_de: ['A'] })
  ]);
  const plano = agendar(r.tarefas);
  assert.deepEqual(plano.itens.map(x => [x.tarefa.nome, x.nivel, x.resumo]), [['Fase 1', 0, false], ['Fase 2', 0, true], ['Sub A', 1, false], ['Sub B', 1, false]]);
  assert.deepEqual(porNome(plano, 'Sub A').depois, [r.tarefas[0].id]);
  assert.deepEqual(porNome(plano, 'Sub B').depois, [r.tarefas[2].id]);
  assert.deepEqual(porNome(plano, 'Fase 2').depois, []);
  assert.deepEqual(datas(plano, 'Fase 2'), [porNome(plano, 'Sub A').inicio, porNome(plano, 'Sub B').fim]);
  assert.equal(porNome(plano, 'Sub A').inicio, '2026-12-10');
});

test('excluir uma tarefa a meio mantém a cadeia; excluir um resumo leva as subtarefas', () => {
  const r = ler([T('A', 'A'), T('B', 'B', { depende_de: ['A'] }), T('C', 'C', { depende_de: ['B'] }), T('R', 'R'), T('R1', 'R1', { pai: 'R' })]);
  r.tarefas[1].incluir = false;
  r.tarefas[3].incluir = false;
  const plano = agendar(r.tarefas);
  assert.deepEqual(plano.itens.map(x => x.tarefa.nome), ['A', 'C']);
  assert.deepEqual(porNome(plano, 'C').depois, [r.tarefas[0].id]);
  assert.equal(porNome(plano, 'C').inicio, '2026-12-10');
});

test('dependências em círculo (também através de subtarefas) são cortadas e assinaladas', () => {
  const r = ler([T('A', 'A', { depende_de: ['B'] }), T('B', 'B', { depende_de: ['A'] })]);
  const plano = agendar(r.tarefas);
  assert.equal(plano.itens.length, 2);
  assert.ok(plano.problemas.some(p => p.includes('círculo')));
  const s = ler([T('P', 'P'), T('P1', 'P1', { pai: 'P', depende_de: ['Q1'] }), T('Q', 'Q'), T('Q1', 'Q1', { pai: 'Q', depende_de: ['P'] })]);
  assert.ok(agendar(s.tarefas).problemas.some(p => p.includes('círculo')));
  const c = ler([T('X', 'X', { pai: 'Y' }), T('Y', 'Y', { pai: 'X' })]);
  assert.equal(agendar(c.tarefas).itens.length, 2);
});

test('data escrita à mão vale (e fica fixa); se for antes da predecessora acabar, avisa', () => {
  const r = ler([T('A', 'A'), T('B', 'B', { depende_de: ['A'] })]);
  r.tarefas[1].inicioFixo = '2026-12-05'; // sábado -> segunda
  const plano = agendar(r.tarefas);
  assert.equal(porNome(plano, 'B').inicio, '2026-12-07');
  assert.ok(plano.problemas.some(p => p.includes('escrita à mão')));
  let n = 0;
  assert.equal(S.construir(plano, () => 'id' + (++n))[1].modoData, 'fixa');
});

test('as tarefas criadas não mudam de data quando o Gantt reagenda', () => {
  const r = ler([
    T('F1', 'Fase 1', { pessoas: [{ codigo: 'P1', horas: 32 }] }), T('F2', 'Fase 2', { depende_de: ['F1'], duracao_dias: 10 }),
    T('F3', 'Fase 3', { depende_de: ['F2'] }), T('F4', 'Fase 4', { depende_de: ['F3', 'F1'], duracao_dias: 7 })
  ]);
  const plano = agendar(r.tarefas);
  let n = 0;
  const novas = S.construir(plano, () => 'id' + (++n));
  const antes = novas.map(t => [t.inicio, t.fim]);
  const copia = JSON.parse(JSON.stringify(novas));
  A.relaxar(copia, new Map(copia.map(t => [t.id, t])), { feriados: FERIADOS });
  assert.deepEqual(copia.map(t => [t.inicio, t.fim]), antes);
  assert.deepEqual(novas[0].alocacoesHoras, { 'r-ana': 32 });
  assert.deepEqual(novas[0].recursoIds, ['r-ana']);
  assert.equal(novas[0].modoData, null);
  assert.deepEqual(novas[1].predecessores, [{ id: 'id1', tipo: 'FS', atraso: 0 }]);
  assert.equal(novas[1].modoData, 'auto');
});

test('verificações: horas contra projeto e orçamento, prazo, faturas e horas em falta', () => {
  const r = ler([
    T('A', 'Levantamento', { pessoas: [{ codigo: 'P1', horas: 48 }] }),
    T('B', 'Go-live', { depende_de: ['A'], pessoas: [{ codigo: 'P2', horas: 0 }, { horas: 6 }] })
  ], { faturacao: [{ percentagem: 25, marco: 'Go-live', tarefa: 'B' }, { percentagem: 40, marco: 'Outro' }] });
  const plano = agendar(r.tarefas);
  const v = S.verificar(plano, {
    projeto: { horasVendidas: 100, fim: '2026-12-10', faturas: [{ percentagem: 25, data: '2027-03-31' }] },
    linhas: [{ descricao: 'x', recursoId: 'r-ana', horas: 32 }], faturacao: r.faturacao, nomeDe: id => (id === 'r-ana' ? 'Ana' : 'Carlos'), feriados: FERIADOS
  });
  assert.equal(v.horas, 48);
  assert.equal(v.erros.length, 1);
  assert.match(v.erros[0], /indica as horas de Carlos/);
  const junto = v.avisos.join(' | ');
  assert.match(junto, /somam 48 h; o orçamento tem 32 h/);   // com orçamento, valem as horas dele e não as 100 do projeto
  assert.match(junto, /Ana: 48 h nas tarefas e 32 h no orçamento/);
  assert.match(junto, /9\.6 h por dia útil/);
  assert.match(junto, /6 h estão sem pessoa/);
  assert.match(junto, /depois do fim do projeto \(10\/12\/2026\)/);
  assert.match(junto, /Fatura de 25% \(Go-live\) prevista a 31\/03\/2027/);
  assert.match(junto, /40% \(Outro\) e o projeto não tem/);
});
