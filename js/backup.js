// Backup completo descarregado pela app (só Administrador). Quem gera os ficheiros é a própria base de dados
// (backup_completo_admin, ver supabase/backup_completo.sql), por isso não há aqui nenhuma lista de tabelas para manter: uma
// tabela nova entra sozinha. Aqui confere-se o que veio, junta-se tudo num .zip com um Excel para leitura e avalia-se o estado
// do backup automático (as cópias diárias que ficam no Supabase).
const Backup = {
  ENDERECO_CODIGO: 'https://github.com/mcabralciteve/GestorProjetos/archive/refs/heads/main.zip',
  LIMITE_CELULA: 32767,   // máximo de carateres numa célula do Excel
  ATRASO_HORAS: 26,       // o automático corre uma vez por dia: mais do que isto sem ficheiro novo é sinal de falha
  PARTES: [['diario', 'Dados'], ['estrutura', 'Estrutura'], ['contas', 'Contas de login'], ['codigo', 'Código da aplicação']],

  // Contagens por tabela escritas no cabeçalho do ficheiro dos dados.
  contagens(sql) {
    const r = {};
    for (const m of String(sql).matchAll(/^-- tabela ([a-z0-9_]+): (\d+)$/gm)) r[m[1]] = Number(m[2]);
    return r;
  },
  // As linhas de cada tabela, lidas do próprio ficheiro dos dados (blocos "$fio$[…]$fio$").
  tabelasDoSql(sql) {
    const tabelas = {};
    Object.keys(this.contagens(sql)).forEach(t => { tabelas[t] = []; });
    for (const m of String(sql).matchAll(/^insert into public\.([a-z0-9_]+) \(.*?\$fio\$(.*?)\$fio\$::jsonb\)/gm)) {
      (tabelas[m[1]] = tabelas[m[1]] || []).push(...JSON.parse(m[2]));
    }
    return tabelas;
  },
  // Recusa um backup incompleto: as três partes têm de chegar ao fim e cada tabela tem de trazer as linhas que anuncia.
  conferir(pacote) {
    const p = pacote || {};
    if (!/\n-- FIM da estrutura — [1-9]\d* tabela\(s\)[^\n]*\s*$/.test(p.estrutura || '')) throw new Error('a estrutura veio incompleta');
    if (!/\n-- FIM das contas\s*$/.test(p.contas || '')) throw new Error('as contas de login vieram incompletas');
    if (!/\n-- FIM do backup — [^\n]*\s*$/.test(p.dados || '')) throw new Error('os dados vieram incompletos');
    const anunciadas = this.contagens(p.dados);
    const tabelas = this.tabelasDoSql(p.dados);
    const nomes = Object.keys(anunciadas);
    if (!nomes.length) throw new Error('o ficheiro dos dados não traz tabelas');
    nomes.forEach(t => {
      if (tabelas[t].length !== anunciadas[t]) throw new Error(`a tabela ${t} traz ${tabelas[t].length} de ${anunciadas[t]} linhas`);
    });
    return { tabelas, nTabelas: nomes.length, nLinhas: nomes.reduce((s, t) => s + anunciadas[t], 0) };
  },

  celula(v) {
    if (v === null || v === undefined) return '';
    const x = typeof v === 'object' ? JSON.stringify(v) : v;
    return typeof x === 'string' && x.length > this.LIMITE_CELULA ? x.slice(0, this.LIMITE_CELULA - 12) + ' …(cortado)' : x;
  },
  // Uma folha por tabela, só para leitura/conferência (o restauro faz-se com os .sql).
  gerarExcel(tabelas, Xlsx) {
    const wb = Xlsx.utils.book_new();
    const usados = new Set();
    Object.keys(tabelas).sort().forEach(t => {
      let nome = t.slice(0, 31);
      for (let i = 2; usados.has(nome); i++) nome = t.slice(0, 28) + '_' + i;
      usados.add(nome);
      const linhas = tabelas[t].map(l => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, this.celula(v)])));
      Xlsx.utils.book_append_sheet(wb, Xlsx.utils.json_to_sheet(linhas.length ? linhas : [{}]), nome);
    });
    return Xlsx.write(wb, { bookType: 'xlsx', type: 'array' });
  },

  leiaMe(data, resumo) {
    return [
      `FIO — backup completo de ${data}`,
      `${resumo.nTabelas} tabelas, ${resumo.nLinhas} linhas`,
      '',
      `fio_estrutura_${data}.sql  estrutura da base de dados (tabelas, funções, regras de acesso, permissões)`,
      `fio_contas_${data}.sql     contas de login, SEM passwords`,
      `fio_dados_${data}.sql      todos os dados`,
      `fio_dados_${data}.xlsx     os mesmos dados em Excel, só para leitura`,
      '',
      'RECUPERAR LINHAS APAGADAS (projeto atual): correr só o ficheiro dos dados; acrescenta o que falta.',
      'RECONSTRUIR NUM PROJETO NOVO: no SQL Editor, por esta ordem: estrutura, contas, dados. Cada pessoa define depois uma password nova.',
      '',
      'O código da aplicação não vai neste ficheiro: está no GitHub e em cópias diárias no Supabase (Storage, backups-fio, codigo).',
      'Descarregar o código: ' + this.ENDERECO_CODIGO,
      'Guia completo (segredos, funções, agendamentos): supabase/RESTAURAR.md, dentro do código.',
      '',
      'CONFIDENCIAL: contém dados de clientes e de colaboradores. Guardar num local de acesso restrito.'
    ].join('\r\n');
  },
  async gerarZip(pacote, resumo, data, Zip, Xlsx, tipo) {
    const zip = new Zip();
    zip.file(`fio_estrutura_${data}.sql`, pacote.estrutura);
    zip.file(`fio_contas_${data}.sql`, pacote.contas);
    zip.file(`fio_dados_${data}.sql`, pacote.dados);
    zip.file(`fio_dados_${data}.xlsx`, this.gerarExcel(resumo.tabelas, Xlsx));
    zip.file('LEIA-ME.txt', this.leiaMe(data, resumo));
    return zip.generateAsync({ type: tipo || 'blob', compression: 'DEFLATE' });
  },

  // Estado das cópias automáticas, a partir de backup_estado_admin (o ficheiro mais recente de cada pasta).
  estadoAutomatico(linhas, agora) {
    const partes = this.PARTES.map(([pasta, nome]) => {
      const l = (linhas || []).find(x => x.pasta === pasta);
      if (!l) return { pasta, nome, situacao: 'sem' };
      const horas = ((agora || new Date()) - new Date(l.gravado_em)) / 3600000;
      return { pasta, nome, situacao: horas > this.ATRASO_HORAS ? 'atrasado' : 'ok', ficheiro: l.ficheiro, quando: l.gravado_em, bytes: Number(l.bytes) || 0, total: Number(l.total) || 0 };
    });
    return { partes, ok: partes.every(p => p.situacao === 'ok') };
  }
};
if (typeof module !== 'undefined') module.exports = Backup;
