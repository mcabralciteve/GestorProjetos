// Reserva de viaturas: escolher o cliente e preencher a localidade — correr com: node --test tests/reserva-clientes.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/reserva-clientes.js');

const lista = [
  { id: '1', nome: 'Barcelcom Têxteis S.A', localidade: 'Tamel' },
  { id: '2', nome: 'Têxteis Alfa', localidade: 'Fafe' },
  { id: '3', nome: 'Mehler Engineered Products Portugal, Lda', localidade: 'Vizela' },
  { id: '4', nome: 'Sem Morada SA', localidade: '' }
];

test('filtra à medida que se escreve, sem ligar a acentos nem maiúsculas', () => {
  assert.deepEqual(R.filtrar(lista, 'mehl').map(c => c.id), ['3']);
  assert.deepEqual(R.filtrar(lista, 'TEXTEIS').map(c => c.id), ['2', '1']);          // primeiro o que começa assim
  assert.deepEqual(R.filtrar(lista, 'texteis barc').map(c => c.id), ['1']);          // todas as palavras
  assert.deepEqual(R.filtrar(lista, 'inexistente'), []);
  assert.deepEqual(R.filtrar(lista, '   '), []);
});

test('encontra o cliente pelo nome completo ou pela conta do projeto', () => {
  assert.equal(R.encontrar(lista, '  texteis  alfa ').id, '2');
  assert.equal(R.encontrar(lista, 'Texteis'), null);
  assert.equal(R.encontrar(lista, 'outro nome', '3').id, '3');
  assert.equal(R.encontrar(lista, 'Têxteis Alfa', 'apagada').id, '2');
});

test('localidade: preenche sozinha, deixa alterar e não apaga o que a pessoa escreveu', () => {
  const p = (atual, automatica, cliente, escolhido) => R.proximaLocalidade({ atual, automatica, cliente, escolhido });
  assert.deepEqual(p('', '', lista[0], true), { valor: 'Tamel', automatica: 'Tamel' });
  // escolher outro cliente troca-a; deixar de ser um cliente conhecido limpa a que a app pôs
  assert.deepEqual(p('Tamel', 'Tamel', lista[1], true), { valor: 'Fafe', automatica: 'Fafe' });
  assert.deepEqual(p('Fafe', 'Fafe', null, false), { valor: '', automatica: '' });
  assert.deepEqual(p('Fafe', 'Fafe', lista[3], true), { valor: '', automatica: '' });
  // escrita pela pessoa: fica enquanto ela escreve o cliente; só uma escolha explícita com localidade a substitui
  assert.deepEqual(p('Porto', 'Fafe', null, false), { valor: 'Porto', automatica: '' });
  assert.deepEqual(p('Porto', '', lista[0], false), { valor: 'Porto', automatica: '' });
  assert.deepEqual(p('Porto', '', lista[3], true), { valor: 'Porto', automatica: '' });
  assert.deepEqual(p('Porto', '', lista[0], true), { valor: 'Tamel', automatica: 'Tamel' });
});

test('a sugestão marcada (Tab/Enter) é a do nome exato, senão a primeira', () => {
  assert.equal(R.preferida(R.filtrar(lista, 'texteis'), 'texteis'), 0);
  assert.equal(R.preferida([lista[0], lista[1]], ' texteis alfa '), 1);
  assert.equal(R.preferida([], 'nada'), -1);
});
