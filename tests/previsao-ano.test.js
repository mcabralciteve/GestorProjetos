// Previsão por ano civil: realizado nos meses passados + previsão nos seguintes. Correr com: node --test tests/previsao-ano.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../js/previsao-logica.js');
const F = require('../js/analise-financeira.js');

const HOJE = '2026-11-30', ANO = L.mesesDoAno(2026);
const arred = n => Math.round(n * 100) / 100;
const soma = s => L.total(s, ANO);
const horas = [{ data: '2026-04-10', equipaId: 'E1', valor: 10 }, { data: '2026-09-15', equipaId: 'E1', valor: 20 }, { data: '2026-09-20', equipaId: 'E2', valor: 20 }, { data: '2026-11-05', equipaId: 'E2', valor: 10 }];
const real = extra => L.realizadoDoProjeto(Object.assign({ valorVendido: 10000, horasVendidas: 100, equipaProjeto: 'E1', horas, faturas: [], hojeISO: HOJE, meses: ANO }, extra));

test('meses do ano e anos que se podem ver', () => {
  assert.equal(ANO.length, 12);
  assert.deepEqual([ANO[0], ANO[11]], ['2026-01', '2026-12']);
  assert.deepEqual(L.anosComDados([], HOJE), [2026, 2027, 2028]);
  assert.deepEqual(L.anosComDados(['2025-03-01', '0026-01-01', ''], HOJE), [2025, 2026, 2027, 2028]);
  assert.deepEqual(L.anosComDados(['2026-04-01'], '2027-02-01'), [2026, 2027, 2028, 2029]);
});

test('realizado por mês = o do Acompanhamento Financeiro (diferença do acumulado), meses futuros a zero', () => {
  const r = real();
  const curva = F.curvaProjeto({ valorVendido: 10000, horasVendidas: 100, horas, faturas: [], meses: ANO });
  ANO.slice(0, 11).forEach((m, i) => assert.equal(arred(r.rec[m]), arred(curva.porMes[m].reconhecido - (i ? curva.porMes[ANO[i - 1]].reconhecido : 0)), m));
  assert.equal(r.rec['2026-04'], 1000);
  assert.equal(r.rec['2026-09'], 4000);
  assert.equal(r.rec['2026-12'], 0);
  // por equipa: a quota das horas de cada mês; a soma é o projeto inteiro
  assert.equal(r.recPorEquipa.E1['2026-09'], 2000);
  assert.equal(r.recPorEquipa.E2['2026-09'], 2000);
  assert.equal(arred(soma(r.recPorEquipa.E1) + soma(r.recPorEquipa.E2)), arred(soma(r.rec)));
});

test('realizado + previsto = valor vendido; num ano seguinte não há realizado', () => {
  const dois = ANO.concat(L.mesesDoAno(2027));
  const prev = L.reconhecimentoBacklog({ valorVendido: 10000, horasVendidas: 100, horasRegistadas: 60, tarefas: [{ inicio: '2026-12-01', fim: '2027-02-26', horasPorFazer: 40 }], prazo: { inicio: '2026-01-01', fim: '2027-02-26' }, hojeISO: HOJE, meses: dois });
  assert.equal(arred(soma(real().rec) + L.total(prev.porMes, dois)), 10000);
  assert.equal(L.total(real({ meses: L.mesesDoAno(2027) }).rec, L.mesesDoAno(2027)), 0);
});

test('conclusão: o que falta entra no mês da data real; horas de anos anteriores não se repetem', () => {
  const r = real({ dataConclusao: '2026-10-15' });
  assert.equal(r.rec['2026-10'], 5000);
  assert.equal(arred(soma(r.rec)), 10000);
  assert.ok(r.recPorEquipa.E2['2026-10'] > 0);          // mês sem horas: pela quota acumulada
  const antigas = real({ horas: [{ data: '2025-06-01', equipaId: 'E1', valor: 30 }, { data: '2026-02-01', equipaId: 'E1', valor: 10 }] });
  assert.equal(arred(soma(antigas.rec)), 1000);
});

