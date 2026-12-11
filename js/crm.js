// Módulo CRM ("Comercial"): contas, contactos, oportunidades, propostas, interações e follow-ups.
// Ao contrário do resto da app (estado inteiro em App.state, sincronizado por diferenças e com
// Ctrl+Z), os dados do CRM têm acesso restrito (RLS no Supabase — ver supabase/schema.sql) e podem
// ser muitos, por isso este módulo fala DIRETAMENTE com as tabelas "crm_*", só quando alguém abre o
// Comercial, e cada ação grava logo (sem desfazer). As regras puras estão em crm-logica.js.
//
// Em memória guardamos as linhas tal como vêm da base de dados (snake_case) — sem camada de tradução.
const Crm = {
  TABELAS: {
    tipos: 'crm_tipos_oportunidade', etapas: 'crm_etapas', motivos: 'crm_motivos_perda',
    contas: 'crm_contas', contactos: 'crm_contactos', oportunidades: 'crm_oportunidades',
    propostas: 'crm_propostas', interacoes: 'crm_interacoes', tarefas: 'crm_tarefas'
  },
  // Tabelas com coluna "atualizado_em" (a app preenche-a em cada gravação).
  COM_ATUALIZADO_EM: ['contas', 'contactos', 'oportunidades', 'propostas'],
  d: { tipos: [], etapas: [], motivos: [], contas: [], contactos: [], oportunidades: [], propostas: [], interacoes: [], tarefas: [], oportunidadeFaturas: [] },
  // Previsão na oportunidade (supabase/previsao_oportunidades.sql): undefined = ainda não se sabe; false = SQL por correr.
  temPrevisao: undefined,
  idx: {},
  carregado: false,
  followupsAtrasados: 0,
  // Ordenação das listas (clique no cabeçalho da coluna): { k: coluna, dir: 'asc'|'desc' } por lista.
  ord: { ops: { k: 'fecho', dir: 'asc' }, contas: { k: 'nome', dir: 'asc' }, contactos: { k: 'nome', dir: 'asc' }, propostas: { k: 'envio', dir: 'desc' } },
  filtros: {
    op: { tipoId: null, vista: 'quadro', resp: 'todos', estado: 'abertas', texto: '', depts: [], areas: [] },   // tipoId null = ainda o por defeito; '' = Todos (lista)
    contas: { texto: '', estado: '', resp: '' },
    contactos: { texto: '' },
    propostas: { texto: '', estado: '' },
    tarefas: { quem: 'minhas', estado: 'pendentes', ordem: 'prazo', dir: 'asc' },
    dash: { tipoId: '', periodo: 'ano', resp: 'todos' }
  },
  ABAS: {
    crmDashboard: 'crmDashboardCorpo', crmOportunidades: 'crmOportunidadesCorpo', crmContas: 'crmContasCorpo', crmContactos: 'crmContactosCorpo',
    crmPropostas: 'crmPropostasCorpo', crmFollowups: 'crmFollowupsCorpo', crmFunil: 'crmFunilCorpo', crmInteresses: 'crmInteressesCorpo', crmCalls: 'crmCallsCorpo'
  },
  ORIGENS: ['Cliente existente', 'Recomendação', 'Evento / feira', 'Prospeção ativa', 'Candidatura / aviso', 'Parceiro', 'Outro'],
  TIPOS_INTERACAO: { chamada: '📞 Chamada', reuniao: '🤝 Reunião', email: '✉️ Email', visita: '🏢 Visita', outro: '📝 Outro' },
  ESTADOS_PROPOSTA: { rascunho: 'Rascunho', enviada: 'Enviada', aceite: 'Aceite', rejeitada: 'Rejeitada', expirada: 'Expirada' },
  ESTADOS_CONTA: { prospeto: 'Prospeto', ativo: 'Ativo', inativo: 'Inativo' },
  PAPEIS_DECISAO: { '': '—', decisor: 'Decisor', influenciador: 'Influenciador', tecnico: 'Técnico' },

  // ============================ Permissões ============================
  // Mesmo critério das regras no Supabase (crm_tem_acesso): Administrador, Diretor, Team Leader, ou acesso atribuído à pessoa.
  meuRecurso() { const id = this.meuRecursoId(); return (id && App.state.recursos.find(r => r.id === id)) || null; },
  podeVer() {
    const eu = this.meuRecurso();
    return App.souAdmin() || App.souDiretorDeAlgumDepartamento() || App.souLiderDeAlgumaEquipa() || !!(eu && eu.crmAcesso);
  },
  // Como crm_pode_editar: quem está em "Só ver" não grava nada (o Administrador grava sempre).
  podeEditar() {
    const eu = this.meuRecurso();
    return App.souAdmin() || (this.podeVer() && !(eu && eu.crmSoVer));
  },
  exigirEdicao() { if (!this.podeEditar()) throw new Error('Tens o CRM em "Só ver": não podes alterar.'); },
  souAdmin() { return App.souAdmin(); },
  meuRecursoId() { return (App.perfilAtual() || {}).recursoId || null; },

  // ============================ Dados ============================
  // Ao terminar a sessão: nada do CRM fica em memória para a pessoa seguinte neste browser.
  limpar() {
    Object.keys(this.d).forEach(k => { this.d[k] = []; });
    this.idx = {};
    this.carregado = false;
    this.temPrevisao = undefined;
    this.erroCarga = null;
    this.followupsAtrasados = 0;
    if (typeof Orc !== 'undefined') Orc.limpar();
  },
  // Os pedidos do Supabase devolvem no máximo 1000 linhas — lê-se por páginas até acabar.
  async _lerTudo(tabela) {
    const PAGINA = 1000;
    const linhas = [];
    for (let de = 0; ; de += PAGINA) {
      const { data, error } = await supabaseClient.from(tabela).select('*').order('id').range(de, de + PAGINA - 1);
      if (error) throw error;
      linhas.push(...(data || []));
      if (!data || data.length < PAGINA) break;
    }
    return linhas;
  },
  async carregar(forcar) {
    if (this.carregado && !forcar) return;
    if (this._aCarregar) { await this._aCarregar; return; }
    this._aCarregar = (async () => {
      const chaves = Object.keys(this.TABELAS);
      const resultados = await Promise.all(chaves.map(k => this._lerTudo(this.TABELAS[k])));
      chaves.forEach((k, i) => { this.d[k] = resultados[i]; });
      if (typeof Orc !== 'undefined') await Orc.carregarResumos(true);   // o valor das propostas vem dos orçamentos
      // Plano de faturação das oportunidades: tabela à parte, opcional (só existe depois de supabase/previsao_oportunidades.sql).
      try {
        this.d.oportunidadeFaturas = await this._lerTudo(this.TABELA_FATURAS_OP);
        this.temMarcos = this.d.oportunidadeFaturas.length === 0 || 'marco' in this.d.oportunidadeFaturas[0];   // plano_faturacao_marcos.sql
        this.temDataFatura = this.d.oportunidadeFaturas.length === 0 || 'data_faturacao' in this.d.oportunidadeFaturas[0];   // plano_faturacao_data.sql
        this.temPrevisao = this.d.oportunidades.length === 0 || 'inicio_previsto' in this.d.oportunidades[0];
        this.temNumeroGiaf = this.d.contas.length === 0 || 'numero_giaf' in this.d.contas[0];   // conta_numero_giaf.sql
      } catch (e) { this.d.oportunidadeFaturas = []; this.temPrevisao = false; }
      this.carregado = true;
      this.reindexar();
      this.recalcularFollowups();
      this.reconciliarValoresOrcamento();   // sem esperar: acerta os valores de oportunidades abertas que já têm orçamento
    })();
    try { await this._aCarregar; this.erroCarga = null; }
    catch (err) { this.erroCarga = this.msgErro(err); throw err; }
    finally { this._aCarregar = null; }
  },
  reindexar() {
    const L = CrmLogica;
    this.idx = {
      tipo: L.indexarPorId(this.d.tipos), etapa: L.indexarPorId(this.d.etapas), motivo: L.indexarPorId(this.d.motivos),
      conta: L.indexarPorId(this.d.contas), contacto: L.indexarPorId(this.d.contactos), op: L.indexarPorId(this.d.oportunidades),
      proposta: L.indexarPorId(this.d.propostas)
    };
  },
  async gravar(chave, obj) {
    this.exigirEdicao();
    const linha = Object.assign({}, obj);
    if (!linha.id) linha.id = crypto.randomUUID();
    if (this.COM_ATUALIZADO_EM.includes(chave)) linha.atualizado_em = new Date().toISOString();
    const { data, error } = await supabaseClient.from(this.TABELAS[chave]).upsert(linha).select().single();
    if (error) throw error;
    const lista = this.d[chave];
    const i = lista.findIndex(x => x.id === data.id);
    const projetoAntes = chave === 'oportunidades' && i >= 0 ? lista[i].projeto_id : null;
    if (i >= 0) lista[i] = data; else lista.push(data);
    this.reindexar();
    if (chave === 'tarefas') this.recalcularFollowups();
    // Ligar/desligar um projeto ou mudar uma proposta pode mudar o orçamento que dá as horas ao projeto.
    if (chave === 'oportunidades' && projetoAntes !== data.projeto_id) App.relerHorasDoOrcamento([projetoAntes, data.projeto_id]);
    if (chave === 'propostas') this.relerHorasDaOp(data.oportunidade_id);
    return data;
  },
  relerHorasDaOp(opId) {
    const op = this.idx.op.get(opId);
    if (op && op.projeto_id) App.relerHorasDoOrcamento([op.projeto_id]);
  },
  async apagar(chave, id) {
    this.exigirEdicao();
    const { error } = await supabaseClient.from(this.TABELAS[chave]).delete().eq('id', id);
    if (error) throw error;
    // Apagar uma conta/oportunidade/contacto mexe noutras linhas na base de dados (cascade/set null)
    // — recarrega tudo para a memória não ficar desatualizada; as restantes saem só da memória.
    if (['contas', 'oportunidades', 'contactos'].includes(chave)) { await this.carregar(true); return; }
    this.d[chave] = this.d[chave].filter(x => x.id !== id);
    this.reindexar();
    if (chave === 'tarefas') this.recalcularFollowups();
  },
  // Número de follow-ups meus em atraso (alimenta o sino). Quando o módulo ainda não foi aberto, faz
  // só uma contagem leve — sem carregar as tabelas todas.
  recalcularFollowups() {
    this.followupsAtrasados = CrmLogica.contarAtrasadas(this.d.tarefas, DateUtil.todayISO(), this.meuRecursoId());
    if (typeof App.renderNotificacoes === 'function' && App.els) App.renderNotificacoes();
  },
  async atualizarContagemFollowups() {
    if (!this.podeVer() || this.carregado) return;
    const meu = this.meuRecursoId();
    if (!meu) return;
    try {
      const { count, error } = await supabaseClient.from(this.TABELAS.tarefas)
        .select('id', { count: 'exact', head: true })
        .eq('concluida', false).eq('responsavel_id', meu).lt('data_limite', DateUtil.todayISO());
      if (error) throw error;
      this.followupsAtrasados = count || 0;
      App.renderNotificacoes();
    } catch (err) {
      // Sem as tabelas (SQL ainda por correr) ou sem acesso: o sino simplesmente não conta o CRM.
      this.followupsAtrasados = 0;
    }
  },
  msgErro(err) {
    const msg = String((err && err.message) || err || '');
    const cod = err && err.code;
    if (/ganho_(prova|excecao|por|em)/.test(msg)) return 'Falta correr supabase/crm_ganho_comprovativo.sql no Supabase (comprovativo do ganho).';
    if (cod === '42P01' || /does not exist|Could not find the table|schema cache/i.test(msg)) return 'O módulo CRM ainda não está instalado na base de dados (falta correr supabase/crm_fase1.sql no Supabase).';
    if (cod === '23503') return 'Não é possível: existem registos associados (ex.: oportunidades). Remove-os ou desativa em vez de apagar.';
    if (cod === '42501' || /row-level security|permission denied/i.test(msg)) return 'Sem permissão para esta ação.';
    return msg || 'Erro desconhecido.';
  },
  avisoErro(err) {
    console.error(err);
    App.toast(this.msgErro(err));
  },

  // ============================ Auxiliares de UI ============================
  recursoNome(id) { const r = App.state.recursos.find(x => x.id === id); return r ? r.nome : '—'; },
  _primeiroNome(id) { return this.recursoNome(id).split(' ')[0]; },
  // Responsáveis possíveis: pessoas com conta na app.
  // Quem pode ser responsável: pessoas ativas com conta E com acesso ao CRM (por cargo, ou atribuído em Configurações →
  // Pessoas). "manter" = a escolha já gravada no registo, que fica na lista mesmo que a pessoa tenha saído ou perdido o acesso.
  responsaveis(manter) {
    return PessoasLogica.responsaveisCrm(App.state, this.hoje(), manter);
  },
  // Qualquer pessoa com conta — para filtros, onde tem de dar para escolher também responsáveis antigos.
  todosComConta() {
    return App.state.utilizadores.filter(u => u.recursoId).map(u => ({ id: u.recursoId, nome: u.nome || u.email }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
  },
  opcoes(lista, valor, rotulo, vazio) {
    return (vazio !== undefined ? `<option value="">${escapeHtml(vazio)}</option>` : '') +
      lista.map(x => `<option value="${escapeAttr(x.id)}"${x.id === valor ? ' selected' : ''}>${escapeHtml(rotulo(x))}</option>`).join('');
  },
  optResponsaveis(valor, vazio, todos) { return this.opcoes(todos ? this.todosComConta() : this.responsaveis(valor), valor, r => r.nome, vazio); },
  contasOrdenadas() { return this.d.contas.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt')); },
  tiposAtivos() { return this.d.tipos.filter(t => t.ativo !== false).sort(CrmLogica._porOrdem); },
  euro(v) { return CrmLogica.euro(v); },
  data(iso) { return CrmLogica.data(iso); },
  hoje() { return DateUtil.todayISO(); },
  // "vista" (opcional) = {chave, rotulo, reabrir}: torna a janela navegável (ver js/navegacao.js). Ao abrir outra janela por
  // cima, a atual fica na pilha e aparece o botão "← Voltar a…" no cabeçalho; sem "vista" (janelas novas, editores,
  // diálogos) a janela não se guarda, mas guarda a que estava por baixo.
  pilha: [], vistaAtual: null, _voltando: false,
  abrir(titulo, html, largo, vista) {
    this.fecharPorCima();
    if (!this._voltando) this.pilha = Navegacao.aoAbrir(this.pilha, this.vistaAberta(), vista || null);
    App.abrirModal(titulo, html, { largo: !!largo });
    this.vistaAtual = vista ? Object.assign({}, vista, { titulo }) : null;
    this.mostrarVoltar();
    if (typeof CrmSoVer !== 'undefined') CrmSoVer.observar(this.corpo());
  },
  // A janela navegável que está aberta agora (o título confirma que ninguém a trocou por outra de fora do CRM).
  vistaAberta() {
    const v = this.vistaAtual;
    return v && App.els.modalBackdrop.classList.contains('aberto') && App.els.modalTitulo.textContent === v.titulo ? v : null;
  },
  mostrarVoltar() {
    const b = document.getElementById('modalVoltar');
    if (!b) return;
    const t = this.pilha[this.pilha.length - 1];
    if (!t) { b.style.display = 'none'; return; }
    b.textContent = '← ' + Navegacao.curto(t.rotulo, 32);
    b.title = 'Voltar a ' + t.rotulo;
    b.style.display = '';
  },
  voltar() {
    const e = this.pilha[this.pilha.length - 1];
    if (!e) return;
    this.pilha = this.pilha.slice(0, -1);
    this._voltando = true;
    try { e.reabrir(); } finally { this._voltando = false; }
  },
  // Repõe uma janela guardada por App.voltarRetorno (a que estava aberta antes de saltar para o Gantt) e a pilha que tinha por baixo.
  restaurar(r) {
    this.pilha = (r.pilha || []).slice();
    this._voltando = true;
    try { r.reabrir(); } finally { this._voltando = false; }
  },
  // Guardar/Cancelar: se se chegou aqui vindo de outra janela, regressa a ela; senão fecha.
  fecharOuVoltar() { if (this.pilha.length) this.voltar(); else App.fecharModal(); },
  aoFecharModal() { this.fecharPorCima(); this.pilha = []; this.vistaAtual = null; },
  corpo() { return App.els.modalCorpo; },
  // Janela aberta POR CIMA da atual, sem a substituir — para criar algo a meio de um formulário sem perder o que lá está
  // preenchido. Há no máximo uma. Devolve o corpo da janela (a "raiz" do formulário); fecha com ✕ ou fecharPorCima().
  sobreposta: null,
  abrirPorCima(titulo, html) {
    this.fecharPorCima();
    const fundo = document.createElement('div');
    fundo.className = 'modal-backdrop aberto modal-por-cima';
    fundo.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${escapeAttr(titulo)}">
      <div class="modal-header"><span>${escapeHtml(titulo)}</span><button type="button" class="btn-icon" data-por-cima-fechar aria-label="Fechar">✕</button></div>
      <div class="modal-body">${html}</div></div>`;
    let sujo = false;
    ['input', 'change'].forEach(tipo => fundo.addEventListener(tipo, ev => { if (ev.isTrusted) sujo = true; }));
    fundo.addEventListener('click', ev => {
      if (!ev.target.closest('[data-por-cima-fechar]')) return; // clicar fora não fecha
      if (sujo && !confirm('Tens alterações por guardar nesta janela. Fechar mesmo e perder o que escreveste?')) return;
      this.fecharPorCima();
    });
    document.body.appendChild(fundo);
    this.sobreposta = fundo;
    if (typeof CrmSoVer !== 'undefined') CrmSoVer.observar(fundo);
    return fundo.querySelector('.modal-body');
  },
  fecharPorCima() { if (this.sobreposta) { this.sobreposta.remove(); this.sobreposta = null; } },
  vazioHtml(msg) { return `<p class="hint" style="padding:12px 0;">${escapeHtml(msg)}</p>`; },
  // Texto de pesquisa: tira acentos/maiúsculas para "textil" encontrar "Têxtil".
  _n(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); },
  contem(texto, ...campos) {
    const t = this._n(texto).trim();
    return !t || campos.some(c => this._n(c).includes(t));
  },
  caminhoHtml(caminho) {
    const c = CrmLogica.tipoCaminho(caminho);
    if (c.tipo === 'vazio') return '<span class="hint">—</span>';
    if (c.tipo === 'url') return `<a href="${escapeAttr(c.href)}" target="_blank" rel="noopener noreferrer">Abrir documento ↗</a>`;
    return `<span class="crm-caminho" title="${escapeAttr(c.texto)}">${escapeHtml(c.texto)}</span> <button type="button" class="btn btn-sm" data-crm-acao="copiar" data-texto="${escapeAttr(c.texto)}">Copiar</button>`;
  },
  async copiar(texto, aviso) {
    try { await navigator.clipboard.writeText(texto); App.toast(aviso || 'Caminho copiado.'); }
    catch (e) { window.prompt(aviso ? 'Copia o texto:' : 'Copia o caminho:', texto); }
  },

  // ============================ Navegação / arranque de cada separador ============================
  // Chamado por App.irParaAba para qualquer separador do CRM.
  async aoAbrirAba(aba) {
    const el = document.getElementById(this.ABAS[aba]);
    if (!el) return;
    this.ligarEventos(el, aba);
    // Interesses de I&D: quem tem o CRM em "Só ver" continua a poder registar (ver js/interesses.js).
    if (typeof CrmSoVer !== 'undefined' && aba !== 'crmInteresses') CrmSoVer.observar(el, true);
    if (!this.carregado) {
      el.innerHTML = this.vazioHtml('A carregar o CRM…');
      App.mostrarCarregamento('A carregar o CRM…');
      try { await this.carregar(); }
      catch (err) {
        console.error(err);
        el.innerHTML = `<p class="hint" style="color:var(--vermelho);padding:12px 0;">${escapeHtml(this.msgErro(err))}</p>`;
        return;
      } finally { App.esconderCarregamento(); }
    }
    this.render(aba);
  },
  render(aba) {
    const el = document.getElementById(this.ABAS[aba]);
    if (!el || !this.carregado) return;
    ({
      crmDashboard: () => this.renderDashboard(el),
      crmOportunidades: () => this.renderOportunidades(el),
      crmContas: () => this.renderContas(el),
      crmContactos: () => this.renderContactos(el),
      crmPropostas: () => this.renderPropostas(el),
      crmFollowups: () => this.renderFollowups(el),
      crmFunil: () => this.renderFunil(el),
      crmInteresses: () => Interesses.renderAba(),
      crmCalls: () => Calls.renderAba()
    })[aba]();
  },
  renderAtual() {
    if (!this.ABAS[App.abaAtiva]) return;
    // "Atualizar dados" (e o regresso ao separador do browser) marcam o CRM como "por recarregar": render() não desenha nada
    // nesse estado e a lista ficava parada com valores antigos (ex.: "sem orçamento" depois de gravar um orçamento). Recarrega e desenha.
    if (!this.carregado) { this.carregar().then(() => this.render(App.abaAtiva)).catch(err => console.error(err)); return; }
    this.render(App.abaAtiva);
  },
  // Um único conjunto de listeners delegados por contentor (ligado uma vez).
  ligarEventos(el, aba) {
    if (el._crmLigado) return;
    el._crmLigado = true;
    el.addEventListener('click', ev => {
      const caixa = ev.target.closest('details.crm-multi > summary');
      if (caixa) { // corre antes de o <details> mudar de estado
        const d = caixa.parentElement;
        this._multiAberto = d.open ? null : d.dataset.multi;
        el.querySelectorAll('details.crm-multi[open]').forEach(x => { if (x !== d) x.removeAttribute('open'); });
        this.ligarFechoMulti();
        return;
      }
      const b = ev.target.closest('[data-crm-acao]');
      if (b) this.acao(b.dataset.crmAcao, b, ev);
    });
    const filtro = ev => {
      const c = ev.target.closest('[data-crm-filtro]');
      if (!c) return;
      const [grupo, chave] = c.dataset.crmFiltro.split('.');
      this.filtros[grupo][chave] = c.value;
      // Escrever no campo de texto re-desenha a lista, mas sem perder o foco/cursor.
      const posicao = c.selectionStart;
      this.render(aba);
      if (c.tagName === 'INPUT') {
        const novo = el.querySelector(`[data-crm-filtro="${c.dataset.crmFiltro}"]`);
        if (novo) { novo.focus(); try { novo.setSelectionRange(posicao, posicao); } catch (e) { /* tipo sem seleção */ } }
      }
    };
    el.addEventListener('change', ev => {
      const ed = ev.target.closest('[data-op-ed]');
      if (ed) { this.editarOpDaLista(ed); return; }
      const multi = ev.target.closest('[data-crm-multi]');
      if (multi) { this.escolherMulti(multi.dataset.crmMulti, multi.value, multi.checked); return; }
      if (ev.target.tagName !== 'INPUT' || ev.target.type !== 'text') filtro(ev);
    });
    // Contas: a lista completa só entra no <select> quando a pessoa o abre (evita milhares de <option> na lista).
    const encherContas = ev => {
      const s = ev.target.closest && ev.target.closest('select[data-lazy="contas"]');
      if (!s || s._cheio) return;
      s._cheio = true;
      s.innerHTML = this.opcoes(this.contasOrdenadas(), s.value, c => c.nome);
    };
    el.addEventListener('mousedown', encherContas);
    el.addEventListener('focusin', encherContas);
    el.addEventListener('input', ev => { if (ev.target.tagName === 'INPUT' && ev.target.type === 'text' && !ev.target.dataset.opEd) filtro(ev); });
    // Arrastar cartões do quadro de oportunidades entre etapas.
    el.addEventListener('dragstart', ev => {
      const card = ev.target.closest('[data-op-id]');
      if (!card) return;
      ev.dataTransfer.setData('text/plain', card.dataset.opId);
      ev.dataTransfer.effectAllowed = 'move';
      card.classList.add('crm-card-a-arrastar');
    });
    el.addEventListener('dragend', ev => {
      const card = ev.target.closest('[data-op-id]');
      if (card) card.classList.remove('crm-card-a-arrastar');
      el.querySelectorAll('.crm-coluna-alvo').forEach(c => c.classList.remove('crm-coluna-alvo'));
      this.calPararMudancaDeMes();
    });
    el.addEventListener('dragover', ev => {
      // Calendário: ao segurar um cartão sobre ‹ ou › o mês muda (para chegar a uma data longe).
      const nav = ev.target.closest('[data-cal-nav]');
      if (nav) { this.calAgendarMudancaDeMes(Number(nav.dataset.calNav)); return; }
      this.calPararMudancaDeMes();
      const col = ev.target.closest('[data-etapa-id], [data-dia]');
      if (!col) return;
      ev.preventDefault();
      el.querySelectorAll('.crm-coluna-alvo').forEach(c => { if (c !== col) c.classList.remove('crm-coluna-alvo'); });
      col.classList.add('crm-coluna-alvo');
    });
    el.addEventListener('drop', ev => {
      this.calPararMudancaDeMes();
      const col = ev.target.closest('[data-etapa-id], [data-dia]');
      if (!col) return;
      ev.preventDefault();
      col.classList.remove('crm-coluna-alvo');
      const opId = ev.dataTransfer.getData('text/plain');
      if (!opId) return;
      if (col.dataset.dia) this.moverFecho(opId, col.dataset.dia);
      else this.moverEtapa(opId, col.dataset.etapaId);
    });
  },
  // ---------- Ordenação por coluna ----------
  // Cabeçalho clicável: 1.º clique ordena ascendente, 2.º descendente. Vazios ficam sempre no fim.
  th(chave, k, rotulo) {
    const o = this.ord[chave];
    return `<th data-sort="${k}" data-crm-acao="ordenar" data-chave="${chave}"${o.k === k ? ` class="ord-${o.dir}"` : ''}>${rotulo}</th>`;
  },
  ordenar(chave, lista, valores) {
    const o = this.ord[chave], f = valores[o.k];
    if (!f) return lista;
    const mult = o.dir === 'desc' ? -1 : 1;
    const vazio = v => v === null || v === undefined || v === '';
    return lista.slice().sort((a, b) => {
      const va = f(a), vb = f(b);
      if (vazio(va) || vazio(vb)) return vazio(va) && vazio(vb) ? 0 : (vazio(va) ? 1 : -1);
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * mult;
      return String(va).localeCompare(String(vb), 'pt', { numeric: true, sensitivity: 'base' }) * mult;
    });
  },
  // Despacho de todos os botões [data-crm-acao] dos painéis.
  acao(nome, el) {
    const id = el.dataset.id;
    const mapa = {
      'ordenar': () => {
        const o = this.ord[el.dataset.chave], k = el.dataset.sort;
        if (!o) return;
        if (o.k === k) o.dir = o.dir === 'asc' ? 'desc' : 'asc'; else { o.k = k; o.dir = 'asc'; }
        this.renderAtual();
      },
      'nova-op': () => this.abrirOportunidade(null, el.dataset.conta || null),
      'abrir-op': () => this.abrirOportunidade(id),
      'rever-fechos': () => this.abrirRevisaoFechos({ resp: el.dataset.resp }),
      'nova-conta': () => this.abrirConta(null),
      'abrir-conta': () => this.abrirConta(id),
      'novo-contacto': () => this.abrirContacto(null, el.dataset.conta || null),
      'abrir-contacto': () => this.abrirContacto(id),
      'nova-proposta': () => this.abrirProposta(null, el.dataset.op || null),
      'abrir-proposta': () => this.abrirProposta(id),
      'nova-tarefa': () => this.abrirTarefa(null, { conta: el.dataset.conta, op: el.dataset.op }),
      'abrir-tarefa': () => this.abrirTarefa(id),
      'concluir-tarefa': () => this.alternarTarefa(id),
      'rascunho-tarefa': () => this.abrirRascunho(id),
      'copiar': () => this.copiar(el.dataset.texto),
      'vista': () => { this.filtros.op.vista = el.dataset.valor; this.renderAtual(); },
      'cal-mes': () => this.calNavegar(el.dataset.n === undefined ? 0 : Number(el.dataset.n)),
      'limpar-multi': () => { this.filtros.op[el.dataset.chave] = []; this.renderAtual(); },
      'ir-conta': () => this.abrirConta(id),
      'importar-contas': () => this.abrirImportacao('contas'),
      'importar-contactos': () => this.abrirImportacao('contactos'),
      'importar-oportunidades': () => this.abrirImportacao('oportunidades'),
      'contas-projetos': () => this.abrirContasDosProjetos(),
      'duplicados': () => this.abrirDuplicados()
    };
    const f = mapa[nome] || (() => this.acaoFunil(nome, el));
    f();
  },

  // ============================ Oportunidades ============================
  opsFiltradas(ignorarEstado) {
    const f = this.filtros.op;
    const meu = this.meuRecursoId();
    return this.d.oportunidades.filter(op => {
      if (f.tipoId && op.tipo_id !== f.tipoId) return false;
      if (f.resp === 'meus' && op.responsavel_id !== meu) return false;
      if (!CrmLogica.passaFiltroArea(op, f.depts, f.areas, App.state.equipas)) return false;
      if (!ignorarEstado && f.vista === 'lista' && f.estado !== 'todas') {
        const cat = CrmLogica.categoriaDe(op, this.idx.etapa);
        if (f.estado === 'abertas' && cat !== 'aberta') return false;
        if (f.estado === 'ganhas' && cat !== 'ganha') return false;
        if (f.estado === 'perdidas' && cat !== 'perdida') return false;
      }
      return !String(f.texto || '').trim() || CrmLogica.correspondePesquisa(f.texto, this.camposPesquisaOp(op));
    });
  },
  // Onde procura a caixa "Pesquisar" das oportunidades: o que se vê no cartão e o que ajuda a lá chegar.
  camposPesquisaOp(op) {
    const conta = this.idx.conta.get(op.conta_id) || {};
    const projeto = op.projeto_id ? App.state.projetos[op.projeto_id] : null;
    const contacto = this.d.contactos.find(c => c.id === op.contacto_id) || {};
    const responsavel = App.state.recursos.find(r => r.id === op.responsavel_id) || {};
    return [op.titulo, conta.nome, conta.numero_giaf, conta.nif,
      op.referencia_giaf, ...this.d.propostas.filter(p => p.oportunidade_id === op.id).map(p => p.referencia_giaf),
      projeto && projeto.idInterno, projeto && projeto.nome,
      responsavel.nome, contacto.nome, contacto.email, op.origem, op.descricao];
  },
  htmlKpisOps() {
    const baseKpi = this.opsFiltradas(true);
    const r = CrmLogica.resumoFunil(baseKpi, this.idx.etapa);
    const conv = CrmLogica.taxaConversao(baseKpi, this.idx.etapa);
    return `<div class="crm-kpis">
      <div class="crm-kpi"><b>${r.abertas.n}</b><span>em curso</span></div>
      <div class="crm-kpi"><b>${this.euro(r.abertas.valor)}</b><span>valor em curso</span></div>
      <div class="crm-kpi"><b>${this.euro(r.abertas.ponderado)}</b><span>valor ponderado</span></div>
      <div class="crm-kpi"><b>${r.ganhas.n}</b><span>ganhas · ${this.euro(r.ganhas.valor)}</span></div>
      <div class="crm-kpi"><b>${r.perdidas.n}</b><span>perdidas</span></div>
      <div class="crm-kpi"><b>${conv === null ? '—' : Math.round(conv * 100) + '%'}</b><span>conversão</span></div>
    </div>`;
  },
  renderOportunidades(el) {
    const f = this.filtros.op;
    const tipos = this.tiposAtivos();
    if (!tipos.length) { el.innerHTML = this.vazioHtml('Ainda não há tipos de oportunidade. O Administrador define-os em Configurações → Funil CRM.'); return; }
    // O quadro precisa de UM tipo (cada tipo tem as suas etapas); na lista pode ver-se tudo.
    if (f.tipoId === null || (f.vista === 'quadro' && !this.idx.tipo.get(f.tipoId))) f.tipoId = CrmLogica.tipoPorDefeito(tipos).id;
    const kpis = this.htmlKpisOps();
    const tipoSel = `<label class="zoom-label">Tipo <select data-crm-filtro="op.tipoId">${f.vista !== 'quadro' ? '<option value="">Todos</option>' : ''}${this.opcoes(tipos, f.tipoId, t => t.nome)}</select></label>`;
    const estadoSel = f.vista === 'lista'
      ? `<label class="zoom-label">Estado <select data-crm-filtro="op.estado">${['abertas', 'ganhas', 'perdidas', 'todas'].map(v => `<option value="${v}"${f.estado === v ? ' selected' : ''}>${{ abertas: 'Em curso', ganhas: 'Ganhas', perdidas: 'Perdidas', todas: 'Todas' }[v]}</option>`).join('')}</select></label>` : '';
    const barra = `<div class="filters crm-barra">
      ${tipoSel}
      <label class="zoom-label">Responsável <select data-crm-filtro="op.resp"><option value="todos"${f.resp === 'todos' ? ' selected' : ''}>Todos</option><option value="meus"${f.resp === 'meus' ? ' selected' : ''}>As minhas</option></select></label>
      ${this.htmlFiltrosArea()}
      ${estadoSel}
      <label class="zoom-label">Pesquisar <input type="text" data-crm-filtro="op.texto" value="${escapeAttr(f.texto)}" placeholder="Cliente, título, referência…" style="min-width:230px;"
        title="Procura no cliente (nome, Nº GIAF e NIF), título, referências (proposta, oportunidade e projeto), nome do projeto, responsável, contacto, origem e descrição. Com várias palavras, têm de aparecer todas."></label>
      <span class="crm-barra-fim">
        <button type="button" class="ib${f.vista === 'quadro' ? ' ativo' : ''}" data-crm-acao="vista" data-valor="quadro" data-tip="Quadro: colunas por etapa, arrasta os cartões" aria-label="Vista em quadro">${Icones.svg('layout-kanban')}</button>
        <button type="button" class="ib${f.vista === 'calendario' ? ' ativo' : ''}" data-crm-acao="vista" data-valor="calendario" data-tip="Calendário: oportunidades pela data prevista de fecho, arrasta para mudar o dia" aria-label="Vista em calendário">${Icones.svg('calendar-event')}</button>
        <button type="button" class="ib${f.vista === 'lista' ? ' ativo' : ''}" data-crm-acao="vista" data-valor="lista" data-tip="Lista editável" aria-label="Vista em lista">${Icones.svg('list')}</button>
        <button type="button" class="ib" data-crm-acao="importar-oportunidades" data-tip="Importar oportunidades de um ficheiro" aria-label="Importar oportunidades">${Icones.svg('download')}</button>
        <button type="button" class="ib ib-pri" data-crm-acao="nova-op" data-tip="Criar uma oportunidade" aria-label="Nova oportunidade">${Icones.svg('plus')}<span>Nova oportunidade</span></button>
      </span>
    </div>`;
    el.innerHTML = kpis + barra + (f.vista === 'quadro' ? this.htmlQuadro() : f.vista === 'calendario' ? this.htmlCalendario() : this.htmlListaOps());
  },
  // ---------- Calendário de fechos previstos ----------
  MESES: ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'],
  calMes() { return this._calMes || (this._calMes = this.hoje().slice(0, 7)); },
  calNavegar(n) {
    this._calMes = n ? CrmLogica.somarMes(this.calMes(), n) : this.hoje().slice(0, 7);
    this.renderAtual();
  },
  calAgendarMudancaDeMes(n) {
    if (this._calTimer) return;
    this._calTimer = setTimeout(() => { this._calTimer = null; this.calNavegar(n); }, 700);
  },
  calPararMudancaDeMes() { if (this._calTimer) { clearTimeout(this._calTimer); this._calTimer = null; } },
  htmlCalOp(op, hoje) {
    const conta = this.idx.conta.get(op.conta_id), etapa = this.idx.etapa.get(op.etapa_id);
    const atrasada = op.data_prevista_fecho && op.data_prevista_fecho < hoje;
    const dica = [op.titulo, conta && conta.nome, this.euro(op.valor_estimado) + (etapa ? ' · ' + etapa.nome : ''),
      this._primeiroNome(op.responsavel_id), op.data_prevista_fecho ? 'Fecho previsto: ' + this.data(op.data_prevista_fecho) : 'Sem data de fecho'].filter(Boolean).join('\n');
    return `<div class="crm-cal-op${atrasada ? ' atrasada' : ''}" draggable="true" data-op-id="${escapeAttr(op.id)}" data-crm-acao="abrir-op" data-id="${escapeAttr(op.id)}" title="${escapeAttr(dica)}">
      <b>${escapeHtml(op.titulo)}</b><span>${escapeHtml(conta ? conta.nome : '—')} · ${this.euro(op.valor_estimado)}</span></div>`;
  },
  htmlCalendario() {
    const hoje = this.hoje(), ym = this.calMes();
    const cal = CrmLogica.calendarioDeFechos(this.opsFiltradas(true), this.idx.etapa, ym, hoje);
    const soma = ops => ops.reduce((s, o) => s + (Number(o.valor_estimado) || 0), 0);
    const pond = cal.doMes.reduce((s, o) => s + CrmLogica.valorPonderado(o, this.idx.etapa), 0);
    const dias = cal.dias.map(d => {
      const ops = cal.porDia.get(d), dow = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
      const cls = ['crm-cal-dia', d.slice(0, 7) !== ym ? 'fora' : '', dow > 4 ? 'fim' : '', d === hoje ? 'hoje' : ''].filter(Boolean).join(' ');
      return `<div class="${cls}" data-dia="${d}">
        <div class="crm-cal-cab"><span class="crm-cal-num">${Number(d.slice(8, 10))}${d.slice(8, 10) === '01' ? ' ' + this.MESES[Number(d.slice(5, 7)) - 1].slice(0, 3).toLowerCase() : ''}</span>${ops.length ? `<small>${this.euro(soma(ops))}</small>` : ''}</div>
        <div class="crm-cal-corpo">${ops.map(o => this.htmlCalOp(o, hoje)).join('')}</div></div>`;
    }).join('');
    const bandeja = (titulo, dica, lista) => lista.length
      ? `<div class="crm-cal-bandeja"><h4 class="crm-h">${titulo} <span class="hint">(${lista.length} · ${this.euro(soma(lista))}) — ${dica}</span></h4><div class="crm-cal-chips">${lista.map(o => this.htmlCalOp(o, hoje)).join('')}</div></div>` : '';
    const [a, m] = [ym.slice(0, 4), Number(ym.slice(5, 7)) - 1];
    return `<div class="crm-cal-nav">
        <button type="button" class="ib" data-crm-acao="cal-mes" data-n="-1" data-cal-nav="-1" data-tip="Mês anterior (também ao segurar um cartão por cima)" aria-label="Mês anterior">${Icones.svg('chevron-left')}</button>
        <h3>${this.MESES[m]} ${a}</h3>
        <button type="button" class="ib" data-crm-acao="cal-mes" data-n="1" data-cal-nav="1" data-tip="Mês seguinte (também ao segurar um cartão por cima)" aria-label="Mês seguinte">${Icones.svg('chevron-right')}</button>
        <button type="button" class="btn btn-sm" data-crm-acao="cal-mes" data-n="0">Hoje</button>
        <span class="crm-cal-resumo">${cal.doMes.length} a fechar neste mês · ${this.euro(soma(cal.doMes))} · ponderado ${this.euro(pond)}</span>
      </div>
      <div class="crm-cal">${['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map(s => `<div class="crm-cal-sem">${s}</div>`).join('')}${dias}</div>
      <p class="hint" style="margin:6px 0 0;">Só aparecem as oportunidades em curso, no dia da data prevista de fecho. Arrasta um cartão para outro dia para mudar essa data; segura-o sobre ‹ ou › para ir para outro mês.</p>
      ${bandeja('Em atraso', 'data prevista já passada, fora deste mês; arrasta para um dia', cal.atrasadas)}
      ${bandeja('Sem data de fecho', 'arrasta para o dia previsto', cal.semData)}`;
  },
  // Largar um cartão num dia do calendário = mudar a data prevista de fecho (o mesmo campo da ficha e da lista).
  async moverFecho(opId, dia) {
    const op = this.idx.op.get(opId);
    if (!op || op.data_prevista_fecho === dia) return;
    if (!this.podeEditar()) { App.toast('Tens o CRM em "Só ver": não podes alterar.'); this.renderAtual(); return; }
    if (CrmLogica.categoriaDe(op, this.idx.etapa) !== 'aberta') { App.toast('Só se muda a data prevista de fecho de oportunidades em curso.'); return; }
    try {
      await this.gravar('oportunidades', Object.assign({}, op, { data_prevista_fecho: dia }));
      App.toast(`Fecho previsto de "${op.titulo}": ${this.data(dia)}`);
      this.renderAtual();
    } catch (err) { this.avisoErro(err); this.renderAtual(); }
  },
  // ---------- Filtros de escolha múltipla: departamento e área ----------
  htmlMulti(chave, rotulo, todos, opcoes) {
    const sel = this.filtros.op[chave];
    const escolhidas = opcoes.filter(o => sel.includes(o.id));
    const resumo = !escolhidas.length ? todos : (escolhidas.length === 1 ? escolhidas[0].nome : `${escolhidas.length} selecionados`);
    return `<div class="zoom-label crm-multi-wrap">${rotulo}
      <details class="crm-multi${escolhidas.length ? ' filtro-ativo' : ''}" data-multi="${chave}"${this._multiAberto === chave ? ' open' : ''}>
        <summary title="${escapeAttr(escolhidas.map(o => o.nome).join(', ') || todos)}">${escapeHtml(resumo)}</summary>
        <div class="crm-multi-painel">
          ${opcoes.map(o => `<label><input type="checkbox" data-crm-multi="${chave}" value="${escapeAttr(o.id)}"${sel.includes(o.id) ? ' checked' : ''}> ${escapeHtml(o.nome)}</label>`).join('')}
          <button type="button" class="btn btn-sm" data-crm-acao="limpar-multi" data-chave="${chave}"${escolhidas.length ? '' : ' disabled'}>Limpar</button>
        </div>
      </details></div>`;
  },
  htmlFiltrosArea() {
    const f = this.filtros.op, SEM = CrmLogica.SEM_AREA;
    const semArea = { id: SEM, nome: 'Sem área atribuída' };
    const depts = App.state.departamentos.filter(d => App.state.equipas.some(e => e.departamentoId === d.id))
      .slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const areas = CrmLogica.areasDosDepartamentos(App.state.equipas, f.depts);
    const comSem = !f.depts.length || f.depts.includes(SEM);
    return this.htmlMulti('depts', 'Departamento', 'Todos', depts.concat([semArea])) +
      this.htmlMulti('areas', 'Área', 'Todas', comSem ? areas.concat([semArea]) : areas);
  },
  // Marca/desmarca uma opção. Mudar os departamentos retira as áreas escolhidas que deixam de estar à vista.
  escolherMulti(chave, valor, marcado) {
    const f = this.filtros.op;
    f[chave] = f[chave].filter(x => x !== valor).concat(marcado ? [valor] : []);
    if (chave === 'depts' && f.depts.length) {
      const visiveis = new Set(CrmLogica.areasDosDepartamentos(App.state.equipas, f.depts).map(e => e.id));
      if (f.depts.includes(CrmLogica.SEM_AREA)) visiveis.add(CrmLogica.SEM_AREA);
      f.areas = f.areas.filter(x => visiveis.has(x));
    }
    this.renderAtual();
  },
  // Só uma caixa aberta de cada vez; fica aberta enquanto se escolhe (o ecrã redesenha-se) e fecha ao clicar fora.
  ligarFechoMulti() {
    if (this._fechoMultiLigado) return;
    this._fechoMultiLigado = true;
    const fechar = () => { this._multiAberto = null; document.querySelectorAll('details.crm-multi[open]').forEach(d => d.removeAttribute('open')); };
    document.addEventListener('click', ev => { if (this._multiAberto && !(ev.target.closest && ev.target.closest('details.crm-multi'))) fechar(); });
    document.addEventListener('keydown', ev => { if (this._multiAberto && ev.key === 'Escape') fechar(); });
  },
  // "⚠" ao lado de uma ganha passada por exceção e ainda sem documento (as ganhas antigas não alarmam).
  avisoProvaGanho(op) {
    return CrmLogica.estadoProvaGanho(op, this.idx.etapa) === 'excecao'
      ? ` <span class="crm-badge" style="color:var(--vermelho);" title="Ganha sem comprovativo${op.ganho_por_nome ? ' — passada por ' + escapeAttr(op.ganho_por_nome) : ''}. Junta a adjudicação, o contrato ou a fatura na ficha.">⚠ sem comprovativo</span>` : '';
  },
  htmlCardOp(op) {
    const conta = this.idx.conta.get(op.conta_id);
    const cat = CrmLogica.categoriaDe(op, this.idx.etapa);
    const atrasada = cat === 'aberta' && op.data_prevista_fecho && op.data_prevista_fecho < this.hoje();
    // Referências: uma etiqueta por proposta (📄) ou, se nenhuma proposta a tiver, a da oportunidade (Ref.).
    const refs = CrmLogica.referenciasDoCartao(op, this.d.propostas, op.projeto_id ? App.state.projetos[op.projeto_id] : null).map(({ ref, proposta: p }) => {
      const dica = p ? `Proposta v${p.versao || 1} · ${this.ESTADOS_PROPOSTA[p.estado] || p.estado || ''}` : 'Referência GIAF da oportunidade';
      return `<span class="crm-badge" title="${escapeAttr(dica)}">${p ? '📄' : 'Ref.'} ${escapeHtml(ref || 'sem ref.')}</span>`;
    }).join('');
    return `<div class="crm-card" draggable="true" data-op-id="${escapeAttr(op.id)}" data-crm-acao="abrir-op" data-id="${escapeAttr(op.id)}">
      <div class="crm-card-titulo">${escapeHtml(op.titulo)}${this.avisoProvaGanho(op)}</div>
      <div class="crm-card-conta">${escapeHtml(conta ? conta.nome : '—')}</div>
      <div class="crm-card-linha crm-card-valor"><b>${this.euro(op.valor_estimado)}</b>${refs ? `<span class="crm-card-props">${refs}</span>` : ''}</div>
      <div class="crm-card-linha crm-card-sub">
        <span class="${atrasada ? 'crm-atrasada' : ''}" title="Data prevista de fecho">${op.data_prevista_fecho ? '📅 ' + this.data(op.data_prevista_fecho) : 'sem data'}</span>
        <span>${escapeHtml(this._primeiroNome(op.responsavel_id))}</span>
      </div>
    </div>`;
  },
  htmlQuadro() {
    const f = this.filtros.op;
    const etapas = CrmLogica.etapasDoTipo(this.d.etapas, f.tipoId);
    if (!etapas.length) return this.vazioHtml('Este tipo ainda não tem etapas. O Administrador define-as em Configurações → Funil CRM.');
    const grupos = CrmLogica.agruparPorEtapa(this.opsFiltradas(true), etapas);
    return `<div class="crm-quadro">${etapas.map(e => {
      const ops = (grupos.get(e.id) || []).slice().sort((a, b) => String(a.data_prevista_fecho || '9999').localeCompare(String(b.data_prevista_fecho || '9999')));
      const total = ops.reduce((s, o) => s + (Number(o.valor_estimado) || 0), 0);
      return `<div class="crm-coluna crm-cat-${e.categoria}" data-etapa-id="${escapeAttr(e.id)}">
        <div class="crm-coluna-head"><b>${escapeHtml(e.nome)}</b><span>${ops.length} · ${this.euro(total)}</span><small>${e.categoria === 'aberta' ? Math.round(e.probabilidade) + '%' : (e.categoria === 'ganha' ? 'ganha' : 'perdida')}</small></div>
        <div class="crm-coluna-corpo">${ops.map(o => this.htmlCardOp(o)).join('') || '<div class="crm-coluna-vazia">Largar aqui</div>'}</div>
      </div>`;
    }).join('')}</div>`;
  },
  htmlListaOps() {
    const nomeConta = o => (this.idx.conta.get(o.conta_id) || {}).nome || '';
    const ops = this.ordenar('ops', this.opsFiltradas(), {
      titulo: o => o.titulo, conta: nomeConta, tipo: o => (this.idx.tipo.get(o.tipo_id) || {}).nome || '',
      etapa: o => { const e = this.idx.etapa.get(o.etapa_id), t = this.idx.tipo.get(o.tipo_id); return e ? ((t ? t.ordem || 0 : 0) * 1000 + (e.ordem || 0)) : null; },
      valor: o => Number(o.valor_estimado) || 0, prob: o => CrmLogica.probabilidadeDe(o, this.idx.etapa), ponderado: o => CrmLogica.valorPonderado(o, this.idx.etapa),
      fecho: o => o.data_prevista_fecho || '', resp: o => o.responsavel_id ? this.recursoNome(o.responsavel_id) : '',
      inicio: o => o.inicio_previsto || '', duracao: o => o.duracao_meses ? Number(o.duracao_meses) : null,
      area: o => { const e = App.state.equipas.find(x => x.id === o.equipa_id); return e ? e.nome : ''; }
    });
    if (!ops.length) return this.vazioHtml('Nenhuma oportunidade com estes filtros.');
    // Lista editável: cada campo grava ao sair (change), sem abrir a ficha. Barras de scroll vertical e horizontal; o
    // cabeçalho e a coluna do título ficam fixos. A conta só carrega a lista completa quando se abre (são centenas).
    const prev = this.temPrevisao !== false;
    const equipas = App.state.equipas.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const respBase = this.responsaveis();
    const optResp = id => this.opcoes(!id || respBase.some(r => r.id === id) ? respBase : respBase.concat([{ id, nome: this.recursoNome(id) }]), id, r => r.nome, '—');
    const optArea = id => '<option value="">Por atribuir</option>' + equipas.map(e => `<option value="${escapeAttr(e.id)}"${e.id === id ? ' selected' : ''}>${escapeHtml(e.nome)}</option>`).join('');
    const etapasPorTipo = new Map();
    const optEtapa = op => {
      if (!etapasPorTipo.has(op.tipo_id)) etapasPorTipo.set(op.tipo_id, CrmLogica.etapasDoTipo(this.d.etapas, op.tipo_id));
      const lista = etapasPorTipo.get(op.tipo_id), atual = this.idx.etapa.get(op.etapa_id);
      return this.opcoes(atual && !lista.some(e => e.id === atual.id) ? lista.concat([atual]) : lista, op.etapa_id, e => e.nome);
    };
    const hoje = this.hoje();
    const linhas = ops.map(op => {
      const conta = this.idx.conta.get(op.conta_id), tipo = this.idx.tipo.get(op.tipo_id), id = escapeAttr(op.id);
      const def = this.defeitosDoTipo(op.tipo_id);
      const ini = PrevisaoLogica.inicioDaOportunidade({ inicioPrevisto: op.inicio_previsto, dataFecho: op.data_prevista_fecho, aposFecho: def.apos, hojeISO: hoje });
      const dicaIni = op.inicio_previsto ? 'Início previsto do trabalho' : `Em branco: o trabalho começa em ${ini.mes} (${def.apos} mês(es) depois do fecho previsto)`;
      return `<tr data-op-linha="${id}">
        <td class="crm-col-fixa"><input type="text" data-op-ed="titulo" data-id="${id}" value="${escapeAttr(op.titulo)}" style="min-width:230px;font-weight:600;"></td>
        <td><select data-op-ed="conta_id" data-id="${id}" data-lazy="contas" style="min-width:210px;"><option value="${escapeAttr(op.conta_id)}" selected>${escapeHtml(conta ? conta.nome : '—')}</option></select></td>
        <td>${escapeHtml(tipo ? tipo.nome : '—')}</td>
        <td><select data-op-ed="etapa_id" data-id="${id}" style="min-width:170px;">${optEtapa(op)}</select>${this.avisoProvaGanho(op)}</td>
        <td><input type="number" min="0" step="any" data-op-ed="valor_estimado" data-id="${id}" value="${Number(op.valor_estimado) || 0}" style="width:100px;text-align:right;"${this.valorPorOrcamento(op) !== null ? ' readonly title="Vem do orçamento da proposta — altera-se no orçamento."' : ''}></td>
        <td data-op-calc="prob">${Math.round(CrmLogica.probabilidadeDe(op, this.idx.etapa))}%</td>
        <td data-op-calc="pond" style="white-space:nowrap;">${this.euro(CrmLogica.valorPonderado(op, this.idx.etapa))}</td>
        <td><input type="date" data-op-ed="data_prevista_fecho" data-id="${id}" value="${escapeAttr(op.data_prevista_fecho || '')}" style="width:140px;"></td>
        ${prev ? `<td><input type="month" data-op-ed="inicio_previsto" data-id="${id}" value="${escapeAttr(op.inicio_previsto ? String(op.inicio_previsto).slice(0, 7) : '')}" title="${escapeAttr(dicaIni)}" style="width:130px;"></td>
        <td><input type="number" min="1" max="120" step="1" data-op-ed="duracao_meses" data-id="${id}" value="${op.duracao_meses || ''}" placeholder="${def.duracao}" title="Meses. Em branco: ${def.duracao} (por defeito do tipo)" style="width:70px;text-align:right;"></td>
        <td><select data-op-ed="equipa_id" data-id="${id}" style="min-width:110px;">${optArea(op.equipa_id)}</select></td>` : ''}
        <td><select data-op-ed="responsavel_id" data-id="${id}" style="min-width:140px;">${optResp(op.responsavel_id)}</select></td>
        <td><button type="button" class="btn btn-sm" data-crm-acao="abrir-op" data-id="${id}" title="Abrir a ficha completa (propostas, interações, follow-ups, plano de faturação)">Abrir</button></td></tr>`;
    }).join('');
    let thTitulo = this.th('ops', 'titulo', 'Título');
    thTitulo = /class="ord-/.test(thTitulo) ? thTitulo.replace('class="', 'class="crm-col-fixa ') : thTitulo.replace('<th ', '<th class="crm-col-fixa" ');
    return `<div class="table-scroll crm-lista-ed"><table class="tabela-crud crm-tabela-ed"><thead><tr>
      ${thTitulo}${this.th('ops', 'conta', 'Conta')}${this.th('ops', 'tipo', 'Tipo')}${this.th('ops', 'etapa', 'Etapa')}${this.th('ops', 'valor', 'Valor (€)')}${this.th('ops', 'prob', 'Prob.')}${this.th('ops', 'ponderado', 'Ponderado')}${this.th('ops', 'fecho', 'Fecho previsto')}${prev ? `${this.th('ops', 'inicio', 'Início previsto')}${this.th('ops', 'duracao', 'Duração (meses)')}${this.th('ops', 'area', 'Área responsável')}` : ''}${this.th('ops', 'resp', 'Responsável')}<th></th></tr></thead><tbody>${linhas}</tbody></table></div>
      <p class="hint" style="margin:6px 0 0;">${ops.length} oportunidade(s). Os campos editam-se aqui mesmo e gravam ao sair do campo; "Abrir" mostra a ficha completa. Mudar a etapa para ganha ou perdida pede os dados habituais.</p>`;
  },

  // ---------- Edição direta na lista de oportunidades ----------
  async editarOpDaLista(c) {
    const op = this.idx.op.get(c.dataset.id);
    if (!op) return;
    const campo = c.dataset.opEd, v = c.value;
    if (campo === 'etapa_id') {
      // Ganha/perdida abrem o seu modal; até confirmar, a caixa volta à etapa atual.
      c.value = op.etapa_id;
      this.moverEtapa(op.id, v);
      return;
    }
    const patch = {};
    if (campo === 'titulo') { if (!v.trim()) { App.toast('O título não pode ficar vazio.'); c.value = op.titulo; return; } patch.titulo = v.trim(); }
    else if (campo === 'conta_id') { if (!v) { c.value = op.conta_id; return; } patch.conta_id = v; patch.contacto_id = null; }
    else if (campo === 'valor_estimado') patch.valor_estimado = Math.max(0, Number(v) || 0);
    else if (campo === 'data_prevista_fecho') patch.data_prevista_fecho = v || null;
    else if (campo === 'inicio_previsto') patch.inicio_previsto = v ? v + '-01' : null;
    else if (campo === 'duracao_meses') patch.duracao_meses = v ? Math.max(1, Math.min(120, Math.round(Number(v)))) : null;
    else if (campo === 'equipa_id' || campo === 'responsavel_id') patch[campo] = v || null;
    else return;
    c.disabled = true;
    try {
      const gravada = await this.gravar('oportunidades', Object.assign({}, op, patch));
      c.disabled = false;
      if (campo === 'duracao_meses') c.value = gravada.duracao_meses || '';
      if (campo === 'valor_estimado') c.value = Number(gravada.valor_estimado) || 0;
      // Só o que depende do valor: ponderado da linha e os totais do topo (a ordem só muda ao voltar a ordenar).
      const linha = c.closest('tr'), pond = linha && linha.querySelector('[data-op-calc="pond"]');
      if (pond) pond.textContent = this.euro(CrmLogica.valorPonderado(gravada, this.idx.etapa));
      const kpis = document.querySelector('.crm-kpis');
      if (kpis) kpis.outerHTML = this.htmlKpisOps();
      c.classList.add('crm-ed-gravado');
      setTimeout(() => c.classList.remove('crm-ed-gravado'), 900);
    } catch (err) { c.disabled = false; this.avisoErro(err); this.renderAtual(); }
  },

  // ---------- Mudança de etapa (quadro e formulário) ----------
  async moverEtapa(opId, etapaId) {
    const op = this.idx.op.get(opId), etapa = this.idx.etapa.get(etapaId);
    if (!op || !etapa || op.etapa_id === etapaId) return;
    if (!this.podeEditar()) { App.toast('Tens o CRM em "Só ver": não podes alterar.'); this.renderAtual(); return; }
    if (etapa.tipo_id !== op.tipo_id) { App.toast('Esta etapa pertence a outro tipo de oportunidade.'); return; }
    if (etapa.categoria === 'perdida') { this.abrirModalPerda(op, etapa); return; }
    if (etapa.categoria === 'ganha') { this.abrirModalGanha(op, etapa); return; }
    // Reabrir uma ganha é livre, mas fica registado (quem e quando) e o comprovativo tem de voltar a juntar-se se ganhar outra vez.
    if (CrmLogica.categoriaDe(op, this.idx.etapa) === 'ganha' && !confirm('Reabrir esta oportunidade que estava ganha? Fica registado quem a reabriu e, se voltar a ganhar, o comprovativo tem de ser indicado de novo.')) { this.renderAtual(); return; }
    try {
      await this.gravar('oportunidades', Object.assign({}, op, { etapa_id: etapaId, data_fecho: null, motivo_perda_id: null, motivo_perda_notas: '' }));
      this.renderAtual();
    } catch (err) { this.avisoErro(err); this.renderAtual(); }
  },
  abrirModalPerda(op, etapa) {
    const motivos = CrmLogica.motivosDoTipo(this.d.motivos, op.tipo_id);
    this.abrir(`Perdida — ${op.titulo}`, `
      <p class="hint" style="margin:0 0 10px;">A oportunidade passa para "${escapeHtml(etapa.nome)}". O motivo é obrigatório (alimenta a análise de perdas).</p>
      <label><span class="rotulo-campo"><span class="obrig">*</span> Motivo da perda</span>
        <select id="crmPerdaMotivo">${this.opcoes(motivos, '', m => m.nome, 'Seleciona…')}</select></label>
      <label>Notas <textarea id="crmPerdaNotas" rows="3" placeholder="O que aconteceu? (opcional)"></textarea></label>
      <span id="crmPerdaMsg" class="calc-line" style="border:none;display:block;margin-top:6px;color:var(--vermelho);"></span>
      <button class="btn btn-primary" id="crmPerdaOk" style="margin-top:10px;">Marcar como perdida</button>`);
    const m = this.corpo();
    m.querySelector('#crmPerdaOk').addEventListener('click', async () => {
      const motivoId = m.querySelector('#crmPerdaMotivo').value;
      const v = CrmLogica.validarMudancaEtapa(op, etapa, motivoId, motivos.map(x => x.id));
      if (!v.ok) { m.querySelector('#crmPerdaMsg').textContent = v.erro; return; }
      try {
        await this.gravar('oportunidades', Object.assign({}, op, { etapa_id: etapa.id, motivo_perda_id: motivoId, motivo_perda_notas: m.querySelector('#crmPerdaNotas').value.trim(), data_fecho: this.hoje() }));
        App.fecharModal(); this.renderAtual();
      } catch (err) { this.avisoErro(err); }
    });
  },
  abrirModalGanha(op, etapa) {
    const vigente = CrmLogica.propostaVigente(this.d.propostas, op.id);
    const vProp = vigente ? this.valorProposta(vigente) : 0;
    const valor = vProp || op.valor_estimado;
    const podeProjeto = this.souAdmin() && !op.projeto_id;
    this.abrir(`Ganha — ${op.titulo}`, `
      <p class="hint" style="margin:0 0 10px;">A oportunidade passa para "${escapeHtml(etapa.nome)}".${vigente ? ` Proposta ${escapeHtml(vigente.referencia_giaf || 'v' + vigente.versao)} (${vProp ? this.euro(vProp) : 'sem orçamento'}).` : ''}</p>
      <label>Valor final (€) <input type="number" id="crmGanhaValor" min="0" step="0.01" value="${Number(valor) || 0}"></label>
      ${this.htmlProvaGanho(op, true)}
      ${podeProjeto
        ? `<label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;margin-top:8px;"><input type="checkbox" id="crmGanhaProjeto" checked> Criar já o projeto a partir desta oportunidade</label>`
        : `<p class="hint">${op.projeto_id ? 'Esta oportunidade já tem um projeto associado.' : 'O projeto é criado pelo Administrador (botão "Criar projeto" na oportunidade).'}</p>`}
      <span id="crmGanhaMsg" class="calc-line" style="border:none;display:block;margin-top:6px;color:var(--vermelho);"></span>
      <button class="btn btn-primary" id="crmGanhaOk" style="margin-top:10px;">Marcar como ganha</button>`, true);
    const m = this.corpo();
    const lerProva = this.ligarProvaGanho(m, op);
    m.querySelector('#crmGanhaOk').addEventListener('click', async () => {
      const prova = lerProva();
      if (prova.erro) { m.querySelector('#crmGanhaMsg').textContent = prova.erro; return; }
      const criar = !!(m.querySelector('#crmGanhaProjeto') && m.querySelector('#crmGanhaProjeto').checked);
      const b = m.querySelector('#crmGanhaOk');
      b.disabled = true;
      try {
        const gravada = await this.gravar('oportunidades', Object.assign({}, op, {
          etapa_id: etapa.id, motivo_perda_id: null, motivo_perda_notas: '', data_fecho: this.hoje(),
          valor_estimado: Number(m.querySelector('#crmGanhaValor').value) || 0
        }, prova.campos));
        App.fecharModal(); this.renderAtual();
        if (prova.campos.ganho_prova_tipo === 'excecao') App.toast('Ganha sem documento: fica registado em teu nome. Junta o comprovativo assim que o tiveres.');
        if (criar) this.criarProjetoDaOportunidade(gravada.id);
      } catch (err) { b.disabled = false; this.avisoErro(err); }
    });
  },

  // ---------- Comprovativo do ganho ----------
  // Bloco de escolha do comprovativo, usado ao marcar como ganha e ao juntar o documento depois. A regra está na base de dados
  // (supabase/crm_ganho_comprovativo.sql); CrmLogica.validarProvaGanho é o mesmo critério. comExcecao = oferece "Sem documento".
  htmlProvaGanho(op, comExcecao) {
    const proj = op.projeto_id && App.state.projetos[op.projeto_id];
    const faturas = CrmLogica.faturasEmitidas(proj);
    const tipos = Object.entries(CrmLogica.PROVAS_GANHO).filter(([k]) => comExcecao || k !== 'excecao');
    const dica = { adjudicacao: 'carta ou email de adjudicação do cliente', contrato: 'contrato assinado', fatura: 'fatura emitida ao cliente', excecao: 'só se não houver nada disto — fica registado' };
    return `<fieldset class="crm-prova" style="border:1px solid var(--cinza-300);border-radius:8px;margin:10px 0 0;padding:8px 12px;">
      <legend><span class="rotulo-campo"><span class="obrig">*</span> Comprovativo do ganho</span></legend>
      <p class="hint" style="margin:0 0 6px;">Só se passa a Ganha com adjudicação, contrato ou fatura emitida.</p>
      ${tipos.map(([k, v]) => `<label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;"><input type="radio" name="provaTipo" value="${k}"> <b>${escapeHtml(v)}</b> <span class="hint">— ${escapeHtml(dica[k])}</span></label>`).join('')}
      <div data-prova-bloco="doc" style="display:none;margin-top:6px;">
        <label>Ligação para o documento (SharePoint, pasta partilhada…) <input type="text" id="provaLink" placeholder="https://…"></label>
        <label>Data do documento <input type="date" id="provaDataDoc" value="${escapeAttr(this.hoje())}"></label>
      </div>
      <div data-prova-bloco="fatura" style="display:none;margin-top:6px;">
        ${faturas.length ? `<label>Faturas emitidas do projeto <select id="provaFaturaSel">${faturas.map((f, i) => `<option value="${i}">${escapeHtml(f.ref)}${f.data ? ' · ' + this.data(f.data) : ''} · ${this.euro(f.valor)}</option>`).join('')}<option value="">Outra fatura…</option></select></label>` : (op.projeto_id ? '<p class="hint" style="margin:0 0 4px;">O projeto ligado ainda não tem faturas emitidas registadas.</p>' : '')}
        <label>Nº da fatura <input type="text" id="provaFaturaRef" placeholder="Ex.: FT 2026/123" value="${escapeAttr(faturas[0] ? faturas[0].ref : '')}"></label>
        <label>Data de emissão <input type="date" id="provaDataFat" value="${escapeAttr(faturas[0] && faturas[0].data ? faturas[0].data : this.hoje())}"></label>
      </div>
      <div data-prova-bloco="excecao" style="display:none;margin-top:6px;">
        <p class="hint" style="margin:0 0 6px;color:var(--vermelho);"><b>⚠ Exceção.</b> A oportunidade fica ganha sem comprovativo, com o teu nome e a data registados, e aparece no painel "Ganhas sem comprovativo" até se juntar o documento.</p>
        <label><span class="rotulo-campo"><span class="obrig">*</span> Porque é que não há documento? (mín. ${CrmLogica.EXCECAO_MOTIVO_MIN} caracteres)</span> <textarea id="provaMotivo" rows="3" placeholder="Ex.: Cliente confirmou por email a 05/12; contrato assinado a chegar na próxima semana."></textarea></label>
        <label>Para confirmar, escreve o título da oportunidade: <b>${escapeHtml(op.titulo)}</b> <input type="text" id="provaConfirmaTitulo" autocomplete="off"></label>
        <label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" id="provaAssumo"> Assumo a responsabilidade de a passar a Ganha sem comprovativo.</label>
      </div>
    </fieldset>`;
  },
  // Liga o bloco acima dentro de "raiz". Devolve uma função que lê e valida: { erro } ou { campos } (colunas a gravar).
  ligarProvaGanho(raiz, op) {
    const q = s => raiz.querySelector(s);
    const tipoAtual = () => { const r = raiz.querySelector('input[name="provaTipo"]:checked'); return r ? r.value : ''; };
    const mostrar = () => {
      const t = tipoAtual();
      raiz.querySelectorAll('[data-prova-bloco]').forEach(b => { b.style.display = (b.dataset.provaBloco === 'doc' && (t === 'adjudicacao' || t === 'contrato')) || b.dataset.provaBloco === t ? '' : 'none'; });
    };
    raiz.querySelectorAll('input[name="provaTipo"]').forEach(r => r.addEventListener('change', mostrar));
    const sel = q('#provaFaturaSel');
    if (sel) {
      const faturas = CrmLogica.faturasEmitidas(op.projeto_id && App.state.projetos[op.projeto_id]);
      sel.addEventListener('change', () => {
        const f = faturas[Number(sel.value)];
        q('#provaFaturaRef').value = f ? f.ref : '';
        q('#provaDataFat').value = f && f.data ? f.data : this.hoje();
        if (!f) q('#provaFaturaRef').focus();
      });
    }
    return () => {
      const tipo = tipoAtual();
      if (!tipo) return { erro: 'Escolhe o comprovativo do ganho (ou a exceção, com o motivo).' };
      const v = CrmLogica.validarProvaGanho({
        tipo,
        ref: tipo === 'fatura' ? (q('#provaFaturaRef') || {}).value : (q('#provaLink') || {}).value,
        data: tipo === 'fatura' ? (q('#provaDataFat') || {}).value : (q('#provaDataDoc') || {}).value,
        motivo: (q('#provaMotivo') || {}).value
      });
      if (!v.ok) return { erro: v.erro };
      if (tipo === 'excecao' && !CrmLogica.confirmacaoExcecaoOk(op.titulo, (q('#provaConfirmaTitulo') || {}).value, (q('#provaAssumo') || {}).checked)) {
        return { erro: 'Para confirmar a exceção, escreve o título da oportunidade tal como está e marca que assumes a responsabilidade.' };
      }
      return { campos: v.campos };
    };
  },
  // Juntar (ou corrigir) o comprovativo de uma oportunidade que já está ganha. Janela por cima da ficha, sem exceção.
  abrirModalProva(opId) {
    const op = this.idx.op.get(opId);
    if (!op) return;
    const m = this.abrirPorCima('Comprovativo do ganho', `<p class="hint" style="margin:0 0 6px;"><b>${escapeHtml(op.titulo)}</b></p>${this.htmlProvaGanho(op, false)}
      <span id="crmProvaMsg" class="calc-line" style="border:none;display:block;margin-top:6px;color:var(--vermelho);"></span>
      <button class="btn btn-primary" id="crmProvaOk" style="margin-top:10px;">Guardar comprovativo</button>`);
    const lerProva = this.ligarProvaGanho(m, op);
    m.querySelector('#crmProvaOk').addEventListener('click', async () => {
      const prova = lerProva();
      if (prova.erro) { m.querySelector('#crmProvaMsg').textContent = prova.erro; return; }
      const b = m.querySelector('#crmProvaOk');
      b.disabled = true;
      try {
        await this.gravar('oportunidades', Object.assign({}, this.idx.op.get(opId), prova.campos));
        this.fecharPorCima(); this.renderAtual();
        if (this.corpo().querySelector('#opSecoes')) this.renderSecoesOp(opId);
        App.toast('Comprovativo guardado.');
      } catch (err) { b.disabled = false; this.avisoErro(err); }
    });
  },
  // Ficha da oportunidade ganha: o comprovativo, quem a passou a ganha e o histórico.
  secProvaGanho(raiz, opId) {
    const op = this.idx.op.get(opId);
    if (!op) return;
    const estado = CrmLogica.estadoProvaGanho(op, this.idx.etapa);
    const quando = iso => iso ? new Date(iso).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }) : '';
    const ligacao = ref => /^https?:\/\//i.test(ref) ? `<a href="${escapeAttr(ref)}" target="_blank" rel="noopener">${escapeHtml(ref.length > 60 ? ref.slice(0, 57) + '…' : ref)}</a>` : escapeHtml(ref);
    const quem = op.ganho_por_nome ? `<p class="hint" style="margin:4px 0;">Passada a Ganha por <b>${escapeHtml(op.ganho_por_nome)}</b>${op.ganho_em ? ' em ' + quando(op.ganho_em) : ''}.</p>` : '';
    const botao = rotulo => `<button type="button" class="btn btn-sm" data-sec-acao="prova">${rotulo}</button>`;
    let corpo;
    if (estado === 'ok') {
      corpo = `<div class="crm-item"><b>✔ ${escapeHtml(CrmLogica.PROVAS_GANHO[op.ganho_prova_tipo])}</b> · ${ligacao(op.ganho_prova_ref || '')}${op.ganho_prova_data ? ' · ' + this.data(op.ganho_prova_data) : ''}</div>
        ${quem}${op.ganho_prova_por_nome && op.ganho_prova_por_nome !== op.ganho_por_nome ? `<p class="hint" style="margin:4px 0;">Comprovativo registado por ${escapeHtml(op.ganho_prova_por_nome)}${op.ganho_prova_em ? ' em ' + quando(op.ganho_prova_em) : ''}.</p>` : ''}
        ${op.ganho_excecao_motivo ? `<p class="hint" style="margin:4px 0;">Tinha sido passada por exceção: «${escapeHtml(op.ganho_excecao_motivo)}»</p>` : ''}${botao('Alterar comprovativo')}`;
    } else if (estado === 'excecao') {
      corpo = `<div class="crm-item" style="border-left:3px solid var(--vermelho);padding-left:8px;"><b style="color:var(--vermelho);">⚠ Ganha sem comprovativo</b> (exceção)<br><span class="hint">Motivo: «${escapeHtml(op.ganho_excecao_motivo || '')}»</span></div>
        ${quem}${botao('Juntar comprovativo')}`;
    } else {
      corpo = `<p class="hint" style="margin:0 0 4px;">Ganha antes de existir esta regra: não tem comprovativo registado.</p>${botao('Juntar comprovativo')}`;
    }
    raiz.innerHTML = `${corpo}<details style="margin-top:8px;"><summary class="hint" style="cursor:pointer;">Histórico</summary><div data-prova-hist><p class="hint">A carregar…</p></div></details>`;
    this.ligarAcoes(raiz, { prova: () => this.abrirModalProva(opId) });
    const det = raiz.querySelector('details');
    det.addEventListener('toggle', async () => {
      if (!det.open || det._carregado) return;
      det._carregado = true;
      const alvo = det.querySelector('[data-prova-hist]');
      const nomes = { ganha: 'Passada a Ganha', prova_juntada: 'Comprovativo juntado', prova_alterada: 'Comprovativo alterado', reaberta: 'Reaberta' };
      try {
        const { data, error } = await supabaseClient.from('crm_ganho_log').select('*').eq('oportunidade_id', opId).order('em', { ascending: true });
        if (error) throw error;
        alvo.innerHTML = data.length ? `<ul style="margin:4px 0 0;padding-left:18px;">${data.map(e => `<li><span class="hint">${escapeHtml(quando(e.em))}</span> · <b>${escapeHtml(nomes[e.evento] || e.evento)}</b> por ${escapeHtml(e.por_nome)}${e.prova_tipo ? ' — ' + escapeHtml(CrmLogica.PROVAS_GANHO[e.prova_tipo] || e.prova_tipo) : ''}${e.prova_ref ? ' (' + escapeHtml(e.prova_ref) + ')' : ''}${e.motivo ? ' — «' + escapeHtml(e.motivo) + '»' : ''}</li>`).join('')}</ul>` : '<p class="hint">Sem registos (esta oportunidade foi ganha antes da regra).</p>';
      } catch (err) { det._carregado = false; alvo.innerHTML = `<p class="hint">Não consegui ler o histórico: ${escapeHtml(this.msgErro(err))}</p>`; }
    });
  },

  // ---------- Criar projeto a partir de uma oportunidade ganha ----------
  // Usa o mesmo ecrã "Novo Projeto" da app (só o Administrador cria projetos), já preenchido. A
  // ligação oportunidade → projeto grava-se só depois de o projeto existir na base de dados.
  async criarProjetoDaOportunidade(opId) {
    const op = this.idx.op.get(opId);
    if (!op || !this.souAdmin()) return;
    const conta = this.idx.conta.get(op.conta_id);
    const vigente = CrmLogica.propostaVigente(this.d.propostas, op.id);
    // Com um orçamento validado, o projeto nasce com o seu valor e horas e guarda uma cópia (rubricas) para a faturação.
    let base = null;
    const validado = typeof Orc !== 'undefined' ? Orc.validadoDaOportunidade(op.id) : null;
    if (validado) { try { base = await Orc.carregarBase(validado.id); } catch (err) { this.avisoErro(err); } }
    App.criarProjeto({
      nome: op.titulo,
      cliente: conta ? conta.nome : '',
      contaId: conta ? conta.id : null,
      descricao: op.descricao || '',
      valorVendido: base ? base.total : ((vigente && this.valorProposta(vigente)) || op.valor_estimado || 0),
      horasVendidas: base ? base.horas : ((vigente && vigente.horas_estimadas) || 0),
      refGiaf: this.refGiafDaOp(op) || (vigente ? vigente.referencia_giaf : ''),
      previsao: this.previsaoParaProjeto(op),
      // Tipo do projeto: o do tipo da oportunidade (I&D / Serviços), para a Previsão.
      tipoProjeto: PrevisaoLogica.tipoDeProjeto({ tipoCrmNome: (this.idx.tipo.get(op.tipo_id) || {}).nome }).codigo,
      gestorRecursoId: op.responsavel_id || null,
      onCriado: async (projeto) => {
        try {
          if (base) { projeto.orcamentoBase = base; App.persist(); }
          // O link da proposta chega ao projeto pela base de dados (gatilho de supabase/projeto_proposta.sql); aqui só se mostra já.
          if (vigente && String(vigente.caminho_documento || '').trim() && !projeto.propostaLink) { projeto.propostaLink = String(vigente.caminho_documento).trim(); App.renderInfoProjeto(); }
          // O projeto grava-se em segundo plano; a chave estrangeira só aceita a ligação depois.
          if (App._filaSincronizacao) await App._filaSincronizacao;
          await this.gravar('oportunidades', Object.assign({}, this.idx.op.get(opId), { projeto_id: projeto.id }));
          this.renderAtual();
          App.toast('Projeto criado e ligado à oportunidade.');
        } catch (err) { this.avisoErro(err); }
      }
    });
  },
  // O que a oportunidade já sabe sobre a execução, para o projeto que dela nasce: início/fim (do início previsto e duração, ou
  // dos defeitos do tipo), área e plano de faturação. null se não houver nada que copiar (SQL por correr, ou sem datas).
  previsaoParaProjeto(op) {
    if (this.temPrevisao === false) return null;
    const def = this.defeitosDoTipo(op.tipo_id);
    const ini = PrevisaoLogica.inicioDaOportunidade({ inicioPrevisto: op.inicio_previsto, dataFecho: op.data_prevista_fecho, aposFecho: def.apos, hojeISO: this.hoje() });
    const duracao = op.duracao_meses || def.duracao;
    return { inicioMes: ini.mes, duracao, definido: !!op.duracao_meses && ini.origem !== 'sem-fecho', equipaId: op.equipa_id || null, plano: this.planoFaturasDaOp(op.id) };
  },
  nomeProjetoDaOp(op) {
    const p = op.projeto_id && App.state.projetos[op.projeto_id];
    return p ? App.rotuloProjetoCompleto(p) : null;
  },

  // ---------- Previsão na oportunidade (início, duração, área e plano de faturação) ----------
  // Alimentam Financeiro → Previsão. Precisam de supabase/previsao_oportunidades.sql (temPrevisao). Sem início/duração, a Previsão
  // usa os defeitos do tipo (prev_inicio_apos_fecho_meses / prev_duracao_meses; sem as colunas: 1 mês e 4 — 12 para I&D).
  TABELA_FATURAS_OP: 'crm_oportunidade_faturas',
  defeitosDoTipo(tipoId) {
    const t = this.idx.tipo.get(tipoId) || {};
    const ehId = /i\s*&\s*d|investiga/i.test(t.nome || '');
    return {
      apos: t.prev_inicio_apos_fecho_meses === undefined || t.prev_inicio_apos_fecho_meses === null ? 1 : Number(t.prev_inicio_apos_fecho_meses),
      duracao: t.prev_duracao_meses === undefined || t.prev_duracao_meses === null ? (ehId ? 12 : 4) : Number(t.prev_duracao_meses),
      atrasoFat: t.prev_fat_atraso_meses === undefined || t.prev_fat_atraso_meses === null ? 1 : Number(t.prev_fat_atraso_meses)
    };
  },
  // Valores por defeito da previsão, por tipo (Configurações → Funil CRM): quando a oportunidade não tem início/duração/plano.
  htmlDefeitosPrevisao(t) {
    if (!('prev_duracao_meses' in t)) return '<p class="hint" style="margin:4px 0;">Previsão (defeitos por tipo): corre primeiro <b>supabase/previsao_oportunidades.sql</b> no Supabase.</p>';
    const temAtraso = 'prev_fat_atraso_meses' in t;
    const campo = (rot, c, min, max, valor, dis, dica) => `<label class="zoom-label" title="${escapeAttr(dica)}">${rot} <input type="number" min="${min}" max="${max}" step="1" style="width:64px" data-funil="tipos" data-id="${escapeAttr(t.id)}" data-campo="${c}" value="${valor}"${dis ? ' disabled' : ''}></label>`;
    return `<div class="crm-funil-prev"><b>Previsão (por defeito):</b>
      ${campo('começa', 'prev_inicio_apos_fecho_meses', 0, 24, Number(t.prev_inicio_apos_fecho_meses) || 0, false, 'Meses depois da data prevista de fecho em que o trabalho começa, se a oportunidade não tiver início previsto.')} meses depois do fecho ·
      ${campo('dura', 'prev_duracao_meses', 1, 120, Number(t.prev_duracao_meses) || 4, false, 'Duração do trabalho em meses, se a oportunidade não tiver duração.')} meses ·
      ${campo('fatura com', 'prev_fat_atraso_meses', 0, 24, temAtraso ? Number(t.prev_fat_atraso_meses) || 0 : 1, !temAtraso, temAtraso ? 'Sem plano de faturação, a faturação acompanha o trabalho com este atraso.' : 'Corre supabase/previsao_fase_c.sql.')} mês(es) de atraso (sem plano de faturação)
      ${temAtraso ? '' : '<span class="hint">— corre supabase/previsao_fase_c.sql para editar o atraso.</span>'}</div>`;
  },
  // Plano de faturação da oportunidade, já com a data de cada fatura — a escrita à mão ou a calculada pelo marco (ver
  // PrevisaoLogica.dataDoMarco): [{ marco, execPct, pct, dataFixa, data, mes }].
  planoFaturasDaOp(opId) {
    const op = this.idx.op.get(opId);
    const linhas = (this.d.oportunidadeFaturas || []).filter(f => f.oportunidade_id === opId)
      .map(f => ({ marco: f.marco || null, execPct: f.execucao_pct === null || f.execucao_pct === undefined ? null : Number(f.execucao_pct), mes: String(f.mes).slice(0, 7), pct: Number(f.percentagem) || 0, dataFixa: f.data_faturacao ? String(f.data_faturacao).slice(0, 10) : null }));
    return PrevisaoLogica.resolverPlano(linhas, this.contextoPlano(op));
  },
  // O que os marcos precisam da oportunidade: data de fecho (adjudicação), início e duração (execução e final). Os valores podem vir do
  // formulário aberto (ainda por guardar) em vez da oportunidade gravada.
  contextoPlano(op, formulario) {
    op = op || {};
    const f = formulario || {};
    const def = this.defeitosDoTipo(f.tipoId || op.tipo_id);
    const fechoISO = f.fecho !== undefined ? f.fecho : (op.data_prevista_fecho || '');
    const ini = PrevisaoLogica.inicioDaOportunidade({ inicioPrevisto: f.inicio !== undefined ? (f.inicio ? f.inicio + '-01' : null) : op.inicio_previsto, dataFecho: fechoISO || null, aposFecho: def.apos, hojeISO: this.hoje() });
    return { fechoISO, inicioMes: ini.mes, duracao: (f.duracao !== undefined ? Number(f.duracao) : op.duracao_meses) || def.duracao };
  },
  // O projeto de uma oportunidade GANHA que já tem projeto na app (é então o projeto que conta na Previsão, não a oportunidade), ou null.
  projetoDaOpGanha(o) {
    const p = o && o.id && o.projeto_id ? App.state.projetos[o.projeto_id] : null;
    return p && CrmLogica.categoriaDe(o, this.idx.etapa) === 'ganha' ? p : null;
  },
  // No lugar do editor de início/duração/área/plano: de onde vem a previsão de uma oportunidade ganha com projeto — o plano de faturação
  // é o do PROJETO (é lá que se edita), por isso mostra-se aqui o resumo desse plano em vez de "sem plano".
  htmlPrevisaoDoProjeto(p) {
    const faturas = (p.faturas || []).slice().sort((a, b) => String(a.dataPrevista || '9999').localeCompare(String(b.dataPrevista || '9999')));
    const veValores = App.estouEnvolvidoEm(p.id);   // os valores do projeto só para quem já os vê na app
    let bloco;
    if (!veValores) bloco = '<p class="hint" style="margin:0 0 6px;">O plano de faturação é o do projeto (os valores não estão disponíveis com o teu perfil).</p>';
    else if (!faturas.length) bloco = '<p class="hint" style="margin:0 0 6px;">O projeto ainda não tem faturas planeadas — define-as em Faturação.</p>';
    else {
      const valor = f => App.valorFatura(f, p);
      const emitidas = faturas.filter(f => f.emitida), porEmitir = faturas.filter(f => !f.emitida);
      const soma = l => l.reduce((t, f) => t + valor(f), 0);
      bloco = `<p style="margin:0 0 6px;"><b>${faturas.length} fatura${faturas.length === 1 ? '' : 's'}</b> no plano do projeto: <b>${emitidas.length}</b> emitida${emitidas.length === 1 ? '' : 's'} (${this.euro(soma(emitidas))}) e <b>${porEmitir.length}</b> por emitir (${this.euro(soma(porEmitir))}).</p>
        <table class="crm-plano"><thead><tr><th>Data prevista</th><th>Valor</th><th>Estado</th></tr></thead><tbody>${faturas.map(f =>
          `<tr><td>${f.dataPrevista ? this.data(f.dataPrevista) : 'sem data'}</td><td>${f.tipo === 'percentagem' ? Math.round(parseFloat(f.percentagem) || 0) + '% · ' : ''}${this.euro(valor(f))}</td><td>${f.emitida ? 'emitida' + (f.dataEmissao ? ' em ' + this.data(f.dataEmissao) : '') : 'prevista'}</td></tr>`).join('')}</tbody></table>`;
    }
    return `<h4 class="crm-h">Previsão de execução e faturação <span class="hint" style="font-weight:400;">(vem do projeto)</span></h4>
      <p class="hint" style="margin:0 0 6px;">Esta oportunidade está ganha e já tem projeto, por isso a execução (Gantt) e o plano de faturação são os do projeto — não se preenchem aqui, e a oportunidade deixa de contar à parte em Financeiro → Previsão.</p>
      ${bloco}
      ${App.possoEditarProjeto(p.id) ? '<button type="button" class="btn btn-sm" id="opVerFaturacao">Ver o plano de faturação do projeto</button>' : ''}`;
  },
  htmlPrevisaoOp(o) {
    if (this.temPrevisao === false) return '<p class="hint" style="margin:8px 0;">Previsão de execução e faturação: corre primeiro <b>supabase/previsao_oportunidades.sql</b> no Supabase para ativar.</p>';
    const projeto = this.projetoDaOpGanha(o);
    if (projeto) return this.htmlPrevisaoDoProjeto(projeto);
    const equipas = App.state.equipas.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const def = this.defeitosDoTipo(o.tipo_id);
    return `<h4 class="crm-h">Previsão de execução e faturação <span class="hint" style="font-weight:400;">(alimenta Financeiro → Previsão)</span></h4>
      <div class="row-2">
        <label>Início previsto do trabalho <input type="month" id="opInicioPrev" value="${escapeAttr(o.inicio_previsto ? String(o.inicio_previsto).slice(0, 7) : '')}"></label>
        <label>Duração (meses) <input type="number" id="opDuracaoPrev" min="1" max="120" step="1" value="${o.duracao_meses || ''}" placeholder="por defeito: ${def.duracao}"></label>
      </div>
      <p class="hint" id="opDefeitoPrev" style="margin:0 0 6px;">Em branco, o trabalho começa ${def.apos} mês(es) depois da data prevista de fecho e dura ${def.duracao} meses.</p>
      <label>Área responsável <select id="opEquipaPrev"><option value="">Por atribuir</option>${equipas.map(e => `<option value="${escapeAttr(e.id)}"${o.equipa_id === e.id ? ' selected' : ''}>${escapeHtml(e.nome)}</option>`).join('')}</select></label>
      <div id="opPlanoFat" style="margin-top:6px;"></div>`;
  },
  // Editor do plano de faturação: cada fatura liga-se a um marco do projeto (Adjudicação, X% de execução, Final do projeto) e a data
  // calcula-se a partir do fecho, início e duração da oportunidade — mudar esses campos reajusta as datas. A data pode também ser
  // escrita à mão (fica fixa até se carregar em ↺ ou mudar o marco); "Outra data" não tem marco. Sem plano, a Previsão fatura ao
  // ritmo do trabalho, com 1 mês de atraso.
  ligarPrevisaoOp(m, o, op) {
    const ver = m.querySelector('#opVerFaturacao');
    if (ver) ver.addEventListener('click', () => { App.fecharModal(); App.irParaFaturacaoDoProjeto(o.projeto_id); });
    const raiz = m.querySelector('#opPlanoFat');
    if (!raiz || this.temPrevisao === false) return;
    const L = PrevisaoLogica;
    const inicial = this.normalizarPlano(op ? this.planoFaturasDaOp(op.id) : []);
    const plano = inicial.map(p => Object.assign({}, p));
    const valorForm = id => { const el = m.querySelector(id); return el ? el.value : ''; };
    const ctx = () => this.contextoPlano(op || {}, { tipoId: valorForm('#opTipo') || (op && op.tipo_id), fecho: valorForm('#opFecho'), inicio: valorForm('#opInicioPrev'), duracao: valorForm('#opDuracaoPrev') });
    const dataISO = p => { try { return L.dataDoMarco(p, ctx()) || ''; } catch (e) { return ''; } };
    const editaData = this.temDataFatura !== false;   // sem a coluna (SQL por correr) as datas só se mostram
    const celulaData = (p, i) => {
      if (!editaData) return `<span data-pf-data="${i}">${escapeHtml(dataISO(p) ? this.data(dataISO(p)) : '—')}</span>`;
      return `<input type="date" data-pf="data" data-pf-data="${i}" data-i="${i}" value="${escapeAttr(dataISO(p))}" aria-label="Data de faturação" title="Data de faturação — podes escrever outra">
        <button type="button" class="btn btn-sm" data-pf-auto="${i}" title="Voltar à data calculada pelo marco"${p.marco && p.dataFixa ? '' : ' style="display:none;"'}>↺</button>`;
    };
    const somaPct = () => plano.reduce((s, p) => s + (Number(p.pct) || 0), 0);
    const atualizarNota = () => {
      const s = somaPct(), nota = raiz.querySelector('#opPlanoNota');
      if (!nota) return;
      nota.textContent = !plano.length ? 'Sem plano: a faturação acompanha o trabalho, com 1 mês de atraso.' : (s === 100 ? 'Soma 100% ✓' : `A soma é ${s}% (devia dar 100%).`);
      nota.style.color = s > 100 ? 'var(--vermelho)' : '';
    };
    // Só as datas calculadas acompanham o formulário; as escritas à mão ficam como estão.
    const atualizarDatas = () => raiz.querySelectorAll('[data-pf-data]').forEach(el => {
      const p = plano[Number(el.dataset.pfData)];
      if (el.tagName === 'INPUT') { if (!p.dataFixa) el.value = dataISO(p); }
      else el.textContent = dataISO(p) ? this.data(dataISO(p)) : '—';
    });
    const opcoesMarco = p => Object.keys(L.MARCOS).concat(editaData || !p.marco ? ['outra'] : []).map(k => {
      const sel = (p.marco || 'outra') === k;
      return `<option value="${k}"${sel ? ' selected' : ''}>${k === 'outra' ? 'Outra data' : (k === 'execucao' ? 'Execução (X%)' : L.MARCOS[k])}</option>`;
    }).join('');
    const desenhar = () => {
      raiz.innerHTML = `<div style="font-weight:600;margin-bottom:4px;">Plano de faturação <span class="hint" style="font-weight:400;">(opcional — cada fatura fica ligada a um marco do projeto)</span></div>
        ${plano.length ? `<table class="crm-plano"><thead><tr><th>Marco</th><th>Data de faturação</th><th>% do valor</th><th></th></tr></thead><tbody>${plano.map((p, i) =>
          `<tr><td><select data-pf="marco" data-i="${i}">${opcoesMarco(p)}</select>
            ${p.marco === 'execucao' ? ` <input type="number" data-pf="execPct" data-i="${i}" min="0" max="100" step="1" value="${Number(p.execPct) || 0}" style="width:64px" title="Percentagem de execução do projeto em que se fatura"> %` : ''}</td>
          <td class="crm-plano-data">${celulaData(p, i)}</td>
          <td><input type="number" data-pf="pct" data-i="${i}" min="0" max="100" step="1" value="${p.pct}" style="width:80px"></td>
          <td><button type="button" class="btn btn-sm" data-pf-del="${i}" title="Remover">✕</button></td></tr>`).join('')}</tbody></table>` : ''}
        <button type="button" class="btn btn-sm" id="opPlanoAdd">+ Fatura</button>
        <span class="hint" id="opPlanoNota" style="margin-left:8px;"></span>
        <p class="hint" style="margin:6px 0 0;">Adjudicação: na data prevista de fecho · X% de execução: início + X% da duração (50% de um projeto de 60 dias = dia 30) · Final: último dia do trabalho.${editaData ? ' Podes escrever outra data; ↺ volta à calculada.' : ''}</p>`;
      atualizarNota();
      raiz.querySelectorAll('[data-pf]').forEach(el => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
        const p = plano[Number(el.dataset.i)], campo = el.dataset.pf;
        if (campo === 'marco') {
          if (el.value === 'outra') {
            // Passa a "Outra data" partindo da data que estava no ecrã.
            const atual = dataISO(p) || this.hoje();
            p.marco = null; p.execPct = null; p.mes = atual.slice(0, 7); p.dataFixa = editaData ? atual : null;
          } else {
            // Ao escolher um marco, a data volta a ser a calculada.
            p.marco = el.value; p.dataFixa = null; p.execPct = el.value === 'execucao' ? (p.execPct === null || p.execPct === undefined ? 50 : p.execPct) : null;
          }
          desenhar(); return;
        }
        if (campo === 'data') {
          // Sem redesenhar: quem escreve a data não perde o cursor.
          p.dataFixa = el.value || null;
          if (!p.marco && el.value) p.mes = el.value.slice(0, 7);
          const auto = raiz.querySelector(`[data-pf-auto="${el.dataset.i}"]`);
          if (auto) auto.style.display = p.marco && p.dataFixa ? '' : 'none';
          return;
        }
        p[campo] = Number(el.value);
        atualizarDatas(); atualizarNota();
      }));
      // Uma data apagada volta, ao sair do campo, à que vale (a calculada).
      raiz.querySelectorAll('input[data-pf="data"]').forEach(el => el.addEventListener('blur', () => { if (!el.value) el.value = dataISO(plano[Number(el.dataset.i)]); }));
      raiz.querySelectorAll('[data-pf-auto]').forEach(b => b.addEventListener('click', () => { plano[Number(b.dataset.pfAuto)].dataFixa = null; desenhar(); }));
      raiz.querySelectorAll('[data-pf-del]').forEach(b => b.addEventListener('click', () => { plano.splice(Number(b.dataset.pfDel), 1); desenhar(); }));
      raiz.querySelector('#opPlanoAdd').addEventListener('click', () => {
        // Sugere o próximo marco por usar: Adjudicação, 50% de execução, Final do projeto.
        const proximo = ['adjudicacao', 'execucao', 'final'].find(k => !plano.some(p => p.marco === k)) || 'execucao';
        plano.push({ marco: proximo, execPct: proximo === 'execucao' ? 50 : null, pct: Math.max(0, 100 - somaPct()), mes: '' }); desenhar();
      });
    };
    desenhar();
    // As datas acompanham o fecho, o início, a duração e o tipo do formulário.
    ['#opFecho', '#opInicioPrev', '#opDuracaoPrev'].forEach(id => { const el = m.querySelector(id); if (el) el.addEventListener('input', atualizarDatas); });
    m._planoOp = { ler: () => plano, inicial };
    const selTipo = m.querySelector('#opTipo'), dica = m.querySelector('#opDefeitoPrev');
    if (selTipo) selTipo.addEventListener('change', () => {
      atualizarDatas();
      if (dica) { const d = this.defeitosDoTipo(selTipo.value); dica.textContent = `Em branco, o trabalho começa ${d.apos} mês(es) depois da data prevista de fecho e dura ${d.duracao} meses.`; }
    });
  },
  // Forma estável das linhas do plano (para o editor e para saber se mudou): só o que é gravado.
  normalizarPlano(linhas) {
    return linhas.map(p => ({ marco: p.marco || null, execPct: p.marco === 'execucao' ? (Number(p.execPct) || 0) : null, pct: Number(p.pct) || 0, mes: p.marco ? '' : String(p.mes || '').slice(0, 7), dataFixa: p.dataFixa || null }));
  },
  // Substitui o plano de faturação da oportunidade (apaga e volta a inserir; são poucas linhas). "mes" guarda o mês da fatura na
  // altura da gravação (a app recalcula sempre: data escrita à mão, em data_faturacao, ou o marco). op = a oportunidade já gravada.
  async gravarPlanoFaturasOp(op, plano) {
    const { error: e1 } = await supabaseClient.from(this.TABELA_FATURAS_OP).delete().eq('oportunidade_id', op.id);
    if (e1) throw e1;
    const ctx = this.contextoPlano(op);
    const linhas = plano.map(p => {
      const mes = PrevisaoLogica.dataDoMarco(p, ctx).slice(0, 7) + '-01';
      const l = { oportunidade_id: op.id, mes, percentagem: Number(p.pct) || 0 };
      if (this.temMarcos !== false) { l.marco = p.marco || null; l.execucao_pct = p.marco === 'execucao' ? (Number(p.execPct) || 0) : null; }
      if (this.temDataFatura !== false) l.data_faturacao = p.dataFixa || null;
      return l;
    });
    let novas = [];
    if (linhas.length) {
      const { data, error } = await supabaseClient.from(this.TABELA_FATURAS_OP).insert(linhas).select();
      if (error) throw error;
      novas = data || [];
    }
    this.d.oportunidadeFaturas = (this.d.oportunidadeFaturas || []).filter(f => f.oportunidade_id !== op.id).concat(novas);
  },

  // ---------- Ficha da oportunidade ----------
  // pre (só ao criar): { titulo, descricao, origem, tipo_id, call_id, aoCriar(op) } — usado ao confirmar uma empresa numa call (js/calls.js).
  abrirOportunidade(id, contaPre, pre) {
    const tipos = this.tiposAtivos();
    if (!tipos.length) { App.toast('Define primeiro os tipos de oportunidade em Configurações → Funil CRM.'); return; }
    const op = id ? this.idx.op.get(id) : null;
    if (id && !op) return;
    const filtroTipo = this.filtros.op.tipoId;
    // "o" é o rascunho do formulário (uma cópia): mexer na etapa ou na conta e fechar sem guardar não altera a oportunidade.
    const o = op ? Object.assign({}, op) : {
      id: null, conta_id: contaPre || '', contacto_id: null, tipo_id: this.idx.tipo.get(filtroTipo) ? filtroTipo : CrmLogica.tipoPorDefeito(tipos).id,
      etapa_id: '', titulo: '', descricao: '', valor_estimado: 0, data_prevista_fecho: null,
      responsavel_id: this.meuRecursoId(), origem: '', referencia_giaf: '', motivo_perda_id: null, motivo_perda_notas: '', projeto_id: null
    };
    if (!op && pre) ['titulo', 'descricao', 'origem', 'call_id'].forEach(k => { if (pre[k]) o[k] = pre[k]; });
    if (!op && pre && pre.tipo_id && this.idx.tipo.get(pre.tipo_id)) o.tipo_id = pre.tipo_id;
    if (!o.etapa_id) { const e1 = CrmLogica.etapasDoTipo(this.d.etapas, o.tipo_id)[0]; o.etapa_id = e1 ? e1.id : ''; }
    const projNome = op ? this.nomeProjetoDaOp(op) : null;
    const catAtual = op ? CrmLogica.categoriaDe(op, this.idx.etapa) : 'aberta';
    const html = `<div data-crm-campos>
      <div class="row-2">
        <label><span class="rotulo-campo"><span class="obrig">*</span> Título</span><input type="text" id="opTitulo" value="${escapeAttr(o.titulo)}" placeholder="Ex.: Projeto de eficiência energética"></label>
        <div class="crm-campo-novo">
          <label><span class="rotulo-campo"><span class="obrig">*</span> Conta</span><select id="opConta">${this.opcoes(this.contasOrdenadas(), o.conta_id, c => c.nome, 'Seleciona…')}</select></label>
          <button type="button" class="btn" id="opVerConta">Ver</button>
          <button type="button" class="btn" id="opNovaConta" title="Criar uma conta sem sair desta oportunidade">+ Nova</button>
        </div>
      </div>
      <div class="row-2">
        <div class="crm-campo-novo">
          <label>Contacto principal <select id="opContacto"></select></label>
          <button type="button" class="btn" id="opVerContacto">Ver</button>
          <button type="button" class="btn" id="opNovoContacto">+ Novo</button>
        </div>
        <label>Tipo <select id="opTipo"${op ? ' disabled title="O tipo não se altera depois de criada (cada tipo tem as suas etapas)."' : ''}>${this.opcoes(tipos, o.tipo_id, t => t.nome)}</select></label>
      </div>
      <div class="row-2">
        <label>Etapa <select id="opEtapa"></select></label>
        <label>Valor estimado (€)${op && this.valorPorOrcamento(op) !== null ? ' <span class="nota">(do orçamento)</span>' : ''} <input type="number" id="opValor" min="0" step="0.01" value="${Number(o.valor_estimado) || 0}"${op && this.valorPorOrcamento(op) !== null ? ' readonly title="Vem do orçamento da proposta — altera-se no orçamento."' : ''}></label>
      </div>
      <div id="opPerdaWrap" style="display:none;">
        <div class="row-2">
          <label><span class="rotulo-campo"><span class="obrig">*</span> Motivo da perda</span><select id="opMotivo"></select></label>
          <label>Notas da perda <input type="text" id="opMotivoNotas" value="${escapeAttr(o.motivo_perda_notas || '')}"></label>
        </div>
      </div>
      <div class="row-2">
        <label>Data prevista de fecho <input type="date" id="opFecho" value="${escapeAttr(o.data_prevista_fecho || '')}"></label>
        <label>Responsável <select id="opResp">${this.optResponsaveis(o.responsavel_id, 'Sem responsável')}</select></label>
      </div>
      <div class="row-2">
        <label>Origem <input type="text" id="opOrigem" list="opOrigens" value="${escapeAttr(o.origem || '')}" placeholder="Como surgiu?">
          <datalist id="opOrigens">${this.ORIGENS.map(x => `<option value="${escapeAttr(x)}">`).join('')}</datalist></label>
        <label>Referência GIAF (Ano/Obra) <input type="text" id="opRefGiaf" value="${escapeAttr(o.referencia_giaf || '')}" placeholder="Ex.: 2026/829"
          title="As propostas desta oportunidade herdam esta referência e acrescentam um número sequencial (2026/829-01, 2026/829-02…)"></label>
      </div>
      <label>Descrição <textarea id="opDescricao" rows="3">${escapeHtml(o.descricao || '')}</textarea></label>
      ${this.htmlPrevisaoOp(o)}
      ${projNome ? `<p class="hint" style="margin:6px 0;">🔗 Projeto associado: <b>${escapeHtml(projNome)}</b></p>` : ''}
      ${o.call_id && typeof Calls !== 'undefined' ? Calls.htmlLigacaoOp(o.call_id) : ''}
      <div class="crm-acoes-form barra-guardar">
        <span id="opMsg" class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        <button class="btn btn-primary" id="opGuardar" data-guardar>${op ? 'Guardar' : 'Criar oportunidade'}</button>
        ${op && catAtual === 'ganha' && !op.projeto_id && this.souAdmin() ? '<button class="btn" id="opCriarProjeto">Criar projeto</button>' : ''}
        ${op ? '<button class="btn btn-danger" id="opEliminar">Eliminar</button>' : ''}
      </div></div>
      ${op ? '<div id="opSecoes"></div>' : '<p class="hint">Depois de criada, podes juntar propostas, interações e follow-ups.</p>'}`;
    this.abrir(op ? `Oportunidade — ${o.titulo}` : 'Nova oportunidade', html, true, op ? { chave: 'op:' + id, rotulo: `Oportunidade — ${o.titulo}`, reabrir: () => this.abrirOportunidade(id) } : null);
    const m = this.corpo();
    const selConta = m.querySelector('#opConta'), selContacto = m.querySelector('#opContacto');
    const selTipo = m.querySelector('#opTipo'), selEtapa = m.querySelector('#opEtapa'), selMotivo = m.querySelector('#opMotivo');
    const bNovoContacto = m.querySelector('#opNovoContacto');
    const bVerConta = m.querySelector('#opVerConta'), bVerContacto = m.querySelector('#opVerContacto');
    const ligarVer = () => {
      bVerConta.disabled = !selConta.value;
      bVerConta.title = selConta.value ? 'Ver os detalhes da conta, sem sair desta oportunidade' : 'Escolhe primeiro a conta';
      bVerContacto.disabled = !selContacto.value;
      bVerContacto.title = selContacto.value ? 'Ver os detalhes do contacto, sem sair desta oportunidade' : 'Escolhe primeiro o contacto';
    };
    const preencherContactos = escolhido => {
      const lista = this.d.contactos.filter(c => c.conta_id === selConta.value).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
      selContacto.innerHTML = this.opcoes(lista, escolhido, c => c.nome + (c.cargo ? ' — ' + c.cargo : ''),
        !selConta.value ? 'Escolhe primeiro a conta' : (lista.length ? 'Sem contacto principal' : 'Esta conta não tem contactos'));
      bNovoContacto.disabled = !selConta.value;
      bNovoContacto.title = selConta.value ? 'Criar um contacto nesta conta, sem sair desta oportunidade' : 'Escolhe primeiro a conta';
      ligarVer();
    };
    const preencherEtapas = () => {
      const etapas = CrmLogica.etapasDoTipo(this.d.etapas, selTipo.value);
      // Uma etapa desativada onde a oportunidade ainda está continua a aparecer, para não a perder.
      const atual = this.idx.etapa.get(o.etapa_id);
      const lista = atual && atual.tipo_id === selTipo.value && !etapas.some(e => e.id === atual.id) ? etapas.concat([atual]) : etapas;
      const sel = lista.some(e => e.id === o.etapa_id) ? o.etapa_id : (lista[0] ? lista[0].id : '');
      selEtapa.innerHTML = this.opcoes(lista, sel, e => `${e.nome}${e.categoria === 'aberta' ? ' (' + Math.round(e.probabilidade) + '%)' : ''}`);
      const motivos = CrmLogica.motivosDoTipo(this.d.motivos, selTipo.value);
      selMotivo.innerHTML = this.opcoes(motivos, o.motivo_perda_id, mo => mo.nome, 'Seleciona…');
      mostrarPerda();
    };
    const mostrarPerda = () => {
      const e = this.idx.etapa.get(selEtapa.value);
      m.querySelector('#opPerdaWrap').style.display = e && e.categoria === 'perdida' ? '' : 'none';
    };
    selConta.addEventListener('change', () => preencherContactos(null));
    selTipo.addEventListener('change', () => { o.etapa_id = ''; o.motivo_perda_id = null; preencherEtapas(); });
    selEtapa.addEventListener('change', () => { o.etapa_id = selEtapa.value; mostrarPerda(); });
    preencherContactos(o.contacto_id);
    preencherEtapas();
    // Ver (e, daí, alterar) a conta ou o contacto numa janela por cima; no fim as listas atualizam-se sem perder a escolha.
    const atualizarListas = () => {
      const contacto = selContacto.value;
      selConta.innerHTML = this.opcoes(this.contasOrdenadas(), selConta.value, c => c.nome, 'Seleciona…');
      preencherContactos(contacto);
    };
    selContacto.addEventListener('change', ligarVer);
    bVerConta.addEventListener('click', () => this.verContaPorCima(selConta.value, atualizarListas));
    bVerContacto.addEventListener('click', () => this.verContactoPorCima(selContacto.value, atualizarListas));
    // Criar a conta ou o contacto numa janela por cima: o resto do formulário fica como está e só se escolhe o que se criou.
    // (O foco no campo depois de o mudar dá o valor novo a conhecer à guarda contra preenchimento automático.)
    m.querySelector('#opNovaConta').addEventListener('click', () => this.criarContaPorCima(conta => {
      selConta.innerHTML = this.opcoes(this.contasOrdenadas(), conta.id, c => c.nome, 'Seleciona…');
      preencherContactos(null);
      App._modalSujo = true;
      selConta.focus();
    }));
    bNovoContacto.addEventListener('click', () => this.criarContactoPorCima(selConta.value, contacto => {
      preencherContactos(contacto.id);
      App._modalSujo = true;
      selContacto.focus();
    }));

    this.ligarPrevisaoOp(m, o, op);
    m.querySelector('#opGuardar').addEventListener('click', () => this.guardarOportunidadeDoForm(op, m, op ? null : pre));
    const bProj = m.querySelector('#opCriarProjeto');
    if (bProj) bProj.addEventListener('click', () => { App.fecharModal(); this.criarProjetoDaOportunidade(op.id); });
    const bDel = m.querySelector('#opEliminar');
    if (bDel) bDel.addEventListener('click', async () => {
      if (!confirm('Eliminar esta oportunidade e as suas propostas, interações e follow-ups? Não se pode desfazer.')) return;
      try { await this.apagar('oportunidades', op.id); App.fecharModal(); this.renderAtual(); } catch (err) { this.avisoErro(err); }
    });
    if (op) this.renderSecoesOp(op.id);
  },
  async guardarOportunidadeDoForm(op, m, pre) {
    const msg = m.querySelector('#opMsg');
    const titulo = m.querySelector('#opTitulo').value.trim();
    const contaId = m.querySelector('#opConta').value;
    const tipoId = m.querySelector('#opTipo').value;
    const etapaId = m.querySelector('#opEtapa').value;
    if (!titulo) { msg.textContent = 'O título é obrigatório.'; return; }
    if (!contaId) { msg.textContent = 'Escolhe a conta.'; return; }
    const etapa = this.idx.etapa.get(etapaId);
    if (!etapa) { msg.textContent = 'Escolhe a etapa.'; return; }
    // Passar a Ganha pede o comprovativo (janela própria, como no quadro): grava-se tudo o resto com a etapa que tinha e a janela abre a seguir.
    const eraGanha = !!op && CrmLogica.categoriaDe(op, this.idx.etapa) === 'ganha';
    const vaiGanhar = etapa.categoria === 'ganha' && !eraGanha;
    let etapaGravar = etapa;
    if (vaiGanhar) {
      etapaGravar = op ? this.idx.etapa.get(op.etapa_id) : CrmLogica.etapasDoTipo(this.d.etapas, tipoId).find(e => e.categoria === 'aberta');
      if (!etapaGravar) { msg.textContent = 'Cria a oportunidade numa etapa em curso e passa-a a Ganha depois.'; return; }
    }
    if (eraGanha && etapa.categoria !== 'ganha' && !confirm('Reabrir esta oportunidade que estava ganha? Fica registado quem a reabriu e, se voltar a ganhar, o comprovativo tem de ser indicado de novo.')) return;
    const motivoId = m.querySelector('#opMotivo').value || null;
    const refTexto = m.querySelector('#opRefGiaf').value.trim();
    const refGiaf = refTexto ? CrmLogica.baseRefProposta(refTexto) : '';
    if (refTexto && !refGiaf) { msg.textContent = 'A referência GIAF tem o formato AAAA/NNN (ex.: 2026/829).'; return; }
    const base = op || { id: null, call_id: (pre && pre.call_id) || null };
    const novo = Object.assign({}, base, {
      conta_id: contaId, contacto_id: m.querySelector('#opContacto').value || null, tipo_id: tipoId, etapa_id: etapaGravar.id, titulo,
      descricao: m.querySelector('#opDescricao').value.trim(), valor_estimado: Number(m.querySelector('#opValor').value) || 0,
      data_prevista_fecho: m.querySelector('#opFecho').value || null, responsavel_id: m.querySelector('#opResp').value || null,
      origem: m.querySelector('#opOrigem').value.trim(), referencia_giaf: refGiaf,
      motivo_perda_id: etapaGravar.categoria === 'perdida' ? motivoId : null,
      motivo_perda_notas: etapaGravar.categoria === 'perdida' ? m.querySelector('#opMotivoNotas').value.trim() : ''
    });
    // Previsão (início, duração, área) e plano de faturação — só se o SQL já foi corrido.
    let planoNovo = null;
    if (this.temPrevisao !== false && m.querySelector('#opInicioPrev')) {
      const ini = m.querySelector('#opInicioPrev').value, dur = m.querySelector('#opDuracaoPrev').value;
      novo.inicio_previsto = ini ? ini + '-01' : null;
      novo.duracao_meses = dur ? Math.max(1, Math.min(120, Math.round(Number(dur)))) : null;
      novo.equipa_id = m.querySelector('#opEquipaPrev').value || null;
      if (m._planoOp) {
        planoNovo = this.normalizarPlano(m._planoOp.ler().filter(p => p.marco || p.mes));
        const soma = planoNovo.reduce((s, p) => s + (Number(p.pct) || 0), 0);
        if (soma > 100.0001) { msg.textContent = `O plano de faturação soma ${soma}% — não pode passar de 100%.`; return; }
        if (planoNovo.some(p => p.marco === 'execucao' && !(p.execPct >= 0 && p.execPct <= 100))) { msg.textContent = 'No plano de faturação, a % de execução tem de estar entre 0 e 100.'; return; }
        // Um ano escrito a meio ("0026") passa pelo campo de data: só se aceitam anos plausíveis.
        if (planoNovo.some(p => p.dataFixa && !/^20\d\d-\d\d-\d\d$/.test(p.dataFixa))) { msg.textContent = 'No plano de faturação há uma data de faturação inválida.'; return; }
      }
    }
    const v = CrmLogica.validarMudancaEtapa(novo, etapaGravar, novo.motivo_perda_id, CrmLogica.motivosDoTipo(this.d.motivos, tipoId, false).map(x => x.id));
    if (!v.ok) { msg.textContent = v.erro; return; }
    // data_fecho acompanha a categoria: preenchida ao fechar (se ainda não estava), limpa se reabrir.
    const eraFechada = op && CrmLogica.categoriaDe(op, this.idx.etapa) !== 'aberta';
    if (etapaGravar.categoria === 'aberta') novo.data_fecho = null;
    else if (!eraFechada || op.etapa_id !== etapaGravar.id || !op.data_fecho) novo.data_fecho = this.hoje();
    // As propostas acompanham a referência da oportunidade. Preencher é automático; trocar ou apagar uma que já existe pede confirmação.
    const acertos = op ? CrmLogica.referenciasAAcertar(this.d.propostas, op.id, refGiaf) : [];
    const mudam = acertos.filter(a => a.de);
    if (mudam.length && !confirm(`A referência das propostas acompanha a da oportunidade:\n\n${mudam.map(a => `${a.de}  →  ${a.para || '(sem referência)'}`).join('\n')}\n\nGuardar assim?`)) {
      msg.textContent = 'Nada foi gravado.';
      return;
    }
    // Para não se perder o que se escreva enquanto a gravação vai a caminho (a ficha volta a ser desenhada a seguir).
    const campos = () => Array.from(m.querySelectorAll('input[id^="op"],textarea[id^="op"],select[id^="op"]')).map(c => [c.id, c.value]);
    const enviados = new Map(campos());
    try {
      const gravada = await this.gravar('oportunidades', novo);
      if (planoNovo && JSON.stringify(planoNovo) !== JSON.stringify(m._planoOp.inicial)) await this.gravarPlanoFaturasOp(gravada, planoNovo);
      const acertadas = await this.acertarReferenciasPropostas(gravada);
      this.renderAtual();
      if (op) {
        const entretanto = campos().filter(([id, valor]) => enviados.has(id) && enviados.get(id) !== valor);
        const repor = App.guardarSitio(this.corpo());
        App.toast('Oportunidade guardada.' + (acertadas ? ` Referência atualizada em ${acertadas} proposta(s).` : ''));
        this.abrirOportunidade(gravada.id);
        entretanto.forEach(([id, valor]) => { const c = this.corpo().querySelector('#' + id); if (c) { c.value = valor; App._modalSujo = true; this.corpo().querySelector('.barra-guardar').classList.add('form-alterado'); } });
        repor();
      }
      else {
        if (pre && pre.aoCriar) { try { await pre.aoCriar(gravada); } catch (e) { console.error(e); App.toast('Oportunidade criada, mas não foi possível ligá-la à call: ' + (e.message || e)); } }
        this.abrirOportunidade(gravada.id); App.toast('Oportunidade criada.');
      }
      if (vaiGanhar) setTimeout(() => this.moverEtapa(gravada.id, etapaId), 0);   // pede o comprovativo do ganho
    } catch (err) { this.avisoErro(err); }
  },
  // Grava nas propostas de uma oportunidade a referência que dela decorre (ver CrmLogica.referenciasAAcertar). Devolve quantas mudaram.
  async acertarReferenciasPropostas(op) {
    const acertos = CrmLogica.referenciasAAcertar(this.d.propostas, op.id, op.referencia_giaf);
    for (const a of acertos) await this.gravar('propostas', Object.assign({}, a.proposta, { referencia_giaf: a.para }));
    return acertos.length;
  },

  // ============================ Formulários reutilizáveis ============================
  // Cada formulário existe em duas formas — num modal (separadores Propostas/Contactos/Follow-ups) ou
  // "inline" dentro de uma ficha (oportunidade/conta) — por isso o HTML e a ligação de eventos ficam
  // separados e trabalham sobre uma "raiz" qualquer. Os campos usam [data-f="nome_da_coluna"].
  lerCampos(raiz) {
    const o = {};
    raiz.querySelectorAll('[data-f]').forEach(c => {
      const k = c.dataset.f;
      if (c.type === 'checkbox') o[k] = c.checked;
      else if (c.type === 'number') o[k] = c.value === '' ? null : Number(c.value);
      else if (c.type === 'date') o[k] = c.value || null;
      else o[k] = c.value.trim();
    });
    return o;
  },
  botoesForm(existe, extra) {
    return `<div class="crm-acoes-form barra-guardar">
        <span data-msg class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        <button type="button" class="btn btn-primary" data-acao-form="guardar" data-guardar>Guardar</button>
        <button type="button" class="btn" data-acao-form="cancelar">Cancelar</button>
        ${extra || ''}
        ${existe ? '<button type="button" class="btn btn-danger" data-acao-form="eliminar">Eliminar</button>' : ''}
      </div>`;
  },
  // Liga guardar/cancelar/eliminar de um formulário. "guardar" devolve a linha a gravar (ou uma
  // string de erro); depois de gravar chama aoFim(linhaGravada).
  ligarForm(raiz, { chave, existente, montar, aoFim, aoCancelar, confirmarEliminar }) {
    const msg = raiz.querySelector('[data-msg]');
    const botao = n => raiz.querySelector(`[data-acao-form="${n}"]`);
    const bGuardar = botao('guardar');
    bGuardar.addEventListener('click', async () => {
      const r = montar(this.lerCampos(raiz));
      if (typeof r === 'string') { msg.textContent = r; return; }
      bGuardar.disabled = true;   // um duplo clique não grava duas vezes
      try {
        const gravada = await this.gravar(chave, r);
        if (aoFim) aoFim(gravada);   // pode redesenhar o formulário: por isso o botão se guarda antes
      } catch (err) { this.avisoErro(err); }
      finally { bGuardar.disabled = false; }
    });
    botao('cancelar').addEventListener('click', () => (aoCancelar ? aoCancelar() : this.fecharOuVoltar()));
    const bEl = botao('eliminar');
    if (bEl) bEl.addEventListener('click', async () => {
      if (!confirm(confirmarEliminar || 'Eliminar? Não se pode desfazer.')) return;
      try { await this.apagar(chave, existente.id); if (aoFim) aoFim(null); } catch (err) { this.avisoErro(err); }
    });
  },
  ligarAcoes(raiz, mapa) {
    raiz.querySelectorAll('[data-sec-acao]').forEach(b => b.addEventListener('click', () => { const f = mapa[b.dataset.secAcao]; if (f) f(b); }));
  },

  // ---------- Propostas ----------
  htmlFormProposta(p, fixarOp) {
    const ops = this.d.oportunidades.slice().sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt'));
    const rotuloOp = o => { const c = this.idx.conta.get(o.conta_id); return `${o.titulo} — ${c ? c.nome : '?'}`; };
    return `<div class="row-2">
        <label><span class="rotulo-campo"><span class="obrig">*</span> Oportunidade</span><select data-f="oportunidade_id"${fixarOp ? ' disabled' : ''}>${this.opcoes(ops, p.oportunidade_id, rotuloOp, 'Seleciona…')}</select></label>
        <label><span class="rotulo-campo">Referência GIAF <span class="nota">(da oportunidade + nº sequencial)</span></span> <input type="text" data-ref-proposta readonly tabindex="-1" value="${escapeAttr(p.referencia_giaf || '')}" placeholder="sem referência" title="Vem da referência GIAF da oportunidade, com o número da versão — altera-se na oportunidade"></label>
      </div>
      <p class="hint" data-ref-aviso style="display:none;margin:0 0 6px;color:var(--vermelho);"></p>
      <div class="row-2">
        <label>Versão <input type="number" data-f="versao" min="1" step="1" value="${Number(p.versao) || 1}"></label>
        <label><span class="rotulo-campo">Valor (€) <span class="nota">(dos orçamentos)</span></span> <input type="text" readonly tabindex="-1" value="${escapeAttr(p.id ? this.euro(this.valorProposta(p)) + ' — ' + this.origemValorProposta(p) : 'sem orçamento')}"></label>
      </div>
      <div class="row-2">
        <label>Horas estimadas <input type="number" data-f="horas_estimadas" min="0" step="0.5" value="${p.horas_estimadas == null ? '' : p.horas_estimadas}" placeholder="opcional"></label>
        <label>Estado <select data-f="estado">${Object.entries(this.ESTADOS_PROPOSTA).map(([k, v]) => `<option value="${k}"${p.estado === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      </div>
      <div class="row-2">
        <label>Data de envio <input type="date" data-f="data_envio" value="${escapeAttr(p.data_envio || '')}"></label>
        <label>Validade <input type="date" data-f="data_validade" value="${escapeAttr(p.data_validade || '')}"></label>
      </div>
      <label>Documento (OneDrive / SharePoint) <input type="text" data-f="caminho_documento" value="${escapeAttr(p.caminho_documento || '')}" placeholder="Ligação https://… ou caminho da pasta/ficheiro"></label>
      <label>Notas <textarea data-f="notas" rows="2">${escapeHtml(p.notas || '')}</textarea></label>`;
  },
  // O valor de uma proposta é o reflexo dos seus orçamentos (ver OrcLogica.valorDaProposta): sem orçamento, não tem valor.
  // Se a Orçamentação ainda não estiver instalada na base de dados, mostra o valor que lá estava guardado.
  valorProposta(p) {
    if (typeof Orc === 'undefined' || Orc.indisponivel) return Number(p.valor) || 0;
    return OrcLogica.valorDaProposta(Orc.resumosDaProposta(p.id)).valor;
  },
  origemValorProposta(p) {
    if (typeof Orc === 'undefined' || Orc.indisponivel) return '';
    const o = OrcLogica.valorDaProposta(Orc.resumosDaProposta(p.id));
    return o.versao ? `orçamento v${o.versao} (${OrcLogica.ESTADOS[o.estado].toLowerCase()})` : 'sem orçamento';
  },
  // Mantém o valor guardado na proposta igual ao dos orçamentos (para quem lê a base de dados diretamente).
  async sincronizarValorProposta(propostaId) {
    const p = this.idx.proposta.get(propostaId);
    if (!p || !this.podeEditar()) return;
    const v = this.valorProposta(p);
    try {
      if (Number(p.valor) !== v) await this.gravar('propostas', Object.assign({}, p, { valor: v }));
      await this.sincronizarValorOportunidade(p.oportunidade_id);
      this.relerHorasDaOp(p.oportunidade_id);   // guardar, mudar o estado ou apagar um orçamento muda as horas do projeto
      this.renderAtual();
    } catch (err) { console.error(err); }
  },
  // Valor da oportunidade aberta que já tem orçamento (null = é o que lá estiver: sem orçamento, ou já ganha/perdida).
  valorPorOrcamento(op) {
    if (!op || typeof Orc === 'undefined' || Orc.indisponivel) return null;
    return CrmLogica.valorEstimadoPorOrcamento(op, this.d.propostas, this.idx.etapa, p => this.valorProposta(p));
  },
  // Ao abrir o CRM: oportunidades abertas cujo valor ficou diferente do orçamento (criadas antes desta regra) são acertadas.
  async reconciliarValoresOrcamento() {
    if (!this.podeEditar()) return;
    try {
      const ids = this.d.oportunidades.filter(o => { const v = this.valorPorOrcamento(o); return v !== null && Number(o.valor_estimado) !== v; }).map(o => o.id);
      for (const id of ids) await this.sincronizarValorOportunidade(id);
      if (ids.length && this.renderAtual) this.renderAtual();
    } catch (err) { console.error(err); }
  },
  // O valor estimado da oportunidade acompanha o orçamento: guardar, validar, rejeitar ou apagar um orçamento reajusta-o.
  async sincronizarValorOportunidade(opId) {
    const op = this.idx.op.get(opId);
    const v = this.valorPorOrcamento(op);
    if (v === null || Number(op.valor_estimado) === v) return;
    await this.gravar('oportunidades', Object.assign({}, op, { valor_estimado: v }));
  },
  // Referência GIAF da oportunidade (a sua, ou a do projeto ligado).
  refGiafDaOp(op) { return op ? CrmLogica.refGiafDaOportunidade(op, App.state.projetos[op.projeto_id]) : ''; },
  // A referência de uma proposta: a da oportunidade com o nº da versão ('' se a oportunidade não tiver).
  refDaProposta(opId, versao) { return CrmLogica.referenciaProposta((this.idx.op.get(opId) || {}).referencia_giaf, versao); },
  novaProposta(opId) {
    const versao = CrmLogica.proximaVersao(this.d.propostas, opId);
    return { id: null, oportunidade_id: opId || '', referencia_giaf: this.refDaProposta(opId, versao), versao, valor: 0, horas_estimadas: null, data_envio: null, data_validade: null, estado: 'rascunho', caminho_documento: '', notas: '' };
  },
  ligarFormProposta(raiz, p, aoFim, aoCancelar) {
    // A referência não se escreve: acompanha a oportunidade escolhida e a versão. Sem referência na oportunidade, avisa onde a pôr.
    const selOp = raiz.querySelector('[data-f="oportunidade_id"]'), inpV = raiz.querySelector('[data-f="versao"]'), inpRef = raiz.querySelector('[data-ref-proposta]'), aviso = raiz.querySelector('[data-ref-aviso]');
    if (selOp && inpV && inpRef) {
      const mostrar = () => {
        const op = this.idx.op.get(selOp.value);
        inpRef.value = this.refDaProposta(selOp.value, inpV.value);
        if (!aviso) return;
        const falta = !!op && !inpRef.value;
        aviso.style.display = falta ? '' : 'none';
        if (!falta) { aviso.textContent = ''; return; }
        const doProjeto = this.refGiafDaOp(op);
        aviso.textContent = `A oportunidade ainda não tem referência GIAF: preenche-a primeiro na ficha da oportunidade${doProjeto ? ` (o projeto ligado é o ${doProjeto})` : ''}. Até lá, a proposta fica sem referência.`;
      };
      mostrar();
      selOp.addEventListener('change', () => { if (!p.id) inpV.value = CrmLogica.proximaVersao(this.d.propostas, selOp.value); mostrar(); });
      inpV.addEventListener('input', mostrar);
    }
    this.ligarForm(raiz, {
      chave: 'propostas', existente: p, aoFim: g => { if (g) this.aposGuardarProposta(g); else this.renderAtual(); aoFim(g); }, aoCancelar,
      confirmarEliminar: 'Eliminar esta proposta? (O documento no OneDrive/SharePoint não é afetado.)',
      montar: v => {
        const nova = Object.assign({}, p, v, { oportunidade_id: v.oportunidade_id || p.oportunidade_id });
        nova.valor = p.id ? this.valorProposta(p) : 0;          // o valor não se escreve: vem dos orçamentos
        if (!nova.oportunidade_id) return 'Escolhe a oportunidade.';
        const erros = CrmLogica.validarProposta(nova);
        // A versão é o nº sequencial da referência: não se pode repetir na mesma oportunidade.
        if (this.d.propostas.some(x => x.id !== p.id && x.oportunidade_id === nova.oportunidade_id && Number(x.versao) === Number(nova.versao))) erros.push(`Já existe uma proposta com a versão ${nova.versao} nesta oportunidade.`);
        nova.referencia_giaf = this.refDaProposta(nova.oportunidade_id, nova.versao);
        return erros.length ? erros.join(' ') : nova;
      }
    });
  },
  // Proposta aceite → oferece marcar a oportunidade como ganha.
  aposGuardarProposta(p) {
    this.renderAtual();
    if (p.estado !== 'aceite') return;
    const op = this.idx.op.get(p.oportunidade_id);
    if (!op || CrmLogica.categoriaDe(op, this.idx.etapa) === 'ganha') return;
    const ganha = CrmLogica.etapasDoTipo(this.d.etapas, op.tipo_id).find(e => e.categoria === 'ganha');
    if (ganha && confirm('A proposta ficou "Aceite". Marcar a oportunidade como Ganha?')) setTimeout(() => this.moverEtapa(op.id, ganha.id), 0);
  },
  abrirProposta(id, opId) {
    const p = id ? this.idx.proposta.get(id) : this.novaProposta(opId);
    if (id && !p) return;
    if (!id && !this.d.oportunidades.length) { App.toast('Cria primeiro uma oportunidade.'); return; }
    this.abrir(id ? 'Proposta' : 'Nova proposta', this.htmlFormProposta(p, !!opId) + this.botoesForm(!!id) + (id ? '<h4 class="crm-h">Orçamentos</h4><div id="propOrc"></div>' : ''), false,
      id ? { chave: 'prop:' + id, rotulo: `Proposta ${p.referencia_giaf || 'v' + p.versao}`, reabrir: () => this.abrirProposta(id) } : null);
    this.ligarFormProposta(this.corpo(), p, () => this.fecharOuVoltar());
    if (id && typeof Orc !== 'undefined') Orc.secOrcamentos(this.corpo().querySelector('#propOrc'), p);
  },
  htmlTabelaPropostas(lista, comOp) {
    if (!lista.length) return '';
    // Só a tabela do separador Propostas (comOp) se ordena por coluna; a da ficha da oportunidade é curta.
    const th = (k, rotulo) => comOp ? this.th('propostas', k, rotulo) : `<th>${rotulo}</th>`;
    return `<div class="table-scroll" style="max-height:none;"><table class="tabela-crud"><thead><tr>
      ${comOp ? th('oportunidade', 'Oportunidade') + th('conta', 'Conta') : ''}${th('ref', 'Ref. GIAF')}${th('versao', 'v')}${th('valor', 'Valor')}${th('estado', 'Estado')}${th('envio', 'Envio')}${th('validade', 'Validade')}${th('documento', 'Documento')}<th></th></tr></thead><tbody>
      ${lista.map(p => {
        const op = this.idx.op.get(p.oportunidade_id), c = op && this.idx.conta.get(op.conta_id);
        const expirada = p.estado === 'enviada' && p.data_validade && p.data_validade < this.hoje();
        return `<tr>${comOp ? `<td>${escapeHtml(op ? op.titulo : '—')}</td><td>${escapeHtml(c ? c.nome : '—')}</td>` : ''}
          <td>${escapeHtml(p.referencia_giaf || '—')}</td><td>${p.versao}</td><td>${this.origemValorProposta(p) === 'sem orçamento' ? '<span class="hint">sem orçamento</span>' : this.euro(this.valorProposta(p))}</td>
          <td><span class="crm-estado crm-estado-${p.estado}">${this.ESTADOS_PROPOSTA[p.estado] || p.estado}</span>${expirada ? ' <span class="crm-atrasada" title="Validade ultrapassada">⚠ validade</span>' : ''}</td>
          <td>${this.data(p.data_envio)}</td><td>${this.data(p.data_validade)}</td><td>${this.caminhoHtml(p.caminho_documento)}</td>
          <td><button type="button" class="btn btn-sm" ${comOp ? 'data-crm-acao' : 'data-sec-acao'}="${comOp ? 'abrir-proposta' : 'editar-proposta'}" data-id="${escapeAttr(p.id)}">Editar</button></td></tr>`;
      }).join('')}</tbody></table></div>`;
  },
  renderPropostas(el) {
    const f = this.filtros.propostas;
    let lista = this.d.propostas.filter(p => {
      if (f.estado && p.estado !== f.estado) return false;
      const op = this.idx.op.get(p.oportunidade_id), c = op && this.idx.conta.get(op.conta_id);
      return this.contem(f.texto, p.referencia_giaf, op && op.titulo, c && c.nome);
    });
    lista = this.ordenar('propostas', lista, {
      oportunidade: p => (this.idx.op.get(p.oportunidade_id) || {}).titulo || '',
      conta: p => { const op = this.idx.op.get(p.oportunidade_id); return (op && (this.idx.conta.get(op.conta_id) || {}).nome) || ''; },
      ref: p => p.referencia_giaf || '', versao: p => Number(p.versao) || 0, valor: p => this.valorProposta(p),
      estado: p => this.ESTADOS_PROPOSTA[p.estado] || p.estado, envio: p => p.data_envio || p.criado_em || '', validade: p => p.data_validade || '',
      documento: p => p.caminho_documento || ''
    });
    const soma = est => this.d.propostas.filter(p => p.estado === est).reduce((s, p) => s + this.valorProposta(p), 0);
    el.innerHTML = `<div class="crm-kpis">
        <div class="crm-kpi"><b>${this.d.propostas.length}</b><span>propostas</span></div>
        <div class="crm-kpi"><b>${this.euro(soma('enviada'))}</b><span>enviadas (a aguardar)</span></div>
        <div class="crm-kpi"><b>${this.euro(soma('aceite'))}</b><span>aceites</span></div>
      </div>
      <div class="filters crm-barra">
        <label class="zoom-label">Estado <select data-crm-filtro="propostas.estado"><option value="">Todos</option>${Object.entries(this.ESTADOS_PROPOSTA).map(([k, v]) => `<option value="${k}"${f.estado === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="zoom-label">Pesquisar <input type="text" data-crm-filtro="propostas.texto" value="${escapeAttr(f.texto)}" placeholder="Referência, oportunidade ou conta…"></label>
        <span class="crm-barra-fim"><button type="button" class="ib ib-pri" data-crm-acao="nova-proposta" data-tip="Criar uma proposta" aria-label="Nova proposta">${Icones.svg('plus')}<span>Nova proposta</span></button></span>
      </div>
      ${lista.length ? this.htmlTabelaPropostas(lista, true) : this.vazioHtml('Nenhuma proposta com estes filtros.')}`;
  },
  // Secção "Propostas" dentro da ficha da oportunidade.
  secPropostas(raiz, opId) {
    const lista = this.d.propostas.filter(p => p.oportunidade_id === opId).sort((a, b) => b.versao - a.versao);
    raiz.innerHTML = `${this.htmlTabelaPropostas(lista, false) || this.vazioHtml('Ainda sem propostas.')}
      <button type="button" class="btn btn-sm" data-sec-acao="nova-proposta">+ Proposta</button><div class="crm-inline"></div>`;
    const slot = raiz.querySelector('.crm-inline');
    const abrirInline = p => {
      slot.innerHTML = `<div class="crm-inline-form">${this.htmlFormProposta(p, true)}${this.botoesForm(!!p.id)}<h4 class="crm-h">Orçamentos</h4><div class="crm-inline-orc">${p.id ? '' : '<p class="hint">Guarda a proposta para poderes criar orçamentos.</p>'}</div></div>`;
      if (p.id && typeof Orc !== 'undefined') Orc.secOrcamentos(slot.querySelector('.crm-inline-orc'), p);
      this.ligarFormProposta(slot, p, () => this.secPropostas(raiz, opId), () => { slot.innerHTML = ''; });
    };
    this.ligarAcoes(raiz, {
      'nova-proposta': () => abrirInline(this.novaProposta(opId)),
      'editar-proposta': b => abrirInline(this.idx.proposta.get(b.dataset.id))
    });
  },

  // ---------- Interações ----------
  htmlFormInteracao(i, contaId) {
    const contactos = this.d.contactos.filter(c => c.conta_id === contaId).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    return `<div class="row-2">
        <label>Tipo <select data-f="tipo">${Object.entries(this.TIPOS_INTERACAO).map(([k, v]) => `<option value="${k}"${i.tipo === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Data <input type="date" data-f="data" value="${escapeAttr(i.data || this.hoje())}"></label>
      </div>
      <label>Contacto <select data-f="contacto_id">${this.opcoes(contactos, i.contacto_id, c => c.nome, 'Sem contacto específico')}</select></label>
      <label><span class="rotulo-campo"><span class="obrig">*</span> Resumo</span><textarea data-f="resumo" rows="3" placeholder="O que foi falado/acordado?">${escapeHtml(i.resumo || '')}</textarea></label>`;
  },
  secInteracoes(raiz, ctx) {
    const lista = this.d.interacoes.filter(i => ctx.opId ? i.oportunidade_id === ctx.opId : i.conta_id === ctx.contaId)
      .sort((a, b) => String(b.data).localeCompare(String(a.data)));
    raiz.innerHTML = `${lista.length ? `<div class="crm-lista">${lista.map(i => `<div class="crm-item">
        <div><b>${this.TIPOS_INTERACAO[i.tipo] || i.tipo}</b> · ${this.data(i.data)}${i.contacto_id && this.idx.contacto.get(i.contacto_id) ? ' · ' + escapeHtml(this.idx.contacto.get(i.contacto_id).nome) : ''}
          <span class="hint"> — ${escapeHtml(this.recursoNome(i.criado_por))}</span>
          <button type="button" class="btn btn-sm" data-sec-acao="editar" data-id="${escapeAttr(i.id)}">Editar</button></div>
        <div class="crm-item-texto">${escapeHtml(i.resumo)}</div></div>`).join('')}</div>` : this.vazioHtml('Ainda sem interações registadas.')}
      <button type="button" class="btn btn-sm" data-sec-acao="nova">+ Interação</button><div class="crm-inline"></div>`;
    const slot = raiz.querySelector('.crm-inline');
    const abrirInline = i => {
      slot.innerHTML = `<div class="crm-inline-form">${this.htmlFormInteracao(i, ctx.contaId)}${this.botoesForm(!!i.id)}</div>`;
      this.ligarForm(slot, {
        chave: 'interacoes', existente: i, aoCancelar: () => { slot.innerHTML = ''; }, confirmarEliminar: 'Eliminar esta interação?',
        aoFim: () => { this.secInteracoes(raiz, ctx); this.renderAtual(); },
        montar: v => {
          if (!v.resumo) return 'Escreve um resumo.';
          return Object.assign({}, i, v, { contacto_id: v.contacto_id || null });
        }
      });
    };
    this.ligarAcoes(raiz, {
      nova: () => abrirInline({ id: null, conta_id: ctx.contaId, oportunidade_id: ctx.opId || null, contacto_id: null, tipo: 'reuniao', data: this.hoje(), resumo: '', criado_por: this.meuRecursoId() }),
      editar: b => abrirInline(this.d.interacoes.find(x => x.id === b.dataset.id))
    });
  },

  // ---------- Tarefas de follow-up ----------
  htmlFormTarefa(t) {
    return `<label><span class="rotulo-campo"><span class="obrig">*</span> O que fazer</span><input type="text" data-f="descricao" value="${escapeAttr(t.descricao || '')}" placeholder="Ex.: Enviar proposta revista"></label>
      <div class="row-2">
        <label>Responsável <select data-f="responsavel_id">${this.optResponsaveis(t.responsavel_id, 'Sem responsável')}</select></label>
        <label>Data limite <input type="date" data-f="data_limite" value="${escapeAttr(t.data_limite || '')}"></label>
      </div>
      ${t.id ? `<label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" data-f="concluida"${t.concluida ? ' checked' : ''}> Concluída</label>` : ''}`;
  },
  novaTarefa(ctx) {
    return { id: null, conta_id: ctx.conta || ctx.contaId || null, oportunidade_id: ctx.op || ctx.opId || null, descricao: '', responsavel_id: this.meuRecursoId(), data_limite: null, concluida: false, concluida_em: null };
  },
  ligarFormTarefa(raiz, t, aoFim, aoCancelar) {
    this.ligarForm(raiz, {
      chave: 'tarefas', existente: t, aoFim, aoCancelar, confirmarEliminar: 'Eliminar este follow-up?',
      montar: v => {
        if (!v.descricao) return 'Descreve o que há a fazer.';
        const concluida = t.id ? !!v.concluida : false;
        return Object.assign({}, t, v, {
          responsavel_id: v.responsavel_id || null, concluida,
          concluida_em: concluida ? (t.concluida_em || new Date().toISOString()) : null
        });
      }
    });
  },
  abrirTarefa(id, ctx) {
    const t = id ? this.d.tarefas.find(x => x.id === id) : this.novaTarefa(ctx || {});
    if (id && !t) return;
    this.abrir(id ? 'Follow-up' : 'Novo follow-up', this.htmlFormTarefa(t) + this.botoesForm(!!id), false, id ? { chave: 'tarefa:' + id, rotulo: 'Follow-up', reabrir: () => this.abrirTarefa(id) } : null);
    this.ligarFormTarefa(this.corpo(), t, () => { this.fecharOuVoltar(); this.renderAtual(); });
  },
  async alternarTarefa(id) {
    const t = this.d.tarefas.find(x => x.id === id);
    if (!t) return;
    try {
      await this.gravar('tarefas', Object.assign({}, t, { concluida: !t.concluida, concluida_em: !t.concluida ? new Date().toISOString() : null }));
      this.renderAtual();
    } catch (err) { this.avisoErro(err); this.renderAtual(); }
  },
  // ---------- Rascunho de email para um follow-up (escrito pelo Claude) ----------
  // A função "followup-rascunho" lê o CRM com a sessão da pessoa e devolve assunto + texto. NADA é enviado: a pessoa revê,
  // copia ou abre no programa de email, e só depois (se quiser) regista o envio e conclui o follow-up.
  async abrirRascunho(tarefaId, pedido) {
    const t = this.d.tarefas.find(x => x.id === tarefaId);
    if (!t) return;
    pedido = pedido || {};
    this.abrir('Rascunho de follow-up', `<p class="hint" data-rascunho-espera style="padding:12px 0;">A preparar o rascunho com o Claude… (cerca de 10 segundos)</p>`, true);
    const falha = texto => {
      const c = this.corpo();
      if (!c.querySelector('[data-rascunho-espera]')) return;      // a pessoa já fechou ou abriu outra coisa
      c.innerHTML = `<p style="color:var(--vermelho);">${escapeHtml(texto)}</p><div class="crm-acoes-form"><button type="button" class="btn" id="rascFechar">Fechar</button></div>`;
      c.querySelector('#rascFechar').addEventListener('click', () => App.fecharModal());
    };
    try {
      const { data, error } = await supabaseClient.functions.invoke('followup-rascunho', { body: { tarefa_id: tarefaId, para_email: pedido.para || '', indicacoes: pedido.indicacoes || '' } });
      if (error) {
        let texto = error.message || 'Erro ao preparar o rascunho.';
        try { const j = await error.context.json(); if (j && j.erro) texto = j.erro; } catch (e) { /* mantém a mensagem */ }
        // "Failed to send a request" (FunctionsFetchError) = o pedido nem chegou à função: o caso típico é a função ainda não estar instalada no Supabase.
        if (error.name === 'FunctionsFetchError' || /Failed to send a request/i.test(texto)) texto = 'O assistente de rascunhos ainda não está ativo: a função "followup-rascunho" não está instalada no Supabase (falta a chave da API do Claude). Quando for ativada, este botão passa a funcionar.';
        return falha(texto);
      }
      if (!this.corpo().querySelector('[data-rascunho-espera]')) return;
      this.mostrarRascunho(t, data);
    } catch (err) { console.error(err); falha(err.message || 'Não consegui preparar o rascunho.'); }
  },
  mostrarRascunho(t, d) {
    const c = this.corpo();
    c.innerHTML = `<p class="hint" style="margin:0 0 8px;">Escrito pelo Claude a partir do CRM (o texto da oportunidade e dos contactos anteriores foi enviado ao serviço da Anthropic para o gerar). <b>Nada foi enviado</b> — revê e ajusta antes de usar.</p>
      <label><span class="rotulo-campo">Para</span><input type="text" data-r="para" list="rascContactos" value="${escapeAttr(d.para || '')}" placeholder="email do destinatário"></label>
      <datalist id="rascContactos">${(d.contactos || []).map(x => `<option value="${escapeAttr(x.email)}">${escapeHtml(x.nome + (x.cargo ? ' — ' + x.cargo : ''))}</option>`).join('')}</datalist>
      <label><span class="rotulo-campo">Assunto</span><input type="text" data-r="assunto" value="${escapeAttr(d.assunto)}"></label>
      <label><span class="rotulo-campo">Mensagem</span><textarea data-r="corpo" rows="12">${escapeHtml(d.corpo)}</textarea></label>
      <details class="hint" style="margin:6px 0;"><summary>O que o Claude viu</summary><ul style="margin:4px 0 0 18px;">${(d.usado || []).map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul></details>
      <div class="row-2" style="align-items:end;">
        <label><span class="rotulo-campo">Indicações para refazer <span class="nota">(opcional)</span></span><input type="text" data-r="indic" placeholder="Ex.: mais informal; propõe uma chamada na próxima semana"></label>
        <div><button type="button" class="btn" data-r-acao="refazer">↻ Refazer</button></div>
      </div>
      <span data-msg class="calc-line" style="border:none;display:block;margin-top:6px;color:var(--vermelho);"></span>
      <div class="crm-acoes-form">
        <button type="button" class="btn btn-primary" data-r-acao="mail">✉ Abrir no email</button>
        <button type="button" class="btn" data-r-acao="copiar">Copiar</button>
        <button type="button" class="btn" data-r-acao="registar" title="Regista um email na conta/oportunidade e marca este follow-up como concluído">Já enviei: registar e concluir</button>
        <button type="button" class="btn" data-r-acao="fechar">Fechar</button>
      </div>`;
    const campo = n => c.querySelector(`[data-r="${n}"]`);
    const msg = c.querySelector('[data-msg]');
    const original = d.corpo;
    const ler = () => ({ para: campo('para').value.trim(), assunto: campo('assunto').value.trim(), corpo: campo('corpo').value.trim() });
    const acao = (n, f) => c.querySelector(`[data-r-acao="${n}"]`).addEventListener('click', f);
    acao('fechar', () => App.fecharModal());
    acao('copiar', () => { const r = ler(); this.copiar(`Assunto: ${r.assunto}\n\n${r.corpo}`, 'Rascunho copiado.'); });
    acao('mail', () => {
      const r = ler();
      if (!r.para) { msg.textContent = 'Indica o email do destinatário.'; return; }
      const m = CrmLogica.mailto(r);
      window.location.href = m.url;
      if (m.cortado) App.toast('A mensagem é longa e o email abriu cortado — usa "Copiar".');
    });
    acao('refazer', () => {
      if (campo('corpo').value.trim() !== original.trim() && !confirm('Isto substitui o texto que editaste. Continuar?')) return;
      this.abrirRascunho(t.id, { para: campo('para').value.trim(), indicacoes: campo('indic').value.trim() });
    });
    acao('registar', async () => {
      const r = ler();
      if (!r.assunto) { msg.textContent = 'O assunto não pode ficar vazio.'; return; }
      try {
        const op = t.oportunidade_id && this.idx.op.get(t.oportunidade_id);
        const contaId = t.conta_id || (op && op.conta_id) || null;
        const contacto = this.d.contactos.find(x => x.conta_id === contaId && r.para && String(x.email || '').trim().toLowerCase() === r.para.toLowerCase());
        await this.gravar('interacoes', { id: null, conta_id: contaId, contacto_id: contacto ? contacto.id : null, oportunidade_id: t.oportunidade_id || null, tipo: 'email', data: this.hoje(), resumo: `Follow-up enviado: ${r.assunto}`, criado_por: this.meuRecursoId() });
        if (!t.concluida) await this.gravar('tarefas', Object.assign({}, t, { concluida: true, concluida_em: new Date().toISOString() }));
        App.fecharModal(); this.renderAtual();
        App.toast('Envio registado e follow-up concluído.');
      } catch (err) { this.avisoErro(err); }
    });
  },
  secTarefas(raiz, ctx) {
    const lista = this.d.tarefas.filter(t => ctx.opId ? t.oportunidade_id === ctx.opId : t.conta_id === ctx.contaId)
      .sort((a, b) => (a.concluida - b.concluida) || String(a.data_limite || '9999').localeCompare(String(b.data_limite || '9999')));
    raiz.innerHTML = `${lista.length ? `<div class="crm-lista">${lista.map(t => {
      const estado = CrmLogica.estadoTarefa(t, this.hoje());
      return `<div class="crm-item crm-item-linha ${t.concluida ? 'crm-feita' : ''}">
        <input type="checkbox" data-sec-acao="concluir" data-id="${escapeAttr(t.id)}"${t.concluida ? ' checked' : ''} title="Marcar como concluída">
        <span class="crm-item-texto">${escapeHtml(t.descricao)}</span>
        <span class="${estado === 'atrasada' ? 'crm-atrasada' : 'hint'}">${t.data_limite ? this.data(t.data_limite) : 'sem data'} · ${escapeHtml(this._primeiroNome(t.responsavel_id))}</span>
        ${t.concluida ? '' : `<button type="button" class="btn btn-sm" data-sec-acao="rascunho" data-id="${escapeAttr(t.id)}" title="Preparar um rascunho de email ao cliente com o Claude (nada é enviado)">✉ Rascunho</button>`}
        <button type="button" class="btn btn-sm" data-sec-acao="editar" data-id="${escapeAttr(t.id)}">Editar</button></div>`;
    }).join('')}</div>` : this.vazioHtml('Sem follow-ups.')}
      <button type="button" class="btn btn-sm" data-sec-acao="nova">+ Follow-up</button><div class="crm-inline"></div>`;
    const slot = raiz.querySelector('.crm-inline');
    const abrirInline = t => {
      slot.innerHTML = `<div class="crm-inline-form">${this.htmlFormTarefa(t)}${this.botoesForm(!!t.id)}</div>`;
      this.ligarFormTarefa(slot, t, () => { this.secTarefas(raiz, ctx); this.renderAtual(); }, () => { slot.innerHTML = ''; });
    };
    raiz.querySelectorAll('[data-sec-acao="concluir"]').forEach(cb => cb.addEventListener('change', async () => {
      await this.alternarTarefa(cb.dataset.id); this.secTarefas(raiz, ctx);
    }));
    this.ligarAcoes(raiz, {
      nova: () => abrirInline(this.novaTarefa(ctx)),
      editar: b => abrirInline(this.d.tarefas.find(x => x.id === b.dataset.id)),
      rascunho: b => this.abrirRascunho(b.dataset.id)
    });
  },
  renderFollowups(el) {
    const f = this.filtros.tarefas;
    const meu = this.meuRecursoId();
    const base = this.d.tarefas.filter(t => (f.quem === 'todas' || t.responsavel_id === meu) &&
      (f.estado === 'todas' || (f.estado === 'concluidas' ? t.concluida : !t.concluida)));
    const g = CrmLogica.agruparTarefas(base, this.hoje());
    if (f.ordem !== 'prazo' || f.dir !== 'asc') {
      const valor = {
        prazo: t => t.data_limite || '', descricao: t => t.descricao || '', resp: t => t.responsavel_id ? this.recursoNome(t.responsavel_id) : '',
        oportunidade: t => (this.idx.op.get(t.oportunidade_id) || {}).titulo || '',
        conta: t => { const op = t.oportunidade_id && this.idx.op.get(t.oportunidade_id); return (this.idx.conta.get(t.conta_id || (op && op.conta_id)) || {}).nome || ''; }
      }[f.ordem] || (t => t.data_limite || '');
      const mult = f.dir === 'desc' ? -1 : 1;
      Object.keys(g).forEach(k => g[k].sort((a, b) => { const va = valor(a), vb = valor(b); if (!va || !vb) return !va && !vb ? 0 : (!va ? 1 : -1); return String(va).localeCompare(String(vb), 'pt', { numeric: true, sensitivity: 'base' }) * mult; }));
    }
    // As ações comerciais decididas em reuniões (por fazer) aparecem aqui, junto dos follow-ups — com a mesma escolha "Os meus / Todos".
    const acoesReunioes = f.estado === 'concluidas' ? '' : Reunioes.htmlAcoesCrm(f.quem === 'todas' ? 'todas' : 'minhas', () => { if (el.isConnected) this.renderFollowups(el); });
    const rotulos = { atrasada: '⚠ Em atraso', hoje: 'Hoje', proxima: 'Próximos dias', 'sem-data': 'Sem data', concluida: 'Concluídas' };
    const blocos = Object.keys(rotulos).filter(k => g[k].length).map(k => `<h4 class="crm-h ${k === 'atrasada' ? 'crm-atrasada' : ''}">${rotulos[k]} (${g[k].length})</h4>
      <div class="crm-lista">${g[k].map(t => {
        const op = t.oportunidade_id && this.idx.op.get(t.oportunidade_id), c = this.idx.conta.get(t.conta_id || (op && op.conta_id));
        return `<div class="crm-item crm-item-linha ${t.concluida ? 'crm-feita' : ''}">
          <input type="checkbox" data-crm-acao="concluir-tarefa" data-id="${escapeAttr(t.id)}"${t.concluida ? ' checked' : ''} title="Marcar como concluída">
          <span class="crm-item-texto"><a href="#" data-crm-acao="abrir-tarefa" data-id="${escapeAttr(t.id)}">${escapeHtml(t.descricao)}</a>
            ${op ? ` · <a href="#" data-crm-acao="abrir-op" data-id="${escapeAttr(op.id)}">${escapeHtml(op.titulo)}</a>` : ''}
            ${c ? ` · <a href="#" data-crm-acao="abrir-conta" data-id="${escapeAttr(c.id)}">${escapeHtml(c.nome)}</a>` : ''}</span>
          <span class="${k === 'atrasada' ? 'crm-atrasada' : 'hint'}">${t.data_limite ? this.data(t.data_limite) : 'sem data'} · ${escapeHtml(this._primeiroNome(t.responsavel_id))}</span>
          ${t.concluida ? '' : `<button type="button" class="btn btn-sm" data-crm-acao="rascunho-tarefa" data-id="${escapeAttr(t.id)}" title="Preparar um rascunho de email ao cliente com o Claude (nada é enviado)">✉ Rascunho</button>`}</div>`;
      }).join('')}</div>`).join('');
    el.innerHTML = `<div class="filters crm-barra">
        <label class="zoom-label">De quem <select data-crm-filtro="tarefas.quem"><option value="minhas"${f.quem === 'minhas' ? ' selected' : ''}>Os meus</option><option value="todas"${f.quem === 'todas' ? ' selected' : ''}>Todos</option></select></label>
        <label class="zoom-label">Estado <select data-crm-filtro="tarefas.estado"><option value="pendentes"${f.estado === 'pendentes' ? ' selected' : ''}>Pendentes</option><option value="concluidas"${f.estado === 'concluidas' ? ' selected' : ''}>Concluídos</option><option value="todas"${f.estado === 'todas' ? ' selected' : ''}>Todos</option></select></label>
        <label class="zoom-label">Ordenar por <select data-crm-filtro="tarefas.ordem">${[['prazo', 'Prazo'], ['descricao', 'Descrição'], ['oportunidade', 'Oportunidade'], ['conta', 'Conta'], ['resp', 'Responsável']].map(([k, v]) => `<option value="${k}"${f.ordem === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="zoom-label">Sentido <select data-crm-filtro="tarefas.dir"><option value="asc"${f.dir === 'asc' ? ' selected' : ''}>Crescente</option><option value="desc"${f.dir === 'desc' ? ' selected' : ''}>Decrescente</option></select></label>
        <span class="crm-barra-fim"><button type="button" class="ib ib-pri" data-crm-acao="nova-tarefa" data-tip="Criar um follow-up" aria-label="Novo follow-up">${Icones.svg('plus')}<span>Novo follow-up</span></button></span>
      </div>${acoesReunioes}${blocos || (acoesReunioes ? '' : this.vazioHtml('Nada por fazer. 🎉'))}`;
    // Os "links" são âncoras: não saltar para o topo da página.
    el.querySelectorAll('a[data-crm-acao]').forEach(a => a.addEventListener('click', ev => ev.preventDefault()));
    Reunioes.ligarAcoesCrm(el, () => this.renderFollowups(el));
  },

  // ---------- Secções da ficha da oportunidade ----------
  renderSecoesOp(opId) {
    const op = this.idx.op.get(opId);
    const raiz = this.corpo().querySelector('#opSecoes');
    if (!raiz || !op) return;
    const mostraProjeto = op.projeto_id || CrmLogica.categoriaDe(op, this.idx.etapa) === 'ganha';
    const ganha = CrmLogica.categoriaDe(op, this.idx.etapa) === 'ganha';
    raiz.innerHTML = `${ganha ? '<h4 class="crm-h">Comprovativo do ganho</h4><div id="opSecProva"></div>' : ''}${mostraProjeto ? '<h4 class="crm-h">Projeto</h4><div id="opSecProj"></div>' : ''}<h4 class="crm-h">Propostas</h4><div id="opSecProp"></div>
      <h4 class="crm-h">Interações</h4><div id="opSecInt"></div>
      <h4 class="crm-h">Reuniões</h4><div id="opSecReu"></div>
      <h4 class="crm-h">Follow-ups</h4><div id="opSecTar"></div>
      <h4 class="crm-h">Horas comerciais</h4><div id="opSecHoras"></div>`;
    this.secHorasComerciais(raiz.querySelector('#opSecHoras'), { opId });
    if (ganha) this.secProvaGanho(raiz.querySelector('#opSecProva'), opId);
    if (mostraProjeto) this.secProjetoDaOp(raiz.querySelector('#opSecProj'), opId);
    this.secPropostas(raiz.querySelector('#opSecProp'), opId);
    this.secInteracoes(raiz.querySelector('#opSecInt'), { opId, contaId: op.conta_id });
    Reunioes.secCrm(raiz.querySelector('#opSecReu'), { opId });
    this.secTarefas(raiz.querySelector('#opSecTar'), { opId, contaId: op.conta_id });
  },

  // ============================ Contas ============================
  renderContas(el) {
    const f = this.filtros.contas;
    const nDup = CrmLogica.gruposDuplicados(this.d.contas).length;
    let lista = this.d.contas.filter(c => (!f.estado || c.estado === f.estado) && (!f.resp || c.responsavel_id === f.resp) &&
      this.contem(f.texto, c.nome, c.numero_giaf, c.nif, c.setor));
    // Contagens por conta (uma passagem), para as colunas e para ordenar por elas.
    const nContactos = new Map(), emCurso = new Map();
    this.d.contactos.forEach(x => nContactos.set(x.conta_id, (nContactos.get(x.conta_id) || 0) + 1));
    this.d.oportunidades.forEach(o => { if (CrmLogica.categoriaDe(o, this.idx.etapa) === 'aberta') { const e = emCurso.get(o.conta_id) || { n: 0, valor: 0 }; e.n++; e.valor += Number(o.valor_estimado) || 0; emCurso.set(o.conta_id, e); } });
    lista = this.ordenar('contas', lista, {
      nome: c => c.nome, giaf: c => c.numero_giaf || '', nif: c => c.nif || '', estado: c => this.ESTADOS_CONTA[c.estado] || c.estado, setor: c => c.setor || '',
      resp: c => c.responsavel_id ? this.recursoNome(c.responsavel_id) : '', contactos: c => nContactos.get(c.id) || 0,
      opn: c => (emCurso.get(c.id) || { n: 0 }).n, valor: c => (emCurso.get(c.id) || { valor: 0 }).valor
    });
    el.innerHTML = `<div class="filters crm-barra">
        <label class="zoom-label">Estado <select data-crm-filtro="contas.estado"><option value="">Todos</option>${Object.entries(this.ESTADOS_CONTA).map(([k, v]) => `<option value="${k}"${f.estado === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="zoom-label">Responsável <select data-crm-filtro="contas.resp">${this.optResponsaveis(f.resp, 'Todos', true)}</select></label>
        <label class="zoom-label">Pesquisar <input type="text" data-crm-filtro="contas.texto" value="${escapeAttr(f.texto)}" placeholder="Nome, Nº GIAF, NIF ou setor…"></label>
        <span class="crm-barra-fim"><span class="hint">${lista.length} de ${this.d.contas.length} contas</span>
          ${nDup ? `<button type="button" class="ib ib-txt" data-crm-acao="duplicados" data-tip="Contas com o mesmo NIF ou nome" aria-label="Duplicados: ${nDup}">${Icones.svg('alert-triangle')}<span>${nDup}</span></button>` : ''}
          <button type="button" class="ib ib-txt" data-crm-acao="contas-projetos" data-tip="Cria contas para os clientes que já aparecem nos projetos" aria-label="Criar contas a partir dos projetos">${Icones.svg('download')}<span>Dos projetos</span></button>
          <button type="button" class="ib" data-crm-acao="importar-contas" data-tip="Importar contas de um ficheiro" aria-label="Importar contas">${Icones.svg('download')}</button>
          <button type="button" class="ib ib-pri" data-crm-acao="nova-conta" data-tip="Criar uma conta" aria-label="Nova conta">${Icones.svg('plus')}<span>Nova conta</span></button></span>
      </div>
      ${lista.length ? `<div class="table-scroll"><table class="tabela-crud"><thead><tr>${this.th('contas', 'nome', 'Conta')}${this.th('contas', 'giaf', 'Nº GIAF')}${this.th('contas', 'nif', 'NIF')}${this.th('contas', 'estado', 'Estado')}${this.th('contas', 'setor', 'Setor')}${this.th('contas', 'resp', 'Responsável')}${this.th('contas', 'contactos', 'Contactos')}${this.th('contas', 'opn', 'Oport. em curso')}${this.th('contas', 'valor', 'Valor em curso')}</tr></thead><tbody>
        ${lista.map(c => {
          const ops = this.d.oportunidades.filter(o => o.conta_id === c.id && CrmLogica.categoriaDe(o, this.idx.etapa) === 'aberta');
          return `<tr class="crm-linha" data-crm-acao="abrir-conta" data-id="${escapeAttr(c.id)}"><td><b>${escapeHtml(c.nome)}</b></td><td>${escapeHtml(c.numero_giaf || '—')}</td><td>${escapeHtml(c.nif || '—')}</td>
            <td><span class="crm-estado crm-estado-${c.estado}">${this.ESTADOS_CONTA[c.estado] || c.estado}</span></td><td>${escapeHtml(c.setor || '—')}</td>
            <td>${escapeHtml(this.recursoNome(c.responsavel_id))}</td><td>${this.d.contactos.filter(x => x.conta_id === c.id).length}</td>
            <td>${ops.length}</td><td>${this.euro(ops.reduce((s, o) => s + (Number(o.valor_estimado) || 0), 0))}</td></tr>`;
        }).join('')}</tbody></table></div>` : this.vazioHtml(this.d.contas.length ? 'Nenhuma conta com estes filtros.' : 'Ainda não há contas. Cria a primeira em "+ Nova conta".')}`;
  },
  novaConta() {
    return { id: null, nome: '', numero_giaf: '', nif: '', setor: '', dimensao: '', morada: '', website: '', estado: 'prospeto', responsavel_id: this.meuRecursoId(), notas: '' };
  },
  htmlFormConta(c) {
    const semGiaf = this.temNumeroGiaf === false;
    return `<label><span class="rotulo-campo"><span class="obrig">*</span> Nome</span><input type="text" id="ctNome" value="${escapeAttr(c.nome)}"></label>
      <div class="row-2">
        <label><span class="rotulo-campo">Nº GIAF <span class="nota">(número do cliente no GIAF)</span></span><input type="text" id="ctGiaf" value="${escapeAttr(c.numero_giaf || '')}"${semGiaf ? ' disabled title="Corre primeiro supabase/conta_numero_giaf.sql no Supabase."' : ''}></label>
        <label>NIF <input type="text" id="ctNif" value="${escapeAttr(c.nif || '')}" inputmode="numeric"></label>
      </div>
      <div class="row-2">
        <label>Setor <input type="text" id="ctSetor" value="${escapeAttr(c.setor || '')}" placeholder="Ex.: Têxtil, Calçado, Energia…"></label>
        <label>Dimensão <select id="ctDimensao">${['', 'Micro', 'PME', 'Pequena', 'Média', 'Grande'].map(v => `<option value="${v}"${c.dimensao === v ? ' selected' : ''}>${v || '—'}</option>`).join('')}</select></label>
      </div>
      <div class="row-2">
        <label>Estado <select id="ctEstado">${Object.entries(this.ESTADOS_CONTA).map(([k, v]) => `<option value="${k}"${c.estado === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Responsável <select id="ctResp">${this.optResponsaveis(c.responsavel_id, 'Sem responsável')}</select></label>
      </div>
      <div class="row-2">
        <label>Morada <input type="text" id="ctMorada" value="${escapeAttr(c.morada || '')}"></label>
        <label>Website <input type="text" id="ctWebsite" value="${escapeAttr(c.website || '')}" placeholder="https://…"></label>
      </div>
      <label>Notas <textarea id="ctNotas" rows="2">${escapeHtml(c.notas || '')}</textarea></label>`;
  },
  // Valida e grava o formulário da conta ("c" = a conta que se está a editar, ou novaConta()). Devolve a conta gravada;
  // null se faltar algum dado, se a pessoa desistir (conta repetida) ou se a gravação falhar.
  async gravarContaDoForm(raiz, c) {
    const valor = sel => raiz.querySelector(sel).value.trim();
    const nome = valor('#ctNome');
    if (!nome) { raiz.querySelector('#ctMsg').textContent = 'O nome é obrigatório.'; return null; }
    const nif = valor('#ctNif'), numeroGiaf = valor('#ctGiaf');
    const dup = CrmLogica.duplicadoConta(this.d.contas, { nome, nif, numero_giaf: numeroGiaf }, c.id);
    if (dup && !confirm(`Já existe a conta "${dup.nome}" (mesmo Nº GIAF, NIF ou nome parecido). Guardar mesmo assim?`)) return null;
    const nova = Object.assign({}, c, this.temNumeroGiaf === false ? {} : { numero_giaf: numeroGiaf }, {
      nome, nif, setor: valor('#ctSetor'), dimensao: valor('#ctDimensao'),
      estado: valor('#ctEstado'), responsavel_id: valor('#ctResp') || null,
      morada: valor('#ctMorada'), website: valor('#ctWebsite'), notas: valor('#ctNotas')
    });
    const botao = raiz.querySelector('#ctGuardar');
    botao.disabled = true;   // um duplo clique não cria duas contas
    try { return await this.gravar('contas', nova); }
    catch (err) { this.avisoErro(err); return null; }
    finally { botao.disabled = false; }
  },
  abrirConta(id) {
    const c = id ? this.idx.conta.get(id) : this.novaConta();
    if (id && !c) return;
    const html = `<div data-crm-campos>${this.htmlFormConta(c)}
      <div class="crm-acoes-form barra-guardar">
        <span id="ctMsg" class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        <button class="btn btn-primary" id="ctGuardar" data-guardar>${id ? 'Guardar' : 'Criar conta'}</button>
        ${id ? '<button class="btn btn-danger" id="ctEliminar">Eliminar</button>' : ''}
      </div></div>
      ${id ? '<div id="ctSecoes"></div>' : '<p class="hint">Depois de criada, podes juntar contactos, oportunidades, interações e follow-ups.</p>'}`;
    this.abrir(id ? `Conta — ${c.nome}` : 'Nova conta', html, true, id ? { chave: 'conta:' + id, rotulo: `Conta — ${c.nome}`, reabrir: () => this.abrirConta(id) } : null);
    const m = this.corpo();
    m.querySelector('#ctGuardar').addEventListener('click', async () => {
      const g = await this.gravarContaDoForm(m, c);
      if (!g) return;
      try {
        if (id) App.atualizarClienteDosProjetos([id], g.id, g.nome); // mudar o nome da conta atualiza o cliente dos seus projetos
        this.renderAtual();
        App.toast(id ? 'Conta guardada.' : 'Conta criada.');
        if (id) App.formGuardado(m); else this.abrirConta(g.id);
      } catch (err) { this.avisoErro(err); }
    });
    const bDel = m.querySelector('#ctEliminar');
    if (bDel) bDel.addEventListener('click', async () => {
      if (this.d.oportunidades.some(o => o.conta_id === id)) { App.toast('Esta conta tem oportunidades — elimina-as primeiro (ou passa a conta a "Inativo").'); return; }
      if (Object.values(App.state.projetos).some(p => p.contaId === id)) { App.toast('Esta conta é o cliente de um ou mais projetos — muda-lhes o cliente primeiro (ou passa a conta a "Inativo").'); return; }
      const { count: nInt } = await supabaseClient.from(Interesses.TABELA).select('id', { count: 'exact', head: true }).eq('conta_id', id);
      if (nInt) { App.toast('Esta conta tem interesses de I&D registados — elimina-os ou passa a conta a "Inativo".'); return; }
      if (!confirm('Eliminar esta conta, os seus contactos, interações e follow-ups? Não se pode desfazer.')) return;
      try { await this.apagar('contas', id); App.fecharModal(); this.renderAtual(); } catch (err) { this.avisoErro(err); }
    });
    if (id) this.renderSecoesConta(id);
  },
  renderSecoesConta(contaId) {
    const raiz = this.corpo().querySelector('#ctSecoes');
    if (!raiz) return;
    raiz.innerHTML = `<h4 class="crm-h">Contactos</h4><div id="ctSecCont"></div>
      <h4 class="crm-h">Oportunidades</h4><div id="ctSecOp"></div>
      <h4 class="crm-h">Projetos</h4><div id="ctSecProj"></div>
      <h4 class="crm-h">Interações</h4><div id="ctSecInt"></div>
      <h4 class="crm-h">Reuniões</h4><div id="ctSecReu"></div>
      <h4 class="crm-h">Follow-ups</h4><div id="ctSecTar"></div>
      <h4 class="crm-h">Interesses de I&amp;D</h4><div id="ctSecIntId"></div>
      <h4 class="crm-h">Horas comerciais</h4><div id="ctSecHoras"></div>`;
    this.secHorasComerciais(raiz.querySelector('#ctSecHoras'), { contaId });
    Interesses.secConta(raiz.querySelector('#ctSecIntId'), contaId);
    this.secContactos(raiz.querySelector('#ctSecCont'), contaId);
    this.secOportunidadesDaConta(raiz.querySelector('#ctSecOp'), contaId);
    this.secProjetosDaConta(raiz.querySelector('#ctSecProj'), contaId);
    this.secInteracoes(raiz.querySelector('#ctSecInt'), { contaId });
    Reunioes.secCrm(raiz.querySelector('#ctSecReu'), { contaId });
    this.secTarefas(raiz.querySelector('#ctSecTar'), { contaId });
  },
  // Horas registadas em atividades comerciais associadas a esta oportunidade (ou a esta conta, incluindo as só com o cliente).
  secHorasComerciais(raiz, ctx) {
    if (!raiz) return;
    const r = RegistoComercial.horasAssociadas(App.state.registos, { oportunidadeId: ctx.opId, contaId: ctx.opId ? null : ctx.contaId });
    const fmt = h => (Math.round(h * 10) / 10).toLocaleString('pt-PT');
    raiz.innerHTML = r.horas
      ? `<p style="margin:0;"><b>${fmt(r.horas)} h</b> registadas por ${r.pessoas.length} pessoa(s): ${r.pessoas.map(p => `${escapeHtml(p.pessoa)} (${fmt(p.horas)} h)`).join(', ')}.</p>`
      : this.vazioHtml('Ainda sem horas comerciais registadas' + (ctx.opId ? ' nesta oportunidade.' : ' neste cliente.'));
  },
  secOportunidadesDaConta(raiz, contaId) {
    const ops = this.d.oportunidades.filter(o => o.conta_id === contaId);
    raiz.innerHTML = `${ops.length ? `<div class="crm-lista">${ops.map(o => {
      const e = this.idx.etapa.get(o.etapa_id), t = this.idx.tipo.get(o.tipo_id);
      return `<div class="crm-item crm-item-linha"><span class="crm-item-texto"><b>${escapeHtml(o.titulo)}</b> · ${escapeHtml(t ? t.nome : '')}</span>
        <span class="hint">${escapeHtml(e ? e.nome : '')} · ${this.euro(o.valor_estimado)}</span>
        <button type="button" class="btn btn-sm" data-sec-acao="abrir" data-id="${escapeAttr(o.id)}">Abrir</button></div>`;
    }).join('')}</div>` : this.vazioHtml('Sem oportunidades.')}
      <button type="button" class="btn btn-sm" data-sec-acao="nova">+ Oportunidade</button>`;
    this.ligarAcoes(raiz, { abrir: b => this.abrirOportunidade(b.dataset.id), nova: () => this.abrirOportunidade(null, contaId) });
  },

  // ============================ Contactos ============================
  htmlFormContacto(c, fixarConta) {
    return `<div class="row-2">
        <label><span class="rotulo-campo"><span class="obrig">*</span> Conta</span><select data-f="conta_id"${fixarConta ? ' disabled' : ''}>${this.opcoes(this.contasOrdenadas(), c.conta_id, x => x.nome, 'Seleciona…')}</select></label>
        <label><span class="rotulo-campo"><span class="obrig">*</span> Nome</span><input type="text" data-f="nome" value="${escapeAttr(c.nome || '')}"></label>
      </div>
      <div class="row-2">
        <label>Cargo <input type="text" data-f="cargo" value="${escapeAttr(c.cargo || '')}"></label>
        <label>Papel na decisão <select data-f="papel_decisao">${Object.entries(this.PAPEIS_DECISAO).map(([k, v]) => `<option value="${k}"${c.papel_decisao === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      </div>
      <div class="row-2">
        <label>Email <input type="text" data-f="email" value="${escapeAttr(c.email || '')}"></label>
        <label>Telefone <input type="text" data-f="telefone" value="${escapeAttr(c.telefone || '')}"></label>
      </div>
      <label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" data-f="consentimento_rgpd"${c.consentimento_rgpd ? ' checked' : ''}> Consentimento RGPD para contacto comercial${c.consentimento_data ? ` <span class="hint">(registado em ${this.data(c.consentimento_data)})</span>` : ''}</label>
      <label>Notas <textarea data-f="notas" rows="2">${escapeHtml(c.notas || '')}</textarea></label>`;
  },
  novoContacto(contaId) {
    return { id: null, conta_id: contaId || '', nome: '', cargo: '', email: '', telefone: '', papel_decisao: '', consentimento_rgpd: false, consentimento_data: null, notas: '' };
  },
  ligarFormContacto(raiz, c, aoFim, aoCancelar) {
    this.ligarForm(raiz, {
      chave: 'contactos', existente: c, aoFim, aoCancelar,
      confirmarEliminar: 'Eliminar este contacto? (As interações ficam, sem contacto associado.)',
      montar: v => {
        const nova = Object.assign({}, c, v, { conta_id: v.conta_id || c.conta_id });
        if (!nova.conta_id) return 'Escolhe a conta.';
        if (!nova.nome) return 'O nome é obrigatório.';
        // A data do consentimento é a do dia em que se marcou (e limpa-se se se desmarcar).
        nova.consentimento_data = nova.consentimento_rgpd ? (c.consentimento_rgpd && c.consentimento_data ? c.consentimento_data : this.hoje()) : null;
        return nova;
      }
    });
  },
  // ---------- Criar conta / contacto a meio de outro formulário (janela por cima) ----------
  // Gravam logo na base de dados e entregam o que criaram a "aoCriar", que o escolhe no formulário que ficou por baixo.
  criarContaPorCima(aoCriar) {
    const c = this.novaConta();
    const raiz = this.abrirPorCima('Nova conta', `${this.htmlFormConta(c)}
      <div class="crm-acoes-form barra-guardar">
        <span id="ctMsg" class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        <button type="button" class="btn btn-primary" id="ctGuardar" data-guardar>Criar conta</button>
        <button type="button" class="btn" id="ctCancelar">Cancelar</button>
      </div>`);
    raiz.querySelector('#ctCancelar').addEventListener('click', () => this.fecharPorCima());
    raiz.querySelector('#ctGuardar').addEventListener('click', async () => {
      const g = await this.gravarContaDoForm(raiz, c);
      if (!g) return;
      this.fecharPorCima();
      this.renderAtual();
      App.toast('Conta criada.');
      aoCriar(g);
    });
    raiz.querySelector('#ctNome').focus();
  },
  criarContactoPorCima(contaId, aoCriar) {
    if (!contaId) { App.toast('Escolhe primeiro a conta.'); return; }
    const c = this.novoContacto(contaId);
    const raiz = this.abrirPorCima('Novo contacto', this.htmlFormContacto(c, true) + this.botoesForm(false));
    this.ligarFormContacto(raiz, c,
      g => { this.fecharPorCima(); this.renderAtual(); App.toast('Contacto criado.'); aoCriar(g); },
      () => this.fecharPorCima());
    raiz.querySelector('[data-f="nome"]').focus();
  },
  // ---------- Detalhes de uma conta / de um contacto, numa janela por cima (sem sair do que se está a preencher) ----------
  // Campos em leitura; os vazios mostram "—". "valor" já vem em HTML.
  htmlFicha(linhas) {
    return `<dl class="crm-ficha">${linhas.map(([rotulo, valor]) => `<dt>${escapeHtml(rotulo)}</dt><dd>${valor || '<span class="hint">—</span>'}</dd>`).join('')}</dl>`;
  },
  htmlEmail(email) { return email ? `<a href="mailto:${escapeAttr(email)}">${escapeHtml(email)}</a>` : ''; },
  htmlTelefone(tel) { return tel ? `<a href="tel:${escapeAttr(String(tel).replace(/[^\d+]/g, ''))}">${escapeHtml(tel)}</a>` : ''; },
  htmlSite(site) {
    if (!site) return '';
    const url = /^https?:\/\//i.test(site) ? site : (/^[^\s:]+\.[^\s]+$/.test(site) ? 'https://' + site : '');
    return url ? `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(site)} ↗</a>` : escapeHtml(site);
  },
  verContaPorCima(contaId, aoMudar) {
    const c = this.idx.conta.get(contaId);
    if (!c) return;
    const contactos = this.d.contactos.filter(x => x.conta_id === c.id).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const ops = this.d.oportunidades.filter(o => o.conta_id === c.id && CrmLogica.categoriaDe(o, this.idx.etapa) === 'aberta');
    const projetos = CrmLogica.projetosDaConta(c, this.d.oportunidades, Object.values(App.state.projetos));
    const lista = (itens, vazio) => itens.length ? `<div class="crm-lista">${itens.join('')}</div>` : this.vazioHtml(vazio);
    const raiz = this.abrirPorCima(c.nome, `
      ${this.htmlFicha([
        ['Nº GIAF', escapeHtml(c.numero_giaf || '')], ['NIF', escapeHtml(c.nif || '')],
        ['Estado', `<span class="crm-estado crm-estado-${escapeAttr(c.estado || '')}">${escapeHtml(this.ESTADOS_CONTA[c.estado] || c.estado || '')}</span>`],
        ['Setor', escapeHtml(c.setor || '')], ['Dimensão', escapeHtml(c.dimensao || '')],
        ['Responsável', c.responsavel_id ? escapeHtml(this.recursoNome(c.responsavel_id)) : ''],
        ['Morada', escapeHtml(c.morada || '')], ['Website', this.htmlSite(c.website)], ['Notas', escapeHtml(c.notas || '')]
      ])}
      <h4 class="crm-h">Contactos (${contactos.length})</h4>
      ${lista(contactos.map(x => `<div class="crm-item crm-item-linha"><span class="crm-item-texto"><b>${escapeHtml(x.nome)}</b>${x.cargo ? ' · ' + escapeHtml(x.cargo) : ''}${x.papel_decisao ? ` <span class="crm-badge">${escapeHtml(this.PAPEIS_DECISAO[x.papel_decisao] || '')}</span>` : ''}</span>
        <span class="hint">${[this.htmlEmail(x.email), this.htmlTelefone(x.telefone)].filter(Boolean).join(' · ')}</span>
        <button type="button" class="btn btn-sm" data-ver-contacto="${escapeAttr(x.id)}">Ver</button></div>`), 'Sem contactos.')}
      <h4 class="crm-h">Oportunidades em curso (${ops.length})</h4>
      ${lista(ops.map(o => `<div class="crm-item crm-item-linha"><span class="crm-item-texto"><b>${escapeHtml(o.titulo)}</b></span>
        <span class="hint">${escapeHtml((this.idx.etapa.get(o.etapa_id) || {}).nome || '')} · ${this.euro(o.valor_estimado)}</span></div>`), 'Sem oportunidades em curso.')}
      <h4 class="crm-h">Projetos (${projetos.length})</h4>
      ${lista(projetos.map(x => `<div class="crm-item crm-item-linha"><span class="crm-item-texto"><b>${escapeHtml(this.rotuloProjeto(x.projeto))}</b></span><span class="hint">${escapeHtml(x.projeto.estado || '')}</span></div>`), 'Sem projetos associados.')}
      <div class="crm-acoes-form">
        <button type="button" class="btn" data-ficha="editar">Editar conta</button>
        <button type="button" class="btn" data-ficha="fechar">Fechar</button>
      </div>`);
    raiz.querySelector('[data-ficha="fechar"]').addEventListener('click', () => this.fecharPorCima());
    raiz.querySelector('[data-ficha="editar"]').addEventListener('click', () => this.editarContaPorCima(c.id, aoMudar));
    raiz.querySelectorAll('[data-ver-contacto]').forEach(b => b.addEventListener('click', () => this.verContactoPorCima(b.dataset.verContacto, aoMudar, c.id)));
  },
  // "voltarConta": chegou-se ao contacto a partir da ficha da conta (mostra o botão para lá voltar).
  verContactoPorCima(contactoId, aoMudar, voltarConta) {
    const c = this.idx.contacto.get(contactoId);
    if (!c) return;
    const conta = this.idx.conta.get(c.conta_id);
    const raiz = this.abrirPorCima(c.nome, `
      ${this.htmlFicha([
        ['Conta', conta ? escapeHtml(conta.nome) : ''], ['Cargo', escapeHtml(c.cargo || '')],
        ['Papel na decisão', c.papel_decisao ? escapeHtml(this.PAPEIS_DECISAO[c.papel_decisao] || '') : ''],
        ['Email', this.htmlEmail(c.email)], ['Telefone', this.htmlTelefone(c.telefone)],
        ['Consentimento RGPD', c.consentimento_rgpd ? `Sim${c.consentimento_data ? ' (em ' + this.data(c.consentimento_data) + ')' : ''}` : 'Não'],
        ['Notas', escapeHtml(c.notas || '')]
      ])}
      <div class="crm-acoes-form">
        ${voltarConta ? '<button type="button" class="btn" data-ficha="voltar">← Voltar à conta</button>' : ''}
        <button type="button" class="btn" data-ficha="editar">Editar contacto</button>
        <button type="button" class="btn" data-ficha="fechar">Fechar</button>
      </div>`);
    raiz.querySelector('[data-ficha="fechar"]').addEventListener('click', () => this.fecharPorCima());
    raiz.querySelector('[data-ficha="editar"]').addEventListener('click', () => this.editarContactoPorCima(c.id, aoMudar, voltarConta));
    const bVoltar = raiz.querySelector('[data-ficha="voltar"]');
    if (bVoltar) bVoltar.addEventListener('click', () => this.verContaPorCima(voltarConta, aoMudar));
  },
  editarContaPorCima(contaId, aoMudar) {
    const c = this.idx.conta.get(contaId);
    if (!c) return;
    const raiz = this.abrirPorCima(`Editar conta — ${c.nome}`, `${this.htmlFormConta(c)}
      <div class="crm-acoes-form barra-guardar">
        <span id="ctMsg" class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        <button type="button" class="btn btn-primary" id="ctGuardar" data-guardar>Guardar</button>
        <button type="button" class="btn" id="ctCancelar">Cancelar</button>
      </div>`);
    raiz.querySelector('#ctCancelar').addEventListener('click', () => this.verContaPorCima(contaId, aoMudar));
    raiz.querySelector('#ctGuardar').addEventListener('click', async () => {
      const g = await this.gravarContaDoForm(raiz, c);
      if (!g) return;
      App.atualizarClienteDosProjetos([g.id], g.id, g.nome); // mudar o nome da conta atualiza o cliente dos seus projetos
      this.renderAtual();
      App.toast('Conta guardada.');
      if (aoMudar) aoMudar();
      this.verContaPorCima(g.id, aoMudar);
    });
  },
  editarContactoPorCima(contactoId, aoMudar, voltarConta) {
    const c = this.idx.contacto.get(contactoId);
    if (!c) return;
    const raiz = this.abrirPorCima(`Editar contacto — ${c.nome}`, this.htmlFormContacto(c, true) + this.botoesForm(false));
    this.ligarFormContacto(raiz, c,
      g => { this.renderAtual(); App.toast('Contacto guardado.'); if (aoMudar) aoMudar(); this.verContactoPorCima(g.id, aoMudar, voltarConta); },
      () => this.verContactoPorCima(contactoId, aoMudar, voltarConta));
  },
  // RGPD: exporta tudo o que a app guarda sobre este contacto (ficheiro JSON, descarregado no browser).
  exportarContacto(c) {
    const dados = {
      exportadoEm: new Date().toISOString(),
      conta: (this.idx.conta.get(c.conta_id) || {}).nome || null,
      contacto: c,
      interacoes: this.d.interacoes.filter(i => i.contacto_id === c.id),
      oportunidadesPrincipais: this.d.oportunidades.filter(o => o.contacto_id === c.id).map(o => ({ titulo: o.titulo, valor_estimado: o.valor_estimado }))
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `contacto_${c.nome.replace(/[^\w]+/g, '_')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  abrirContacto(id, contaPre) {
    const c = id ? this.idx.contacto.get(id) : this.novoContacto(contaPre);
    if (id && !c) return;
    if (!id && !this.d.contas.length) { App.toast('Cria primeiro uma conta.'); return; }
    this.abrir(id ? `Contacto — ${c.nome}` : 'Novo contacto', this.htmlFormContacto(c, !!contaPre) +
      this.botoesForm(!!id, id ? '<button type="button" class="btn" data-acao-form="exportar" title="Descarrega os dados deste contacto (RGPD)">Exportar dados</button>' : ''), false,
      id ? { chave: 'contacto:' + id, rotulo: `Contacto — ${c.nome}`, reabrir: () => this.abrirContacto(id) } : null);
    const m = this.corpo();
    this.ligarFormContacto(m, c, () => { this.fecharOuVoltar(); this.renderAtual(); });
    const bExp = m.querySelector('[data-acao-form="exportar"]');
    if (bExp) bExp.addEventListener('click', () => this.exportarContacto(c));
  },
  secContactos(raiz, contaId) {
    const lista = this.d.contactos.filter(c => c.conta_id === contaId).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    raiz.innerHTML = `${lista.length ? `<div class="crm-lista">${lista.map(c => `<div class="crm-item crm-item-linha">
        <span class="crm-item-texto"><b>${escapeHtml(c.nome)}</b>${c.cargo ? ' · ' + escapeHtml(c.cargo) : ''}${c.papel_decisao ? ` <span class="crm-badge">${this.PAPEIS_DECISAO[c.papel_decisao]}</span>` : ''}</span>
        <span class="hint">${escapeHtml(c.email || '')} ${escapeHtml(c.telefone || '')}</span>
        <button type="button" class="btn btn-sm" data-sec-acao="editar" data-id="${escapeAttr(c.id)}">Editar</button></div>`).join('')}</div>` : this.vazioHtml('Sem contactos.')}
      <button type="button" class="btn btn-sm" data-sec-acao="novo">+ Contacto</button><div class="crm-inline"></div>`;
    const slot = raiz.querySelector('.crm-inline');
    const abrirInline = c => {
      slot.innerHTML = `<div class="crm-inline-form">${this.htmlFormContacto(c, true)}${this.botoesForm(!!c.id)}</div>`;
      this.ligarFormContacto(slot, c, () => { this.secContactos(raiz, contaId); this.renderAtual(); }, () => { slot.innerHTML = ''; });
    };
    this.ligarAcoes(raiz, { novo: () => abrirInline(this.novoContacto(contaId)), editar: b => abrirInline(this.idx.contacto.get(b.dataset.id)) });
  },
  renderContactos(el) {
    const f = this.filtros.contactos;
    const lista = this.ordenar('contactos', this.d.contactos.filter(c => { const conta = this.idx.conta.get(c.conta_id); return this.contem(f.texto, c.nome, c.email, c.cargo, c.telefone, conta && conta.nome); }), {
      nome: c => c.nome, conta: c => (this.idx.conta.get(c.conta_id) || {}).nome || '', cargo: c => c.cargo || '', papel: c => this.PAPEIS_DECISAO[c.papel_decisao] || '',
      email: c => c.email || '', telefone: c => c.telefone || '', rgpd: c => c.consentimento_rgpd ? 1 : 0
    });
    el.innerHTML = `<div class="filters crm-barra">
        <label class="zoom-label">Pesquisar <input type="text" data-crm-filtro="contactos.texto" value="${escapeAttr(f.texto)}" placeholder="Nome, conta, email, cargo…"></label>
        <span class="crm-barra-fim"><span class="hint">${lista.length} de ${this.d.contactos.length} contactos</span>
          <button type="button" class="ib" data-crm-acao="importar-contactos" data-tip="Importar contactos de um ficheiro" aria-label="Importar contactos">${Icones.svg('download')}</button>
          <button type="button" class="ib ib-pri" data-crm-acao="novo-contacto" data-tip="Criar um contacto" aria-label="Novo contacto">${Icones.svg('plus')}<span>Novo contacto</span></button></span>
      </div>
      ${lista.length ? `<div class="table-scroll"><table class="tabela-crud"><thead><tr>${this.th('contactos', 'nome', 'Nome')}${this.th('contactos', 'conta', 'Conta')}${this.th('contactos', 'cargo', 'Cargo')}${this.th('contactos', 'papel', 'Papel')}${this.th('contactos', 'email', 'Email')}${this.th('contactos', 'telefone', 'Telefone')}${this.th('contactos', 'rgpd', 'RGPD')}</tr></thead><tbody>
        ${lista.map(c => { const conta = this.idx.conta.get(c.conta_id); return `<tr class="crm-linha" data-crm-acao="abrir-contacto" data-id="${escapeAttr(c.id)}">
          <td><b>${escapeHtml(c.nome)}</b></td><td>${escapeHtml(conta ? conta.nome : '—')}</td><td>${escapeHtml(c.cargo || '—')}</td>
          <td>${this.PAPEIS_DECISAO[c.papel_decisao] || '—'}</td><td>${escapeHtml(c.email || '—')}</td><td>${escapeHtml(c.telefone || '—')}</td>
          <td>${c.consentimento_rgpd ? '✔' : '<span class="hint">—</span>'}</td></tr>`; }).join('')}</tbody></table></div>`
        : this.vazioHtml(this.d.contactos.length ? 'Nenhum contacto com este filtro.' : 'Ainda não há contactos.')}`;
  },

  // ============================ Funil CRM (parâmetros — só Administrador) ============================
  renderFunil(el) {
    if (!this.souAdmin()) { el.innerHTML = this.vazioHtml('Só o Administrador altera os parâmetros do funil.'); return; }
    const tipos = this.d.tipos.slice().sort(CrmLogica._porOrdem);
    const usos = (chave, campo, id) => this.d[chave].filter(x => x[campo] === id).length;
    el.innerHTML = `<p class="pagina-sub" style="margin-top:0;">Define, para cada tipo de oportunidade, as etapas do funil (com a probabilidade de fecho de cada uma) e os motivos de perda. As alterações gravam-se logo. A <b>categoria</b> é o que a app usa: "em curso", "ganha" (permite criar o projeto) ou "perdida" (exige motivo) — por isso podes renomear e reordenar etapas à vontade.</p>
      ${tipos.map(t => {
        const etapas = CrmLogica.etapasDoTipo(this.d.etapas, t.id, false), motivos = CrmLogica.motivosDoTipo(this.d.motivos, t.id, false);
        const semMotivo = etapas.some(e => e.categoria === 'perdida' && e.ativo !== false) && !motivos.some(m => m.ativo !== false);
        return `<section class="crm-funil-tipo">
          <div class="crm-funil-head">
            <input type="text" class="crm-funil-nome" data-funil="tipos" data-id="${escapeAttr(t.id)}" data-campo="nome" value="${escapeAttr(t.nome)}">
            <label class="zoom-label" style="flex-direction:row;align-items:center;gap:6px;"><input type="checkbox" data-funil="tipos" data-id="${escapeAttr(t.id)}" data-campo="ativo"${t.ativo !== false ? ' checked' : ''}> Ativo</label>
            <span class="hint">${usos('oportunidades', 'tipo_id', t.id)} oportunidades</span>
            <button type="button" class="btn btn-sm btn-danger" data-crm-acao="funil-apagar-tipo" data-id="${escapeAttr(t.id)}" style="margin-left:auto;"${usos('oportunidades', 'tipo_id', t.id) || tipos.length < 2 ? ' disabled' : ''}
              title="${usos('oportunidades', 'tipo_id', t.id) ? 'Tem oportunidades — desativa em vez de eliminar.' : (tipos.length < 2 ? 'É o único tipo.' : 'Eliminar este tipo, com as suas etapas e motivos de perda.')}">🗑 Eliminar tipo</button>
          </div>
          ${semMotivo ? '<p class="crm-atrasada" style="margin:4px 0;">⚠ Este tipo tem uma etapa "perdida" mas nenhum motivo de perda ativo.</p>' : ''}
          ${this.htmlDefeitosPrevisao(t)}
          <h4 class="crm-h">Etapas</h4>
          <table class="tabela-crud crm-funil-tab"><thead><tr><th></th><th>Nome</th><th>Probabilidade %</th><th>Categoria</th><th>Ativa</th><th>Oport.</th><th></th></tr></thead><tbody>
            ${etapas.map((e, i) => `<tr>
              <td class="crm-ord"><button type="button" class="btn-icon" data-crm-acao="funil-mover" data-chave="etapas" data-id="${escapeAttr(e.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="Subir">↑</button><button type="button" class="btn-icon" data-crm-acao="funil-mover" data-chave="etapas" data-id="${escapeAttr(e.id)}" data-dir="1" ${i === etapas.length - 1 ? 'disabled' : ''} title="Descer">↓</button></td>
              <td><input type="text" data-funil="etapas" data-id="${escapeAttr(e.id)}" data-campo="nome" value="${escapeAttr(e.nome)}"></td>
              <td><input type="number" min="0" max="100" step="1" style="width:70px" data-funil="etapas" data-id="${escapeAttr(e.id)}" data-campo="probabilidade" value="${Number(e.probabilidade) || 0}"${e.categoria !== 'aberta' ? ' disabled title="Ganha = 100%, perdida = 0%"' : ''}></td>
              <td><select data-funil="etapas" data-id="${escapeAttr(e.id)}" data-campo="categoria">${[['aberta', 'Em curso'], ['ganha', 'Ganha'], ['perdida', 'Perdida']].map(([k, v]) => `<option value="${k}"${e.categoria === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
              <td><input type="checkbox" data-funil="etapas" data-id="${escapeAttr(e.id)}" data-campo="ativo"${e.ativo !== false ? ' checked' : ''}></td>
              <td>${usos('oportunidades', 'etapa_id', e.id)}</td>
              <td><button type="button" class="btn-icon" data-crm-acao="funil-apagar" data-chave="etapas" data-id="${escapeAttr(e.id)}" title="Eliminar">🗑</button></td></tr>`).join('')}
          </tbody></table>
          <button type="button" class="btn btn-sm" data-crm-acao="funil-novo" data-chave="etapas" data-tipo="${escapeAttr(t.id)}">+ Etapa</button>
          <h4 class="crm-h">Motivos de perda</h4>
          <table class="tabela-crud crm-funil-tab"><tbody>
            ${motivos.map((mo, i) => `<tr>
              <td class="crm-ord"><button type="button" class="btn-icon" data-crm-acao="funil-mover" data-chave="motivos" data-id="${escapeAttr(mo.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''}>↑</button><button type="button" class="btn-icon" data-crm-acao="funil-mover" data-chave="motivos" data-id="${escapeAttr(mo.id)}" data-dir="1" ${i === motivos.length - 1 ? 'disabled' : ''}>↓</button></td>
              <td><input type="text" data-funil="motivos" data-id="${escapeAttr(mo.id)}" data-campo="nome" value="${escapeAttr(mo.nome)}"></td>
              <td><label class="zoom-label" style="flex-direction:row;align-items:center;gap:6px;"><input type="checkbox" data-funil="motivos" data-id="${escapeAttr(mo.id)}" data-campo="ativo"${mo.ativo !== false ? ' checked' : ''}> Ativo</label></td>
              <td>${usos('oportunidades', 'motivo_perda_id', mo.id)} usos</td>
              <td><button type="button" class="btn-icon" data-crm-acao="funil-apagar" data-chave="motivos" data-id="${escapeAttr(mo.id)}" title="Eliminar">🗑</button></td></tr>`).join('')}
          </tbody></table>
          <button type="button" class="btn btn-sm" data-crm-acao="funil-novo" data-chave="motivos" data-tipo="${escapeAttr(t.id)}">+ Motivo de perda</button>
        </section>`;
      }).join('')}
      <button type="button" class="btn" data-crm-acao="funil-novo-tipo" style="margin-top:12px;">+ Novo tipo de oportunidade</button><div id="orcParametros"></div><div id="intTemas"></div>`;
    if (typeof Orc !== 'undefined') Orc.renderParametros(el.querySelector('#orcParametros'));
    Interesses.renderTemas(el.querySelector('#intTemas'));
    if (!el._funilLigado) {
      el._funilLigado = true;
      el.addEventListener('change', ev => { const c = ev.target.closest('[data-funil]'); if (c) this.alterarFunil(c); });
    }
  },
  async alterarFunil(c) {
    const chave = c.dataset.funil, linha = this.d[chave].find(x => x.id === c.dataset.id);
    if (!linha) return;
    const campo = c.dataset.campo;
    const nova = Object.assign({}, linha);
    if (campo === 'ativo') nova.ativo = c.checked;
    else if (campo === 'probabilidade') nova.probabilidade = Math.min(100, Math.max(0, Number(c.value) || 0));
    else if (campo === 'prev_inicio_apos_fecho_meses' || campo === 'prev_fat_atraso_meses') nova[campo] = Math.min(24, Math.max(0, Math.round(Number(c.value) || 0)));
    else if (campo === 'prev_duracao_meses') nova[campo] = Math.min(120, Math.max(1, Math.round(Number(c.value) || 1)));
    else if (campo === 'nome') { nova.nome = c.value.trim(); if (!nova.nome) { this.renderAtual(); return; } }
    else nova[campo] = c.value;
    if (campo === 'categoria') nova.probabilidade = c.value === 'ganha' ? 100 : (c.value === 'perdida' ? 0 : (linha.categoria === 'aberta' ? linha.probabilidade : 50));
    try { await this.gravar(chave, nova); } catch (err) { this.avisoErro(err); }
    this.renderAtual();
  },
  async acaoFunil(nome, el) {
    if (!nome.startsWith('funil-') || !this.souAdmin()) return;
    const chave = el.dataset.chave;
    try {
      if (nome === 'funil-novo-tipo') {
        const ordem = this.d.tipos.reduce((m, t) => Math.max(m, t.ordem || 0), -1) + 1;
        const t = await this.gravar('tipos', { id: null, nome: 'Novo tipo', ordem, ativo: true });
        // Um tipo novo já nasce com o essencial: uma etapa em curso, uma ganha e uma perdida.
        await this.gravar('etapas', { id: null, tipo_id: t.id, nome: 'Lead', probabilidade: 10, categoria: 'aberta', ordem: 0, ativo: true });
        await this.gravar('etapas', { id: null, tipo_id: t.id, nome: 'Ganha', probabilidade: 100, categoria: 'ganha', ordem: 1, ativo: true });
        await this.gravar('etapas', { id: null, tipo_id: t.id, nome: 'Perdida', probabilidade: 0, categoria: 'perdida', ordem: 2, ativo: true });
        await this.gravar('motivos', { id: null, tipo_id: t.id, nome: 'Outro', ordem: 0, ativo: true });
      } else if (nome === 'funil-apagar-tipo') {
        // Só um tipo sem nenhuma oportunidade (as etapas e os motivos vão com ele). Com oportunidades, desativa-se.
        const id = el.dataset.id, t = this.idx.tipo.get(id);
        if (!t) return;
        const emUso = this.d.oportunidades.filter(o => o.tipo_id === id).length;
        if (emUso) { App.toast(`"${t.nome}" tem ${emUso} oportunidade(s) — desativa em vez de eliminar.`); return; }
        if (this.d.tipos.length < 2) { App.toast('Tem de existir pelo menos um tipo de oportunidade.'); return; }
        if (!confirm(`Eliminar o tipo "${t.nome}", com as suas etapas e motivos de perda? Não se pode desfazer.`)) return;
        for (const e of this.d.etapas.filter(x => x.tipo_id === id)) await this.apagar('etapas', e.id);
        for (const m of this.d.motivos.filter(x => x.tipo_id === id)) await this.apagar('motivos', m.id);
        await this.apagar('tipos', id);
      } else if (nome === 'funil-novo') {
        const tipoId = el.dataset.tipo;
        const ordem = this.d[chave].filter(x => x.tipo_id === tipoId).reduce((m, x) => Math.max(m, x.ordem || 0), -1) + 1;
        await this.gravar(chave, chave === 'etapas'
          ? { id: null, tipo_id: tipoId, nome: 'Nova etapa', probabilidade: 50, categoria: 'aberta', ordem, ativo: true }
          : { id: null, tipo_id: tipoId, nome: 'Novo motivo', ordem, ativo: true });
      } else if (nome === 'funil-mover') {
        const linha = this.d[chave].find(x => x.id === el.dataset.id);
        const irmas = this.d[chave].filter(x => x.tipo_id === linha.tipo_id).sort(CrmLogica._porOrdem);
        const i = irmas.findIndex(x => x.id === linha.id), j = i + Number(el.dataset.dir);
        if (j < 0 || j >= irmas.length) return;
        [irmas[i], irmas[j]] = [irmas[j], irmas[i]];
        for (let k = 0; k < irmas.length; k++) if (irmas[k].ordem !== k) await this.gravar(chave, Object.assign({}, irmas[k], { ordem: k }));
      } else if (nome === 'funil-apagar') {
        const id = el.dataset.id;
        const emUso = chave === 'etapas' ? this.d.oportunidades.filter(o => o.etapa_id === id).length : this.d.oportunidades.filter(o => o.motivo_perda_id === id).length;
        if (emUso) { App.toast(`Está em uso em ${emUso} oportunidade(s) — desativa em vez de eliminar.`); return; }
        if (!confirm('Eliminar? Não se pode desfazer.')) return;
        await this.apagar(chave, id);
      }
    } catch (err) { this.avisoErro(err); }
    this.renderAtual();
  },

  // ============================ Fase 2: Dashboard comercial ============================
  // Barras horizontais em CSS. Cada linha: { rotulo, valor, valor2 (opcional, camada mais clara por
  // baixo, ex.: valor total vs ponderado), texto, cor }. A escala é a do maior valor do conjunto.
  htmlBarras(linhas, vazio) {
    if (!linhas.length) return this.vazioHtml(vazio || 'Sem dados.');
    const max = Math.max(...linhas.map(l => Math.max(l.valor || 0, l.valor2 || 0)), 1);
    return `<div class="crm-barras">${linhas.map(l => `<div class="crm-barra-linha">
      <span class="crm-barra-rotulo" title="${escapeAttr(l.rotulo)}">${escapeHtml(l.rotulo)}</span>
      <span class="crm-barra-pista">
        ${l.valor2 != null ? `<i class="crm-barra-fundo" style="width:${Math.max(1, (l.valor2 / max) * 100)}%"></i>` : ''}
        <i class="crm-barra-cheia" style="width:${l.valor ? Math.max(1, (l.valor / max) * 100) : 0}%;${l.cor ? `background:${l.cor};` : ''}"></i>
      </span>
      <span class="crm-barra-texto">${escapeHtml(l.texto)}</span></div>`).join('')}</div>`;
  },
  rotuloMes(k) { const M = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']; return `${M[Number(k.slice(5, 7)) - 1]}/${k.slice(2, 4)}`; },
  renderDashboard(el) {
    const L = CrmLogica, f = this.filtros.dash, hoje = this.hoje();
    const per = L.periodoPreset(f.periodo, hoje);
    const meu = this.meuRecursoId();
    const tipos = this.tiposAtivos();
    const ops = this.d.oportunidades.filter(o => (!f.tipoId || o.tipo_id === f.tipoId) && (f.resp !== 'meus' || o.responsavel_id === meu));
    const abertas = L.resumoFunil(ops, this.idx.etapa).abertas;
    const fech = L.resumoFechadas(ops, this.idx.etapa, per.de, per.ate);
    const risco = L.emRisco(ops, this.idx.etapa, this.d.tarefas, hoje);
    const rotuloPer = { ano: 'este ano', '12m': 'últimos 12 meses', trimestre: 'este trimestre', todo: 'desde sempre' }[f.periodo];
    const kpi = (n, t) => `<div class="crm-kpi"><b>${n}</b><span>${t}</span></div>`;
    const kpis = `<div class="crm-kpis">
      ${kpi(abertas.n, 'em curso')}${kpi(this.euro(abertas.valor), 'valor em curso')}${kpi(this.euro(abertas.ponderado), 'valor ponderado')}
      ${kpi(`${fech.ganhas.n} · ${this.euro(fech.ganhas.valor)}`, 'ganhas, ' + rotuloPer)}${kpi(`${fech.perdidas.n} · ${this.euro(fech.perdidas.valor)}`, 'perdidas, ' + rotuloPer)}
      ${kpi(fech.conversao === null ? '—' : Math.round(fech.conversao * 100) + '%', 'conversão, ' + rotuloPer)}
      ${kpi(risco.length, 'a precisar de atenção')}${kpi(L.ganhasSemProjeto(ops, this.idx.etapa).length, 'ganhas sem projeto')}${kpi(L.ganhasSemComprovativo(ops, this.idx.etapa).length, 'ganhas sem comprovativo')}</div>`;
    const barra = `<div class="filters crm-barra">
      <label class="zoom-label">Tipo <select data-crm-filtro="dash.tipoId"><option value="">Todos</option>${this.opcoes(tipos, f.tipoId, t => t.nome)}</select></label>
      <label class="zoom-label">Período (ganhas/perdidas) <select data-crm-filtro="dash.periodo">${[['ano', 'Este ano'], ['12m', 'Últimos 12 meses'], ['trimestre', 'Este trimestre'], ['todo', 'Desde sempre']].map(([k, v]) => `<option value="${k}"${f.periodo === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="zoom-label">Responsável <select data-crm-filtro="dash.resp"><option value="todos"${f.resp === 'todos' ? ' selected' : ''}>Todos</option><option value="meus"${f.resp === 'meus' ? ' selected' : ''}>As minhas</option></select></label>
    </div>`;

    // Funil em curso, por etapa — um gráfico por tipo (cada tipo tem as suas etapas).
    const tiposAMostrar = f.tipoId ? tipos.filter(t => t.id === f.tipoId) : tipos;
    const funis = tiposAMostrar.map(t => {
      const linhas = L.pipelinePorEtapa(ops.filter(o => o.tipo_id === t.id), L.etapasDoTipo(this.d.etapas, t.id))
        .map(p => ({ rotulo: `${p.etapa.nome} (${Math.round(p.etapa.probabilidade)}%)`, valor: p.ponderado, valor2: p.valor, texto: `${p.n} · ${this.euro(p.valor)} → ${this.euro(p.ponderado)}` }));
      return `<h4 class="crm-h">${escapeHtml(t.nome)}</h4>${this.htmlBarras(linhas, 'Sem etapas.')}`;
    }).join('');

    const prev = L.previsaoPorMes(ops, this.idx.etapa, hoje);
    const linhasPrev = prev.meses.map(m => ({ rotulo: this.rotuloMes(m.mes), valor: m.ponderado, valor2: m.valor, texto: `${m.n} · ${this.euro(m.valor)} → ${this.euro(m.ponderado)}` }));
    if (prev.atrasadas.n) linhasPrev.unshift({ rotulo: 'Data ultrapassada', valor: prev.atrasadas.ponderado, valor2: prev.atrasadas.valor, texto: `${prev.atrasadas.n} · ${this.euro(prev.atrasadas.valor)} → ${this.euro(prev.atrasadas.ponderado)}`, cor: 'var(--vermelho)' });
    if (prev.semData.n) linhasPrev.push({ rotulo: 'Sem data', valor: prev.semData.ponderado, valor2: prev.semData.valor, texto: `${prev.semData.n} · ${this.euro(prev.semData.valor)} → ${this.euro(prev.semData.ponderado)}`, cor: 'var(--cinza-500)' });

    const porMes = L.fechadasPorMes(ops, this.idx.etapa, per.de, per.ate);
    const linhasFech = porMes.flatMap(m => [
      { rotulo: `${this.rotuloMes(m.mes)} ganhas`, valor: m.ganhas.valor, texto: `${m.ganhas.n} · ${this.euro(m.ganhas.valor)}`, cor: 'var(--verde)' },
      { rotulo: `${this.rotuloMes(m.mes)} perdidas`, valor: m.perdidas.valor, texto: `${m.perdidas.n} · ${this.euro(m.perdidas.valor)}`, cor: 'var(--vermelho)' }
    ]);
    const motivos = L.motivosDePerda(ops, this.idx.motivo, this.idx.etapa, per.de, per.ate)
      .map(m => ({ rotulo: m.nome, valor: m.n, texto: `${m.n} · ${this.euro(m.valor)}`, cor: 'var(--vermelho)' }));

    const listaRisco = risco.length ? `<div class="crm-lista">${risco.slice(0, 12).map(({ op, motivos: ms }) => {
      const c = this.idx.conta.get(op.conta_id);
      return `<div class="crm-item crm-item-linha crm-linha" data-crm-acao="abrir-op" data-id="${escapeAttr(op.id)}">
        <span class="crm-item-texto"><b>${escapeHtml(op.titulo)}</b> · ${escapeHtml(c ? c.nome : '—')}</span>
        <span class="crm-atrasada">${escapeHtml(ms.join(' · '))}</span><span class="hint">${this.euro(op.valor_estimado)} · ${escapeHtml(this._primeiroNome(op.responsavel_id))}</span></div>`;
    }).join('')}${risco.length > 12 ? `<p class="hint">+ ${risco.length - 12} outras.</p>` : ''}</div>` : this.vazioHtml('Nada a precisar de atenção. 🎉');

    // Top 10: oportunidades em curso e clientes, ambos por valor (os filtros de tipo e responsável aplicam-se).
    const topOps = L.topOportunidades(ops, this.idx.etapa, 10);
    const listaTopOps = topOps.length ? `<div class="crm-lista">${topOps.map((t, i) => {
      const c = this.idx.conta.get(t.op.conta_id), e = this.idx.etapa.get(t.op.etapa_id);
      return `<div class="crm-item crm-item-linha crm-linha" data-crm-acao="abrir-op" data-id="${escapeAttr(t.op.id)}">
        <span class="crm-top-n">${i + 1}</span>
        <span class="crm-item-texto"><b>${escapeHtml(t.op.titulo)}</b> · ${escapeHtml(c ? c.nome : '—')}<span class="hint"> · ${escapeHtml(e ? e.nome : '')} · ${escapeHtml(this._primeiroNome(t.op.responsavel_id))}</span></span>
        <span class="crm-top-valor"><b>${this.euro(t.valor)}</b><span class="hint">pond. ${this.euro(t.ponderado)}</span></span></div>`;
    }).join('')}</div>` : this.vazioHtml('Sem oportunidades em curso.');
    const topCli = L.topClientes(ops, this.idx.etapa, this.idx.conta, per.de, per.ate, 10);
    const listaTopCli = topCli.length ? `<div class="crm-lista">${topCli.map((t, i) => `<div class="crm-item crm-item-linha crm-linha"${t.contaId ? ` data-crm-acao="abrir-conta" data-id="${escapeAttr(t.contaId)}"` : ''}>
        <span class="crm-top-n">${i + 1}</span>
        <span class="crm-item-texto"><b>${escapeHtml(t.conta ? t.conta.nome : 'Sem conta')}</b><span class="hint"> · ${t.n} em curso${t.ganhasN ? ` · ganhas ${rotuloPer}: ${t.ganhasN} (${this.euro(t.ganhasValor)})` : ''}</span></span>
        <span class="crm-top-valor"><b>${this.euro(t.valor)}</b><span class="hint">pond. ${this.euro(t.ponderado)}</span></span></div>`).join('')}</div>` : this.vazioHtml('Sem clientes com oportunidades em curso.');

    // Atalho para pôr em dia, de uma vez, as datas de fecho que já passaram (ver abrirRevisaoFechos).
    const nFechosAtrasados = L.aFechar(ops, this.idx.etapa, hoje, 0).length;
    const botaoFechos = nFechosAtrasados ? `<p style="margin:0 0 8px;"><button type="button" class="btn btn-sm" data-crm-acao="rever-fechos" data-resp="${f.resp === 'meus' ? 'meus' : 'todos'}" title="Abre uma janela com todas estas oportunidades para escolheres a nova data de fecho de cada uma">📅 Rever as datas de fecho (${nFechosAtrasados} ultrapassada${nFechosAtrasados === 1 ? '' : 's'})</button></p>` : '';

    el.innerHTML = `${barra}${kpis}
      <div class="crm-grelha-dash">
        <section class="crm-painel"><h3>Top 10 oportunidades <span class="hint">(em curso, por valor)</span></h3>${listaTopOps}</section>
        <section class="crm-painel"><h3>Top 10 clientes <span class="hint">(valor em curso)</span></h3>${listaTopCli}</section>
        <section class="crm-painel"><h3>Funil em curso <span class="hint">(valor ponderado sobre o total)</span></h3>${funis || this.vazioHtml('Sem tipos.')}</section>
        <section class="crm-painel"><h3>Previsão de fecho <span class="hint">(em curso, por mês previsto)</span></h3>${this.htmlBarras(linhasPrev, 'Nada em curso.')}</section>
        <section class="crm-painel"><h3>Ganhas e perdidas por mês <span class="hint">(${rotuloPer})</span></h3>${this.htmlBarras(linhasFech, 'Ainda sem oportunidades fechadas neste período.')}</section>
        <section class="crm-painel"><h3>Motivos de perda <span class="hint">(${rotuloPer})</span></h3>${this.htmlBarras(motivos, 'Sem perdas neste período.')}</section>
        <section class="crm-painel"><h3>Ganhas sem projeto <span class="hint">(falta passar à execução)</span></h3>${this.htmlGanhasSemProjeto(ops)}</section>
        <section class="crm-painel"><h3>Ganhas sem comprovativo <span class="hint">(passadas por exceção: falta o documento)</span></h3>${this.htmlGanhasSemComprovativo(ops)}</section>
        <section class="crm-painel"><h3>Do ganho à entrega <span class="hint">(faturado vs vendido, ganhas ${rotuloPer})</span></h3>${(() => { const e = this.linhasEntrega(ops, per.de, per.ate); return this.htmlBarras(e.linhas, 'Sem projetos ligados a oportunidades ganhas neste período.') + (e.semPermissao ? `<p class="hint">${e.semPermissao} projeto(s) sem permissão para ver os números.</p>` : ''); })()}</section>
        <section class="crm-painel crm-painel-largo"><h3>A precisar de atenção</h3>${botaoFechos}${listaRisco}</section>
      </div>`;
  },

  // ============================ Fase 2: cartão no Início ============================
  // HTML do corpo do cartão "Comercial" do Início: as minhas oportunidades em curso e os meus
  // follow-ups mais próximos. As linhas levam à ficha respetiva (ver App.renderDashboard).
  htmlCartaoInicio() {
    if (this.erroCarga) return `<p class="hint">${escapeHtml(this.erroCarga)}</p>`;
    const meu = this.meuRecursoId(), hoje = this.hoje();
    const mais7 = DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(hoje), 7));
    const ops = this.d.oportunidades.filter(o => o.responsavel_id === meu && CrmLogica.categoriaDe(o, this.idx.etapa) === 'aberta')
      .sort((a, b) => String(a.data_prevista_fecho || '9999').localeCompare(String(b.data_prevista_fecho || '9999')));
    const tarefas = this.d.tarefas.filter(t => !t.concluida && t.responsavel_id === meu && (!t.data_limite || t.data_limite <= mais7))
      .sort((a, b) => String(a.data_limite || '9999').localeCompare(String(b.data_limite || '9999')));
    const linhaOp = o => { const c = this.idx.conta.get(o.conta_id), e = this.idx.etapa.get(o.etapa_id); const atr = o.data_prevista_fecho && o.data_prevista_fecho < hoje;
      return `<div class="dash-linha dash-linha-link" data-dash-crm="op|${escapeAttr(o.id)}"><span class="dash-linha-principal">${escapeHtml(o.titulo)}</span>
        <span class="dash-linha-sub">${escapeHtml(c ? c.nome : '—')} · ${escapeHtml(e ? e.nome : '')} · ${this.euro(o.valor_estimado)}${o.data_prevista_fecho ? ` · <span class="${atr ? 'crm-atrasada' : ''}">${this.data(o.data_prevista_fecho)}</span>` : ''}</span></div>`; };
    const linhaT = t => { const atr = t.data_limite && t.data_limite < hoje;
      return `<div class="dash-linha dash-linha-link" data-dash-crm="tarefa|${escapeAttr(t.id)}"><span class="dash-linha-principal">${escapeHtml(t.descricao)}</span>
        <span class="dash-linha-sub"><span class="${atr ? 'crm-atrasada' : ''}">${t.data_limite ? (atr ? '⚠ ' : '') + this.data(t.data_limite) : 'sem data'}</span></span></div>`; };
    const nFechos = CrmLogica.aFechar(this.d.oportunidades, this.idx.etapa, hoje, 0, meu).length;
    const botaoFechos = nFechos && this.podeEditar() ? `<p style="margin:8px 0 0;"><button type="button" class="btn btn-sm" data-dash-crm="rever|meus" title="Escolhe a nova data de fecho das tuas oportunidades com o fecho ultrapassado">📅 Rever as datas de fecho (${nFechos})</button></p>` : '';
    return `<p class="dash-sub"><b>Follow-ups</b> (atrasados e próximos 7 dias)</p>${tarefas.length ? tarefas.slice(0, 6).map(linhaT).join('') : '<p class="hint">Nenhum.</p>'}
      <p class="dash-sub" style="margin-top:8px;"><b>As minhas oportunidades em curso</b></p>${ops.length ? ops.slice(0, 5).map(linhaOp).join('') : '<p class="hint">Nenhuma.</p>'}
      ${ops.length > 5 ? `<p class="hint">+ ${ops.length - 5} no separador Oportunidades.</p>` : ''}${botaoFechos}`;
  },

  // ============================ Rever datas de fecho em lote ============================
  // Janela com TODAS as oportunidades em curso com a data prevista de fecho ultrapassada (ou, à escolha, também as que fecham nos
  // próximos 30 dias), cada uma com um campo para a nova data e atalhos (+1 semana, +1 mês, +3 meses). Só se grava o que tiver nova
  // data; a nova data tem de ser de hoje em diante (uma oportunidade que já fechou muda de etapa, não de data). inicial.resp: 'meus' | 'todos'.
  abrirRevisaoFechos(inicial) {
    if (!this.podeEditar()) return;
    const hoje = this.hoje(), meu = this.meuRecursoId();
    const est = { resp: inicial && inicial.resp === 'meus' ? 'meus' : 'todos', janela: '0', novas: {}, aGravar: false };
    const lista = () => CrmLogica.aFechar(this.d.oportunidades, this.idx.etapa, hoje, Number(est.janela), est.resp === 'meus' ? meu : null);
    const pendentes = () => Object.keys(est.novas).filter(id => est.novas[id]);
    App.abrirModal('Rever datas de fecho', '<div id="crmRevFechos"></div>', { largo: true, alteracoes: () => pendentes().length > 0 });
    const raiz = document.getElementById('crmRevFechos');
    const rodape = () => {
      const n = pendentes().length;
      const el = raiz.querySelector('[data-rev-contagem]'), btn = raiz.querySelector('[data-rev-guardar]');
      if (el) el.textContent = n ? `${n} data${n === 1 ? '' : 's'} por guardar` : 'Escolhe a nova data de cada oportunidade.';
      if (btn) btn.disabled = !n || est.aGravar;
    };
    const desenhar = () => {
      const ops = lista();
      const opt = (v, t, sel) => `<option value="${v}"${sel === v ? ' selected' : ''}>${t}</option>`;
      const linhas = ops.map(op => {
        const c = this.idx.conta.get(op.conta_id), e = this.idx.etapa.get(op.etapa_id);
        const atraso = CrmLogica.diasEntre(op.data_prevista_fecho, hoje);
        const nova = est.novas[op.id] || '';
        return `<tr data-id="${escapeAttr(op.id)}">
          <td><b>${escapeHtml(op.titulo)}</b><div class="hint" style="margin:0">${escapeHtml(c ? c.nome : '—')}</div></td>
          <td>${escapeHtml(e ? e.nome : '—')} <span class="hint">${Math.round(CrmLogica.probabilidadeDe(op, this.idx.etapa))}%</span></td>
          <td style="text-align:right;white-space:nowrap">${this.euro(op.valor_estimado)}</td>
          <td>${escapeHtml(this._primeiroNome(op.responsavel_id))}</td>
          <td style="white-space:nowrap"><span class="crm-atrasada">${this.data(op.data_prevista_fecho)}</span>${atraso > 0 ? `<div class="hint" style="margin:0">há ${atraso} dia${atraso === 1 ? '' : 's'}</div>` : '<div class="hint" style="margin:0">ainda a decorrer</div>'}</td>
          <td style="white-space:nowrap"><input type="date" data-rev-nova="${escapeAttr(op.id)}" min="${hoje}" value="${escapeAttr(nova)}" style="width:140px;"
            ${nova && nova < hoje ? ' class="crm-invalido"' : ''}>
            <span class="crm-rev-atalhos"><button type="button" class="btn btn-sm" data-rev-atalho="7" data-id="${escapeAttr(op.id)}" title="Daqui a uma semana">+1 sem</button><button type="button" class="btn btn-sm" data-rev-atalho="30" data-id="${escapeAttr(op.id)}" title="Daqui a 30 dias">+1 mês</button><button type="button" class="btn btn-sm" data-rev-atalho="90" data-id="${escapeAttr(op.id)}" title="Daqui a 90 dias">+3 meses</button></span></td></tr>`;
      }).join('');
      raiz.innerHTML = `<p class="hint" style="margin-top:0">Oportunidades em curso com o fecho previsto ${est.janela === '0' ? 'ultrapassado' : 'ultrapassado ou nos próximos 30 dias'}. Escolhe a nova data de cada uma (ou usa os atalhos) e guarda; as que deixares em branco ficam como estão.</p>
        <div class="filters crm-barra">
          <label class="zoom-label">De quem <select data-rev-resp>${opt('todos', 'Todos', est.resp)}${opt('meus', 'Os meus', est.resp)}</select></label>
          <label class="zoom-label">Mostrar <select data-rev-janela>${opt('0', 'Fecho ultrapassado', est.janela)}${opt('30', 'Ultrapassado + próximos 30 dias', est.janela)}</select></label>
          <label class="zoom-label">Mesma data para todas <input type="date" id="crmRevTodas" min="${hoje}" style="width:140px;"></label>
          <button type="button" class="btn btn-sm" data-rev-todas ${ops.length ? '' : 'disabled'}>Preencher todas</button>
        </div>
        ${ops.length ? `<div class="table-scroll" style="max-height:55vh;"><table class="tabela-crud"><thead><tr><th>Oportunidade</th><th>Etapa</th><th>Valor</th><th>Responsável</th><th>Fecho previsto</th><th>Nova data de fecho</th></tr></thead><tbody>${linhas}</tbody></table></div>`
          : '<p class="hint" style="margin:14px 0;">Nenhuma oportunidade nesta situação. 🎉</p>'}
        <div class="barra-guardar sem-estado">
          <button type="button" class="btn btn-primary" data-rev-guardar data-guardar disabled>Guardar datas</button>
          <button type="button" class="btn" data-rev-cancelar>Cancelar</button>
          <span class="hint" data-rev-contagem style="margin:0 0 0 auto"></span>
        </div>`;
      rodape();
    };
    const gravarTudo = async () => {
      if (est.aGravar) return;
      const ids = pendentes();
      if (ids.some(id => est.novas[id] < hoje)) { App.toast('A nova data tem de ser hoje ou posterior (corrige as datas assinaladas).'); desenhar(); return; }
      est.aGravar = true; rodape();
      let ok = 0; const erros = [];
      for (const id of ids) {
        const op = this.idx.op.get(id);
        if (!op) { delete est.novas[id]; continue; }
        try { await this.gravar('oportunidades', Object.assign({}, op, { data_prevista_fecho: est.novas[id] })); ok++; delete est.novas[id]; }
        catch (err) { erros.push(`${op.titulo}: ${this.msgErro(err)}`); }
      }
      est.aGravar = false;
      this.renderAtual();
      if (App.abaAtiva === 'dashboard') App.renderDashboard();
      if (erros.length) { App.toast(`${ok} atualizada${ok === 1 ? '' : 's'}; não foi possível gravar: ${erros.join(' · ')}`); desenhar(); return; }
      App.fecharModal();
      App.toast(`${ok} data${ok === 1 ? '' : 's'} de fecho atualizada${ok === 1 ? '' : 's'}.`);
    };
    raiz.addEventListener('change', ev => {
      const t = ev.target;
      if (t.matches('[data-rev-resp]')) { est.resp = t.value; desenhar(); }
      else if (t.matches('[data-rev-janela]')) { est.janela = t.value; desenhar(); }
      else if (t.matches('[data-rev-nova]')) {
        if (t.value) est.novas[t.dataset.revNova] = t.value; else delete est.novas[t.dataset.revNova];
        t.classList.toggle('crm-invalido', !!t.value && t.value < hoje);
        rodape();
      }
    });
    raiz.addEventListener('click', ev => {
      const b = ev.target.closest('button');
      if (!b || !raiz.contains(b)) return;
      if (b.dataset.revAtalho) {
        const nova = CrmLogica.somarDias(hoje, Number(b.dataset.revAtalho));
        est.novas[b.dataset.id] = nova;
        const campo = raiz.querySelector(`[data-rev-nova="${b.dataset.id}"]`);
        if (campo) { campo.value = nova; campo.classList.remove('crm-invalido'); }
        rodape();
      } else if ('revTodas' in b.dataset) {
        const d = (document.getElementById('crmRevTodas') || {}).value;
        if (!d) { App.toast('Escolhe primeiro a data a aplicar a todas.'); return; }
        if (d < hoje) { App.toast('A data tem de ser hoje ou posterior.'); return; }
        lista().forEach(op => { est.novas[op.id] = d; });
        desenhar();
      } else if ('revGuardar' in b.dataset) gravarTudo();
      else if ('revCancelar' in b.dataset) { if (!pendentes().length || confirm('Descartar as datas que escolheste e fechar?')) App.fecharModal(); }
    });
    desenhar();
  },
  // Abre uma ficha a partir de fora do módulo (cartão do Início): vai ao separador e abre-a quando os
  // dados estiverem carregados.
  async irPara(tipo, id) {
    if (tipo === 'rever') { this.abrirRevisaoFechos({ resp: id }); return; }   // janela de revisão das datas de fecho (cartão do Início)
    App.irParaAba(tipo === 'tarefa' ? 'crmFollowups' : 'crmOportunidades');
    try { await this.carregar(); } catch (e) { return; }
    if (tipo === 'tarefa') this.abrirTarefa(id); else this.abrirOportunidade(id);
  },

  // ============================ Fase 3: cruzamento com projetos ============================
  // Resumo de um projeto para o CRM. As horas e a faturação só se mostram a quem já as vê na app
  // (Administrador, gestor, consultor ou diretor do departamento do projeto — App.estouEnvolvidoEm): ter acesso
  // ao Comercial não dá acesso aos números internos dos projetos. Sem margem/custos, de propósito.
  resumoProjeto(p) {
    if (!App.estouEnvolvidoEm(p.id)) return { projeto: p, visivel: false };
    const orc = App.avaliarOrcamentoProjeto(p), prazo = App.avaliarPrazoProjeto(p);
    return {
      projeto: p, visivel: true, valorVendido: p.valorVendido || 0, horasVendidas: p.horasVendidas || 0, horasReais: orc.totalReal,
      eac: orc.eac, saldo: orc.saldoDisponivel, nivelHoras: orc.nivel, motivoHoras: orc.motivo,
      faturado: App.totalFaturadoProjeto(p), sobreFaturado: App.projetoSobreFaturado(p), prazo
    };
  },
  rotuloProjeto(p) { return App.rotuloProjetoCompleto(p); },
  horasFmt(h) { return `${(Math.round((Number(h) || 0) * 10) / 10).toLocaleString('pt-PT')}h`; },
  htmlNumerosProjeto(r) {
    if (!r.visivel) return '<p class="hint">Sem permissão para ver as horas e a faturação deste projeto.</p>';
    const kpi = (n, t, cor) => `<div class="crm-kpi"><b${cor ? ` style="color:${cor}"` : ''}>${n}</b><span>${t}</span></div>`;
    const cor = { verde: 'var(--verde)', amarelo: 'var(--amarelo)', vermelho: 'var(--vermelho)' };
    const horas = r.horasVendidas ? `${this.horasFmt(r.horasReais)} de ${this.horasFmt(r.horasVendidas)} (${Math.round(r.horasReais / r.horasVendidas * 100)}%)` : this.horasFmt(r.horasReais);
    const fat = r.valorVendido ? `${this.euro(r.faturado)} de ${this.euro(r.valorVendido)} (${Math.round(r.faturado / r.valorVendido * 100)}%)` : this.euro(r.faturado);
    return `<div class="crm-kpis">
      ${kpi(horas, 'horas reais' + (r.horasVendidas ? ' / vendidas' : ''), cor[r.nivelHoras])}
      ${r.horasVendidas ? kpi(this.horasFmt(r.eac), 'reprevisão (EAC)') : ''}
      ${kpi(fat, 'faturado' + (r.valorVendido ? ' / vendido' : ''), r.sobreFaturado ? 'var(--vermelho)' : '')}
      ${kpi(Math.round(r.prazo.progresso || 0) + '%', 'concluído', cor[r.prazo.nivel])}
    </div>${r.motivoHoras && r.nivelHoras !== 'verde' && r.nivelHoras !== 'neutro' ? `<p class="hint">Horas: ${escapeHtml(r.motivoHoras)}</p>` : ''}${r.prazo.motivo && r.prazo.nivel !== 'verde' && r.prazo.nivel !== 'neutro' ? `<p class="hint">Prazo: ${escapeHtml(r.prazo.motivo)}</p>` : ''}`;
  },
  // Salta para o Gantt do projeto. Se havia uma janela do CRM aberta (conta, oportunidade…), guarda-a — com a pilha que tinha —
  // para o botão "↩ Voltar a…" da barra de cima a repor, sem ter de pesquisar outra vez.
  abrirProjetoNoGantt(id) {
    const atual = this.vistaAberta();
    if (atual) App.empurrarRetorno({ rotulo: atual.rotulo, aba: App.abaAtiva, reabrir: atual.reabrir, pilha: this.pilha.slice() });
    App.fecharModal();
    App.abrirProjetoNoGantt(id, { semRetorno: !!atual });
  },

  // Ficha da oportunidade: o projeto ligado (ou a forma de o ligar, se já foi ganha).
  secProjetoDaOp(raiz, opId) {
    const op = this.idx.op.get(opId);
    if (!op) return;
    const p = op.projeto_id && App.state.projetos[op.projeto_id];
    if (p) {
      const r = this.resumoProjeto(p);
      const validado = typeof Orc !== 'undefined' ? Orc.validadoDaOportunidade(op.id) : null;
      const jaUsa = !!(validado && p.orcamentoBase && p.orcamentoBase.orcamentoId === validado.id);
      const linhaOrc = validado ? `<p class="hint" style="margin:6px 0;">Orçamento validado: <b>v${validado.versao}</b> (${this.euro(validado.total)}). ${jaUsa ? '✔ O projeto usa-o como base da faturação.' : ''}</p>` : '';
      const botaoOrc = validado && !jaUsa && App.possoEditarProjeto(p.id) ? '<button type="button" class="btn btn-sm" data-sec-acao="usar-orc" title="Copia o valor, as horas e as rubricas do orçamento validado para o projeto">Usar este orçamento no projeto</button>' : '';
      raiz.innerHTML = `<div class="crm-item"><div class="crm-item-linha"><span class="crm-item-texto"><b>${escapeHtml(this.rotuloProjeto(p))}</b></span><span class="crm-badge">${escapeHtml(p.estado || '')}</span></div>
        <p class="hint" style="margin:2px 0 6px;">${this.data(p.dataInicio)} a ${this.data(p.dataFim)}${p.gestorId ? ` · Gestor: ${escapeHtml(App.nomesGestoresProjeto(p))}` : ''}</p>${this.htmlNumerosProjeto(r)}</div>
        ${linhaOrc}${botaoOrc}
        ${App.possoVerProjeto(p.id) ? '<button type="button" class="btn btn-sm" data-sec-acao="abrir">Abrir no Gantt</button>' : ''}
        <button type="button" class="btn btn-sm btn-danger" data-sec-acao="desligar" title="Só desfaz a ligação — o projeto não é apagado">Desligar</button>`;
      this.ligarAcoes(raiz, {
        'usar-orc': async () => {
          try {
            const base = await Orc.carregarBase(validado.id);
            const f = v => (Number(v) || 0).toLocaleString('pt-PT', { maximumFractionDigits: 1 });
            if (!confirm(`Usar o orçamento v${base.versao} no projeto?
Valor vendido: ${f(p.valorVendido)} € → ${f(base.total)} €
Horas vendidas: ${f(p.horasVendidas)} h → ${f(base.horas)} h
A previsão de faturas "por rubricas" passa a usar este orçamento.`)) return;
            p.valorVendido = base.total; p.horasVendidas = base.horas; p.orcamentoBase = base;
            App.persist(); App.renderTudo();
            App.toast('Projeto atualizado com o orçamento validado.');
            this.secProjetoDaOp(raiz, opId);
          } catch (err) { this.avisoErro(err); }
        },
        abrir: () => this.abrirProjetoNoGantt(p.id),
        desligar: async () => {
          if (!confirm('Desligar este projeto da oportunidade? O projeto não é apagado.')) return;
          try { await this.gravar('oportunidades', Object.assign({}, op, { projeto_id: null })); this.renderAtual(); this.secProjetoDaOp(raiz, opId); } catch (err) { this.avisoErro(err); }
        }
      });
      return;
    }
    const conta = this.idx.conta.get(op.conta_id);
    const s = CrmLogica.sugerirProjetos(op, conta, this.d.propostas, this.d.oportunidades, Object.values(App.state.projetos));
    const ordenar = (l) => l.sort((a, b) => this.rotuloProjeto(a.projeto).localeCompare(this.rotuloProjeto(b.projeto), 'pt'));
    const opt = (x) => `<option value="${escapeAttr(x.projeto.id)}">${escapeHtml(this.rotuloProjeto(x.projeto))}${x.motivo ? ` — ${x.motivo}` : ''}</option>`;
    raiz.innerHTML = `<p class="hint">Esta oportunidade ganha ainda não tem projeto.${this.souAdmin() ? ' Cria-o no botão "Criar projeto" acima, ou liga um que já exista.' : ' O Administrador cria o projeto; se já existe, liga-o aqui.'}</p>
      ${s.sugeridos.length + s.outros.length ? `<div class="crm-inline-form"><select id="opLigarProj"><option value="">Escolhe um projeto existente…</option>${ordenar(s.sugeridos).map(opt).join('')}${s.sugeridos.length && s.outros.length ? '<option disabled>──────────</option>' : ''}${ordenar(s.outros).map(opt).join('')}</select>
        <button type="button" class="btn btn-sm" data-sec-acao="ligar">Ligar</button></div>` : '<p class="hint">Não há projetos livres para ligar.</p>'}`;
    this.ligarAcoes(raiz, {
      ligar: async () => {
        const id = raiz.querySelector('#opLigarProj').value;
        if (!id) { App.toast('Escolhe primeiro o projeto.'); return; }
        try { await this.gravar('oportunidades', Object.assign({}, op, { projeto_id: id })); this.renderAtual(); this.secProjetoDaOp(raiz, opId); } catch (err) { this.avisoErro(err); }
      }
    });
  },

  // Ficha da conta: todos os projetos desta conta, com totais.
  secProjetosDaConta(raiz, contaId) {
    const conta = this.idx.conta.get(contaId);
    if (!conta) return;
    const lista = CrmLogica.projetosDaConta(conta, this.d.oportunidades, Object.values(App.state.projetos));
    if (!lista.length) { raiz.innerHTML = this.vazioHtml('Sem projetos associados (por oportunidade ganha, ou pelo nome do cliente nos projetos).'); return; }
    const resumos = lista.map(x => Object.assign(this.resumoProjeto(x.projeto), { origem: x.origem, op: x.op }));
    const t = CrmLogica.totaisProjetos(resumos);
    const semPerm = t.n - t.nVisiveis;
    const totais = `<p class="hint" style="margin:0 0 6px;"><b>${t.n} projeto(s)</b>${t.nVisiveis ? ` · vendido ${this.euro(t.valorVendido)} · faturado ${this.euro(t.faturado)} · horas ${this.horasFmt(t.horasReais)}${t.horasVendidas ? ` de ${this.horasFmt(t.horasVendidas)}` : ''}` : ''}${semPerm ? ` · ${semPerm} sem permissão para ver os números` : ''}</p>`;
    raiz.innerHTML = `${totais}<div class="crm-lista">${resumos.map(r => {
      const nums = r.visivel ? `${this.euro(r.faturado)} / ${this.euro(r.valorVendido)} · ${this.horasFmt(r.horasReais)}${r.horasVendidas ? ' / ' + this.horasFmt(r.horasVendidas) : ''}` : 'números reservados';
      return `<div class="crm-item crm-item-linha"><span class="crm-item-texto"><b>${escapeHtml(this.rotuloProjeto(r.projeto))}</b> · ${escapeHtml(r.projeto.estado || '')}
        ${r.origem === 'oportunidade' ? `<span class="crm-badge" title="Ligado à oportunidade">via ${escapeHtml(r.op.titulo)}</span>` : (r.origem === 'conta' ? '<span class="crm-badge" title="Esta conta é o cliente do projeto">cliente</span>' : '<span class="crm-badge" title="Mesmo nome de cliente; o projeto ainda não tem a conta associada">pelo nome</span>')}</span>
        <span class="hint">${nums}</span>${App.possoVerProjeto(r.projeto.id) ? `<button type="button" class="btn btn-sm" data-sec-acao="abrir" data-id="${escapeAttr(r.projeto.id)}">Abrir</button>` : ''}</div>`;
    }).join('')}</div>`;
    this.ligarAcoes(raiz, { abrir: b => this.abrirProjetoNoGantt(b.dataset.id) });
  },

  // Dashboard: ganhas ainda sem projeto, e a entrega (faturado vs vendido) das ganhas já com projeto.
  htmlGanhasSemProjeto(ops) {
    const lista = CrmLogica.ganhasSemProjeto(ops, this.idx.etapa);
    if (!lista.length) return this.vazioHtml('Todas as oportunidades ganhas têm projeto. 👌');
    return `<div class="crm-lista">${lista.slice(0, 10).map(o => {
      const c = this.idx.conta.get(o.conta_id);
      return `<div class="crm-item crm-item-linha crm-linha" data-crm-acao="abrir-op" data-id="${escapeAttr(o.id)}">
        <span class="crm-item-texto"><b>${escapeHtml(o.titulo)}</b> · ${escapeHtml(c ? c.nome : '—')}</span>
        <span class="hint">${this.euro(o.valor_estimado)}${o.data_fecho ? ' · ganha em ' + this.data(o.data_fecho) : ''}</span></div>`;
    }).join('')}${lista.length > 10 ? `<p class="hint">+ ${lista.length - 10} outras.</p>` : ''}</div>`;
  },
  // Dashboard: as ganhas passadas por exceção — quem as passou, quando e porquê — até se juntar o documento.
  htmlGanhasSemComprovativo(ops) {
    const lista = CrmLogica.ganhasSemComprovativo(ops, this.idx.etapa);
    if (!lista.length) return this.vazioHtml('Todas as ganhas passaram com comprovativo. 👌');
    return `<div class="crm-lista">${lista.slice(0, 10).map(o => {
      const c = this.idx.conta.get(o.conta_id);
      return `<div class="crm-item crm-item-linha crm-linha" data-crm-acao="abrir-op" data-id="${escapeAttr(o.id)}" title="${escapeAttr(o.ganho_excecao_motivo || '')}">
        <span class="crm-item-texto"><b>${escapeHtml(o.titulo)}</b> · ${escapeHtml(c ? c.nome : '—')}<br><span class="hint">«${escapeHtml(o.ganho_excecao_motivo || '')}»</span></span>
        <span class="hint">${this.euro(o.valor_estimado)} · ${escapeHtml(o.ganho_por_nome || '?')}${o.ganho_em ? ' · ' + this.data(String(o.ganho_em).slice(0, 10)) : ''}</span></div>`;
    }).join('')}${lista.length > 10 ? `<p class="hint">+ ${lista.length - 10} outras.</p>` : ''}</div>`;
  },
  linhasEntrega(ops, de, ate) {
    const ganhas = ops.filter(o => CrmLogica.categoriaDe(o, this.idx.etapa) === 'ganha' && o.projeto_id && App.state.projetos[o.projeto_id] && CrmLogica._dentro(o.data_fecho, de, ate));
    const resumos = ganhas.map(o => this.resumoProjeto(App.state.projetos[o.projeto_id]));
    const visiveis = resumos.filter(r => r.visivel).sort((a, b) => b.valorVendido - a.valorVendido).slice(0, 10);
    return {
      linhas: visiveis.map(r => ({
        rotulo: App.rotuloProjetoCompleto(r.projeto), valor: r.faturado, valor2: r.valorVendido,
        texto: `${this.euro(r.faturado)} de ${this.euro(r.valorVendido)} faturado · ${this.horasFmt(r.horasReais)}${r.horasVendidas ? ' de ' + this.horasFmt(r.horasVendidas) : ''}`
      })),
      semPermissao: resumos.length - resumos.filter(r => r.visivel).length
    };
  },

  // ============================ Fase 2: gravar em lote ============================
  async gravarLote(chave, linhas) {
    const TAM = 200;
    for (let i = 0; i < linhas.length; i += TAM) {
      const parte = linhas.slice(i, i + TAM).map(l => {
        const r = Object.assign({}, l);
        if (!r.id) r.id = crypto.randomUUID();
        if (this.COM_ATUALIZADO_EM.includes(chave)) r.atualizado_em = new Date().toISOString();
        return r;
      });
      const { error } = await supabaseClient.from(this.TABELAS[chave]).upsert(parte);
      if (error) throw error;
    }
  },

  // ============================ Fase 2: importar contas / contactos (Excel ou CSV) ============================
  async lerFicheiro(ficheiro) {
    const buf = await ficheiro.arrayBuffer();
    if (/\.(csv|txt)$/i.test(ficheiro.name)) {
      let texto;
      try { texto = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { texto = new TextDecoder('windows-1252').decode(buf); }
      return { folhas: [{ nome: ficheiro.name, matriz: CrmLogica.parseCsv(texto) }] };
    }
    if (typeof XLSX === 'undefined') await App.carregarScript('lib/xlsx.full.min.js');
    const wb = XLSX.read(buf, { type: 'array' });
    return { folhas: wb.SheetNames.map(n => ({ nome: n, matriz: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' }).filter(l => l.some(c => String(c).trim() !== '')) })) };
  },
  abrirImportacao(tipo) {
    const nomes = { contas: ['Importar contas', 'conta'], contactos: ['Importar contactos', 'contacto'], oportunidades: ['Importar oportunidades', 'oportunidade'] }[tipo];
    this.abrir(nomes[0], `
      <p class="hint" style="margin:0 0 8px;">Escolhe um ficheiro Excel (.xlsx/.xls) ou CSV com <b>uma linha de cabeçalho</b> e uma linha por ${nomes[1]}. Podes exportar do teu CRM atual (ex.: SuiteCRM). A seguir associas as colunas aos campos e vês uma pré-visualização — <b>nada é gravado até confirmares</b>.</p>
      <label>Ficheiro <input type="file" id="impFicheiro" accept=".xlsx,.xls,.csv,.txt"></label>
      <div id="impPasso"></div>`, true);
    const m = this.corpo();
    m.querySelector('#impFicheiro').addEventListener('change', async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      const passo = m.querySelector('#impPasso');
      passo.innerHTML = this.vazioHtml('A ler o ficheiro…');
      try {
        const lido = await this.lerFicheiro(f);
        const folhas = lido.folhas.filter(x => x.matriz.length > 1);
        if (!folhas.length) { passo.innerHTML = '<p class="hint" style="color:var(--vermelho);">O ficheiro não tem linhas de dados (só o cabeçalho, ou está vazio).</p>'; return; }
        this.passoMapeamento(passo, tipo, folhas);
      } catch (err) { console.error(err); passo.innerHTML = `<p class="hint" style="color:var(--vermelho);">Não consegui ler o ficheiro: ${escapeHtml(err.message || err)}</p>`; }
    });
  },
  passoMapeamento(raiz, tipo, folhas) {
    const ehConta = tipo === 'contas', ehOp = tipo === 'oportunidades';
    const campos = ehConta ? CrmLogica.CAMPOS_CONTA : ehOp ? CrmLogica.CAMPOS_OPORTUNIDADE : CrmLogica.CAMPOS_CONTACTO;
    let folha = folhas[0];
    const desenhar = () => {
      const cab = folha.matriz[0].map(c => String(c));
      const mapa = CrmLogica.autoMapear(cab, campos);
      const opcoesCol = sel => `<option value="-1">— não importar —</option>${cab.map((c, i) => `<option value="${i}"${i === sel ? ' selected' : ''}>${escapeHtml(c || `(coluna ${i + 1})`)}</option>`).join('')}`;
      raiz.innerHTML = `
        ${folhas.length > 1 ? `<label>Folha <select id="impFolha">${folhas.map((f, i) => `<option value="${i}"${f === folha ? ' selected' : ''}>${escapeHtml(f.nome)} (${f.matriz.length - 1} linhas)</option>`).join('')}</select></label>` : `<p class="hint">${folha.matriz.length - 1} linhas de dados.</p>`}
        <h4 class="crm-h">Associar colunas</h4>
        <div class="crm-mapa">${campos.map(c => `<label><span class="rotulo-campo">${c.obrig ? '<span class="obrig">*</span> ' : ''}${escapeHtml(c.rotulo)}</span><select data-imp-campo="${c.k}">${opcoesCol(mapa[c.k])}</select></label>`).join('')}</div>
        ${ehConta
          ? `<label style="margin-top:8px;">Estado das contas sem essa informação <select id="impEstado"><option value="prospeto">Prospeto</option><option value="ativo">Ativo</option><option value="inativo">Inativo</option></select></label>`
          : `<label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;margin-top:8px;"><input type="checkbox" id="impCriarContas" checked> Criar a conta quando ainda não existir</label>`}
        ${!ehOp ? `<label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" id="impAtualizar" checked> Atualizar ${ehConta ? 'as contas' : 'os contactos'} que já existem — só os campos que o ficheiro traz e são diferentes (um campo vazio nunca apaga)</label>` : ''}
        ${ehOp ? `<label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" id="impAtualizar" checked> Atualizar as oportunidades que já existem (mesma conta e título) — só os campos que o ficheiro traz e são diferentes</label>
          <label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" id="impFollowups" checked> Criar um follow-up (sem data) com o "Próximo passo", nas oportunidades em curso</label>
          <label style="margin-top:4px;">Formato das datas <select id="impFormatoData"><option value="auto">Detetar automaticamente</option><option value="mdy">Mês/Dia/Ano (SuiteCRM em inglês)</option><option value="dmy">Dia/Mês/Ano</option><option value="ymd">Ano-Mês-Dia</option></select></label>` : ''}
        <div class="crm-acoes-form"><button class="btn btn-primary" id="impPrever">Pré-visualizar</button></div>
        <div id="impPrevia"></div>`;
      const fsel = raiz.querySelector('#impFolha');
      if (fsel) fsel.addEventListener('change', () => { folha = folhas[Number(fsel.value)]; desenhar(); });
      raiz.querySelector('#impPrever').addEventListener('click', () => {
        const mp = {};
        raiz.querySelectorAll('[data-imp-campo]').forEach(s => { mp[s.dataset.impCampo] = Number(s.value); });
        const faltam = campos.filter(c => c.obrig && mp[c.k] < 0);
        if (faltam.length) { raiz.querySelector('#impPrevia').innerHTML = `<p class="hint" style="color:var(--vermelho);">Associa pelo menos: ${faltam.map(c => escapeHtml(c.rotulo)).join(', ')}.</p>`; return; }
        if (ehConta) this.previaContas(raiz.querySelector('#impPrevia'), folha.matriz, mp, raiz.querySelector('#impEstado').value, raiz.querySelector('#impAtualizar').checked);
        else if (ehOp) this.previaOportunidades(raiz.querySelector('#impPrevia'), folha.matriz, mp, { criarContas: raiz.querySelector('#impCriarContas').checked, criarFollowups: raiz.querySelector('#impFollowups').checked, atualizarExistentes: raiz.querySelector('#impAtualizar').checked, formatoData: raiz.querySelector('#impFormatoData').value });
        else this.previaContactos(raiz.querySelector('#impPrevia'), folha.matriz, mp, raiz.querySelector('#impCriarContas').checked, raiz.querySelector('#impAtualizar').checked);
      });
    };
    desenhar();
  },
  // ---------- Importar oportunidades (ex.: exportação do SuiteCRM) ----------
  // O passo de mapeamento é o mesmo das contas/contactos; aqui acrescentam-se as opções específicas e
  // duas tabelas de correspondência (tipo do ficheiro → tipo novo; etapa do ficheiro → etapa nova) já
  // com sugestão automática, que o utilizador pode corrigir antes de confirmar.
  previaOportunidades(raiz, matriz, mapa, opts) {
    const D = this.d;
    const tiposAtivos = D.tipos.filter(t => t.ativo !== false);
    const formato = opts.formatoData === 'auto' ? CrmLogica.detectarFormatoData(matriz.slice(1).map(l => CrmLogica._cel(l, mapa.fecho))) : opts.formatoData;
    const comb = CrmLogica.combinacoesOportunidades(matriz, mapa, D.tipos, D.etapas, formato);
    const mapaTipos = {}, mapaEtapas = {}, motivoPadrao = {};
    const sugerirEtapa = (e, tipoId) => (CrmLogica.mapearEtapa(e.texto, e.prob, CrmLogica.etapasDoTipo(D.etapas, tipoId, true)) || {}).id || '';
    comb.tipos.forEach(t => { mapaTipos[t.texto] = t.tipoId || ''; });
    const reSugerir = (textoTipo) => comb.etapas.filter(e => e.tipoTexto === textoTipo).forEach(e => { mapaEtapas[e.tipoTexto + '|' + e.texto] = mapaTipos[textoTipo] ? sugerirEtapa(e, mapaTipos[textoTipo]) : ''; });
    comb.tipos.forEach(t => reSugerir(t.texto));
    const rotuloTxt = s => s || '(vazio)';
    raiz.innerHTML = `
      <h4 class="crm-h">Correspondência com o funil</h4>
      <p class="hint" style="margin:0 0 6px;">Confirma como cada tipo e cada etapa do ficheiro passam para o novo funil (já vão sugeridos).</p>
      <div id="impCorresp"></div>
      <div id="impResultado"></div>`;
    const desenharCorresp = () => {
      const optTipos = sel => `<option value="">— sem correspondência —</option>${tiposAtivos.map(t => `<option value="${escapeAttr(t.id)}"${t.id === sel ? ' selected' : ''}>${escapeHtml(t.nome)}</option>`).join('')}`;
      const optEtapas = (tipoId, sel) => `<option value="">— sem correspondência —</option>${CrmLogica.etapasDoTipo(D.etapas, tipoId, true).map(e => `<option value="${escapeAttr(e.id)}"${e.id === sel ? ' selected' : ''}>${escapeHtml(e.nome)} (${e.categoria === 'ganha' ? 'ganha' : e.categoria === 'perdida' ? 'perdida' : e.probabilidade + '%'})</option>`).join('')}`;
      const temPerdida = comb.etapas.some(e => { const et = this.idx.etapa.get(mapaEtapas[e.tipoTexto + '|' + e.texto]); return et && et.categoria === 'perdida'; });
      raiz.querySelector('#impCorresp').innerHTML = `
        <div class="table-scroll"><table class="tabela-crud"><thead><tr><th>Tipo no ficheiro</th><th></th><th>Tipo na app</th></tr></thead><tbody>
          ${comb.tipos.map((t, i) => `<tr><td>${escapeHtml(rotuloTxt(t.texto))}</td><td class="hint">${t.n}×</td><td><select data-imp-tipo="${i}">${optTipos(mapaTipos[t.texto])}</select></td></tr>`).join('')}
        </tbody></table></div>
        <div class="table-scroll" style="margin-top:8px;"><table class="tabela-crud"><thead><tr><th>Tipo</th><th>Etapa no ficheiro</th><th></th><th>Etapa na app</th></tr></thead><tbody>
          ${comb.etapas.map((e, i) => `<tr><td>${escapeHtml(rotuloTxt(e.tipoTexto))}</td><td>${escapeHtml(rotuloTxt(e.texto))}${e.prob !== '' ? ` <span class="hint">(${escapeHtml(e.prob)}%)</span>` : ''}</td><td class="hint">${e.n}×</td><td><select data-imp-etapa="${i}"${mapaTipos[e.tipoTexto] ? '' : ' disabled'}>${optEtapas(mapaTipos[e.tipoTexto], mapaEtapas[e.tipoTexto + '|' + e.texto])}</select></td></tr>`).join('')}
        </tbody></table></div>
        ${temPerdida ? `<div style="margin-top:8px;"><b>Motivo de perda para as oportunidades perdidas</b> <span class="hint">(o ficheiro antigo não o indica; podes deixar em branco e preencher depois)</span>
          ${comb.tipos.filter(t => mapaTipos[t.texto]).map(t => `<label>${escapeHtml(this.idx.tipo.get(mapaTipos[t.texto]).nome)} <select data-imp-motivo="${escapeAttr(mapaTipos[t.texto])}"><option value="">— em branco —</option>${D.motivos.filter(m => m.tipo_id === mapaTipos[t.texto] && m.ativo !== false).map(m => `<option value="${escapeAttr(m.id)}"${motivoPadrao[mapaTipos[t.texto]] === m.id ? ' selected' : ''}>${escapeHtml(m.nome)}</option>`).join('')}</select></label>`).join('')}</div>` : ''}`;
      raiz.querySelectorAll('[data-imp-tipo]').forEach(s => s.addEventListener('change', () => {
        const t = comb.tipos[Number(s.dataset.impTipo)];
        mapaTipos[t.texto] = s.value; reSugerir(t.texto); desenharCorresp(); desenharResultado();
      }));
      raiz.querySelectorAll('[data-imp-etapa]').forEach(s => s.addEventListener('change', () => {
        const e = comb.etapas[Number(s.dataset.impEtapa)];
        mapaEtapas[e.tipoTexto + '|' + e.texto] = s.value; desenharResultado();
      }));
      raiz.querySelectorAll('[data-imp-motivo]').forEach(s => s.addEventListener('change', () => { motivoPadrao[s.dataset.impMotivo] = s.value || null; desenharResultado(); }));
    };
    const desenharResultado = () => {
      const alvo = raiz.querySelector('#impResultado');
      const r = CrmLogica.prepararOportunidades(matriz, mapa, {
        contas: D.contas, oportunidades: D.oportunidades, tipos: D.tipos, etapas: D.etapas,
        recursos: App.state.recursos, projetos: Object.values(App.state.projetos), tarefas: D.tarefas
      }, { formatoData: formato, criarContas: opts.criarContas, criarFollowups: opts.criarFollowups, atualizarExistentes: opts.atualizarExistentes, mapaTipos, mapaEtapas, motivoPadrao });
      const nomeEtapa = id => (this.idx.etapa.get(id) || {}).nome || '—';
      // Texto legível de uma alteração ("valor: 8 100 € → 12 600 €").
      const nomeResp = id => id ? this.recursoNome(id) : '—';
      const rotulos = {
        tipo_id: ['tipo', v => (this.idx.tipo.get(v) || {}).nome || '—'], etapa_id: ['etapa', nomeEtapa], valor_estimado: ['valor', v => this.euro(v)],
        data_prevista_fecho: ['fecho previsto', v => v ? this.data(v) : '—'], responsavel_id: ['responsável', nomeResp], origem: ['origem', v => v || '—'],
        descricao: ['descrição', () => 'atualizada'], referencia_giaf: ['ref. GIAF', v => v || '—'], projeto_id: ['projeto', v => { const p = App.state.projetos[v]; return p ? this.rotuloProjeto(p) : '—'; }]
      };
      const textoMudanca = m => { const [nome, f] = rotulos[m.k] || [m.k, v => v]; return m.k === 'descricao' ? 'descrição atualizada' : `${nome}: ${f(m.de)} → ${f(m.para)}`; };
      alvo.innerHTML = `<h4 class="crm-h">Pré-visualização</h4>
        <div class="crm-kpis"><div class="crm-kpi"><b>${r.novas.length}</b><span>oportunidades a criar</span></div>${opts.atualizarExistentes ? `<div class="crm-kpi"><b>${r.atualizar.length}</b><span>a atualizar</span></div><div class="crm-kpi"><b>${r.iguais}</b><span>já iguais (sem alterações)</span></div>` : ''}<div class="crm-kpi"><b>${r.contasACriar.length}</b><span>contas novas a criar</span></div><div class="crm-kpi"><b>${r.followups}</b><span>follow-ups a criar</span></div><div class="crm-kpi"><b>${r.duplicadas.length}</b><span>duplicadas (ignoradas)</span></div><div class="crm-kpi"><b>${r.semConta.length + r.invalidas.length}</b><span>ignoradas por problemas</span></div></div>
        ${(() => { const g = id => (this.idx.etapa.get(id) || {}).categoria === 'ganha'; const n = r.novas.filter(o => g(o.etapa_id)).length + r.atualizar.filter(u => u.patch.etapa_id && g(u.patch.etapa_id) && !g(u.op.etapa_id)).length;
          return n ? `<p class="hint" style="color:var(--vermelho);">⚠ ${n} oportunidade(s) entram já ganhas: ficam como "ganha sem comprovativo" (exceção registada em teu nome) até juntares o documento.</p>` : ''; })()}
        ${r.novas.length ? `<div class="table-scroll" style="max-height:220px;"><table class="tabela-crud"><thead><tr><th>Oportunidade</th><th>Conta</th><th>Etapa</th><th>Valor</th><th>Fecho</th></tr></thead><tbody>${r.novas.slice(0, 8).map(o => `<tr><td>${escapeHtml(o.titulo)}</td><td>${escapeHtml(o.conta_id ? (this.idx.conta.get(o.conta_id) || {}).nome : o.conta_ref.nome + ' (nova)')}</td><td>${escapeHtml(nomeEtapa(o.etapa_id))}</td><td>${escapeHtml(this.euro(o.valor_estimado))}</td><td>${escapeHtml(o.data_prevista_fecho || '—')}</td></tr>`).join('')}</tbody></table></div>${r.novas.length > 8 ? `<p class="hint">Amostra das primeiras 8 de ${r.novas.length}.</p>` : ''}` : ''}
        ${r.atualizar.length ? `<h4 class="crm-h">Oportunidades que já existem e vão ser atualizadas</h4>
          <p class="hint" style="margin:0 0 4px;">Desmarca as que não queres tocar. As que reabrem uma oportunidade já ganha/perdida vêm desmarcadas.</p>
          <div class="table-scroll" style="max-height:240px;"><table class="tabela-crud"><thead><tr><th></th><th>Oportunidade</th><th>Alterações</th></tr></thead><tbody>${r.atualizar.map((u, i) => `<tr${u.reabre ? ' style="background:rgba(220,38,38,.08)"' : ''}><td><input type="checkbox" data-imp-upd="${i}"${u.reabre ? '' : ' checked'}></td>
            <td>${escapeHtml(u.titulo)}<br><span class="hint">${escapeHtml((this.idx.conta.get(u.op.conta_id) || {}).nome || '')} · linha ${u.linha}</span></td>
            <td>${u.mudancas.map(m => escapeHtml(textoMudanca(m))).join('<br>')}${u.reabre ? '<br><b style="color:var(--vermelho)">⚠ reabre uma oportunidade já fechada</b>' : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${this.htmlProblemas('Sem conta correspondente', r.semConta, d => `Linha ${d.linha}: ${d.titulo} (conta "${d.conta}" não existe)`)}
        ${this.htmlProblemas('Duplicadas', r.duplicadas, d => `Linha ${d.linha}: ${d.titulo}`)}
        ${this.htmlProblemas('Avisos', r.avisos, d => `Linha ${d.linha}: ${d.motivo}`)}
        ${this.htmlProblemas('Inválidas', r.invalidas, d => `Linha ${d.linha}: ${d.motivo}`)}
        <div class="crm-acoes-form"><button class="btn btn-primary" id="impConfirmar"${r.novas.length || r.atualizar.length || r.followupsExistentes.length ? '' : ' disabled'}>Importar ${r.novas.length} novas${r.atualizar.length ? ` e atualizar ${r.atualizar.length}` : ''}</button></div>`;
      const b = alvo.querySelector('#impConfirmar');
      b.addEventListener('click', async () => {
        b.disabled = true; b.textContent = 'A importar…';
        try {
          const escolhidas = new Set([...alvo.querySelectorAll('[data-imp-upd]')].filter(c => c.checked).map(c => Number(c.dataset.impUpd)));
          const aAtualizar = r.atualizar.filter((u, i) => escolhidas.has(i));
          const novasContas = r.contasACriar.map(c => Object.assign({ id: crypto.randomUUID(), setor: '', dimensao: '', morada: '', website: '', estado: 'prospeto', notas: '', responsavel_id: null }, c));
          const idConta = new Map(r.contasACriar.map((c, i) => [c, novasContas[i].id]));
          if (novasContas.length) await this.gravarLote('contas', novasContas);
          // Oportunidades que entram já ganhas (ou passam a ganhas) não têm comprovativo no ficheiro: entram como exceção, em nome de
          // quem importa, e aparecem em "Ganhas sem comprovativo" até se juntar o documento.
          const eGanha = id => (this.idx.etapa.get(id) || {}).categoria === 'ganha';
          const provaImport = { ganho_prova_tipo: 'excecao', ganho_excecao_motivo: 'Importada de ficheiro: já estava ganha no sistema anterior; falta juntar o comprovativo.' };
          const ops = r.novas.map(o => Object.assign({ id: crypto.randomUUID(), contacto_id: null, motivo_perda_notas: '' }, o, { conta_id: o.conta_id || idConta.get(o.conta_ref) }, eGanha(o.etapa_id) ? provaImport : {}));
          const tarefas = ops.filter(o => o.followup).map(o => ({ conta_id: o.conta_id, oportunidade_id: o.id, descricao: o.followup, responsavel_id: o.responsavel_id, data_limite: null, concluida: false, concluida_em: null }));
          await this.gravarLote('oportunidades', ops.map(o => { const l = Object.assign({}, o); delete l.conta_ref; delete l.followup; return l; }));
          // Existentes: grava a linha inteira (como está na base de dados) com as alterações por cima.
          if (aAtualizar.length) await this.gravarLote('oportunidades', aAtualizar.map(u => Object.assign({}, u.op, u.patch, u.patch.etapa_id && eGanha(u.patch.etapa_id) && !eGanha(u.op.etapa_id) ? provaImport : {})));
          // Follow-ups novos (do "Próximo passo"): das novas e das existentes atualizadas ou só com follow-up novo.
          const fuExistentes = r.followupsExistentes.filter(f => aAtualizar.some(u => u.op.id === f.op.id) || !r.atualizar.some(u => u.op.id === f.op.id))
            .map(f => ({ conta_id: f.op.conta_id, oportunidade_id: f.op.id, descricao: f.descricao, responsavel_id: (aAtualizar.find(u => u.op.id === f.op.id) || { patch: {} }).patch.responsavel_id || f.op.responsavel_id, data_limite: null, concluida: false, concluida_em: null }));
          if (tarefas.length || fuExistentes.length) await this.gravarLote('tarefas', tarefas.concat(fuExistentes));
          await this.carregar(true);
          // As propostas das oportunidades cuja referência o ficheiro mudou acompanham-na.
          for (const u of aAtualizar.filter(x => x.patch.referencia_giaf)) { const o = this.idx.op.get(u.op.id); if (o) await this.acertarReferenciasPropostas(o); }
          App.fecharModal(); this.renderAtual();
          App.toast(`${ops.length} oportunidades importadas${aAtualizar.length ? `, ${aAtualizar.length} atualizadas` : ''}${novasContas.length ? ` (e ${novasContas.length} contas criadas)` : ''}.`);
        } catch (err) { this.avisoErro(err); b.disabled = false; b.textContent = `Importar ${r.novas.length} novas`; }
      });
    };
    desenharCorresp();
    desenharResultado();
  },

  htmlProblemas(titulo, itens, texto) {
    if (!itens.length) return '';
    return `<details class="crm-problemas"><summary>${titulo} (${itens.length})</summary><ul>${itens.slice(0, 15).map(i => `<li>${escapeHtml(texto(i))}</li>`).join('')}${itens.length > 15 ? `<li>… e mais ${itens.length - 15}.</li>` : ''}</ul></details>`;
  },
  // Tabela das alterações a aplicar a registos que já existem (contas/contactos), com uma caixa por linha.
  htmlAtualizacoes(titulo, lista, textoMudanca) {
    if (!lista.length) return '';
    return `<h4 class="crm-h">${titulo}</h4><p class="hint" style="margin:0 0 4px;">Desmarca as que não queres tocar.</p>
      <div class="table-scroll" style="max-height:240px;"><table class="tabela-crud"><thead><tr><th></th><th>Registo</th><th>Alterações</th></tr></thead><tbody>${lista.map((u, i) => `<tr><td><input type="checkbox" data-imp-upd="${i}" checked></td>
        <td>${escapeHtml(u.nome)}<br><span class="hint">linha ${u.linha}</span></td><td>${u.mudancas.map(m => escapeHtml(textoMudanca(m))).join('<br>')}</td></tr>`).join('')}</tbody></table></div>`;
  },
  escolhidasAtualizar(raiz, lista) {
    const marcadas = new Set([...raiz.querySelectorAll('[data-imp-upd]')].filter(c => c.checked).map(c => Number(c.dataset.impUpd)));
    return lista.filter((u, i) => marcadas.has(i));
  },
  previaContas(raiz, matriz, mapa, estadoPadrao, atualizar) {
    const r = CrmLogica.prepararContas(matriz, mapa, this.d.contas, { estadoPadrao, recursos: App.state.recursos, atualizarExistentes: atualizar });
    const rot = { numero_giaf: 'nº GIAF', nif: 'NIF', setor: 'setor', dimensao: 'dimensão', morada: 'morada', website: 'website', notas: 'notas' };
    const textoMudanca = m => m.k === 'estado' ? `estado: ${this.ESTADOS_CONTA[m.de] || '—'} → ${this.ESTADOS_CONTA[m.para]}`
      : m.k === 'responsavel_id' ? `responsável: ${m.de ? this.recursoNome(m.de) : '—'} → ${this.recursoNome(m.para)}` : `${rot[m.k] || m.k}: ${m.de || '—'} → ${m.para}`;
    raiz.innerHTML = `<div class="crm-kpis"><div class="crm-kpi"><b>${r.novas.length}</b><span>contas a criar</span></div>${atualizar ? `<div class="crm-kpi"><b>${r.atualizar.length}</b><span>a atualizar</span></div><div class="crm-kpi"><b>${r.iguais}</b><span>já iguais (sem alterações)</span></div>` : ''}<div class="crm-kpi"><b>${r.duplicadas.length}</b><span>duplicadas (ignoradas)</span></div><div class="crm-kpi"><b>${r.invalidas.length}</b><span>inválidas</span></div></div>
      ${this.htmlAtualizacoes('Contas que já existem e vão ser atualizadas', r.atualizar, textoMudanca)}
      ${this.htmlProblemas('Avisos', r.avisos, d => `Linha ${d.linha}: ${d.motivo}`)}
      ${r.novas.length ? `<div class="table-scroll" style="max-height:200px;"><table class="tabela-crud"><thead><tr><th>Nome</th><th>Nº GIAF</th><th>NIF</th><th>Setor</th><th>Estado</th></tr></thead><tbody>${r.novas.slice(0, 8).map(c => `<tr><td>${escapeHtml(c.nome)}</td><td>${escapeHtml(c.numero_giaf || '—')}</td><td>${escapeHtml(c.nif || '—')}</td><td>${escapeHtml(c.setor || '—')}</td><td>${this.ESTADOS_CONTA[c.estado]}</td></tr>`).join('')}</tbody></table></div>${r.novas.length > 8 ? `<p class="hint">Amostra das primeiras 8 de ${r.novas.length}.</p>` : ''}` : ''}
      ${this.htmlProblemas('Duplicadas', r.duplicadas, d => `Linha ${d.linha}: "${d.nome}" já existe como "${d.com}"${d.noFicheiro ? ' (repetida no ficheiro)' : ''}`)}
      ${this.htmlProblemas('Inválidas', r.invalidas, d => `Linha ${d.linha}: ${d.motivo}`)}
      <div class="crm-acoes-form"><button class="btn btn-primary" id="impConfirmar"${r.novas.length || r.atualizar.length ? '' : ' disabled'}>Importar ${r.novas.length} contas${r.atualizar.length ? ` e atualizar ${r.atualizar.length}` : ''}</button></div>`;
    const b = raiz.querySelector('#impConfirmar');
    b.addEventListener('click', async () => {
      b.disabled = true; b.textContent = 'A importar…';
      try {
        const aAtualizar = this.escolhidasAtualizar(raiz, r.atualizar);
        await this.gravarLote('contas', r.novas.concat(aAtualizar.map(u => Object.assign({}, u.existente, u.patch))));
        await this.carregar(true);
        App.fecharModal(); this.renderAtual();
        App.toast(`${r.novas.length} contas importadas${aAtualizar.length ? `, ${aAtualizar.length} atualizadas` : ''}.`);
      } catch (err) { this.avisoErro(err); b.disabled = false; b.textContent = `Importar ${r.novas.length} contas`; }
    });
  },
  previaContactos(raiz, matriz, mapa, criarContas, atualizar) {
    const r = CrmLogica.prepararContactos(matriz, mapa, this.d.contas, this.d.contactos, { criarContas, atualizarExistentes: atualizar });
    const rot = { nome: 'nome', cargo: 'cargo', email: 'email', telefone: 'telefone', notas: 'notas' };
    const textoMudanca = m => m.k === 'papel_decisao' ? `papel: ${this.PAPEIS_DECISAO[m.de] || '—'} → ${this.PAPEIS_DECISAO[m.para]}` : `${rot[m.k] || m.k}: ${m.de || '—'} → ${m.para}`;
    raiz.innerHTML = `<div class="crm-kpis"><div class="crm-kpi"><b>${r.novos.length}</b><span>contactos a criar</span></div>${atualizar ? `<div class="crm-kpi"><b>${r.atualizar.length}</b><span>a atualizar</span></div><div class="crm-kpi"><b>${r.iguais}</b><span>já iguais (sem alterações)</span></div>` : ''}<div class="crm-kpi"><b>${r.contasACriar.length}</b><span>contas novas a criar</span></div><div class="crm-kpi"><b>${r.duplicados.length}</b><span>duplicados (ignorados)</span></div><div class="crm-kpi"><b>${r.semConta.length}</b><span>sem conta (ignorados)</span></div></div>
      ${r.novos.length ? `<div class="table-scroll" style="max-height:200px;"><table class="tabela-crud"><thead><tr><th>Contacto</th><th>Conta</th><th>Cargo</th><th>Email</th></tr></thead><tbody>${r.novos.slice(0, 8).map(c => `<tr><td>${escapeHtml(c.nome)}</td><td>${escapeHtml(c.conta_id ? (this.idx.conta.get(c.conta_id) || {}).nome : c.conta_ref.nome + ' (nova)')}</td><td>${escapeHtml(c.cargo || '—')}</td><td>${escapeHtml(c.email || '—')}</td></tr>`).join('')}</tbody></table></div>${r.novos.length > 8 ? `<p class="hint">Amostra dos primeiros 8 de ${r.novos.length}.</p>` : ''}` : ''}
      ${this.htmlAtualizacoes('Contactos que já existem e vão ser atualizados', r.atualizar, textoMudanca)}
      ${this.htmlProblemas('Sem conta correspondente', r.semConta, d => `Linha ${d.linha}: ${d.nome}${d.conta ? ` (conta "${d.conta}" não existe)` : ' (sem empresa indicada)'}`)}
      ${this.htmlProblemas('Duplicados', r.duplicados, d => `Linha ${d.linha}: ${d.nome}`)}
      ${this.htmlProblemas('Avisos', r.avisos, d => `Linha ${d.linha}: ${d.motivo}`)}
      ${this.htmlProblemas('Inválidos', r.invalidos, d => `Linha ${d.linha}: ${d.motivo}`)}
      <div class="crm-acoes-form"><button class="btn btn-primary" id="impConfirmar"${r.novos.length || r.atualizar.length ? '' : ' disabled'}>Importar ${r.novos.length} contactos${r.atualizar.length ? ` e atualizar ${r.atualizar.length}` : ''}</button></div>`;
    const b = raiz.querySelector('#impConfirmar');
    b.addEventListener('click', async () => {
      b.disabled = true; b.textContent = 'A importar…';
      try {
        const novasContas = r.contasACriar.map(c => Object.assign({ id: crypto.randomUUID(), setor: '', dimensao: '', morada: '', website: '', estado: 'prospeto', notas: '', responsavel_id: null }, c));
        const idDe = new Map(r.contasACriar.map((c, i) => [c, novasContas[i].id]));
        if (novasContas.length) await this.gravarLote('contas', novasContas);
        const aAtualizar = this.escolhidasAtualizar(raiz, r.atualizar);
        await this.gravarLote('contactos', r.novos.map(c => ({
          conta_id: c.conta_id || idDe.get(c.conta_ref), nome: c.nome, cargo: c.cargo, email: c.email, telefone: c.telefone,
          papel_decisao: c.papel_decisao, notas: c.notas, consentimento_rgpd: false, consentimento_data: null
        })).concat(aAtualizar.map(u => Object.assign({}, u.existente, u.patch))));
        await this.carregar(true);
        App.fecharModal(); this.renderAtual();
        App.toast(`${r.novos.length} contactos importados${aAtualizar.length ? `, ${aAtualizar.length} atualizados` : ''}${novasContas.length ? ` (e ${novasContas.length} contas criadas)` : ''}.`);
      } catch (err) { this.avisoErro(err); b.disabled = false; b.textContent = `Importar ${r.novos.length} contactos`; }
    });
  },

  // ============================ Fase 2: contas a partir dos projetos ============================
  abrirContasDosProjetos() {
    const lista = CrmLogica.clientesDosProjetos(Object.values(App.state.projetos).filter(p => !p.contaId), this.d.contas);
    if (!lista.length) { App.toast('Todos os clientes dos projetos já têm conta no CRM.'); return; }
    this.abrir('Criar contas a partir dos projetos', `
      <p class="hint" style="margin:0 0 8px;">Clientes que aparecem nos projetos e ainda não têm conta. Desmarca os que não queiras criar. Ficam como contas <b>Ativas</b>, sem NIF nem contactos (completas depois). Grafias diferentes do mesmo cliente já vêm juntas.</p>
      <div class="crm-lista" style="max-height:48vh;overflow:auto;">${lista.map((c, i) => `<label class="crm-item crm-item-linha"><input type="checkbox" data-cli="${i}" checked><span class="crm-item-texto">${escapeHtml(c.nome)}</span><span class="hint">${c.projetos} projeto(s)</span></label>`).join('')}</div>
      <div class="crm-acoes-form"><button class="btn btn-primary" id="cliCriar">Criar contas</button></div>`, true);
    const m = this.corpo();
    m.querySelector('#cliCriar').addEventListener('click', async (ev) => {
      const escolhidos = [...m.querySelectorAll('[data-cli]')].filter(c => c.checked).map(c => lista[Number(c.dataset.cli)]);
      if (!escolhidos.length) { App.fecharModal(); return; }
      ev.target.disabled = true; ev.target.textContent = 'A criar…';
      try {
        await this.gravarLote('contas', escolhidos.map(c => ({ nome: c.nome, nif: '', setor: '', dimensao: '', morada: '', website: '', estado: 'ativo', responsavel_id: null, notas: 'Criada a partir dos projetos.' })));
        await this.carregar(true);
        App.fecharModal(); this.renderAtual();
        App.toast(`${escolhidos.length} contas criadas.`);
      } catch (err) { this.avisoErro(err); ev.target.disabled = false; ev.target.textContent = 'Criar contas'; }
    });
  },

  // ============================ Fase 2: duplicados e fusão de contas ============================
  contagensConta(id) {
    return { contactos: this.d.contactos.filter(c => c.conta_id === id).length, oportunidades: this.d.oportunidades.filter(o => o.conta_id === id).length,
      interacoes: this.d.interacoes.filter(i => i.conta_id === id).length, tarefas: this.d.tarefas.filter(t => t.conta_id === id).length };
  },
  abrirDuplicados() {
    const grupos = CrmLogica.gruposDuplicados(this.d.contas);
    if (!grupos.length) { App.toast('Não há contas duplicadas.'); return; }
    this.abrir('Contas duplicadas', `
      <p class="hint" style="margin:0 0 8px;">Contas com o mesmo NIF ou o mesmo nome. Escolhe a que fica (por omissão a mais antiga) e funde: os contactos, oportunidades, interações e follow-ups das outras passam para ela, e as outras são eliminadas. Os campos vazios da conta que fica são preenchidos com os das outras. <b>Não se pode desfazer.</b></p>
      ${grupos.map((g, gi) => `<section class="crm-funil-tipo" data-grupo="${gi}">
        ${g.map((c, i) => { const n = this.contagensConta(c.id); return `<label class="crm-item crm-item-linha"><input type="radio" name="manter${gi}" value="${escapeAttr(c.id)}"${i === 0 ? ' checked' : ''}>
          <span class="crm-item-texto"><b>${escapeHtml(c.nome)}</b> · ${escapeHtml(c.nif || 'sem NIF')}${c.numero_giaf ? ' · GIAF ' + escapeHtml(c.numero_giaf) : ''}</span><span class="hint">${n.contactos} contactos · ${n.oportunidades} oportunidades · ${n.interacoes} interações · ${n.tarefas} follow-ups</span></label>`; }).join('')}
        <div class="crm-acoes-form"><button class="btn btn-primary btn-sm" data-fundir="${gi}">Fundir este grupo</button></div></section>`).join('')}`, true);
    const m = this.corpo();
    m.querySelectorAll('[data-fundir]').forEach(b => b.addEventListener('click', async () => {
      const gi = Number(b.dataset.fundir), g = grupos[gi];
      const manter = m.querySelector(`input[name="manter${gi}"]:checked`).value;
      const outras = g.filter(c => c.id !== manter);
      if (!confirm(`Fundir ${outras.length} conta(s) em "${this.idx.conta.get(manter).nome}"? Não se pode desfazer.`)) return;
      b.disabled = true; b.textContent = 'A fundir…';
      try {
        await this.fundirContas(manter, outras.map(c => c.id));
        App.toast('Contas fundidas.');
        this.renderAtual();
        if (CrmLogica.gruposDuplicados(this.d.contas).length) this.abrirDuplicados(); else App.fecharModal();
      } catch (err) { this.avisoErro(err); b.disabled = false; b.textContent = 'Fundir este grupo'; }
    }));
  },
  // Passa tudo o que depende das contas "outras" para a conta "manter" e só depois as elimina — se um
  // passo falhar a meio, nada foi apagado ainda (voltar a tentar é seguro).
  async fundirContas(manterId, outrasIds) {
    const manter = this.idx.conta.get(manterId);
    for (const outraId of outrasIds) {
      for (const tabela of ['contactos', 'oportunidades', 'interacoes', 'tarefas']) {
        const { error } = await supabaseClient.from(this.TABELAS[tabela]).update({ conta_id: manterId }).eq('conta_id', outraId);
        if (error) throw error;
      }
      const { error: eInt } = await supabaseClient.from(Interesses.TABELA).update({ conta_id: manterId }).eq('conta_id', outraId);
      if (eInt) throw eInt;
    }
    const preenchida = Object.assign({}, manter);
    outrasIds.map(id => this.idx.conta.get(id)).forEach(o => ['numero_giaf', 'nif', 'setor', 'dimensao', 'morada', 'website', 'responsavel_id'].forEach(k => { if (!preenchida[k] && o[k]) preenchida[k] = o[k]; }));
    const { error: e1 } = await supabaseClient.from(this.TABELAS.contas).update({ ...(this.temNumeroGiaf === false ? {} : { numero_giaf: preenchida.numero_giaf || null }), nif: preenchida.nif, setor: preenchida.setor, dimensao: preenchida.dimensao, morada: preenchida.morada, website: preenchida.website, responsavel_id: preenchida.responsavel_id, atualizado_em: new Date().toISOString() }).eq('id', manterId);
    if (e1) throw e1;
    const { error: e2 } = await supabaseClient.from(this.TABELAS.contas).delete().in('id', outrasIds);
    if (e2) throw e2;
    App.atualizarClienteDosProjetos(outrasIds, manterId, manter.nome); // os projetos das contas eliminadas passam para a que fica
    await this.carregar(true);
  },
};
if (typeof module !== 'undefined') module.exports = Crm;
