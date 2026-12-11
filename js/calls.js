// Calls de financiamento + Radar (Comercial → Calls I&D) — Interesses de I&D, Fase 2.
// Uma call é um aviso/concurso registado à mão. A ficha da call mostra o RADAR: os interesses de I&D em aberto que encaixam,
// com a pontuação explicada (regras em calls-logica.js). Para cada empresa regista-se a decisão (a contactar, contactada,
// interessada, confirmada, descartada); confirmar pode criar uma oportunidade "Projetos de I&D" ligada à call e ao interesse.
// Acesso como o resto do CRM (supabase/crm_calls.sql): vê quem tem CRM, altera quem o edita. Os botões usam data-call-* e
// cada um verifica Crm.podeEditar() — não dependem do CrmSoVer.
const Calls = {
  TABELA: 'crm_calls', TABELA_DEC: 'crm_call_correspondencias',
  d: { calls: [], decisoes: [] },
  carregado: false, erro: null, _aCarregar: null,
  filtros: { texto: '', estado: 'ativas', ambito: '', tema: '' },
  ord: { k: 'fecho', dir: 'asc' },
  radarTodas: false,

  L() { return CallsLogica; },
  hoje() { return DateUtil.todayISO(); },
  eu() { return (App.perfilAtual() || {}).recursoId || null; },
  edita() { return Crm.podeEditar(); },

  // ============================ Dados ============================
  limpar() { this.d = { calls: [], decisoes: [] }; this.carregado = false; this.erro = null; this._aCarregar = null; },
  async carregar(forcar) {
    if (this.carregado && !forcar) return;
    if (this._aCarregar) return this._aCarregar;
    this._aCarregar = (async () => {
      try {
        const [calls, decisoes] = await Promise.all([Interesses._lerTudo(this.TABELA), Interesses._lerTudo(this.TABELA_DEC), Interesses.carregar(), Crm.carregar()]);
        this.d = { calls, decisoes };
        this.carregado = true; this.erro = null;
      } catch (err) {
        console.error(err);
        this.erro = /crm_calls|crm_call_corr|does not exist|schema cache/i.test(String(err && err.message))
          ? 'As calls ainda não estão ativas na base de dados (falta correr supabase/crm_calls.sql).'
          : 'Não foi possível carregar as calls: ' + ((err && err.message) || err);
        throw err;
      } finally { this._aCarregar = null; }
    })();
    return this._aCarregar;
  },
  async gravarCall(linha) {
    const l = Object.assign({}, linha, { atualizado_em: new Date().toISOString() });
    if (!l.id) { l.id = crypto.randomUUID(); l.criado_por = this.eu(); }
    const { data, error } = await supabaseClient.from(this.TABELA).upsert(l).select().single();
    if (error) throw error;
    const k = this.d.calls.findIndex(x => x.id === data.id);
    if (k >= 0) this.d.calls[k] = data; else this.d.calls.push(data);
    return data;
  },
  async apagarCall(id) {
    const { error } = await supabaseClient.from(this.TABELA).delete().eq('id', id);
    if (error) throw error;
    this.d.calls = this.d.calls.filter(x => x.id !== id);
    this.d.decisoes = this.d.decisoes.filter(x => x.call_id !== id);
    (Crm.d.oportunidades || []).forEach(o => { if (o.call_id === id) o.call_id = null; });
  },
  decisao(callId, interesseId) { return this.d.decisoes.find(x => x.call_id === callId && x.interesse_id === interesseId) || null; },
  // Grava (ou, com estado vazio, apaga) a decisão sobre uma empresa nesta call.
  async gravarDecisao(callId, interesseId, mudar) {
    const atual = this.decisao(callId, interesseId);
    const novo = Object.assign({ id: atual ? atual.id : crypto.randomUUID(), call_id: callId, interesse_id: interesseId, estado: '', notas: '', oportunidade_id: null },
      atual || {}, mudar, { atualizado_por: this.eu(), atualizado_em: new Date().toISOString() });
    if (!novo.estado) {
      if (!atual) return null;
      const { error } = await supabaseClient.from(this.TABELA_DEC).delete().eq('id', atual.id);
      if (error) throw error;
      this.d.decisoes = this.d.decisoes.filter(x => x.id !== atual.id);
      return null;
    }
    const { data, error } = await supabaseClient.from(this.TABELA_DEC).upsert(novo).select().single();
    if (error) throw error;
    const k = this.d.decisoes.findIndex(x => x.id === data.id);
    if (k >= 0) this.d.decisoes[k] = data; else this.d.decisoes.push(data);
    return data;
  },

  // ============================ Radar ============================
  ctx() {
    return {
      decisoes: this.L().indexarDecisoes(this.d.decisoes), hoje: this.hoje(),
      nomeTema: id => Interesses.nomeTema(id) || '(tema apagado)',
      contaDe: i => i.conta_id && Crm.idx.conta ? Crm.idx.conta.get(i.conta_id) || null : null
    };
  },
  radar(call) { return this.L().radarDaCall(call, Interesses.d.interesses, this.ctx()); },
  callsDoInteresse(i) {
    const c = this.ctx();
    return this.L().callsDoInteresse(i, this.d.calls, Object.assign(c, { conta: c.contaDe(i) }));
  },

  // ============================ Textos ============================
  data(iso) { return iso ? DateUtil.formatShort(DateUtil.parseISO(iso)) : '—'; },
  euros(v) { return v == null || v === '' ? '' : Number(v).toLocaleString('pt-PT', { maximumFractionDigits: 0 }) + ' €'; },
  nomeCall(c) { return [c.programa, c.titulo].filter(Boolean).join(' — '); },
  link(url) { return /^https?:\/\//i.test(String(url || '')) ? url : ''; },
  htmlEstado(c, hoje) {
    const e = this.L().estado(c, hoje);
    const cls = { aberta: 'ativo', prevista: 'prospeto', fechada: 'inativo', arquivada: 'inativo' }[e];
    return `<span class="crm-estado crm-estado-${cls}">${this.L().ESTADOS[e]}</span>`;
  },
  htmlFecho(c, hoje) {
    if (!c.data_fecho) return '<span class="hint">—</span>';
    const dias = this.L().diasParaFecho(c, hoje), e = this.L().estado(c, hoje);
    if (e === 'aberta' && dias <= this.L().DIAS_URGENTE) return `<span class="crm-atrasada" title="Fecha em ${dias} dia(s)">⚠ ${this.data(c.data_fecho)} · ${dias === 0 ? 'hoje' : dias + ' d'}</span>`;
    return this.data(c.data_fecho);
  },
  htmlNivel(av) {
    if (!av.elegivel) return `<span class="call-nivel call-nivel-nao" title="Pontuação ${av.pontos}">Não elegível?</span>`;
    return `<span class="call-nivel call-nivel-${av.nivel}" title="Pontuação ${av.pontos} de 100">${this.L().NIVEIS[av.nivel]} · ${av.pontos}</span>`;
  },
  htmlRazoes(av) {
    const ic = { '+': '✓', '-': '✗', '!': '⚠', i: 'ℹ' }, cls = { '+': 'mais', '-': 'menos', '!': 'alerta', i: 'info' };
    return `<ul class="call-razoes">${av.razoes.map(r => `<li class="call-r-${cls[r.s]}">${ic[r.s]} ${escapeHtml(r.texto)}</li>`).join('')}</ul>`;
  },
  // Na ficha da oportunidade (js/crm.js): de que call nasceu.
  htmlLigacaoOp(callId) {
    const c = this.d.calls.find(x => x.id === callId);
    return `<p class="hint" style="margin:6px 0;">📣 Call: ${c ? `<a href="#" data-call-acao="abrir" data-id="${escapeAttr(c.id)}">${escapeHtml(this.nomeCall(c))}</a>` : 'ligada a uma call'}</p>`;
  },
  // Na ficha do interesse (js/interesses.js): as calls ativas que encaixam.
  htmlCallsDoInteresse(i) {
    if (!this.carregado || !i || !i.id || !Crm.podeVer()) return '';
    const lista = this.callsDoInteresse(i), hoje = this.hoje();
    return `<div class="call-do-int"><span class="rotulo-campo">📣 Calls abertas ou previstas que encaixam</span>
      ${lista.length ? lista.map(x => `<div class="call-do-int-linha" data-call-acao="abrir" data-id="${escapeAttr(x.call.id)}" title="${escapeAttr(x.avaliacao.razoes.map(r => r.texto).join('\n'))}">
          ${this.htmlNivel(x.avaliacao)} <b>${escapeHtml(this.nomeCall(x.call))}</b> <span class="hint">· fecha ${this.htmlFecho(x.call, hoje)}${x.decisao ? ' · ' + escapeHtml(this.L().DECISOES[x.decisao.estado]) : ''}</span></div>`).join('')
        : '<p class="hint" style="margin:4px 0;">Nenhuma, por agora. Quando se registar uma call com temas deste interesse, aparece aqui.</p>'}</div>`;
  },

  // ============================ Separador "Calls I&D" ============================
  async renderAba() {
    const el = document.getElementById('crmCallsCorpo');
    if (!el) return;
    this.ligarAba(el);
    if (!this.carregado) {
      el.innerHTML = '<p class="hint" style="padding:12px 0;">A carregar as calls…</p>';
      try { await this.carregar(); } catch (e) { el.innerHTML = `<p class="hint" style="color:var(--vermelho);padding:12px 0;">${escapeHtml(this.erro)}</p>`; return; }
    }
    this.desenharAba(el);
  },
  desenharAba(el) {
    const L = this.L(), f = this.filtros, hoje = this.hoje();
    const todas = this.d.calls;
    const radares = new Map(todas.map(c => [c.id, L.resumoRadar(this.radar(c))]));
    let lista = L.filtrar(todas, f, { hoje, nomesTemas: c => (c.tema_ids || []).map(t => Interesses.nomeTema(t)).join(' ') });
    const o = this.ord, mult = o.dir === 'desc' ? -1 : 1;
    const valor = {
      call: c => this.nomeCall(c), ambito: c => c.ambito, abre: c => c.data_abertura || '', fecho: c => c.data_fecho || '',
      estado: c => L.estado(c, hoje), empresas: c => String(radares.get(c.id).compativeis).padStart(5, '0')
    }[o.k] || (c => c.data_fecho || '');
    lista = lista.slice().sort((a, b) => {
      const va = valor(a), vb = valor(b);
      if (!va || !vb) return !va && !vb ? 0 : (!va ? 1 : -1);
      return String(va).localeCompare(String(vb), 'pt', { numeric: true, sensitivity: 'base' }) * mult;
    });
    const ativas = todas.filter(c => L.ativa(c, hoje));
    const aFechar = ativas.filter(c => L.estado(c, hoje) === 'aberta' && c.data_fecho && L.diasParaFecho(c, hoje) <= L.DIAS_URGENTE).length;
    const empresas = new Set();
    ativas.forEach(c => this.radar(c).forEach(x => { if (x.avaliacao.elegivel && !(x.decisao && x.decisao.estado === 'descartada')) empresas.add(x.interesse.id); }));
    const emCurso = ativas.reduce((s, c) => s + radares.get(c.id).emCurso, 0);
    const th = (k, r) => `<th data-call-ordenar="${k}"${o.k === k ? ` class="ord-${o.dir}"` : ''}>${r}</th>`;
    const temas = Interesses.L().temasParaEscolher(Interesses.d.temas, f.tema ? [f.tema] : []);
    el.innerHTML = `<div class="filters crm-barra">
        <label class="zoom-label">Estado <select data-call-filtro="estado"><option value="ativas"${f.estado === 'ativas' ? ' selected' : ''}>Abertas e previstas</option><option value=""${!f.estado ? ' selected' : ''}>Todas</option>${Object.entries(L.ESTADOS).map(([k, v]) => `<option value="${k}"${f.estado === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="zoom-label">Âmbito <select data-call-filtro="ambito"><option value="">Todos</option>${Object.entries(L.AMBITOS).map(([k, v]) => `<option value="${k}"${f.ambito === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="zoom-label">Tema <select data-call-filtro="tema"><option value="">Todos</option>${temas.map(t => `<option value="${escapeAttr(t.id)}"${f.tema === t.id ? ' selected' : ''}>${escapeHtml(t.nome)}</option>`).join('')}</select></label>
        <label class="zoom-label">Pesquisar <input type="text" data-call-filtro="texto" value="${escapeAttr(f.texto)}" placeholder="Título, programa, referência…"></label>
        <span class="crm-barra-fim"><span class="hint">${lista.length} de ${todas.length}</span>
          ${this.edita() ? `<button type="button" class="ib ib-pri" data-call-acao="nova" data-tip="Registar uma call de financiamento" aria-label="Nova call">${Icones.svg('plus')}<span>Nova call</span></button>` : ''}</span>
      </div>
      <div class="crm-kpis">
        <div class="crm-kpi"><b>${ativas.length}</b><span>abertas ou previstas</span></div>
        <div class="crm-kpi${aFechar ? ' int-kpi-alerta' : ''}"><b>${aFechar}</b><span>fecham em ${L.DIAS_URGENTE} dias</span></div>
        <div class="crm-kpi"><b>${empresas.size}</b><span>interesses compatíveis</span></div>
        <div class="crm-kpi"><b>${emCurso}</b><span>empresas em contacto</span></div>
      </div>
      ${lista.length ? `<div class="table-scroll"><table class="tabela-crud"><thead><tr>${th('call', 'Call')}${th('ambito', 'Âmbito')}<th>Temas</th>${th('abre', 'Abre')}${th('fecho', 'Fecha')}${th('estado', 'Estado')}${th('empresas', 'Empresas compatíveis')}<th>Em contacto</th></tr></thead><tbody>
        ${lista.map(c => { const r = radares.get(c.id); return `<tr class="crm-linha" data-call-acao="abrir" data-id="${escapeAttr(c.id)}">
          <td><b>${escapeHtml(c.titulo)}</b>${c.programa || c.referencia ? `<br><span class="hint">${escapeHtml([c.programa, c.referencia].filter(Boolean).join(' · '))}</span>` : ''}</td>
          <td>${L.AMBITOS[c.ambito] || ''}${c.regiao ? `<br><span class="hint">${escapeHtml(c.regiao)}</span>` : ''}</td>
          <td>${(c.tema_ids || []).map(t => Interesses.nomeTema(t)).filter(Boolean).map(n => `<span class="chip">${escapeHtml(n)}</span>`).join('') || '<span class="hint">—</span>'}</td>
          <td>${this.data(c.data_abertura)}</td>
          <td>${this.htmlFecho(c, hoje)}</td>
          <td>${this.htmlEstado(c, hoje)}</td>
          <td>${r.compativeis ? `<b>${r.compativeis}</b>${r.fortes ? ` <span class="hint">(${r.fortes} forte${r.fortes > 1 ? 's' : ''})</span>` : ''}` : '<span class="hint">0</span>'}</td>
          <td>${r.emCurso || r.confirmadas ? `${r.emCurso}${r.confirmadas ? ` <span class="hint">· ${r.confirmadas} confirmada(s)</span>` : ''}` : '<span class="hint">—</span>'}</td></tr>`; }).join('')}</tbody></table></div>`
        : Crm.vazioHtml(todas.length ? 'Nenhuma call com estes filtros.' : 'Ainda não há calls registadas. Quando souberes de um aviso aberto ou previsto, regista-o em "Nova call": a app mostra logo que empresas com interesses de I&D podem encaixar.')}`;
  },
  ligarAba(el) {
    if (el._callLigado) return;
    el._callLigado = true;
    const filtro = ev => {
      const c = ev.target.closest('[data-call-filtro]');
      if (!c) return;
      const k = c.dataset.callFiltro;
      this.filtros[k] = c.value;
      const pos = c.selectionStart;
      this.desenharAba(el);
      if (c.tagName === 'INPUT') {
        const novo = el.querySelector(`[data-call-filtro="${k}"]`);
        if (novo) { novo.focus(); try { novo.setSelectionRange(pos, pos); } catch (e) { /* sem seleção */ } }
      }
    };
    el.addEventListener('change', ev => { if (ev.target.tagName !== 'INPUT') filtro(ev); });
    el.addEventListener('input', ev => { if (ev.target.tagName === 'INPUT') filtro(ev); });
    el.addEventListener('click', ev => {
      const th = ev.target.closest('[data-call-ordenar]');
      if (!th) return;
      const k = th.dataset.callOrdenar;
      if (this.ord.k === k) this.ord.dir = this.ord.dir === 'asc' ? 'desc' : 'asc'; else this.ord = { k, dir: 'asc' };
      this.desenharAba(el);
    });
  },
  aposMudanca() {
    if (App.abaAtiva === 'crmCalls') this.renderAba();
    if (App.abaAtiva === 'crmInteresses') Interesses.renderAba();
  },

  // ============================ Ficha da call ============================
  async abrir(id) {
    if (!Crm.podeVer()) return;
    try { await this.carregar(); } catch (e) { App.toast(this.erro || 'Erro ao carregar.'); return; }
    const c = id ? this.d.calls.find(x => x.id === id) : null;
    if (id && !c) { App.toast('Esta call já não existe.'); return; }
    const call = c ? Object.assign({}, c) : this.L().nova({ responsavel_id: this.eu() });
    const titulo = c ? `Call — ${c.titulo}` : 'Nova call';
    Crm.abrir(titulo, `${this.htmlForm(call)}${c ? '<div data-call-radar></div><div data-call-ops></div>' : '<p class="hint">Depois de gravada, aparecem aqui as empresas compatíveis.</p>'}`, true,
      c ? { chave: 'call:' + id, rotulo: titulo, reabrir: () => this.abrir(id) } : null);
    const raiz = Crm.corpo();
    this.ligarForm(raiz, call);
    if (c) { this.desenharRadar(raiz, c); this.desenharOps(raiz, c); }
  },
  htmlForm(c) {
    const L = this.L(), so = !this.edita(), dis = so ? ' disabled' : '';
    const temas = Interesses.L().temasParaEscolher(Interesses.d.temas, c.tema_ids);
    const trl = v => ['', 1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<option value="${n}"${String(v == null ? '' : v) === String(n) ? ' selected' : ''}>${n === '' ? '—' : 'TRL ' + n}</option>`).join('');
    const opt = (mapa, v) => Object.entries(mapa).map(([k, r]) => `<option value="${escapeAttr(k)}"${k === (v || '') ? ' selected' : ''}>${escapeHtml(r)}</option>`).join('');
    const url = this.link(c.ligacao);
    return `<div class="call-form">
      ${so ? '<p class="crm-aviso-so-ver">Só quem edita o CRM pode alterar as calls.</p>' : ''}
      <div class="row-2">
        <label><span class="rotulo-campo"><span class="obrig">*</span> Título</span><input type="text" data-cf="titulo" value="${escapeAttr(c.titulo)}" placeholder="Ex.: Inovação produtiva — economia circular"${dis}></label>
        <label>Programa <input type="text" data-cf="programa" list="callProgramas" value="${escapeAttr(c.programa)}" placeholder="Ex.: Portugal 2030, Horizonte Europa…"${dis}>
          <datalist id="callProgramas">${L.PROGRAMAS.map(p => `<option value="${escapeAttr(p)}">`).join('')}</datalist></label>
      </div>
      <div class="row-3">
        <label>Referência do aviso <input type="text" data-cf="referencia" value="${escapeAttr(c.referencia)}" placeholder="Ex.: HORIZON-CL4-2027-…"${dis}></label>
        <label>Entidade gestora <input type="text" data-cf="entidade" value="${escapeAttr(c.entidade)}" placeholder="Ex.: ANI, IAPMEI, Comissão Europeia"${dis}></label>
        <label>Tipo de ação <input type="text" data-cf="tipo_acao" value="${escapeAttr(c.tipo_acao)}" placeholder="Ex.: co-promoção, RIA, IA"${dis}></label>
      </div>
      <div class="row-3">
        <label>Âmbito <select data-cf="ambito"${dis}>${opt(L.AMBITOS, c.ambito)}</select></label>
        <label>Região elegível <select data-cf="regiao"${dis}><option value="">Sem restrição</option>${L.REGIOES.map(r => `<option${r === c.regiao ? ' selected' : ''}>${escapeHtml(r)}</option>`).join('')}</select></label>
        <label>Responsável <select data-cf="responsavel_id"${dis}><option value="">—</option>${Interesses.pessoas(c.responsavel_id).map(p => `<option value="${escapeAttr(p.id)}"${p.id === c.responsavel_id ? ' selected' : ''}>${escapeHtml(p.nome)}</option>`).join('')}</select></label>
      </div>
      <div class="row-3">
        <label>Abre <input type="date" data-cf="data_abertura" value="${escapeAttr(c.data_abertura || '')}"${dis}></label>
        <label>Fecha <input type="date" data-cf="data_fecho" value="${escapeAttr(c.data_fecho || '')}"${dis}></label>
        <label><span class="rotulo-campo">TRL pedido <span class="nota">(de … a)</span></span><span class="call-trl"><select data-cf="trl_min"${dis}>${trl(c.trl_min)}</select><select data-cf="trl_max"${dis}>${trl(c.trl_max)}</select></span></label>
      </div>
      <div class="row-3">
        <label>Dotação (€) <input type="number" min="0" step="1000" data-cf="dotacao" value="${c.dotacao == null ? '' : escapeAttr(c.dotacao)}"${dis}></label>
        <label>Taxa de apoio (%) <input type="number" min="0" max="100" step="1" data-cf="taxa_apoio" value="${c.taxa_apoio == null ? '' : escapeAttr(c.taxa_apoio)}"${dis}></label>
        <span class="call-checks">
          <label><input type="checkbox" data-cf="so_pme"${c.so_pme ? ' checked' : ''}${dis}> Só para PME</label>
          <label><input type="checkbox" data-cf="exige_consorcio"${c.exige_consorcio ? ' checked' : ''}${dis}> Exige consórcio</label>
          ${c.id ? `<label><input type="checkbox" data-cf="arquivada"${c.arquivada ? ' checked' : ''}${dis}> Arquivada</label>` : ''}</span>
      </div>
      <div class="int-temas-campo"><span class="rotulo-campo">Temas <span class="nota">(é por eles que se encontram as empresas)</span></span>
        <div class="int-temas">${temas.length ? temas.map(t => `<label class="chip-projeto int-tema${(c.tema_ids || []).includes(t.id) ? ' ativo' : ''}"><input type="checkbox" data-cf-tema value="${escapeAttr(t.id)}"${(c.tema_ids || []).includes(t.id) ? ' checked' : ''}${dis}>${escapeHtml(t.nome)}</label>`).join('') : '<span class="hint">Ainda não há temas (Configurações → Funil CRM).</span>'}</div></div>
      <label>Ligação para o aviso <span class="call-link"><input type="url" data-cf="ligacao" value="${escapeAttr(c.ligacao)}" placeholder="https://…"${dis}>${url ? `<a class="btn btn-sm" href="${escapeAttr(url)}" target="_blank" rel="noopener">Abrir ↗</a>` : ''}</span></label>
      <label>Resumo <textarea data-cf="resumo" rows="3" placeholder="Objetivo do aviso, o que financia, quem pode concorrer…"${dis}>${escapeHtml(c.resumo)}</textarea></label>
      <label>Notas internas <textarea data-cf="notas" rows="2"${dis}>${escapeHtml(c.notas)}</textarea></label>
      ${so ? '' : `<div class="crm-acoes-form barra-guardar">
        <span data-call-msg class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        <button type="button" class="btn btn-primary" data-call-form="guardar" data-guardar>${c.id ? 'Guardar' : 'Registar call'}</button>
        <button type="button" class="btn" data-call-form="cancelar">Cancelar</button>
        ${c.id ? '<button type="button" class="btn btn-danger" data-call-form="eliminar">Eliminar</button>' : ''}
      </div>`}
    </div>`;
  },
  ligarForm(raiz, c) {
    const L = this.L();
    raiz.querySelectorAll('[data-cf-tema]').forEach(cb => cb.addEventListener('change', () => cb.closest('.int-tema').classList.toggle('ativo', cb.checked)));
    const botao = n => raiz.querySelector(`[data-call-form="${n}"]`);
    if (!botao('guardar')) return;
    const msg = raiz.querySelector('[data-call-msg]');
    botao('cancelar').addEventListener('click', () => Crm.fecharOuVoltar());
    botao('guardar').addEventListener('click', async () => {
      const v = {};
      raiz.querySelectorAll('[data-cf]').forEach(x => { v[x.dataset.cf] = x.type === 'checkbox' ? x.checked : x.value; });
      v.tema_ids = [...raiz.querySelectorAll('[data-cf-tema]:checked')].map(x => x.value);
      const nova = L.paraGravar(Object.assign({}, c, v));
      const erro = L.validar(nova);
      if (erro) { msg.textContent = erro; return; }
      if (!nova.tema_ids.length && !confirm('Esta call não tem temas: o radar só vai encontrar empresas que a tenham referido pelo nome. Gravar assim?')) return;
      const b = botao('guardar');
      b.disabled = true;
      try {
        const g = await this.gravarCall(nova);
        App.formGuardado(raiz);
        this.aposMudanca();
        if (c.id) { App.toast('Call guardada.'); this.abrir(g.id); }
        else {
          const n = this.L().resumoRadar(this.radar(g)).compativeis;
          Crm.fecharOuVoltar();
          this.abrir(g.id);
          App.toast(`Call registada. ${n ? n + ' interesse(s) compatível(eis) — vê o radar em baixo.' : 'Por agora nenhum interesse encaixa.'}`);
        }
      } catch (err) { console.error(err); msg.textContent = 'Não foi possível gravar: ' + (err.message || err); }
      finally { b.disabled = false; }
    });
    const bEl = botao('eliminar');
    if (bEl) bEl.addEventListener('click', async () => {
      const n = this.d.decisoes.filter(x => x.call_id === c.id).length;
      if (!confirm(`Eliminar esta call?${n ? ` Perdem-se também as ${n} decisão(ões) sobre empresas.` : ''} As oportunidades criadas a partir dela ficam, só deixam de estar ligadas. Não se pode desfazer. (Para a tirar da lista, basta marcá-la como "Arquivada".)`)) return;
      try { await this.apagarCall(c.id); App.formGuardado(raiz); Crm.fecharOuVoltar(); this.aposMudanca(); App.toast('Call eliminada.'); }
      catch (err) { console.error(err); msg.textContent = 'Não foi possível eliminar: ' + (err.message || err); }
    });
  },

  // O radar da call: empresas compatíveis, porquê, e o que se decidiu sobre cada uma.
  desenharRadar(raiz, call) {
    const el = raiz.querySelector('[data-call-radar]');
    if (!el) return;
    const L = this.L(), todos = this.radar(call), edita = this.edita();
    const mostrar = this.radarTodas ? todos : todos.filter(x => x.decisao || (x.avaliacao.elegivel && x.avaliacao.nivel !== 'fraca'));
    const escondidas = todos.length - mostrar.length;
    const r = L.resumoRadar(todos);
    el.innerHTML = `<h4 class="crm-h">🎯 Radar — empresas com interesses compatíveis</h4>
      <p class="hint" style="margin-top:0;">${r.compativeis} compatível(eis)${r.fortes ? `, ${r.fortes} forte(s)` : ''} · ${r.emCurso} em contacto · ${r.confirmadas} confirmada(s). A pontuação vem dos temas em comum, âmbito, TRL, maturidade e de a empresa só avançar com apoio; os ⚠ são condições do aviso a confirmar.</p>
      ${mostrar.length ? mostrar.map(x => this.htmlItemRadar(call, x, edita)).join('') : Crm.vazioHtml(todos.length ? 'Só há correspondências fracas ou não elegíveis.' : 'Nenhum interesse de I&D em aberto encaixa nesta call (temas em comum). Confirma os temas da call.')}
      ${escondidas || this.radarTodas ? `<label class="hint" style="display:block;margin-top:6px;"><input type="checkbox" data-call-radar-todas${this.radarTodas ? ' checked' : ''}> Mostrar também as fracas e as não elegíveis${escondidas ? ` (${escondidas})` : ''}</label>` : ''}`;
    const tudo = el.querySelector('[data-call-radar-todas]');
    if (tudo) tudo.addEventListener('change', () => { this.radarTodas = tudo.checked; this.desenharRadar(raiz, call); });
    el.querySelectorAll('[data-call-dec]').forEach(s => s.addEventListener('change', async () => {
      const intId = s.dataset.callDec;
      try { await this.gravarDecisao(call.id, intId, { estado: s.value }); this.desenharRadar(raiz, call); this.aposMudanca(); }
      catch (err) { console.error(err); App.toast('Não foi possível gravar: ' + (err.message || err)); this.desenharRadar(raiz, call); }
    }));
    el.querySelectorAll('[data-call-dec-notas]').forEach(t => t.addEventListener('change', async () => {
      try { await this.gravarDecisao(call.id, t.dataset.callDecNotas, { notas: t.value.trim() }); App.toast('Nota guardada.'); }
      catch (err) { console.error(err); App.toast('Não foi possível gravar: ' + (err.message || err)); }
    }));
    el.querySelectorAll('[data-call-criar-op]').forEach(b => b.addEventListener('click', () => this.criarOportunidade(call, b.dataset.callCriarOp)));
  },
  htmlItemRadar(call, x, edita) {
    const L = this.L(), i = x.interesse, d = x.decisao;
    const empresa = Interesses.nomeEmpresa(i);
    const opId = (d && d.oportunidade_id) || null;
    const op = opId && Crm.idx.op ? Crm.idx.op.get(opId) : null;
    const dis = edita ? '' : ' disabled';
    let acaoOp = '';
    if (op) acaoOp = `<button type="button" class="btn btn-sm" data-call-acao="abrir-op" data-id="${escapeAttr(op.id)}">Ver oportunidade</button>`;
    else if (edita && d && ['interessada', 'confirmada'].includes(d.estado)) {
      acaoOp = i.conta_id ? `<button type="button" class="btn btn-sm btn-primary" data-call-criar-op="${escapeAttr(i.id)}">Criar oportunidade</button>`
        : '<span class="hint" title="Cria primeiro a conta no CRM e liga-a ao interesse">Sem conta no CRM</span>';
    }
    return `<div class="call-radar-item${x.avaliacao.elegivel ? '' : ' call-radar-nao'}${d && d.estado === 'descartada' ? ' call-radar-descartada' : ''}">
      <div class="call-radar-cab">${this.htmlNivel(x.avaliacao)} <b>${escapeHtml(empresa)}</b>${i.conta_id ? '' : ' <span class="hint">(sem conta)</span>'} —
        <a href="#" data-int-acao="abrir" data-id="${escapeAttr(i.id)}">${escapeHtml(i.titulo)}</a>
        <span class="hint">· ${escapeHtml(Interesses.L().NATUREZAS_CURTAS[i.natureza] || '')}${i.responsavel_id ? ' · resp. ' + escapeHtml(Interesses.nomePessoa(i.responsavel_id)) : ''}</span></div>
      ${this.htmlRazoes(x.avaliacao)}
      <div class="call-radar-acoes">
        <select data-call-dec="${escapeAttr(i.id)}"${dis}><option value="">Por decidir</option>${Object.entries(L.DECISOES).map(([k, v]) => `<option value="${k}"${d && d.estado === k ? ' selected' : ''}>${v}</option>`).join('')}</select>
        ${d ? `<input type="text" data-call-dec-notas="${escapeAttr(i.id)}" value="${escapeAttr(d.notas || '')}" placeholder="Nota (quem contactou, o que disse…)"${dis}>` : ''}
        ${acaoOp}
      </div></div>`;
  },
  desenharOps(raiz, call) {
    const el = raiz.querySelector('[data-call-ops]');
    if (!el) return;
    const ops = (Crm.d.oportunidades || []).filter(o => o.call_id === call.id);
    el.innerHTML = ops.length ? `<h4 class="crm-h">Oportunidades desta call</h4><div class="crm-lista">${ops.map(o => `<div class="crm-item crm-item-linha">
        <span class="crm-item-texto"><b>${escapeHtml(o.titulo)}</b> · ${escapeHtml(Interesses.nomeConta(o.conta_id))}</span>
        <button type="button" class="btn btn-sm" data-call-acao="abrir-op" data-id="${escapeAttr(o.id)}">Abrir</button></div>`).join('')}</div>` : '';
  },
  // Confirmada (ou interessada): abre uma oportunidade nova já preenchida; ao criá-la, fica ligada à call, à decisão e ao interesse.
  criarOportunidade(call, interesseId) {
    const i = Interesses.d.interesses.find(x => x.id === interesseId);
    if (!i || !i.conta_id) return;
    const norm = t => this.L().norm(t).replace(/[^a-z0-9]/g, '');
    const tipo = Crm.tiposAtivos().find(t => /id$|investigacao|inovacao/.test(norm(t.nome)) || norm(t.nome).includes('projetosdeid'));
    Crm.abrirOportunidade(null, i.conta_id, {
      titulo: i.titulo, tipo_id: tipo ? tipo.id : null, origem: 'Call de financiamento', call_id: call.id,
      descricao: [i.descricao, `Call: ${this.nomeCall(call)}${call.referencia ? ' (' + call.referencia + ')' : ''}${call.data_fecho ? ' — fecha a ' + this.data(call.data_fecho) : ''}`].filter(Boolean).join('\n\n'),
      aoCriar: async op => {
        await this.gravarDecisao(call.id, i.id, { estado: 'confirmada', oportunidade_id: op.id });
        await Interesses.gravar(Object.assign({}, i, { oportunidade_id: op.id, estado: 'convertido' }));
        Interesses.aposMudanca();
        this.aposMudanca();
      }
    });
  },

  // ============================ Arranque ============================
  ligar() {
    document.addEventListener('click', ev => {
      const b = ev.target.closest('[data-call-acao]');
      if (!b) return;
      const a = b.dataset.callAcao;
      if (a === 'abrir') { ev.preventDefault(); this.abrir(b.dataset.id); }
      else if (a === 'nova') { ev.preventDefault(); if (this.edita()) this.abrir(null); }
      else if (a === 'abrir-op') { ev.preventDefault(); Crm.abrirOportunidade(b.dataset.id); }
    });
  }
};
if (typeof module !== 'undefined') module.exports = Calls;
