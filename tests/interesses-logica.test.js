// Interesses de I&D — correr com: node --test tests/interesses-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/interesses-logica.js');

const HOJE = '2026-12-10';
const int = extra => Object.assign(L.novo({ criado_por: 'r1', hoje: HOJE }), { id: 'i', titulo: 'Reciclar malha', empresa_nome: 'Fio Lda' }, extra);

test('novo: responsável é quem regista; em aberto, sem temas', () => {
  const i = L.novo({ criado_por: 'r1', equipa_id: 'e1', hoje: HOJE });
  assert.equal(i.responsavel_id, 'r1');
  assert.equal(i.estado, 'aberto');
  assert.deepEqual(i.tema_ids, []);
  assert.equal(i.data_registo, HOJE);
});

test('resolverEmpresa: liga à conta com o mesmo nome (sem acentos/maiúsculas), senão fica o texto', () => {
  const contas = [{ id: 'c1', nome: 'Têxteis São João, S.A.' }];
  assert.deepEqual(L.resolverEmpresa('  texteis sao  joao, s.a. ', contas), { conta_id: 'c1', empresa_nome: '' });
  assert.deepEqual(L.resolverEmpresa('Nova Malhas', contas), { conta_id: null, empresa_nome: 'Nova Malhas' });
  assert.deepEqual(L.resolverEmpresa('   ', contas), { conta_id: null, empresa_nome: '' });
});

test('validar: empresa, título, TRL 1–9 e call quando a natureza é "call concreta"', () => {
  assert.equal(L.validar(int(), HOJE), null);
  assert.match(L.validar(int({ empresa_nome: '' }), HOJE), /empresa/);
  assert.equal(L.validar(int({ empresa_nome: '', conta_id: 'c1' }), HOJE), null);
  assert.match(L.validar(int({ titulo: ' ' }), HOJE), /título/);
  assert.match(L.validar(int({ trl: 10 }), HOJE), /TRL/);
  assert.equal(L.validar(int({ trl: 4 }), HOJE), null);
  assert.match(L.validar(int({ natureza: 'call_concreta' }), HOJE), /call/);
  assert.equal(L.validar(int({ natureza: 'call_concreta', call_referencia: 'HORIZON-CL4-2027' }), HOJE), null);
});

test('validar: num interesse novo, "rever em" não pode já ter passado', () => {
  assert.match(L.validar(int({ id: null, rever_em: '2026-01-01' }), HOJE), /passou/);
  assert.equal(L.validar(int({ id: 'x', rever_em: '2026-01-01' }), HOJE), null);
});

test('paraGravar: limpa textos, TRL em número, temas sem repetidos; ligar uma oportunidade converte', () => {
  const g = L.paraGravar(int({ titulo: '  A  ', trl: '5', tema_ids: ['t1', 't1', '', 't2'], conta_id: 'c1', empresa_nome: 'x' }));
  assert.equal(g.titulo, 'A');
  assert.equal(g.trl, 5);
  assert.deepEqual(g.tema_ids, ['t1', 't2']);
  assert.equal(g.empresa_nome, '');
  assert.equal(L.paraGravar(int({ trl: '' })).trl, null);
  assert.equal(L.paraGravar(int({ oportunidade_id: 'o1' })).estado, 'convertido');
  assert.equal(L.paraGravar(int({ oportunidade_id: 'o1', estado: 'arquivado' })).estado, 'arquivado');
});

test('situação e "a rever": só os em aberto com a data a chegar, do mais antigo para o mais recente', () => {
  assert.equal(L.situacao(int({ rever_em: HOJE }), HOJE), 'a_rever');
  assert.equal(L.situacao(int({ rever_em: '2027-01-01' }), HOJE), 'agendado');
  assert.equal(L.situacao(int({}), HOJE), 'sem_data');
  assert.equal(L.situacao(int({ rever_em: '2026-01-01', estado: 'arquivado' }), HOJE), 'arquivado');
  const lista = [int({ id: 'a', rever_em: '2026-12-01' }), int({ id: 'b', rever_em: '2026-11-01', responsavel_id: 'r2' }),
    int({ id: 'c', rever_em: '2027-03-01' }), int({ id: 'd', rever_em: '2026-10-01', estado: 'convertido' })];
  assert.deepEqual(L.aRever(lista, HOJE).map(i => i.id), ['b', 'a']);
  assert.deepEqual(L.aRever(lista, HOJE, 'r1').map(i => i.id), ['a']);
});

test('filtrar: estado, natureza, tema, área e pesquisa por empresa/temas', () => {
  const lista = [
    int({ id: 'a', tema_ids: ['t1'], equipa_id: 'e1', natureza: 'necessidade_condicionada' }),
    int({ id: 'b', tema_ids: ['t2'], equipa_id: 'e2', estado: 'arquivado', empresa_nome: 'Malhas Norte' }),
    int({ id: 'c', tema_ids: ['t1', 't2'], equipa_id: 'e1', titulo: 'Sensores em vestuário' })
  ];
  const ids = f => L.filtrar(lista, f, { hoje: HOJE, nomesTemas: i => i.tema_ids.map(t => ({ t1: 'Economia circular', t2: 'Wearables' })[t]).join(' ') }).map(i => i.id);
  assert.deepEqual(ids({ estado: 'abertos' }), ['a', 'c']);
  assert.deepEqual(ids({ estado: 'arquivado' }), ['b']);
  assert.deepEqual(ids({ natureza: 'necessidade_condicionada' }), ['a']);
  assert.deepEqual(ids({ tema: 't2' }), ['b', 'c']);
  assert.deepEqual(ids({ equipa: 'e1' }), ['a', 'c']);
  assert.deepEqual(ids({ texto: 'malhas' }), ['b']);
  assert.deepEqual(ids({ texto: 'wearables sensores' }), ['c']);
  assert.deepEqual(ids({ texto: 'economia CIRCULAR' }), ['a', 'c']);
});

test('contagemPorTema: só os em aberto; conta os "só com apoio"', () => {
  const lista = [
    int({ tema_ids: ['t1', 't1'], condicao_investimento: 'so_com_apoio' }),
    int({ tema_ids: ['t1', 't2'] }),
    int({ tema_ids: ['t2'], estado: 'arquivado' })
  ];
  assert.deepEqual(L.contagemPorTema(lista), [{ temaId: 't1', n: 2, soComApoio: 1 }, { temaId: 't2', n: 1, soComApoio: 0 }]);
});

test('temasParaEscolher: ativos pela ordem; um inativo só se já estiver escolhido', () => {
  const temas = [{ id: 'b', nome: 'B', ordem: 2 }, { id: 'a', nome: 'A', ordem: 1 }, { id: 'x', nome: 'X', ordem: 3, ativo: false }];
  assert.deepEqual(L.temasParaEscolher(temas, []).map(t => t.id), ['a', 'b']);
  assert.deepEqual(L.temasParaEscolher(temas, ['x']).map(t => t.id), ['a', 'b', 'x']);
});

test('somarMeses: fim de mês e mudança de ano', () => {
  assert.equal(L.somarMeses('2026-08-31', 6), '2027-02-28');
  assert.equal(L.somarMeses('2026-12-10', 3), '2027-03-10');
  assert.equal(L.somarMeses('2026-12-10', 12), '2027-12-10');
});