test('faturas emitidas pelo mês de emissão; sem data ou por emitir não são realizado; sem valor vendido só há faturas', () => {
  const faturas = [{ emitida: true, dataEmissao: '2026-06-03', valor: 3000 }, { emitida: true, dataEmissao: '', valor: 5 }, { emitida: false, dataEmissao: '2026-07-01', valor: 7 }];
  const r = real({ faturas, valorVendido: 0 });
  assert.equal(r.fat['2026-06'], 3000);
  assert.equal(soma(r.fat), 3000);
  assert.equal(soma(r.rec), 0);
});

test('faturas por emitir depois do ano; custo da equipa em meses inteiros quando se pede', () => {
  const f = L.faturacaoContratada({ faturas: [{ dataPrevista: '2027-03-01', valor: 100 }, { dataPrevista: '2026-12-01', valor: 40 }], hojeISO: HOJE, meses: ANO });
  assert.equal(f.depois, 100);
  assert.equal(f.porMes['2026-12'], 40);
  assert.equal(L.faturacaoContratada({ faturas: [{ dataPrevista: '2026-10-01', valor: 9 }], hojeISO: HOJE, meses: L.mesesDoAno(2027) }).depois, 0);   // em atraso não é "depois"
  const pessoas = [{ id: 'a', precoCusto: 10 }, { id: 'saiu', precoCusto: 10, ativo: false, dataSaida: '2026-02-27' }];
  const inteiro = L.custoEquipa({ pessoas, meses: ANO, hojeISO: HOJE, feriados: new Set(), horasDia: 8, desdeISO: '' });
  assert.equal(inteiro.porMes['2026-01'], 2 * 22 * 80);
  assert.equal(inteiro.porMes['2026-03'], 22 * 80);
  const deHoje = L.custoEquipa({ pessoas, meses: ANO, hojeISO: HOJE, feriados: new Set(), horasDia: 8 });
  assert.equal(deHoje.porMes['2026-01'], 0);
  assert.equal(deHoje.porMes['2026-11'], 80);
});

function montar() {
  const tarefa = { id: 't', inicio: '2026-12-01', fim: '2026-12-31', progresso: 0, recursoIds: ['ana'], horas: { ana: 20 } };
  const projeto = (id, estado, extra) => Object.assign({ id, nome: id, equipaId: 'DCS', estado, valorVendido: 10000, horasVendidas: 100, tipoProjeto: 'servicos', faturas: [], tarefas: [], dataInicio: '2026-01-01', dataFim: '2027-06-30' }, extra);
  const S = {
    departamentos: [{ id: 'dtd', nome: 'DTD' }], equipas: [{ id: 'DCS', nome: 'DCS', departamentoId: 'dtd' }, { id: 'RPA', nome: 'RPA', departamentoId: 'dtd' }],
    recursos: [{ id: 'ana', nome: 'Ana', equipaId: 'DCS', precoCusto: 20 }, { id: 'rui', nome: 'Rui', equipaId: 'RPA', precoCusto: 30 }], feriados: [],
    registos: [{ projetoId: 'curso', pessoa: 'Ana', data: '2026-09-10', horas: 30 }, { projetoId: 'curso', pessoa: 'Rui', data: '2026-09-11', horas: 10 }, { projetoId: 'anulado', pessoa: 'Rui', data: '2026-05-04', horas: 25 }, { projetoId: 'fechado', pessoa: 'Ana', data: '2026-03-02', horas: 5 }],
    projetos: {
      curso: projeto('curso', 'Em curso', { tarefas: [tarefa], faturas: [{ emitida: true, dataEmissao: '2026-06-01', valor: 2000, dataPrevista: '2026-06-01' }, { emitida: false, dataPrevista: '2026-12-15', valor: 8000 }] }),
      anulado: projeto('anulado', 'Cancelado', { faturas: [{ emitida: false, dataPrevista: '2026-12-15', valor: 999 }] }),
      fechado: projeto('fechado', 'Concluído', { dataConclusao: '2026-08-20' })
    }
  };
  const App = { state: S, souAdmin: () => true, temFilhos: () => false, horasAlocadas: (t, rid) => t.horas[rid] || 0, horasJaRegistadasTarefa: () => 0,
    registoPertenceAoProjeto: (r, p) => r.projetoId === p.id, rotuloProjeto: p => p.nome, valorFatura: f => f.valor,
    orgDoRecursoEm: id => ({ equipaId: (S.recursos.find(r => r.id === id) || {}).equipaId || '' }) };
  const esc = s => String(s);
  const ctx = { App, Crm: { carregado: false }, console, escapeHtml: esc, escapeAttr: esc, Capacidade: { HORAS_DIA: 8 }, DateUtil: { todayISO: () => HOJE }, document: { getElementById: () => null, querySelectorAll: () => [] }, module: undefined };
  vm.createContext(ctx);
  const ler = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8').replace(/if \(typeof module[^\n]*\n?/g, '');
  vm.runInContext(ler('previsao-logica.js'), ctx);
  vm.runInContext(ler('previsao.js'), ctx);
  return { Previsao: vm.runInContext('Previsao', ctx), S };
}

