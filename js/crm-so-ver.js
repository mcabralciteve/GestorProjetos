// CRM em "Só ver": a pessoa consulta tudo, mas não cria, altera nem apaga. Quem impede é a base de dados
// (supabase/crm_so_ver.sql); aqui só se tira do ecrã o que gravaria. Um botão novo do CRM que grave junta-se a ESCONDER.
const CrmSoVer = {
  // Controlos que gravam (ou enviam) alguma coisa: saem do ecrã.
  ESCONDER: [
    // barras dos separadores
    ...['nova-op', 'nova-conta', 'novo-contacto', 'nova-proposta', 'nova-tarefa', 'rascunho-tarefa', 'rever-fechos',
      'importar-contas', 'importar-contactos', 'importar-oportunidades', 'contas-projetos', 'duplicados'].map(a => `[data-crm-acao="${a}"]`),
    // secções dentro das fichas
    ...['nova', 'novo', 'nova-proposta', 'rascunho', 'usar-orc', 'desligar', 'ligar', 'prova'].map(a => `[data-sec-acao="${a}"]`),
    // formulários
    '[data-acao-form="guardar"]', '[data-acao-form="eliminar"]', '#opGuardar', '#opEliminar', '#opCriarProjeto', '#opNovaConta',
    '#opNovoContacto', '#opPlanoAdd', '[data-pf-del]', '[data-pf-auto]', '#opLigarProj', '#ctGuardar', '#ctEliminar', '[data-ficha="editar"]',
    // orçamentos
    '[data-orc-acao="enviar"]', '[data-orc-acao^="estado|"]', '[data-orc-acao="nova-versao"]', '[data-orc-acao="pasta-clientes"]'
  ].join(','),
  // Campos que ficam à vista, mas parados.
  PARADOS: ['[data-op-ed]', '[data-crm-acao="concluir-tarefa"]', '[data-sec-acao="concluir"]', '[data-f]',
    '[data-crm-campos] input', '[data-crm-campos] select', '[data-crm-campos] textarea'].join(','),
  // As reuniões têm permissões próprias: a secção delas dentro das fichas fica como está.
  FORA: '#opSecReu, #ctSecReu',
  // Janelas com formulários do CRM: também levam o aviso (a janela é partilhada com o resto da app, que não o leva).
  FICHAS: '[data-crm-campos], [data-f], #orcEditor',
  AVISO: 'Tens o CRM em "Só ver": podes consultar tudo, mas não criar, alterar nem apagar.',

  ativo() { return typeof Crm !== 'undefined' && Crm.podeVer() && !Crm.podeEditar(); },
  aplicar(raiz, comAviso) {
    if (!this.ativo()) return;
    const cada = (seletor, fazer) => raiz.querySelectorAll(seletor).forEach(el => { if (!el.closest(this.FORA)) fazer(el); });
    cada(this.ESCONDER, el => { el.style.display = 'none'; });
    cada(this.PARADOS, el => { el.disabled = true; el.classList.add('crm-parado'); });
    cada('[data-op-id][draggable="true"]', el => el.setAttribute('draggable', 'false'));
    // "Editar" passa a "Ver" (a ficha abre com os campos parados) e "Cancelar" passa a "Fechar".
    const renomear = (seletor, texto) => cada(seletor, el => { if (el.textContent !== texto) el.textContent = texto; });
    renomear('[data-sec-acao="editar"], [data-sec-acao="editar-proposta"], [data-crm-acao="abrir-proposta"]', 'Ver');
    renomear('[data-acao-form="cancelar"]', 'Fechar');
    // Uma barra de ações que ficou sem botões não se mostra.
    cada('.crm-acoes-form', barra => {
      if (![...barra.querySelectorAll('button')].some(b => b.style.display !== 'none')) barra.style.display = 'none';
    });
    if ((comAviso || raiz.querySelector(this.FICHAS)) && !raiz.querySelector(':scope > .crm-aviso-so-ver')) {
      const p = document.createElement('p');
      p.className = 'crm-aviso-so-ver';
      p.textContent = this.AVISO;
      raiz.prepend(p);
    }
  },
  // Aplica já e sempre que o conteúdo for redesenhado. Liga-se uma vez por contentor; a editores não faz nada.
  observar(raiz, comAviso) {
    if (!raiz) return;
    if (!raiz._crmSoVer) {
      raiz._crmSoVer = new MutationObserver(() => this.aplicar(raiz, comAviso));
      raiz._crmSoVer.observe(raiz, { childList: true, subtree: true });
    }
    this.aplicar(raiz, comAviso);
  }
};
if (typeof module !== 'undefined') module.exports = CrmSoVer;
