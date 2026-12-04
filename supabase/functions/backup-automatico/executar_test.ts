import { assertEquals } from 'jsr:@std/assert@1';
import { Db, executarBackup } from './executar.ts';
import { commitDoZip, contasCompletas, dataDoNome, estruturaCompleta, ficheirosAApagar, nomeDaParte } from './logica.ts';

const DADOS = '-- tabela registos: 20\n-- tabela projetos: 3\ninsert x;\n-- FIM do backup — 2 tabela(s), 23 linha(s)';
const ESTRUTURA = "-- x\nformat('-- FIM da estrutura — %s tabela(s)')\n-- FIM da estrutura — 2 tabela(s), 1 função(ões), 4 política(s)";
const CONTAS = '-- contas users: 1\ninsert y;\n-- FIM das contas';
const COMMIT = '49742f1'.padEnd(40, 'a');
function zip(): Uint8Array {
  const b = new Uint8Array(2000);
  b.set([0x50, 0x4b, 3, 4], 0);
  const cauda = 2000 - 62;
  b.set([0x50, 0x4b, 5, 6], cauda);
  b.set(new TextEncoder().encode(COMMIT), 2000 - 40);
  return b;
}

function mundo(op: { respostas?: Record<string, string | null>; ficheiros?: Record<string, string>; github?: number } = {}) {
  const respostas: Record<string, string | null> = { gerar_backup_sql: DADOS, gerar_backup_estrutura: ESTRUTURA, gerar_backup_contas: CONTAS, ...op.respostas };
  const ficheiros = new Map(Object.entries(op.ficheiros ?? {}));
  const apagados: string[] = [];
  const pedidos: string[] = [];
  const db: Db = {
    rpc: (nome) => Promise.resolve(respostas[nome] == null ? { data: null, error: { message: 'não existe ' + nome } } : { data: respostas[nome], error: null }),
    storage: {
      from: () => ({
        list: (pasta) => Promise.resolve({ data: [...ficheiros.keys()].filter(c => c.startsWith(pasta + '/')).map(c => ({ name: c.slice(pasta.length + 1) })), error: null }),
        download: (c) => Promise.resolve({ data: { text: () => Promise.resolve(ficheiros.get(c)!) }, error: null }),
        upload: (c) => { ficheiros.set(c, 'novo'); return Promise.resolve({ data: {}, error: null }); },
        remove: (cs) => { cs.forEach(c => { apagados.push(c); ficheiros.delete(c); }); return Promise.resolve({ data: {}, error: null }); },
      }),
    },
  };
  const buscar = ((url: string) => { pedidos.push(url); return Promise.resolve(new Response(zip() as unknown as BodyInit, { status: op.github ?? 200 })); }) as typeof fetch;
  const correr = (dry = false) => executarBackup({ db, buscar, hoje: '2026-12-05', dry, repo: 'dono/repo' });
  return { correr, ficheiros, apagados, pedidos };
}

Deno.test('um dia normal guarda dados, estrutura, contas e código, e regista o commit', async () => {
  const m = mundo();
  const r = await m.correr();
  assertEquals(r.estado, 200);
  assertEquals(r.corpo.erros, []);
  assertEquals([...m.ficheiros.keys()].sort(), [
    'codigo/fio_codigo_2026-12-05.zip', 'contas/fio_contas_2026-12-05.sql', 'diario/fio_2026-12-05.sql', 'estrutura/fio_estrutura_2026-12-05.sql',
  ]);
  assertEquals((r.corpo.partes as Record<string, { commit?: string }>).codigo.commit, COMMIT);
  assertEquals(m.pedidos, ['https://codeload.github.com/dono/repo/zip/refs/heads/main']);
});

Deno.test('dry: confere tudo mas não grava nem apaga', async () => {
  const m = mundo({ ficheiros: { 'diario/fio_2026-10-20.sql': DADOS, 'diario/fio_2026-10-01.sql': DADOS } });
  const r = await m.correr(true);
  assertEquals(r.estado, 200);
  assertEquals(r.corpo.apagaria, ['fio_2026-10-20.sql']);
  assertEquals(m.ficheiros.size, 2);
  assertEquals(m.apagados, []);
});

Deno.test('dados incompletos: não se guarda nem se apaga nada', async () => {
  const m = mundo({ respostas: { gerar_backup_sql: '-- tabela registos: 20\ninsert' }, ficheiros: { 'diario/fio_2026-01-15.sql': DADOS } });
  const r = await m.correr();
  assertEquals(r.estado, 500);
  assertEquals([...m.ficheiros.keys()], ['diario/fio_2026-01-15.sql']);
});

Deno.test('uma parte que falhe não estraga as outras, e a resposta diz qual foi', async () => {
  const m = mundo({ respostas: { gerar_backup_contas: '-- contas users: 1\ncortado' }, github: 503, ficheiros: { 'codigo/fio_codigo_2026-01-15.zip': 'x', 'codigo/fio_codigo_2026-01-02.zip': 'x' } });
  const r = await m.correr();
  assertEquals(r.estado, 500);
  assertEquals((r.corpo.erros as string[]).map(e => e.split(':')[0]), ['contas', 'codigo']);
  assertEquals(m.ficheiros.has('diario/fio_2026-12-05.sql'), true);
  assertEquals(m.ficheiros.has('estrutura/fio_estrutura_2026-12-05.sql'), true);
  assertEquals(m.ficheiros.has('contas/fio_contas_2026-12-05.sql'), false);
  assertEquals(m.apagados, []); // sem o código de hoje guardado, os antigos ficam
});

Deno.test('avisa quando os dados encolhem em relação ao dia anterior', async () => {
  const m = mundo({ ficheiros: { 'diario/fio_2026-12-04.sql': '-- tabela registos: 100\n-- FIM do backup' } });
  const r = await m.correr();
  assertEquals(r.corpo.quedas, [{ tabela: 'registos', antes: 100, depois: 20 }]);
});

Deno.test('nomes das partes entram na mesma retenção; marcas de fim e commit', () => {
  assertEquals(nomeDaParte('codigo', '2026-12-05'), 'fio_codigo_2026-12-05.zip');
  for (const p of ['estrutura', 'contas', 'codigo'] as const) assertEquals(dataDoNome(nomeDaParte(p, '2026-12-05')), '2026-12-05');
  assertEquals(ficheirosAApagar(['fio_contas_2026-10-01.sql', 'fio_contas_2026-10-09.sql', 'outro_2026-10-09.sql'], '2026-12-05'), ['fio_contas_2026-10-09.sql']);
  assertEquals(estruturaCompleta(ESTRUTURA), true);
  assertEquals(estruturaCompleta("-- x\nformat('-- FIM da estrutura — %s tabela(s)')"), false);
  assertEquals(contasCompletas(CONTAS), true);
  assertEquals(contasCompletas('-- FIM das contas\nmais coisas'), false);
  assertEquals(commitDoZip(zip()), COMMIT);
  assertEquals(commitDoZip(new Uint8Array(100)), null);
});
