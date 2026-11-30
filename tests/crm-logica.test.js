// Testes das regras do CRM — correr com: node --test tests/crm-logica.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/crm-logica.js');

const etapas = [
  { id: 'e1', tipo_id: 'T1', nome: 'Lead', probabilidade: 10, categoria: 'aberta', ordem: 0, ativo: true },
  { id: 'e2', tipo_id: 'T1', nome: 'Proposta', probabilidade: 50, categoria: 'aberta', ordem: 1, ativo: true },
  { id: 'e3', tipo_id: 'T1', nome: 'Ganha', probabilidade: 100, categoria: 'ganha', ordem: 2, ativo: true },
  { id: 'e4', tipo_id: 'T1', nome: 'Perdida', probabilidade: 0, categoria: 'perdida', ordem: 3, ativo: true },
  { id: 'e5', tipo_id: 'T1', nome: 'Antiga', probabilidade: 30, categoria: 'aberta', ordem: 4, ativo: false },
  { id: 'x1', tipo_id: 'T2', nome: 'Outra', probabilidade: 20, categoria: 'aberta', ordem: 0, ativo: true }
];
const porId = C.indexarPorId(etapas);
const op = (id, etapa, valor, extra) => Object.assign({ id, tipo_id: 'T1', etapa_id: etapa, valor_estimado: valor }, extra || {});

test('etapas do tipo: só ativas, por ordem; inclui inativas se pedido', () => {
  assert.deepEqual(C.etapasDoTipo(etapas, 'T1').map(e => e.id), ['e1', 'e2', 'e3', 'e4']);
  assert.deepEqual(C.etapasDoTipo(etapas, 'T1', false).map(e => e.id), ['e1', 'e2', 'e3', 'e4', 'e5']);
  assert.deepEqual(C.etapasDoTipo(etapas, 'T2').map(e => e.id), ['x1']);
});

test('valor ponderado: aberta usa a probabilidade da etapa, ganha vale tudo, perdida zero', () => {
  assert.equal(C.valorPonderado(op('a', 'e2', 10000), porId), 5000);
  assert.equal(C.valorPonderado(op('b', 'e1', 10000), porId), 1000);
  assert.equal(C.valorPonderado(op('c', 'e3', 10000), porId), 10000);
  assert.equal(C.valorPonderado(op('d', 'e4', 10000), porId), 0);
  // a categoria manda, mesmo que alguém configure uma probabilidade absurda numa etapa ganha/perdida
  const estranhas = C.indexarPorId([{ id: 'g', categoria: 'ganha', probabilidade: 5 }, { id: 'p', categoria: 'perdida', probabilidade: 90 }]);
  assert.equal(C.probabilidadeDe({ etapa_id: 'g' }, estranhas), 100);
  assert.equal(C.probabilidadeDe({ etapa_id: 'p' }, estranhas), 0);
  // probabilidade fora de 0-100 é limitada
  const fora = C.indexarPorId([{ id: 'f', categoria: 'aberta', probabilidade: 250 }]);
  assert.equal(C.probabilidadeDe({ etapa_id: 'f' }, fora), 100);
  assert.equal(C.valorPonderado({ etapa_id: 'inexistente', valor_estimado: 100 }, porId), 0);
});

test('resumo do funil e taxa de conversão', () => {
  const ops = [op('1', 'e1', 1000), op('2', 'e2', 2000), op('3', 'e3', 4000), op('4', 'e4', 500), op('5', 'e3', 1000)];
  const r = C.resumoFunil(ops, porId);
  assert.deepEqual(r.abertas, { n: 2, valor: 3000, ponderado: 100 + 1000 });
  assert.deepEqual(r.ganhas, { n: 2, valor: 5000 });
  assert.deepEqual(r.perdidas, { n: 1, valor: 500 });
  assert.equal(C.taxaConversao(ops, porId), 2 / 3);
  assert.equal(C.taxaConversao([op('9', 'e1', 1)], porId), null);
});

test('agrupar por etapa: colunas vazias existem, oportunidades de outras etapas ficam de fora', () => {
  const g = C.agruparPorEtapa([op('1', 'e1', 1), op('2', 'e1', 1), op('3', 'e3', 1), op('4', 'x1', 1)], C.etapasDoTipo(etapas, 'T1'));
  assert.deepEqual([...g.keys()], ['e1', 'e2', 'e3', 'e4']);
  assert.equal(g.get('e1').length, 2);
  assert.equal(g.get('e2').length, 0);
  assert.equal(g.get('e3').length, 1);
});

