// Backup completo descarregado pela app — correr com: node --test tests/backup.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('../lib/jszip.min.js');
const XLSX = require('../lib/xlsx.full.min.js');
const B = require('../js/backup.js');

const insert = (t, linhas) => `insert into public.${t} (id, nome) select id, nome from jsonb_populate_recordset(null::public.${t}, $fio$${JSON.stringify(linhas)}$fio$::jsonb) on conflict do nothing;`;
const pacote = () => ({
  estrutura: "-- x\n  format('-- FIM da estrutura — %s tabela(s)')\n-- FIM da estrutura — 3 tabela(s), 2 função(ões), 4 política(s)",
  contas: '-- contas users: 1\n-- FIM das contas',
  dados: ['-- tabela projetos: 3', '-- tabela registos: 1', '-- tabela vazia: 0',
    insert('projetos', [{ id: 1, nome: 'A "aspas" $ e \\ barra' }, { id: 2, nome: 'linha1\nlinha2' }]),
    insert('projetos', [{ id: 3, nome: 'C', extra: { a: [1, 2] } }]),
    insert('registos', [{ id: 9, nome: 'x'.repeat(40000) }]),
    '-- FIM do backup — 3 tabela(s), 4 linha(s)'].join('\n')
});

test('lê as tabelas do próprio ficheiro dos dados, incluindo blocos repetidos e tabelas vazias', () => {
  const r = B.conferir(pacote());
  assert.equal(r.nTabelas, 3);
  assert.equal(r.nLinhas, 4);
  assert.deepEqual(r.tabelas.projetos.map(p => p.id), [1, 2, 3]);
  assert.equal(r.tabelas.projetos[1].nome, 'linha1\nlinha2');
  assert.deepEqual(r.tabelas.vazia, []);
});

test('recusa um backup incompleto', () => {
  const cortar = chave => { const p = pacote(); p[chave] = p[chave].split('\n').slice(0, -1).join('\n'); return p; };
  assert.throws(() => B.conferir(cortar('estrutura')), /estrutura/);
  assert.throws(() => B.conferir(cortar('contas')), /contas/);
  assert.throws(() => B.conferir(cortar('dados')), /dados/);
  const p = pacote(); p.dados = p.dados.replace('-- tabela registos: 1', '-- tabela registos: 2');
  assert.throws(() => B.conferir(p), /registos traz 1 de 2/);
  assert.throws(() => B.conferir(null), /estrutura/);
});

test('o .zip traz estrutura, contas, dados, Excel com todas as tabelas e o LEIA-ME', async () => {
  const p = pacote(); const resumo = B.conferir(p);
  const buf = await B.gerarZip(p, resumo, '20261204', JSZip, XLSX, 'nodebuffer');
  const zip = await JSZip.loadAsync(buf);
  assert.deepEqual(Object.keys(zip.files).sort(), ['LEIA-ME.txt', 'fio_contas_20261204.sql', 'fio_dados_20261204.sql', 'fio_dados_20261204.xlsx', 'fio_estrutura_20261204.sql']);
  assert.equal(await zip.file('fio_dados_20261204.sql').async('string'), p.dados);
  const wb = XLSX.read(await zip.file('fio_dados_20261204.xlsx').async('nodebuffer'), { type: 'buffer' });
  assert.deepEqual(wb.SheetNames, ['projetos', 'registos', 'vazia']);
  assert.equal(XLSX.utils.sheet_to_json(wb.Sheets.projetos)[2].extra, '{"a":[1,2]}');
  assert.ok(XLSX.utils.sheet_to_json(wb.Sheets.registos)[0].nome.endsWith('…(cortado)'));
  assert.match(await zip.file('LEIA-ME.txt').async('string'), /3 tabelas, 4 linhas/);
});

test('estado das cópias automáticas: em dia, atrasada ou ainda sem ficheiro', () => {
  const agora = new Date('2026-12-05T09:00:00Z');
  const linha = (pasta, quando) => ({ pasta, ficheiro: 'f', gravado_em: quando, bytes: '1000', total: '3' });
  const e = B.estadoAutomatico([linha('diario', '2026-12-05T03:00:10Z'), linha('estrutura', '2026-12-03T03:00:00Z')], agora);
  assert.deepEqual(e.partes.map(p => p.situacao), ['ok', 'atrasado', 'sem', 'sem']);
  assert.equal(e.ok, false);
  assert.equal(B.estadoAutomatico(B.PARTES.map(([p]) => linha(p, '2026-12-05T03:00:00Z')), agora).ok, true);
});
