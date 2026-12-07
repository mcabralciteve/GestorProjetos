// Previsão: reconhecimento repartido pelas equipas dos consultores, com o filtro Área (js/previsao.js num vm com App de mentira).
// Correr com: node --test tests/previsao-equipas.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const HOJE = '2026-10-26';
function montar() {
  const S = {
    departamentos: [{ id: 'dtd', nome: 'DTD' }],
    equipas: [{ id: 'DCS', nome: 'DCS', departamentoId: 'dtd' }, { id: 'RPA', nome: 'RPA', departamentoId: 'dtd' }],
    recursos: [{ id: 'ana', equipaId: 'DCS' }, { id: 'rui', equipaId: 'RPA' }, { id: 'sem', equipaId: '' }],
    registos: [],
    projetos: {
      p1: {
        id: 'p1', nome: 'Piloto Célula Robótica', equipaId: 'DCS', estado: 'Em curso', valorVendido: 10000, horasVendidas: 100, tipoProjeto: 'servicos',
        faturas: [{ dataPrevista: '2026-11-15', valor: 3000, emitida: false }],
        // 40 h da Ana (DCS), 20 h do Rui (RPA) e 10 h de alguém sem equipa (conta na DCS), de 26/10 a 6/11
        tarefas: [{ id: 't1', inicio: '2026-10-26', fim: '2026-11-06', progresso: 0, recursoIds: ['ana', 'rui', 'sem'], horas: { ana: 40, rui: 20, sem: 10 } }]
      }
    }
  };
  const App = {
    state: S, souAdmin: () => true,
    temFilhos: () => false, horasAlocadas: (t, rid) => t.horas[rid] || 0, horasJaRegistadasTarefa: () => 0,
    registoPertenceAoProjeto: () => false, rotuloProjeto: p => p.nome, valorFatura: f => f.valor
  };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const ctx = { App, Crm: { carregado: false }, console, escapeHtml: esc, escapeAttr: esc, DateUtil: { todayISO: () => HOJE }, document: { getElementById: () => null, querySelectorAll: () => [] }, module: undefined };
  vm.createContext(ctx);
  const ler = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8').replace(/if \(typeof module[^\n]*\n?/g, '');
  vm.runInContext(ler('previsao-logica.js'), ctx);
  vm.runInContext(ler('previsao.js'), ctx);
  return { Previsao: vm.runInContext('Previsao', ctx), PL: vm.runInContext('PrevisaoLogica', ctx), ctx };
}
const arred = n => Math.round(n * 100) / 100;

test('sem filtro: uma linha por projeto, com as duas equipas na coluna Área e o total do projeto inteiro', () => {
  const { Previsao, PL } = montar();
  const meses = PL.mesesHorizonte(HOJE, 4);
  const { linhas } = Previsao.calcular(HOJE, meses);
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].equipa, 'DCS + RPA');
  assert.equal(arred(linhas[0].rec.porReconhecer), 10000);
  assert.equal(Previsao.filtrar(linhas).length, 1);
});

test('Área = RPA: o projeto é da DCS mas a RPA vê a sua parte do reconhecimento (e não as faturas)', () => {
  const { Previsao, PL } = montar();
  const meses = PL.mesesHorizonte(HOJE, 4);
  const { linhas } = Previsao.calcular(HOJE, meses);
  Previsao.filtros.equipa = 'RPA';
  const f = Previsao.filtrar(linhas);
  assert.equal(f.length, 1);
  assert.equal(f[0].equipa, 'RPA');
  // 70 h previstas, 20 h da RPA: 2/7 das horas calendarizadas (7000 €) = 2000 €; nada "sem calendário" nesta parte
  assert.equal(arred(f[0].rec.porReconhecer), 2000);
  assert.equal(arred(f[0].rec.naoCalendarizado), 0);
  assert.equal(f[0].fat.total, 0);
  assert.equal(arred(PL.total(f[0].rec.porMes, meses)), 2000);
});

test('Área = DCS: fica com a parte dos seus consultores (incluindo quem não tem equipa), o backlog sem calendário e as faturas', () => {
  const { Previsao, PL } = montar();
  const meses = PL.mesesHorizonte(HOJE, 4);
  const { linhas } = Previsao.calcular(HOJE, meses);
  Previsao.filtros.equipa = 'DCS';
  const f = Previsao.filtrar(linhas);
  assert.equal(f.length, 1);
  assert.equal(arred(f[0].rec.porReconhecer), 8000);         // 5000 (50/70 de 7000) + 3000 sem horas previstas
  assert.equal(arred(f[0].rec.naoCalendarizado), 3000);
  assert.equal(f[0].fat.total, 3000);
  // RPA + DCS = projeto inteiro
  Previsao.filtros.equipa = 'RPA';
  const r = Previsao.filtrar(linhas);
  assert.equal(arred(r[0].rec.porReconhecer + f[0].rec.porReconhecer), 10000);
});