test('mudança de etapa: mesmo tipo, perdida exige motivo válido', () => {
  const o = op('1', 'e1', 100);
  assert.equal(C.validarMudancaEtapa(o, porId.get('e2'), null).ok, true);
  assert.equal(C.validarMudancaEtapa(o, porId.get('x1'), null).ok, false);               // outro tipo
  assert.equal(C.validarMudancaEtapa(o, porId.get('e4'), null).ok, false);               // perdida sem motivo
  assert.equal(C.validarMudancaEtapa(o, porId.get('e4'), 'm1', ['m1', 'm2']).ok, true);
  assert.equal(C.validarMudancaEtapa(o, porId.get('e4'), 'mX', ['m1', 'm2']).ok, false); // motivo de outro tipo
  assert.equal(C.validarMudancaEtapa(o, null, null).ok, false);
});

test('tarefas de follow-up: estados e agrupamento', () => {
  const hoje = '2026-10-05';
  const t = (id, limite, concluida, resp) => ({ id, data_limite: limite, concluida: !!concluida, responsavel_id: resp });
  const lista = [t('a', '2026-10-01'), t('b', '2026-10-05'), t('c', '2026-10-09'), t('d', null), t('e', '2026-09-01', true), t('f', '2026-10-02', false, 'R2')];
  assert.equal(C.estadoTarefa(lista[0], hoje), 'atrasada');
  assert.equal(C.estadoTarefa(lista[1], hoje), 'hoje');
  assert.equal(C.estadoTarefa(lista[2], hoje), 'proxima');
  assert.equal(C.estadoTarefa(lista[3], hoje), 'sem-data');
  assert.equal(C.estadoTarefa(lista[4], hoje), 'concluida'); // concluída nunca é atrasada
  const g = C.agruparTarefas(lista, hoje);
  assert.deepEqual(g.atrasada.map(x => x.id), ['a', 'f']); // por data limite
  assert.equal(C.contarAtrasadas(lista, hoje), 2);
  assert.equal(C.contarAtrasadas(lista, hoje, 'R2'), 1);
});

test('duplicados de conta: por NIF (só dígitos) ou por nome normalizado', () => {
  const contas = [
    { id: '1', nome: 'Têxtil do Ave, Lda.', nif: '500 123 456' },
    { id: '2', nome: 'Outra Empresa SA', nif: '' }
  ];
  assert.equal(C.duplicadoConta(contas, { nome: 'Qualquer', nif: '500123456' }).id, '1');
  assert.equal(C.duplicadoConta(contas, { nome: 'textil do ave', nif: '' }).id, '1');
  assert.equal(C.duplicadoConta(contas, { nome: 'OUTRA EMPRESA S.A.', nif: '' }).id, '2');
  assert.equal(C.duplicadoConta(contas, { nome: 'Totalmente nova', nif: '999999999' }), null);
  assert.equal(C.duplicadoConta(contas, { nome: 'Têxtil do Ave Lda', nif: '' }, '1'), null); // ignora a própria
  assert.equal(C.duplicadoConta(contas, { nome: '', nif: '' }), null);                       // vazio nunca bate
});

test('propostas: versão seguinte, validações e proposta vigente', () => {
  const ps = [
    { id: 'p1', oportunidade_id: 'o1', versao: 1, estado: 'rejeitada' },
    { id: 'p2', oportunidade_id: 'o1', versao: 2, estado: 'enviada' },
    { id: 'p3', oportunidade_id: 'o2', versao: 1, estado: 'aceite' }
  ];
  assert.equal(C.proximaVersao(ps, 'o1'), 3);
  assert.equal(C.proximaVersao(ps, 'novo'), 1);
  assert.equal(C.propostaVigente(ps, 'o1').id, 'p2');   // sem aceite -> a de versão mais alta
  assert.equal(C.propostaVigente(ps, 'o2').id, 'p3');
  assert.equal(C.propostaVigente(ps, 'nada'), null);
  assert.deepEqual(C.validarProposta({ valor: 100, versao: 1, estado: 'rascunho' }), []);
  assert.equal(C.validarProposta({ valor: -1, versao: 1 }).length, 1);
  assert.equal(C.validarProposta({ valor: 1, versao: 0 }).length, 1);
  assert.equal(C.validarProposta({ valor: 1, versao: 1, data_envio: '2026-10-10', data_validade: '2026-10-01' }).length, 1);
  assert.equal(C.validarProposta({ valor: 1, versao: 1, estado: 'enviada' }).length, 1);
});

