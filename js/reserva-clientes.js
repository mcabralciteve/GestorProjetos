// Reserva de viaturas: o cliente escolhe-se entre os do CRM, escrevendo (a lista vai filtrando); se não existir, fica o texto
// que se escreveu. A localidade vem da conta e continua editável.
// Os dados vêm da função viaturas_clientes() (supabase/clientes_sem_crm.sql), que dá a qualquer utilizador só o nome e a
// localidade — por isso funciona também para quem não tem acesso ao CRM. Regras puras testadas em tests/reserva-clientes.test.js.
const ReservaClientes = {
  MAXIMO: 8,
  PAGINA: 1000,
  VALIDADE_MS: 5 * 60 * 1000,
  lista: [], lidoEm: 0, aLer: null, dono: null,
  resultados: [], ativo: -1,
  // A última localidade escrita pela app: se o campo tiver outra coisa, foi a pessoa que a escreveu.
  localidadeAuto: '',

  // ---------- Regras ----------
  norm(t) { return String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); },
  // Todas as palavras escritas têm de aparecer no nome (sem ligar a acentos nem maiúsculas). Primeiro os nomes que começam
  // pelo que se escreveu, depois os que têm uma palavra a começar assim, depois os restantes.
  filtrar(lista, termo) {
    const t = this.norm(termo);
    if (!t) return [];
    const palavras = t.split(' ');
    return (lista || [])
      .map(c => ({ c, n: this.norm(c.nome) }))
      .filter(x => palavras.every(p => x.n.includes(p)))
      .map(x => ({ c: x.c, peso: x.n.startsWith(t) ? 0 : (' ' + x.n).includes(' ' + palavras[0]) ? 1 : 2 }))
      .sort((a, b) => a.peso - b.peso || String(a.c.nome).localeCompare(String(b.c.nome), 'pt'))
      .map(x => x.c);
  },
  // O cliente com aquele nome (ou aquela conta, quando se sabe — é o caso dos projetos).
  encontrar(lista, nome, contaId) {
    const pelaConta = contaId ? (lista || []).find(c => c.id === contaId) : null;
    if (pelaConta) return pelaConta;
    const n = this.norm(nome);
    return n ? (lista || []).find(c => this.norm(c.nome) === n) || null : null;
  },
  // A sugestão que fica logo marcada (a que o Tab ou o Enter aceitam): a que tem exatamente o nome escrito, senão a primeira.
  preferida(resultados, termo) {
    if (!resultados || !resultados.length) return -1;
    const t = this.norm(termo);
    return Math.max(0, resultados.findIndex(c => this.norm(c.nome) === t));
  },
  // O que fica na localidade quando o cliente muda. "escolhido": a pessoa escolheu-o na lista (ou escolheu o projeto) — aí
  // a localidade do cliente substitui o que lá estiver. Enquanto só escreve, o que ela própria escreveu não se toca.
  proximaLocalidade({ atual, automatica, cliente, escolhido }) {
    const escritaPelaPessoa = String(atual || '').trim() !== '' && atual !== automatica;
    const nova = (cliente && cliente.localidade) || '';
    if (nova && (escolhido || !escritaPelaPessoa)) return { valor: nova, automatica: nova };
    if (!escritaPelaPessoa) return { valor: '', automatica: '' };
    return { valor: atual, automatica: '' };
  },

  // ---------- Ecrã ----------
  el(id) { return document.getElementById(id); },
  ligar() {
    const campo = this.el('reservaEmpresa'), caixa = this.el('reservaEmpresaLista'), local = this.el('reservaLocalidade');
    if (!campo || !caixa || !local) return;
    campo.addEventListener('focus', () => this.carregar());
    campo.addEventListener('input', () => { this.carregar(); this.aplicar(null, false); this.abrir(); });
    campo.addEventListener('keydown', ev => this.tecla(ev));
    campo.addEventListener('blur', () => this.fechar());
    // "mousedown" com preventDefault: o campo não perde o foco antes de a escolha ficar feita.
    caixa.addEventListener('mousedown', ev => {
      ev.preventDefault();
      const opcao = ev.target.closest('[data-i]');
      if (opcao) this.escolher(Number(opcao.dataset.i));
    });
    local.addEventListener('input', () => this.mostrarNota());
  },
  limpar() {
    this.lista = []; this.lidoEm = 0; this.aLer = null; this.dono = null;
    this.reiniciar();
  },
  // O formulário voltou a vazio (ou recebeu um pedido já enviado): o que lá está passa a contar como escrito pela pessoa.
  reiniciar() {
    this.localidadeAuto = '';
    if (typeof document === 'undefined') return;
    this.fechar();
    this.mostrarNota();
  },
  async carregar() {
    if (this.dono !== App.usuarioAtualId) { this.limpar(); this.dono = App.usuarioAtualId; }
    if (this.lidoEm && Date.now() - this.lidoEm < this.VALIDADE_MS) return this.lista;
    if (this.aLer) return this.aLer;
    this.aLer = (async () => {
      try {
        let todos = [];
        for (let de = 0; ; de += this.PAGINA) {
          const { data, error } = await supabaseClient.rpc('viaturas_clientes').range(de, de + this.PAGINA - 1);
          if (error) throw error;
          todos = todos.concat(data || []);
          if (!data || data.length < this.PAGINA) break;
        }
        this.lista = todos;
        this.lidoEm = Date.now();
      } catch (err) {
        console.error(err); // sem lista, o campo continua a aceitar texto livre
      }
      this.aLer = null;
      const campo = this.el('reservaEmpresa');
      if (campo && document.activeElement === campo && campo.value) { this.aplicar(null, false); this.abrir(); }
      return this.lista;
    })();
    return this.aLer;
  },
  aplicar(cliente, escolhido) {
    const campo = this.el('reservaEmpresa'), local = this.el('reservaLocalidade');
    const r = this.proximaLocalidade({
      atual: local.value, automatica: this.localidadeAuto,
      cliente: cliente || this.encontrar(this.lista, campo.value), escolhido
    });
    local.value = r.valor;
    this.localidadeAuto = r.automatica;
    this.mostrarNota();
  },
  // A app pôs o cliente no campo (ao escolher o projeto ou o tipo de pedido): completa a localidade.
  async doProjeto(contaId) {
    const campo = this.el('reservaEmpresa');
    if (!campo) return;
    this.fechar();
    const nome = campo.value;
    if (nome) await this.carregar();
    if (campo.value !== nome) return; // entretanto mudou
    this.aplicar(this.encontrar(this.lista, nome, nome ? contaId : null), true);
  },
  mostrarNota() {
    const local = this.el('reservaLocalidade'), nota = this.el('reservaLocalidadeHint');
    if (local && nota) nota.textContent = local.value && local.value === this.localidadeAuto ? '(do cliente; podes alterar)' : '';
  },
  abrir() {
    const campo = this.el('reservaEmpresa'), caixa = this.el('reservaEmpresaLista');
    if (document.activeElement !== campo || !campo.value.trim() || (!this.lidoEm && !this.aLer)) { this.fechar(); return; }
    const todos = this.filtrar(this.lista, campo.value);
    this.resultados = todos.slice(0, this.MAXIMO);
    this.ativo = this.preferida(this.resultados, campo.value);
    let html = this.resultados.map((c, i) =>
      `<div class="sugestao" role="option" id="reservaCliente${i}" data-i="${i}" aria-selected="false"><b>${escapeHtml(c.nome)}</b><span>${escapeHtml(c.localidade || '')}</span></div>`).join('');
    if (!this.lidoEm) html = '<div class="sugestoes-nota">A carregar os clientes…</div>';
    else if (!todos.length) html = '<div class="sugestoes-nota">Não está nos clientes do CRM — fica o nome que escreveres.</div>';
    else {
      const mais = todos.length - this.resultados.length;
      html += `<div class="sugestoes-nota">${mais ? `Mais ${mais} — continua a escrever. ` : ''}Tab ou Enter escolhe · Esc fica com o que escreveste.</div>`;
    }
    caixa.innerHTML = html;
    caixa.hidden = false;
    campo.setAttribute('aria-expanded', 'true');
    campo.removeAttribute('aria-activedescendant');
    this.realcar(false);
  },
  fechar() {
    const campo = this.el('reservaEmpresa'), caixa = this.el('reservaEmpresaLista');
    if (!campo || !caixa) return;
    caixa.hidden = true;
    caixa.innerHTML = '';
    this.resultados = []; this.ativo = -1;
    campo.setAttribute('aria-expanded', 'false');
    campo.removeAttribute('aria-activedescendant');
  },
  tecla(ev) {
    const caixa = this.el('reservaEmpresaLista');
    if (caixa.hidden) {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); this.abrir(); }
      return;
    }
    const n = this.resultados.length;
    if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && n) {
      ev.preventDefault();
      this.ativo = ev.key === 'ArrowDown' ? (this.ativo + 1) % n : (this.ativo <= 0 ? n - 1 : this.ativo - 1);
      this.realcar(true);
    } else if (ev.key === 'Tab' && !ev.shiftKey) {
      // Aceita a sugestão marcada e deixa o Tab seguir para o campo seguinte.
      if (this.ativo >= 0) this.escolher(this.ativo);
    } else if (ev.key === 'Enter' && !ev.ctrlKey && !ev.metaKey) {
      // Com a lista aberta, o Enter escolhe (ou só a fecha) — nunca envia o pedido sem querer.
      ev.preventDefault();
      if (this.ativo >= 0) this.escolher(this.ativo); else this.fechar();
    } else if (ev.key === 'Escape') {
      ev.preventDefault(); ev.stopPropagation();
      this.fechar();
    }
  },
  realcar(rolar) {
    const campo = this.el('reservaEmpresa'), caixa = this.el('reservaEmpresaLista');
    caixa.querySelectorAll('[data-i]').forEach(o => {
      const sim = Number(o.dataset.i) === this.ativo;
      o.classList.toggle('ativa', sim);
      o.setAttribute('aria-selected', String(sim));
      if (sim) { campo.setAttribute('aria-activedescendant', o.id); if (rolar) o.scrollIntoView({ block: 'nearest' }); }
    });
  },
  escolher(i) {
    const cliente = this.resultados[i];
    if (!cliente) return;
    this.el('reservaEmpresa').value = cliente.nome;
    this.aplicar(cliente, true);
    this.fechar();
  }
};
if (typeof module !== 'undefined') module.exports = ReservaClientes;