test('Área sem nada neste projeto: o projeto sai da lista', () => {
  const { Previsao, PL } = montar();
  Previsao.filtros.equipa = 'RPA';
  const S = Previsao.filtrar.call(Previsao, []);
  assert.equal(S.length, 0);
  const meses = PL.mesesHorizonte(HOJE, 4);
  const { linhas } = Previsao.calcular(HOJE, meses);
  // a RPA deixa de ter horas: só a DCS trabalha → a RPA não vê o projeto (e as faturas são da DCS)
  linhas[0].partes = linhas[0].partes.filter(p => p.equipaId === 'DCS');
  assert.equal(Previsao.filtrar(linhas).length, 0);
});

test('os pressupostos explicam a repartição por equipa', () => {
  const { Previsao, PL } = montar();
  const meses = PL.mesesHorizonte(HOJE, 4);
  const { linhas } = Previsao.calcular(HOJE, meses);
  const txt = Previsao.pressupostos(linhas[0], 100);
  assert.match(txt, /por equipa/);
  assert.match(txt, /DCS 80%/);
  assert.match(txt, /RPA 20%/);
});

test('rentabilidade: o custo das horas segue o filtro Área, como o reconhecimento; com filtro Tipo não há custo de equipa', () => {
  const { Previsao, PL, ctx } = montar();
  ctx.Capacidade = { HORAS_DIA: 8 };
  const S = ctx.App.state;
  S.feriados = [];
  S.recursos.forEach(r => { r.precoCusto = r.id === 'rui' ? 50 : 20; });
  const meses = PL.mesesHorizonte(HOJE, 4);
  const { linhas, custos } = Previsao.calcular(HOJE, meses);
  const rec = PL.somar(linhas.map(l => l.rec.porMes), meses);
  let R = Previsao.rentabilidade(HOJE, meses, custos, rec, rec);
  assert.equal(arred(PL.total(R.planCom, meses)), 40 * 20 + 20 * 50 + 10 * 20);
  assert.equal(R.equipa.nPessoas, 3);
  assert.equal(arred(PL.total(R.margemProj, meses)), arred(PL.total(rec, meses) - 2000));
  Previsao.filtros.equipa = 'RPA';
  R = Previsao.rentabilidade(HOJE, meses, custos, rec, rec);
  assert.equal(arred(PL.total(R.planCom, meses)), 1000);
  assert.equal(R.equipa.nPessoas, 1);
  Previsao.filtros.equipa = ''; Previsao.filtros.tipo = 'Serviços';
  R = Previsao.rentabilidade(HOJE, meses, custos, rec, rec);
  assert.equal(R.equipa, null);
  assert.equal(R.margemEquipa, null);
});

test('com data de fim: o backlog sem horas entra no reconhecimento, mas não na margem dos projetos; sem data de fim fica fora dos meses', () => {
  const { Previsao, PL, ctx } = montar();
  ctx.Capacidade = { HORAS_DIA: 8 };
  const S = ctx.App.state;
  S.feriados = [];
  S.recursos.forEach(r => { r.precoCusto = 20; });
  S.projetos.p1.dataFim = '2026-12-31';
  const meses = PL.mesesHorizonte(HOJE, 4);
  let { linhas, custos } = Previsao.calcular(HOJE, meses);
  const recC = PL.somar(linhas.map(l => l.rec.porMes), meses), semH = PL.somar(linhas.map(l => l.rec.porMesSemHoras), meses);
  assert.equal(arred(PL.total(recC, meses)), 10000);
  assert.equal(arred(PL.total(semH, meses)), 3000);
  const R = Previsao.rentabilidade(HOJE, meses, custos, recC, recC, semH);
  assert.equal(arred(PL.total(R.recProj, meses)), 7000);
  assert.equal(arred(PL.total(R.margemProj, meses)), 7000 - 70 * 20);
  assert.match(Previsao.avisosSemHoras(linhas)[0], /distribuídos/);
  assert.match(Previsao.avisosSemHoras(linhas)[0], /data-prev-ir="detalhe"[\s\S]*data-prev-ir="gantt" data-prev-id="p1"/);
  assert.match(Previsao.pressupostos(linhas[0], 70), /distribuídos até 31\/12\/2026/);
  // Área RPA: não leva nada do distribuído (fica na equipa do projeto)
  Previsao.filtros.equipa = 'RPA';
  assert.equal(arred(PL.total(Previsao.filtrar(linhas)[0].rec.porMes, meses)), 2000);
  Previsao.filtros.equipa = '';
  S.projetos.p1.dataFim = '';
  ({ linhas } = Previsao.calcular(HOJE, meses));
  assert.equal(arred(PL.total(linhas[0].rec.porMes, meses)), 7000);
  assert.match(Previsao.avisosSemHoras(linhas)[0], /não aparecem em nenhum mês/);
  assert.match(Previsao.avisosSemHoras(linhas)[0], /data-prev-ir="prazo" data-prev-id="p1"/);
});

