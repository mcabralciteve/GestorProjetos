// Calls e Radar (Interesses de I&D, Fase 2) — correr com: node --test tests/calls-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/calls-logica.js');

const HOJE = '2026-12-11';
const call = extra => L.nova(Object.assign({ id: 'c1', titulo: 'Inovação produtiva — economia circular', ambito: 'nacional', tema_ids: ['t1', 't2'], data_abertura: '2026-12-01', data_fecho: '2027-02-28' }, extra));
const int = extra => Object.assign({
  id: 'i1', titulo: 'Reciclar malha', estado: 'aberto', natureza: 'quer_id', condicao_investimento: 'a_avaliar', tema_ids: ['t1'],
  maturidade: 'ideia', trl: null, ambito: 'indiferente', call_referencia: ''
}, extra);
const nomeTema = id => ({ t1: 'Economia circular', t2: 'Ecodesign', t3: 'Wearables' })[id];

test('estado pelas datas', () => {
  assert.equal(L.estado(call(), HOJE), 'aberta');
  assert.equal(L.estado(call({ data_abertura: '2027-01-10' }), HOJE), 'prevista');
  assert.equal(L.estado(call({ data_fecho: '2026-12-10' }), HOJE), 'fechada');
  assert.equal(L.estado(call({ data_abertura: null, data_fecho: null }), HOJE), 'prevista');
  assert.equal(L.estado(call({ arquivada: true }), HOJE), 'arquivada');
  assert.equal(L.diasParaFecho(call(), HOJE), 79);
});

test('validar: título, TRL, datas, taxa e região', () => {
  assert.equal(L.validar(call()), null);
  assert.match(L.validar(call({ titulo: ' ' })), /título/);
  assert.match(L.validar(call({ trl_min: 6, trl_max: 4 })), /mínimo/);
  assert.match(L.validar(call({ trl_max: 10 })), /TRL/);
  assert.match(L.validar(call({ data_abertura: '2027-03-01' })), /abertura/);
  assert.match(L.validar(call({ taxa_apoio: 120 })), /taxa/);
  assert.match(L.validar(call({ regiao: 'Marte' })), /Região/);
});

test('paraGravar: números, temas sem repetidos, textos limpos', () => {
  const g = L.paraGravar(call({ titulo: '  X ', trl_min: '3', trl_max: '', taxa_apoio: '60', tema_ids: ['t1', 't1', ''] }));
  assert.equal(g.titulo, 'X');
  assert.equal(g.trl_min, 3);
  assert.equal(g.trl_max, null);
  assert.equal(g.taxa_apoio, 60);
  assert.deepEqual(g.tema_ids, ['t1']);
});

test('regiaoPorMorada: código postal → NUTS II (aproximado)', () => {
  assert.equal(L.regiaoPorMorada('Rua X, 4750-757 Tamel'), 'Norte');
  assert.equal(L.regiaoPorMorada('3700-123 São João da Madeira'), 'Norte');
  assert.equal(L.regiaoPorMorada('3500-001 Viseu'), 'Centro');
  assert.equal(L.regiaoPorMorada('6200-001 Covilhã'), 'Centro');
  assert.equal(L.regiaoPorMorada('1000-001 Lisboa'), 'Grande Lisboa');
  assert.equal(L.regiaoPorMorada('2400-001 Leiria'), null);
  assert.equal(L.regiaoPorMorada('9500-001 Ponta Delgada'), 'Região Autónoma dos Açores');
  assert.equal(L.regiaoPorMorada('9000-001 Funchal'), 'Região Autónoma da Madeira');
  assert.equal(L.regiaoPorMorada('Guimarães'), null);
});

test('avaliar: sem tema em comum não há correspondência; temas dão pontos com razão escrita', () => {
  assert.equal(L.avaliar(call(), int({ tema_ids: ['t3'] }), { nomeTema }), null);
  assert.equal(L.avaliar(call(), int({ estado: 'arquivado' }), { nomeTema }), null);
  const a = L.avaliar(call(), int({ tema_ids: ['t1', 't2'] }), { nomeTema });
  assert.equal(a.pontos, 65);   // 60 temas + 5 âmbito indiferente
  assert.equal(a.nivel, 'forte');
  assert.ok(a.razoes.some(r => r.s === '+' && r.texto.includes('Economia circular, Ecodesign')));
});

test('avaliar: âmbito, TRL, maturidade e "só com apoio" somam ou tiram, sempre com razão', () => {
  const base = L.avaliar(call(), int(), { nomeTema }).pontos;   // 30 + 5
  assert.equal(base, 35);
  assert.equal(L.avaliar(call(), int({ ambito: 'nacional' }), { nomeTema }).pontos, 45);
  const europeu = L.avaliar(call(), int({ ambito: 'europeu' }), { nomeTema });
  assert.equal(europeu.pontos, 10);
  assert.ok(europeu.razoes.some(r => r.s === '-' && /europeu/.test(r.texto)));
  assert.equal(L.avaliar(call({ trl_min: 3, trl_max: 6 }), int({ trl: 4 }), { nomeTema }).pontos, 50);
  assert.equal(L.avaliar(call({ trl_min: 3, trl_max: 6 }), int({ trl: 7 }), { nomeTema }).pontos, 40);
  assert.equal(L.avaliar(call({ trl_min: 3, trl_max: 6 }), int({ trl: 9 }), { nomeTema }).pontos, 20);
  assert.equal(L.avaliar(call(), int({ condicao_investimento: 'so_com_apoio', maturidade: 'projeto_desenhado' }), { nomeTema }).pontos, 55);
});

