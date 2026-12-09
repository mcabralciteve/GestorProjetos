// Testes do comprovativo do ganho (CRM) — correr com: node --test tests/crm-ganho-comprovativo.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/crm-logica.js');

const etapaPorId = new Map([
  ['aberta', { id: 'aberta', categoria: 'aberta' }], ['ganha', { id: 'ganha', categoria: 'ganha' }], ['perdida', { id: 'perdida', categoria: 'perdida' }]
]);
const op = (id, extra) => Object.assign({ id, etapa_id: 'ganha', titulo: 'Op ' + id, ganho_prova_tipo: null }, extra);

test('adjudicação e contrato pedem a ligação ao documento', () => {
  for (const tipo of ['adjudicacao', 'contrato']) {
    assert.equal(C.validarProvaGanho({ tipo, ref: '' }).ok, false);
    assert.equal(C.validarProvaGanho({ tipo, ref: 'ab' }).ok, false);
    const v = C.validarProvaGanho({ tipo, ref: '  https://citeve.sharepoint.com/adj.pdf ', data: '2026-12-01' });
    assert.equal(v.ok, true);
    assert.deepEqual(v.campos, { ganho_prova_tipo: tipo, ganho_prova_ref: 'https://citeve.sharepoint.com/adj.pdf', ganho_prova_data: '2026-12-01' });
  }
});

test('fatura pede o nº; a data inválida é ignorada', () => {
  assert.equal(C.validarProvaGanho({ tipo: 'fatura', ref: '' }).ok, false);
  const v = C.validarProvaGanho({ tipo: 'fatura', ref: 'FT 2026/123', data: '01/12/2026' });
  assert.equal(v.ok, true);
  assert.equal(v.campos.ganho_prova_data, null);
});

test('a exceção pede um motivo com pelo menos 15 caracteres e não leva ligação', () => {
  assert.equal(C.validarProvaGanho({ tipo: 'excecao', motivo: 'curto' }).ok, false);
  assert.equal(C.validarProvaGanho({ tipo: 'excecao', motivo: '               ' }).ok, false);
  const v = C.validarProvaGanho({ tipo: 'excecao', ref: 'ignorado', motivo: ' Cliente confirmou por telefone ' });
  assert.equal(v.ok, true);
  assert.deepEqual(v.campos, { ganho_prova_tipo: 'excecao', ganho_prova_ref: '', ganho_prova_data: null, ganho_excecao_motivo: 'Cliente confirmou por telefone' });
});

test('sem tipo, ou com um tipo desconhecido, não passa', () => {
  assert.equal(C.validarProvaGanho({}).ok, false);
  assert.equal(C.validarProvaGanho({ tipo: 'verbal', ref: 'abcdef' }).ok, false);
  assert.equal(C.validarProvaGanho(null).ok, false);
});

test('confirmação forte: escrever o título (sem maiúsculas nem acentos) e assumir a responsabilidade', () => {
  assert.equal(C.confirmacaoExcecaoOk('Projeto Têxtil Lda', 'projeto textil lda', true), true);
  assert.equal(C.confirmacaoExcecaoOk('Projeto Têxtil', ' PROJETO   TEXTIL ', true), true);
  assert.equal(C.confirmacaoExcecaoOk('Projeto Têxtil', 'projeto textil', false), false);
  assert.equal(C.confirmacaoExcecaoOk('Projeto Têxtil', 'projeto', true), false);
  assert.equal(C.confirmacaoExcecaoOk('', '', true), false);
});

test('estado do comprovativo: ok, exceção, anterior à regra, ou não ganha', () => {
  assert.equal(C.estadoProvaGanho(op('1', { ganho_prova_tipo: 'adjudicacao' }), etapaPorId), 'ok');
  assert.equal(C.estadoProvaGanho(op('2', { ganho_prova_tipo: 'fatura' }), etapaPorId), 'ok');
  assert.equal(C.estadoProvaGanho(op('3', { ganho_prova_tipo: 'excecao' }), etapaPorId), 'excecao');
  assert.equal(C.estadoProvaGanho(op('4'), etapaPorId), 'anterior');
  assert.equal(C.estadoProvaGanho(op('5', { etapa_id: 'aberta' }), etapaPorId), null);
  assert.equal(C.estadoProvaGanho(op('6', { etapa_id: 'perdida', ganho_prova_tipo: 'contrato' }), etapaPorId), null);
});

test('ganhas sem comprovativo: só as de exceção, mais recentes primeiro (as anteriores à regra não alarmam)', () => {
  const ops = [
    op('a', { ganho_prova_tipo: 'excecao', ganho_em: '2026-11-01T10:00:00Z' }),
    op('b', { ganho_prova_tipo: 'excecao', ganho_em: '2026-12-05T10:00:00Z' }),
    op('c'), op('d', { ganho_prova_tipo: 'fatura' }), op('e', { etapa_id: 'aberta' })
  ];
  assert.deepEqual(C.ganhasSemComprovativo(ops, etapaPorId).map(o => o.id), ['b', 'a']);
});

test('faturas emitidas do projeto: só as emitidas e com nº, mais recentes primeiro', () => {
  const p = { faturas: [
    { emitida: true, numeroRegisto: 'FT 1', dataEmissao: '2026-03-01', valor: 100 },
    { emitida: false, numeroRegisto: 'FT 2', dataEmissao: '', valor: 50 },
    { emitida: true, numeroRegisto: '', dataEmissao: '2026-04-01', valor: 70 },
    { emitida: true, numeroRegisto: 'FT 4', dataEmissao: '2026-06-01', valor: 200 }
  ] };
  assert.deepEqual(C.faturasEmitidas(p), [{ ref: 'FT 4', data: '2026-06-01', valor: 200 }, { ref: 'FT 1', data: '2026-03-01', valor: 100 }]);
  assert.deepEqual(C.faturasEmitidas(null), []);
  assert.deepEqual(C.faturasEmitidas({}), []);
});
