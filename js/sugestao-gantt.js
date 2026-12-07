// "Sugerir Gantt" (botão na barra do Gantt): 1) copiar o pedido; 2) colar a resposta do assistente; 3) ajustar a
// pré-visualização e criar as tarefas. A app não envia nada para fora e nada é gravado antes do último botão; as tarefas
// criadas são normais (um só passo no ↶ Desfazer) e nada do que já existe é apagado. Regras em js/sugestao-gantt-logica.js.
const SugestaoGantt = {
  estado: null,
  rascunhos: {},   // projetoId -> resposta colada, para não se perder se a janela for fechada sem querer

  projeto() { return this.estado ? App.state.projetos[this.estado.projetoId] : null; },
  aberta() { return !!document.getElementById('sgRaiz') && App.els.modalBackdrop.classList.contains('aberto'); },
  nomeDe(id) { const r = App.state.recursos.find(x => x.id === id); return r ? r.nome : '—'; },

  // Num projeto que já tem Gantt, só se avança depois de escolher expressamente acrescentar-lhe tarefas (ver renderAviso).
  abrir() {
    const p = App.projetoAtivo();
    if (!p || !App.possoEditarProjeto(p.id)) return;
    const estado = this.estado = { projetoId: p.id, passo: 'aviso', orc: null, notaOrc: '', pessoas: [], inicio: '', resposta: this.rascunhos[p.id] || '', tarefas: null };
    App.abrirModal('Sugerir Gantt', '<div id="sgRaiz"></div>', { largo: true, alteracoes: () => estado.passo !== 'aviso' && !!(estado.resposta.trim() || estado.tarefas) });
    if (p.tarefas.length) this.renderAviso(p);
    else this.preparar(estado);
  },
  renderAviso(p) {
    const estado = this.estado, raiz = document.getElementById('sgRaiz');
    if (!raiz) return;
    const n = p.tarefas.length;
    raiz.innerHTML = `
      <p style="margin-top:0;">O projeto <b>${escapeHtml(App.rotuloProjetoCompleto(p))}</b> <b>já tem um Gantt, com ${n} ${n === 1 ? 'tarefa' : 'tarefas'}</b>.</p>
      <div class="sg-caixa sg-avisos">
        <b>"Sugerir Gantt" não substitui nem corrige o que existe: acrescenta outro conjunto de tarefas por baixo.</b>
        <ul>
          <li>Se este trabalho já está planeado, fica tudo em duplicado.</li>
          <li>As horas das tarefas novas somam-se às alocações e à capacidade.</li>
          <li>O ↶ Desfazer retira-as de uma vez, mas só enquanto não fizeres mais de 5 alterações nem recarregares a página.</li>
        </ul>
      </div>
      <div class="sg-botoes">
        <button type="button" class="btn btn-primary" id="sgCancelar">Cancelar</button>
        <button type="button" class="btn" id="sgAcrescentar">Acrescentar ao Gantt existente</button>
      </div>`;
    const cancelar = raiz.querySelector('#sgCancelar');
    cancelar.addEventListener('click', () => { this.estado = null; App.fecharModal(); });
    raiz.querySelector('#sgAcrescentar').addEventListener('click', () => { if (this.estado === estado) this.preparar(estado); });
    cancelar.focus(); // um Enter distraído cancela, nunca avança
  },
  async preparar(estado) {
    estado.passo = 'a-ler';
    const raizAviso = document.getElementById('sgRaiz');
    if (raizAviso) raizAviso.innerHTML = '<p class="hint">A ler os dados do projeto…</p>';
    let p = App.state.projetos[estado.projetoId];
    if (!p) return;
    await App.relerHorasDoOrcamento([p.id]);
    await this.carregarOrcamento(App.state.projetos[estado.projetoId] || p, estado);
    if (this.estado !== estado || !this.aberta()) return;   // a janela foi fechada (ou trocada) entretanto
    p = App.state.projetos[estado.projetoId];
    if (!p) return;
    const hoje = DateUtil.todayISO();
    const base = p.dataInicio && p.dataInicio > hoje ? p.dataInicio : (p.tarefas.length ? hoje : (p.dataInicio || hoje));
    estado.inicio = Agendamento.proximoDiaUtil(base, App.feriadosSet());
    this.prepararPessoas();
    this.renderPedido();
  },

  // As horas do orçamento (descrições, pessoas e horas — nunca valores) estão copiadas no próprio projeto, por isso o
  // gestor tem-nas mesmo sem acesso ao Comercial. Enquanto a base de dados não tiver essa cópia
  // (supabase/projeto_horas_orcamento.sql), só quem tem CRM as lê, diretamente do orçamento.
  async carregarOrcamento(p, estado) {
    estado.orc = SugestaoGanttLogica.orcamentoDaCopia(p.orcamentoHoras);
    if (estado.orc) return;
    if (Sync.temOrcamentoHoras === true) { estado.notaOrc = 'Este projeto não tem um orçamento com horas: o pedido leva só os dados do projeto.'; return; }
    if (typeof Crm === 'undefined' || typeof Orc === 'undefined' || !Crm.podeVer()) { estado.notaOrc = 'Não tens acesso ao orçamento (módulo Comercial): o pedido leva só os dados do projeto.'; return; }
    try {
      await Crm.carregar();
      const ops = Crm.d.oportunidades.filter(o => o.projeto_id === p.id);
      if (!ops.length) { estado.notaOrc = 'Este projeto não está ligado a nenhuma oportunidade do CRM: o pedido leva só os dados do projeto.'; return; }
      const idsOps = new Set(ops.map(o => o.id));
      const propostas = Crm.d.propostas.filter(x => idsOps.has(x.oportunidade_id));
      const idsProp = new Set(propostas.map(x => x.id));
      const vigente = ops.map(o => CrmLogica.propostaVigente(Crm.d.propostas, o.id)).find(Boolean);
      const resumo = SugestaoGanttLogica.escolherOrcamento(Orc.d.resumos.filter(o => idsProp.has(o.proposta_id)), vigente ? vigente.id : null);
      if (!resumo) { estado.notaOrc = Orc.indisponivel || 'A oportunidade deste projeto ainda não tem orçamento: o pedido leva só os dados do projeto.'; return; }
      const linhas = SugestaoGanttLogica.linhasDoOrcamento(await Orc.carregarCompleto(resumo.id));
      if (!linhas.length) { estado.notaOrc = `O orçamento v${resumo.versao} não tem linhas com horas.`; return; }
      estado.orc = { versao: resumo.versao, estado: resumo.estado, linhas };
    } catch (err) {
      console.error(err);
      estado.notaOrc = 'Não consegui ler o orçamento: o pedido leva só os dados do projeto.';
    }
  },

  linhas() { return this.estado.orc ? this.estado.orc.linhas : []; },
  horasOrcamento() { return Math.round(this.linhas().reduce((s, l) => s + l.horas, 0) * 100) / 100; },
  // Pessoas que o pedido nomeia por código: as do orçamento, os gestores do projeto e quem já está em tarefas.
  prepararPessoas() {
    const p = this.projeto();
    const gestores = new Set(App.gestoresDoProjeto(p));
    const ids = new Set([...this.linhas().map(l => l.recursoId), ...gestores]);
    p.tarefas.forEach(t => (t.recursoIds || []).forEach(id => ids.add(id)));
    const doOrcamento = new Set(this.linhas().map(l => l.recursoId));
    const pessoas = [...ids].map(id => App.state.recursos.find(r => r.id === id))
      .filter(r => r && (doOrcamento.has(r.id) || !App.recursoInativo(r)))
      .map(r => { const e = App.state.equipas.find(x => x.id === r.equipaId); return { id: r.id, nome: r.nome, equipa: e ? e.nome : '', gestor: gestores.has(r.id) }; });
    const codigos = this.codigosGuardados(p.id);
    this.estado.pessoas = SugestaoGanttLogica.codificarPessoas(pessoas, codigos);
    this.estado.pessoas.forEach(q => { codigos[q.id] = q.codigo; });
    this.estado.codigos = codigos;
    try { localStorage.setItem(this.CHAVE_CODIGOS + p.id, JSON.stringify(codigos)); } catch (err) { /* fica só em memória */ }
  },
  // Que código teve cada pessoa nos pedidos deste projeto (neste navegador): mantém-se entre aberturas da janela.
  CHAVE_CODIGOS: 'gestor.sugestaoGantt.codigos.',
  codigosGuardados(projetoId) {
    if (this.estado.codigos) return this.estado.codigos;
    try { return JSON.parse(localStorage.getItem(this.CHAVE_CODIGOS + projetoId)) || {}; } catch (err) { return {}; }
  },
  // Para ler a resposta valem todos os códigos já dados, mesmo que a pessoa tenha saído do pedido atual.
  pessoasPorCodigo() {
    return Object.entries(this.estado.codigos || {}).filter(([id]) => App.state.recursos.some(r => r.id === id)).map(([id, codigo]) => ({ id, codigo }));
  },
  faturasDoProjeto(p) {
    return (p.faturas || []).map(f => {
      const pct = f.tipo === 'percentagem' ? Number(f.percentagem) || 0 : (p.valorVendido > 0 ? Math.round(App.valorFatura(f, p) / p.valorVendido * 10000) / 100 : 0);
      return { percentagem: pct, data: f.dataPrevista || '' };
    });
  },
  textoPedido() {
    const p = this.projeto();
    return SugestaoGanttLogica.montarPedido({
      projeto: { nome: p.nome, inicio: this.estado.inicio, fim: p.dataFim, horasVendidas: this.horasOrcamento() || p.horasVendidas },
      pessoas: this.estado.pessoas, linhas: this.linhas(), faturas: this.faturasDoProjeto(p)
    });
  },

  // ============================ Passo 1: pedido e resposta ============================
  renderPedido() {
    const e = this.estado, p = this.projeto(), raiz = document.getElementById('sgRaiz');
    if (!p || !raiz) return;
    e.passo = 'pedido';
    const link = String(p.propostaLink || '').trim();
    const orc = e.orc
      ? `<p class="hint"><b>Horas do orçamento v${escapeHtml(String(e.orc.versao))}</b> (${escapeHtml(OrcLogica.ESTADOS[e.orc.estado] || e.orc.estado)}): ${this.horasOrcamento()} h em ${e.orc.linhas.length} linha(s). São estas que valem.</p>
         ${e.orc.estado !== 'validado' ? '<p class="hint sg-alerta">Este orçamento ainda não está validado: confirma que é o adjudicado.</p>' : ''}`
      : `<p class="hint">${escapeHtml(e.notaOrc)}</p>`;
    raiz.innerHTML = `
      <p class="hint" style="margin-top:0;">Projeto <b>${escapeHtml(App.rotuloProjetoCompleto(p))}</b>. A app não envia nada para fora: copias o pedido, juntas o PDF da proposta no assistente de IA autorizado e colas aqui a resposta. Nada é criado antes de confirmares.</p>
      ${p.tarefas.length ? `<p class="hint sg-alerta">Este projeto já tem ${p.tarefas.length} tarefa(s). As sugeridas são acrescentadas; nada é apagado.</p>` : ''}
      <label style="max-width:220px;">Início do trabalho <input type="date" id="sgInicio" value="${escapeAttr(e.inicio)}"></label>
      ${orc}
      <h4 class="sg-passo">1. Copiar o pedido</h4>
      <button type="button" class="btn btn-primary" id="sgCopiar">Copiar pedido</button>
      <details class="sg-ver"><summary>Ver o que vai no pedido</summary>
        <p class="hint">Vai o nome do projeto, datas, horas, descrições das linhas do orçamento e as faturas previstas em percentagem. Não vão valores em euros nem nomes de pessoas (aparecem como P1, P2…).</p>
        <textarea id="sgPedido" rows="10" readonly></textarea></details>
      <h4 class="sg-passo">2. No assistente, anexar o PDF da proposta, colar o pedido e enviar</h4>
      <p class="hint">${link ? (/^https?:\/\//i.test(link) ? `<a href="${escapeAttr(link)}" target="_blank" rel="noopener">Abrir a proposta adjudicada</a>` : 'Proposta adjudicada: ' + escapeHtml(link)) : 'O projeto não tem a ligação para a proposta adjudicada (tópico "Documentos e ligações").'}</p>
      <h4 class="sg-passo">3. Colar a resposta</h4>
      <textarea id="sgResposta" rows="7" placeholder="Cola aqui a resposta completa do assistente (o bloco que começa por { )"></textarea>
      <p id="sgErro" class="hint sg-alerta" style="display:none;"></p>
      <button type="button" class="btn btn-primary" id="sgVerSugestao">Ver sugestão</button>`;
    const $ = id => raiz.querySelector('#' + id);
    $('sgPedido').value = this.textoPedido();
    $('sgResposta').value = e.resposta;
    $('sgInicio').addEventListener('change', ev => {
      const v = ev.target.value;
      if (!(v >= '2000-01-01')) return;
      e.inicio = Agendamento.proximoDiaUtil(v, App.feriadosSet());
      $('sgPedido').value = this.textoPedido();
    });
    $('sgInicio').addEventListener('blur', ev => { ev.target.value = e.inicio; });
    $('sgCopiar').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('sgPedido').value); App.toast('Pedido copiado. Cola-o no assistente, com o PDF da proposta.'); }
      catch (err) {
        raiz.querySelector('.sg-ver').open = true; $('sgPedido').select();
        App.toast('Não consegui copiar sozinho: o texto está selecionado, usa Ctrl+C.');
      }
    });
    $('sgResposta').addEventListener('input', ev => { e.resposta = ev.target.value; this.rascunhos[e.projetoId] = e.resposta; });
    $('sgVerSugestao').addEventListener('click', () => {
      const r = SugestaoGanttLogica.lerResposta(e.resposta, this.pessoasPorCodigo());
      if (r.erro) { $('sgErro').textContent = r.erro; $('sgErro').style.display = ''; return; }
      e.tarefas = r.tarefas; e.faturacao = r.faturacao; e.notasAssistente = r.avisos; e.problemasLeitura = r.problemas;
      this.renderPrevisao();
      App.els.modalCorpo.scrollTop = 0;
    });
  },

  // ============================ Passo 2: pré-visualização ============================
  calcular() {
    const e = this.estado, p = this.projeto(), feriados = App.feriadosSet();
    const plano = SugestaoGanttLogica.agendar(e.tarefas, { inicio: e.inicio, feriados });
    plano.problemas = e.problemasLeitura.concat(plano.problemas);
    const v = SugestaoGanttLogica.verificar(plano, {
      projeto: { horasVendidas: p.horasVendidas, fim: p.dataFim, faturas: this.faturasDoProjeto(p) },
      linhas: this.linhas(), faturacao: e.faturacao, nomeDe: id => this.nomeDe(id), feriados
    });
    return { plano, v };
  },
  linhaHtml(t, item, nivel, numeros) {
    const d = t.id, fora = !item;
    const resumo = item && item.resumo;
    let pessoas = '';
    if (resumo) {
      const soma = this.horasDoRamo(t.id);
      pessoas = soma ? `<span class="hint">Σ ${soma} h nas subtarefas</span>` : '';
    } else {
      pessoas = t.atribuicoes.map((a, i) => `<div class="sg-atr">
          <select data-k="p:${d}:${i}" data-id="${d}" data-i="${i}" data-c="pessoa" aria-label="Pessoa">${App.opcoesRecursos('— sem pessoa —', a.recursoId).replace(`value="${escapeAttr(a.recursoId)}"`, `value="${escapeAttr(a.recursoId)}" selected`)}</select>
          <input type="number" min="0" step="0.5" data-k="h:${d}:${i}" data-id="${d}" data-i="${i}" data-c="horas" value="${a.horas || ''}" aria-label="Horas"> h
          <button type="button" class="btn btn-sm" data-id="${d}" data-i="${i}" data-a="tirar" title="Retirar" aria-label="Retirar pessoa">×</button></div>`).join('')
        + `<button type="button" class="sg-link" data-id="${d}" data-a="juntar">+ pessoa</button>`;
    }
    const depois = item && item.depois.length ? item.depois.map(x => numeros.get(x)).filter(Boolean).join(', ') : '';
    return `<tr class="${fora ? 'sg-fora' : ''}${resumo ? ' sg-resumo' : ''}">
      <td><input type="checkbox" data-k="i:${d}" data-id="${d}" data-c="incluir"${t.incluir ? ' checked' : ''} aria-label="Incluir"></td>
      <td class="sg-num">${numeros.get(d) || ''}</td>
      <td><div style="padding-left:${nivel * 16}px;"><input type="text" class="sg-nome" data-k="n:${d}" data-id="${d}" data-c="nome" value="${escapeAttr(t.nome)}" aria-label="Nome da tarefa">
        ${t.notas ? `<div class="hint sg-nota">${escapeHtml(t.notas)}</div>` : ''}</div></td>
      <td>${item && !resumo ? `<input type="date" data-k="d:${d}" data-id="${d}" data-c="inicio" value="${escapeAttr(item.inicio)}" aria-label="Início">${t.inicioFixo ? `<button type="button" class="sg-link" data-id="${d}" data-a="auto" title="Voltar à data calculada">📌 fixa ×</button>` : ''}` : (item ? SugestaoGanttLogica.dataPt(item.inicio) : '')}</td>
      <td>${item && !resumo ? (t.todoProjeto ? '<span class="hint">todo o projeto</span>' : `<input type="number" class="sg-dias" min="1" max="520" step="1" data-k="u:${d}" data-id="${d}" data-c="duracao" value="${t.duracao}" aria-label="Duração em dias úteis">`) : ''}</td>
      <td class="sg-data">${item ? SugestaoGanttLogica.dataPt(item.fim) : ''}</td>
      <td>${pessoas}</td>
      <td class="sg-num">${depois}</td></tr>`;
  },
  horasDoRamo(id) {
    const filhos = this.estado.tarefas.filter(t => t.pai === id && t.incluir);
    return Math.round(filhos.reduce((s, f) => s + (this.estado.tarefas.some(t => t.pai === f.id && t.incluir) ? this.horasDoRamo(f.id) : f.atribuicoes.reduce((a, x) => a + (x.recursoId ? Number(x.horas) || 0 : 0), 0)), 0) * 100) / 100;
  },
  renderPrevisao() {
    const e = this.estado, raiz = document.getElementById('sgRaiz');
    if (!this.projeto() || !raiz) return;
    e.passo = 'previsao';
    const { plano, v } = this.calcular();
    const itens = new Map(plano.itens.map(x => [x.tarefa.id, x]));
    const numeros = new Map(plano.itens.map((x, i) => [x.tarefa.id, i + 1]));
    const linhas = SugestaoGanttLogica.emArvore(e.tarefas).map(({ tarefa, nivel }) => this.linhaHtml(tarefa, itens.get(tarefa.id), nivel, numeros)).join('');
    const lista = (titulo, l, classe) => (l.length ? `<div class="sg-caixa ${classe}"><b>${titulo}</b><ul>${l.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul></div>` : '');
    const n = plano.itens.length;
    raiz.innerHTML = `
      <p class="hint" style="margin-top:0;">Sugestão a confirmar: ajusta nomes, datas, duração, pessoas e horas, ou desmarca o que não queres. Início a ${SugestaoGanttLogica.dataPt(e.inicio)} · ${n} tarefa(s) · ${v.horas} h. Os fins de semana e feriados são saltados.</p>
      ${lista('Corrige antes de criar', v.erros, 'sg-erros')}
      ${lista('Verificações', v.avisos, 'sg-avisos')}
      ${lista('Notas do assistente (confirma na proposta)', e.notasAssistente, 'sg-notas')}
      <div class="sg-tabela-wrap"><table class="sg-tabela">
        <thead><tr><th></th><th>#</th><th>Tarefa</th><th>Início</th><th>Dias úteis</th><th>Fim</th><th>Pessoas e horas</th><th>Depois de</th></tr></thead>
        <tbody>${linhas}</tbody></table></div>
      <div class="sg-botoes">
        <button type="button" class="btn" id="sgVoltar">← Voltar ao pedido</button>
        <button type="button" class="btn btn-primary" id="sgCriar"${v.erros.length || !n ? ' disabled' : ''}>Criar ${n} tarefa(s) no Gantt</button>
      </div>`;
    raiz.querySelector('#sgVoltar').addEventListener('click', () => this.renderPedido());
    raiz.querySelector('#sgCriar').addEventListener('click', () => this.criar());
    raiz.querySelector('tbody').addEventListener('change', ev => this.alterar(ev.target));
    raiz.querySelector('tbody').addEventListener('click', ev => {
      const b = ev.target.closest('[data-a]');
      if (!b) return;
      const t = e.tarefas.find(x => x.id === b.dataset.id);
      if (b.dataset.a === 'juntar') t.atribuicoes.push({ recursoId: '', horas: 0 });
      else if (b.dataset.a === 'tirar') t.atribuicoes.splice(Number(b.dataset.i), 1);
      else if (b.dataset.a === 'auto') t.inicioFixo = '';
      this.redesenhar();
    });
  },
  alterar(el) {
    const t = this.estado.tarefas.find(x => x.id === el.dataset.id);
    if (!t) return;
    const c = el.dataset.c;
    if (c === 'incluir') t.incluir = el.checked;
    else if (c === 'nome') t.nome = el.value.slice(0, 200);
    else if (c === 'inicio') { if (!(el.value >= '2000-01-01')) return; t.inicioFixo = el.value; }
    else if (c === 'duracao') t.duracao = Math.min(520, Math.max(1, Math.round(Number(el.value)) || 1));
    else if (c === 'pessoa') t.atribuicoes[Number(el.dataset.i)].recursoId = el.value;
    else if (c === 'horas') t.atribuicoes[Number(el.dataset.i)].horas = Math.max(0, Number(el.value) || 0);
    this.redesenhar();
  },
  // Redesenha sem perder a posição nem o campo em que a pessoa está (o foco só muda depois do "change").
  redesenhar() {
    const estado = this.estado;
    clearTimeout(this._redesenho);
    this._redesenho = setTimeout(() => {
      if (this.estado !== estado || estado.passo !== 'previsao' || !this.aberta()) return;
      const foco = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k : null;
      const corpo = App.els.modalCorpo, topo = corpo.scrollTop;
      const lado = corpo.querySelector('.sg-tabela-wrap');
      const esquerda = lado ? lado.scrollLeft : 0;
      this.renderPrevisao();
      corpo.scrollTop = topo;
      const novo = corpo.querySelector('.sg-tabela-wrap');
      if (novo) novo.scrollLeft = esquerda;
      const el = foco && corpo.querySelector(`[data-k="${foco}"]`);
      if (el) el.focus({ preventScroll: true });
    }, 0);
  },

  criar() {
    const e = this.estado, p = this.projeto();
    if (!p || !App.possoEditarProjeto(p.id)) { App.toast('Já não podes editar este projeto.'); return; }
    const { plano, v } = this.calcular();
    if (v.erros.length || !plano.itens.length) { this.renderPrevisao(); return; }
    if (p.tarefas.length && !confirm(`O projeto já tem ${p.tarefas.length} tarefa(s). Acrescentar ${plano.itens.length} tarefa(s) nova(s)? Nada é apagado.`)) return;
    const novas = SugestaoGanttLogica.construir(plano, () => crypto.randomUUID());
    novas.forEach(n => p.tarefas.push(Object.assign(App.novaTarefaObj(p, n.nome, n.parentId, n.inicio, n.fim), n)));
    App.state.projetoAtivoId = p.id;
    App.recalcularAgendamento(p);
    App.persist();
    delete this.rascunhos[p.id];
    this.estado = null;
    App.fecharModal();
    App.renderTudo();
    App.toast(`${novas.length} tarefa(s) criada(s). Ajusta-as no Gantt; ↶ Desfazer retira-as todas de uma vez.`);
  }
};