test('avaliar: a empresa que nomeou a call entra mesmo sem tema em comum', () => {
  const a = L.avaliar(call({ referencia: 'COMPETE2030-2026-12' }), int({ tema_ids: [], natureza: 'call_concreta', call_referencia: 'compete2030-2026-12' }), { nomeTema });
  assert.ok(a);
  assert.equal(a.pontos, 55);
  assert.ok(a.razoes[0].texto.includes('referiu esta call'));
  assert.equal(L.avaliar(call(), int({ tema_ids: [], natureza: 'call_concreta', call_referencia: 'Horizonte' }), { nomeTema }), null);
});

test('avaliar: só PME e região podem tornar a empresa não elegível (pontuação limitada a 20)', () => {
  const grande = L.avaliar(call({ so_pme: true }), int({ tema_ids: ['t1', 't2'] }), { nomeTema, conta: { dimensao: 'Grande' } });
  assert.equal(grande.elegivel, false);
  assert.equal(grande.pontos, 20);
  assert.ok(grande.razoes.some(r => r.s === '!'));
  const semDim = L.avaliar(call({ so_pme: true }), int(), { nomeTema, conta: { dimensao: '' } });
  assert.equal(semDim.elegivel, true);
  assert.ok(semDim.razoes.some(r => r.s === 'i' && /PME/.test(r.texto)));
  const fora = L.avaliar(call({ regiao: 'Centro' }), int(), { nomeTema, conta: { morada: '4750-757 Tamel' } });
  assert.equal(fora.elegivel, false);
  assert.ok(fora.razoes.some(r => r.texto.includes('Norte')));
  const dentro = L.avaliar(call({ regiao: 'Norte' }), int(), { nomeTema, conta: { morada: '4750-757 Tamel' } });
  assert.equal(dentro.elegivel, true);
  const semConta = L.avaliar(call({ regiao: 'Norte' }), int(), { nomeTema, conta: null });
  assert.ok(semConta.razoes.some(r => r.s === 'i' && /confirmar a localização/.test(r.texto)));
});

test('radarDaCall: decididas primeiro (descartadas no fim), depois elegíveis e pontuação; decisão antiga não se perde', () => {
  const ints = [
    int({ id: 'a', titulo: 'A', tema_ids: ['t1'] }),
    int({ id: 'b', titulo: 'B', tema_ids: ['t1', 't2'] }),
    int({ id: 'c', titulo: 'C', tema_ids: ['t1', 't2'] }),
    int({ id: 'd', titulo: 'D', tema_ids: ['t3'] }),
    int({ id: 'e', titulo: 'E', tema_ids: ['t3'], estado: 'convertido' }),
    int({ id: 'f', titulo: 'F', tema_ids: ['t1'], estado: 'convertido' })
  ];
  const decisoes = [{ call_id: 'c1', interesse_id: 'a', estado: 'contactada' }, { call_id: 'c1', interesse_id: 'c', estado: 'descartada' },
    { call_id: 'c1', interesse_id: 'e', estado: 'confirmada' }, { call_id: 'c1', interesse_id: 'f', estado: 'confirmada' }];
  const r = L.radarDaCall(call(), ints, { decisoes, nomeTema });
  assert.deepEqual(r.map(x => x.interesse.id), ['a', 'f', 'e', 'b', 'c']);
  assert.match(r[1].avaliacao.razoes[0].texto, /convertido em oportunidade/);
  assert.equal(r[1].avaliacao.pontos, 35);
  assert.match(r[2].avaliacao.razoes[0].texto, /Já não encaixa/);
  assert.deepEqual(L.resumoRadar(r), { compativeis: 3, fortes: 1, emCurso: 1, confirmadas: 2 });
});

test('callsDoInteresse: só ativas, elegíveis primeiro, depois pontuação e fecho', () => {
  const calls = [
    call({ id: 'x', tema_ids: ['t1'], data_fecho: '2027-01-31' }),
    call({ id: 'y', tema_ids: ['t1', 't2'] }),
    call({ id: 'z', tema_ids: ['t1'], data_fecho: '2026-12-01' }),
    call({ id: 'w', tema_ids: ['t1', 't2'], so_pme: true }),
    call({ id: 'v', tema_ids: ['t3'] })
  ];
  const r = L.callsDoInteresse(int({ tema_ids: ['t1', 't2'] }), calls, { hoje: HOJE, conta: { dimensao: 'Grande' }, nomeTema });
  assert.deepEqual(r.map(x => x.call.id), ['y', 'x', 'w']);
});

test('filtrar: ativas, âmbito, tema e texto', () => {
  const calls = [call({ id: 'a' }), call({ id: 'b', ambito: 'europeu', tema_ids: ['t3'], titulo: 'Smart textiles' }), call({ id: 'c', data_fecho: '2026-01-01', data_abertura: '2025-12-01' })];
  const ids = f => L.filtrar(calls, f, { hoje: HOJE }).map(c => c.id);
  assert.deepEqual(ids({ estado: 'ativas' }), ['a', 'b']);
  assert.deepEqual(ids({ estado: 'fechada' }), ['c']);
  assert.deepEqual(ids({ ambito: 'europeu' }), ['b']);
  assert.deepEqual(ids({ tema: 't3' }), ['b']);
  assert.deepEqual(ids({ texto: 'smart' }), ['b']);
});
