// I&D sem faturas: faturação mensal estimada (valor ÷ meses do projeto). Correr com: node --test tests/faturacao-id.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/previsao-logica.js');
const F = require('../js/analise-financeira.js');

const HOJE = '2026-11-30';
const p = extra => Object.assign({ tipoProjeto: 'id', estado: 'Em curso', valorVendido: 12000, dataInicio: '2026-09-21', dataFim: '2027-02-10', faturas: [] }, extra);
const total = f => f.reduce((s, x) => s + x.valor, 0);
const meses = f => f.map(x => x.dataPrevista.slice(0, 7) + (x.emitida ? '*' : ''));

test('valor dividido pelos meses tocados; os passados contam como emitidos, o atual e os seguintes não', () => {
  const r = L.faturacaoMensalID(p(), HOJE);
  assert.equal(r.meses, 6);
  assert.equal(r.valorMensal, 2000);
  assert.deepEqual(meses(r.faturas), ['2026-09*', '2026-10*', '2026-11', '2026-12', '2027-01', '2027-02']);
  assert.equal(total(r.faturas), 12000);
  assert.equal(r.faturas[0].dataEmissao, '2026-09-30');
  assert.equal(r.faturas[2].dataEmissao, '');
});

test('só se aplica a I&D sem faturas registadas, com valor e datas, não cancelado', () => {
  assert.equal(L.faturacaoMensalID(p({ tipoProjeto: 'servicos' }), HOJE), null);
  assert.equal(L.faturacaoMensalID(p({ faturas: [{ valor: 1 }] }), HOJE), null);
  assert.equal(L.faturacaoMensalID(p({ estado: 'Cancelado' }), HOJE), null);
  assert.equal(L.faturacaoMensalID(p({ valorVendido: 0 }), HOJE), null);
  assert.equal(L.faturacaoMensalID(p({ dataFim: '' }), HOJE), null);
  assert.equal(L.faturacaoMensalID(p({ dataFim: '2026-01-01' }), HOJE), null);
});

test('concluído: com data, o que falta entra no mês da conclusão; sem data, só os meses passados', () => {
  const com = L.faturacaoMensalID(p({ estado: 'Concluído', dataConclusao: '2026-11-12' }), HOJE);
  assert.deepEqual(meses(com.faturas), ['2026-09*', '2026-10*', '2026-11*']);
  assert.equal(com.faturas[2].valor, 8000);
  assert.equal(com.faturas[2].dataEmissao, HOJE);
  const sem = L.faturacaoMensalID(p({ estado: 'Concluído' }), HOJE);
  assert.deepEqual(meses(sem.faturas), ['2026-09*', '2026-10*']);
  const depois = L.faturacaoMensalID(p({ estado: 'Concluído', dataConclusao: '2026-08-05' }), HOJE);   // antes do início
  assert.deepEqual(meses(depois.faturas), ['2026-08*']);
  assert.equal(total(depois.faturas), 12000);
});

test('nos mapas: realizado + previsto dá o valor do projeto, e o Acompanhamento Financeiro usa o mesmo', () => {
  const { faturas } = L.faturacaoMensalID(p(), HOJE);
  const dois = L.mesesDoAno(2026).concat(L.mesesDoAno(2027));
  const real = L.realizadoDoProjeto({ valorVendido: 0, horasVendidas: 0, horas: [], faturas, hojeISO: HOJE, meses: dois });
  const prev = L.faturacaoContratada({ faturas, hojeISO: HOJE, meses: dois });
  assert.equal(L.total(real.fat, dois), 4000);
  assert.equal(L.total(prev.porMes, dois), 8000);
  assert.equal(prev.emAtraso, 0);
  const curva = F.curvaProjeto({ valorVendido: 12000, horasVendidas: 100, horas: [], faturas, meses: ['2026-10', '2026-11', '2027-02'] });
  assert.deepEqual(['2026-10', '2026-11', '2027-02'].map(m => [curva.porMes[m].planeado, curva.porMes[m].faturado]), [[4000, 4000], [6000, 4000], [12000, 4000]]);
});
