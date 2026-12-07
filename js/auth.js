// Ecrã de autenticação (Supabase Auth). Controla o acesso à app e avisa o resto do código (via um
// evento DOM, não uma chamada direta a App — evita um acoplamento escondido pela ordem dos
// <script>) sempre que o estado de sessão muda, para js/sync.js poder carregar/limpar os dados.
// A app não cria contas: é o Administrador que as cria no Supabase, para pessoas já registadas em Recursos.
const Auth = {
  async init() {
    this.cacheEls();
    this.wireEvents();
    const { data: { session } } = await supabaseClient.auth.getSession();
    this.atualizarUI(session);
    document.dispatchEvent(new CustomEvent('auth-mudou', { detail: session }));
    supabaseClient.auth.onAuthStateChange((_evento, session) => {
      // A meio de uma recuperação de password, o código válido já cria uma sessão: a app só abre depois de a password estar gravada.
      if (this.recuperacao && this.recuperacao.aTrocar) return;
      this.atualizarUI(session);
      document.dispatchEvent(new CustomEvent('auth-mudou', { detail: session }));
    });
  },

  cacheEls() {
    this.els = {
      gate: document.getElementById('authGate'),
      form: document.getElementById('formAuth'),
      email: document.getElementById('authEmail'),
      password: document.getElementById('authPassword'),
      msg: document.getElementById('authMsg'),
      userInfo: document.getElementById('authUserInfo'),
      btnSair: document.getElementById('btnSair'),
      btnMinhaConta: document.getElementById('btnMinhaConta'),
      contaMenuWrap: document.getElementById('contaMenuWrap'),
      notifWrap: document.getElementById('notifWrap'),
      contaMenuDropdown: document.getElementById('contaMenuDropdown'),
      btnAtualizarDados: document.getElementById('btnAtualizarDados')
    };
    ['authSubtitulo', 'authSemConta', 'btnEsqueciPassword', 'formRecPedir', 'recEmail', 'btnRecPedir', 'formRecNova', 'recCodigoWrap', 'recCodigo',
      'recPassword', 'recPassword2', 'btnRecNova', 'btnRecOutro', 'btnRecVoltar'].forEach(id => { this.els[id] = document.getElementById(id); });
  },

  wireEvents() {
    this.els.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.entrar();
    });
    this.els.btnSair.addEventListener('click', () => this.sair());
    this.els.btnEsqueciPassword.addEventListener('click', () => {
      this.els.recEmail.value = this.els.email.value.trim();
      this.mostrarPasso('pedir');
    });
    this.els.formRecPedir.addEventListener('submit', (e) => { e.preventDefault(); this.pedirCodigo(); });
    this.els.formRecNova.addEventListener('submit', (e) => { e.preventDefault(); this.guardarNovaPassword(); });
    this.els.btnRecOutro.addEventListener('click', () => this.voltarAPedir());
    this.els.btnRecVoltar.addEventListener('click', () => this.voltarAEntrar());
    // Menu "Conta"/"Sair" por baixo do nome: abre/fecha ao clicar no nome, fecha ao clicar fora
    // ou em qualquer opção do menu.
    this.els.userInfo.addEventListener('click', (e) => { e.stopPropagation(); this.alternarMenuConta(); });
    document.addEventListener('click', () => this.fecharMenuConta());
  },

  alternarMenuConta() {
    this.els.userInfo.classList.toggle('aberto');
    this.els.contaMenuDropdown.classList.toggle('aberto');
  },
  fecharMenuConta() {
    this.els.userInfo.classList.remove('aberto');
    this.els.contaMenuDropdown.classList.remove('aberto');
  },

  mensagem(texto, erro) {
    this.els.msg.style.color = erro ? 'var(--vermelho)' : 'var(--cinza-500)';
    this.els.msg.textContent = texto;
  },
  async entrar() {
    this.mensagem('A entrar...');
    const { error } = await supabaseClient.auth.signInWithPassword({
      email: this.els.email.value.trim(),
      password: this.els.password.value
    });
    if (error) { this.mensagem(this.traduzirErro(error), true); return; }
    this.mensagem('');
  },

  // ---------- Esqueci-me da password ----------
  // O email leva um CÓDIGO, não uma ligação (os filtros de segurança do correio abrem as ligações e gastam as de uso único): a pessoa
  // escreve-o aqui com a password nova. O envio é feito pela função "email-auth" do Supabase.
  recuperacao: null,   // null, ou { email, codigoValidado, aTrocar }
  mostrarPasso(passo) {
    const e = this.els, ver = (el, sim) => { el.style.display = sim ? '' : 'none'; };
    ver(e.form, passo === 'entrar');
    ver(e.formRecPedir, passo === 'pedir');
    ver(e.formRecNova, passo === 'nova');
    ver(e.btnRecVoltar, passo !== 'entrar');
    ver(e.authSemConta, passo === 'entrar');
    ver(e.recCodigoWrap, !(this.recuperacao && this.recuperacao.codigoValidado));
    e.authSubtitulo.textContent = passo === 'entrar' ? 'Inicia sessão para continuar.'
      : passo === 'pedir' ? 'Indica o teu email: enviamos-te um código para definires uma password nova.'
      : 'Escreve o código que recebeste e a password nova.';
    this.mensagem('');
    const foco = { pedir: e.recEmail, nova: e.recCodigo }[passo];
    if (foco) foco.focus();
  },
  async pedirCodigo() {
    const email = this.els.recEmail.value.trim();
    if (!email) return;
    this.els.btnRecPedir.disabled = true;
    this.mensagem('A enviar...');
    const { error } = await supabaseClient.auth.resetPasswordForEmail(email);
    this.els.btnRecPedir.disabled = false;
    if (error) { this.mensagem(this.traduzirErro(error), true); return; }
    this.recuperacao = { email, codigoValidado: false, aTrocar: false };
    this.els.formRecNova.reset();
    this.mostrarPasso('nova');
    // A resposta é igual haja ou não conta com esse email (não revela quem tem conta).
    this.mensagem(`Se houver uma conta com o email ${email}, o código chega dentro de um ou dois minutos. Vê também o correio não solicitado.`);
  },
  async guardarNovaPassword() {
    const r = this.recuperacao, e = this.els;
    if (!r) { this.mostrarPasso('pedir'); return; }
    const codigo = e.recCodigo.value.replace(/\s/g, ''), password = e.recPassword.value;
    if (!r.codigoValidado && !codigo) { this.mensagem('Escreve o código que recebeste por email.', true); return; }
    if (password.length < 6) { this.mensagem('A password tem de ter pelo menos 6 caracteres.', true); return; }
    if (password !== e.recPassword2.value) { this.mensagem('As duas passwords não são iguais.', true); return; }
    e.btnRecNova.disabled = true;
    this.mensagem('A guardar...');
    try {
      r.aTrocar = true;
      if (!r.codigoValidado) {
        const { error } = await supabaseClient.auth.verifyOtp({ email: r.email, token: codigo, type: 'recovery' });
        if (error) { r.aTrocar = false; this.mensagem(this.traduzirErro(error), true); return; }
        r.codigoValidado = true;   // o código já foi gasto: se a password for recusada, só se volta a pedir a password
        e.recCodigoWrap.style.display = 'none';
      }
      const { error } = await supabaseClient.auth.updateUser({ password });
      if (error) { this.mensagem(this.traduzirErro(error), true); return; }
      this.recuperacao = null;
      e.formRecNova.reset();
      this.mostrarPasso('entrar');
      const { data: { session } } = await supabaseClient.auth.getSession();
      this.atualizarUI(session);
      document.dispatchEvent(new CustomEvent('auth-mudou', { detail: session }));
    } catch (err) {
      this.mensagem(this.traduzirErro(err), true);
    } finally {
      e.btnRecNova.disabled = false;
    }
  },
  // Desistir depois de o código ter sido aceite termina essa sessão: a app não abre sem a password trocada.
  async terminarRecuperacao() {
    if (this.recuperacao && this.recuperacao.codigoValidado) await supabaseClient.auth.signOut();
    this.recuperacao = null;
    this.els.formRecNova.reset();
  },
  async voltarAPedir() { await this.terminarRecuperacao(); this.mostrarPasso('pedir'); },
  async voltarAEntrar() { await this.terminarRecuperacao(); this.mostrarPasso('entrar'); },

  async sair() {
    await supabaseClient.auth.signOut();
  },

  atualizarUI(session) {
    const autenticado = !!session;
    this.els.gate.classList.toggle('aberto', !autenticado);
    this.els.contaMenuWrap.style.display = autenticado ? '' : 'none';
    if (this.els.notifWrap) this.els.notifWrap.style.display = autenticado ? '' : 'none';
    if (this.els.btnAtualizarDados) this.els.btnAtualizarDados.style.display = autenticado ? '' : 'none';
    this.els.userInfo.textContent = autenticado ? '👤 ' + (session.user.user_metadata?.nome || session.user.email) : '';
    if (!autenticado) this.fecharMenuConta();
    if (autenticado) this.els.password.value = '';
  },

  traduzirErro(error) {
    const msg = error.message || '';
    if (msg.includes('Invalid login credentials')) return 'Email ou password incorretos.';
    if (msg.includes('Email not confirmed')) return 'Confirma o teu email antes de entrares (verifica a caixa de entrada).';
    const codigo = `${error.code || ''} ${msg}`;
    if (/otp_expired|token has expired|expired or is invalid|invalid.*(otp|token)/i.test(codigo)) return 'O código está errado ou já expirou. Pede um novo.';
    if (/same_password|should be different/i.test(codigo)) return 'A password nova tem de ser diferente da anterior.';
    if (/weak_password|password should/i.test(codigo)) return 'A password é demasiado fraca. Escolhe uma mais longa, com letras e números.';
    if (/rate.?limit|security purposes/i.test(codigo)) return 'Já foi pedido um código há pouco. Aguarda um minuto e tenta outra vez.';
    if (/user_banned|banned/i.test(codigo)) return 'Esta conta está inativa. Se é um engano, fala com o Administrador.';
    if (/error sending|hook/i.test(codigo)) return 'Não foi possível enviar o email. Fala com o Administrador.';
    return msg || 'Ocorreu um erro. Tenta novamente.';
  }
};

document.addEventListener('DOMContentLoaded', () => Auth.init());
