// Pedido de viatura: a Justificação junta o destino, a distância e o nº de pessoas e tem de se voltar a separar para
// alterar um pedido já enviado; a gravação atualiza só os pedidos alterados. Correr com: node --test tests/reserva-viatura.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const R = require('../js/reserva-viatura.js');

const campos = { texto: 'Reunião de projeto', empresa: 'CITEVE', localidade: 'VN Famalicão', distanciaKm: '100', numPessoas: 3 };

test('compor e decompor são o inverso um do outro', () => {
  const j = R.comporJustificacao(campos);
  assert.equal(j, 'Reunião de projeto - Destino: CITEVE, VN Famalicão - 100km no total previsto - 3 pessoas na viatura.');
  assert.deepEqual(R.decomporJustificacao(j), Object.assign({}, campos, { numPessoas: '3' }));
  assert.match(R.comporJustificacao(Object.assign({}, campos, { numPessoas: 1 })), /- 1 pessoa na viatura\.$/);
});

test('texto com várias linhas e hífenes; localidade com vírgulas; empresa com ", Lda" ou ", S.A."', () => {
  const d = R.decomporJustificacao(R.comporJustificacao({ texto: 'Visita - 2ª fase\nhttps://maps.app.goo.gl/x', empresa: 'Hrp - Textil Agency, Lda', localidade: 'Perelhal, Barcelos', distanciaKm: '50', numPessoas: 2 }));
  assert.equal(d.texto, 'Visita - 2ª fase\nhttps://maps.app.goo.gl/x');
  assert.equal(d.empresa, 'Hrp - Textil Agency, Lda');
  assert.equal(d.localidade, 'Perelhal, Barcelos');
  assert.equal(R.decomporJustificacao('X - Destino: Pedrosa & Rodrigues, S.A., Gilmonde - 60km no total previsto.').empresa, 'Pedrosa & Rodrigues, S.A.');
});

test('pedidos antigos: sem nº de pessoas, sem destino ou sem distância ficam com esses campos vazios', () => {
  assert.deepEqual(R.decomporJustificacao('Arranque - Destino: PRODUTECH, Porto - 100km no total previsto.'),
    { texto: 'Arranque', empresa: 'PRODUTECH', localidade: 'Porto', distanciaKm: '100', numPessoas: '' });
  assert.deepEqual(R.decomporJustificacao('Visita à Valmet - 160km no total previsto.'),
    { texto: 'Visita à Valmet', empresa: '', localidade: '', distanciaKm: '160', numPessoas: '' });
  assert.deepEqual(R.decomporJustificacao('Reunião c/ Mehler'),
    { texto: 'Reunião c/ Mehler', empresa: '', localidade: '', distanciaKm: '', numPessoas: '' });
});

function montarSync(linhasAfetadas) {
  const pedidos = [];
  const supabaseClient = { from: () => ({
    insert: async linhas => { pedidos.push(['insert', linhas]); return { error: null }; },
    delete: () => ({ in: async (c, ids) => { pedidos.push(['delete', ids]); return { error: null }; } }),
    update: campos => ({ eq: (c, id) => ({ select: async () => { pedidos.push(['update', id, campos]); return { data: linhasAfetadas, error: null }; } }) })
  }) };
  const ctx = { supabaseClient, App: {}, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'sync.js'), 'utf8'), ctx);
  return { Sync: vm.runInContext('Sync', ctx), pedidos };
}
const pedido = (id, extra) => Object.assign({ id, projetoId: null, projetoNome: 'Outra', requisitanteId: 'p1', requisitanteNome: 'A', area: 'DTD', chefia: 'C', gestor: '', justificacao: 'j', dataPedido: '2026-11-30', dataInicio: '2026-12-02', horaInicio: '14:00', dataFim: '2026-12-02', horaFim: '18:00', nomeFicheiro: 'f.xlsx', criadoEm: '2026-11-30T10:00:00Z' }, extra);

test('gravação: só o pedido alterado é atualizado; os outros não são reenviados', async () => {
  const { Sync, pedidos } = montarSync([{ id: 'a' }]);
  await Sync.sincronizarReservasViatura([pedido('a'), pedido('b')], [pedido('a', { horaFim: '19:00' }), pedido('b')]);
  assert.equal(pedidos.length, 1);
  assert.deepEqual(pedidos[0].slice(0, 2), ['update', 'a']);
  assert.equal(pedidos[0][2].hora_fim, '19:00');
  assert.equal('id' in pedidos[0][2], false);
});

test('gravação: sem alterações não vai nada; um pedido que já não existe dá erro', async () => {
  const igual = montarSync([]);
  await igual.Sync.sincronizarReservasViatura([pedido('a')], [pedido('a')]);
  assert.equal(igual.pedidos.length, 0);
  const sumido = montarSync([]);
  await assert.rejects(() => sumido.Sync.sincronizarReservasViatura([pedido('a')], [pedido('a', { justificacao: 'k' })]), /já não existe/);
});
