// Interesses de I&D (Comercial): regras puras, sem DOM nem rede — testadas em tests/interesses-logica.test.js.
//
// Um interesse (linha de "crm_interesses", snake_case como vem da base de dados — ver supabase/crm_interesses.sql) é uma
// manifestação de vontade de uma empresa para I&D, registada ANTES do funil: sem etapa nem valor. Classifica-se por temas
// (crm_temas) para, mais tarde, cruzar com as calls de financiamento. "rever_em" é a data em que alguém deve voltar a ele.
const InteressesLogica = {
  NATUREZAS: {
    quer_id: 'Quer fazer I&D',
    necessidade_condicionada: 'Necessidade específica (só com financiamento)',
    call_concreta: 'Quer entrar numa call concreta'
  },
  NATUREZAS_CURTAS: { quer_id: 'Quer I&D', necessidade_condicionada: 'Só com apoio', call_concreta: 'Call concreta' },
  CONDICOES: { a_avaliar: 'A avaliar', so_com_apoio: 'Só investe com apoio', proprio: 'Investe por conta própria' },
  MATURIDADES: { ideia: 'Ideia vaga', necessidade_definida: 'Necessidade definida', projeto_desenhado: 'Projeto desenhado' },
  AMBITOS: { indiferente: 'Indiferente', nacional: 'Nacional', europeu: 'Europeu' },
  INVESTIMENTOS: { '': '—', ate_100k: 'Até 100 mil €', '100k_500k': '100 a 500 mil €', '500k_1m': '500 mil a 1 M€', mais_1m: 'Mais de 1 M€' },
  HORIZONTES: { '': '—', ate_6m: 'Até 6 meses', '6_12m': '6 a 12 meses', mais_12m: 'Mais de 12 meses' },
  ORIGENS: { visita: 'Visita', reuniao: 'Reunião', evento: 'Evento / feira', email: 'Email', chamada: 'Chamada', outro: 'Outro' },
  ESTADOS: { aberto: 'Em aberto', convertido: 'Convertido em oportunidade', arquivado: 'Arquivado' },
  // Atalhos do campo "Rever em" (meses a partir de hoje).
  ATALHOS_REVER: [[3, '+3 meses'], [6, '+6 meses'], [12, '+1 ano']],

  norm(t) { return String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); },

  // Interesse em branco (inicial: { conta_id, empresa_nome, criado_por, responsavel_id, equipa_id, hoje }).
  novo(inicial) {
    const i = inicial || {};
    return {
      id: null, conta_id: i.conta_id || null, empresa_nome: i.empresa_nome || '', contacto_id: null, contacto_nome: '',
      titulo: '', descricao: '', natureza: 'quer_id', condicao_investimento: 'a_avaliar', tema_ids: [],
      maturidade: 'ideia', trl: null, ambito: 'indiferente', investimento_faixa: '', horizonte: '', call_referencia: '',
      origem: 'visita', data_registo: i.hoje || null, equipa_id: i.equipa_id || null,
      responsavel_id: i.responsavel_id || i.criado_por || null, rever_em: null, estado: 'aberto', oportunidade_id: null,
      notas: '', criado_por: i.criado_por || null
    };
  },

  // Soma n meses a uma data ISO (o fim de mês fica no último dia do mês de chegada).
  somarMeses(iso, n) {
    const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
    const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
    const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
    alvo.setUTCDate(Math.min(d, ultimo));
    return alvo.toISOString().slice(0, 10);
  },

  // A empresa escrita no formulário → { conta_id, empresa_nome }. "contas": [{ id, nome }]. Se o nome for (sem acentos nem
  // maiúsculas) o de uma conta, liga-se à conta; senão fica só o nome (empresa que ainda não está no CRM).
  resolverEmpresa(texto, contas) {
    const nome = String(texto || '').replace(/\s+/g, ' ').trim();
    if (!nome) return { conta_id: null, empresa_nome: '' };
    const n = this.norm(nome);
    const conta = (contas || []).find(c => this.norm(c.nome) === n);
    return conta ? { conta_id: conta.id, empresa_nome: '' } : { conta_id: null, empresa_nome: nome };
  },

  // Valida os dados do formulário; devolve a mensagem do primeiro problema ou null.
  validar(i, hoje) {
    if (!i.conta_id && !String(i.empresa_nome || '').trim()) return 'Indica a empresa.';
    if (!String(i.titulo || '').trim()) return 'Dá um título curto ao interesse (ex.: "Reciclagem de desperdício de malha").';
    if (i.trl != null && i.trl !== '' && !(Number.isInteger(Number(i.trl)) && Number(i.trl) >= 1 && Number(i.trl) <= 9)) return 'O TRL vai de 1 a 9.';
    if (i.natureza === 'call_concreta' && !String(i.call_referencia || '').trim()) return 'Indica que call é (nome ou referência).';
    if (!this.NATUREZAS[i.natureza]) return 'Escolhe a natureza do interesse.';
    if (i.estado === 'aberto' && i.rever_em && hoje && i.rever_em < hoje && !i.id) return 'A data "Rever em" já passou.';
    return null;
  },

  // Linha pronta a gravar: limpa textos, TRL em número, temas sem repetidos, e acerta o estado com a oportunidade ligada.
  paraGravar(i) {
    const txt = v => String(v == null ? '' : v).trim();
    const temas = [...new Set((i.tema_ids || []).filter(Boolean))];
    const trl = i.trl == null || i.trl === '' ? null : Number(i.trl);
    const linha = Object.assign({}, i, {
      titulo: txt(i.titulo), descricao: txt(i.descricao), empresa_nome: i.conta_id ? '' : txt(i.empresa_nome),
      contacto_nome: i.contacto_id ? '' : txt(i.contacto_nome), call_referencia: txt(i.call_referencia),
      notas: txt(i.notas), tema_ids: temas, trl,
      contacto_id: i.contacto_id || null, oportunidade_id: i.oportunidade_id || null, equipa_id: i.equipa_id || null,
      responsavel_id: i.responsavel_id || null, rever_em: i.rever_em || null
    });
    if (linha.oportunidade_id && linha.estado === 'aberto') linha.estado = 'convertido';
    return linha;
  },

  // "a_rever": em aberto e a data de rever chegou (ou passou). "sem_data": em aberto sem data de rever.
  situacao(i, hoje) {
    if (i.estado !== 'aberto') return i.estado;
    if (!i.rever_em) return 'sem_data';
    return i.rever_em <= hoje ? 'a_rever' : 'agendado';
  },
  aRever(lista, hoje, recursoId) {
    return (lista || []).filter(i => this.situacao(i, hoje) === 'a_rever' && (!recursoId || i.responsavel_id === recursoId))
      .sort((a, b) => String(a.rever_em).localeCompare(String(b.rever_em)));
  },

  // Filtros da lista. f: { texto, estado ('' | 'abertos' | estado), natureza, condicao, tema, equipa, resp, aRever }.
  // "nomeEmpresa(i)" e "nomesTemas(i)" dão os textos para a pesquisa (vêm de fora: as contas e os temas não estão aqui).
  filtrar(lista, f, ctx) {
    f = f || {}; ctx = ctx || {};
    const termo = this.norm(f.texto);
    const palavras = termo ? termo.split(' ') : [];
    return (lista || []).filter(i => {
      if (f.estado === 'abertos' && i.estado !== 'aberto') return false;
      if (f.estado && f.estado !== 'abertos' && i.estado !== f.estado) return false;
      if (f.natureza && i.natureza !== f.natureza) return false;
      if (f.condicao && i.condicao_investimento !== f.condicao) return false;
      if (f.tema && !(i.tema_ids || []).includes(f.tema)) return false;
      if (f.equipa && i.equipa_id !== f.equipa) return false;
      if (f.resp && i.responsavel_id !== f.resp) return false;
      if (f.aRever && this.situacao(i, ctx.hoje) !== 'a_rever') return false;
      if (palavras.length) {
        const alvo = this.norm([i.titulo, i.descricao, i.call_referencia, i.notas, i.contacto_nome,
          ctx.nomeEmpresa ? ctx.nomeEmpresa(i) : i.empresa_nome, ctx.nomesTemas ? ctx.nomesTemas(i) : ''].join(' '));
        if (!palavras.every(p => alvo.includes(p))) return false;
      }
      return true;
    });
  },

  // Quantos interesses em aberto há por tema (para ver onde há procura): [{ temaId, n, soComApoio }], do maior para o menor.
  contagemPorTema(lista) {
    const m = new Map();
    (lista || []).filter(i => i.estado === 'aberto').forEach(i => [...new Set(i.tema_ids || [])].forEach(t => {
      const e = m.get(t) || { temaId: t, n: 0, soComApoio: 0 };
      e.n++;
      if (i.condicao_investimento === 'so_com_apoio' || i.natureza === 'necessidade_condicionada') e.soComApoio++;
      m.set(t, e);
    }));
    return [...m.values()].sort((a, b) => b.n - a.n || b.soComApoio - a.soComApoio);
  },

  // Temas ativos pela ordem; os inativos só entram se o interesse já os tiver (para não os perder ao editar).
  temasParaEscolher(temas, escolhidos) {
    const tem = new Set(escolhidos || []);
    return (temas || []).filter(t => t.ativo !== false || tem.has(t.id))
      .sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || String(a.nome).localeCompare(String(b.nome), 'pt'));
  },
  usosDoTema(lista, temaId) { return (lista || []).filter(i => (i.tema_ids || []).includes(temaId)).length; }
};
if (typeof module !== 'undefined') module.exports = InteressesLogica;
