// A data real de conclusão só segue para a base de dados se a coluna existir. Correr com: node --test tests/sync-projeto-conclusao.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function montar() {
  const linhas = [];
  const supabaseClient = {
    from: () => ({ upsert: async (l) => { linhas.push(l); return { error: null }; } }),
    rpc: async () => ({ error: null })
  };
  const ctx = { supabaseClient, App: {}, console, PessoasLogica: { gestoresDoProjeto: () => [] } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'sync.js'), 'utf8'), ctx);
  return { Sync: vm.runInContext('Sync', ctx), linhas };
}
const projeto = (extra) => Object.assign({ id: 'p1', nome: 'P', estado: 'Concluído', tarefas: [], faturas: [], pontosSituacao: [], proximosPassos: [] }, extra);

test('com a coluna: segue a data, ou null quando não há', async () => {
  const { Sync, linhas } = montar();
  Sync.temDataConclusao = true;
  await Sync.sincronizarUmProjeto(projeto({ dataConclusao: '2026-11-20' }));
  await Sync.sincronizarUmProjeto(projeto({ estado: 'Em curso', dataConclusao: '' }));
  assert.equal(linhas[0].data_conclusao, '2026-11-20');
  assert.equal(linhas[1].data_conclusao, null);
});

test('sem a coluna na base de dados: não se envia', async () => {
  const { Sync, linhas } = montar();
  Sync.temDataConclusao = false;
  await Sync.sincronizarUmProjeto(projeto({ dataConclusao: '2026-11-20' }));
  assert.equal('data_conclusao' in linhas[0], false);
});