test('concluído: sai do backlog, dos avisos e dos custos; ficam só as faturas por emitir', () => {
  const { Previsao, PL, ctx } = montar();
  const S = ctx.App.state;
  S.recursos.forEach(r => { r.precoCusto = 20; });
  S.feriados = [];
  S.projetos.p1.estado = 'Concluído';
  const meses = PL.mesesHorizonte(HOJE, 4);
  const { linhas, custos, semDados } = Previsao.calcular(HOJE, meses);
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].rec, null);
  assert.equal(linhas[0].fat.total, 3000);
  assert.equal(custos.length, 0);
  assert.equal(semDados.length, 0);
  assert.equal(Previsao.avisosSemHoras(linhas).length, 0);
  assert.match(Previsao.pressupostos(linhas[0], null), /Projeto concluído/);
  Previsao.filtros.equipa = 'DCS';
  assert.equal(Previsao.filtrar(linhas).length, 1);
  // sem faturas por emitir, o projeto concluído nem aparece
  Previsao.filtros.equipa = '';
  S.projetos.p1.faturas = [];
  assert.equal(Previsao.calcular(HOJE, meses).linhas.length, 0);
});

test('avisos: os primeiros nomes à vista e os restantes atrás de "mais N", todos presentes', () => {
  const { Previsao } = montar();
  assert.equal(Previsao.listaAviso(['a', 'b']), 'a; b');
  const longa = Previsao.listaAviso(['a', 'b', 'c', 'd'], 2);
  assert.match(longa, /^a; b; <a href="#" data-prev-mais>mais 2…<\/a><span hidden>c; d<\/span>$/);
});


// Quem vê o quê: um team leader / diretor só as suas áreas (o Administrador, tudo).
const comoLiderDe = (...ids) => {
  const m = montar();
  m.ctx.App.souAdmin = () => false;
  m.ctx.App.souLiderDe = id => ids.includes(id);
  m.ctx.App.souLiderDeAlgumaEquipa = () => ids.length > 0;
  m.meses = m.PL.mesesHorizonte(HOJE, 4);
  m.linhas = m.Previsao.calcular(HOJE, m.meses).linhas;
  return m;
};

test('âmbito: sem ser administrador, diretor nem team leader não se vê a Previsão', () => {
  assert.equal(comoLiderDe().Previsao.podeVer(), false);
  assert.equal(comoLiderDe('RPA').Previsao.podeVer(), true);
});

test('âmbito: o team leader da RPA vê só a sua parte de um projeto da DCS, sem faturas nem totais do projeto', () => {
  const { Previsao, linhas } = comoLiderDe('RPA');
  const f = Previsao.filtrar(linhas);
  assert.equal(f.length, 1);
  assert.equal(arred(f[0].rec.porReconhecer), 2000);
  assert.equal(f[0].fat.total, 0);
  assert.equal(f[0].partes.map(p => p.equipaId).join(), 'RPA');
  const texto = Previsao.pressupostos(f[0], 100);
  assert.match(texto, /Projeto de outra área/);
  assert.doesNotMatch(texto, /Vendido|DCS/);
  // mesmo que o filtro peça outra área, não aparece nada
  Previsao.filtros.equipa = 'DCS';
  assert.equal(Previsao.filtrar(linhas).length, 0);
  assert.equal(Previsao.casaEquipa('DCS'), false);
  assert.equal(Previsao.casaEquipa(''), false);
});

test('âmbito: o líder da equipa do projeto vê a sua parte e as faturas; quem lidera as duas (diretor) vê o projeto inteiro', () => {
  const dcs = comoLiderDe('DCS'), f = dcs.Previsao.filtrar(dcs.linhas);
  assert.equal(arred(f[0].rec.porReconhecer), 8000);
  assert.equal(f[0].fat.total, 3000);
  assert.match(dcs.Previsao.pressupostos(f[0], 100), /Vendido/);
  const dir = comoLiderDe('DCS', 'RPA'), tudo = dir.Previsao.filtrar(dir.linhas);
  assert.equal(arred(tudo[0].rec.porReconhecer), 10000);
  assert.equal(tudo[0].fat.total, 3000);
});