test('referências das propostas: vêm da oportunidade, com o nº da versão; sem referência na oportunidade ficam vazias', () => {
  const ps = [
    { id: 'a', oportunidade_id: 'o1', versao: 1, referencia_giaf: '2026/829' },       // sem sequencial
    { id: 'b', oportunidade_id: 'o1', versao: 2, referencia_giaf: '2026/829-02' },    // já certa
    { id: 'c', oportunidade_id: 'o1', versao: 3, referencia_giaf: '' },
    { id: 'd', oportunidade_id: 'o2', versao: 1, referencia_giaf: '2026/900-01' }
  ];
  const ver = (op, ref) => C.referenciasAAcertar(ps, op, ref).map(x => [x.proposta.id, x.de, x.para]);
  assert.deepEqual(ver('o1', '2026/829'), [['a', '2026/829', '2026/829-01'], ['c', '', '2026/829-03']]);
  assert.deepEqual(ver('o1', '2026/830').map(x => x[2]), ['2026/830-01', '2026/830-02', '2026/830-03']);
  assert.deepEqual(ver('o2', ''), [['d', '2026/900-01', '']]);
  assert.deepEqual(ver('o3', '2026/1'), []);
});

test('tipo por defeito: Serviços; sem ele, o primeiro', () => {
  const tipos = [{ id: 'a', nome: 'Projetos de I&D' }, { id: 'b', nome: 'Serviços' }];
  assert.equal(C.tipoPorDefeito(tipos).id, 'b');
  assert.equal(C.tipoPorDefeito([{ id: 'a', nome: 'Projetos de I&D' }]).id, 'a');
  assert.equal(C.tipoPorDefeito([]), null);
});

test('pesquisa: sem acentos nem maiúsculas, e todas as palavras, mesmo em campos diferentes', () => {
  const campos = ['Customer Tracker Chatbot', 'Nosdil - S.A', '2026/829-01', 'Fiação da Graça', null, undefined];
  assert.equal(C.correspondePesquisa('', campos), true);
  assert.equal(C.correspondePesquisa('  ', campos), true);
  assert.equal(C.correspondePesquisa('FIACAO graca', campos), true);
  assert.equal(C.correspondePesquisa('nosdil chatbot', campos), true);
  assert.equal(C.correspondePesquisa('829-01', campos), true);
  assert.equal(C.correspondePesquisa('nosdil roadmap', campos), false);
  assert.equal(C.correspondePesquisa('x', []), false);
});

test('referências do cartão: as das propostas; sem nenhuma, a da oportunidade ou do projeto ligado', () => {
  const ps = [
    { id: 'b', oportunidade_id: 'o1', versao: 2, referencia_giaf: '2026/829-02' },
    { id: 'a', oportunidade_id: 'o1', versao: 1, referencia_giaf: '' },
    { id: 'c', oportunidade_id: 'o2', versao: 1, referencia_giaf: ' ' }
  ];
  const ver = (op, projeto) => C.referenciasDoCartao(op, ps, projeto).map(x => [x.ref, x.proposta ? x.proposta.id : null]);
  assert.deepEqual(ver({ id: 'o1', referencia_giaf: '2026/829' }), [['', 'a'], ['2026/829-02', 'b']]);   // há referência de proposta
  assert.deepEqual(ver({ id: 'o2', referencia_giaf: '2026/900' }), [['2026/900', null]]);                 // proposta sem ref: a da oportunidade
  assert.deepEqual(ver({ id: 'o3', referencia_giaf: '2026/901' }), [['2026/901', null]]);                 // sem proposta
  assert.deepEqual(ver({ id: 'o3', referencia_giaf: '' }, { tipoReferencia: 'giaf', idInterno: '2026/77' }), [['2026/77', null]]);
  assert.deepEqual(ver({ id: 'o3', referencia_giaf: '' }, { tipoReferencia: 'interno', idInterno: 'INT-2026-001' }), []);
  assert.deepEqual(ver({ id: 'o2', referencia_giaf: '' }), [['', 'c']]);                                  // nada: fica a proposta sem ref
});

