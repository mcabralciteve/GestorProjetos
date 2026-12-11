// Interesses de I&D (Comercial → Interesses I&D): manifestações de vontade de clientes para projetos de I&D / candidaturas.
// Qualquer pessoa com conta regista (quem visita empresas nem sempre tem CRM): pelo cartão do Início ou pela ficha da conta.
// Quem tem CRM vê todos no separador; sem CRM, cada um vê os que registou ou de que é responsável (regras na base de dados:
// supabase/crm_interesses.sql). Fala diretamente com "crm_interesses" e "crm_temas", como o resto do CRM.
// Regras puras em interesses-logica.js. Os botões usam data-int-* (não data-crm-*/data-f) de propósito: quem tem o CRM em
// "Só ver" continua a poder registar os seus interesses (a base de dados deixa), por isso o CrmSoVer não os esconde.
const Interesses = {
  TABELA: 'crm_interesses', TABELA_TEMAS: 'crm_temas',
  d: { temas: [], interesses: [] },
  carregado: false, erro: null, _aCarregar: null,
  contasLista: [],
  filtros: { texto: '', estado: 'abertos', natureza: '', condicao: '', tema: '', equipa: '', resp: '', aRever: false },
  ord: { k: 'registo', dir: 'desc' },

  L() { return InteressesLogica; },
  hoje() { return DateUtil.todayISO(); },
  eu() { return (App.perfilAtual() || {}).recursoId || null; },
  meuRecurso() { const id = this.eu(); return (id && App.state.recursos.find(r => r.id === id)) || null; },
  verTodos() { return Crm.podeVer(); },
  // Pode alterar este interesse: quem edita o CRM, ou quem o registou / é responsável.
  podeEditar(i) {
    if (!i || !i.id) return true;
    const eu = this.eu();
    return Crm.podeEditar() || (!!eu && (i.criado_por === eu || i.responsavel_id === eu));
  },
  podeApagar(i) { return !!i && !!i.id && (Crm.podeEditar() || i.criado_por === this.eu()); },

  // ============================ Dados ============================
  limpar() {
    this.d = { temas: [], interesses: [] };
    this.carregado = false; this.erro = null; this._aCarregar = null; this.contasLista = [];
  },
  async _lerTudo(tabela) {
    const PAGINA = 1000, linhas = [];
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
    if (this._aCarregar) return this._aCarregar;
    this._aCarregar = (async () => {
      try {
        const [temas, interesses] = await Promise.all([this._lerTudo(this.TABELA_TEMAS), this._lerTudo(this.TABELA)]);
        this.d = { temas, interesses };
        // Nomes das empresas ligadas a contas: a lista leve (nome e localidade), que qualquer pessoa pode ler.
        if (interesses.some(i => i.conta_id) && !this.contasLista.length) {
          try { this.contasLista = await ReservaClientes.carregar() || []; } catch (e) { console.error(e); }
        }
        this.carregado = true; this.erro = null;
      } catch (err) {
        console.error(err);
        this.erro = /crm_interesses|crm_temas|does not exist|schema cache/i.test(String(err && err.message))
          ? 'Os interesses de I&D ainda não estão ativos na base de dados (falta correr supabase/crm_interesses.sql).'
          : 'Não foi possível carregar os interesses de I&D: ' + ((err && err.message) || err);
        throw err;
      } finally { this._aCarregar = null; }
    })();
    return this._aCarregar;
  },
  // Ao entrar na app: carrega em fundo para o sino saber se há interesses a rever.
  carregarEmFundo() {
    if (this.carregado || this._aCarregar) return;
    this.carregar().then(() => { App.renderNotificacoes(); if (App.abaAtiva === 'dashboard') App.renderDashboard(); }).catch(() => {});
  },
  // Contas para escolher a empresa: as do CRM (quem tem acesso) ou só nome/localidade (viaturas_clientes, para toda a gente).
  async carregarContas() {
    if (Crm.podeVer()) {
      try { await Crm.carregar(); this.contasLista = Crm.d.contas.filter(c => c.estado !== 'inativo'); return this.contasLista; }
      catch (e) { console.error(e); }
    }
    this.contasLista = await ReservaClientes.carregar() || [];
    return this.contasLista;
  },
  async gravar(linha) {
    const l = Object.assign({}, linha, { atualizado_em: new Date().toISOString() });
    if (!l.id) { l.id = crypto.randomUUID(); l.criado_por = l.criado_por || this.eu(); }
    const { data, error } = await supabaseClient.from(this.TABELA).upsert(l).select().single();
    if (error) throw error;
    const i = this.d.interesses.findIndex(x => x.id === data.id);
    if (i >= 0) this.d.interesses[i] = data; else this.d.interesses.push(data);
    return data;
  },
  async apagar(id) {
    const { error } = await supabaseClient.from(this.TABELA).delete().eq('id', id);
    if (error) throw error;
    this.d.interesses = this.d.interesses.filter(x => x.id !== id);
  },
  // Depois de gravar/apagar: tudo o que mostra interesses volta a desenhar-se.
  aposMudanca() {
    App.renderNotificacoes();
    if (App.abaAtiva === 'dashboard') App.renderDashboard();
    if (App.abaAtiva === 'crmInteresses') this.renderAba();
    if (App.abaAtiva === 'crmCalls' && typeof Calls !== 'undefined' && Calls.carregado) Calls.renderAba();
    const sec = document.getElementById('ctSecIntId');
    if (sec && sec.dataset.conta) this.secConta(sec, sec.dataset.conta);
  },

  // ============================ Textos ============================
  nomeConta(id) {
    const c = (Crm.carregado && Crm.idx.conta && Crm.idx.conta.get(id)) || this.contasLista.find(x => x.id === id);
    return c ? c.nome : '(conta inativa)';
  },
  nomeEmpresa(i) { return i.conta_id ? this.nomeConta(i.conta_id) : (i.empresa_nome || '—'); },
  nomeTema(id) { const t = this.d.temas.find(x => x.id === id); return t ? t.nome : ''; },
  nomesTemas(i) { return (i.tema_ids || []).map(id => this.nomeTema(id)).filter(Boolean).join(', '); },
  nomeEquipa(id) { const e = (App.state.equipas || []).find(x => x.id === id); return e ? e.nome : '—'; },
  nomePessoa(id) { const r = App.state.recursos.find(x => x.id === id); return r ? r.nome : '—'; },
  data(iso) { return iso ? DateUtil.formatShort(DateUtil.parseISO(iso)) : '—'; },
  sel(mapa, valor) { return Object.entries(mapa).map(([k, v]) => `<option value="${escapeAttr(k)}"${k === (valor || '') ? ' selected' : ''}>${escapeHtml(v)}</option>`).join(''); },
  // Responsável: qualquer pessoa ativa com conta na app (mantém a já escolhida, mesmo que tenha saído).
  pessoas(manter) {
    const hoje = this.hoje();
    const ativo = r => r && r.ativo !== false && !(r.dataSaida && r.dataSaida < hoje);
    return App.state.utilizadores.filter(u => u.recursoId)
      .map(u => ({ id: u.recursoId, nome: u.nome || u.email, r: App.state.recursos.find(x => x.id === u.recursoId) }))
      .filter(p => ativo(p.r) || p.id === manter)
      .filter((p, k, a) => a.findIndex(x => x.id === p.id) === k)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
  },
  htmlRever(i, hoje) {
    const s = this.L().situacao(i, hoje);
    if (s === 'a_rever') return `<span class="crm-atrasada">⚠ ${this.data(i.rever_em)}</span>`;
    if (s === 'agendado') return this.data(i.rever_em);
    return s === 'sem_data' ? '<span class="hint">sem data</span>' : '';
  },
  htmlEstado(i) {
    const cls = { aberto: 'ativo', convertido: 'prospeto', arquivado: 'inativo' }[i.estado] || '';
    return `<span class="crm-estado crm-estado-${cls}">${escapeHtml(this.L().ESTADOS[i.estado] || i.estado)}</span>`;
  },

  // ============================ Formulário ============================
  // pre: { conta_id } para abrir já com a empresa (vindo da ficha da conta). vista: para o "← Voltar" das janelas do CRM.
  async abrir(id, pre) {
    try { await this.carregar(); } catch (e) { App.toast(this.erro || 'Erro ao carregar.'); return; }
    const L = this.L(), eu = this.meuRecurso();
    const existente = id ? this.d.interesses.find(x => x.id === id) : null;
    if (id && !existente) { App.toast('Este interesse já não existe (ou não tens acesso a ele).'); return; }
    const i = existente ? Object.assign({}, existente) : L.novo({
      conta_id: (pre && pre.conta_id) || null, criado_por: eu && eu.id, equipa_id: eu && eu.equipaId, hoje: this.hoje()
    });
    const titulo = id ? `Interesse I&D — ${i.titulo}` : 'Novo interesse de I&D';
    Crm.abrir(titulo, '<p class="hint" style="padding:12px 0;">A preparar…</p>', true,
      id ? { chave: 'interesse:' + id, rotulo: titulo, reabrir: () => this.abrir(id) } : null);
    await this.carregarContas();
    // Quem tem CRM vê, no interesse, as calls que lhe encaixam (js/calls.js).
    if (id && Crm.podeVer()) { try { await Calls.carregar(); } catch (e) { /* sem calls: o resto funciona */ } }
    const corpo = Crm.corpo();
    if (!corpo.querySelector('p.hint') || App.els.modalTitulo.textContent !== titulo) return;   // a pessoa já abriu outra coisa
    corpo.innerHTML = this.htmlForm(i);
    this.ligarForm(corpo, i);
  },
  htmlForm(i) {
    const L = this.L(), so = !this.podeEditar(i), crm = Crm.podeEditar();
    const dis = so ? ' disabled' : '';
    const temas = L.temasParaEscolher(this.d.temas, i.tema_ids);
    const empresa = i.conta_id ? this.nomeConta(i.conta_id) : i.empresa_nome;
    const equipas = (App.state.equipas || []).slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const trl = ['', 1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<option value="${n}"${String(i.trl == null ? '' : i.trl) === String(n) ? ' selected' : ''}>${n === '' ? '—' : 'TRL ' + n}</option>`).join('');
    return `<div class="int-form">
      ${so ? '<p class="crm-aviso-so-ver">Só quem registou, o responsável ou quem edita o CRM pode alterar este interesse.</p>' : ''}
      <p class="pagina-sub" style="margin-top:0;">Regista o que a empresa quer fazer em I&D, mesmo que ainda vago. Os <b>temas</b> servem para, quando abrir uma call, sabermos que empresas podem encaixar. Indica uma data em <b>"Rever em"</b> para nos lembrarmos de voltar ao assunto.</p>
      <div class="row-2">
        <label><span class="rotulo-campo"><span class="obrig">*</span> Empresa</span>
          <input type="text" data-if="empresa" list="intEmpresas" value="${escapeAttr(empresa || '')}" placeholder="Escreve o nome da empresa…" autocomplete="off"${dis}>
          <datalist id="intEmpresas">${this.contasLista.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt')).map(c => `<option value="${escapeAttr(c.nome)}">`).join('')}</datalist>
          <span class="hint" data-int-empresa-nota></span></label>
        <label>Pessoa contactada
          ${crm ? `<select data-if="contacto_id"${dis}></select>` : ''}
          <input type="text" data-if="contacto_nome" value="${escapeAttr(i.contacto_nome || '')}" placeholder="Nome e cargo (opcional)"${dis}></label>
      </div>
      <label><span class="rotulo-campo"><span class="obrig">*</span> Título</span><input type="text" data-if="titulo" value="${escapeAttr(i.titulo || '')}" placeholder="Ex.: Reciclar o desperdício de malha da produção"${dis}></label>
      <div class="row-2">
        <label>Natureza do interesse <select data-if="natureza"${dis}>${this.sel(L.NATUREZAS, i.natureza)}</select></label>
        <label>Condição de investimento <select data-if="condicao_investimento"${dis}>${this.sel(L.CONDICOES, i.condicao_investimento)}</select></label>
      </div>
      <label data-int-call${i.natureza === 'call_concreta' ? '' : ' style="display:none;"'}><span class="rotulo-campo"><span class="obrig">*</span> Que call</span><input type="text" data-if="call_referencia" value="${escapeAttr(i.call_referencia || '')}" placeholder="Nome ou referência do aviso (ex.: HORIZON-CL4-2027-…)"${dis}></label>
      <label>O que a empresa precisa ou quer fazer <textarea data-if="descricao" rows="3" placeholder="Necessidade, produto/processo, o que já tentaram, restrições…"${dis}>${escapeHtml(i.descricao || '')}</textarea></label>
      <div class="int-temas-campo"><span class="rotulo-campo">Temas</span>
        <div class="int-temas">${temas.length ? temas.map(t => `<label class="chip-projeto int-tema${(i.tema_ids || []).includes(t.id) ? ' ativo' : ''}"><input type="checkbox" data-if-tema value="${escapeAttr(t.id)}"${(i.tema_ids || []).includes(t.id) ? ' checked' : ''}${dis}>${escapeHtml(t.nome)}</label>`).join('') : '<span class="hint">Ainda não há temas (o Administrador define-os em Configurações → Funil CRM).</span>'}</div></div>
      <div class="row-3">
        <label>Maturidade <select data-if="maturidade"${dis}>${this.sel(L.MATURIDADES, i.maturidade)}</select></label>
        <label><span class="rotulo-campo">TRL aproximado <span class="nota">(1 investigação … 9 mercado)</span></span><select data-if="trl"${dis}>${trl}</select></label>
        <label>Âmbito preferido <select data-if="ambito"${dis}>${this.sel(L.AMBITOS, i.ambito)}</select></label>
      </div>
      <div class="row-3">
        <label>Investimento previsto <select data-if="investimento_faixa"${dis}>${this.sel(L.INVESTIMENTOS, i.investimento_faixa)}</select></label>
        <label>Horizonte <select data-if="horizonte"${dis}>${this.sel(L.HORIZONTES, i.horizonte)}</select></label>
        <label>Origem <select data-if="origem"${dis}>${this.sel(L.ORIGENS, i.origem)}</select></label>
      </div>
      <div class="row-3">
        <label>Data <input type="date" data-if="data_registo" value="${escapeAttr(i.data_registo || this.hoje())}"${dis}></label>
        <label>Área do CITEVE <select data-if="equipa_id"${dis}><option value="">—</option>${equipas.map(e => `<option value="${escapeAttr(e.id)}"${e.id === i.equipa_id ? ' selected' : ''}>${escapeHtml(e.nome)}</option>`).join('')}</select></label>
        <label>Responsável <select data-if="responsavel_id"${dis}><option value="">—</option>${this.pessoas(i.responsavel_id).map(p => `<option value="${escapeAttr(p.id)}"${p.id === i.responsavel_id ? ' selected' : ''}>${escapeHtml(p.nome)}</option>`).join('')}</select></label>
      </div>
      <div class="row-3">
        <label>Rever em <input type="date" data-if="rever_em" value="${escapeAttr(i.rever_em || '')}"${dis}>
          ${so ? '' : `<span class="int-atalhos">${L.ATALHOS_REVER.map(([n, r]) => `<button type="button" class="btn btn-sm" data-int-rever="${n}">${r}</button>`).join('')}</span>`}</label>
        <label>Estado <select data-if="estado"${dis}>${this.sel(L.ESTADOS, i.estado)}</select></label>
        ${crm ? `<label>Oportunidade ligada <select data-if="oportunidade_id"${dis}></select></label>` : '<span></span>'}
      </div>
      <label>Notas <textarea data-if="notas" rows="2"${dis}>${escapeHtml(i.notas || '')}</textarea></label>
      ${i.id && typeof Calls !== 'undefined' ? Calls.htmlCallsDoInteresse(i) : ''}
      ${i.id ? `<p class="hint">Registado por ${escapeHtml(this.nomePessoa(i.criado_por))} em ${this.data(String(i.criado_em || '').slice(0, 10))}.</p>` : ''}
      ${so ? '' : `<div class="crm-acoes-form barra-guardar">
        <span data-int-msg class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        <button type="button" class="btn btn-primary" data-int-form="guardar" data-guardar>${i.id ? 'Guardar' : 'Registar interesse'}</button>
        <button type="button" class="btn" data-int-form="cancelar">Cancelar</button>
        ${this.podeApagar(i) ? '<button type="button" class="btn btn-danger" data-int-form="eliminar">Eliminar</button>' : ''}
      </div>`}
    </div>`;
  },
  // Contactos e oportunidades da empresa escolhida (só para quem edita o CRM, que os pode ver).
  encherLigacoes(raiz, contaId, i) {
    const sC = raiz.querySelector('[data-if="contacto_id"]'), sO = raiz.querySelector('[data-if="oportunidade_id"]');
    const contactos = contaId && Crm.carregado ? Crm.d.contactos.filter(c => c.conta_id === contaId).sort((a, b) => a.nome.localeCompare(b.nome, 'pt')) : [];
    const ops = contaId && Crm.carregado ? Crm.d.oportunidades.filter(o => o.conta_id === contaId) : [];
    if (sC) {
      const atual = sC.value || i.contacto_id || '';
      sC.innerHTML = `<option value="">${contactos.length ? 'Contacto do CRM (ou escreve abaixo)' : '— sem contactos no CRM —'}</option>` +
        contactos.map(c => `<option value="${escapeAttr(c.id)}"${c.id === atual ? ' selected' : ''}>${escapeHtml(c.nome)}${c.cargo ? ' · ' + escapeHtml(c.cargo) : ''}</option>`).join('');
      const txt = raiz.querySelector('[data-if="contacto_nome"]');
      if (txt) txt.style.display = sC.value ? 'none' : '';
    }
    if (sO) {
      const atual = sO.value || i.oportunidade_id || '';
      sO.innerHTML = `<option value="">${ops.length ? '— nenhuma —' : '— a empresa não tem oportunidades —'}</option>` +
        ops.map(o => `<option value="${escapeAttr(o.id)}"${o.id === atual ? ' selected' : ''}>${escapeHtml(o.titulo)}</option>`).join('');
    }
  },
  ligarForm(raiz, i) {
    const L = this.L();
    const campo = k => raiz.querySelector(`[data-if="${k}"]`);
    const empresa = () => L.resolverEmpresa(campo('empresa').value, this.contasLista);
    const nota = raiz.querySelector('[data-int-empresa-nota]');
    const atualizarEmpresa = () => {
      const e = empresa();
      nota.textContent = e.conta_id ? '✓ Conta do CRM' : (e.empresa_nome ? 'Empresa ainda não está no CRM: fica só o nome.' : '');
      this.encherLigacoes(raiz, e.conta_id, i);
    };
    atualizarEmpresa();
    campo('empresa').addEventListener('input', atualizarEmpresa);
    const sC = campo('contacto_id');
    if (sC) sC.addEventListener('change', () => { campo('contacto_nome').style.display = sC.value ? 'none' : ''; });
    campo('natureza').addEventListener('change', () => {
      raiz.querySelector('[data-int-call]').style.display = campo('natureza').value === 'call_concreta' ? '' : 'none';
    });
    raiz.querySelectorAll('[data-if-tema]').forEach(cb => cb.addEventListener('change', () => cb.closest('.int-tema').classList.toggle('ativo', cb.checked)));
    raiz.querySelectorAll('[data-int-rever]').forEach(b => b.addEventListener('click', () => {
      campo('rever_em').value = L.somarMeses(this.hoje(), Number(b.dataset.intRever));
      campo('rever_em').dispatchEvent(new Event('change', { bubbles: true }));
    }));
    const msg = raiz.querySelector('[data-int-msg]');
    const botao = n => raiz.querySelector(`[data-int-form="${n}"]`);
    if (!botao('guardar')) return;   // só leitura
    botao('cancelar').addEventListener('click', () => Crm.fecharOuVoltar());
    botao('guardar').addEventListener('click', async () => {
      const v = {};
      ['contacto_id', 'contacto_nome', 'titulo', 'natureza', 'condicao_investimento', 'call_referencia', 'descricao', 'maturidade', 'trl',
        'ambito', 'investimento_faixa', 'horizonte', 'origem', 'data_registo', 'equipa_id', 'responsavel_id', 'rever_em', 'estado',
        'oportunidade_id', 'notas'].forEach(k => { const c = campo(k); if (c) v[k] = c.value; });
      v.tema_ids = [...raiz.querySelectorAll('[data-if-tema]:checked')].map(c => c.value);
      v.rever_em = v.rever_em || null;
      v.data_registo = v.data_registo || this.hoje();
      const novo = Object.assign({}, i, v, empresa());
      if (sC && sC.value) novo.contacto_nome = '';
      const erro = L.validar(novo, this.hoje());
      if (erro) { msg.textContent = erro; return; }
      const b = botao('guardar');
      b.disabled = true;   // um duplo clique não grava duas vezes
      try {
        const g = await this.gravar(L.paraGravar(novo));
        App.formGuardado(raiz);
        App.toast(i.id ? 'Interesse guardado.' : 'Interesse registado.' + (g.rever_em ? ` Vais ser lembrado a ${this.data(g.rever_em)}.` : ''));
        Crm.fecharOuVoltar();
        this.aposMudanca();
      } catch (err) { console.error(err); msg.textContent = 'Não foi possível gravar: ' + (err.message || err); }
      finally { b.disabled = false; }
    });
    const bEl = botao('eliminar');
    if (bEl) bEl.addEventListener('click', async () => {
      if (!confirm('Eliminar este interesse? Não se pode desfazer. (Se só deixou de ter interesse, muda o estado para "Arquivado".)')) return;
      try { await this.apagar(i.id); App.formGuardado(raiz); Crm.fecharOuVoltar(); this.aposMudanca(); }
      catch (err) { console.error(err); msg.textContent = 'Não foi possível eliminar: ' + (err.message || err); }
    });
  },

  // ============================ Separador "Interesses I&D" (quem tem CRM) ============================
  async renderAba() {
    const el = document.getElementById('crmInteressesCorpo');
    if (!el) return;
    this.ligarAba(el);
    if (!this.carregado) {
      el.innerHTML = '<p class="hint" style="padding:12px 0;">A carregar os interesses…</p>';
      try { await this.carregar(); } catch (e) { el.innerHTML = `<p class="hint" style="color:var(--vermelho);padding:12px 0;">${escapeHtml(this.erro)}</p>`; return; }
    }
    if (!this.contasLista.length) this.carregarContas().then(() => { if (App.abaAtiva === 'crmInteresses') this.desenharAba(el); }).catch(() => {});
    this.desenharAba(el);
  },
  desenharAba(el) {
    const L = this.L(), f = this.filtros, hoje = this.hoje();
    const todos = this.d.interesses;
    let lista = L.filtrar(todos, f, { hoje, nomeEmpresa: i => this.nomeEmpresa(i), nomesTemas: i => this.nomesTemas(i) });
    const o = this.ord, mult = o.dir === 'desc' ? -1 : 1;
    const valor = {
      empresa: i => this.nomeEmpresa(i), titulo: i => i.titulo, natureza: i => L.NATUREZAS_CURTAS[i.natureza] || '',
      condicao: i => L.CONDICOES[i.condicao_investimento] || '', area: i => i.equipa_id ? this.nomeEquipa(i.equipa_id) : '',
      resp: i => i.responsavel_id ? this.nomePessoa(i.responsavel_id) : '', rever: i => i.estado === 'aberto' ? (i.rever_em || '') : '',
      registo: i => i.data_registo || '', estado: i => L.ESTADOS[i.estado] || ''
    }[o.k] || (i => i.data_registo || '');
    lista = lista.slice().sort((a, b) => {
      const va = valor(a), vb = valor(b);
      if (!va || !vb) return !va && !vb ? 0 : (!va ? 1 : -1);
      return String(va).localeCompare(String(vb), 'pt', { numeric: true, sensitivity: 'base' }) * mult;
    });
    const abertos = todos.filter(i => i.estado === 'aberto');
    const nRever = L.aRever(todos, hoje).length;
    const nApoio = abertos.filter(i => i.condicao_investimento === 'so_com_apoio' || i.natureza === 'necessidade_condicionada').length;
    const porTema = L.contagemPorTema(todos).filter(x => this.nomeTema(x.temaId));
    const th = (k, r) => `<th data-int-ordenar="${k}"${o.k === k ? ` class="ord-${o.dir}"` : ''}>${r}</th>`;
    const equipas = (App.state.equipas || []).slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const temasOrd = L.temasParaEscolher(this.d.temas, f.tema ? [f.tema] : []);
    const responsaveis = [...new Set(todos.map(i => i.responsavel_id).filter(Boolean))].map(id => ({ id, nome: this.nomePessoa(id) })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    el.innerHTML = `<div class="filters crm-barra">
        <label class="zoom-label">Estado <select data-int-filtro="estado"><option value="abertos"${f.estado === 'abertos' ? ' selected' : ''}>Em aberto</option><option value=""${!f.estado ? ' selected' : ''}>Todos</option>${['convertido', 'arquivado'].map(k => `<option value="${k}"${f.estado === k ? ' selected' : ''}>${L.ESTADOS[k]}</option>`).join('')}</select></label>
        <label class="zoom-label">Natureza <select data-int-filtro="natureza"><option value="">Todas</option>${Object.entries(L.NATUREZAS).map(([k, v]) => `<option value="${k}"${f.natureza === k ? ' selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select></label>
        <label class="zoom-label">Investimento <select data-int-filtro="condicao"><option value="">Todos</option>${Object.entries(L.CONDICOES).map(([k, v]) => `<option value="${k}"${f.condicao === k ? ' selected' : ''}>${escapeHtml(v)}</option>`).join('')}</select></label>
        <label class="zoom-label">Tema <select data-int-filtro="tema"><option value="">Todos</option>${temasOrd.map(t => `<option value="${escapeAttr(t.id)}"${f.tema === t.id ? ' selected' : ''}>${escapeHtml(t.nome)}</option>`).join('')}</select></label>
        <label class="zoom-label">Área <select data-int-filtro="equipa"><option value="">Todas</option>${equipas.map(e => `<option value="${escapeAttr(e.id)}"${f.equipa === e.id ? ' selected' : ''}>${escapeHtml(e.nome)}</option>`).join('')}</select></label>
        <label class="zoom-label">Responsável <select data-int-filtro="resp"><option value="">Todos</option>${responsaveis.map(p => `<option value="${escapeAttr(p.id)}"${f.resp === p.id ? ' selected' : ''}>${escapeHtml(p.nome)}</option>`).join('')}</select></label>
        <label class="zoom-label">Pesquisar <input type="text" data-int-filtro="texto" value="${escapeAttr(f.texto)}" placeholder="Empresa, título, tema, call…"></label>
        <label class="zoom-label" style="flex-direction:row;align-items:center;gap:6px;"><input type="checkbox" data-int-filtro="aRever"${f.aRever ? ' checked' : ''}> Só a rever</label>
        <span class="crm-barra-fim"><span class="hint">${lista.length} de ${todos.length}</span>
          <button type="button" class="ib ib-pri" data-int-acao="novo" data-tip="Registar um interesse de I&D" aria-label="Novo interesse">${Icones.svg('plus')}<span>Novo interesse</span></button></span>
      </div>
      <div class="crm-kpis">
        <div class="crm-kpi"><b>${abertos.length}</b><span>em aberto</span></div>
        <div class="crm-kpi${nRever ? ' int-kpi-alerta' : ''}" data-int-acao="so-rever" style="cursor:pointer;" title="Mostrar só os que estão por rever"><b>${nRever}</b><span>a rever</span></div>
        <div class="crm-kpi"><b>${nApoio}</b><span>só com financiamento</span></div>
        <div class="crm-kpi"><b>${todos.filter(i => i.estado === 'convertido').length}</b><span>convertidos</span></div>
      </div>
      ${porTema.length ? `<div class="int-procura"><span class="hint">Procura por tema (em aberto):</span> ${porTema.map(x => `<button type="button" class="chip-projeto${f.tema === x.temaId ? ' ativo' : ''}" data-int-acao="tema" data-id="${escapeAttr(x.temaId)}" title="${x.soComApoio} só com financiamento">${escapeHtml(this.nomeTema(x.temaId))} · ${x.n}</button>`).join('')}</div>` : ''}
      ${lista.length ? `<div class="table-scroll"><table class="tabela-crud"><thead><tr>${th('empresa', 'Empresa')}${th('titulo', 'Interesse')}${th('natureza', 'Natureza')}<th>Temas</th>${th('condicao', 'Investimento')}${th('area', 'Área')}${th('resp', 'Responsável')}${th('registo', 'Registo')}${th('rever', 'Rever em')}${th('estado', 'Estado')}</tr></thead><tbody>
        ${lista.map(i => `<tr class="crm-linha" data-int-acao="abrir" data-id="${escapeAttr(i.id)}">
          <td><b>${escapeHtml(this.nomeEmpresa(i))}</b>${i.conta_id ? '' : ' <span class="hint" title="Ainda não está no CRM">(sem conta)</span>'}</td>
          <td>${escapeHtml(i.titulo)}${i.call_referencia ? `<br><span class="hint">Call: ${escapeHtml(i.call_referencia)}</span>` : ''}</td>
          <td>${escapeHtml(L.NATUREZAS_CURTAS[i.natureza] || '')}</td>
          <td>${(i.tema_ids || []).map(t => this.nomeTema(t)).filter(Boolean).map(n => `<span class="chip">${escapeHtml(n)}</span>`).join('') || '<span class="hint">—</span>'}</td>
          <td>${escapeHtml(L.CONDICOES[i.condicao_investimento] || '')}</td>
          <td>${escapeHtml(i.equipa_id ? this.nomeEquipa(i.equipa_id) : '—')}</td>
          <td>${escapeHtml(this.nomePessoa(i.responsavel_id))}</td>
          <td>${this.data(i.data_registo)}</td>
          <td>${this.htmlRever(i, hoje)}</td>
          <td>${this.htmlEstado(i)}</td></tr>`).join('')}</tbody></table></div>`
        : Crm.vazioHtml(todos.length ? 'Nenhum interesse com estes filtros.' : 'Ainda não há interesses registados. Regista o primeiro em "Novo interesse" (ou no cartão do Início, ou na ficha da conta).')}`;
  },
  ligarAba(el) {
    if (el._intLigado) return;
    el._intLigado = true;
    const filtro = ev => {
      const c = ev.target.closest('[data-int-filtro]');
      if (!c) return;
      const k = c.dataset.intFiltro;
      this.filtros[k] = c.type === 'checkbox' ? c.checked : c.value;
      const pos = c.selectionStart;
      this.desenharAba(el);
      if (c.tagName === 'INPUT' && c.type === 'text') {
        const novo = el.querySelector(`[data-int-filtro="${k}"]`);
        if (novo) { novo.focus(); try { novo.setSelectionRange(pos, pos); } catch (e) { /* sem seleção */ } }
      }
    };
    el.addEventListener('change', ev => { if (!(ev.target.tagName === 'INPUT' && ev.target.type === 'text')) filtro(ev); });
    el.addEventListener('input', ev => { if (ev.target.tagName === 'INPUT' && ev.target.type === 'text') filtro(ev); });
    el.addEventListener('click', ev => {
      const th = ev.target.closest('[data-int-ordenar]');
      if (th) {
        const k = th.dataset.intOrdenar;
        if (this.ord.k === k) this.ord.dir = this.ord.dir === 'asc' ? 'desc' : 'asc'; else this.ord = { k, dir: 'asc' };
        this.desenharAba(el);
        return;
      }
      const b = ev.target.closest('[data-int-acao]');
      if (!b) return;
      const a = b.dataset.intAcao;
      if (a === 'tema') { this.filtros.tema = this.filtros.tema === b.dataset.id ? '' : b.dataset.id; this.desenharAba(el); }
      else if (a === 'so-rever') { this.filtros.aRever = !this.filtros.aRever; if (this.filtros.aRever) this.filtros.estado = 'abertos'; this.desenharAba(el); }
    });
  },
  // O sino: abre o separador (quem tem CRM) só com os meus por rever; sem CRM, vai ao cartão do Início.
  verARever() {
    if (Crm.podeVer()) {
      this.filtros = Object.assign({}, this.filtros, { estado: 'abertos', aRever: true, resp: this.eu() || '', texto: '' });
      App.irParaAba('crmInteresses');
    } else App.irParaCartaoDashboard('interessesID');
  },

  // ============================ Cartão do Início (toda a gente) ============================
  htmlCartaoInicio() {
    const L = this.L(), eu = this.eu(), hoje = this.hoje();
    const botao = `<p style="margin:0 0 8px;"><button type="button" class="btn btn-sm btn-primary" data-int-acao="novo">💡 Registar interesse de I&D</button></p>`;
    if (this.erro) return botao.replace('<button', '<button disabled') + `<p class="hint">${escapeHtml(this.erro)}</p>`;
    if (!this.carregado) return botao + '<p class="hint">A carregar…</p>';
    const linha = i => `<div class="dash-linha dash-linha-link" data-int-acao="abrir" data-id="${escapeAttr(i.id)}">
        <span class="dash-linha-principal">${escapeHtml(this.nomeEmpresa(i))} — ${escapeHtml(i.titulo)}</span>
        <span class="dash-linha-sub">${escapeHtml(L.NATUREZAS_CURTAS[i.natureza] || '')}${i.rever_em ? ` · rever ${this.htmlRever(i, hoje)}` : ''}</span></div>`;
    const rever = L.aRever(this.d.interesses, hoje, eu);
    const meus = this.d.interesses.filter(i => i.criado_por === eu && !rever.includes(i))
      .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em))).slice(0, 4);
    return `${botao}<p class="dash-sub"><b>Por rever</b> (és o responsável)</p>${rever.length ? rever.slice(0, 6).map(linha).join('') : '<p class="hint">Nenhum.</p>'}
      ${meus.length ? `<p class="dash-sub" style="margin-top:8px;"><b>Registados por mim</b></p>${meus.map(linha).join('')}` : ''}
      ${Crm.podeVer() ? '<p class="hint" style="margin-top:6px;">Todos os interesses: Comercial → Interesses I&D.</p>' : ''}`;
  },

  // ============================ Secção na ficha da conta ============================
  async secConta(raiz, contaId) {
    if (!raiz) return;
    raiz.id = 'ctSecIntId';
    raiz.dataset.conta = contaId;
    if (!this.carregado) {
      raiz.innerHTML = Crm.vazioHtml('A carregar…');
      try { await this.carregar(); } catch (e) { raiz.innerHTML = Crm.vazioHtml(this.erro || 'Erro ao carregar.'); return; }
      if (!raiz.isConnected) return;
    }
    const hoje = this.hoje(), L = this.L();
    const lista = this.d.interesses.filter(i => i.conta_id === contaId).sort((a, b) => String(b.data_registo).localeCompare(String(a.data_registo)));
    raiz.innerHTML = `${lista.length ? `<div class="crm-lista">${lista.map(i => `<div class="crm-item crm-item-linha">
        <span class="crm-item-texto"><b>${escapeHtml(i.titulo)}</b> · ${escapeHtml(L.NATUREZAS_CURTAS[i.natureza] || '')}${this.nomesTemas(i) ? ` · <span class="hint">${escapeHtml(this.nomesTemas(i))}</span>` : ''}</span>
        <span class="hint">${this.data(i.data_registo)}${i.estado === 'aberto' && i.rever_em ? ' · rever ' + this.htmlRever(i, hoje) : ''}</span> ${this.htmlEstado(i)}
        <button type="button" class="btn btn-sm" data-int-acao="abrir" data-id="${escapeAttr(i.id)}">Abrir</button></div>`).join('')}</div>`
      : Crm.vazioHtml('Sem interesses de I&D registados.')}
      <button type="button" class="btn btn-sm" data-int-acao="novo" data-conta="${escapeAttr(contaId)}">+ Interesse de I&D</button>`;
  },

  // ============================ Temas (Configurações → Funil CRM, só Administrador) ============================
  async renderTemas(el) {
    if (!el) return;
    if (!this.carregado) {
      el.innerHTML = Crm.vazioHtml('A carregar os temas…');
      try { await this.carregar(); } catch (e) { el.innerHTML = `<h3 class="crm-h">Temas de I&D</h3>${Crm.vazioHtml(this.erro)}`; return; }
      if (!el.isConnected) return;
    }
    const temas = this.d.temas.slice().sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || a.nome.localeCompare(b.nome, 'pt'));
    el.innerHTML = `<section class="crm-funil-tipo" style="margin-top:16px;">
      <div class="crm-funil-head"><b>Temas de I&D</b><span class="hint">Classificam os interesses de I&D dos clientes (e, mais tarde, as calls). Um tema em uso não se elimina: desativa-se.</span></div>
      <table class="tabela-crud crm-funil-tab"><thead><tr><th></th><th>Tema</th><th>Ativo</th><th>Interesses</th><th></th></tr></thead><tbody>
        ${temas.map((t, k) => { const usos = this.L().usosDoTema(this.d.interesses, t.id); return `<tr>
          <td class="crm-ord"><button type="button" class="btn-icon" data-int-tema-mover="-1" data-id="${escapeAttr(t.id)}"${k === 0 ? ' disabled' : ''} title="Subir">↑</button><button type="button" class="btn-icon" data-int-tema-mover="1" data-id="${escapeAttr(t.id)}"${k === temas.length - 1 ? ' disabled' : ''} title="Descer">↓</button></td>
          <td><input type="text" data-int-tema-campo="nome" data-id="${escapeAttr(t.id)}" value="${escapeAttr(t.nome)}" style="min-width:320px;"></td>
          <td><input type="checkbox" data-int-tema-campo="ativo" data-id="${escapeAttr(t.id)}"${t.ativo !== false ? ' checked' : ''}></td>
          <td>${usos}</td>
          <td><button type="button" class="btn-icon" data-int-tema-apagar data-id="${escapeAttr(t.id)}"${usos ? ' disabled title="Em uso — desativa em vez de eliminar."' : ' title="Eliminar"'}>🗑</button></td></tr>`; }).join('')}
      </tbody></table>
      <button type="button" class="btn btn-sm" data-int-tema-novo>+ Tema</button></section>`;
    const gravarTema = async t => {
      const { data, error } = await supabaseClient.from(this.TABELA_TEMAS).upsert(t).select().single();
      if (error) throw error;
      const k = this.d.temas.findIndex(x => x.id === data.id);
      if (k >= 0) this.d.temas[k] = data; else this.d.temas.push(data);
    };
    const refazer = () => this.renderTemas(el);
    const falhou = err => { console.error(err); App.toast('Não foi possível gravar o tema: ' + (err.message || err)); refazer(); };
    el.querySelectorAll('[data-int-tema-campo]').forEach(c => c.addEventListener('change', async () => {
      const t = this.d.temas.find(x => x.id === c.dataset.id);
      if (!t) return;
      const v = c.type === 'checkbox' ? c.checked : c.value.trim();
      if (c.dataset.intTemaCampo === 'nome' && !v) { App.toast('O tema precisa de um nome.'); refazer(); return; }
      try { await gravarTema(Object.assign({}, t, { [c.dataset.intTemaCampo]: v })); App.toast('Tema guardado.'); } catch (err) { falhou(err); }
    }));
    el.querySelectorAll('[data-int-tema-mover]').forEach(b => b.addEventListener('click', async () => {
      const k = temas.findIndex(x => x.id === b.dataset.id), j = k + Number(b.dataset.intTemaMover);
      if (k < 0 || j < 0 || j >= temas.length) return;
      const nova = temas.slice(); [nova[k], nova[j]] = [nova[j], nova[k]];
      try { for (let n = 0; n < nova.length; n++) if (Number(nova[n].ordem) !== n + 1) await gravarTema(Object.assign({}, nova[n], { ordem: n + 1 })); refazer(); }
      catch (err) { falhou(err); }
    }));
    el.querySelectorAll('[data-int-tema-apagar]').forEach(b => b.addEventListener('click', async () => {
      const t = this.d.temas.find(x => x.id === b.dataset.id);
      if (!t || !confirm(`Eliminar o tema "${t.nome}"?`)) return;
      const { error } = await supabaseClient.from(this.TABELA_TEMAS).delete().eq('id', t.id);
      if (error) { falhou(error); return; }
      this.d.temas = this.d.temas.filter(x => x.id !== t.id);
      refazer();
    }));
    el.querySelector('[data-int-tema-novo]').addEventListener('click', async () => {
      const nome = (prompt('Nome do novo tema de I&D:') || '').trim();
      if (!nome) return;
      try { await gravarTema({ id: crypto.randomUUID(), nome, ordem: temas.length + 1, ativo: true }); refazer(); } catch (err) { falhou(err); }
    });
  },

  // ============================ Arranque ============================
  // Botões [data-int-acao] fora do separador (cartão do Início, ficha da conta): um só listener para a página toda.
  ligar() {
    document.addEventListener('click', ev => {
      const b = ev.target.closest('[data-int-acao]');
      if (!b) return;
      const a = b.dataset.intAcao;
      if (a === 'novo') { ev.preventDefault(); this.abrir(null, { conta_id: b.dataset.conta || null }); }
      else if (a === 'abrir') { ev.preventDefault(); this.abrir(b.dataset.id); }
    });
  }
};
if (typeof module !== 'undefined') module.exports = Interesses;
