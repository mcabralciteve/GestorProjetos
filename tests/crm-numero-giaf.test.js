// Nº GIAF da conta: repetidas, importação e preenchimento. Correr com: node --test tests/crm-numero-giaf.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/crm-logica.js');

const contas = [{ id: 'a', nome: 'Alfa Têxteis', nif: '500000000', numero_giaf: '00123' }, { id: 'b', nome: 'Beta', nif: '', numero_giaf: null }];

test('o mesmo Nº GIAF (com ou sem zeros à esquerda) conta como a mesma conta; vazio não', () => {
  assert.equal(C.duplicadoConta(contas, { nome: 'Outro nome', nif: '', numero_giaf: '123' }).id, 'a');
  assert.equal(C.duplicadoConta(contas, { nome: 'Gama', nif: '', numero_giaf: '' }), null);
  assert.equal(C.duplicadoConta(contas, { nome: 'Gama', nif: '', numero_giaf: '124' }), null);
  assert.equal(C.duplicadoConta(contas, { nome: 'Alfa Têxteis', numero_giaf: '123' }, 'a'), null);
});

test('importação: reconhece a coluna e preenche o Nº GIAF das contas que ainda não o têm', () => {
  const matriz = [['Nº GIAF', 'Nome', 'NIF'], ['456', 'Beta', ''], ['999', 'Alfa Têxteis', '500000000'], ['789', 'Delta', '']];
  const mapa = C.autoMapear(matriz[0], C.CAMPOS_CONTA);
  assert.deepEqual([mapa.numero_giaf, mapa.nome, mapa.nif], [0, 1, 2]);
  const r = C.prepararContas(matriz, mapa, contas, { atualizarExistentes: true, estadoPadrao: 'ativo', recursos: [] });
  assert.deepEqual(r.novas.map(c => [c.nome, c.numero_giaf]), [['Delta', '789']]);
  assert.equal(r.atualizar.find(u => u.existente.id === 'b').patch.numero_giaf, '456');
  assert.ok(!r.atualizar.some(u => u.existente.id === 'a' && 'numero_giaf' in u.patch), 'um número já preenchido não se troca');
  assert.ok(r.avisos.some(a => /já tem o Nº GIAF 00123/.test(a.motivo)));
});

test('também se reconhece "N.º Cliente" sem confundir com o nome do cliente', () => {
  const mapa = C.autoMapear(['Cliente', 'N.º Cliente'], C.CAMPOS_CONTA);
  assert.deepEqual([mapa.nome, mapa.numero_giaf], [0, 1]);
});