test('caminho do documento: ligação abre-se, caminho de rede só se mostra', () => {
  assert.deepEqual(C.tipoCaminho('https://citeve.sharepoint.com/x'), { tipo: 'url', texto: 'https://citeve.sharepoint.com/x', href: 'https://citeve.sharepoint.com/x' });
  assert.equal(C.tipoCaminho('\\\\servidor\\propostas\\2026').tipo, 'caminho');
  assert.equal(C.tipoCaminho('C:\\Users\\x\\OneDrive\\p.docx').tipo, 'caminho');
  assert.equal(C.tipoCaminho('javascript:alert(1)').tipo, 'caminho'); // nunca vira href
  assert.equal(C.tipoCaminho('  ').tipo, 'vazio');
});

test('formatação', () => {
  assert.equal(C.data('2026-10-05'), '05/10/2026');
  assert.equal(C.data(null), '—');
  assert.match(C.euro(1234.5), /1\s?235\s?€|1\s?234\s?€|1\.235|1235/);
});

// ============================ Fase 2 ============================
test('períodos predefinidos', () => {
  assert.deepEqual(C.periodoPreset('ano', '2026-10-06'), { de: '2026-01-01', ate: '2026-12-31' });
  assert.deepEqual(C.periodoPreset('trimestre', '2026-10-06'), { de: '2026-10-01', ate: '2026-12-31' });
  assert.deepEqual(C.periodoPreset('trimestre', '2026-05-31'), { de: '2026-04-01', ate: '2026-06-30' });
  assert.deepEqual(C.periodoPreset('12m', '2026-10-06'), { de: '2025-10-07', ate: '2026-10-06' });
  assert.deepEqual(C.periodoPreset('todo', '2026-10-06'), { de: null, ate: null });
});

test('pipeline por etapa só tem as abertas e pondera pela probabilidade da etapa', () => {
  const ops = [op('1', 'e1', 1000), op('2', 'e1', 3000), op('3', 'e2', 2000), op('4', 'e3', 9999)];
  const r = C.pipelinePorEtapa(ops, C.etapasDoTipo(etapas, 'T1'));
  assert.deepEqual(r.map(x => x.etapa.id), ['e1', 'e2']);
  assert.deepEqual([r[0].n, r[0].valor, r[0].ponderado], [2, 4000, 400]);
  assert.deepEqual([r[1].n, r[1].valor, r[1].ponderado], [1, 2000, 1000]);
});

test('previsão por mês: ponderado, atrasadas e sem data à parte; ganhas/perdidas fora', () => {
  const ops = [
    op('1', 'e2', 1000, { data_prevista_fecho: '2026-11-15' }), op('2', 'e1', 2000, { data_prevista_fecho: '2026-11-30' }),
    op('3', 'e2', 4000, { data_prevista_fecho: '2026-12-01' }), op('4', 'e2', 500, { data_prevista_fecho: '2026-09-01' }),
    op('5', 'e1', 800, {}), op('6', 'e3', 7000, { data_prevista_fecho: '2026-11-01' })
  ];
  const r = C.previsaoPorMes(ops, porId, '2026-10-06');
  assert.deepEqual(r.meses.map(m => [m.mes, m.n, m.valor, m.ponderado]), [['2026-11', 2, 3000, 500 + 200], ['2026-12', 1, 4000, 2000]]);
  assert.deepEqual([r.atrasadas.n, r.atrasadas.ponderado], [1, 250]);
  assert.deepEqual([r.semData.n, r.semData.valor], [1, 800]);
});

test('fechadas no período, por mês, conversão e motivos de perda', () => {
  const motivos = C.indexarPorId([{ id: 'm1', nome: 'Preço' }, { id: 'm2', nome: 'Prazo' }]);
  const ops = [
    op('1', 'e3', 1000, { data_fecho: '2026-09-10' }), op('2', 'e3', 2000, { data_fecho: '2026-10-02' }),
    op('3', 'e4', 500, { data_fecho: '2026-09-20', motivo_perda_id: 'm1' }), op('4', 'e4', 700, { data_fecho: '2026-10-03', motivo_perda_id: 'm1' }),
    op('5', 'e4', 100, { data_fecho: '2026-10-04', motivo_perda_id: 'm2' }), op('6', 'e4', 50, { data_fecho: '2026-10-05' }),
    op('7', 'e3', 9000, { data_fecho: '2025-01-01' }), op('8', 'e1', 10, {})
  ];
  const r = C.resumoFechadas(ops, porId, '2026-01-01', '2026-12-31');
  assert.deepEqual([r.ganhas.n, r.ganhas.valor, r.perdidas.n, r.perdidas.valor], [2, 3000, 4, 1350]);
  assert.equal(r.conversao, 2 / 6);
  assert.equal(C.resumoFechadas(ops, porId, null, null).ganhas.n, 3);
  assert.deepEqual(C.fechadasPorMes(ops, porId, '2026-01-01', '2026-12-31').map(m => [m.mes, m.ganhas.n, m.perdidas.n]), [['2026-09', 1, 1], ['2026-10', 1, 3]]);
  assert.deepEqual(C.motivosDePerda(ops, motivos, porId, '2026-01-01', '2026-12-31').map(m => [m.nome, m.n]), [['Preço', 2], ['Prazo', 1], ['Sem motivo registado', 1]]);
});

