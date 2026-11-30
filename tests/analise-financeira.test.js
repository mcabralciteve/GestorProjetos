// Testes do modelo de reconhecimento de proveito (POC) — correr com:
// node --test tests/analise-financeira.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../js/analise-financeira.js');

test('mesesEntre e fimDoMes', () => {
  assert.deepEqual(F.mesesEntre('2026-07-15', '2026-09-05'), ['2026-07', '2026-08', '2026-09']);
  assert.equal(F.fimDoMes('2026-02'), '2026-02-28'); // 2026 não é bissexto
  assert.equal(F.fimDoMes('2024-02'), '2024-02-29'); // 2024 é bissexto
  assert.equal(F.fimDoMes('2026-04'), '2026-04-30');
});

test('sem horas vendidas -> projeto excluído (null)', () => {
  assert.equal(F.curvaProjeto({ valorVendido: 1000, horasVendidas: 0, horas: [], faturas: [], meses: ['2026-01'] }), null);
  assert.equal(F.curvaProjeto({ valorVendido: 1000, horas: [], faturas: [], meses: ['2026-01'] }), null);
});

test('reconhecido acompanha as horas reais, proporcional ao vendido, sem ultrapassar 100%', () => {
  const c = F.curvaProjeto({
    valorVendido: 10000, horasVendidas: 100,
    horas: [
      { data: '2026-01-10', equipaId: 'E1', valor: 20 },
      { data: '2026-02-10', equipaId: 'E1', valor: 30 },
      { data: '2026-03-10', equipaId: 'E1', valor: 80 } // total 130h > 100h vendidas -> capado a 100%
    ],
    faturas: [],
    meses: ['2026-01', '2026-02', '2026-03']
  });
  assert.equal(c.porMes['2026-01'].horasTotal, 20);
  assert.equal(c.porMes['2026-01'].reconhecido, 2000); // 20/100 * 10000
  assert.equal(c.porMes['2026-02'].horasTotal, 50);
  assert.equal(c.porMes['2026-02'].reconhecido, 5000);
  assert.equal(c.porMes['2026-03'].horasTotal, 130);
  assert.equal(c.porMes['2026-03'].reconhecido, 10000); // capado a 100% do valorVendido, não 13000
});

test('planeado e faturado só contam faturas até ao fim de cada mês', () => {
  const c = F.curvaProjeto({
    valorVendido: 10000, horasVendidas: 100,
    horas: [{ data: '2026-01-05', equipaId: 'E1', valor: 10 }],
    faturas: [
      { dataPrevista: '2026-01-15', valor: 3000, emitida: true, dataEmissao: '2026-01-20' },
      { dataPrevista: '2026-03-01', valor: 7000, emitida: false, dataEmissao: '' }
    ],
    meses: ['2026-01', '2026-02', '2026-03']
  });
  assert.equal(c.porMes['2026-01'].planeado, 3000);
  assert.equal(c.porMes['2026-01'].faturado, 3000);
  assert.equal(c.porMes['2026-02'].planeado, 3000);   // a 2ª fatura só está prevista para março
  assert.equal(c.porMes['2026-02'].faturado, 3000);
  assert.equal(c.porMes['2026-03'].planeado, 10000);  // já conta as duas
  assert.equal(c.porMes['2026-03'].faturado, 3000);   // a 2ª nunca foi emitida
});

test('repartição por equipa acompanha a quota de horas de cada uma, nas três curvas', () => {
  const c = F.curvaProjeto({
    valorVendido: 10000, horasVendidas: 100,
    horas: [
      { data: '2026-01-05', equipaId: 'E1', valor: 30 },
      { data: '2026-01-10', equipaId: 'E2', valor: 10 } // E1: 75%, E2: 25%
    ],
    faturas: [{ dataPrevista: '2026-01-01', valor: 4000, emitida: true, dataEmissao: '2026-01-01' }],
    meses: ['2026-01']
  });
  const m = c.porMes['2026-01'];
  assert.equal(m.horasTotal, 40);
  assert.equal(m.reconhecido, 4000); // 40/100 * 10000
  assert.ok(Math.abs(m.porEquipa.E1.reconhecido - 3000) < 1e-9); // 75% de 4000
  assert.ok(Math.abs(m.porEquipa.E2.reconhecido - 1000) < 1e-9); // 25% de 4000
  assert.ok(Math.abs(m.porEquipa.E1.planeado - 3000) < 1e-9);
  assert.ok(Math.abs(m.porEquipa.E2.faturado - 1000) < 1e-9);
  // nada se perde na repartição
  assert.ok(Math.abs((m.porEquipa.E1.reconhecido + m.porEquipa.E2.reconhecido) - m.reconhecido) < 1e-9);
});

