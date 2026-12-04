// O backup de um dia, com a base de dados, o armazenamento e a rede passados de fora (para se poder testar).
// Primeiro os DADOS (o essencial: se falharem, não se faz mais nada); depois estrutura, contas e código, cada um por si — uma
// parte que falhe fica em "erros" e não impede as outras. Nunca se guarda um ficheiro incompleto, e só se apagam backups antigos
// de uma pasta depois de o novo dessa pasta estar guardado.
import {
  backupCompleto, BUCKET, commitDoZip, contasCompletas, dataDoNome, estruturaCompleta, ficheirosAApagar, lerContagens,
  nomeDaParte, nomeDoDia, Parte, PASTA, Queda, quedasSuspeitas, zipValido,
} from './logica.ts';

type Resultado<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
export interface Armazem {
  list(pasta: string, opcoes: { limit: number }): Resultado<{ name: string }[]>;
  download(caminho: string): Resultado<{ text(): Promise<string> }>;
  upload(caminho: string, corpo: Blob, opcoes: { upsert: boolean; contentType: string }): Resultado<unknown>;
  remove(caminhos: string[]): Resultado<unknown>;
}
export interface Db {
  rpc(nome: string, args?: Record<string, unknown>): Resultado<unknown>;
  storage: { from(bucket: string): Armazem };
}
export interface Opcoes { db: Db; buscar: typeof fetch; hoje: string; dry: boolean; repo: string }

const TEXTO = 'text/plain; charset=utf-8';
const kb = (n: number) => Math.round(n / 1024);

async function listar(armazem: Armazem, pasta: string): Promise<string[]> {
  const { data, error } = await armazem.list(pasta, { limit: 1000 });
  if (error) throw new Error('não foi possível listar o bucket: ' + error.message);
  return (data ?? []).map(f => f.name);
}

// Guarda o ficheiro do dia numa pasta e só depois aplica a retenção dessa pasta.
async function guardar(o: Opcoes, pasta: string, nome: string, corpo: Blob, contentType: string, nomes: string[]) {
  const aApagar = ficheirosAApagar([...new Set([...nomes, nome])], o.hoje);
  if (o.dry) return { apagaria: aApagar };
  const armazem = o.db.storage.from(BUCKET);
  const { error } = await armazem.upload(`${pasta}/${nome}`, corpo, { upsert: true, contentType });
  if (error) throw new Error('não foi possível guardar: ' + error.message);
  let apagados = 0;
  if (aApagar.length) {
    const r = await armazem.remove(aApagar.map(n => `${pasta}/${n}`));
    if (r.error) console.warn('BACKUP: não foi possível apagar backups antigos', pasta, r.error.message);
    else apagados = aApagar.length;
  }
  return { apagados };
}

async function textoDaBase(o: Opcoes, funcao: string, completo: (t: string) => boolean, args?: Record<string, unknown>): Promise<string> {
  const { data, error } = await o.db.rpc(funcao, args);
  if (error || typeof data !== 'string') throw new Error((error?.message ?? 'resposta inesperada') + ' (corre supabase/backup_completo.sql)');
  if (!completo(data)) throw new Error('ficheiro incompleto (sem marca de fim) — não foi guardado');
  return data;
}

async function guardarParte(o: Opcoes, parte: Parte) {
  const nome = nomeDaParte(parte, o.hoje);
  let corpo: Blob;
  let extra: Record<string, unknown> = {};
  if (parte === 'codigo') {
    const r = await o.buscar(`https://codeload.github.com/${o.repo}/zip/refs/heads/main`, { headers: { 'User-Agent': 'fio-backup' } });
    if (!r.ok) throw new Error('o GitHub respondeu ' + r.status);
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (!zipValido(bytes)) throw new Error('o GitHub não devolveu um .zip válido');
    corpo = new Blob([bytes], { type: 'application/zip' });
    extra = { commit: commitDoZip(bytes) };
  } else {
    const texto = parte === 'estrutura'
      ? await textoDaBase(o, 'gerar_backup_estrutura', estruturaCompleta)
      : await textoDaBase(o, 'gerar_backup_contas', contasCompletas, { p_com_passwords: true });
    corpo = new Blob([texto], { type: 'text/plain' });
  }
  const nomes = await listar(o.db.storage.from(BUCKET), parte);
  const guardado = await guardar(o, parte, nome, corpo, parte === 'codigo' ? 'application/zip' : TEXTO, nomes);
  return { ficheiro: `${parte}/${nome}`, kb: kb(corpo.size), ...extra, ...guardado };
}

export async function executarBackup(o: Opcoes): Promise<{ estado: number; corpo: Record<string, unknown> }> {
  const falha = (erro: string, dica?: string) => ({ estado: 500, corpo: { erro, dica } });
  const { data: sql, error: erroSql } = await o.db.rpc('gerar_backup_sql');
  if (erroSql || typeof sql !== 'string') return falha(String(erroSql?.message ?? 'resposta inesperada'), 'corre supabase/backup_automatico.sql no SQL Editor');
  // Nunca se guarda (nem se apaga nada a pensar nele) um backup que não chegou ao fim.
  if (!backupCompleto(sql)) return falha('backup incompleto (sem marca de fim ou sem tabelas) — nada foi guardado');
  const contagens = lerContagens(sql);

  const armazem = o.db.storage.from(BUCKET);
  let nomes: string[];
  try { nomes = await listar(armazem, PASTA); }
  catch (e) { return falha((e as Error).message, 'o bucket backups-fio existe? (supabase/backup_automatico.sql)'); }

  // Backup anterior = o mais recente com data anterior a hoje (o de hoje, se já existir, é substituído).
  const anterior = nomes.map(n => ({ n, d: dataDoNome(n) })).filter(x => x.d && x.d < o.hoje).sort((a, b) => String(b.d).localeCompare(String(a.d)))[0];
  let quedas: Queda[] = [];
  if (anterior) {
    const { data: ficheiro } = await armazem.download(`${PASTA}/${anterior.n}`);
    if (ficheiro) quedas = quedasSuspeitas(lerContagens(await ficheiro.text()), contagens);
  }
  if (quedas.length) console.warn('BACKUP: tabelas com menos linhas do que no backup anterior', JSON.stringify(quedas));

  const dados = new Blob([sql], { type: 'text/plain' });
  const base: Record<string, unknown> = {
    hoje: o.hoje, dry: o.dry, ficheiro: `${PASTA}/${nomeDoDia(o.hoje)}`, kb: kb(dados.size), tabelas: Object.keys(contagens).length,
    linhas: Object.values(contagens).reduce((s, n) => s + n, 0), registos: contagens.registos ?? 0, anterior: anterior?.n ?? null, quedas,
  };
  try { Object.assign(base, await guardar(o, PASTA, nomeDoDia(o.hoje), dados, TEXTO, nomes)); }
  catch (e) { return falha('dados: ' + (e as Error).message); }

  const partes: Record<string, unknown> = {};
  const erros: string[] = [];
  for (const parte of ['estrutura', 'contas', 'codigo'] as const) {
    try { partes[parte] = await guardarParte(o, parte); }
    catch (e) {
      erros.push(`${parte}: ${(e as Error).message}`);
      console.error('BACKUP: falhou a parte', parte, (e as Error).message);
    }
  }
  return { estado: erros.length ? 500 : 200, corpo: { ...base, partes, erros } };
}