test('oportunidades em risco: fecho ultrapassado e/ou sem follow-up pendente', () => {
  const ops = [
    op('a', 'e1', 100, { data_prevista_fecho: '2026-09-01' }),       // atrasada e sem follow-up
    op('b', 'e1', 900, { data_prevista_fecho: '2026-12-01' }),       // sem follow-up
    op('c', 'e2', 500, { data_prevista_fecho: '2026-12-01' }),       // tem follow-up pendente
    op('d', 'e3', 500, {})                                            // ganha: não conta
  ];
  const tarefas = [{ oportunidade_id: 'c', concluida: false }, { oportunidade_id: 'b', concluida: true }];
  const r = C.emRisco(ops, porId, tarefas, '2026-10-06');
  assert.deepEqual(r.map(x => x.op.id), ['a', 'b']);                  // a (2 motivos) antes de b (maior valor, 1 motivo)
  assert.deepEqual(r[0].motivos, ['fecho previsto ultrapassado', 'sem follow-up marcado']);
});

test('CSV: separador ; , tab, aspas, vírgulas dentro de aspas, BOM e linhas vazias', () => {
  assert.deepEqual(C.parseCsv('﻿nome;nif\r\nAna;123\r\n\r\n"Silva; Lda";456\r\n'), [['nome', 'nif'], ['Ana', '123'], ['Silva; Lda', '456']]);
  assert.deepEqual(C.parseCsv('a,b\n"x, y","diz ""olá"""\n'), [['a', 'b'], ['x, y', 'diz "olá"']]);
  assert.deepEqual(C.parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
});

test('mapeamento automático de colunas (PT e EN), cada coluna serve um só campo', () => {
  const m = C.autoMapear(['Razão Social', 'NIPC', 'Setor de Atividade', 'Dimensão', 'Cidade', 'Website', 'Estado', 'Observações'], C.CAMPOS_CONTA);
  assert.deepEqual([m.nome, m.nif, m.setor, m.dimensao, m.morada, m.website, m.estado, m.notas], [0, 1, 2, 3, 4, 5, 6, 7]);
  const c = C.autoMapear(['Full Name', 'Company', 'VAT', 'Job Title', 'E-mail', 'Mobile'], C.CAMPOS_CONTACTO);
  assert.deepEqual([c.nome, c.conta_nome, c.conta_nif, c.cargo, c.email, c.telefone], [0, 1, 2, 3, 4, 5]);
  const vazio = C.autoMapear(['X', 'Y'], C.CAMPOS_CONTA);
  assert.equal(vazio.nome, -1);
});

test('importar contas: novas, duplicadas (existentes e no ficheiro) e inválidas', () => {
  const existentes = [{ id: 'c1', nome: 'Têxtil do Ave, Lda.', nif: '500123456' }];
  const matriz = [
    ['Empresa', 'NIF', 'Estado', 'Dimensão'],
    ['Nova Um', '999111222', 'Cliente', 'pequena'],
    ['textil do ave', '', '', ''],                  // duplicada de existente (nome)
    ['Outra', '500 123 456', '', ''],              // duplicada de existente (NIF)
    ['Nova um', '', '', ''],                         // duplicada dentro do ficheiro
    ['', '123', '', ''],                             // sem nome
    ['', '', '', ''],                                // linha vazia ignora-se
    ['Nova Dois', '', 'lead', 'Grande']
  ];
  const mapa = C.autoMapear(matriz[0], C.CAMPOS_CONTA);
  const r = C.prepararContas(matriz, mapa, existentes, { estadoPadrao: 'prospeto' });
  assert.deepEqual(r.novas.map(x => [x.nome, x.estado, x.dimensao]), [['Nova Um', 'ativo', 'Pequena'], ['Nova Dois', 'prospeto', 'Grande']]);
  assert.deepEqual(r.duplicadas.map(x => [x.linha, x.noFicheiro]), [[3, false], [4, false], [5, true]]);
  assert.deepEqual(r.invalidas, [{ linha: 6, motivo: 'Sem nome' }]);
});

test('importar contactos: liga por NIF ou nome, cria contas se pedido, duplicados e emails inválidos', () => {
  const contas = [{ id: 'c1', nome: 'Têxtil do Ave, Lda.', nif: '500123456' }, { id: 'c2', nome: 'Energia Verde SA', nif: '' }];
  const existentes = [{ conta_id: 'c1', nome: 'Ana Martins', email: 'ana@x.pt' }];
  const matriz = [
    ['Nome', 'Empresa', 'NIF', 'Email', 'Cargo'],
    ['Rui Costa', 'energia verde', '', 'rui@ev.pt', 'CEO'],
    ['Ana Martins', '', '500123456', '', ''],                     // já existe (nome) na conta c1
    ['Outra Ana', '', '500123456', 'ana@x.pt', ''],               // já existe (email) na conta c1
    ['Maria', 'Empresa Nova', '', 'email-invalido', ''],
    ['Pedro', 'Empresa Nova', '', 'p@nova.pt', ''],
    ['Sem Empresa', '', '', '', ''],
    ['', 'Energia Verde SA', '', '', '']
  ];
  const mapa = C.autoMapear(matriz[0], C.CAMPOS_CONTACTO);
  const sem = C.prepararContactos(matriz, mapa, contas, existentes, { criarContas: false });
  assert.deepEqual(sem.novos.map(x => x.nome), ['Rui Costa']);
  assert.equal(sem.novos[0].conta_id, 'c2');
  assert.deepEqual(sem.semConta.map(x => x.nome), ['Maria', 'Pedro', 'Sem Empresa']);
  assert.deepEqual(sem.duplicados.map(x => x.linha), [3, 4]);
  const com = C.prepararContactos(matriz, mapa, contas, existentes, { criarContas: true });
  assert.deepEqual(com.contasACriar.map(x => x.nome), ['Empresa Nova']);   // uma só conta para os dois
  assert.deepEqual(com.novos.map(x => x.nome), ['Rui Costa', 'Maria', 'Pedro']);
  assert.equal(com.novos[1].conta_ref, com.novos[2].conta_ref);
  assert.equal(com.novos[1].email, '');                                      // inválido ignorado, com aviso
  assert.equal(com.avisos.length, 1);
  assert.deepEqual(com.invalidos.map(x => x.linha), [8]);
});

test('clientes dos projetos sem conta: junta grafias, ignora vazios e os que já têm conta', () => {
  const projetos = [
    { cliente: 'Têxtil do Ave' }, { cliente: 'Textil do Ave, Lda' }, { cliente: 'Calçado Norte' },
    { cliente: 'Calçado Norte' }, { cliente: 'Calçado Norte' }, { cliente: '' }, { cliente: 'Energia Verde SA' }
  ];
  const contas = [{ nome: 'Energia Verde S.A.' }];
  const r = C.clientesDosProjetos(projetos, contas);
  assert.deepEqual(r.map(x => [x.nome, x.projetos]), [['Calçado Norte', 3], ['Têxtil do Ave', 2]]);
});

test('grupos de contas duplicadas (transitivo por NIF e por nome)', () => {
  const contas = [
    { id: '1', nome: 'Alfa Lda', nif: '111', criado_em: '2026-01-02' },
    { id: '2', nome: 'Alfa, Lda.', nif: '', criado_em: '2026-01-01' },        // mesmo nome normalizado de 1
    { id: '3', nome: 'Alfa Industria', nif: '111', criado_em: '2026-01-03' },  // mesmo NIF de 1 -> liga ao grupo
    { id: '4', nome: 'Beta', nif: '', criado_em: '2026-01-01' },
    { id: '5', nome: 'Gama', nif: '222', criado_em: '2026-01-01' }
  ];
  const g = C.gruposDuplicados(contas);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].map(x => x.id), ['2', '1', '3']);                       // a mais antiga primeiro
});

