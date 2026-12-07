const test = require('node:test');
const assert = require('node:assert');
const H = require('../js/reserva-historico.js');
const V = require('../js/reserva-viatura.js');

const ctx = {
  projetos: { p1: { id: 'p1', nome: 'Alfa', cliente: 'Têxtil Norte' } },
  recursos: [{ id: 'ana', equipaId: 'dsa' }, { id: 'rui', equipaId: 'dev' }, { id: 'eva', equipaId: 'fin' }],
  equipas: [{ id: 'dsa', departamentoId: 'dtd' }, { id: 'dev', departamentoId: 'dtd' }, { id: 'fin', departamentoId: 'dgi' }],
  decompor: j => V.decomporJustificacao(j),
  rotuloProjeto: p => `${p.cliente} — ${p.nome}`
};
const nomes = {
  departamentos: [{ id: 'dtd', nome: 'DTD' }, { id: 'dgi', nome: 'DGI' }],
  equipas: [{ id: 'dsa', nome: 'DSA' }, { id: 'dev', nome: 'DEV' }, { id: 'fin', nome: 'DGI-Financiamento' }]
};
const pedido = (id, quem, extra) => Object.assign({
  id, requisitanteId: quem, requisitanteNome: quem, projetoId: null, projetoNome: 'Atividade Comercial',
  justificacao: V.comporJustificacao({ texto: 'Reunião', empresa: 'Riopele', localidade: 'Pousada de Saramagos', distanciaKm: '40', numPessoas: 1 }),
  dataInicio: '2026-11-10', dataFim: '2026-11-10'
}, extra);
const linhas = [
  pedido('1', 'ana'),
  pedido('2', 'rui', { projetoId: 'p1', projetoNome: 'Alfa', justificacao: 'Pedido antigo sem destino', dataInicio: '2026-11-20', dataFim: '2026-11-22' }),
  pedido('3', 'eva', { dataInicio: '2026-12-01', dataFim: '2026-12-01' })
].map(r => H.linha(r, ctx));
const ids = f => H.filtrar(linhas, Object.assign(H.vazios(), f)).map(l => l.r.id);

test('cliente: o destino do pedido ou o cliente do projeto, sem ligar a acentos', () => {
  assert.strictEqual(linhas[1].empresa, 'Têxtil Norte');
  assert.deepStrictEqual(ids({ cliente: 'riopele' }), ['1', '3']);
  assert.deepStrictEqual(ids({ cliente: 'textil norte' }), ['2']);
});

test('projeto ou atividade', () => {
  assert.deepStrictEqual(ids({ projeto: 'p1' }), ['2']);
  assert.deepStrictEqual(ids({ projeto: 'nome:Atividade Comercial' }), ['1', '3']);
});

test('datas: entra a viagem que toca o intervalo', () => {
  assert.deepStrictEqual(ids({ de: '2026-11-21', ate: '2026-11-30' }), ['2']);
  assert.deepStrictEqual(ids({ de: '2026-11-22' }), ['2', '3']);
  assert.deepStrictEqual(ids({ ate: '2026-11-10' }), ['1']);
});

test('requisitante por departamento, área e pessoa', () => {
  assert.deepStrictEqual(ids({ departamento: 'dtd' }), ['1', '2']);
  assert.deepStrictEqual(ids({ equipa: 'dev' }), ['2']);
  assert.deepStrictEqual(ids({ requisitante: 'eva' }), ['3']);
});

test('as escolhas de área e pessoa dependem do departamento', () => {
  const o = H.opcoes(linhas, Object.assign(H.vazios(), { departamento: 'dgi', equipa: 'dsa', requisitante: 'ana' }), nomes);
  assert.deepStrictEqual(o.departamento.map(x => x.rotulo), ['DGI', 'DTD']);
  assert.deepStrictEqual(o.equipa.map(x => x.rotulo), ['DGI-Financiamento']);
  assert.deepStrictEqual(o.requisitante.map(x => x.valor), ['eva']);
  assert.strictEqual(o.filtros.equipa, '');
  assert.strictEqual(o.filtros.requisitante, '');
});

test('uma escolha que deixou de existir volta a todos', () => {
  const o = H.opcoes(linhas, Object.assign(H.vazios(), { cliente: 'outro', projeto: 'p9', de: '2026-01-01' }), nomes);
  assert.strictEqual(o.filtros.cliente, '');
  assert.strictEqual(o.filtros.projeto, '');
  assert.strictEqual(o.filtros.de, '2026-01-01');
});