test('sem nenhuma hora lançada mas já com fatura -> vai para a equipa própria do projeto', () => {
  const c = F.curvaProjeto({
    valorVendido: 10000, horasVendidas: 100, equipaIdProjeto: 'E9',
    horas: [],
    faturas: [{ dataPrevista: '2026-01-01', valor: 2000, emitida: false }],
    meses: ['2026-01']
  });
  const m = c.porMes['2026-01'];
  assert.equal(m.reconhecido, 0);
  assert.equal(m.planeado, 2000);
  assert.deepEqual(Object.keys(m.porEquipa), ['E9']);
  assert.equal(m.porEquipa.E9.planeado, 2000);
});

test('sem hora nem fatura nenhuma -> mês sem nenhuma equipa (nada para repartir)', () => {
  const c = F.curvaProjeto({ valorVendido: 10000, horasVendidas: 100, horas: [], faturas: [], meses: ['2026-01'] });
  assert.deepEqual(c.porMes['2026-01'].porEquipa, {});
});

test('horas sem equipaId (pessoa sem equipa) caem em SEM_EQUIPA, não se perdem', () => {
  const c = F.curvaProjeto({
    valorVendido: 10000, horasVendidas: 100,
    horas: [{ data: '2026-01-05', equipaId: null, valor: 10 }],
    faturas: [], meses: ['2026-01']
  });
  const m = c.porMes['2026-01'];
  assert.deepEqual(Object.keys(m.porEquipa), [F.SEM_EQUIPA]);
  assert.equal(m.porEquipa[F.SEM_EQUIPA].reconhecido, m.reconhecido);
});

// ---------- Conclusão do projeto ----------
const base = (extra) => Object.assign({
  valorVendido: 10000, horasVendidas: 100, faturas: [], meses: ['2026-01', '2026-02', '2026-03', '2026-04'],
  horas: [{ data: '2026-01-10', equipaId: 'E1', valor: 40 }, { data: '2026-02-10', equipaId: 'E2', valor: 30 }]
}, extra || {});

test('concluído com menos horas: o que falta reconhece-se no mês da data de conclusão e fica daí em diante', () => {
  const c = F.curvaProjeto(base({ dataConclusao: '2026-03-17' }));
  assert.deepEqual(['2026-01', '2026-02', '2026-03', '2026-04'].map(m => c.porMes[m].reconhecido), [4000, 7000, 10000, 10000]);
  // a repartição por equipa mantém a quota de horas, agora sobre o valor inteiro
  assert.equal(Math.round(c.porMes['2026-03'].porEquipa.E1.reconhecido), 5714);
  assert.equal(Math.round(c.porMes['2026-03'].porEquipa.E1.reconhecido + c.porMes['2026-03'].porEquipa.E2.reconhecido), 10000);
});

test('a data real manda: no último dia do mês conta nesse mês; sem data (ou cancelado) fica só o das horas', () => {
  assert.equal(F.curvaProjeto(base({ dataConclusao: '2026-02-28' })).porMes['2026-02'].reconhecido, 10000);
  assert.equal(F.curvaProjeto(base({ dataConclusao: '' })).porMes['2026-04'].reconhecido, 7000);
  assert.equal(F.curvaProjeto(base()).porMes['2026-04'].reconhecido, 7000);
});

test('concluído sem horas nenhumas: o valor vai para a equipa do projeto', () => {
  const c = F.curvaProjeto(base({ horas: [], equipaIdProjeto: 'EP', dataConclusao: '2026-02-05' }));
  assert.equal(c.porMes['2026-01'].reconhecido, 0);
  assert.equal(c.porMes['2026-02'].porEquipa.EP.reconhecido, 10000);
});

test('por reconhecer pelas horas e validação da data de conclusão', () => {
  assert.equal(F.porReconhecerPelasHoras(10000, 100, 70), 3000);
  assert.equal(F.porReconhecerPelasHoras(10000, 100, 130), 0);
  assert.equal(F.porReconhecerPelasHoras(10000, 0, 5), 0);
  assert.equal(F.erroDataConclusao('2026-11-30', '2026-11-30'), '');
  assert.match(F.erroDataConclusao('', '2026-11-30'), /Indica/);
  assert.match(F.erroDataConclusao('2026-12-01', '2026-11-30'), /futuro/);
  assert.match(F.erroDataConclusao('2026-02-30', '2026-11-30'), /não é válida/);
  assert.match(F.erroDataConclusao('0026-02-01', '2026-11-30'), /não é válida/);
});