test('mailto do rascunho: codifica acentos e quebras de linha, e corta corpos demasiado longos', () => {
  const r = C.mailto({ para: ' carla@x.pt ', assunto: 'Proposta 2026/829-01', corpo: 'Bom dia,\nObrigado.' });
  assert.equal(r.cortado, false);
  assert.equal(r.url, 'mailto:carla%40x.pt?subject=Proposta%202026%2F829-01&body=Bom%20dia%2C%0D%0AObrigado.');
  const longo = C.mailto({ para: 'a@b.pt', assunto: 'x', corpo: 'ção '.repeat(2000) });
  assert.equal(longo.cortado, true);
  assert.ok(longo.url.length <= 1900);
  assert.equal(C.mailto({ para: '', assunto: '', corpo: '' }).url, 'mailto:?subject=&body=');
});

test('topOportunidades: só em curso, por valor (empate: ponderado), máximo n', () => {
  const ops = [op('a', 'e1', 5000), op('b', 'e2', 20000), op('c', 'e3', 99999), op('d', 'e4', 88888), op('e', 'e2', 5000), op('f', 'e1', null)];
  const top = C.topOportunidades(ops, porId);
  assert.deepEqual(top.map(t => t.op.id), ['b', 'e', 'a', 'f']); // e (50%) antes de a (10%) com o mesmo valor
  assert.deepEqual([top[0].valor, top[0].ponderado], [20000, 10000]);
  assert.deepEqual(C.topOportunidades(ops, porId, 2).map(t => t.op.id), ['b', 'e']);
  assert.deepEqual(C.topOportunidades([], porId), []);
});

