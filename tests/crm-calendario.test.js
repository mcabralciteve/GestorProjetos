// Testes do calendário de fechos previstos (CRM) — correr com: node --test tests/crm-calendario.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/crm-logica.js');

const etapaPorId = new Map([
  ['aberta', { id: 'aberta', categoria: 'aberta' }], ['ganha', { id: 'ganha', categoria: 'ganha' }]
]);
const op = (id, fecho, etapa) => ({ id, titulo: 'Op ' + id, etapa_id: etapa || 'aberta', data_prevista_fecho: fecho });

test('somarMes avança e recua, passando o ano', () => {
  assert.equal(C.somarMes('2026-12', 1), '2027-01');
  assert.equal(C.somarMes('2026-01', -1), '2025-12');
  assert.equal(C.somarMes('2026-12', 0), '2026-12');
  assert.equal(C.somarMes('2026-03', 14), '2027-05');
});

test('a grelha do mês são semanas inteiras, de segunda a domingo', () => {
  // Dezembro 2026: dia 1 é terça, dia 31 é quinta → 30 nov (seg) a 3 jan (dom)
  const d = C.gradeDoMes('2026-12');
  assert.equal(d[0], '2026-11-30');
  assert.equal(d[d.length - 1], '2027-01-03');
  assert.equal(d.length % 7, 0);
  assert.equal(d.length, 35);
  // Fevereiro de 2027 começa a uma segunda e acaba a um domingo: 4 semanas certas
  const f = C.gradeDoMes('2027-02');
  assert.equal(f[0], '2027-02-01');
  assert.equal(f[f.length - 1], '2027-02-28');
  assert.equal(f.length, 28);
});

test('a grelha não salta nem repete dias na mudança de hora', () => {
  for (const ym of ['2026-03', '2026-10', '2027-03']) {
    const d = C.gradeDoMes(ym);
    assert.equal(new Set(d).size, d.length);
    d.slice(1).forEach((x, i) => assert.equal(Math.round((Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8)) - Date.UTC(+d[i].slice(0, 4), +d[i].slice(5, 7) - 1, +d[i].slice(8))) / 86400000), 1));
  }
});

test('só as em curso entram; vão para o dia, sem data ou em atraso', () => {
  const ops = [
    op('a', '2026-12-15'), op('b', '2026-12-15'), op('c', '2026-12-31'),
    op('d', null), op('e', '2026-10-05'),          // sem data / atrasada fora da grelha
    op('f', '2026-12-20', 'ganha'),                 // fechada: não aparece
    op('g', '2027-03-01'),                           // futura fora do mês: não aparece
    op('h', '2026-11-30')                            // na grelha (dia do mês anterior): aparece no dia
  ];
  const r = C.calendarioDeFechos(ops, etapaPorId, '2026-12', '2026-12-09');
  assert.deepEqual(r.porDia.get('2026-12-15').map(o => o.id), ['a', 'b']);
  assert.deepEqual(r.porDia.get('2026-12-31').map(o => o.id), ['c']);
  assert.deepEqual(r.porDia.get('2026-11-30').map(o => o.id), ['h']);
  assert.deepEqual(r.semData.map(o => o.id), ['d']);
  assert.deepEqual(r.atrasadas.map(o => o.id), ['e']);
  assert.ok(![...r.porDia.values()].flat().some(o => o.id === 'f' || o.id === 'g'));
  // "doMes" só conta os dias do próprio mês (h está no fim de novembro)
  assert.deepEqual(r.doMes.map(o => o.id).sort(), ['a', 'b', 'c']);
});