test('ecrã: no ano atual há realizado e previsto; cancelados e concluídos entram só pelo realizado', () => {
  const { Previsao } = montar();
  const { linhas, custos } = Previsao.calcular(HOJE, ANO);
  const de = id => linhas.find(l => l.id === id);
  assert.deepEqual(Array.from(linhas, l => l.id).sort(), ['anulado', 'curso', 'fechado']);
  assert.equal(de('curso').real.rec['2026-09'], 4000);
  assert.equal(de('curso').real.fat['2026-06'], 2000);
  assert.equal(de('curso').fat.porMes['2026-12'], 8000);
  assert.equal(de('curso').rec.porReconhecer, 6000);
  assert.equal(de('anulado').rec, null);
  assert.equal(de('anulado').fat.total, 0);
  assert.equal(de('anulado').real.rec['2026-05'], 2500);
  assert.equal(de('fechado').real.rec['2026-08'], 9500);
  // custo das horas registadas: 30 h × 20 € + 10 h × 30 €, em setembro; as planeadas em dezembro
  const c = Previsao.filtrarCustos(custos, ANO).find(x => x.id === 'curso');
  assert.equal(c.porMes['2026-09'], 900);
  assert.equal(arred(c.porMes['2026-12']), 400);
  assert.equal(arred(soma(Previsao.serieDoItem(de('curso'), true, ANO))), arred(4000 + soma(de('curso').rec.porMes)));
  assert.match(Previsao.pressupostos(de('anulado'), null), /Realizado no ano[\s\S]*cancelado/);
});

test('ecrã: filtro por Área leva a parte realizada de cada equipa; 2027 não tem realizado', () => {
  const { Previsao } = montar();
  const { linhas } = Previsao.calcular(HOJE, ANO);
  Previsao.filtros.equipa = 'RPA';
  const rpa = Previsao.filtrar(linhas);
  const curso = rpa.find(l => l.id === 'curso');
  assert.equal(curso.real.rec['2026-09'], 1000);
  assert.equal(soma(curso.real.fat), 0);                      // a fatura é do projeto (DCS)
  assert.ok(rpa.some(l => l.id === 'anulado'));
  assert.ok(!rpa.some(l => l.id === 'fechado'));
  Previsao.filtros.equipa = '';
  const anoSeguinte = L.mesesDoAno(2027);
  const seguinte = Previsao.calcular(HOJE, anoSeguinte).linhas;
  assert.deepEqual(Array.from(seguinte, l => l.id), ['curso']);
  assert.equal(L.total(seguinte[0].real.rec, anoSeguinte), 0);
  assert.ok(L.total(seguinte[0].rec.porMes, anoSeguinte) > 0);
});

test('ecrã: um projeto de I&D sem faturas leva a faturação mensal, mesmo marcado "sem faturação"', () => {
  const { Previsao, S } = montar();
  Object.assign(S.projetos.curso, { tipoProjeto: 'id', semFaturacao: true, faturas: [], valorVendido: 18000, dataInicio: '2026-01-01', dataFim: '2027-06-30' });
  const linha = Previsao.calcular(HOJE, ANO).linhas.find(l => l.id === 'curso');
  assert.equal(linha.faturacaoMensal, 1000);
  assert.equal(linha.semFaturacao, false);
  assert.equal(soma(linha.real.fat), 10000);              // janeiro a outubro
  assert.equal(soma(linha.fat.porMes), 2000);             // novembro e dezembro
  assert.equal(linha.fat.depois, 0);
  assert.match(Previsao.pressupostos(linha, 0), /faturação mensal estimada de 1\s?000 € \(valor do projeto ÷ 18 meses\)/);
});