test('topClientes: por valor em curso; ganhas só no período; sem valor em curso fica de fora', () => {
  const contas = C.indexarPorId([{ id: 'c1', nome: 'Alfa' }, { id: 'c2', nome: 'Beta' }, { id: 'c3', nome: 'Gama' }]);
  const ops = [
    op('1', 'e2', 10000, { conta_id: 'c1' }), op('2', 'e1', 5000, { conta_id: 'c1' }), op('3', 'e3', 70000, { conta_id: 'c1', data_fecho: '2026-03-01' }),
    op('4', 'e2', 30000, { conta_id: 'c2' }), op('5', 'e3', 90000, { conta_id: 'c2', data_fecho: '2024-01-01' }), op('6', 'e4', 99999, { conta_id: 'c2' }),
    op('7', 'e3', 50000, { conta_id: 'c3', data_fecho: '2026-02-01' })   // só ganhas: sem valor em curso
  ];
  const top = C.topClientes(ops, porId, contas, '2026-01-01', '2026-12-31');
  assert.deepEqual(top.map(t => t.contaId), ['c2', 'c1']);
  assert.deepEqual([top[0].n, top[0].valor, top[0].ponderado, top[0].ganhasN, top[0].ganhasValor], [1, 30000, 15000, 0, 0]);
  assert.deepEqual([top[1].n, top[1].valor, top[1].ponderado, top[1].ganhasN, top[1].ganhasValor], [2, 15000, 5500, 1, 70000]);
  assert.equal(top[0].conta.nome, 'Beta');
  assert.deepEqual(C.topClientes(ops, porId, contas, '2026-01-01', '2026-12-31', 1).map(t => t.contaId), ['c2']);
  assert.equal(C.topClientes([op('x', 'e2', 100)], porId, contas)[0].conta, null); // sem conta: não rebenta
});

test('somarDias e diasEntre: atravessam meses e anos', () => {
  assert.equal(C.somarDias('2026-12-28', 7), '2027-01-04');
  assert.equal(C.somarDias('2027-03-01', -1), '2027-02-28');
  assert.equal(C.diasEntre('2026-10-30', '2026-11-02'), 3);
  assert.equal(C.diasEntre('2026-11-02', '2026-10-30'), -3);
  assert.equal(C.diasEntre('2026-03-28', '2026-03-30'), 2);   // a mudança de hora não conta
});

