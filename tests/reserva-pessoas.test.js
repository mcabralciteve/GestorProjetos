const test = require('node:test');
const assert = require('node:assert');
const P = require('../js/reserva-pessoas.js');

test('o número acompanha a lista e conta o requisitante', () => {
  assert.strictEqual(P.numero(0, 0), 1);
  assert.strictEqual(P.numero(2, 0), 3);
});

test('quem escreve outro número mantém a diferença ao juntar ou tirar colegas', () => {
  const extras = P.extrasDe(3, 0); // duas pessoas de fora
  assert.strictEqual(P.numero(1, extras), 4);
  assert.strictEqual(P.numero(0, extras), 3);
});

test('o número nunca desce abaixo de 1', () => {
  assert.strictEqual(P.numero(0, P.extrasDe(1, 2)), 1);
});

test('a nota explica a conta', () => {
  assert.strictEqual(P.nota(0, 1, 'tu'), '(só tu)');
  assert.strictEqual(P.nota(1, 2, 'tu'), '(tu + 1 colega)');
  assert.strictEqual(P.nota(2, 5, 'tu'), '(tu + 2 colegas + 2 fora da lista)');
  assert.strictEqual(P.nota(2, 2, 'tu'), '(menos do que as 3 pessoas indicadas — confirma)');
  assert.strictEqual(P.nota(0, 1, 'Ana Sá'), '(só Ana Sá)');
  assert.strictEqual(P.nota(1, NaN, 'tu'), '');
});

test('não propõe o requisitante, os já escolhidos nem quem está inativo', () => {
  const recursos = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd', saiu: true }];
  assert.deepStrictEqual(P.candidatas(recursos, 'a', [{ id: 'b' }], r => r.saiu).map(r => r.id), ['c']);
});

test('emails em conhecimento: o atual de cada pessoa, sem repetir; quem não tem fica à parte', () => {
  const recursos = [{ id: 'a', email: 'a@x.pt ' }, { id: 'b', email: 'a@x.pt' }, { id: 'c', email: '' }];
  const r = P.emails([{ id: 'a', nome: 'A' }, { id: 'b', nome: 'B' }, { id: 'c', nome: 'C' }, { id: 'z', nome: 'Z' }], recursos);
  assert.deepStrictEqual(r, { emails: ['a@x.pt'], semEmail: ['C', 'Z'] });
});

test('junta os nomes em português', () => {
  assert.strictEqual(P.juntar([]), '');
  assert.strictEqual(P.juntar(['A']), 'A');
  assert.strictEqual(P.juntar(['A', 'B', 'C']), 'A, B e C');
});
