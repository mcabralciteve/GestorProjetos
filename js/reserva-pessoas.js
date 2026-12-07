// Reserva de viaturas: as outras pessoas (registadas na app) que vão na viatura. Vão em conhecimento no email do pedido.
// O nº de pessoas acompanha a lista e continua editável: se se escrever outro número, a diferença para a lista (gente de
// fora da app) mantém-se quando se junta ou tira um colega. Regras puras testadas em tests/reserva-pessoas.test.js.
const ReservaPessoas = {
  MAXIMO: 8,
  escolhidas: [], // [{id, nome}]
  extras: 0,      // pessoas contadas além do requisitante e das escolhidas
  resultados: [], ativo: -1,

  // ---------- Regras ----------
  numero(nEscolhidas, extras) { return Math.max(1, 1 + nEscolhidas + extras); },
  extrasDe(numero, nEscolhidas) { return numero - 1 - nEscolhidas; },
  // O que a nota ao lado do número explica. "quem": "tu", ou o nome de quem fez o pedido quando é outra pessoa a alterá-lo.
  nota(nEscolhidas, numero, quem) {
    const colegas = nEscolhidas === 1 ? '1 colega' : `${nEscolhidas} colegas`;
    if (!Number.isFinite(numero) || numero < 1) return '';
    const extras = this.extrasDe(numero, nEscolhidas);
    if (extras < 0) return `(menos do que as ${nEscolhidas + 1} pessoas indicadas — confirma)`;
    const partes = [quem || 'tu'];
    if (nEscolhidas) partes.push(colegas);
    if (extras) partes.push(`${extras} fora da lista`);
    return partes.length === 1 ? `(só ${partes[0]})` : `(${partes.join(' + ')})`;
  },
  // Quem ainda se pode juntar: pessoas ativas, tirando o requisitante e as que já estão na lista.
  candidatas(recursos, requisitanteId, escolhidas, inativa) {
    const fora = new Set([requisitanteId, ...(escolhidas || []).map(p => p.id)]);
    return (recursos || []).filter(r => !fora.has(r.id) && !(inativa && inativa(r)));
  },
  // Os endereços de quem vai (o email atual de cada pessoa) e os nomes de quem não tem.
  emails(escolhidas, recursos) {
    const emails = [], semEmail = [];
    (escolhidas || []).forEach(p => {
      const r = (recursos || []).find(x => x.id === p.id);
      const email = ((r && r.email) || '').trim();
      if (!email) semEmail.push(p.nome);
      else if (!emails.includes(email)) emails.push(email);
    });
    return { emails, semEmail };
  },
  // "A", "A e B", "A, B e C".
  juntar(nomes) {
    const n = (nomes || []).slice();
    if (n.length < 2) return n.join('');
    const ultimo = n.pop();
    return `${n.join(', ')} e ${ultimo}`;
  },

  // ---------- Ecrã ----------
  el(id) { return document.getElementById(id); },
  ligar() {
    const campo = this.el('reservaPessoaProcura'), caixa = this.el('reservaPessoasLista'),
      etiquetas = this.el('reservaPessoasEscolhidas'), numero = this.el('reservaNumPessoas');
    if (!campo || !caixa || !etiquetas || !numero) return;
    campo.addEventListener('input', () => this.abrir());
    campo.addEventListener('keydown', ev => this.tecla(ev));
    campo.addEventListener('blur', () => this.fechar());
    // "mousedown" com preventDefault: o campo não perde o foco antes de a escolha ficar feita.
    caixa.addEventListener('mousedown', ev => {
      ev.preventDefault();
      const opcao = ev.target.closest('[data-i]');
      if (opcao) this.escolher(Number(opcao.dataset.i));
    });
    etiquetas.addEventListener('click', ev => {
      const b = ev.target.closest('[data-tirar]');
      if (b && !b.disabled) this.tirar(b.dataset.tirar);
    });
    numero.addEventListener('input', () => {
      const v = Math.floor(Number(numero.value));
      if (numero.value !== '' && v >= 1) this.extras = this.extrasDe(v, this.escolhidas.length);
      this.mostrarNota();
    });
  },
  // Formulário de volta a vazio.
  reiniciar() {
    this.escolhidas = []; this.extras = 0;
    if (typeof document === 'undefined') return;
    const campo = this.el('reservaPessoaProcura');
    if (campo) campo.value = '';
    this.fechar();
    this.mostrar();
  },
  // Um pedido já enviado volta ao formulário. "numPessoas" vem vazio nos pedidos antigos que não o registavam.
  carregar(participantes, numPessoas) {
    this.reiniciar();
    this.escolhidas = (participantes || []).map(p => ({ id: p.id, nome: p.nome }));
    const n = Math.floor(Number(numPessoas));
    this.extras = n >= 1 ? this.extrasDe(n, this.escolhidas.length) : 0;
    this.el('reservaNumPessoas').value = n >= 1 ? n : '';
    this.mostrar();
  },
  juntarPessoa(pessoa) {
    if (this.escolhidas.some(p => p.id === pessoa.id)) return;
    this.escolhidas.push({ id: pessoa.id, nome: pessoa.nome });
    this.atualizarNumero();
  },
  tirar(id) {
    this.escolhidas = this.escolhidas.filter(p => p.id !== id);
    this.atualizarNumero();
  },
  atualizarNumero() {
    this.el('reservaNumPessoas').value = this.numero(this.escolhidas.length, this.extras);
    this.mostrar();
  },
  mostrar() {
    const etiquetas = this.el('reservaPessoasEscolhidas');
    if (!etiquetas) return;
    const campo = this.el('reservaPessoaProcura');
    etiquetas.innerHTML = this.escolhidas.map(p => {
      const semEmail = !this.emails([p], App.state.recursos).emails.length;
      return `<span class="chip chip-pessoa">${escapeHtml(p.nome)}${semEmail ? ' <em>(sem email)</em>' : ''}` +
        `<button type="button" tabindex="-1" data-tirar="${escapeAttr(p.id)}" title="Retirar" aria-label="Retirar ${escapeAttr(p.nome)}"${campo && campo.disabled ? ' disabled' : ''}>✕</button></span>`;
    }).join('');
    this.mostrarNota();
  },
  mostrarNota() {
    const nota = this.el('reservaNumPessoasHint'), numero = this.el('reservaNumPessoas');
    if (!nota || !numero) return;
    const requisitante = App.requisitanteDoFormReserva();
    const quem = requisitante && requisitante.id !== App.perfilAtual()?.recursoId ? requisitante.nome : 'tu';
    nota.textContent = this.nota(this.escolhidas.length, Math.floor(Number(numero.value || NaN)), quem);
  },
  abrir() {
    const campo = this.el('reservaPessoaProcura'), caixa = this.el('reservaPessoasLista');
    if (document.activeElement !== campo || !campo.value.trim()) { this.fechar(); return; }
    const requisitante = App.requisitanteDoFormReserva();
    const todas = ReservaClientes.filtrar(
      this.candidatas(App.state.recursos, requisitante && requisitante.id, this.escolhidas, r => App.recursoInativo(r)), campo.value);
    this.resultados = todas.slice(0, this.MAXIMO);
    this.ativo = ReservaClientes.preferida(this.resultados, campo.value);
    let html = this.resultados.map((r, i) => {
      const equipa = App.state.equipas.find(e => e.id === r.equipaId);
      return `<div class="sugestao" role="option" id="reservaPessoa${i}" data-i="${i}" aria-selected="false"><b>${escapeHtml(r.nome)}</b><span>${escapeHtml(equipa ? equipa.nome : '')}</span></div>`;
    }).join('');
    if (!todas.length) html = '<div class="sugestoes-nota">Não há mais ninguém registado com esse nome — se for de fora, conta-o no nº de pessoas.</div>';
    else {
      const mais = todas.length - this.resultados.length;
      html += `<div class="sugestoes-nota">${mais ? `Mais ${mais} — continua a escrever. ` : ''}Tab ou Enter junta a pessoa.</div>`;
    }
    caixa.innerHTML = html;
    caixa.hidden = false;
    campo.setAttribute('aria-expanded', 'true');
    campo.removeAttribute('aria-activedescendant');
    this.realcar(false);
  },
  fechar() {
    const campo = this.el('reservaPessoaProcura'), caixa = this.el('reservaPessoasLista');
    if (!campo || !caixa) return;
    caixa.hidden = true;
    caixa.innerHTML = '';
    this.resultados = []; this.ativo = -1;
    campo.setAttribute('aria-expanded', 'false');
    campo.removeAttribute('aria-activedescendant');
  },
  tecla(ev) {
    const campo = this.el('reservaPessoaProcura'), aberta = !this.el('reservaPessoasLista').hidden, n = this.resultados.length;
    if (ev.key === 'Enter' && !ev.ctrlKey && !ev.metaKey) {
      // Neste campo o Enter nunca envia o pedido.
      ev.preventDefault();
      if (this.ativo >= 0) this.escolher(this.ativo);
    } else if (ev.key === 'Backspace' && !campo.value && this.escolhidas.length) {
      ev.preventDefault();
      this.tirar(this.escolhidas[this.escolhidas.length - 1].id);
    } else if (!aberta) {
      return;
    } else if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && n) {
      ev.preventDefault();
      this.ativo = ev.key === 'ArrowDown' ? (this.ativo + 1) % n : (this.ativo <= 0 ? n - 1 : this.ativo - 1);
      this.realcar(true);
    } else if (ev.key === 'Tab' && !ev.shiftKey) {
      if (this.ativo >= 0) this.escolher(this.ativo); // e o Tab segue para o campo seguinte
    } else if (ev.key === 'Escape') {
      ev.preventDefault(); ev.stopPropagation();
      this.fechar();
    }
  },
  realcar(rolar) {
    const campo = this.el('reservaPessoaProcura'), caixa = this.el('reservaPessoasLista');
    caixa.querySelectorAll('[data-i]').forEach(o => {
      const sim = Number(o.dataset.i) === this.ativo;
      o.classList.toggle('ativa', sim);
      o.setAttribute('aria-selected', String(sim));
      if (sim) { campo.setAttribute('aria-activedescendant', o.id); if (rolar) o.scrollIntoView({ block: 'nearest' }); }
    });
  },
  escolher(i) {
    const pessoa = this.resultados[i];
    if (!pessoa) return;
    this.el('reservaPessoaProcura').value = '';
    this.fechar();
    this.juntarPessoa(pessoa);
  }
};
if (typeof module !== 'undefined') module.exports = ReservaPessoas;