test('aFechar: só em curso e com data; ultrapassadas (dias=0) ou também as dos próximos dias; mais atrasadas primeiro; filtro por responsável', () => {
  const HOJE = '2026-11-02';
  const o = (id, etapa, fecho, valor, resp) => op(id, etapa, valor, { data_prevista_fecho: fecho, responsavel_id: resp || 'r1' });
  const ops = [o('velha', 'e2', '2026-10-01', 100), o('recente', 'e1', '2026-10-30', 50), o('hoje', 'e1', '2026-11-02', 10), o('daqui5', 'e1', '2026-11-07', 20),
    o('daqui40', 'e1', '2026-12-12', 20), o('semData', 'e1', null, 99), o('ganha', 'e3', '2026-10-01', 999), o('perdida', 'e4', '2026-10-01', 999), o('deOutro', 'e1', '2026-10-15', 5, 'r2'),
    o('empate', 'e1', '2026-10-30', 80)];
  assert.deepEqual(C.aFechar(ops, porId, HOJE, 0).map(x => x.id), ['velha', 'deOutro', 'empate', 'recente']);   // "hoje" ainda não está ultrapassada; empate: o de maior valor primeiro
  assert.deepEqual(C.aFechar(ops, porId, HOJE, 0, 'r1').map(x => x.id), ['velha', 'empate', 'recente']);
  assert.deepEqual(C.aFechar(ops, porId, HOJE, 30).map(x => x.id), ['velha', 'deOutro', 'empate', 'recente', 'hoje', 'daqui5']);
  assert.deepEqual(C.aFechar([], porId, HOJE, 0), []);
});

// ---- Valor estimado da oportunidade acompanha o orçamento ----
test('valorEstimadoPorOrcamento: aceite primeiro, senão a versão mais alta com valor; fechadas e sem orçamento não mexem', () => {
  const ex = new Map([['ea', { categoria: 'aberta' }], ['eg', { categoria: 'ganha' }]]);
  const op = { id: 'o1', etapa_id: 'ea' };
  const props = [{ id: 'p1', oportunidade_id: 'o1', versao: 1, estado: 'enviada' }, { id: 'p2', oportunidade_id: 'o1', versao: 2, estado: 'rascunho' }, { id: 'p3', oportunidade_id: 'outra', versao: 9, estado: 'aceite' }];
  const valores = { p1: 1000, p2: 0, p3: 5 };
  assert.equal(C.valorEstimadoPorOrcamento(op, props, ex, p => valores[p.id]), 1000);          // v2 sem orçamento: usa a v1
  valores.p2 = 1500.456;
  assert.equal(C.valorEstimadoPorOrcamento(op, props, ex, p => valores[p.id]), 1500.46);       // a mais alta
  props[0].estado = 'aceite';
  assert.equal(C.valorEstimadoPorOrcamento(op, props, ex, p => valores[p.id]), 1000);          // a aceite manda
  valores.p1 = 0; valores.p2 = 0;
  assert.equal(C.valorEstimadoPorOrcamento(op, props, ex, p => valores[p.id]), null);          // sem orçamento: não mexe
  valores.p1 = 1000;
  assert.equal(C.valorEstimadoPorOrcamento({ id: 'o1', etapa_id: 'eg' }, props, ex, p => valores[p.id]), null);  // ganha: o valor fica
});

test('filtro das oportunidades por departamento e área (escolha múltipla)', () => {
  const C = require('../js/crm-logica.js');
  const equipas = [{ id: 'dcs', nome: 'DCS', departamentoId: 'dtd' }, { id: 'dsa', nome: 'DSA', departamentoId: 'dtd' }, { id: 'fin', nome: 'Financiamento', departamentoId: 'dgi' }];
  const ops = [{ id: '1', equipa_id: 'dcs' }, { id: '2', equipa_id: 'dsa' }, { id: '3', equipa_id: 'fin' }, { id: '4', equipa_id: null }, { id: '5', equipa_id: 'apagada' }];
  const ids = (d, a) => ops.filter(o => C.passaFiltroArea(o, d, a, equipas)).map(o => o.id);
  assert.deepEqual(ids([], []), ['1', '2', '3', '4', '5']);
  assert.deepEqual(ids(['dtd'], []), ['1', '2']);
  assert.deepEqual(ids(['dtd', 'dgi'], []), ['1', '2', '3']);
  assert.deepEqual(ids([], ['dcs', 'fin']), ['1', '3']);
  assert.deepEqual(ids(['dtd'], ['dsa']), ['2']);
  assert.deepEqual(ids(['__sem'], []), ['4', '5']);
  assert.deepEqual(ids(['dgi', '__sem'], []), ['3', '4', '5']);
  assert.deepEqual(ids([], ['__sem', 'dcs']), ['1', '4', '5']);
  assert.deepEqual(C.areasDosDepartamentos(equipas, ['dgi']).map(e => e.id), ['fin']);
  assert.deepEqual(C.areasDosDepartamentos(equipas, []).map(e => e.id), ['dcs', 'dsa', 'fin']);
});

