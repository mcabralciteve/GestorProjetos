const DateUtil = {
  parseISO(s) {
    if (!s) return null;
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  },
  toISO(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  },
  addDays(date, n) {
    const d = new Date(date);
    d.setDate(d.getDate() + n);
    return d;
  },
  diffDays(a, b) {
    return Math.round((b - a) / 86400000);
  },
  formatShort(date) {
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
  },
  todayISO() {
    return DateUtil.toISO(new Date());
  },
  formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return '—';
    const data = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    const hora = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `${data} ${hora}`;
  },
  timestampCompacto() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  }
};


const App = {
  STORAGE_KEY: 'gp_state_v2',
  state: { departamentos: [], recursos: [], feriados: [], ausencias: [], equipas: [], registos: [], projetos: {}, utilizadores: [], tiposTrabalho: [], reservasViatura: [], historicoEquipas: [], configuracoes: { emailViaturas1: '', emailViaturas2: '', emailRH: '', ocupacaoLimiteBaixo: 60, ocupacaoLimiteAlto: 80, ocupacaoLimiteCritico: 100 }, projetoAtivoId: null },
  zoom: 14,
  // O mapa de Gantt só se desenha quando a pessoa o pede (preferência deste browser): a lista de tarefas é o que mais se usa e o mapa
  // é a parte mais pesada de um projeto longo.
  ganttVisivel: false,
  selecionadaId: null,
  selecionadasIds: new Set(),
  colapsadas: new Set(),
  undoStack: [],
  redoStack: [],
  LIMITE_HISTORICO: 5,
  abaAtiva: 'dashboard',
  filtroGestorGantt: '',
  filtroClienteGantt: '',
  filtroConsultorGantt: '',   // id do consultor escolhido no Gantt ('' = todos) — só mostra as tarefas dele
  filtroEquipasCap: new Set(),   // ids das equipas escolhidas na Capacidade (vazio = todas)
  tipoCap: 'total',              // 'total' | 'servicos' | 'id' | 'servicos+id'
  vistaCap: 'pct',               // 'pct' | 'horas' | 'ambos'
  _dadosCap: null,               // o que está no ecrã da Capacidade (para exportar)
  filtrosRegisto: { pessoa: '', projeto: '', de: '', ate: '', texto: '', ligacao: '' },
  paginaRegistos: 1,
  TAMANHO_PAGINA_REGISTOS: 20,
  // Sem "dept" de propósito (ao contrário dos outros filtros Direção/Área/Colaborador) — ver
  // aplicarFiltroEquipaSimples: escolher aqui um departamento inteiro juntava várias equipas de
  // uma vez no mesmo mês, e um calendário com gente a mais deixa de se conseguir ler.
  filtrosCalendarioRegisto: { equipa: '', pessoa: '', projeto: '' },
  calMesAtual: null,
  // Estado do Registo do Dia — só do lado do cliente, tal como filtrosCalendarioRegisto/calMesAtual
  // acima (nunca persistido nem sincronizado; cada pessoa escolhe de novo ao voltar à aba).
  diaRegistoPessoa: '',
  // Mesmo espírito de filtrosCalendarioRegisto.equipa (Equipa → Pessoa, sem Departamento — ver
  // aplicarFiltroEquipaSimples) só que aqui a Pessoa não vive num objeto de filtros, é
  // diaRegistoPessoa — por isso esta fica solta, não dentro de um "filtrosRegistoDia".
  filtroEquipaDia: '',
  mesRegistoDiaAtual: null,
  // Separador "Dia" — dois modos, a mesma aba: "pessoal" (editável, uma pessoa de cada vez — a
  // antiga vista "Dia") e "equipa" (só leitura, todas as pessoas — a antiga vista "Calendário").
  // Ao contrário de diaRegistoPessoa/mesRegistoDiaAtual, este fica guardado (gravarPrefUI) — é só
  // uma preferência de interface, faz sentido lembrar qual das duas vistas cada pessoa prefere.
  modoRegistoDia: 'pessoal',
  filtrosAlocacoes: { dept: '', equipa: '', pessoa: '', projeto: '', cliente: '' },
  filtrosAusencias: { dept: '', equipa: '', pessoa: '' },
  // Alterna entre a tabela (Lista) e o Calendário de Ausências, dentro do separador Ausências — mesma
  // ideia de modoRegistoDia, mas não vale a pena persistir entre sessões (ver aplicarModoAusencias).
  modoAusencias: 'lista',
  // Estado do Calendário de Ausências (os nomes "Ferias" são de quando só marcava férias) — só do lado do cliente, como
  // diaRegistoPessoa/calMesAtual. "calFeriasSelecao" é um Map dia (ISO) → tipo de ausência com o que está marcado no ecrã,
  // mutado por cada clique num dia; só é comparado com o que já existia em state.ausencias no momento de "Submeter"
  // (ver submeterCalendarioFerias) — nada é gravado por um simples clique. "calAusTipo" é o tipo com que se marca
  // ("Marcar como") e "filtrosCalAus" os filtros Direção/Área que encurtam a lista de colaboradores.
  calFeriasRecursoId: null,
  calFeriasAno: null,
  calFeriasSelecao: null,
  calAusTipo: 'Férias',
  filtrosCalAus: { dept: '', equipa: '' },
  // Decisões (aprovar/rejeitar) marcadas no Calendário de Férias, ainda não submetidas — chave é o
  // id do registo pendente, valor é 'aprovar'/'rejeitar' (ver alternarDiaFerias/submeterDecisoesFerias).
  decisoesFerias: null,
  calEquipaAusenciasMes: null,
  alocMesAtual: null,
  CORES_CALENDARIO: ['#2a6a9a', '#1f8a5b', '#c8951f', '#6b4fa0', '#3e8fc0', '#b0562f', '#4a8f7a', '#8a4f7a'],
  filtrosFaturacao: { projeto: '', de: '', ate: '', numRegisto: '' },
  // Filtros da lista global de Next Steps dentro de Acompanhamento (ver renderNextStepsGlobal) —
  // "gestores"/"projetos"/"estados" são arrays de ids marcados via checkbox (vazio = sem restrição,
  // mostra tudo a que o utilizador tem acesso); os restantes são um valor único, como nos outros
  // filtros.
  filtrosNextSteps: { gestores: [], projetos: [], estados: [], pontoSituacao: '', responsavel: '', criadoDe: '', criadoAte: '' },
  // Opções fixas de estado de um Next Step — mesmos valores/rótulos do <select> de estado de cada
  // linha (ver renderNextStepsGlobal), reaproveitadas aqui para o filtro de checkboxes.
  ESTADOS_PROXIMO_PASSO: [
    { id: 'aberto', nome: 'Aberto' },
    { id: 'em_curso', nome: 'Em curso' },
    { id: 'concluido', nome: 'Concluído' },
    { id: 'abandonado', nome: 'Abandonado' }
  ],
  // Estado da sessão de Acompanhamento — só do lado do cliente, nunca gravado/sincronizado (por
  // isso vive fora de "state", tal como filtrosRegisto/paginaRegistos etc.). Uma "reunião" é só
  // uma data + um feedback partilhados que se propagam automaticamente para o Ponto de Situação de
  // CADA projeto que se visite durante essa sessão — ver selecionarProjetoAcompanhamento — para não
  // ser preciso reescrever a mesma nota de reunião projeto a projeto quando um Gestor tem vários.
  reuniaoAtiva: { data: '', feedback: '' },
  acompanhamentoGestorId: '',
  acompanhamentoProjetoId: '',
  filtrosProjetos: { gestorId: '', cliente: '', estado: '', estadoOrc: '' },
  // Definição das colunas da tabela de Projetos, para o painel "⚙ Colunas" — a ordem aqui é só a
  // do painel de checkboxes, não afeta a ordem real das colunas na tabela (essa é fixa no HTML).
  COLUNAS_PROJETOS: [
    { key: 'cliente', label: 'Cliente' },
    { key: 'nome', label: 'Nome' },
    { key: 'idInterno', label: 'ID interno' },
    { key: 'gestor', label: 'Gestor' },
    { key: 'dataInicio', label: 'Início' },
    { key: 'dataFim', label: 'Fim' },
    { key: 'horasVendidas', label: 'Horas vendidas' },
    { key: 'valorVendido', label: 'Valor vendido (€)' },
    { key: 'valorHoraMedio', label: '€/h médio' },
    { key: 'estado', label: 'Estado' },
    { key: 'ativo', label: 'Ativo' },
    { key: 'real', label: 'Real (h)' },
    { key: 'eac', label: 'Reprevisão / EAC (h)' },
    { key: 'saldo', label: 'Saldo (h)' },
    { key: 'pctConsumido', label: '% Consumido' },
    { key: 'estadoOrc', label: 'Estado Orçamental' }
  ],
  ordenacaoFaturas: { campo: 'dataPrevista', dir: 'asc' },
  ordenacaoRegistos: { campo: 'data', dir: 'desc' },

  init() {
    this.cacheEls();
    this.instalarGuardaPreenchimentoAutomatico();
    this.mostrarVersaoApp();
    this.aplicarTema(this.lerPrefsUI().tema || 'claro');
    this.modoRegistoDia = this.lerPrefsUI().modoRegistoDia || 'pessoal';
    this.moverDependentes = this.lerPrefsUI().moverDependentes !== false;
    this.aplicarModoRegistoDia();
    this.capturarEstadoLocalPreLogin();
    this.state = this.estadoVazio();
    this.wireEvents();
    this.atualizarBotoesHistorico();
  },
  // O tema em si já é aplicado antes de qualquer script correr (ver <script> no <head> do
  // index.html, para não haver flash do tema errado) — isto só mantém o botão/estado coerentes.
  aplicarTema(tema) {
    document.documentElement.setAttribute('data-tema', tema);
    if (this.els.btnAlternarTema) {
      this.els.btnAlternarTema.textContent = tema === 'escuro' ? '☀️' : '🌙';
      this.els.btnAlternarTema.title = tema === 'escuro' ? 'Mudar para tema claro' : 'Mudar para tema escuro';
    }
  },
  alternarTema() {
    const atual = document.documentElement.getAttribute('data-tema') === 'escuro' ? 'escuro' : 'claro';
    const novo = atual === 'escuro' ? 'claro' : 'escuro';
    this.aplicarTema(novo);
    this.gravarPrefUI('tema', novo);
  },
  // Lê o "?v=AAAAMMDDx" da própria tag <script> que carregou este ficheiro — nunca fica
  // desatualizada por esquecimento (é sempre a mesma versão que já se bate a cache ao publicar,
  // ver cache-busting-assets), sem precisar de um número mantido à parte em mais um sítio.
  versaoApp() {
    const tag = document.querySelector('script[src*="js/app.js"]');
    const m = tag && tag.src.match(/[?&]v=([^&]+)/);
    return m ? m[1] : '';
  },
  mostrarVersaoApp() {
    const v = this.versaoApp();
    if (!v) return;
    // "20260929h" -> "v.2026.09.29.h" — só cosmético, a formatar aqui; versaoApp() continua a
    // devolver o valor em bruto (igual ao "?v=" da tag), para quem precisar dele tal como é.
    const m = v.match(/^(\d{4})(\d{2})(\d{2})([a-z]*)$/i);
    const texto = m ? `v.${m[1]}.${m[2]}.${m[3]}${m[4] ? '.' + m[4] : ''}` : `v.${v}`;
    document.querySelectorAll('.app-versao').forEach(el => { el.textContent = texto; });
  },

  cacheEls() {
    this.els = {
      notifWrap: document.getElementById('notifWrap'),
      notifBadge: document.getElementById('notifBadge'),
      btnNotificacoes: document.getElementById('btnNotificacoes'),
      notifDropdown: document.getElementById('notifDropdown'),
      diaModoPessoal: document.getElementById('diaModoPessoal'),
      diaModoEquipa: document.getElementById('diaModoEquipa'),
      btnModoDiaPessoal: document.getElementById('btnModoDiaPessoal'),
      btnModoDiaEquipa: document.getElementById('btnModoDiaEquipa'),
      selProjeto: document.getElementById('selProjeto'),
      projIdInterno: document.getElementById('projIdInterno'),
      projTipoRef: document.getElementById('projTipoRef'),
      projTipoProjeto: document.getElementById('projTipoProjeto'),
      projSemFaturacao: document.getElementById('projSemFaturacao'),
      fProjTipoRef: document.getElementById('fProjTipoRef'),
      btnAuditoriaCodigos: document.getElementById('btnAuditoriaCodigos'),
      projEstado: document.getElementById('projEstado'),
      projAtivo: document.getElementById('projAtivo'),
      projSuspensoAviso: document.getElementById('projSuspensoAviso'),
      projNome: document.getElementById('projNome'),
      projCliente: document.getElementById('projCliente'),
      projDescricao: document.getElementById('projDescricao'),
      projInicio: document.getElementById('projInicio'),
      projFim: document.getElementById('projFim'),
      projHorasVendidas: document.getElementById('projHorasVendidas'),
      projValorVendido: document.getElementById('projValorVendido'),
      projValorHoraMedio: document.getElementById('projValorHoraMedio'),
      projVersao: document.getElementById('projVersao'),
      projFaturacaoResumo: document.getElementById('projFaturacaoResumo'),
      projOrcBaseLinha: document.getElementById('projOrcBaseLinha'),
      projOrcBase: document.getElementById('projOrcBase'),
      projGestoresTexto: document.getElementById('projGestoresTexto'),
      btnProjGestores: document.getElementById('btnProjGestores'),
      projEquipaId: document.getElementById('projEquipaId'),
      listaConsultoresProjeto: document.getElementById('listaConsultoresProjeto'),
      grupoBtnEquipa: document.getElementById('grupoBtnEquipa'),
      grupoBtnComercial: document.getElementById('grupoBtnComercial'),
      grupoBtnFaturacao: document.getElementById('grupoBtnFaturacao'),
      grupoBtnAtivos: document.getElementById('grupoBtnAtivos'),
      tabBtnAcompanhamento: document.getElementById('tabBtnAcompanhamento'),
      acompanhamentoProjetoNome: document.getElementById('acompanhamentoProjetoNome'),
      acompanhamentoSemProjeto: document.getElementById('acompanhamentoSemProjeto'),
      acompanhamentoConteudo: document.getElementById('acompanhamentoConteudo'),
      acompGestor: document.getElementById('acompGestor'),
      acompProjeto: document.getElementById('acompProjeto'),
      acompReuniaoData: document.getElementById('acompReuniaoData'),
      acompReuniaoFeedback: document.getElementById('acompReuniaoFeedback'),
      corpoPontosSituacao: document.getElementById('corpoPontosSituacao'),
      btnFiltroGestoresNS: document.getElementById('btnFiltroGestoresNS'),
      painelFiltroGestoresNS: document.getElementById('painelFiltroGestoresNS'),
      btnFiltroProjetosNS: document.getElementById('btnFiltroProjetosNS'),
      painelFiltroProjetosNS: document.getElementById('painelFiltroProjetosNS'),
      btnFiltroEstadosNS: document.getElementById('btnFiltroEstadosNS'),
      painelFiltroEstadosNS: document.getElementById('painelFiltroEstadosNS'),
      nsFiltroSessao: document.getElementById('nsFiltroSessao'),
      nsFiltroResponsavel: document.getElementById('nsFiltroResponsavel'),
      nsFiltroCriadoDe: document.getElementById('nsFiltroCriadoDe'),
      nsFiltroCriadoAte: document.getElementById('nsFiltroCriadoAte'),
      corpoNextStepsGlobal: document.getElementById('corpoNextStepsGlobal'),
      projHorasReais: document.getElementById('projHorasReais'),
      projHorasEAC: document.getElementById('projHorasEAC'),
      projHorasSaldo: document.getElementById('projHorasSaldo'),
      projEstadoOrc: document.getElementById('projEstadoOrc'),
      corpoTabelaTarefas: document.getElementById('corpoTabelaTarefas'),
      corpoTabelaProjetos: document.getElementById('corpoTabelaProjetos'),
      corpoTabelaRecursosCentral: document.getElementById('corpoTabelaRecursosCentral'),
      corpoTabelaEquipas: document.getElementById('corpoTabelaEquipas'),
      corpoTabelaDepartamentos: document.getElementById('corpoTabelaDepartamentos'),
      corpoTabelaFeriados: document.getElementById('corpoTabelaFeriados'),
      corpoTabelaAusencias: document.getElementById('corpoTabelaAusencias'),
      btnEquipasCap: document.getElementById('btnEquipasCap'),
      painelEquipasCap: document.getElementById('painelEquipasCap'),
      selTipoCap: document.getElementById('selTipoCap'),
      selVistaCap: document.getElementById('selVistaCap'),
      btnCapExportar: document.getElementById('btnCapExportar'),
      selGestorFiltroGantt: document.getElementById('selGestorFiltroGantt'),
      selConsultorFiltroGantt: document.getElementById('selConsultorFiltroGantt'),
      selClienteFiltroGantt: document.getElementById('selClienteFiltroGantt'),
      projConta: document.getElementById('projConta'),
      fProjGestor: document.getElementById('fProjGestor'),
      fProjCliente: document.getElementById('fProjCliente'),
      fProjEstado: document.getElementById('fProjEstado'),
      fProjEstadoOrc: document.getElementById('fProjEstadoOrc'),
      btnColunasProjetos: document.getElementById('btnColunasProjetos'),
      painelColunasProjetos: document.getElementById('painelColunasProjetos'),
      dashboardGrelha: document.getElementById('dashboardGrelha'),
      dashboardSaudacao: document.getElementById('dashboardSaudacao'),
      painelPersonalizarDashboard: document.getElementById('painelPersonalizarDashboard'),
      selHorizonteCap: document.getElementById('selHorizonteCap'),
      selMesInicioCap: document.getElementById('selMesInicioCap'),
      selAnoCap: document.getElementById('selAnoCap'),
      lblMesInicioCap: document.getElementById('lblMesInicioCap'),
      lblAnoCap: document.getElementById('lblAnoCap'),
      infoCapProjecao: document.getElementById('infoCapProjecao'),
      heatmapCapHead: document.getElementById('heatmapCapHead'),
      heatmapCapBody: document.getElementById('heatmapCapBody'),
      gridCapacidade: document.getElementById('gridCapacidade'),
      statsPortefolio: document.getElementById('statsPortefolio'),
      gridPortefolio: document.getElementById('gridPortefolio'),
      chipsProjetosPortGantt: document.getElementById('chipsProjetosPortGantt'),
      selZoomPortGantt: document.getElementById('selZoomPortGantt'),
      corpoTabelaPortGantt: document.getElementById('corpoTabelaPortGantt'),
      painelTabelaPortGantt: document.getElementById('painelTabelaPortGantt'),
      painelGanttPortfolio: document.getElementById('painelGanttPortfolio'),
      ganttContainerPortfolio: document.getElementById('ganttContainerPortfolio'),
      ganttContainer: document.getElementById('ganttContainer'),
      painelTabela: document.getElementById('painelTabela'),
      painelGantt: document.getElementById('painelGantt'),
      selZoom: document.getElementById('selZoom'),
      zoomLabel: document.getElementById('zoomLabel'),
      zoomLabelPortGantt: document.getElementById('zoomLabelPortGantt'),
      modalBackdrop: document.getElementById('modalBackdrop'),
      modal: document.getElementById('modal'),
      modalTitulo: document.getElementById('modalTitulo'),
      modalCorpo: document.getElementById('modalCorpo'),
      toast: document.getElementById('toast'),
      chkMoverDependentes: document.getElementById('chkMoverDependentes'),
      chkMostrarMapa: document.getElementById('chkMostrarMapa'),
      tabBtnAnalise: document.getElementById('tabBtnAnalise'),
      anKpis: document.getElementById('anKpis'), anPeriodo: document.getElementById('anPeriodo'), anDe: document.getElementById('anDe'), anAte: document.getElementById('anAte'),
      anAgrupar: document.getElementById('anAgrupar'), anGran: document.getElementById('anGran'), anDept: document.getElementById('anDept'), anEquipa: document.getElementById('anEquipa'),
      anPessoa: document.getElementById('anPessoa'), anTipo: document.getElementById('anTipo'), anProjeto: document.getElementById('anProjeto'),
      anCliente: document.getElementById('anCliente'), anOportunidade: document.getElementById('anOportunidade'), anMigalhas: document.getElementById('anMigalhas'),
      anOportunidades: document.getElementById('anOportunidades'), anTarefas: document.getElementById('anTarefas'),
      anBarras: document.getElementById('anBarras'), anEvolucao: document.getElementById('anEvolucao'), anLegenda: document.getElementById('anLegenda'),
      anTipoDonut: document.getElementById('anTipoDonut'), anPessoasPV: document.getElementById('anPessoasPV'), anClientes: document.getElementById('anClientes'),
      anPreench: document.getElementById('anPreench'), anPrevReal: document.getElementById('anPrevReal'), anCalor: document.getElementById('anCalor'),
      anDiaSemana: document.getElementById('anDiaSemana'), anAcumulado: document.getElementById('anAcumulado'),
      btnAnaliseGraficos: document.getElementById('btnAnaliseGraficos'), painelAnaliseGraficos: document.getElementById('painelAnaliseGraficos'),
      anTituloBarras: document.getElementById('anTituloBarras'), anTabela: document.getElementById('anTabela'), anRegistos: document.getElementById('anRegistos'), anRegistosTitulo: document.getElementById('anRegistosTitulo'), anRegistosTabela: document.getElementById('anRegistosTabela'),
      btnAnaliseExportar: document.getElementById('btnAnaliseExportar'), btnAnaliseLimpar: document.getElementById('btnAnaliseLimpar'),
      tabBtnFinanceiro: document.getElementById('tabBtnFinanceiro'),
      tabBtnPrevisao: document.getElementById('tabBtnPrevisao'),
      finKpis: document.getElementById('finKpis'), finPeriodo: document.getElementById('finPeriodo'), finDe: document.getElementById('finDe'), finAte: document.getElementById('finAte'),
      finAgrupar: document.getElementById('finAgrupar'), finDept: document.getElementById('finDept'), finEquipa: document.getElementById('finEquipa'), finProjeto: document.getElementById('finProjeto'),
      finGrafico: document.getElementById('finGrafico'), finLegenda: document.getElementById('finLegenda'),
      finTabelaMeses: document.getElementById('finTabelaMeses'), finTituloGrupos: document.getElementById('finTituloGrupos'), finTabelaGrupos: document.getElementById('finTabelaGrupos'),
      loadingOverlay: document.getElementById('loadingOverlay'),
      loadingOverlayTexto: document.getElementById('loadingOverlayTexto'),
      relatorioHorasContainer: document.getElementById('relatorioHorasContainer'),
      resizerSidebar: document.getElementById('resizerSidebar'),
      resizerTabela: document.getElementById('resizerTabela'),
      resizerPortGantt: document.getElementById('resizerPortGantt'),
      sidebarGantt: document.getElementById('sidebarGantt'),
      btnToggleSidebar: document.getElementById('btnToggleSidebar'),
      layoutGantt: document.getElementById('layoutGantt'),
      btnDesfazer: document.getElementById('btnDesfazer'),
      btnRefazer: document.getElementById('btnRefazer'),
      btnAlternarTema: document.getElementById('btnAlternarTema'),
      formRegisto: document.getElementById('formRegisto'),
      regPessoa: document.getElementById('regPessoa'),
      regDataWrap: document.getElementById('regDataWrap'),
      regData: document.getElementById('regData'),
      regProjeto: document.getElementById('regProjeto'),
      regTipo: document.getElementById('regTipo'),
      regProjetoWrap: document.getElementById('regProjetoWrap'),
      regComercialWrap: document.getElementById('regComercialWrap'),
      regTarefa: document.getElementById('regTarefa'),
      regModoLoteWrap: document.getElementById('regModoLoteWrap'),
      regModoLote: document.getElementById('regModoLote'),
      regLotePeriodoWrap: document.getElementById('regLotePeriodoWrap'),
      regLoteDe: document.getElementById('regLoteDe'),
      regLoteAte: document.getElementById('regLoteAte'),
      regHorasHint: document.getElementById('regHorasHint'),
      regHoras: document.getElementById('regHoras'),
      regIntervaloWrap: document.getElementById('regIntervaloWrap'),
      regHoraInicio: document.getElementById('regHoraInicio'),
      regHoraFim: document.getElementById('regHoraFim'),
      regIntervaloHint: document.getElementById('regIntervaloHint'),
      regNotas: document.getElementById('regNotas'),
      regMsg: document.getElementById('regMsg'),
      btnSubmeterRegisto: document.getElementById('btnSubmeterRegisto'),
      fRegPessoa: document.getElementById('fRegPessoa'),
      fRegProjeto: document.getElementById('fRegProjeto'),
      fRegDe: document.getElementById('fRegDe'),
      fRegAte: document.getElementById('fRegAte'),
      fRegLigacao: document.getElementById('fRegLigacao'),
      fRegTexto: document.getElementById('fRegTexto'),
      statsRegisto: document.getElementById('statsRegisto'),
      corpoTabelaRegistos: document.getElementById('corpoTabelaRegistos'),
      paginacaoRegistos: document.getElementById('paginacaoRegistos'),
      formReservaViatura: document.getElementById('formReservaViatura'),
      reservaTipoAssociacao: document.getElementById('reservaTipoAssociacao'),
      reservaProjetoWrap: document.getElementById('reservaProjetoWrap'),
      reservaProjeto: document.getElementById('reservaProjeto'),
      reservaRequisitanteInfo: document.getElementById('reservaRequisitanteInfo'),
      reservaGestor: document.getElementById('reservaGestor'),
      reservaEmpresa: document.getElementById('reservaEmpresa'),
      reservaEmpresaHint: document.getElementById('reservaEmpresaHint'),
      reservaLocalidade: document.getElementById('reservaLocalidade'),
      reservaArea: document.getElementById('reservaArea'),
      reservaChefia: document.getElementById('reservaChefia'),
      reservaJustificacao: document.getElementById('reservaJustificacao'),
      reservaJustificacaoHint: document.getElementById('reservaJustificacaoHint'),
      reservaDistanciaKm: document.getElementById('reservaDistanciaKm'),
      reservaNumPessoas: document.getElementById('reservaNumPessoas'),
      reservaDataPedido: document.getElementById('reservaDataPedido'),
      reservaDataInicio: document.getElementById('reservaDataInicio'),
      reservaHoraInicio: document.getElementById('reservaHoraInicio'),
      reservaDataFim: document.getElementById('reservaDataFim'),
      reservaHoraFim: document.getElementById('reservaHoraFim'),
      reservaMsg: document.getElementById('reservaMsg'),
      btnReservaViatura: document.getElementById('btnReservaViatura'),
      corpoTabelaReservasViatura: document.getElementById('corpoTabelaReservasViatura'),
      grupoBtnConfiguracoes: document.getElementById('grupoBtnConfiguracoes'),
      tabBtnAlocacoes: document.getElementById('tabBtnAlocacoes'),
      tabBtnCapacidade: document.getElementById('tabBtnCapacidade'),
      tabBtnFeriados: document.getElementById('tabBtnFeriados'),
      tabBtnAusencias: document.getElementById('tabBtnAusencias'),
      fAusDept: document.getElementById('fAusDept'),
      fAusEquipa: document.getElementById('fAusEquipa'),
      fAusPessoa: document.getElementById('fAusPessoa'),
      btnModoAusLista: document.getElementById('btnModoAusLista'),
      btnModoAusEquipa: document.getElementById('btnModoAusEquipa'),
      btnModoAusCalendario: document.getElementById('btnModoAusCalendario'),
      ausFiltrosPartilhados: document.getElementById('ausFiltrosPartilhados'),
      ausModoLista: document.getElementById('ausModoLista'),
      ausModoEquipa: document.getElementById('ausModoEquipa'),
      ausModoCalendario: document.getElementById('ausModoCalendario'),
      calendarioEquipaAusencias: document.getElementById('calendarioEquipaAusencias'),
      equipaAusMesLabel: document.getElementById('equipaAusMesLabel'),
      selPessoaCalFerias: document.getElementById('selPessoaCalFerias'),
      fCalAusDept: document.getElementById('fCalAusDept'),
      fCalAusEquipa: document.getElementById('fCalAusEquipa'),
      calFeriasAnoLabel: document.getElementById('calFeriasAnoLabel'),
      calendarioFerias: document.getElementById('calendarioFerias'),
      resumoDiasFerias: document.getElementById('resumoDiasFerias'),
      resumoFerias: document.getElementById('resumoFerias'),
      btnSubmeterFerias: document.getElementById('btnSubmeterFerias'),
      resumoDecisoesFerias: document.getElementById('resumoDecisoesFerias'),
      btnSubmeterDecisoesFerias: document.getElementById('btnSubmeterDecisoesFerias'),
      btnAddFeriado: document.getElementById('btnAddFeriado'),
      btnAddAusencia: document.getElementById('btnAddAusencia'),
      defEmail1: document.getElementById('defEmail1'),
      defEmail2: document.getElementById('defEmail2'),
      defEmailRH: document.getElementById('defEmailRH'),
      defLembreteHoras: document.getElementById('defLembreteHoras'),
      defLembreteHorasHora: document.getElementById('defLembreteHorasHora'),
      defLembreteAgenda: document.getElementById('defLembreteAgenda'),
      defLembreteAgendaHora: document.getElementById('defLembreteAgendaHora'),
      defLembretePiloto: document.getElementById('defLembretePiloto'),
      btnGuardarDefinicoes: document.getElementById('btnGuardarDefinicoes'),
      defMsg: document.getElementById('defMsg'),
      ocupLimiteBaixo: document.getElementById('ocupLimiteBaixo'),
      ocupLimiteAlto: document.getElementById('ocupLimiteAlto'),
      ocupLimiteCritico: document.getElementById('ocupLimiteCritico'),
      btnGuardarOcupacao: document.getElementById('btnGuardarOcupacao'),
      btnAlocSemHoras: document.getElementById('btnAlocSemHoras'),
      ocupMsg: document.getElementById('ocupMsg'),
      btnExportarBackup: document.getElementById('btnExportarBackup'),
      backupMsg: document.getElementById('backupMsg'),
      fAlocDept: document.getElementById('fAlocDept'),
      fAlocEquipa: document.getElementById('fAlocEquipa'),
      fAlocPessoa: document.getElementById('fAlocPessoa'),
      fAlocProjeto: document.getElementById('fAlocProjeto'),
      fAlocCliente: document.getElementById('fAlocCliente'),
      btnAlocMesAnt: document.getElementById('btnAlocMesAnt'),
      btnAlocMesSeg: document.getElementById('btnAlocMesSeg'),
      btnAlocHoje: document.getElementById('btnAlocHoje'),
      alocMesLabel: document.getElementById('alocMesLabel'),
      calendarioAlocacoes: document.getElementById('calendarioAlocacoes'),
      fCalEquipa: document.getElementById('fCalEquipa'),
      fCalPessoa: document.getElementById('fCalPessoa'),
      fCalProjeto: document.getElementById('fCalProjeto'),
      btnCalMesAnt: document.getElementById('btnCalMesAnt'),
      btnCalMesSeg: document.getElementById('btnCalMesSeg'),
      btnCalHoje: document.getElementById('btnCalHoje'),
      calMesLabel: document.getElementById('calMesLabel'),
      calendarioRegistos: document.getElementById('calendarioRegistos'),
      fDiaEquipa: document.getElementById('fDiaEquipa'),
      diaPessoa: document.getElementById('diaPessoa'),
      diaMsg: document.getElementById('diaMsg'),
      diaDataLabel: document.getElementById('diaDataLabel'),
      diaResumo: document.getElementById('diaResumo'),
      diaGrelha: document.getElementById('diaGrelha'),
      corpoTabelaTiposTrabalho: document.getElementById('corpoTabelaTiposTrabalho'),
      statsFaturacao: document.getElementById('statsFaturacao'),
      fFatProjeto: document.getElementById('fFatProjeto'),
      fFatDe: document.getElementById('fFatDe'),
      fFatAte: document.getElementById('fFatAte'),
      fFatNumRegisto: document.getElementById('fFatNumRegisto'),
      corpoTabelaFaturas: document.getElementById('corpoTabelaFaturas')
    };
  },

  // ---------- Persistência ----------
  // Fotografia dos dados que já estavam neste browser em localStorage, tirada logo no arranque —
  // ANTES de qualquer sessão ser resolvida. É a fonte do botão "Carregar dados locais para a
  // nuvem" (Sync.migrarDadosLocais): assim que o login acontece, App.state passa a vir do
  // Supabase, por isso não dá para usar App.state como fonte da migração nessa altura.
  capturarEstadoLocalPreLogin() {
    const raw = localStorage.getItem(this.STORAGE_KEY);
    if (!raw) { this._estadoLocalPreLogin = null; return; }
    const estadoAtual = this.state;
    try {
      this.state = JSON.parse(raw);
      this.normalizarEstado();
      this._estadoLocalPreLogin = this.state;
    } catch (e) {
      this._estadoLocalPreLogin = null;
    } finally {
      this.state = estadoAtual;
    }
  },
  // Chamado sempre que o estado de autenticação muda (evento "auth-mudou", disparado por
  // js/auth.js). Só recarrega tudo numa transição real "sem sessão" → "com sessão" — o Supabase
  // dispara este aviso várias vezes para a MESMA sessão (ao entrar, e depois periodicamente para
  // renovar o token), e recarregar nessas alturas apagaria qualquer edição ainda não guardada.
  async aoMudarSessao(session) {
    const autenticadoAgora = !!session;
    this.usuarioAtualId = autenticadoAgora ? session.user.id : null;
    if (autenticadoAgora && !this.sessaoAtiva) {
      this.sessaoAtiva = true;
      this.mostrarCarregamento('A carregar dados…');
      try {
        await Sync.carregarDeSupabase();
      } catch (err) {
        console.error(err);
        this.toast('Erro ao carregar dados da nuvem: ' + err.message);
        this.state = this.estadoVazio();
      } finally {
        this.esconderCarregamento();
      }
      // O projeto ativo carregado nem sempre é um que diga respeito a este utilizador (Sync
      // carrega sempre o primeiro projeto da base de dados, por omissão — e um Administrador
      // "está envolvido" em qualquer projeto por definição, o que nunca ajudava a escolher um
      // sensato para ele). Prefere sempre um projeto onde seja mesmo Gestor ou Consultor, mesmo
      // sendo Administrador; só cai para "qualquer um" se não tiver nenhum diretamente seu.
      if (!this.estouDiretamenteEnvolvidoEm(this.state.projetoAtivoId)) {
        const preferido = this.meusProjetosDiretamente()[0] || this.meusProjetosEnvolvidos()[0] || this.projetosQuePossoVer()[0];
        this.state.projetoAtivoId = preferido ? preferido.id : null;
      }
      // Pessoa inativa (saída registada): a app não abre. O bloqueio a sério (conta desativada no
      // Supabase Auth) é feito pela função "acesso-pessoa"; isto cobre o intervalo até ela correr.
      const euRecurso = this.state.recursos.find(r => r.id === this.perfilAtual()?.recursoId);
      if (euRecurso && this.recursoInativo(euRecurso)) {
        this.sessaoAtiva = false;
        this.state = this.estadoVazio();
        this.renderTudo();
        await Auth.sair();
        if (Auth.els && Auth.els.msg) { Auth.els.msg.style.color = 'var(--vermelho)'; Auth.els.msg.textContent = 'Esta conta está inativa (a pessoa saiu da empresa). Se é um engano, fala com o Administrador.'; }
        return;
      }
      this.aplicarFiltrosPorDefeito();
      this._ultimoEstadoPersistido = JSON.stringify(this.state);
      this.renderProjetoSelect();
      this.renderTudo();
      this.atualizarBotaoMigracao();
      Crm.atualizarContagemFollowups();
      Reunioes.carregarEmFundo();
      Licencas.carregarEmFundo();
      Interesses.carregarEmFundo();
      OrcprevEstado.aoEntrar();
      this._backup.lidoEm = 0;
      this.verEstadoBackup();
    } else if (!autenticadoAgora && this.sessaoAtiva) {
      this.sessaoAtiva = false;
      Crm.limpar();
      Reunioes.limpar();
      Licencas.limpar();
      Interesses.limpar();
      Calls.limpar();
      ReservaClientes.limpar();
      ReservaPessoas.reiniciar();
      this.filtrosReservas = null;
      this._opcoesComerciais = null;
      OrcprevEstado.limpar();
      this.limparRetornos();
      this.state = this.estadoVazio();
      this.renderProjetoSelect();
      this.renderTudo();
    }
  },
  // Mostra o botão de migração só quando há dados locais por subir e a nuvem ainda não tem nada
  // (evita tentações de o carregar "por engano" depois de já se estar a trabalhar na nuvem).
  atualizarBotaoMigracao() {
    const btn = document.getElementById('btnMigrarDadosLocais');
    if (!btn) return;
    const temDadosLocais = !!(this._estadoLocalPreLogin && (
      this._estadoLocalPreLogin.recursos.length || Object.keys(this._estadoLocalPreLogin.projetos).length
    ));
    const nuvemVazia = !this.state.recursos.length && !Object.keys(this.state.projetos).length;
    btn.style.display = (temDadosLocais && nuvemVazia) ? '' : 'none';
  },
  // Sobe de uma vez todos os dados que já estavam neste browser (localStorage) para o Supabase —
  // pensado para correr uma única vez, logo depois desta funcionalidade ficar disponível.
  async migrarDadosLocais() {
    if (!this._estadoLocalPreLogin) return;
    if (!confirm('Isto vai carregar todos os teus dados locais (projetos, consultores, equipas, etc.) para a base de dados partilhada. Só deves fazer isto uma vez — se já lá estiverem dados mais recentes de outra pessoa, corres o risco de os sobrescrever. Continuar?')) return;
    this.mostrarCarregamento('A migrar dados locais…');
    try {
      await Sync.sincronizarComSupabase(null, JSON.stringify(this._estadoLocalPreLogin));
      await Sync.carregarDeSupabase();
      this._ultimoEstadoPersistido = JSON.stringify(this.state);
      this._estadoLocalPreLogin = null;
      this.renderProjetoSelect();
      this.renderTudo();
      this.atualizarBotaoMigracao();
      this.toast('Dados locais carregados para a nuvem com sucesso.');
    } catch (err) {
      console.error(err);
      this.toast('Erro ao migrar dados locais: ' + err.message);
    } finally {
      this.esconderCarregamento();
    }
  },
  // Guarda o estado anterior no histórico de desfazer sempre que uma alteração relevante é
  // persistida — trocar apenas o projeto ativo não conta como ação, para não gastar as ~5
  // posições do histórico só de navegação entre projetos.
  persist() {
    const atual = JSON.stringify(this.state);
    const anterior = this._ultimoEstadoPersistido;
    if (anterior !== undefined && this._mudancaRelevante(anterior, atual)) {
      this.undoStack.push(anterior);
      if (this.undoStack.length > this.LIMITE_HISTORICO) this.undoStack.shift();
      this.redoStack = [];
    }
    localStorage.setItem(this.STORAGE_KEY, atual);
    this._ultimoEstadoPersistido = atual;
    this.atualizarBotoesHistorico();
    this.sincronizarEmSegundoPlano(anterior, atual);
  },
  // Dispara a sincronização com o Supabase sem bloquear a interface — a app tem de continuar a
  // responder de imediato mesmo em ligações lentas ou sem rede; erros aparecem como aviso, nunca
  // travam a ação local que já aconteceu (localStorage e undo/redo continuam a fonte imediata).
  // As chamadas são encadeadas numa fila (nunca corridas em paralelo): cada sincronização assume
  // que a anterior já terminou de escrever (ex.: uma equipa nova tem de existir na base de dados
  // antes de um recurso que lhe é atribuído tentar gravar-se) — sem a fila, duas ações seguidas
  // rápidas (ex.: "+ Novo Projeto" logo a seguir a criar um recurso) podiam correr em simultâneo
  // e uma delas assumir, erradamente, que a outra já lá tinha posto os dados.
  sincronizarEmSegundoPlano(anteriorJSON, atualJSON) {
    if (!this.sessaoAtiva) return;
    // Conta gravações ainda a decorrer — "atualizarDaNuvem" usa isto para avisar antes de
    // substituir o estado local por dados do servidor enquanto ainda há algo a caminho.
    this._pendentesSincronizacao = (this._pendentesSincronizacao || 0) + 1;
    this._filaSincronizacao = (this._filaSincronizacao || Promise.resolve())
      .then(() => Sync.sincronizarComSupabase(anteriorJSON, atualJSON))
      .catch(err => {
        console.error(err);
        if (this.sessaoAtiva) this.toast('Erro ao guardar na nuvem: ' + err.message);
      })
      .finally(() => { this._pendentesSincronizacao = Math.max(0, (this._pendentesSincronizacao || 1) - 1); });
  },
  // Recarrega tudo a partir do Supabase — para quando o próprio (ex.: por SQL direto) ou outra
  // pessoa mudou algo na base de dados e a app ainda mostra a versão antiga em memória.
  // "opts.silencioso" (usado ao voltar à aba) nunca interrompe com um confirm() nem mostra toast de
  // sucesso; só o clique manual no botão pergunta antes de descartar uma gravação ainda a decorrer.
  async atualizarDaNuvem(opts) {
    opts = opts || {};
    if (!this.sessaoAtiva || this._atualizandoDaNuvem) return;
    if (this._pendentesSincronizacao > 0) {
      if (opts.silencioso) return;
      if (!confirm('Ainda há alterações a ser guardadas na nuvem. Se atualizares agora podes ver dados desatualizados por instantes. Continuar?')) return;
    }
    this._atualizandoDaNuvem = true;
    Crm.carregado = false; // o CRM volta a ler da base de dados da próxima vez que se abrir
    const btn = document.getElementById('btnAtualizarDados');
    if (btn) btn.disabled = true;
    // "silencioso" (ao voltar à aba) tem de continuar mesmo invisível — como já não interrompe com
    // confirm() nem toast, mostrar aqui o ecrã de carregamento tornava-o tudo menos silencioso: de
    // cada vez que a pessoa voltava à aba via um overlay a bloquear o ecrã até a resposta chegar.
    if (!opts.silencioso) this.mostrarCarregamento('A atualizar dados…');
    // Sync.carregarDeSupabase() escolhe sempre o primeiro projeto por omissão — guarda o que
    // estava ativo antes de recarregar, para voltar a esse mesmo projeto, não para o primeiro.
    const projetoAnteriorId = this.state.projetoAtivoId;
    try {
      await Sync.carregarDeSupabase();
      if (projetoAnteriorId && this.state.projetos[projetoAnteriorId] && this.estouEnvolvidoEm(projetoAnteriorId)) {
        this.state.projetoAtivoId = projetoAnteriorId;
      } else if (!this.estouDiretamenteEnvolvidoEm(this.state.projetoAtivoId)) {
        const preferido = this.meusProjetosDiretamente()[0] || this.meusProjetosEnvolvidos()[0] || this.projetosQuePossoVer()[0];
        this.state.projetoAtivoId = preferido ? preferido.id : null;
      }
      this._ultimoEstadoPersistido = JSON.stringify(this.state);
      this.undoStack = [];
      this.redoStack = [];
      this.selecionadaId = null;
      this.selecionadasIds = new Set();
      this.renderProjetoSelect();
      this.renderTudo();
      Crm.renderAtual(); // se estás num separador do CRM, relê-o e redesenha-o (renderTudo não o faz)
      this.atualizarBotaoMigracao();
      if (!opts.silencioso) this.toast('Dados atualizados.');
    } catch (err) {
      console.error(err);
      this.toast('Erro ao atualizar: ' + err.message);
    } finally {
      this._atualizandoDaNuvem = false;
      if (btn) btn.disabled = false;
      if (!opts.silencioso) this.esconderCarregamento();
    }
  },
  _mudancaRelevante(strAntes, strDepois) {
    if (strAntes === strDepois) return false;
    try {
      const a = JSON.parse(strAntes), b = JSON.parse(strDepois);
      a.projetoAtivoId = null; b.projetoAtivoId = null;
      return JSON.stringify(a) !== JSON.stringify(b);
    } catch (e) { return true; }
  },
  desfazer() {
    if (!this.undoStack.length) return;
    const atual = JSON.stringify(this.state);
    const anterior = this.undoStack.pop();
    this.redoStack.push(atual);
    if (this.redoStack.length > this.LIMITE_HISTORICO) this.redoStack.shift();
    this.state = JSON.parse(anterior);
    this._ultimoEstadoPersistido = anterior;
    localStorage.setItem(this.STORAGE_KEY, anterior);
    this.selecionadaId = null;
    this.selecionadasIds = new Set();
    this.renderProjetoSelect();
    this.renderTudo();
    this.atualizarBotoesHistorico();
    this.toast('Ação desfeita.');
    this.sincronizarEmSegundoPlano(atual, anterior);
  },
  refazer() {
    if (!this.redoStack.length) return;
    const atual = JSON.stringify(this.state);
    const seguinte = this.redoStack.pop();
    this.undoStack.push(atual);
    if (this.undoStack.length > this.LIMITE_HISTORICO) this.undoStack.shift();
    this.state = JSON.parse(seguinte);
    this._ultimoEstadoPersistido = seguinte;
    localStorage.setItem(this.STORAGE_KEY, seguinte);
    this.selecionadaId = null;
    this.selecionadasIds = new Set();
    this.renderProjetoSelect();
    this.renderTudo();
    this.atualizarBotoesHistorico();
    this.toast('Ação refeita.');
    this.sincronizarEmSegundoPlano(atual, seguinte);
  },
  atualizarBotoesHistorico() {
    if (this.els.btnDesfazer) this.els.btnDesfazer.disabled = !this.undoStack.length;
    if (this.els.btnRefazer) this.els.btnRefazer.disabled = !this.redoStack.length;
  },
  estadoVazio() {
    return { departamentos: [], recursos: [], feriados: [], ausencias: [], equipas: [], registos: [], projetos: {}, utilizadores: [], tiposTrabalho: [], reservasViatura: [], historicoEquipas: [], configuracoes: { emailViaturas1: '', emailViaturas2: '', emailRH: '', ocupacaoLimiteBaixo: 60, ocupacaoLimiteAlto: 80, ocupacaoLimiteCritico: 100 }, projetoAtivoId: null };
  },
  normalizarEstado() {
    // Compatibilidade com estados guardados antes da introdução de Equipas / Registos de horas.
    if (!this.state.departamentos) this.state.departamentos = [];
    this.state.departamentos.forEach(d => { if (d.diretorId === undefined) d.diretorId = null; });
    if (!this.state.equipas) this.state.equipas = [];
    this.state.equipas.forEach(eq => {
      delete eq.unidade; // sinónimo de "nome" — deixou de ser um campo à parte
      delete eq.teamLeader; // substituído por "liderId" (referência a recursos, não texto livre)
      delete eq.departamento; // substituído por "departamentoId" (referência a departamentos)
      delete eq.diretor; // idem — o diretor passa a ser do departamento, não da equipa
      if (eq.liderId === undefined) eq.liderId = null;
      if (eq.departamentoId === undefined) eq.departamentoId = null;
    });
    this.state.recursos.forEach(r => { if (r.equipaId === undefined) r.equipaId = null; if (r.email === undefined) r.email = ''; if (r.pilotoLembretes === undefined) r.pilotoLembretes = false; if (r.ativo === undefined) r.ativo = true; if (r.dataSaida === undefined) r.dataSaida = null; if (r.crmAcesso === undefined) r.crmAcesso = false; if (r.crmSoVer === undefined) r.crmSoVer = false; });
    if (!this.state.registos) this.state.registos = [];
    this.state.registos.forEach(r => {
      if (r.tipoTrabalhoId === undefined) r.tipoTrabalhoId = null;
      if (r.crmContaId === undefined) r.crmContaId = null;
      if (r.crmOportunidadeId === undefined) r.crmOportunidadeId = null;
      if (r.oportunidadeTexto === undefined) r.oportunidadeTexto = '';
      if (r.horaInicio === undefined) r.horaInicio = '';
      if (r.horaFim === undefined) r.horaFim = '';
    });
    if (!this.state.ausencias) this.state.ausencias = [];
    // Compatibilidade com ausências guardadas antes da aprovação — já contavam como
    // indisponibilidade sem pedido nenhum, por isso entram diretamente como "aprovada".
    this.state.ausencias.forEach(a => {
      if (a.estado === undefined) a.estado = 'aprovada';
      if (a.criadoPor === undefined) a.criadoPor = null;
      if (a.decididoPor === undefined) a.decididoPor = null;
      if (a.decididoEm === undefined) a.decididoEm = null;
      if (a.motivoRejeicao === undefined) a.motivoRejeicao = '';
    });
    if (!this.state.tiposTrabalho) this.state.tiposTrabalho = [];
    this.state.tiposTrabalho.forEach(tt => { if (tt.criaAusencia === undefined) tt.criaAusencia = false; if (tt.comercial === undefined) tt.comercial = false; if (tt.notasObrigatorias === undefined) tt.notasObrigatorias = false; if (tt.orcprevAtividade === undefined) tt.orcprevAtividade = ''; });
    if (!this.state.utilizadores) this.state.utilizadores = [];
    if (!this.state.reservasViatura) this.state.reservasViatura = [];
    if (!this.state.historicoEquipas) this.state.historicoEquipas = [];
    if (!this.state.configuracoes) this.state.configuracoes = {};
    const cfg = this.state.configuracoes;
    if (cfg.emailViaturas1 === undefined) cfg.emailViaturas1 = '';
    if (cfg.emailViaturas2 === undefined) cfg.emailViaturas2 = '';
    if (cfg.emailRH === undefined) cfg.emailRH = '';
    if (cfg.lembreteHorasAtivo === undefined) cfg.lembreteHorasAtivo = false;
    if (cfg.lembreteAgendaAtivo === undefined) cfg.lembreteAgendaAtivo = false;
    if (cfg.lembretesPilotoAtivo === undefined) cfg.lembretesPilotoAtivo = false;
    if (cfg.lembreteHorasHora === undefined) cfg.lembreteHorasHora = '08:00';
    if (cfg.lembreteAgendaHora === undefined) cfg.lembreteAgendaHora = '07:30';
    if (cfg.ocupacaoLimiteBaixo === undefined) cfg.ocupacaoLimiteBaixo = 60;
    if (cfg.ocupacaoLimiteAlto === undefined) cfg.ocupacaoLimiteAlto = 80;
    if (cfg.ocupacaoLimiteCritico === undefined) cfg.ocupacaoLimiteCritico = 100;
    this.migrarIdsParaUuid();
    // Compatibilidade com projetos guardados antes da introdução do Gestor de Projeto.
    Object.values(this.state.projetos).forEach(p => {
      if (p.gestorId === undefined) p.gestorId = null;
      PessoasLogica.definirGestores(p, PessoasLogica.gestoresDoProjeto(p));
      if (p.equipaId === undefined) p.equipaId = null;
      if (p.tipoReferencia !== 'interno') p.tipoReferencia = 'giaf';
      if (p.tipoProjeto === undefined) p.tipoProjeto = '';
      if (p.semFaturacao === undefined) p.semFaturacao = false;
      if (p.propostaLink === undefined) p.propostaLink = '';
      if (p.ativo === undefined) p.ativo = true;
      if (p.orcprevRef === undefined) p.orcprevRef = '';
      delete p.consultorIds; // versão manual descontinuada — consultor deriva-se das tarefas
      if (!p.pontosSituacao) p.pontosSituacao = [];
      if (!p.proximosPassos) p.proximosPassos = [];
    });
    // Compatibilidade com projetos guardados antes da introdução da Faturação.
    Object.values(this.state.projetos).forEach(p => {
      if (!p.faturas) p.faturas = [];
      // Migração %→horas: até agora a alocação de um recurso numa tarefa era só uma percentagem,
      // aplicada a todos os dias úteis da duração. Agora é em horas totais, independentes da
      // duração — convertida aqui uma única vez (à entrada), usando a duração da tarefa neste
      // momento; a partir daqui as horas ficam fixas mesmo que a tarefa seja esticada/encolhida.
      p.tarefas.forEach(t => {
        if (t.alocacoesPct) {
          if (!t.alocacoesHoras) t.alocacoesHoras = {};
          Object.keys(t.alocacoesPct).forEach(rid => {
            if (t.alocacoesHoras[rid] === undefined) {
              t.alocacoesHoras[rid] = this.diasUteisTarefa(t) * Capacidade.HORAS_DIA * (t.alocacoesPct[rid] / 100);
            }
          });
          delete t.alocacoesPct;
        } else if (!t.alocacoesHoras) {
          t.alocacoesHoras = {};
        }
      });
    });
  },
  UUID_REGEX: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  ehUuid(s) { return typeof s === 'string' && this.UUID_REGEX.test(s); },
  // Compatibilidade com estados guardados antes da mudança de IDs numéricos/contadores para UUID
  // (necessária para ligar a app a uma base de dados partilhada). Corre uma única vez por
  // carregamento: qualquer ID que ainda não seja UUID é substituído por um novo, e todas as
  // referências cruzadas a esse ID (equipaId, recursoId, parentId, predecessoras, recursoIds,
  // chaves de alocacoesHoras) são reescritas a partir de um mapa id-antigo → uuid-novo. Registos,
  // feriados e faturas não são referenciados por outra entidade pelo próprio ID, por isso só
  // precisam de um ID novo, sem remapeamento.
  migrarIdsParaUuid() {
    const mapaEquipas = new Map();
    this.state.equipas.forEach(eq => {
      const idAntigo = eq.id;
      if (!this.ehUuid(idAntigo)) {
        const novo = crypto.randomUUID();
        mapaEquipas.set(idAntigo, novo);
        eq.id = novo;
      }
    });
    const mapaRecursos = new Map();
    this.state.recursos.forEach(r => {
      const idAntigo = r.id;
      if (!this.ehUuid(idAntigo)) {
        const novo = crypto.randomUUID();
        mapaRecursos.set(idAntigo, novo);
        r.id = novo;
      }
      if (mapaEquipas.has(r.equipaId)) r.equipaId = mapaEquipas.get(r.equipaId);
    });
    this.state.feriados.forEach(f => { if (!this.ehUuid(f.id)) f.id = crypto.randomUUID(); });
    this.state.ausencias.forEach(a => {
      if (!this.ehUuid(a.id)) a.id = crypto.randomUUID();
      if (mapaRecursos.has(a.recursoId)) a.recursoId = mapaRecursos.get(a.recursoId);
    });
    this.state.registos.forEach(rg => { if (!this.ehUuid(rg.id)) rg.id = crypto.randomUUID(); });

    Object.values(this.state.projetos).forEach(p => {
      if (!this.ehUuid(p.id)) {
        const novoId = crypto.randomUUID();
        if (this.state.projetoAtivoId === p.id) this.state.projetoAtivoId = novoId;
        delete this.state.projetos[p.id];
        p.id = novoId;
        this.state.projetos[novoId] = p;
      }
      const mapaTarefas = new Map();
      p.tarefas.forEach(t => {
        if (!this.ehUuid(t.id)) { mapaTarefas.set(t.id, crypto.randomUUID()); }
      });
      p.tarefas.forEach(t => {
        if (mapaTarefas.has(t.id)) t.id = mapaTarefas.get(t.id);
        if (t.parentId !== null && mapaTarefas.has(t.parentId)) t.parentId = mapaTarefas.get(t.parentId);
        t.predecessores.forEach(pr => { if (mapaTarefas.has(pr.id)) pr.id = mapaTarefas.get(pr.id); });
        if (t.recursoIds) t.recursoIds = t.recursoIds.map(rid => mapaRecursos.has(rid) ? mapaRecursos.get(rid) : rid);
        if (t.alocacoesHoras) {
          // Chaves de objeto são sempre strings, mas o mapa foi construído com os IDs antigos no
          // seu tipo original (number) — por isso a procura tem de converter a chave de volta.
          const novo = {};
          Object.keys(t.alocacoesHoras).forEach(rid => {
            const chaveNova = mapaRecursos.get(Number(rid));
            novo[chaveNova !== undefined ? chaveNova : rid] = t.alocacoesHoras[rid];
          });
          t.alocacoesHoras = novo;
        }
      });
      (p.faturas || []).forEach(f => { if (!this.ehUuid(f.id)) f.id = crypto.randomUUID(); });
      delete p.seq;
      delete p.seqFatura;
    });
  },
  projetoAtivo() {
    return this.state.projetos[this.state.projetoAtivoId];
  },

  // ---------- Permissões ----------
  // Aplicadas só na interface (esconder/desativar), não em RLS — decisão explícita, ver plano
  // "Perfis e Permissões". Um utilizador autenticado continua tecnicamente capaz de ler/escrever
  // tudo via chamadas diretas ao Supabase; isto só governa o que a app mostra/permite.
  perfilAtual() {
    return this.state.utilizadores.find(u => u.id === this.usuarioAtualId) || null;
  },
  souAdmin() {
    return this.perfilAtual()?.papel === 'admin';
  },
  // gestorId guarda um id de "recursos" (mesma convenção de recursoIds nas tarefas) — compara-se
  // contra o recurso ligado ao meu próprio login, não contra o id da conta.
  souGestorDe(projetoId) {
    const p = this.state.projetos[projetoId];
    return !!p && this.ehGestorDoProjeto(p, this.perfilAtual()?.recursoId);
  },
  // Um projeto pode ter vários gestores, todos com os mesmos poderes (regras em PessoasLogica):
  // "gestorId" é o principal (o primeiro) e "gestorIds" a lista completa.
  gestoresDoProjeto(p) { return PessoasLogica.gestoresDoProjeto(p); },
  ehGestorDoProjeto(p, recursoId) { return PessoasLogica.ehGestorDoProjeto(p, recursoId); },
  // Opções dos filtros "Gestor": só quem tem pelo menos um destes projetos atribuído para gerir (ter conta não faz de ninguém
  // gestor). Para ATRIBUIR um gestor a um projeto continuam a poder escolher-se todas as pessoas.
  opcoesFiltroGestor(rotuloTodos, projetos) {
    const ids = new Set(projetos.flatMap(p => this.gestoresDoProjeto(p)));
    return `<option value="">${escapeHtml(rotuloTodos)}</option>` +
      this.state.recursos.filter(r => ids.has(r.id)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'))
        .map(r => `<option value="${escapeAttr(r.id)}">${escapeHtml(r.nome)}</option>`).join('');
  },
  nomesGestoresProjeto(p, vazio) {
    const ids = this.gestoresDoProjeto(p);
    return ids.length ? ids.map(id => this.nomeUtilizador(id)).join(', ') : (vazio === undefined ? '—' : vazio);
  },
  // Não há lista manual de consultores do projeto — é consultor quem já tem, em qualquer tarefa
  // deste projeto, o recurso ligado ao seu próprio login (perfilAtual().recursoId). Atribuir
  // alguém a uma tarefa (no Gantt) já o torna consultor automaticamente; tirá-lo de todas as
  // tarefas remove-o também automaticamente — sem passo manual à parte para manter sincronizado.
  souConsultorDe(projetoId) {
    const p = this.state.projetos[projetoId];
    const meuRecursoId = this.perfilAtual()?.recursoId;
    if (!p || !meuRecursoId) return false;
    return p.tarefas.some(t => (t.recursoIds || []).includes(meuRecursoId));
  },
  // Um Diretor de Departamento conta como "envolvido" em qualquer projeto do seu departamento — dá-
  // lhe visibilidade plena (Projetos, Portefólio, incl. valores €) e não só o Gantt em leitura que
  // um Team Leader normal tem (ver possoVerProjeto, canal à parte). souDiretorDoDepartamentoDoProjeto
  // não olha para p.ativo — um projeto suspenso continua "meu" para efeitos de visibilidade, tal
  // como já acontece com souGestorDe (só possoEditarProjeto é que bloqueia a edição nesse caso).
  estouEnvolvidoEm(projetoId) {
    return this.souAdmin() || this.souGestorDe(projetoId) || this.souConsultorDe(projetoId) || this.souDiretorDoDepartamentoDoProjeto(projetoId);
  },
  // "diretorId" (departamentos) referencia um recurso, mesma convenção de gestorId/liderId.
  souDiretorDe(departamentoId) {
    if (!departamentoId) return false;
    const dep = this.state.departamentos.find(x => x.id === departamentoId);
    const meuRecursoId = this.perfilAtual()?.recursoId;
    return !!dep && !!meuRecursoId && dep.diretorId === meuRecursoId;
  },
  souDiretorDeAlgumDepartamento() {
    return this.state.departamentos.some(d => this.souDiretorDe(d.id));
  },
  // "liderId" (equipas) referencia um recurso, mesma convenção de gestorId em projetos — comparado
  // sempre contra o recurso ligado ao meu próprio login. Um Diretor de Departamento conta TAMBÉM
  // como líder de todas as equipas desse departamento — é o que dá, através de exatamente o mesmo
  // mecanismo já construído para Team Leader (recursosDaMinhaLideranca e tudo o que dele depende:
  // Registo de Horas, Viaturas, Capacidade/Alocações, widgets do Dashboard), visibilidade total
  // sobre o departamento inteiro sem duplicar nenhuma lógica.
  souLiderDe(equipaId) {
    if (!equipaId) return false;
    const eq = this.state.equipas.find(x => x.id === equipaId);
    if (!eq) return false;
    const meuRecursoId = this.perfilAtual()?.recursoId;
    if (!meuRecursoId) return false;
    if (eq.liderId === meuRecursoId) return true;
    return this.souDiretorDe(eq.departamentoId);
  },
  souLiderDeAlgumaEquipa() {
    return this.state.equipas.some(eq => this.souLiderDe(eq.id));
  },
  // Recursos cuja equipa eu lidero — usado para ver (não editar tarefas/projetos, só Registo de
  // Horas e Viaturas) os registos/pedidos de toda a minha equipa, em QUALQUER projeto — ao
  // contrário de um Gestor de Projeto, que só vê a sua equipa dentro dos projetos que gere (ver
  // recursosPermitidosRegisto e possoVerRegisto/possoVerReservaViatura).
  recursosDaMinhaLideranca() {
    const idsEquipasLideradas = new Set(this.state.equipas.filter(eq => this.souLiderDe(eq.id)).map(eq => eq.id));
    if (!idsEquipasLideradas.size) return [];
    return this.state.recursos.filter(r => idsEquipasLideradas.has(r.equipaId));
  },
  // Recursos cujo departamento eu dirijo — ao contrário de recursosDaMinhaLideranca (que também
  // inclui as equipas onde sou só Team Leader, sem ser Diretor do departamento), este conjunto só
  // existe para decidir EDIÇÃO de projeto (possoEditarProjeto): um Diretor de Departamento tem
  // permissões completas sobre qualquer projeto com gente do seu departamento, mas um Team Leader
  // (sem ser também Diretor) nunca — "não pode editar projetos só por ter elementos alocados".
  recursosDoMeuDepartamento() {
    const idsDep = new Set(this.state.departamentos.filter(d => this.souDiretorDe(d.id)).map(d => d.id));
    if (!idsDep.size) return [];
    const idsEquipas = new Set(this.state.equipas.filter(eq => idsDep.has(eq.departamentoId)).map(eq => eq.id));
    return this.state.recursos.filter(r => idsEquipas.has(r.equipaId));
  },
  // Tem este projeto alguém do MEU departamento (só conta se eu for mesmo Diretor de algum) numa
  // tarefa? Usado por estouEnvolvidoEm (visibilidade plena — Projetos/Portefólio, incl. valores) e
  // por possoEditarProjeto (edição plena) — as duas únicas coisas que um Diretor ganha e um Team
  // Leader normal não, precisamente porque este canal só olha para recursosDoMeuDepartamento, não
  // para recursosDaMinhaLideranca (que inclui equipas onde só sou Team Leader).
  souDiretorDoDepartamentoDoProjeto(projetoId) {
    const p = this.state.projetos[projetoId];
    if (!p) return false;
    const idsDoMeuDepartamento = new Set(this.recursosDoMeuDepartamento().map(r => r.id));
    if (!idsDoMeuDepartamento.size) return false;
    return p.tarefas.some(t => (t.recursoIds || []).some(rid => idsDoMeuDepartamento.has(rid)));
  },
  // Um projeto suspenso/fechado (ativo === false — ver botão "Ativo"/"Suspenso" na tabela de
  // Projetos e no Gantt) fica congelado para toda a gente EXCETO o Administrador: nem o próprio
  // Gestor (nem um Diretor de Departamento) consegue voltar a editar tarefas/faturas/next steps
  // enquanto estiver assim — é exatamente esse o ponto de suspender, e é por isso que só o
  // Administrador pode ativar/desativar (ver atualizarCampoProjeto). Reativar devolve o acesso
  // normal, sem mais nada a fazer.
  possoEditarProjeto(projetoId) {
    const p = this.state.projetos[projetoId];
    if (p && p.ativo === false) return this.souAdmin();
    return this.souAdmin() || this.souGestorDe(projetoId) || this.souDiretorDoDepartamentoDoProjeto(projetoId);
  },
  possoEliminarProjeto(projetoId) {
    return this.souAdmin();
  },
  // Único ponto de entrada para suspender/reativar (ver checkbox "Ativo" na tabela de Projetos e no
  // Gantt) — sempre Administrador, mesmo que quem estiver a ver seja o Gestor desse projeto (que,
  // já suspenso, nem sequer teria a caixa disponível — ver possoEditarProjeto). Confirma antes de
  // suspender (efeito amplo, silencioso à primeira vista); reativar não precisa de confirmação.
  atualizarProjetoAtivo(projetoId, ativo) {
    if (!this.souAdmin()) return;
    const p = this.state.projetos[projetoId];
    if (!p) return;
    if (!ativo && !confirm(`Suspender "${p.nome}"? Ninguém (nem o Gestor) vai conseguir editar tarefas, faturas ou next steps, nem registar horas neste projeto enquanto estiver suspenso, e as suas tarefas deixam de contar na Capacidade/Alocações de quem lá está. Só tu, como Administrador, poderás reativá-lo depois.`)) {
      this.renderTabelaProjetos();
      this.renderInfoProjeto();
      return;
    }
    p.ativo = ativo;
    this.persist();
    this.renderTudo();
  },
  // ---------- Estado e conclusão do projeto ----------
  // Único ponto por onde o estado muda. Concluir exige a data REAL de conclusão (não o fim previsto), indicada por quem gere o
  // projeto: a partir desse mês, o valor vendido que as horas não cobriram conta como reconhecido. Sair de "Concluído" apaga-a.
  mudarEstadoProjeto(projetoId, estado) {
    const p = this.state.projetos[projetoId];
    if (!p || !this.possoEditarProjeto(p.id)) return;
    const redesenhar = () => {
      this.renderTabelaProjetos();
      if (p.id === this.state.projetoAtivoId) { this.renderInfoProjeto(); this.renderProjetoSelect(); }
    };
    // O estado só muda ao confirmar a data: até lá o campo continua a mostrar o anterior (fechar a janela = desistir).
    if (estado === 'Concluído' && Sync.temDataConclusao !== false) { redesenhar(); this.abrirModalConclusao(p.id); return; }
    if (p.estado === 'Concluído' && estado !== 'Concluído' && p.dataConclusao &&
      !confirm(`Reabrir "${p.nome}"? A data de conclusão (${this.dataPt(p.dataConclusao)}) é apagada e o valor reconhecido volta a seguir as horas registadas.`)) {
      redesenhar();
      return;
    }
    p.estado = estado;
    if (estado !== 'Concluído') p.dataConclusao = '';
    this.persist();
    redesenhar();
  },
  dataPt(iso) { return iso ? iso.split('-').reverse().join('/') : ''; },
  horasRegistadasProjeto(p) {
    return this.state.registos.filter(r => this.registoPertenceAoProjeto(r, p)).reduce((s, r) => s + (parseFloat(r.horas) || 0), 0);
  },
  // Projetos dados por concluídos sem a data real e com valor que as horas não cobriram: esse valor fica por reconhecer até a data
  // ser indicada. [{ p, falta }], o maior primeiro.
  concluidosSemData() {
    return Object.values(this.state.projetos)
      .filter(p => p.estado === 'Concluído' && !p.dataConclusao)
      .map(p => ({ p, falta: AnaliseFinanceira.porReconhecerPelasHoras(p.valorVendido, p.horasVendidas, this.horasRegistadasProjeto(p)) }))
      .filter(x => x.falta > 0.5)
      .sort((a, b) => b.falta - a.falta);
  },
  // Concluir o projeto (ou indicar/corrigir a data de um já concluído).
  abrirModalConclusao(projetoId) {
    const p = this.state.projetos[projetoId];
    if (!p || !this.possoEditarProjeto(p.id)) return;
    if (Sync.temDataConclusao === false) { this.toast('Para guardar a data de conclusão, corre primeiro supabase/projeto_conclusao.sql no Supabase.'); return; }
    const hoje = DateUtil.todayISO(), jaConcluido = p.estado === 'Concluído';
    const falta = AnaliseFinanceira.porReconhecerPelasHoras(p.valorVendido, p.horasVendidas, this.horasRegistadasProjeto(p));
    this.abrirModal(`${jaConcluido ? 'Data de conclusão' : 'Concluir projeto'} — ${p.nome}`, `
      <label><span class="rotulo-campo"><span class="obrig">*</span> Data real de conclusão</span>
        <input type="date" id="concData" max="${hoje}" value="${escapeAttr(jaConcluido ? p.dataConclusao || '' : '')}"></label>
      <p class="hint">O dia em que o projeto terminou de facto${p.dataFim ? ` (o fim previsto era ${this.dataPt(p.dataFim)})` : ''}.</p>
      ${falta > 0.5 ? `<p class="hint">As horas registadas não cobrem <b>${Math.round(falta).toLocaleString('pt-PT')} €</b> do valor vendido: passam a contar como reconhecidos no mês desta data.</p>` : ''}
      <div class="crm-acoes-form barra-guardar">
        <span id="concMsg" class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        <button type="button" class="btn btn-primary" id="concGuardar"${jaConcluido ? ' data-guardar' : ''}>${jaConcluido ? 'Guardar data' : 'Concluir projeto'}</button>
        <button type="button" class="btn" id="concCancelar">Cancelar</button>
      </div>`);
    const m = this.els.modalCorpo;
    m.querySelector('#concCancelar').addEventListener('click', () => this.fecharModal());
    m.querySelector('#concGuardar').addEventListener('click', () => {
      const data = m.querySelector('#concData').value;
      const erro = AnaliseFinanceira.erroDataConclusao(data, DateUtil.todayISO());
      if (erro) { m.querySelector('#concMsg').textContent = erro; return; }
      // Os dados podem ter sido atualizados com a janela aberta.
      const atual = this.state.projetos[projetoId];
      if (!atual || !this.possoEditarProjeto(projetoId)) { this.fecharModal(); return; }
      if (atual.dataInicio && data < atual.dataInicio && !confirm(`A data de conclusão é anterior ao início do projeto (${this.dataPt(atual.dataInicio)}). Confirmas?`)) return;
      atual.estado = 'Concluído';
      atual.dataConclusao = data;
      this.persist();
      this.fecharModal();
      this.renderTudo();
      this.toast(`"${atual.nome}" concluído em ${this.dataPt(data)}.`);
    });
  },
  // Nome histórico ("sou gestor de algum projeto") — na prática já significa "tenho poderes de
  // gestão de projeto nalgum lado", por isso um Diretor de Departamento conta também (tem
  // possoEditarProjeto pleno em qualquer projeto do seu departamento — ver
  // souDiretorDoDepartamentoDoProjeto). É esta função que decide a visibilidade de Faturação,
  // Acompanhamento, Capacidade e Alocações.
  souGestorDeAlgumProjeto() {
    return this.souAdmin() || this.souDiretorDeAlgumDepartamento() || Object.keys(this.state.projetos).some(id => this.souGestorDe(id));
  },
  // Só para decidir o projeto/filtros por OMISSÃO ao entrar na app — nunca para permissões (ver
  // estouEnvolvidoEm para isso). Um Administrador "está envolvido" em tudo por definição, o que
  // nunca ajuda a escolher um projeto por omissão sensato para ele — aqui, um Administrador só
  // conta como diretamente envolvido se for mesmo Gestor ou Consultor desse projeto específico,
  // tal como qualquer outra pessoa. Devolve sempre uma lista (nunca sozinho) porque quem chama
  // decide o que fazer quando está vazia (ex.: cair para meusProjetosEnvolvidos()).
  estouDiretamenteEnvolvidoEm(projetoId) {
    return this.souGestorDe(projetoId) || this.souConsultorDe(projetoId);
  },
  meusProjetosDiretamente() {
    return Object.values(this.state.projetos).filter(p => this.estouDiretamenteEnvolvidoEm(p.id));
  },
  // Departamento/equipa de um recurso — para agrupar e filtrar os calendários de equipa por
  // departamento → equipa → pessoa.
  orgDoRecurso(r) {
    const eq = r ? this.state.equipas.find(x => x.id === r.equipaId) : null;
    const dep = eq ? this.state.departamentos.find(d => d.id === eq.departamentoId) : null;
    return { equipaId: eq ? eq.id : '', equipaNome: eq ? eq.nome : 'Sem equipa', deptId: dep ? dep.id : '', deptNome: dep ? dep.nome : 'Sem departamento' };
  },
  // Preenche os selects Departamento/Equipa a partir dos recursos possíveis (a equipa só oferece as
  // do departamento escolhido), repõe '' se o valor guardado deixou de existir, e devolve os
  // recursos que passam nos dois filtros. Mexer no Departamento limpa Equipa e Pessoa, e mexer na
  // Equipa limpa a Pessoa (ver reagirMudancaFiltroOrg).
  aplicarFiltroOrg(selDept, selEquipa, recursos, f) {
    if (!selDept || !selEquipa) return recursos;
    const orgs = recursos.map(r => ({ r, o: this.orgDoRecurso(r) }));
    const depts = new Map();
    orgs.forEach(({ o }) => depts.set(o.deptId || '__sem__', o.deptNome));
    const listaDept = [...depts.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt'));
    selDept.innerHTML = '<option value="">Todos</option>' + listaDept.map(([id, nome]) => `<option value="${escapeAttr(id)}">${escapeHtml(nome)}</option>`).join('');
    selDept.value = depts.has(f.dept) ? f.dept : '';
    const equipas = new Map();
    orgs.filter(({ o }) => !selDept.value || (o.deptId || '__sem__') === selDept.value).forEach(({ o }) => equipas.set(o.equipaId, o.equipaNome));
    const listaEq = [...equipas.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt'));
    selEquipa.innerHTML = '<option value="">Todas</option>' + listaEq.map(([id, nome]) => `<option value="${escapeAttr(id)}">${escapeHtml(nome)}</option>`).join('');
    selEquipa.value = equipas.has(f.equipa) ? f.equipa : '';
    return orgs.filter(({ o }) => (!selDept.value || (o.deptId || '__sem__') === selDept.value) && (!selEquipa.value || o.equipaId === selEquipa.value)).map(({ r }) => r);
  },
  // Versão sem o nível de Departamento — só Equipa (lista plana de todas as equipas presentes nos
  // recursos possíveis). Usada onde escolher um departamento inteiro juntaria várias equipas de
  // uma vez, deixando um calendário mensal com gente a mais para se conseguir ler (ver Vista de
  // Equipa do Registo de Horas — filtrosCalendarioRegisto não tem "dept" de propósito).
  aplicarFiltroEquipaSimples(selEquipa, recursos, f) {
    if (!selEquipa) return recursos;
    const orgs = recursos.map(r => ({ r, o: this.orgDoRecurso(r) }));
    const equipas = new Map();
    orgs.forEach(({ o }) => equipas.set(o.equipaId, o.equipaNome));
    const lista = [...equipas.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt'));
    selEquipa.innerHTML = '<option value="">Todas</option>' + lista.map(([id, nome]) => `<option value="${escapeAttr(id)}">${escapeHtml(nome)}</option>`).join('');
    selEquipa.value = equipas.has(f.equipa) ? f.equipa : '';
    return orgs.filter(({ o }) => !selEquipa.value || o.equipaId === selEquipa.value).map(({ r }) => r);
  },
  // <option>s de pessoas agrupadas por departamento (<optgroup>), depois por nome.
  opcoesPessoasPorDepartamento(recursos, valorDe) {
    const grupos = new Map();
    recursos.forEach(r => { const o = this.orgDoRecurso(r); (grupos.get(o.deptNome) || grupos.set(o.deptNome, []).get(o.deptNome)).push(r); });
    return [...grupos.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt')).map(([dept, lista]) =>
      `<optgroup label="${escapeAttr(dept)}">${lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt')).map(r => `<option value="${escapeAttr(valorDe(r))}">${escapeHtml(r.nome)}</option>`).join('')}</optgroup>`).join('');
  },
  reagirMudancaFiltroOrg(anterior, nova) {
    if (nova.dept !== anterior.dept) { nova.equipa = ''; nova.pessoa = ''; }
    else if (nova.equipa !== anterior.equipa) nova.pessoa = '';
    return nova;
  },
  // Filtros por omissão de várias vistas (Gantt, Alocações, Registo de Horas, Calendário de
  // Registos, Capacidade) em função de quem está autenticado — mesmo o Administrador deve ver
  // primeiro o que lhe diz respeito (o seu próprio registo/equipa/projetos), não tudo misturado
  // logo à partida; muda-se à vontade depois, isto só decide o que aparece à primeira vista.
  // Chamado uma vez, ao autenticar (ver aoMudarSessao) — nunca mais depois, para não apagar uma
  // escolha feita a meio da sessão.
  aplicarFiltrosPorDefeito() {
    const meuRecurso = this.state.recursos.find(r => r.id === this.perfilAtual()?.recursoId);
    if (!meuRecurso) return;
    // Alocações abre na própria pessoa (com o departamento e a equipa dela, para alargar à equipa
    // basta pôr "Pessoa: Todas"); se a pessoa não estiver entre as que pode ver, o render deixa
    // "Todas" e fica a equipa. O Registo do Dia (Individual e de equipa) abre na equipa da pessoa
    // (não tem nível de departamento, ver filtrosCalendarioRegisto/filtroEquipaDia).
    const org = this.orgDoRecurso(meuRecurso);
    this.filtrosAlocacoes.dept = org.deptId;
    this.filtrosAlocacoes.equipa = org.equipaId;
    this.filtrosAlocacoes.pessoa = meuRecurso.id;
    this.filtrosCalendarioRegisto.equipa = org.equipaId;
    this.filtroEquipaDia = org.equipaId;
    this.filtrosRegisto.pessoa = meuRecurso.nome;
    this.diaRegistoPessoa = meuRecurso.nome;
    if (meuRecurso.equipaId) this.filtroEquipasCap = new Set([String(meuRecurso.equipaId)]);
    // Só faz sentido para o Administrador (é o único que vê este filtro — ver renderProjetoSelect)
    // e só se ele próprio gerir algum projeto; senão fica "Todos os gestores", como já era.
    if (this.souAdmin() && Object.values(this.state.projetos).some(p => this.ehGestorDoProjeto(p, meuRecurso.id))) {
      this.filtroGestorGantt = meuRecurso.id;
    }
  },
  // Resolve o projeto real a que um registo pertence — por "projetoId" (uuid, registos recentes)
  // ou, em registos anteriores a esse campo, por "projetoIdInterno" (mesmo padrão de fallback de
  // App.horasJaRegistadasTarefa). Devolve null se não corresponder a nenhum projeto carregado.
  projetoDoRegisto(r) {
    if (r.projetoId && this.state.projetos[r.projetoId]) return this.state.projetos[r.projetoId];
    return Object.values(this.state.projetos).find(p => p.idInterno === r.projetoIdInterno) || null;
  },
  // Este registo pertence a este projeto? Por "projetoId" (uuid, registos recentes) sempre que
  // existir — nunca muda, mesmo que o ID interno do projeto seja editado depois (é só um texto
  // livre, ver o campo na tabela de Projetos). Só cai para comparar "projetoIdInterno" em registos
  // anteriores a esse campo existir. Sem isto, mudar o ID interno de um projeto "perdia" todo o
  // histórico de horas reais desses registos mais antigos (Gantt, Portefólio, Reprevisão/EAC).
  // Uma tarefa pelo NOME, só se esse nome identificar uma única tarefa do projeto. Com nomes repetidos
  // (ex.: "Atividades de Preparação" em cada sessão) um registo só com o nome não diz a qual pertence:
  // atribuí-lo a todas contava as mesmas horas várias vezes, e a "primeira" era um palpite.
  tarefaUnicaPorNome(p, nome) {
    const n = String(nome || '').trim().toLowerCase();
    if (!p || !n) return null;
    const c = p.tarefas.filter(t => String(t.nome || '').trim().toLowerCase() === n);
    return c.length === 1 ? c[0] : null;
  },
  registoPertenceAoProjeto(r, p) {
    return r.projetoId ? r.projetoId === p.id : (!!p.idInterno && r.projetoIdInterno === p.idInterno);
  },
  // Tarefas de projeto com registo REAL neste dia, para este recurso — usado por
  // Capacidade.tarefasAtivasNoDia em dias já passados, em vez da janela planeada da tarefa no Gantt
  // (t.inicio/t.fim): um registo pode ter sido lançado num dia fora dessa janela — a tarefa "devia"
  // ter decorrido noutras datas, mas o trabalho aconteceu mesmo neste dia — e sem isto essas horas
  // reais desapareciam silenciosamente do calendário de Alocações e do resumo de Capacidade para
  // esse dia (ver bug reportado: um dia com 3 registos só mostrava o de uma tarefa). Agrupa por
  // tarefa, somando várias linhas do mesmo dia/tarefa (ver o mesmo padrão em horasJaRegistadasTarefa).
  tarefasComRegistoNoDia(iso, recursoId) {
    const recurso = this.state.recursos.find(r => r.id === recursoId);
    if (!recurso) return [];
    const porTarefa = new Map();
    this.state.registos.forEach(r => {
      if (r.pessoa !== recurso.nome || r.data !== iso) return;
      const horas = parseFloat(r.horas) || 0;
      if (horas <= 0) return;
      const projeto = this.projetoDoRegisto(r);
      if (!projeto) return;
      const tarefa = r.tarefaId ? this.tarefaPorId(projeto, r.tarefaId) : this.tarefaUnicaPorNome(projeto, r.tarefaNome);
      if (!tarefa || this.temFilhos(projeto, tarefa.id)) return;
      const chave = projeto.id + '|' + tarefa.id;
      if (!porTarefa.has(chave)) porTarefa.set(chave, { projeto, tarefa, horas: 0 });
      porTarefa.get(chave).horas += horas;
    });
    return [...porTarefa.values()];
  },
  // Quem pode editar/reatribuir ou apagar um registo já existente (tabela de Registos): o
  // Administrador (qualquer registo), ou o Gestor do projeto a que ESSE registo pertence — nunca
  // um Gestor de outro projeto, nem um Consultor comum (mesmo em registos seus). Um registo órfão
  // (projeto entretanto eliminado, ou nunca resolvido) só o Administrador consegue tocar.
  possoEditarRegisto(r) {
    if (this.souAdmin()) return true;
    // Registo sem projeto (Ausência justificada, Formação, etc. — ver Registo do Dia): quem podia
    // tê-lo criado para esta pessoa também o pode editar/apagar depois, sem precisar do
    // Administrador — ao contrário de um registo de projeto órfão (projeto entretanto eliminado,
    // "!r.projetoIdInterno" é falso nesse caso), que continua só para o Administrador.
    if (!r.projetoIdInterno) return this.recursosPermitidosRegisto().some(rec => rec.nome === r.pessoa);
    const p = this.projetoDoRegisto(r);
    return !!p && this.souGestorDe(p.id);
  },
  meusProjetosEnvolvidos() {
    return Object.values(this.state.projetos).filter(p => this.estouEnvolvidoEm(p.id));
  },
  // Mais largo que estouEnvolvidoEm: um Team Leader vê (só vê — nunca edita, ver
  // possoEditarProjeto, que NUNCA usa esta função) o Gantt de um projeto onde tenha alguém da sua
  // equipa alocado, mesmo não sendo gestor nem consultor desse projeto — é o que lhe dá contexto
  // para gerir a disponibilidade/afetação da sua gente ("pode consultar os projetos onde existam
  // membros da sua equipa envolvidos", sem ganhar edição só por isso). Não é usada em nenhum sítio
  // que mostre valores monetários (Projetos/Portefólio continuam em meusProjetosEnvolvidos) — só no
  // seletor do Gantt (ver renderProjetoSelect/projetosQuePossoVer).
  possoVerProjeto(projetoId) {
    if (this.estouEnvolvidoEm(projetoId)) return true;
    const p = this.state.projetos[projetoId];
    if (!p) return false;
    const idsLiderados = new Set(this.recursosDaMinhaLideranca().map(r => r.id));
    if (!idsLiderados.size) return false;
    return p.tarefas.some(t => (t.recursoIds || []).some(rid => idsLiderados.has(rid)));
  },
  projetosQuePossoVer() {
    return Object.values(this.state.projetos).filter(p => this.possoVerProjeto(p.id));
  },
  // Pessoas elegíveis como responsável de um next step deste projeto: os consultores (quem já tem
  // o recurso atribuído a alguma tarefa — mesma definição usada por souConsultorDe) MAIS o próprio
  // Gestor do projeto, mesmo que não tenha nenhuma tarefa atribuída a si — muitos next steps de
  // uma reunião de acompanhamento ficam mesmo para o Gestor tratar, não para um consultor.
  consultoresDoProjeto(p) {
    const ids = new Set();
    p.tarefas.forEach(t => (t.recursoIds || []).forEach(rid => ids.add(rid)));
    this.gestoresDoProjeto(p).forEach(id => ids.add(id));
    return this.state.recursos.filter(r => ids.has(r.id));
  },
  // Consultores "à minha responsabilidade": todos para o Administrador; para os outros, a UNIÃO de
  // dois canais independentes — as equipas que lidero (recursosDaMinhaLideranca, qualquer projeto)
  // e as pessoas dos projetos que giro (consultoresDoProjeto, só esses projetos). O mesmo âmbito
  // usado pelos vários cartões de equipa do Dashboard (ausências, registos incompletos, sobre-
  // alocação), pelo contador de notificações, e por Capacidade/Alocações.
  // Só a equipa que lidero (o departamento inteiro, se for Diretor — souLiderDe já trata disso) —
  // ao contrário de recursosDaMinhaEquipaGestao, NÃO soma os consultores dos projetos que giro como
  // Gestor de Projeto. Usado no cartão "Registos incompletos da equipa" do Dashboard: sem isto, um
  // Team Leader que também gerisse um projeto via outras equipas via essas pessoas aparecerem ali
  // também, dando a impressão errada de estar a ver "o departamento todo".
  // Um Administrador que TAMBÉM lidera uma equipa vê só essa equipa (é a própria pessoa a pedir
  // isto — sem esta condição, "sou admin" sobrepunha-se sempre a "lidero a DCS", devolvendo a
  // empresa toda). Um Administrador que não lidera equipa nenhuma continua a ver toda a gente, para
  // este cartão não ficar vazio e inútil para quem só administra, sem liderar ninguém.
  recursosDaMinhaEquipaLideranca() {
    const minhaEquipa = this.recursosDaMinhaLideranca();
    if (minhaEquipa.length) return minhaEquipa;
    return this.souAdmin() ? this.state.recursos : [];
  },
  recursosDaMinhaEquipaGestao() {
    if (this.souAdmin()) return this.state.recursos;
    const ids = new Set(this.recursosDaMinhaLideranca().map(r => r.id));
    this.meusProjetosDiretamente().filter(p => this.souGestorDe(p.id)).forEach(p => this.consultoresDoProjeto(p).forEach(r => ids.add(r.id)));
    return this.state.recursos.filter(r => ids.has(r.id));
  },
  // Um next step só pode ser criado por quem pode editar o projeto (admin ou o gestor desse
  // projeto). Editar um já existente: o Administrador pode sempre, mesmo depois de fechado (é quem
  // decide o que fica arrumado); o Gestor só o que ele próprio criou, e só enquanto não estiver
  // fechado (fica um registo histórico assim que o Administrador o fecha).
  podeEditarProximoPasso(p, pp) {
    if (this.souAdmin()) return true;
    if (pp.fechado) return false;
    return this.souGestorDe(p.id) && pp.criadoPor === this.perfilAtual()?.recursoId;
  },
  // Eliminar: o Administrador pode sempre (mesmo já fechado); o Gestor só o que criou e só
  // enquanto não estiver fechado.
  podeEliminarProximoPasso(p, pp) {
    if (this.souAdmin()) return true;
    return !pp.fechado && this.souGestorDe(p.id) && pp.criadoPor === this.perfilAtual()?.recursoId;
  },
  // Em atraso: tem data prevista, já passou, e ainda não está arrumado (nem concluído/abandonado,
  // nem fechado) — é precisamente o que vale a pena destacar antes da próxima reunião de
  // acompanhamento. Um next step concluído ou abandonado com data prevista no passado não é um
  // atraso, é só histórico.
  // Ainda por fazer: não está fechado, nem concluído/abandonado, nem tem data de execução real. Um next step
  // "concluído" pode ainda não estar "fechado" (o Administrador só o arruma numa reunião seguinte) — mas já não
  // é uma tarefa por fazer, por isso não pode aparecer em "Os meus Next Steps" nem contar como atrasado.
  proximoPassoPendente(pp) {
    return !pp.fechado && pp.estado !== 'concluido' && pp.estado !== 'abandonado' && !pp.dataReal;
  },
  proximoPassoAtrasado(pp) {
    return !!pp.dataPrevista && pp.dataPrevista < DateUtil.todayISO() && this.proximoPassoPendente(pp);
  },

  // UUID gerado no cliente — aceite tal e qual pelo Postgres como chave primária (a base de
  // dados só usa o valor por omissão quando nenhum é fornecido), por isso não há round-trip
  // necessário para saber o ID de algo mesmo antes de o gravar.
  novoIdProjeto() {
    return crypto.randomUUID();
  },
  novoProjetoBase(nome, gestorId) {
    const hoje = DateUtil.toISO(new Date());
    return {
      id: this.novoIdProjeto(),
      idInterno: '',
      nome: nome || 'Novo Projeto',
      cliente: '',
      contaId: null,
      descricao: '',
      dataInicio: hoje,
      dataFim: DateUtil.toISO(DateUtil.addDays(new Date(), 30)),
      horasVendidas: 0,
      valorVendido: 0,
      estado: 'Por iniciar',
      dataConclusao: '',
      ativo: true,
      gestorId: gestorId || null,
      gestorIds: gestorId ? [gestorId] : [],
      equipaId: null,
      tipoReferencia: 'giaf',
      tipoProjeto: '',
      semFaturacao: false,
      propostaLink: '',
      versao: new Date().toISOString(),
      tarefas: [],
      faturas: [],
      pontosSituacao: [],
      proximosPassos: []
    };
  },
  novoPontoSituacaoObj(feedback, criadoPor) {
    return { id: crypto.randomUUID(), data: DateUtil.todayISO(), feedback: feedback || '', criadoPor: criadoPor || null, criadoEm: new Date().toISOString() };
  },
  novoProximoPassoObj(descricao, tarefaId, pontoSituacaoId, responsavelId, criadoPor) {
    const agora = new Date().toISOString();
    return {
      id: crypto.randomUUID(), tarefaId: tarefaId || null, pontoSituacaoId: pontoSituacaoId || null,
      responsavelId: responsavelId || null, dataPrevista: null, dataReal: null,
      descricao: descricao || '', estado: 'aberto', notas: '', fechado: false, fechadoEm: null,
      criadoPor: criadoPor || null, criadoEm: agora, atualizadoEm: agora
    };
  },
  novoRecursoObj(nome, papel, precoCusto, precoVenda, equipaId, email) {
    return { id: crypto.randomUUID(), nome: nome || 'Recurso', email: email || '', papel: papel || '', equipaId: equipaId || null, precoCusto: precoCusto || 0, precoVenda: precoVenda || 0, pilotoLembretes: false };
  },
  novoFeriadoObj(data, descricao) {
    return { id: crypto.randomUUID(), data: data || DateUtil.todayISO(), descricao: descricao || '' };
  },
  novoEquipaObj(nome) {
    // Não há campo "Unidade" à parte — Área/Unidade e nome da equipa são sinónimos (DCS, ROB,
    // DPC... já SÃO as unidades/áreas). "departamentoId" e "liderId" ficam vazios de propósito —
    // uma unidade nova ainda não pertence a nenhum departamento nem tem líder óbvio; o
    // Administrador atribui os dois a seguir (ver renderTabelaEquipas).
    return { id: crypto.randomUUID(), nome: nome || 'Nova equipa', departamentoId: null, liderId: null };
  },
  novoDepartamentoObj(nome) {
    return { id: crypto.randomUUID(), nome: nome || 'Novo departamento', diretorId: null };
  },
  // "estado"/"criadoPor" ficam por preencher aqui de propósito — quem chama isto decide-os
  // (ver adicionarAusencia/abrirModalBlocoDia), consoante for a própria pessoa a pedir ou não.
  novoAusenciaObj(recursoId, dataInicio, dataFim, tipo, notas) {
    return {
      id: crypto.randomUUID(), recursoId: recursoId || null, dataInicio: dataInicio || DateUtil.todayISO(), dataFim: dataFim || DateUtil.todayISO(), tipo: tipo || 'Férias', notas: notas || '',
      estado: 'aprovada', criadoPor: null, decididoPor: null, decididoEm: null, motivoRejeicao: ''
    };
  },
  novaTarefaObj(p, nome, parentId, inicio, fim, recursoIds, progresso) {
    return {
      id: crypto.randomUUID(),
      nome: nome || 'Nova tarefa',
      parentId: parentId || null,
      inicio: inicio || DateUtil.toISO(new Date()),
      fim: fim || inicio || DateUtil.toISO(new Date()),
      progresso: progresso || 0,
      recursoIds: recursoIds || [],
      alocacoesHoras: {},
      predecessores: [],
      modoData: null,
      progAuto: false,
      negrito: false,
      italico: false,
      cor: null
    };
  },
  // Dá um UUID novo a cada tarefa de uma lista, reescrevendo parentId/predecessores para
  // continuarem a apontar umas para as outras (recursoIds/alocacoesHoras não mudam, porque
  // continuam a referir-se aos MESMOS recursos, não a outras tarefas). Usado sempre que um
  // conjunto de tarefas muda de "dono" sem deixar de ser, estruturalmente, a mesma árvore —
  // hoje só ao duplicar um projeto (não existe importação de ficheiro nesta app).
  remaparIdsTarefas(tarefas) {
    const mapa = new Map();
    tarefas.forEach(t => mapa.set(t.id, crypto.randomUUID()));
    tarefas.forEach(t => {
      t.id = mapa.get(t.id);
      if (t.parentId !== null && mapa.has(t.parentId)) t.parentId = mapa.get(t.parentId);
      t.predecessores.forEach(pr => { if (mapa.has(pr.id)) pr.id = mapa.get(pr.id); });
    });
    return tarefas;
  },
  novaFaturaObj() {
    return {
      id: crypto.randomUUID(),
      dataPrevista: DateUtil.todayISO(),
      tipo: 'percentagem',
      percentagem: 0,
      valor: 0,
      emitida: false,
      dataEmissao: '',
      emitidoPor: '',
      numeroRegisto: ''
    };
  },
  // Percentagem converte-se sempre a partir do valor vendido do projeto; "valor" é um montante fixo.
  valorFatura(f, projeto) {
    // Fatura "por rubricas" do orçamento validado: soma das linhas (% de cada rubrica, ou valor fixo).
    if (f.tipo === 'rubricas') return OrcLogica.valorRubricas(f.rubricas, projeto && projeto.orcamentoBase ? projeto.orcamentoBase.rubricas : []);
    if (f.tipo === 'percentagem') return (parseFloat(f.percentagem) || 0) / 100 * (projeto.valorVendido || 0);
    return parseFloat(f.valor) || 0;
  },
  totalFaturadoProjeto(projeto) {
    return (projeto.faturas || []).reduce((s, f) => s + this.valorFatura(f, projeto), 0);
  },
  projetoSobreFaturado(projeto) {
    return (projeto.valorVendido || 0) > 0 && this.totalFaturadoProjeto(projeto) > projeto.valorVendido + 0.005;
  },

  // ---------- Projetos: CRUD ----------
  // Só o Administrador cria projetos (é ele que atribui logo o Gestor de Projeto) — o botão que
  // chama isto já fica escondido para os restantes papéis, mas confirma-se aqui também.
  // "opts" (usado pelo CRM ao ganhar uma oportunidade): pré-preenche o ecrã com nome, cliente, valor,
  // horas, referência GIAF e gestor, e chama opts.onCriado(projeto) depois de criado.
  criarProjeto(opts) {
    opts = opts || {};
    if (!this.souAdmin()) return;
    const opcoesGestor = this.opcoesGestorProjeto('Sem gestor atribuído', null);
    const html = `
      <label>Nome do projeto
        <input type="text" id="novoProjNome" placeholder="Nome do projeto">
      </label>
      <label>Gestor de Projeto
        <select id="novoProjGestor">${opcoesGestor}</select>
      </label>
      ${Sync.temContaId !== false ? `<label><span class="rotulo-campo"><span class="obrig">*</span> Cliente <span class="nota">(conta do CRM; projetos internos: CITEVE)</span></span>
        <select id="novoProjConta"><option value="">A carregar as contas…</option></select>
      </label>
      <p class="hint" style="margin:0;">Se o cliente ainda não existir, cria primeiro a conta em Comercial → Contas.</p>` : ''}
      <div class="row-2" style="align-items:end;">
        <label>Tipo de referência
          <select id="novoProjTipoRef"><option value="giaf">GIAF (faturação)</option><option value="interno">Interno (sem GIAF)</option></select>
        </label>
        <label id="novoProjRefWrap"><span class="rotulo-campo">Referência GIAF <span class="nota">(AAAA/NNN)</span></span>
          <input type="text" id="novoProjRef" placeholder="ex.: 2026/384" autocomplete="off" spellcheck="false">
        </label>
      </div>
      <p id="novoProjRefInfo" class="hint" style="margin:0;"></p>
      ${opts.previsao ? `<label class="zoom-label" style="flex-direction:row;align-items:flex-start;gap:8px;margin-top:8px;"><input type="checkbox" id="novoProjCopiarPrevisao" checked style="margin-top:3px;">
        <span>Copiar a previsão da oportunidade: início ${escapeHtml(opts.previsao.inicioMes)}, ${opts.previsao.duracao} mês(es)${opts.previsao.equipaId ? ', a área' : ''}${opts.previsao.plano.length ? ` e ${opts.previsao.plano.length} fatura(s) do plano` : ''}${opts.previsao.definido ? '' : ' <span class="hint">(parte com valores por defeito do tipo)</span>'}.</span></label>` : ''}
      <div class="barra-guardar sem-estado"><button class="btn btn-primary" id="btnConfirmarNovoProjeto" data-guardar>Criar Projeto</button></div>`;
    this.abrirModal('Novo Projeto', html);
    const inpNome = this.els.modalCorpo.querySelector('#novoProjNome');
    const selGestor = this.els.modalCorpo.querySelector('#novoProjGestor');
    const selTipoRef = this.els.modalCorpo.querySelector('#novoProjTipoRef');
    const inpRef = this.els.modalCorpo.querySelector('#novoProjRef');
    const infoRef = this.els.modalCorpo.querySelector('#novoProjRefInfo');
    const atualizarRef = () => {
      const interno = selTipoRef.value === 'interno';
      this.els.modalCorpo.querySelector('#novoProjRefWrap').style.display = interno ? 'none' : '';
      infoRef.textContent = interno ? `Referência gerada automaticamente: ${this.proximoCodigoInterno()}` : '';
    };
    selTipoRef.addEventListener('change', atualizarRef);
    atualizarRef();
    // Cliente: as contas do CRM carregam-se à vez. Vem escolhida a da oportunidade (ou a do mesmo nome); num projeto interno, a CITEVE.
    const selConta = this.els.modalCorpo.querySelector('#novoProjConta');
    let contaEscolhidaAMao = false;
    const sugerirConta = () => {
      if (!selConta || contaEscolhidaAMao || !Crm.carregado) return;
      const nomeOp = CrmLogica.normalizarNome(opts.cliente);
      const peloNome = nomeOp ? Crm.d.contas.find(c => CrmLogica.normalizarNome(c.nome) === nomeOp) : null;
      const citeve = selTipoRef.value === 'interno' ? CrmLogica.contaCiteve(Crm.d.contas) : null;
      selConta.value = opts.contaId || (peloNome && peloNome.id) || (citeve && citeve.id) || '';
    };
    if (selConta) {
      const preencher = () => { selConta.innerHTML = this.opcoesContas(null, 'Escolhe o cliente…'); sugerirConta(); };
      const falhar = () => { selConta.innerHTML = '<option value="">Não consegui ler as contas do CRM</option>'; selConta.dataset.falhou = '1'; };
      if (Crm.carregado) preencher();
      else Crm.carregar().then(() => (Crm.carregado ? preencher() : falhar())).catch(falhar);
      selConta.addEventListener('change', () => { contaEscolhidaAMao = !!selConta.value; });
      selTipoRef.addEventListener('change', sugerirConta);
    }
    if (opts.nome) inpNome.value = opts.nome;
    if (opts.gestorRecursoId && [...selGestor.options].some(o => o.value === opts.gestorRecursoId)) selGestor.value = opts.gestorRecursoId;
    if (opts.refGiaf) inpRef.value = opts.refGiaf;
    inpNome.focus();
    this.els.modalCorpo.querySelector('#btnConfirmarNovoProjeto').addEventListener('click', () => {
      const nome = inpNome.value.trim();
      if (!nome) { inpNome.focus(); return; }
      const comContasNovo = !!selConta && !selConta.dataset.falhou;
      const conta = comContasNovo && Crm.carregado ? Crm.idx.conta.get(selConta.value) : null;
      if (comContasNovo && !conta) { this.toast(Crm.carregado ? 'Escolhe o cliente (conta do CRM). Nos projetos internos, a conta CITEVE.' : 'As contas ainda estão a carregar — aguarda um instante.'); selConta.focus(); return; }
      const p = this.novoProjetoBase(nome, selGestor.value || null);
      if (opts.cliente) p.cliente = opts.cliente;
      if (conta) { p.contaId = conta.id; p.cliente = conta.nome; }
      if (opts.descricao) p.descricao = opts.descricao;
      if (opts.valorVendido) p.valorVendido = Number(opts.valorVendido) || 0;
      if (opts.horasVendidas) p.horasVendidas = Number(opts.horasVendidas) || 0;
      if (opts.tipoProjeto) p.tipoProjeto = opts.tipoProjeto;
      // Previsão da oportunidade → projeto: datas, área e faturas (em % do valor vendido, no último dia de cada mês do plano).
      const copiar = this.els.modalCorpo.querySelector('#novoProjCopiarPrevisao');
      if (opts.previsao && copiar && copiar.checked) {
        const d = PrevisaoLogica.datasDoTrabalho(opts.previsao.inicioMes, opts.previsao.duracao);
        p.dataInicio = d.inicio; p.dataFim = d.fim;
        if (opts.previsao.equipaId && this.state.equipas.some(e => e.id === opts.previsao.equipaId)) p.equipaId = opts.previsao.equipaId;
        opts.previsao.plano.forEach(f => {
          const fatura = this.novaFaturaObj();
          fatura.tipo = 'percentagem'; fatura.percentagem = f.pct; fatura.dataPrevista = f.data || PrevisaoLogica.ultimoDiaDoMes(f.mes);   // a data do marco (adjudicação, X% de execução, final)
          p.faturas.push(fatura);
        });
      }
      p.tipoReferencia = selTipoRef.value === 'interno' ? 'interno' : 'giaf';
      if (p.tipoReferencia === 'interno') {
        p.idInterno = this.proximoCodigoInterno();
      } else {
        const ref = inpRef.value.trim();
        const outro = ref ? this.projetoComCodigo(ref, null) : null;
        if (outro) { infoRef.style.color = 'var(--vermelho)'; infoRef.textContent = `A referência "${ref}" já é usada por ${this.rotuloProjetoCompleto(outro)}.`; inpRef.focus(); return; }
        if (ref && !this.FORMATO_GIAF.test(ref) && !confirm(`"${ref}" não tem o formato GIAF habitual (AAAA/NNN, ex.: 2026/384). Criar com esta referência na mesma?`)) { inpRef.focus(); return; }
        p.idInterno = ref;
      }
      this.state.projetos[p.id] = p;
      this.state.projetoAtivoId = p.id;
      this.limparFiltrosProjetoGantt(); // o projeto novo tem de ficar à vista
      this.persist();
      this.fecharModal();
      this.renderProjetoSelect();
      this.renderTudo();
      this.irParaAba('gantt');
      this.toast('Projeto criado.');
      if (opts.onCriado) opts.onCriado(p);
    });
  },
  duplicarProjeto() {
    if (!this.souAdmin()) return;
    const atual = this.projetoAtivo();
    if (!atual) return;
    const copia = JSON.parse(JSON.stringify(atual));
    copia.id = this.novoIdProjeto();
    copia.nome = atual.nome + ' (cópia)';
    // Nunca herda a referência do original (duas iguais). Uma cópia de um interno recebe já o
    // próximo INT-…; a de um GIAF fica vazia até se escrever a referência GIAF verdadeira.
    copia.idInterno = '';
    if (copia.tipoReferencia === 'interno') copia.idInterno = this.proximoCodigoInterno();
    copia.ativo = true; // uma cópia nova nunca nasce suspensa, mesmo que o original esteja
    copia.versao = new Date().toISOString();
    // Tarefas e faturas precisam de IDs novos e globalmente únicos — copiar os do original
    // criaria duas linhas com a mesma chave primária assim que isto for gravado numa base de
    // dados partilhada (a cópia "roubaria" as linhas do projeto original).
    this.remaparIdsTarefas(copia.tarefas);
    // Uma cópia não herda o orçamento do original: as faturas "por rubricas" ficam como valor fixo.
    copia.faturas.forEach(f => { if (f.tipo === 'rubricas') { f.valor = this.valorFatura(f, atual); f.tipo = 'valor'; f.rubricas = null; } f.id = crypto.randomUUID(); });
    copia.orcamentoBase = null;
    copia.orcamentoHoras = null; // a cópia não está ligada a nenhuma oportunidade: as horas passam a escrever-se à mão
    copia.propostaLink = ''; // a proposta adjudicada é a do projeto original, não a da cópia
    delete copia._propostaLinkAlterada;
    // Pontos de situação e next steps são histórico de reuniões do projeto original — a cópia
    // começa sem nenhum, não faz sentido herdar conversas de coaching de outro projeto.
    copia.pontosSituacao = [];
    copia.proximosPassos = [];
    this.state.projetos[copia.id] = copia;
    this.state.projetoAtivoId = copia.id;
    this.limparFiltrosProjetoGantt();
    this.persist();
    this.renderProjetoSelect();
    this.renderTudo();
    this.toast('Projeto duplicado.');
  },
  // Eliminar um projeto é irreversível (arrasta tarefas, faturas, registos de horas, pontos de
  // situação, tudo) — por isso não basta confirm()+ser Administrador: pede também a password da
  // própria conta, verificada a sério contra o Supabase (signInWithPassword outra vez, com o email
  // já autenticado — não muda a sessão, só confirma que quem está a clicar sabe mesmo a password).
  eliminarProjeto(id) {
    if (!this.souAdmin()) return;
    const alvo = this.state.projetos[id || this.state.projetoAtivoId];
    if (!alvo) return;
    this.abrirModalConfirmarEliminarProjeto(alvo.id);
  },
  abrirModalConfirmarEliminarProjeto(id) {
    const alvo = this.state.projetos[id];
    if (!alvo) return;
    const perfil = this.perfilAtual();
    const html = `
      <p class="pagina-sub" style="margin-top:0;color:var(--vermelho);">⚠ Vais eliminar definitivamente o projeto "${escapeHtml(alvo.nome)}" — tarefas, faturas, registos de horas, pontos de situação e tudo o resto associado. Esta ação não pode ser desfeita.</p>
      <label>Confirma a tua password para eliminar
        <input type="password" id="confEliminarPassword" autocomplete="current-password" placeholder="••••••">
      </label>
      <button class="btn btn-danger" id="btnConfirmarEliminarProjeto" style="margin-top:10px;">Eliminar definitivamente</button>
      <span id="confEliminarMsg" class="calc-line" style="border:none;display:block;margin-top:6px;"></span>`;
    this.abrirModal('Eliminar projeto', html);
    const m = this.els.modalCorpo;
    const inputPassword = m.querySelector('#confEliminarPassword');
    const msg = m.querySelector('#confEliminarMsg');
    inputPassword.focus();
    const confirmarEliminacao = async () => {
      if (!perfil || !perfil.email) {
        msg.style.color = 'var(--vermelho)';
        msg.textContent = 'Não foi possível confirmar a tua conta (sem email associado).';
        return;
      }
      const password = inputPassword.value;
      if (!password) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'Introduz a tua password.'; return; }
      msg.style.color = 'var(--cinza-500)';
      msg.textContent = 'A verificar password...';
      try {
        const { error } = await supabaseClient.auth.signInWithPassword({ email: perfil.email, password });
        if (error) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'Password incorreta.'; return; }
        this.fecharModal();
        this.eliminarProjetoConfirmado(id);
      } catch (err) {
        msg.style.color = 'var(--vermelho)';
        msg.textContent = 'Erro: ' + err.message;
      }
    };
    m.querySelector('#btnConfirmarEliminarProjeto').addEventListener('click', confirmarEliminacao);
    inputPassword.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); confirmarEliminacao(); } });
  },
  eliminarProjetoConfirmado(id) {
    if (!this.souAdmin()) return;
    const alvo = this.state.projetos[id];
    if (!alvo) return;
    delete this.state.projetos[alvo.id];
    const restantes = Object.keys(this.state.projetos);
    if (this.state.projetoAtivoId === alvo.id) {
      this.state.projetoAtivoId = restantes.length ? restantes[0] : null;
    }
    this.persist();
    this.renderProjetoSelect();
    this.renderTudo();
    this.toast('Projeto eliminado.');
  },
  // ---------- Referência (código) dos projetos: GIAF vs Interno ----------
  // GIAF: referência do sistema de faturação, escrita à mão (AAAA/NNN, ex.: 2026/384). Interno:
  // projeto sem referência GIAF — o código é gerado pela app (INT-AAAA-NNN), num espaço próprio, para
  // nunca colidir com um GIAF. Os internos anteriores a isto (2026/001…2026/006) mantêm o código que
  // já tinham (registos de horas apontam para ele) e contam para a numeração seguinte.
  FORMATO_GIAF: /^\d{4}\/\d{3,}$/,
  FORMATO_INTERNO: /^INT-\d{4}-\d{3,}$/,
  FORMATO_INTERNO_ANTIGO: /^\d{4}\/\d{3,}$/,
  // Sem maiúsculas/minúsculas nem espaços: "2026/007", " 2026/007 " e "2026 / 007" são a mesma referência.
  normalizarCodigoProjeto(c) { return String(c || '').toLowerCase().replace(/\s+/g, ''); },
  // Como se mostra um projeto nas listas: Cliente — Projeto (código). O código vai no fim: identifica-se melhor
  // pelo cliente e pelo nome. As listas ordenam-se pela mesma sequência (ver compararProjetos).
  montarRotuloProjeto(cliente, nome, codigo) {
    const base = [cliente, nome].map(x => String(x || '').trim()).filter(Boolean).join(' — ');
    const cod = String(codigo || '').trim();
    return cod ? (base ? `${base} (${cod})` : cod) : base;
  },
  rotuloProjetoCompleto(p) {
    return this.montarRotuloProjeto(p.cliente, p.nome, p.idInterno);
  },
  compararProjetos(a, b) {
    const c = (x) => String(x || '');
    const op = { numeric: true, sensitivity: 'base' };
    if (!c(a.cliente) !== !c(b.cliente)) return c(a.cliente) ? -1 : 1;   // sem cliente, no fim
    return c(a.cliente).localeCompare(c(b.cliente), 'pt', op) || c(a.nome).localeCompare(c(b.nome), 'pt', op) || c(a.idInterno).localeCompare(c(b.idInterno), 'pt', op);
  },
  projetoComCodigo(codigo, exetoId) {
    const alvo = this.normalizarCodigoProjeto(codigo);
    if (!alvo) return null;
    return Object.values(this.state.projetos).find(p => p.id !== exetoId && this.normalizarCodigoProjeto(p.idInterno) === alvo) || null;
  },
  // Próximo INT-AAAA-NNN livre do ano corrente: 1 + o maior número já usado por projetos internos
  // nesse ano (nos dois formatos: INT-AAAA-NNN e o antigo AAAA/NNN).
  proximoCodigoInterno() {
    const ano = DateUtil.todayISO().slice(0, 4);
    let max = 0;
    Object.values(this.state.projetos).forEach(p => {
      if (p.tipoReferencia !== 'interno') return;
      const m = String(p.idInterno || '').trim().match(/^(?:INT-)?(\d{4})[-\/](\d+)$/i);
      if (m && m[1] === ano) max = Math.max(max, parseInt(m[2], 10));
    });
    let n = max + 1;
    let codigo;
    do { codigo = `INT-${ano}-${String(n++).padStart(3, '0')}`; } while (this.projetoComCodigo(codigo, null));
    return codigo;
  },
  // Aplica um código escrito à mão a um projeto. Duplicados são recusados (dizendo quem já o usa);
  // um GIAF fora do formato AAAA/NNN é aceite mas devolve um aviso. Vazio é permitido (a auditoria
  // apanha-o), porque um projeto acabado de criar ainda pode não ter referência.
  aplicarCodigoProjeto(p, valorBruto) {
    const codigo = String(valorBruto || '').trim();
    if (codigo === (p.idInterno || '')) return { ok: true };
    const outro = this.projetoComCodigo(codigo, p.id);
    if (outro) return { ok: false, mensagem: `A referência "${codigo}" já é usada por ${this.rotuloProjetoCompleto(outro)}.` };
    p.idInterno = codigo;
    const aviso = (codigo && p.tipoReferencia !== 'interno' && !this.FORMATO_GIAF.test(codigo))
      ? `Referência gravada, mas fora do formato GIAF habitual (AAAA/NNN, ex.: 2026/384) — confirma "${codigo}".` : '';
    return { ok: true, aviso };
  },
  // Só leitura: tudo o que está fora do sítio nos códigos dos projetos existentes.
  problemasCodigosProjetos() {
    const projetos = Object.values(this.state.projetos);
    const problemas = [];
    const grupos = new Map();
    projetos.forEach(p => {
      const chave = this.normalizarCodigoProjeto(p.idInterno);
      if (chave) grupos.set(chave, [...(grupos.get(chave) || []), p]);
    });
    projetos.forEach(p => {
      const codigo = String(p.idInterno || '').trim();
      const interno = p.tipoReferencia === 'interno';
      if (!codigo) { problemas.push({ p, tipo: 'vazio', texto: 'Sem referência' }); return; }
      const grupo = grupos.get(this.normalizarCodigoProjeto(codigo)) || [];
      if (grupo.length > 1) {
        const outros = grupo.filter(x => x.id !== p.id).map(x => this.rotuloProjetoCompleto(x)).join('; ');
        problemas.push({ p, tipo: 'repetido', texto: `Referência repetida — também em: ${outros}` });
      }
      if (!interno && !this.FORMATO_GIAF.test(codigo)) {
        problemas.push({ p, tipo: 'formato', texto: 'GIAF fora do formato AAAA/NNN' });
      }
      if (interno && !this.FORMATO_INTERNO.test(codigo) && !this.FORMATO_INTERNO_ANTIGO.test(codigo)) {
        problemas.push({ p, tipo: 'formato', texto: 'Interno fora do formato INT-AAAA-NNN (ou AAAA/NNN antigo)' });
      }
    });
    return problemas;
  },
  abrirModalAuditoriaCodigos() {
    if (!this.souAdmin()) return;
    const projetos = Object.values(this.state.projetos);
    const problemas = this.problemasCodigosProjetos();
    const nGiaf = projetos.filter(p => p.tipoReferencia !== 'interno').length;
    const nInt = projetos.length - nGiaf;
    const linhas = problemas
      .sort((a, b) => a.tipo.localeCompare(b.tipo) || this.rotuloProjetoCompleto(a.p).localeCompare(this.rotuloProjetoCompleto(b.p), 'pt'))
      .map((x, i) => `<tr>
        <td>${escapeHtml(x.p.idInterno || '—')}</td><td>${escapeHtml(x.p.nome)}${x.p.cliente ? ` (${escapeHtml(x.p.cliente)})` : ''}</td>
        <td>${x.p.tipoReferencia === 'interno' ? 'Interno' : 'GIAF'}</td>
        <td><b>${escapeHtml(x.texto.split(' — ')[0])}</b>${x.texto.includes(' — ') ? ' — ' + escapeHtml(x.texto.split(' — ').slice(1).join(' — ')) : ''}</td>
        <td><button type="button" class="btn btn-sm" data-abrir-proj="${i}">Abrir</button></td></tr>`).join('');
    this.abrirModal('Auditoria dos códigos de projeto', `
      <p class="rec-resumo">${projetos.length} projeto(s): ${nGiaf} GIAF, ${nInt} interno(s). ${problemas.length ? `⚠ ${problemas.length} problema(s) encontrado(s).` : '✅ Nenhum problema encontrado.'}</p>
      ${problemas.length ? `<div class="table-scroll" style="max-height:50vh;"><table class="tabela-crud">
        <thead><tr><th>Referência</th><th>Projeto</th><th>Tipo</th><th>Problema</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div>` : ''}
      <p class="hint" style="margin-top:8px;">Só leitura — nada foi alterado. Não mudes referências de projetos que já têm horas registadas sem avisar: os registos apontam para ela.</p>`, { largo: true });
    const ordenados = problemas;
    this.els.modalCorpo.querySelectorAll('[data-abrir-proj]').forEach(btn => {
      btn.addEventListener('click', () => {
        const alvo = ordenados[Number(btn.dataset.abrirProj)];
        if (!alvo) return;
        this.fecharModal();
        this.abrirProjetoNoGantt(alvo.p.id);
      });
    });
  },
  selecionarProjeto(id) {
    this.esconderFocoGantt();
    this.state.projetoAtivoId = id;
    const alvo = this.state.projetos[id]; // um filtro de cliente que escondesse o projeto pedido é retirado
    if (this.filtroClienteGantt && alvo && CrmLogica.chaveCliente(alvo.cliente) !== this.filtroClienteGantt) this.filtroClienteGantt = '';
    this.selecionadaId = null;
    this.selecionadasIds = new Set();
    this.persist();
    // renderTudo() é síncrono e pode demorar visivelmente num projeto grande (o Gantt inteiro é
    // reconstruído) — sem isto, o único sinal de "a carregar" que a app tem (mostrarCarregamento)
    // nunca chegaria a aparecer no ecrã, porque o browser só pinta depois do JavaScript devolver o
    // controlo, e o spinner apareceria e desapareceria no mesmo instante. setTimeout (não
    // requestAnimationFrame — este pode nunca disparar numa aba em segundo plano) dá exatamente
    // esse respiro: o browser pinta o spinner primeiro, só depois começa o render pesado. O
    // try/finally garante que o spinner NUNCA fica preso no ecrã, mesmo que o render falhe.
    this.mostrarCarregamento('A abrir projeto…');
    setTimeout(() => {
      try {
        this.renderTudo();
      } finally {
        this.esconderCarregamento();
      }
    }, 20);
  },
  // Um filtro de Gestor ativo no Gantt (ver renderProjetoSelect) não pode impedir de abrir aqui um
  // projeto vindo de outro sítio (Alocações, Portefólio, tabela de Projetos) — sem repor o filtro
  // primeiro, o próprio renderProjetoSelect (chamado a seguir) via o projeto pedido fora da lista
  // filtrada e trocava-o silenciosamente pelo primeiro dessa lista, abrindo o Gantt errado. Mexe
  // diretamente no <select> (não só em "filtroGestorGantt") porque, uma vez semeado, é o valor do
  // próprio elemento que renderProjetoSelect passa a considerar a fonte de verdade.
  abrirProjetoNoGantt(id, opcoes) {
    // Guarda de onde se veio (a ficha do CRM guarda o seu próprio retorno, mais completo: opcoes.semRetorno).
    const de = this.abaAtiva;
    if (!(opcoes && opcoes.semRetorno) && de && de !== 'gantt') {
      const nome = this.nomeDaAba(de);
      if (nome) this.empurrarRetorno({ rotulo: nome, aba: de });
    }
    if (this.els.selGestorFiltroGantt) this.els.selGestorFiltroGantt.value = '';
    this.filtroGestorGantt = '';
    this.filtroClienteGantt = '';
    this.selecionarProjeto(id);
    this.renderProjetoSelect();
    this.irParaAba('gantt');
  },
  // Abre o projeto no Gantt com o cartão "Dados do Projeto" no tópico pedido e o campo a tratar em destaque
  // (usado pelas ligações dos avisos da Previsão).
  abrirDadosDoProjeto(id, topico, campoId) {
    if (!this.state.projetos[id]) return;
    this.abrirProjetoNoGantt(id);
    if (this.els.sidebarGantt.classList.contains('colapsada')) this.alternarSidebar(false);
    const sec = document.querySelector(`#sidebarGantt details[data-dp="${topico}"]`);
    if (sec) sec.open = true;
    // Depois do desenho do projeto (selecionarProjeto adia-o para o spinner aparecer).
    setTimeout(() => {
      const campo = document.getElementById(campoId);
      if (!campo) return;
      campo.scrollIntoView({ block: 'center' });
      campo.focus({ preventScroll: true });
      const alvo = campo.closest('label') || campo;
      alvo.classList.add('campo-destacado');
      setTimeout(() => alvo.classList.remove('campo-destacado'), 4000);
    }, 120);
  },
  // ---------- Tarefas ----------
  tarefaPorId(p, id) { return p.tarefas.find(t => t.id === id); },
  filhosDe(p, id) { return p.tarefas.filter(t => t.parentId === id); },
  temFilhos(p, id) { return p.tarefas.some(t => t.parentId === id); },
  descendentesDe(p, id) {
    const out = [];
    const stack = [...this.filhosDe(p, id)];
    while (stack.length) {
      const t = stack.pop();
      out.push(t);
      stack.push(...this.filhosDe(p, t.id));
    }
    return out;
  },

  adicionarTarefa(comoSubtarefa) {
    const p = this.projetoAtivo();
    if (!p) return;
    let parentId = null;
    if (comoSubtarefa && this.selecionadaId) {
      const sel = this.tarefaPorId(p, this.selecionadaId);
      if (sel) parentId = sel.id;
    } else if (this.selecionadaId) {
      const sel = this.tarefaPorId(p, this.selecionadaId);
      if (sel) parentId = sel.parentId;
    }
    const base = this.selecionadaId ? this.tarefaPorId(p, this.selecionadaId) : null;
    const inicio = base ? base.inicio : DateUtil.toISO(new Date());
    const t = this.novaTarefaObj(p, 'Nova tarefa', parentId, inicio, DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(inicio), 1)));
    p.tarefas.push(t);
    this.selecionadaId = t.id;
    this.selecionadasIds = new Set([t.id]);
    this._ancoraSelecao = t.id;
    this.recalcularAgendamento(p);
    this.persist();
    this.renderTudo();
  },
  // Tarefa/subtarefa recorrente: gera de uma vez várias tarefas iguais (mesma duração), espaçadas
  // por um intervalo fixo de dias, até acabar o projeto/tarefa-mãe, um nº de ocorrências, ou uma
  // data escolhida. Cada ocorrência fica INDEPENDENTE depois de criada — edita-se, arrasta-se ou
  // apaga-se cada uma à parte, exatamente como qualquer outra tarefa; "recorrente" é só um atalho
  // para criar várias de uma vez, não uma série ligada.
  abrirModalTarefaRecorrente() {
    const p = this.projetoAtivo();
    if (!p) return;
    const selecionada = this.selecionadaId ? this.tarefaPorId(p, this.selecionadaId) : null;
    const inicioDefault = selecionada ? selecionada.inicio : DateUtil.todayISO();
    const html = `
      <label><span class="rotulo-campo"><span class="obrig">*</span> Nome base</span>
        <input type="text" id="recNome" value="Nova tarefa recorrente">
      </label>
      ${selecionada ? `
      <label class="zoom-label" style="padding:5px 0;">
        <input type="checkbox" id="recComoSubtarefa">
        Criar como subtarefas de "${escapeHtml(selecionada.nome)}"
      </label>` : ''}
      <div class="row-2">
        <label><span class="rotulo-campo"><span class="obrig">*</span> Início da 1ª ocorrência</span>
          <input type="date" id="recDataInicio" value="${escapeAttr(inicioDefault)}">
        </label>
        <label><span class="rotulo-campo"><span class="obrig">*</span> Duração de cada ocorrência (dias)</span>
          <input type="number" id="recDuracao" min="1" step="1" value="1">
        </label>
      </div>
      <label><span class="rotulo-campo"><span class="obrig">*</span> Repete a cada (dias)</span>
        <input type="number" id="recIntervalo" min="1" step="1" value="7">
      </label>
      <p style="margin:14px 0 4px;font-weight:600;font-size:12.5px;color:var(--cinza-700);">Termina</p>
      <label class="zoom-label" style="padding:5px 0;"><input type="radio" name="recFim" value="projeto" checked> No fim do projeto (ou da tarefa-mãe, se for subtarefa)</label>
      <label class="zoom-label" style="padding:5px 0;"><input type="radio" name="recFim" value="ocorrencias"> Após <input type="number" id="recNumOcorrencias" min="1" step="1" value="10" style="width:64px;" disabled> ocorrências</label>
      <label class="zoom-label" style="padding:5px 0;"><input type="radio" name="recFim" value="data"> Numa data <input type="date" id="recDataFim" disabled></label>
      <p style="margin:14px 0 4px;font-weight:600;font-size:12.5px;color:var(--cinza-700);">Atribuir consultores a cada ocorrência <span class="hint">(opcional — dá para ajustar depois em cada uma)</span></p>
      ${this.state.recursos.length ? this.recursosAtivos().map(r => `<label class="zoom-label" style="padding:3px 0;"><input type="checkbox" class="rec-recorrente-recurso" value="${escapeAttr(r.id)}"> ${escapeHtml(r.nome)}</label>`).join('') : '<p class="hint">Sem consultores definidos.</p>'}
      <label style="margin-top:8px;"><span class="rotulo-campo">Horas previstas por ocorrência, para cada consultor escolhido <span class="nota">(obrigatório se escolheres algum consultor)</span></span>
        <input type="number" id="recHoras" min="0.25" step="0.25" placeholder="ex.: 2">
      </label>
      <button class="btn btn-primary" id="btnGerarRecorrente" style="margin-top:12px;">Gerar ocorrências</button>
      <span id="recMsg" class="calc-line" style="border:none;display:block;margin-top:6px;"></span>`;
    this.abrirModal('Tarefa/Subtarefa recorrente', html);
    const m = this.els.modalCorpo;
    const radios = m.querySelectorAll('input[name="recFim"]');
    const numOcorrencias = m.querySelector('#recNumOcorrencias');
    const dataFim = m.querySelector('#recDataFim');
    radios.forEach(r => r.addEventListener('change', () => {
      const valorAtivo = m.querySelector('input[name="recFim"]:checked').value;
      numOcorrencias.disabled = valorAtivo !== 'ocorrencias';
      dataFim.disabled = valorAtivo !== 'data';
    }));
    m.querySelector('#btnGerarRecorrente').addEventListener('click', () => {
      const nome = m.querySelector('#recNome').value.trim();
      const comoSubtarefa = selecionada && m.querySelector('#recComoSubtarefa') ? m.querySelector('#recComoSubtarefa').checked : false;
      const dataInicio = m.querySelector('#recDataInicio').value;
      const duracaoDias = parseInt(m.querySelector('#recDuracao').value, 10);
      const intervaloDias = parseInt(m.querySelector('#recIntervalo').value, 10);
      const fimTipo = m.querySelector('input[name="recFim"]:checked').value;
      const fimValor = fimTipo === 'ocorrencias' ? numOcorrencias.value : (fimTipo === 'data' ? dataFim.value : null);
      const recursoIds = [...m.querySelectorAll('.rec-recorrente-recurso:checked')].map(cb => cb.value);
      const msg = m.querySelector('#recMsg');
      const horasPorConsultor = parseFloat(m.querySelector('#recHoras').value);
      if (recursoIds.length && !(horasPorConsultor > 0)) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'Indica as horas previstas por ocorrência para os consultores escolhidos.'; return; }
      if (!nome) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'O nome não pode ficar vazio.'; return; }
      if (!dataInicio) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'Escolhe a data de início da 1ª ocorrência.'; return; }
      if (!(duracaoDias > 0)) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'A duração de cada ocorrência tem de ser pelo menos 1 dia.'; return; }
      if (!(intervaloDias > 0)) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'O intervalo de repetição tem de ser pelo menos 1 dia.'; return; }
      if (fimTipo === 'ocorrencias' && !(parseInt(fimValor, 10) > 0)) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'Indica quantas ocorrências.'; return; }
      if (fimTipo === 'data' && !fimValor) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'Escolhe a data limite.'; return; }
      const parentId = comoSubtarefa ? selecionada.id : (selecionada ? selecionada.parentId : null);
      const criadas = this.criarTarefasRecorrentes(p, { nome, parentId, dataInicio, duracaoDias, intervaloDias, fimTipo, fimValor, recursoIds, horasPorConsultor });
      if (!criadas) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'Nenhuma ocorrência gerada — confere as datas e a duração.'; return; }
      this.fecharModal();
    });
  },
  // Gera as ocorrências e devolve quantas foram criadas (0 se nenhuma coube nas condições dadas).
  // "500" é só uma rede de segurança contra parâmetros absurdos (ex.: intervalo enorme com data
  // limite distante) — nunca deve ser atingido em uso normal.
  criarTarefasRecorrentes(p, { nome, parentId, dataInicio, duracaoDias, intervaloDias, fimTipo, fimValor, recursoIds, horasPorConsultor }) {
    const parent = parentId ? this.tarefaPorId(p, parentId) : null;
    const limiteData = fimTipo === 'projeto' ? (parent ? parent.fim : p.dataFim) : (fimTipo === 'data' ? fimValor : null);
    const numOcorrencias = fimTipo === 'ocorrencias' ? parseInt(fimValor, 10) : Infinity;
    const novas = [];
    let cursorInicio = DateUtil.parseISO(dataInicio);
    let i = 1;
    while (i <= numOcorrencias && novas.length < 500) {
      const fimOcorrencia = DateUtil.addDays(cursorInicio, duracaoDias - 1);
      if (limiteData && DateUtil.toISO(fimOcorrencia) > limiteData) break;
      const nova = this.novaTarefaObj(p, `${nome} ${i}`, parentId, DateUtil.toISO(cursorInicio), DateUtil.toISO(fimOcorrencia), recursoIds.slice());
      if (horasPorConsultor > 0) recursoIds.forEach(rid => { nova.alocacoesHoras[rid] = horasPorConsultor; });
      novas.push(nova);
      cursorInicio = DateUtil.addDays(cursorInicio, intervaloDias);
      i++;
    }
    if (!novas.length) return 0;
    p.tarefas.push(...novas);
    this.selecionadaId = novas[novas.length - 1].id;
    this.selecionadasIds = new Set(novas.map(t => t.id));
    this._ancoraSelecao = this.selecionadaId;
    this.recalcularAgendamento(p);
    this.persist();
    this.renderTudo();
    this.toast(`${novas.length} ocorrência(s) criada(s).`);
    return novas.length;
  },
  // Elimina todas as tarefas selecionadas (e respetivos descendentes) numa só passagem.
  eliminarTarefaSelecionada() {
    const p = this.projetoAtivo();
    const ids = this.idsSelecionados();
    if (!p || !ids.length) return;
    const alvos = ids.map(id => this.tarefaPorId(p, id)).filter(Boolean);
    if (!alvos.length) return;
    const temSub = alvos.some(a => this.temFilhos(p, a.id));
    const descricao = alvos.length === 1 ? `"${alvos[0].nome}"` : `${alvos.length} tarefas selecionadas`;
    const idsRemover = new Set();
    alvos.forEach(a => { idsRemover.add(a.id); this.descendentesDe(p, a.id).forEach(d => idsRemover.add(d.id)); });
    // Um registo ligado por tarefaId a uma tarefa que desaparece fica órfão (sem tarefa válida) —
    // já não é possível "perder a referência" por renomear (tarefaId nunca muda), mas eliminar a
    // tarefa continua a partir a ligação por completo. Aviso explícito antes de deixar isso
    // acontecer sem se dar por isso — ver o levantamento de registos órfãos feito em 2026-09-15.
    const horasEmRisco = [...idsRemover].reduce((soma, tid) =>
      soma + this.state.registos.filter(r => r.tarefaId === tid).reduce((s, r) => s + (parseFloat(r.horas) || 0), 0), 0);
    const avisoHoras = horasEmRisco > 0
      ? `\n\n⚠ Há ${horasEmRisco.toFixed(1)}h já registadas nesta(s) tarefa(s) — ficam sem tarefa associada (continuam no Registo de Horas, mas deixam de contar para EAC/Capacidade/Alocações).`
      : '';
    if (!confirm(`Eliminar ${descricao}${temSub ? ' e as suas subtarefas' : ''}?${avisoHoras}`)) return;
    p.tarefas = p.tarefas.filter(t => !idsRemover.has(t.id));
    p.tarefas.forEach(t => { t.predecessores = t.predecessores.filter(pr => !idsRemover.has(pr.id)); });
    this.selecionadaId = null;
    this.selecionadasIds = new Set();
    this.recalcularAgendamento(p);
    this.persist();
    this.renderTudo();
  },
  // Indenta cada tarefa selecionada sob a sua irmã imediatamente anterior, uma de cada vez e
  // por ordem de cima para baixo — equivalente a clicar "Indentar" em cada linha, em sequência.
  indentarSelecionada() {
    const p = this.projetoAtivo();
    const ids = this.idsSelecionados();
    if (!p || !ids.length) return;
    const ordemIds = this.flatten(p).map(x => x.tarefa.id);
    const alvosOrdenados = ids.slice().sort((a, b) => ordemIds.indexOf(a) - ordemIds.indexOf(b));
    alvosOrdenados.forEach(id => this._indentarUmaTarefa(p, id));
    this.recalcularAgendamento(p);
    this.persist();
    this.renderTudo();
  },
  _indentarUmaTarefa(p, id) {
    const lista = this.flatten(p);
    const idx = lista.findIndex(x => x.tarefa.id === id);
    if (idx <= 0) return;
    const atual = lista[idx].tarefa;
    let candidato = null;
    for (let i = idx - 1; i >= 0; i--) {
      if (lista[i].tarefa.parentId === atual.parentId) { candidato = lista[i].tarefa; break; }
    }
    if (!candidato) return;
    atual.parentId = candidato.id;
  },
  // Promove cada tarefa selecionada um nível acima — independente entre si, não precisa de ordem.
  promoverSelecionada() {
    const p = this.projetoAtivo();
    const ids = this.idsSelecionados();
    if (!p || !ids.length) return;
    ids.forEach(id => {
      const atual = this.tarefaPorId(p, id);
      if (!atual || atual.parentId === null) return;
      const pai = this.tarefaPorId(p, atual.parentId);
      atual.parentId = pai ? pai.parentId : null;
    });
    this.recalcularAgendamento(p);
    this.persist();
    this.renderTudo();
  },
  // Move cada tarefa selecionada uma posição entre as irmãs, na direção indicada. Ao descer,
  // processa de baixo para cima (e ao subir, de cima para baixo) para as linhas selecionadas não
  // "empurrarem-se" umas às outras durante o lote.
  moverOrdemSelecionada(direcao) {
    const p = this.projetoAtivo();
    const ids = this.idsSelecionados();
    if (!p || !ids.length) return;
    const ordemIds = this.flatten(p).map(x => x.tarefa.id);
    const alvosOrdenados = ids.slice().sort((a, b) => ordemIds.indexOf(a) - ordemIds.indexOf(b));
    if (direcao > 0) alvosOrdenados.reverse();
    alvosOrdenados.forEach(id => this._moverUmaTarefa(p, id, direcao));
    this.persist();
    this.renderTudo();
  },
  // Reordena TODAS as tarefas do projeto ativo pela data de início — cada grupo de irmãs (mesmo
  // parentId) é ordenado entre si, sem mudar a estrutura pai/filho nem sair do seu grupo; útil
  // depois de ires acrescentando tarefas fora de ordem (ex.: marcos "Gestão Comercial" a meio de
  // Fases já existentes) e a tabela deixa de bater certo com as datas. Reaproveita a mesma técnica
  // de _moverUmaTarefa — troca os OBJETOS nas posições que já ocupavam no array, nunca a estrutura
  // em si — por isso mexe só na ordem relativa dentro de cada grupo de irmãs, preservando tudo o
  // resto (isto é histórico normal, desfaz-se com Ctrl+Z como qualquer outra alteração).
  ordenarTarefasPorData() {
    const p = this.projetoAtivo();
    if (!p || !this.possoEditarProjeto(p.id)) return;
    const grupos = new Map();
    p.tarefas.forEach((t, indice) => {
      if (!grupos.has(t.parentId)) grupos.set(t.parentId, []);
      grupos.get(t.parentId).push(indice);
    });
    grupos.forEach((indices) => {
      const ordenados = indices.map(i => p.tarefas[i]).sort((a, b) => (a.inicio || '').localeCompare(b.inicio || ''));
      indices.forEach((indice, i) => { p.tarefas[indice] = ordenados[i]; });
    });
    this.persist();
    this.renderTudo();
  },
  _moverUmaTarefa(p, id, direcao) {
    const atual = this.tarefaPorId(p, id);
    if (!atual) return;
    const irmaos = this.filhosDe(p, atual.parentId);
    const idx = irmaos.findIndex(t => t.id === atual.id);
    const novoIdx = idx + direcao;
    if (novoIdx < 0 || novoIdx >= irmaos.length) return;
    const vizinho = irmaos[novoIdx];
    const posAtual = p.tarefas.indexOf(atual);
    const posVizinho = p.tarefas.indexOf(vizinho);
    p.tarefas[posAtual] = vizinho;
    p.tarefas[posVizinho] = atual;
  },
  // ---------- Arrastar linhas na tabela (reordena E indenta/promove ao mesmo tempo — ver
  // tornarLinhasTarefasArrastaveis) ----------
  // O ancestral de "tarefa" (ou ela própria) que fica exatamente ao nível "nivelAlvo" — é assim que
  // "a que profundidade largaste o rato" vira um parentId concreto.
  ancestralAoNivel(p, tarefa, nivelProprio, nivelAlvo) {
    let t = tarefa, nivel = nivelProprio;
    while (nivel > nivelAlvo && t) { t = this.tarefaPorId(p, t.parentId); nivel--; }
    return t;
  },
  // A partir da posição onde se larga (idxGap = índice do "espaço" dentro de listaSemArrastadas,
  // entre essa posição-1 e essa posição) e do nível horizontal pedido, devolve o parentId resultante
  // e a tarefa depois da qual a(s) arrastada(s) ficam — null nesse 2º caso significa "como primeira
  // filha desse parentId". listaSemArrastadas é flatten(p) já sem as linhas a arrastar (e sem as
  // suas descendentes) — não faz sentido largar uma tarefa dentro de si própria.
  calcularAlvoArrasto(listaSemArrastadas, idxGap, nivelDesejado) {
    if (idxGap <= 0) return { parentId: null, depoisDe: null, nivel: 0 };
    const acima = listaSemArrastadas[idxGap - 1];
    const nivel = Math.max(0, Math.min(nivelDesejado, acima.nivel + 1));
    if (nivel === acima.nivel + 1) return { parentId: acima.tarefa.id, depoisDe: null, nivel };
    const p = this.projetoAtivo();
    const ancestral = this.ancestralAoNivel(p, acima.tarefa, acima.nivel, nivel);
    const parentId = ancestral ? ancestral.parentId : null;
    // De trás para a frente, a última tarefa já irmã (mesmo parentId) do alvo é aquela depois da
    // qual entramos; ao encontrar algo mais raso do que o nível pedido, já saímos desse grupo todo.
    for (let i = idxGap - 1; i >= 0; i--) {
      if (listaSemArrastadas[i].tarefa.parentId === parentId) return { parentId, depoisDe: listaSemArrastadas[i].tarefa.id, nivel };
      if (listaSemArrastadas[i].nivel < nivel) break;
    }
    return { parentId, depoisDe: null, nivel };
  },
  // Aplica o resultado de calcularAlvoArrasto: só as "raízes" do lote arrastado mudam de parentId
  // (uma selecionada cujo pai também esteja selecionado já vem a reboque dele — mantém-se tal e qual
  // estava, com o MESMO parentId de sempre) — e são reinseridas, pela mesma ordem relativa entre si,
  // logo a seguir a "depoisDe" (ou ao início do grupo de irmãs de "parentId", se null).
  moverTarefasArrastadas(idsArrastados, parentId, depoisDeInicial) {
    const p = this.projetoAtivo();
    if (!p) return;
    const ordemAtual = this.flatten(p).map(x => x.tarefa.id);
    const idsSet = new Set(idsArrastados);
    const raizes = idsArrastados.slice().sort((a, b) => ordemAtual.indexOf(a) - ordemAtual.indexOf(b))
      .filter(id => { const t = this.tarefaPorId(p, id); return t && !idsSet.has(t.parentId); });
    if (!raizes.length) return;
    // Nunca largar uma tarefa dentro de si própria ou de uma descendente sua.
    const bloqueados = new Set();
    raizes.forEach(id => { bloqueados.add(id); this.descendentesDe(p, id).forEach(d => bloqueados.add(d.id)); });
    if (parentId && bloqueados.has(parentId)) return;

    const raizesSet = new Set(raizes);
    const tarefasMovidas = raizes.map(id => this.tarefaPorId(p, id));
    p.tarefas = p.tarefas.filter(t => !raizesSet.has(t.id));

    let depoisDe = depoisDeInicial;
    tarefasMovidas.forEach(t => {
      t.parentId = parentId;
      let idx;
      if (depoisDe) idx = p.tarefas.findIndex(x => x.id === depoisDe);
      else idx = parentId ? p.tarefas.findIndex(x => x.id === parentId) : -1;
      p.tarefas.splice(idx + 1, 0, t);
      depoisDe = t.id;
    });
    this.recalcularAgendamento(p);
    this.persist();
    this.renderTudo();
  },
  // Liga o arrastar das linhas da tabela de tarefas: pega-se pelo ⠿ (só aparece a quem pode editar),
  // arrasta-se para cima/baixo para reordenar e para a esquerda/direita (dentro da zona de texto, em
  // passos de 16px — o mesmo tamanho de cada nível de indentação) para promover/indentar ao mesmo
  // tempo. Arrastar uma linha que faz parte da seleção múltipla atual arrasta o lote todo junto (ver
  // moverTarefasArrastadas); arrastar uma linha fora da seleção só mexe nela.
  tornarLinhasTarefasArrastaveis() {
    const tbody = this.els.corpoTabelaTarefas;
    if (!tbody) return;
    let estado = null;
    tbody.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('.linha-handle');
      if (!handle) return;
      const tr = handle.closest('tr[data-id]');
      if (!tr) return;
      e.preventDefault();
      const p = this.projetoAtivo();
      if (!p) return;
      const id = tr.dataset.id;
      const idsArrastados = (this.selecionadasIds.has(id) && this.selecionadasIds.size > 1) ? this.idsSelecionados() : [id];
      const idsSet = new Set(idsArrastados);
      const bloqueados = new Set();
      idsArrastados.forEach(aid => { bloqueados.add(aid); this.descendentesDe(p, aid).forEach(d => bloqueados.add(d.id)); });
      const listaSemArrastadas = this.flatten(p).filter(x => !bloqueados.has(x.tarefa.id));
      const indicador = document.createElement('tr');
      indicador.className = 'linha-indicador-drop';
      indicador.innerHTML = `<td colspan="${this.ordemColunasTarefas().length}"><div class="barra"></div></td>`;
      estado = { idsArrastados, idsSet, listaSemArrastadas, indicador, resultado: null };
      idsArrastados.forEach(aid => { const linha = tbody.querySelector(`tr[data-id="${aid}"]`); if (linha) linha.classList.add('linha-a-arrastar'); });
    });
    document.addEventListener('pointermove', (e) => {
      if (!estado) return;
      const alvo = document.elementFromPoint(e.clientX, e.clientY)?.closest('tr[data-id]');
      if (!alvo || alvo.parentElement !== tbody || estado.idsSet.has(alvo.dataset.id)) return;
      const idxNaLista = estado.listaSemArrastadas.findIndex(x => x.tarefa.id === alvo.dataset.id);
      if (idxNaLista === -1) return;
      const rect = alvo.getBoundingClientRect();
      const metadeInferior = e.clientY > rect.top + rect.height / 2;
      const idxGap = metadeInferior ? idxNaLista + 1 : idxNaLista;
      const primeiraCelula = alvo.querySelector('td');
      const offsetX = primeiraCelula ? e.clientX - primeiraCelula.getBoundingClientRect().left : 0;
      const nivelDesejado = Math.round((offsetX - 8) / 16);
      estado.resultado = this.calcularAlvoArrasto(estado.listaSemArrastadas, idxGap, nivelDesejado);
      estado.indicador.querySelector('.barra').style.marginLeft = (8 + estado.resultado.nivel * 16) + 'px';
      tbody.insertBefore(estado.indicador, metadeInferior ? alvo.nextSibling : alvo);
    });
    document.addEventListener('pointerup', () => {
      if (!estado) return;
      const { idsArrastados, resultado, indicador } = estado;
      indicador.remove();
      idsArrastados.forEach(aid => { const linha = tbody.querySelector(`tr[data-id="${aid}"]`); if (linha) linha.classList.remove('linha-a-arrastar'); });
      estado = null;
      if (resultado) this.moverTarefasArrastadas(idsArrastados, resultado.parentId, resultado.depoisDe);
    });
  },
  // Associa UM consultor (e opcionalmente horas fixas) a todas as tarefas selecionadas de uma só
  // vez — um atalho para não teres de abrir "Associar consultores" tarefa a tarefa. Deliberadamente
  // mais simples do que esse modal: não mostra disponibilidade/conflitos por tarefa (seria uma
  // grelha grande para N tarefas × consultores) nem pergunta para estender datas por feriados/
  // ausências — aplica e pronto; os avisos de sobreposição continuam a aparecer depois, como
  // sempre, na própria tabela de tarefas e na Capacidade.
  abrirModalAssociarRecursoLote() {
    const p = this.projetoAtivo();
    const ids = this.idsSelecionados();
    if (!p || !ids.length) return;
    if (!this.state.recursos.length) {
      this.abrirModal('Associar consultor a várias tarefas', '<p>Sem consultores definidos. Adiciona no separador "Pessoas".</p>');
      return;
    }
    const html = `
      <p class="pagina-sub" style="margin-top:0;">Vai associar um consultor a ${ids.length} tarefa(s) selecionada(s).</p>
      <label><span class="rotulo-campo"><span class="obrig">*</span> Consultor</span>
        <select id="loteRecursoId"><option value="">Seleciona…</option>${this.recursosAtivos().map(r => `<option value="${escapeAttr(r.id)}">${escapeHtml(r.nome)}</option>`).join('')}</select>
      </label>
      <label><span class="rotulo-campo"><span class="obrig">*</span> Horas totais previstas, por tarefa <span class="nota">(obrigatório — o mesmo número em cada uma das tarefas selecionadas)</span></span>
        <input type="number" id="loteHoras" min="0.25" step="0.25" placeholder="ex.: 8">
      </label>
      <button class="btn btn-primary" id="btnAplicarRecursoLote" style="margin-top:10px;">Aplicar a ${ids.length} tarefa(s)</button>
      <span id="loteMsg" class="calc-line" style="border:none;display:block;margin-top:6px;"></span>`;
    this.abrirModal('Associar consultor a várias tarefas', html);
    const m = this.els.modalCorpo;
    m.querySelector('#btnAplicarRecursoLote').addEventListener('click', () => {
      const recursoId = m.querySelector('#loteRecursoId').value;
      const horasTexto = m.querySelector('#loteHoras').value.trim();
      const msg = m.querySelector('#loteMsg');
      if (!recursoId) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'Escolhe um consultor.'; return; }
      const horas = parseFloat(horasTexto);
      if (!(horas > 0)) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'Indica as horas previstas por tarefa (um número maior que 0).'; return; }
      this.fecharModal();
      this.associarRecursoATarefasSelecionadas(recursoId, horas);
    });
  },
  associarRecursoATarefasSelecionadas(recursoId, horas) {
    const p = this.projetoAtivo();
    const ids = this.idsSelecionados();
    if (!p || !ids.length || !(horas > 0)) return;
    let aplicadas = 0;
    ids.forEach(id => {
      const t = this.tarefaPorId(p, id);
      if (!t) return;
      if (!t.recursoIds.includes(recursoId)) t.recursoIds.push(recursoId);
      if (!t.alocacoesHoras) t.alocacoesHoras = {};
      t.alocacoesHoras[recursoId] = horas;
      aplicadas++;
    });
    this.recalcularAgendamento(p);
    this.persist();
    this.renderTudo();
    this.toast(`Consultor associado a ${aplicadas} tarefa(s).`);
  },
  // Um <input type="date"> dispara "change" assim que o valor fica "completo" — ao escrever o ano
  // dígito a dígito (ex.: "2026"), isso acontece logo no primeiro "2" (ano 0002), muito antes de a
  // pessoa acabar de escrever. Nos campos de data dentro de uma linha de tabela (que se re-desenha
  // a cada "change"), aceitar isso destruía o próprio campo a meio da escrita, tirando-lhe o foco.
  // Usado em toda a app onde se edita uma data em linha — tarefas, registos, faturas, ausências,
  // feriados, pontos de situação, next steps — para ignorar anos claramente incompletos.
  anoDataPlausivel(valor) {
    const ano = parseInt(String(valor).slice(0, 4), 10);
    return !!ano && ano >= 1000;
  },
  atualizarCampoTarefa(id, campo, valor) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, id);
    if (!t) return;
    if (campo === 'inicio') {
      // Mudar o início DESLOCA a tarefa (mantém a duração), como arrastar a barra — em vez de a
      // encurtar/alongar deixando o fim onde estava. Para mudar a duração há "Fim" e "Dias".
      if (!this.anoDataPlausivel(valor)) return;
      const duracao = DateUtil.diffDays(DateUtil.parseISO(t.inicio), DateUtil.parseISO(t.fim));
      this.moverTarefa(id, valor, DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(valor), duracao)));
      return;
    }
    if (campo === 'fim') {
      if (!this.anoDataPlausivel(valor)) return;
      t.fim = valor;
      if (DateUtil.parseISO(t.fim) < DateUtil.parseISO(t.inicio)) t.inicio = t.fim;
    } else if (campo === 'duracao') {
      const dias = Math.max(1, parseInt(valor, 10) || 1);
      // Uma tarefa que segue as predecessoras tem a duração em dias úteis (senão um fim de semana encurtava-a).
      t.fim = t.modoData === 'auto' && t.predecessores.length
        ? Agendamento.fimPorDiasUteis(t.inicio, dias)
        : DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(t.inicio), dias - 1));
    } else if (campo === 'progresso') {
      t.progresso = Math.max(0, Math.min(100, parseInt(valor, 10) || 0));
      if (t.progAuto) { t.progAuto = false; this.toast('% de conclusão passou a manual. Para voltar a calcular pelas horas, usa o botão A.'); }
    } else if (campo === 'nome') {
      this.religarRegistosAoRenomear(p, t, valor);
      t.nome = valor;
    }
    this.recalcularAgendamento(p);
    this.persist();
    this.renderTudo();
  },
  // Renomear uma tarefa nunca pode tirar-lhe as horas. Os registos ligados a ela (tarefaId) seguem o
  // id e só precisam do texto novo; os antigos, só com o nome, ligam-se AGORA (antes de o nome mudar)
  // se o nome antigo identificava uma só tarefa do projeto.
  religarRegistosAoRenomear(p, t, novoNome) {
    const norm = (s) => String(s || '').trim().toLowerCase();
    const antigo = norm(t.nome);
    const unico = antigo !== '' && p.tarefas.filter(x => norm(x.nome) === antigo).length === 1;
    const alterados = [];
    this.state.registos.forEach(r => {
      if (!this.registoPertenceAoProjeto(r, p)) return;
      const campos = {};
      if (!r.tarefaId && unico && norm(r.tarefaNome) === antigo) { r.tarefaId = t.id; campos.tarefa_id = t.id; }
      if (r.tarefaId === t.id && r.tarefaNome !== novoNome) { r.tarefaNome = novoNome; campos.tarefa_nome = novoNome; }
      if (Object.keys(campos).length) alterados.push([r.id, campos]);
    });
    if (!alterados.length) return;
    this.invalidarIndiceRegistos();
    (async () => {
      try { for (const [id, campos] of alterados) await Sync.atualizarRegisto(id, campos); }
      catch (err) { this.toast('Erro ao atualizar o nome da tarefa nos registos: ' + err.message); }
    })();
  },
  // Formatação do rótulo (negrito/itálico/cor) — só o nome inteiro, aplicada na tabela e no Gantt.
  atualizarFormatoTarefa(id, campo, valor) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, id);
    if (!t || !this.possoEditarProjeto(p.id)) return;
    if (campo === 'cor') t.cor = valor || null; else t[campo] = !!valor;
    this.persist();
    this.renderTudo();
  },
  abrirModalFormatoTarefa(id) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, id);
    if (!t) return;
    const html = `
      <label style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" id="fmtNegrito" ${t.negrito ? 'checked' : ''}> Negrito</label>
      <label style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" id="fmtItalico" ${t.italico ? 'checked' : ''}> Itálico</label>
      <label>Cor do texto
        <div style="display:flex;gap:8px;align-items:center;">
          <input type="color" id="fmtCor" value="${t.cor || '#12222f'}" style="width:44px;padding:2px;">
          <button class="btn btn-sm" id="fmtLimparCor">Sem cor</button>
        </div>
      </label>`;
    this.abrirModal(`Formatar — ${t.nome}`, html, { alteracoes: () => false }); // aplica logo, não há nada por guardar
    document.getElementById('fmtNegrito').addEventListener('change', (e) => this.atualizarFormatoTarefa(id, 'negrito', e.target.checked));
    document.getElementById('fmtItalico').addEventListener('change', (e) => this.atualizarFormatoTarefa(id, 'italico', e.target.checked));
    document.getElementById('fmtCor').addEventListener('change', (e) => this.atualizarFormatoTarefa(id, 'cor', e.target.value));
    document.getElementById('fmtLimparCor').addEventListener('click', () => {
      this.atualizarFormatoTarefa(id, 'cor', null);
      document.getElementById('fmtCor').value = '#12222f';
    });
  },
  // ---------- Comentários das tarefas ----------
  // Quem vê o projeto lê e escreve; o autor edita e apaga o seu; Administrador e Gestores do projeto apagam qualquer um
  // (regras em ComentariosLogica). Gravam-se logo, à parte da gravação do projeto (ver Sync.adicionarComentario).
  comentariosDaTarefa(id) { return (this.comentarios && this.comentarios[id]) || []; },
  _comVistoChave(id) { return `gp_com_visto_${this.usuarioAtualId || ''}_${id}`; },
  _comUltimaVista(id) { try { return localStorage.getItem(this._comVistoChave(id)); } catch (e) { return null; } },
  _comMarcarVisto(id) {
    const l = this.comentariosDaTarefa(id);
    if (!l.length) return;
    try { localStorage.setItem(this._comVistoChave(id), l[l.length - 1].criadoEm); } catch (e) { /* sem armazenamento: só perde o "novo" */ }
  },
  // Marca 💬 N na linha da tarefa — só aparece nas tarefas que já têm comentários (para não gastar espaço nas outras);
  // realçada se há algum que ainda não vi. Escrever/abrir comentários faz-se pelo botão da barra de cima.
  marcaComentarios(p, t) {
    if (!Sync.temComentarios || !this.possoVerProjeto(p.id)) return '';
    const l = this.comentariosDaTarefa(t.id);
    if (!l.length) return '';
    const novos = ComentariosLogica.porLer(l, this.usuarioAtualId, this._comUltimaVista(t.id));
    const dica = novos ? `${l.length} comentário(s), ${novos} por ler` : `${l.length} comentário(s)`;
    return `<button class="btn-icon btn-comentarios com-tem${novos ? ' com-novo' : ''}" data-acao="comentarios" title="${escapeAttr(dica)}" style="flex-shrink:0;">💬${l.length}</button>`;
  },
  abrirComentarios(tarefaId) {
    const p = this.projetoAtivo();
    const t = p && this.tarefaPorId(p, tarefaId);
    if (!t || !Sync.temComentarios || !this.possoVerProjeto(p.id)) return;
    this._comTarefaId = tarefaId;
    this._comAEditar = null;
    this.abrirModal(`Comentários — ${t.nome}`, '<div id="comCorpo"></div>', {
      alteracoes: () => { const n = document.getElementById('comNovo'); return !!(n && n.value.trim()) || !!document.querySelector('#comCorpo .com-texto-edicao'); }
    });
    this.renderComentarios();
    this._comMarcarVisto(tarefaId);
    this.renderTabelaTarefas();
    const ta = document.getElementById('comNovo');
    if (ta) ta.focus();
  },
  renderComentarios() {
    const corpo = document.getElementById('comCorpo');
    const p = this.projetoAtivo();
    const id = this._comTarefaId;
    if (!corpo || !p || !id) return;
    const lista = this.comentariosDaTarefa(id);
    const agora = Date.now();
    const admin = this.souAdmin(), gestor = this.souGestorDe(p.id);
    const campoAntigo = document.getElementById('comNovo');
    const rascunho = campoAntigo ? campoAntigo.value : '';
    const itens = lista.map(c => {
      const meu = ComentariosLogica.podeEditar(c, this.usuarioAtualId);
      const cabecalho = `<div class="com-cab"><strong>${escapeHtml(c.autorNome || 'Alguém')}</strong> <span class="com-quando" title="${escapeAttr(new Date(c.criadoEm).toLocaleString('pt-PT'))}">${escapeHtml(ComentariosLogica.quando(c.criadoEm, agora))}${c.editadoEm ? ' · editado' : ''}</span></div>`;
      if (this._comAEditar === c.id) {
        return `<div class="com-item" data-com="${escapeAttr(c.id)}">${cabecalho}
          <textarea class="com-texto-edicao" rows="3" maxlength="${ComentariosLogica.MAX_TEXTO}">${escapeHtml(c.texto)}</textarea>
          <div class="com-acoes"><button class="btn btn-sm btn-primary" data-com-acao="gravar">Guardar</button> <button class="btn btn-sm" data-com-acao="cancelar">Cancelar</button></div></div>`;
      }
      const acoes = [
        meu ? '<button class="btn-icon" data-com-acao="editar" title="Editar o meu comentário">✎</button>' : '',
        ComentariosLogica.podeApagar(c, { userId: this.usuarioAtualId, admin, gestor }) ? '<button class="btn-icon" data-com-acao="apagar" title="Apagar comentário">🗑</button>' : ''
      ].join('');
      return `<div class="com-item${meu ? ' com-meu' : ''}" data-com="${escapeAttr(c.id)}">${cabecalho}<div class="com-texto">${escapeHtml(c.texto)}</div>${acoes ? `<div class="com-acoes">${acoes}</div>` : ''}</div>`;
    }).join('');
    corpo.innerHTML = `
      <div class="com-lista">${itens || '<p class="com-vazio">Ainda sem comentários nesta tarefa.</p>'}</div>
      <label class="com-novo-label">Novo comentário
        <textarea id="comNovo" rows="3" maxlength="${ComentariosLogica.MAX_TEXTO}" placeholder="Escreve aqui… (Ctrl+Enter para comentar)"></textarea>
      </label>
      <div class="com-acoes"><button class="btn btn-primary" id="comEnviar">Comentar</button></div>`;
    document.getElementById('comNovo').value = rascunho;
    document.getElementById('comEnviar').addEventListener('click', () => this.enviarComentario());
    document.getElementById('comNovo').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.enviarComentario(); } });
    corpo.querySelectorAll('[data-com-acao]').forEach(btn => btn.addEventListener('click', () => {
      const item = btn.closest('[data-com]');
      const cid = item && item.dataset.com;
      const acao = btn.dataset.comAcao;
      if (acao === 'editar') { this._comAEditar = cid; this.renderComentarios(); const ta = corpo.querySelector('.com-texto-edicao'); if (ta) ta.focus(); }
      else if (acao === 'cancelar') { this._comAEditar = null; this.renderComentarios(); }
      else if (acao === 'gravar') this.gravarEdicaoComentario(cid, item.querySelector('.com-texto-edicao').value);
      else if (acao === 'apagar') this.apagarComentario(cid);
    }));
  },
  // Corre a ação de rede de um comentário uma de cada vez e só atualiza a janela se ainda for a da mesma tarefa.
  // O texto já escrito no campo "Novo comentário" volta a aparecer (não se perde com um erro de rede, nem ao editar/apagar
  // outro comentário); só fica vazio depois de o comentário novo ser mesmo gravado.
  async _comExecutar(tarefaId, acao, { limpaRascunho } = {}) {
    if (this._comOcupado) return;
    this._comOcupado = true;
    const campo = document.getElementById('comNovo');
    let rascunho = campo ? campo.value : '';
    try { await acao(); if (limpaRascunho) rascunho = ''; }
    catch (err) { this.toast('Não foi possível gravar o comentário: ' + (err.message || err)); }
    finally {
      this._comOcupado = false;
      if (this._comTarefaId === tarefaId && document.getElementById('comCorpo')) {
        this.renderComentarios();
        this._comMarcarVisto(tarefaId);
        const novo = document.getElementById('comNovo');
        if (novo) { novo.value = rascunho; if (limpaRascunho) novo.focus(); }
      }
      this.renderTabelaTarefas();
    }
  },
  enviarComentario() {
    const p = this.projetoAtivo(), tarefaId = this._comTarefaId;
    const ta = document.getElementById('comNovo');
    const texto = ComentariosLogica.limparTexto(ta && ta.value);
    if (!p || !tarefaId || !texto) { this.toast('Escreve o comentário primeiro.'); return; }
    const perfil = this.perfilAtual();
    return this._comExecutar(tarefaId, async () => {
      const c = await Sync.adicionarComentario({ projetoId: p.id, tarefaId, autorUserId: this.usuarioAtualId, autorNome: (perfil && perfil.nome) || '', texto });
      (this.comentarios[tarefaId] = this.comentarios[tarefaId] || []).push(c);
    }, { limpaRascunho: true });
  },
  gravarEdicaoComentario(cid, valor) {
    const tarefaId = this._comTarefaId;
    const atual = this.comentariosDaTarefa(tarefaId).find(c => c.id === cid);
    const texto = ComentariosLogica.limparTexto(valor);
    if (!atual || !ComentariosLogica.podeEditar(atual, this.usuarioAtualId)) return;
    if (!texto) { this.toast('O comentário não pode ficar vazio — usa 🗑 para o apagar.'); return; }
    if (texto === atual.texto) { this._comAEditar = null; this.renderComentarios(); return; }
    return this._comExecutar(tarefaId, async () => {
      const novo = await Sync.editarComentario(cid, texto);
      const l = this.comentarios[tarefaId];
      const i = l.findIndex(c => c.id === cid);
      if (i !== -1) l[i] = novo;
      this._comAEditar = null;
    });
  },
  apagarComentario(cid) {
    const p = this.projetoAtivo(), tarefaId = this._comTarefaId;
    const atual = this.comentariosDaTarefa(tarefaId).find(c => c.id === cid);
    if (!p || !atual || !ComentariosLogica.podeApagar(atual, { userId: this.usuarioAtualId, admin: this.souAdmin(), gestor: this.souGestorDe(p.id) })) return;
    if (!confirm('Apagar este comentário? Não dá para desfazer.')) return;
    return this._comExecutar(tarefaId, async () => {
      await Sync.apagarComentario(cid);
      this.comentarios[tarefaId] = this.comentarios[tarefaId].filter(c => c.id !== cid);
    });
  },

  // Tarefas-folha que dependem (direta ou indiretamente, por predecessoras) da tarefa "id".
  dependentesDe(p, id) {
    const vistos = new Set();
    const fila = [id];
    const folhas = [];
    while (fila.length) {
      const atual = fila.shift();
      p.tarefas.forEach(t => {
        if (vistos.has(t.id) || !t.predecessores.some(pr => pr.id === atual)) return;
        vistos.add(t.id);
        if (!this.temFilhos(p, t.id)) folhas.push(t);
        fila.push(t.id);
      });
    }
    return folhas;
  },
  // "projetoOpt": para mover uma tarefa de um projeto que não é o ativo (ver janela de Alocações).
  moverTarefa(id, novoInicioISO, novoFimISO, projetoOpt) {
    const p = projetoOpt || this.projetoAtivo();
    const t = this.tarefaPorId(p, id);
    if (!t) return;
    // Deslocar a tarefa INTEIRA (mesma duração, início diferente) leva consigo, pelo mesmo número
    // de dias, todas as que dependem dela — mantendo as folgas entre elas. Mudar só um dos lados
    // (redimensionar) é mudar a duração, não atrasar: aí só valem as regras normais das
    // predecessoras (empurrar o que colide, ver relaxarPredecessoras).
    const delta = DateUtil.diffDays(DateUtil.parseISO(t.inicio), DateUtil.parseISO(novoInicioISO));
    const mesmaDuracao = DateUtil.diffDays(DateUtil.parseISO(novoInicioISO), DateUtil.parseISO(novoFimISO)) === DateUtil.diffDays(DateUtil.parseISO(t.inicio), DateUtil.parseISO(t.fim));
    let deslocadas = 0;
    if (this.moverDependentes && delta !== 0 && mesmaDuracao) {
      this.dependentesDe(p, id).forEach(d => {
        if (d.modoData === 'fixa') return; // data fixa: as ligações não a movem
        d.inicio = DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(d.inicio), delta));
        d.fim = DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(d.fim), delta));
        deslocadas++;
      });
    }
    // Mover à mão uma tarefa que segue as predecessoras fixa-lhe a data (senão voltava logo para onde estava).
    const ficouFixa = t.modoData === 'auto' && t.predecessores.length > 0 && novoInicioISO !== t.inicio;
    if (ficouFixa) t.modoData = 'fixa';
    t.inicio = novoInicioISO;
    t.fim = novoFimISO;
    this.recalcularAgendamento(p);
    this.persist();
    this.renderTudo();
    const avisos = [];
    if (deslocadas) avisos.push(`${deslocadas} tarefa(s) dependente(s) também deslocada(s) ${Math.abs(delta)} dia(s).`);
    if (ficouFixa) avisos.push(`📌 "${t.nome}" passou a data fixa (moveste-a à mão). Em Predecessoras podes voltar a "Segue as predecessoras".`);
    if (avisos.length) this.toast(avisos.join(' '));
  },

  // ---------- Predecessoras ----------
  wouldCreateCycle(p, taskId, novoPredId) {
    const visitados = new Set();
    const fila = [taskId];
    while (fila.length) {
      const atual = fila.shift();
      if (atual === novoPredId) return true;
      if (visitados.has(atual)) continue;
      visitados.add(atual);
      p.tarefas.forEach(t => {
        if (t.predecessores.some(pr => pr.id === atual)) fila.push(t.id);
      });
    }
    return false;
  },
  // "modoData" (opcional): 'auto' | 'fixa' | null — define o modo de data da tarefa antes de reagendar.
  adicionarPredecessor(taskId, predId, tipo, atraso, modoData) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, taskId);
    if (!t || taskId === predId) return false;
    if (this.wouldCreateCycle(p, taskId, predId)) { this.toast('Isso criaria uma dependência circular.'); return false; }
    const existente = t.predecessores.find(pr => pr.id === predId);
    if (existente) { existente.tipo = tipo; existente.atraso = atraso; }
    else t.predecessores.push({ id: predId, tipo, atraso });
    if (modoData !== undefined) t.modoData = modoData;
    this.recalcularAgendamento(p);
    this.persist();
    return true;
  },
  // Cria uma ligação a partir da interface (janela de Predecessoras ou arrastar no Gantt). A primeira ligação de uma
  // tarefa sem modo passa-a para "segue as predecessoras"; se isso a mudar de data, pergunta primeiro.
  ligarTarefas(taskId, predId, tipo, atraso) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, taskId);
    if (!t || taskId === predId) return false;
    if (this.wouldCreateCycle(p, taskId, predId)) { this.toast('Isso criaria uma dependência circular.'); return false; }
    let modo; // undefined = não mexe no modo
    if (!t.predecessores.length && !t.modoData) {
      modo = 'auto';
      const alvo = Agendamento.alvoAuto(t, this.mapaTarefas(p), this.feriadosSet(), [{ id: predId, tipo, atraso }]);
      if (alvo && (alvo.inicio !== t.inicio || alvo.fim !== t.fim)) {
        const d = iso => PessoasLogica.dataPT(iso);
        const ok = confirm(`Alinhar "${t.nome}" com a predecessora?\n\nPassa de ${d(t.inicio)} para ${d(alvo.inicio)} (dia útil seguinte).\n\nOK = alinhar (a tarefa passa a seguir as predecessoras)\nCancelar = manter ${d(t.inicio)} (a tarefa fica com data fixa 📌)`);
        if (!ok) modo = 'fixa';
      }
    }
    return this.adicionarPredecessor(taskId, predId, tipo, atraso, modo);
  },
  // Muda o modo de data de uma tarefa. Devolve false se a pessoa desistir (ao passar a automático pergunta, se mudar a data).
  definirModoData(taskId, modo) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, taskId);
    if (!t) return false;
    const novo = modo === 'auto' || modo === 'fixa' ? modo : null;
    if (novo === (t.modoData || null)) return true;
    if (novo === 'auto' && t.predecessores.length) {
      const alvo = Agendamento.alvoAuto(t, this.mapaTarefas(p), this.feriadosSet());
      const d = iso => PessoasLogica.dataPT(iso);
      if (alvo && (alvo.inicio !== t.inicio || alvo.fim !== t.fim)
        && !confirm(`"${t.nome}" passa de ${d(t.inicio)}–${d(t.fim)} para ${d(alvo.inicio)}–${d(alvo.fim)} (dia útil seguinte às predecessoras). Continuar?`)) return false;
    }
    t.modoData = novo;
    this.recalcularAgendamento(p);
    this.persist();
    return true;
  },
  removerPredecessor(taskId, predId) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, taskId);
    if (!t) return;
    t.predecessores = t.predecessores.filter(pr => pr.id !== predId);
    this.recalcularAgendamento(p);
    this.persist();
  },

  // ---------- Recursos (central) ----------
  // "+ Pessoa" e "Editar" abrem a mesma janela (formulário). A pessoa nova só é criada ao Guardar — cancelar não deixa nada.
  adicionarRecurso() { this.abrirModalPessoa(null); },
  abrirModalPessoa(id) {
    const existente = id ? this.state.recursos.find(x => x.id === id) : null;
    if (id && !existente) return;
    const novo = !existente;
    const r = existente || Object.assign(this.novoRecursoObj('', '', 0, 0, null, ''), { nome: '' }); // novoRecursoObj poria 'Recurso' num nome vazio e saltava a validação
    const perfil = existente ? this.state.utilizadores.find(u => u.recursoId === r.id) : null;
    const opcoesEquipas = '<option value="">Sem equipa</option>' + this.state.equipas.map(eq => `<option value="${escapeAttr(eq.id)}">${escapeHtml(eq.nome)}</option>`).join('');
    // Nível no CRM (só o Administrador o muda). Quem é diretor ou líder tem sempre acesso: escolhe-se só entre ver e editar.
    const crmVia = existente ? PessoasLogica.acessoCrm(r, this.state) : null;
    const crmEditavel = !!existente && this.souAdmin() && crmVia !== 'admin';
    const crmNivel = (existente && PessoasLogica.nivelCrm(r, this.state)) || 'nao';
    const semSqlCrm = typeof Sync !== 'undefined' && Sync.temCrmAcesso === false;
    const opcoesCrm = (crmVia === 'cargo' ? [] : [['nao', 'Sem acesso']]).concat([['ver', 'Só ver — consulta, não altera'], ['editar', 'Editar']])
      .map(([v, t]) => `<option value="${v}"${v === crmNivel ? ' selected' : ''}>${t}</option>`).join('');
    const html = `
      <label><span class="rotulo-campo"><span class="obrig">*</span> Nome</span>
        <input type="text" id="pessoaNome" value="${escapeAttr(r.nome)}" autocomplete="off" spellcheck="false">
      </label>
      <div class="row-2">
        <label>Email <input type="text" id="pessoaEmail" value="${escapeAttr(r.email || '')}" placeholder="email@exemplo.com" autocomplete="off" spellcheck="false"></label>
        <label>Cargo <input type="text" id="pessoaPapel" value="${escapeAttr(r.papel || '')}" autocomplete="off"></label>
      </div>
      <label>Equipa <select id="pessoaEquipa">${opcoesEquipas}</select></label>
      <div class="row-2">
        <label>Preço custo (€/h) <input type="number" id="pessoaCusto" min="0" step="0.5" value="${r.precoCusto}"></label>
        <label>Preço venda (€/h) <input type="number" id="pessoaVenda" min="0" step="0.5" value="${r.precoVenda}"></label>
      </div>
      <p class="hint" style="margin:0;">Margem bruta: <b id="pessoaMargem"></b></p>
      ${perfil ? `<label>Acesso à plataforma
        <select id="pessoaAcesso"><option value="user" ${perfil.papel === 'user' ? 'selected' : ''}>Utilizador</option><option value="admin" ${perfil.papel === 'admin' ? 'selected' : ''}>Administrador</option></select>
      </label>` : ''}
      <label style="flex-direction:row;align-items:center;gap:8px;">
        <input type="checkbox" id="pessoaPiloto" ${r.pilotoLembretes ? 'checked' : ''}>
        <span>Recebe os lembretes automáticos por email <span class="hint">(enquanto o Modo piloto estiver ligado em Configurações → Definições)</span></span>
      </label>
      ${crmVia === 'admin' ? '<p class="hint" style="margin:0;">✔ Comercial (CRM): como Administrador, vê e edita.</p>' : ''}
      ${crmEditavel ? `<label><span class="rotulo-campo">Comercial (CRM) <span class="nota">${semSqlCrm ? '— corre primeiro supabase/crm_acesso_pessoas.sql no Supabase' : (crmVia === 'cargo' ? '— tem acesso pelo cargo' : '— só quem edita pode ser responsável por oportunidades, contas e tarefas')}</span></span>
        <select id="pessoaCrm"${semSqlCrm ? ' disabled' : ''}>${opcoesCrm}</select>
      </label>` : ''}
      ${novo ? '<p class="hint" style="margin:0;">O acesso ao CRM e à plataforma definem-se depois de a pessoa existir (o acesso à plataforma, só quando criar conta).</p>' : ''}
      <div class="barra-guardar">
        <span id="pessoaMsg" class="hint barra-msg"></span>
        <button class="btn btn-primary" id="btnPessoaGuardar" data-guardar>${novo ? 'Criar pessoa' : 'Guardar'}</button>
        <button class="btn" id="btnPessoaCancelar">Cancelar</button>
      </div>`;
    this.abrirModal(novo ? 'Nova pessoa' : `Editar — ${r.nome}`, html);
    const corpo = this.els.modalCorpo;
    const q = sel => corpo.querySelector(sel);
    const inpNome = q('#pessoaNome'), inpEmail = q('#pessoaEmail'), inpCusto = q('#pessoaCusto'), inpVenda = q('#pessoaVenda');
    const msg = q('#pessoaMsg');
    q('#pessoaEquipa').value = r.equipaId || '';
    this.bloquearPreenchimentoAutomatico(inpNome);
    this.bloquearPreenchimentoAutomatico(inpEmail);
    const erro = (t, campo) => { msg.style.color = 'var(--vermelho)'; msg.textContent = t; if (campo) campo.focus(); };
    const margem = () => {
      const c = parseFloat(inpCusto.value) || 0, v = parseFloat(inpVenda.value) || 0;
      q('#pessoaMargem').textContent = v ? `${((v - c) / v * 100).toFixed(1)}%` : '—';
    };
    inpCusto.addEventListener('input', margem);
    inpVenda.addEventListener('input', margem);
    margem();
    inpNome.focus();
    q('#btnPessoaCancelar').addEventListener('click', () => this.fecharModal());
    q('#btnPessoaGuardar').addEventListener('click', async () => {
      const nome = inpNome.value.trim();
      const email = inpEmail.value.trim();
      if (!nome) return erro('Indica o nome.', inpNome);
      if (email) {
        const outra = this.state.recursos.find(x => x.id !== r.id && (x.email || '').trim().toLowerCase() === email.toLowerCase());
        if (outra) return erro(`O email ${email} já está associado a ${outra.nome}.`, inpEmail);
      }
      const equipaId = q('#pessoaEquipa').value || null;
      if (existente && equipaId !== (r.equipaId || null)) this.registarMudancaEquipa(r, equipaId);
      r.nome = nome;
      r.email = email;
      r.papel = q('#pessoaPapel').value.trim();
      r.equipaId = equipaId;
      r.precoCusto = parseFloat(inpCusto.value) || 0;
      r.precoVenda = parseFloat(inpVenda.value) || 0;
      r.pilotoLembretes = q('#pessoaPiloto').checked;
      if (novo && !this.state.recursos.includes(r)) this.state.recursos.push(r); // (duplo clique em Guardar não cria duas)
      this.persist();
      // Acesso à plataforma e ao CRM gravam-se à parte (direto na base de dados), só se mudaram.
      const selAcesso = q('#pessoaAcesso');
      const erros = [];
      if (selAcesso && perfil && selAcesso.value !== perfil.papel) {
        if (perfil.id === this.usuarioAtualId && selAcesso.value !== 'admin' && !confirm('Vais remover o teu próprio papel de Administrador. Continuar?')) {
          selAcesso.value = perfil.papel;
        } else {
          try { await Sync.atualizarUtilizador(perfil.id, { papel: selAcesso.value }); perfil.papel = selAcesso.value; }
          catch (err) { erros.push('acesso: ' + err.message); }
        }
      }
      const selCrm = q('#pessoaCrm');
      if (selCrm && !selCrm.disabled && selCrm.value !== crmNivel) {
        // Pelo cargo o acesso já existe: não se mexe na marca de acesso atribuído, só no "Só ver".
        const acesso = crmVia === 'cargo' ? !!r.crmAcesso : selCrm.value !== 'nao', soVer = selCrm.value === 'ver';
        try { await Sync.definirAcessoCrm(r.id, acesso, soVer); r.crmAcesso = acesso; r.crmSoVer = soVer; }
        catch (err) { erros.push('CRM: ' + err.message); }
      }
      this.fecharModal();
      this.renderTudo();
      this.toast(erros.length ? `${nome} guardada, mas não foi possível gravar o ${erros.join('; ')}` : (novo ? `${nome} criada.` : `${nome} atualizada.`));
    });
  },
  // ---------- Pessoas inativas (saídas) — regras em js/pessoas-logica.js ----------
  // Nunca se apaga uma pessoa que saiu: marca-se inativa (ver abrirModalSaidaPessoa). Inativa só tira
  // a pessoa do que é FUTURO (listas de escolha, capacidade, lembretes, acesso); o histórico fica.
  recursoInativo(r) { return PessoasLogica.estaInativo(r, DateUtil.todayISO()); },
  recursosAtivos(lista) { return (lista || this.state.recursos).filter(r => !this.recursoInativo(r)); },
  // <option>s de pessoas para atribuir (líder, diretor…): só as ativas — mais a atualmente escolhida,
  // mesmo inativa, para o <select> não a "perder" nem mostrar outra por engano.
  opcoesRecursos(vazio, valorAtual) {
    const lista = this.state.recursos.filter(r => !this.recursoInativo(r) || r.id === valorAtual);
    return (vazio ? `<option value="">${escapeHtml(vazio)}</option>` : '') +
      lista.map(r => `<option value="${escapeAttr(r.id)}">${escapeHtml(r.nome)}${this.recursoInativo(r) ? ' (inativa)' : ''}</option>`).join('');
  },
  // Igual, para o Gestor de Projeto (só quem tem conta — "utilizadores").
  opcoesGestorProjeto(vazio, valorAtual) {
    const inativo = u => this.recursoInativo(this.state.recursos.find(r => r.id === u.recursoId));
    const lista = this.state.utilizadores.filter(u => !inativo(u) || u.recursoId === valorAtual);
    return `<option value="">${escapeHtml(vazio)}</option>` +
      lista.map(u => `<option value="${escapeAttr(u.recursoId || '')}">${escapeHtml(u.nome || u.email)}${inativo(u) ? ' (inativa)' : ''}</option>`).join('');
  },
  // Escolha dos gestores de um projeto (só o Administrador): marca-se quem gere; o primeiro marcado,
  // pela ordem da lista abaixo, fica como principal. Todos têm os mesmos poderes sobre o projeto.
  abrirModalGestoresProjeto(projetoId) {
    const p = this.state.projetos[projetoId];
    if (!p || !this.souAdmin()) return;
    const atuais = this.gestoresDoProjeto(p);
    const inativo = u => this.recursoInativo(this.state.recursos.find(r => r.id === u.recursoId));
    const pessoas = this.state.utilizadores
      .filter(u => u.recursoId && (!inativo(u) || atuais.includes(u.recursoId)))
      .sort((a, b) => (a.nome || a.email || '').localeCompare(b.nome || b.email || '', 'pt'));
    const semSql = typeof Sync !== 'undefined' && Sync.temGestorIds === false;
    const html = `
      <p class="hint" style="margin:0 0 8px;">${escapeHtml(this.rotuloProjetoCompleto(p))}</p>
      ${semSql ? '<p class="hint" style="color:var(--vermelho);margin:0 0 8px;">Para ter mais do que um gestor, corre primeiro supabase/projeto_gestores.sql no Supabase. Até lá só o primeiro marcado fica guardado.</p>' : ''}
      <div style="display:flex;flex-direction:column;max-height:50vh;overflow:auto;border:1px solid var(--cinza-300);border-radius:8px;padding:4px;">
        ${pessoas.map(u => `<label class="multi-op" style="flex-direction:row;justify-content:flex-start;"><input type="checkbox" data-gestor="${escapeAttr(u.recursoId)}" ${atuais.includes(u.recursoId) ? 'checked' : ''}> ${escapeHtml(u.nome || u.email)}${inativo(u) ? ' (inativa)' : ''}</label>`).join('')}
      </div>
      <p class="hint" style="margin:8px 0 0;">Todos os gestores marcados têm os mesmos poderes sobre o projeto. Desmarca todos para ficar sem gestor.</p>
      <div class="barra-guardar"><button class="btn btn-primary" id="btnGuardarGestores" data-guardar>Guardar</button></div>`;
    this.abrirModal('Gestores do projeto', html);
    this.els.modalCorpo.querySelector('#btnGuardarGestores').addEventListener('click', () => {
      const marcados = new Set([...this.els.modalCorpo.querySelectorAll('input[data-gestor]:checked')].map(cb => cb.dataset.gestor));
      // Mantém a ordem atual (o principal continua a ser o mesmo) e acrescenta os novos no fim.
      const lista = [...atuais.filter(id => marcados.has(id)), ...[...marcados].filter(id => !atuais.includes(id))];
      PessoasLogica.definirGestores(p, lista);
      this.fecharModal();
      this.persist();
      this.renderProjetoSelect();
      this.renderTudo();
      this.toast(lista.length ? `Gestores: ${this.nomesGestoresProjeto(p)}.` : 'O projeto ficou sem gestor.');
    });
  },
  eliminarRecurso(id) {
    const alvo = this.state.recursos.find(r => r.id === id);
    // Apagar uma pessoa apaga em cascata as ausências, o histórico de equipas e as atribuições, e deixa
    // as horas já registadas sem pessoa — por isso só é possível para quem nunca teve nada. Quem saiu
    // da empresa marca-se como inativa (botão "Saída").
    if (alvo) {
      const { pode, historico: h } = PessoasLogica.podeEliminar(this.state, alvo);
      if (!pode) {
        const partes = [];
        if (h.registos) partes.push(`${h.registos} registo(s) de horas`);
        if (h.tarefas) partes.push(`${h.tarefas} tarefa(s)`);
        if (h.ausencias) partes.push(`${h.ausencias} ausência(s)`);
        if (h.geridos) partes.push(`${h.geridos} projeto(s) que gere`);
        if (h.lidera) partes.push('liderança de equipa/departamento');
        if (h.nextSteps) partes.push(`${h.nextSteps} next step(s)`);
        if (h.conta) partes.push('conta de acesso');
        if (h.mudancasEquipa) partes.push('histórico de equipas');
        alert(`Não se elimina ${alvo.nome}: tem histórico (${partes.join(', ')}).\n\nSe a pessoa saiu da empresa, usa o botão "Saída" em Pessoas — fica inativa, deixa de aparecer nas listas e perde o acesso, mas o histórico mantém-se.`);
        return;
      }
    }
    const temConta = this.state.utilizadores.some(u => u.recursoId === id);
    const aviso = temConta
      ? 'Esta pessoa tem conta de acesso à plataforma — eliminar apaga também o acesso dela (fica sem papel de Administrador/Utilizador). A conta de login em si mantém-se, mas passa a ficar "órfã" até recriares o registo. Eliminar mesmo assim?'
      : 'Eliminar este consultor? Será removido de todas as tarefas e ausências onde está associado.';
    if (!confirm(aviso)) return;
    this.state.recursos = this.state.recursos.filter(r => r.id !== id);
    this.state.ausencias = this.state.ausencias.filter(a => a.recursoId !== id);
    this.state.utilizadores = this.state.utilizadores.filter(u => u.recursoId !== id);
    this.state.historicoEquipas = (this.state.historicoEquipas || []).filter(h => h.recursoId !== id);
    Object.values(this.state.projetos).forEach(p => {
      p.tarefas.forEach(t => { t.recursoIds = t.recursoIds.filter(rid => rid !== id); });
    });
    this.persist();
    this.renderTudo();
  },
  // ---------- Fase 3: gestão de projetos e liderança de quem sai ----------
  // Quem decide o novo Gestor de Projeto de alguém que sai: o Administrador ou o superior direto (o Team Leader da equipa da
  // pessoa, ou o Diretor do departamento) — nunca a própria pessoa. A liderança de equipa/departamento é só do Administrador.
  podeDecidirGestorDe(r) {
    if (!r) return false;
    if (this.souAdmin()) return true;
    if (this.perfilAtual()?.recursoId === r.id) return false;
    return !!r.equipaId && this.souLiderDe(r.equipaId);
  },
  saidasPorResolverLista() {
    return PessoasLogica.saidasPorResolver(this.state, {
      admin: this.souAdmin(),
      podeEditarProjeto: pid => this.possoEditarProjeto(pid),
      podeDecidirGestor: r => this.podeDecidirGestorDe(r)
    }, DateUtil.todayISO());
  },
  // <optgroup>s de pessoas candidatas a um cargo (ativas, sem saída marcada, com conta); a equipa de quem sai primeiro.
  opcoesCandidatosCargo(deId) {
    const hoje = DateUtil.todayISO();
    const de = this.state.recursos.find(r => r.id === deId) || {};
    const grupos = new Map();
    this.state.recursos.filter(r => !PessoasLogica.candidatoACargo(this.state, r.id, deId, hoje))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt')).forEach(r => {
        const eq = this.state.equipas.find(x => x.id === r.equipaId);
        const chave = eq ? eq.nome : 'Sem equipa';
        if (!grupos.has(chave)) grupos.set(chave, { primeiro: !!eq && eq.id === de.equipaId, itens: [] });
        grupos.get(chave).itens.push(r);
      });
    const html = [...grupos.entries()].sort((a, b) => (b[1].primeiro - a[1].primeiro) || a[0].localeCompare(b[0], 'pt'))
      .map(([nome, g]) => `<optgroup label="${escapeAttr(nome)}">${g.itens.map(r => `<option value="p:${escapeAttr(r.id)}">${escapeHtml(r.nome)}</option>`).join('')}</optgroup>`).join('');
    return { html, total: [...grupos.values()].reduce((n, g) => n + g.itens.length, 0) };
  },
  // Regista no histórico (tabela pessoas_substituicoes) e avisa se a tabela ainda não existir.
  async registarCargosNoHistorico(linhas) {
    try { await Sync.registarSubstituicoes(linhas); return ''; }
    catch (err) { return /pessoas_substituicoes|does not exist|schema cache/i.test(err.message || '') ? ' Atenção: o registo não ficou guardado (corre supabase/pessoas_substituicoes.sql).' : ` Atenção: o registo não ficou guardado (${err.message}).`; }
  },
  abrirModalNovoGestor(deId, aoConcluir) {
    const de = this.state.recursos.find(r => r.id === deId);
    if (!de) return;
    if (!this.podeDecidirGestorDe(de)) { this.toast('Só o Administrador ou o superior desta pessoa (Team Leader/Diretor) indica o novo Gestor de Projeto.'); return; }
    const projetos = Object.values(this.state.projetos).filter(p => this.ehGestorDoProjeto(p, deId));
    if (!projetos.length) { this.toast(`${de.nome} não é Gestor de nenhum projeto.`); return; }
    const cand = this.opcoesCandidatosCargo(deId);
    if (!cand.total) { this.toast('Não há outras pessoas ativas, com conta na plataforma, para ficar com os projetos.'); return; }
    const linhas = projetos.map(p => `
      <tr data-projeto="${escapeAttr(p.id)}">
        <td>${escapeHtml(this.rotuloProjetoCompleto(p))}${p.ativo === false ? ' <span class="badge-suspenso">Suspenso</span>' : ''}</td>
        <td><select data-escolha><option value="manter">Manter com ${escapeHtml(de.nome)}</option>${cand.html}</select></td>
      </tr>`).join('');
    this.abrirModal(`Novo Gestor — projetos de ${de.nome}`, `
      <p class="pagina-sub" style="margin-top:0;"><b>${escapeHtml(de.nome)}</b> — ${escapeHtml(PessoasLogica.rotuloEstado(de, DateUtil.todayISO()))}. Quem fica Gestor passa a poder editar o projeto, as tarefas, os next steps e a faturação, como tinha ${escapeHtml(de.nome)}. Só aparecem pessoas ativas com conta na plataforma.</p>
      <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;margin:8px 0;">
        <label style="margin:0;flex:1;min-width:200px;"><span class="rotulo-campo">Passar todos para</span>
          <select id="gestorTodos"><option value="">Escolhe a pessoa…</option>${cand.html}</select></label>
        <button class="btn btn-sm" id="btnGestorTodos">Aplicar a todos os projetos</button>
      </div>
      <div class="table-scroll" style="max-height:44vh;overflow:auto;">
        <table class="tabela-crud" style="width:100%;"><thead><tr><th>Projeto</th><th>Novo Gestor</th></tr></thead><tbody>${linhas}</tbody></table>
      </div>
      <p id="gestorMsg" class="hint" style="margin:10px 0 0;min-height:16px;"></p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
        <button class="btn btn-primary" id="btnGestorAplicar">Aplicar</button>
        <button class="btn" id="btnGestorCancelar">Cancelar</button>
      </div>`);
    const corpo = this.els.modalCorpo;
    const msg = corpo.querySelector('#gestorMsg');
    const erro = t => { msg.style.color = 'var(--vermelho)'; msg.textContent = t; };
    corpo.querySelector('#btnGestorTodos').addEventListener('click', () => {
      const v = corpo.querySelector('#gestorTodos').value;
      if (!v) return erro('Escolhe primeiro a pessoa que fica Gestor.');
      corpo.querySelectorAll('select[data-escolha]').forEach(s => { s.value = v; });
      msg.textContent = '';
    });
    corpo.querySelector('#btnGestorCancelar').addEventListener('click', () => { this.fecharModal(); if (aoConcluir) aoConcluir(); });
    corpo.querySelector('#btnGestorAplicar').addEventListener('click', async () => {
      const escolhas = {};
      corpo.querySelectorAll('tr[data-projeto]').forEach(tr => {
        const v = tr.querySelector('select[data-escolha]').value;
        if (v !== 'manter') escolhas[tr.dataset.projeto] = v.slice(2);
      });
      const plano = PessoasLogica.planearNovosGestores(this.state, deId, escolhas, { hojeISO: DateUtil.todayISO() });
      if (plano.erros.length) return erro(plano.erros.join(' '));
      if (!plano.ops.length) return erro('Escolhe o novo Gestor em pelo menos um projeto.');
      if (!confirm(`${plano.ops.length} projeto(s) mudam de Gestor. Confirmas?`)) return;
      const registo = PessoasLogica.aplicarNovosGestores(this.state, plano, deId, this.perfilAtual()?.recursoId);
      this.persist();
      this.fecharModal();
      this.renderProjetoSelect();
      this.renderTudo();
      const aviso = await this.registarCargosNoHistorico(registo);
      this.toast(`Feito: ${plano.ops.length} projeto(s) com novo Gestor.${aviso}`);
      if (aoConcluir) aoConcluir();
    });
  },
  abrirModalNovaLideranca(deId, aoConcluir) {
    const de = this.state.recursos.find(r => r.id === deId);
    if (!de) return;
    if (!this.souAdmin()) { this.toast('Só o Administrador indica o novo líder de equipa ou diretor de departamento.'); return; }
    const equipas = this.state.equipas.filter(e => e.liderId === deId);
    const departamentos = this.state.departamentos.filter(d => d.diretorId === deId);
    if (!equipas.length && !departamentos.length) { this.toast(`${de.nome} não lidera nenhuma equipa nem dirige nenhum departamento.`); return; }
    const cand = this.opcoesCandidatosCargo(deId);
    if (!cand.total) { this.toast('Não há outras pessoas ativas, com conta na plataforma, para ficar com o cargo.'); return; }
    const sel = `<select data-escolha><option value="manter">Manter com ${escapeHtml(de.nome)}</option>${cand.html}</select>`;
    this.abrirModal(`Nova liderança — ${de.nome}`, `
      <p class="pagina-sub" style="margin-top:0;"><b>${escapeHtml(de.nome)}</b> — ${escapeHtml(PessoasLogica.rotuloEstado(de, DateUtil.todayISO()))}. Quem fica com o cargo herda os privilégios dele: gestão de horas, alocações, capacidade, férias e viaturas da equipa (Team Leader) ou do departamento (Diretor). Só aparecem pessoas ativas com conta.</p>
      <table class="tabela-crud" style="width:100%;"><thead><tr><th>Cargo</th><th>Quem fica</th></tr></thead><tbody>
        ${equipas.map(e => `<tr data-equipa="${escapeAttr(e.id)}"><td>Líder da equipa <b>${escapeHtml(e.nome)}</b></td><td>${sel}</td></tr>`).join('')}
        ${departamentos.map(d => `<tr data-departamento="${escapeAttr(d.id)}"><td>Diretor do departamento <b>${escapeHtml(d.nome)}</b></td><td>${sel}</td></tr>`).join('')}
      </tbody></table>
      <p id="lidMsg" class="hint" style="margin:10px 0 0;min-height:16px;"></p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
        <button class="btn btn-primary" id="btnLidAplicar">Aplicar</button>
        <button class="btn" id="btnLidCancelar">Cancelar</button>
      </div>`);
    const corpo = this.els.modalCorpo;
    const msg = corpo.querySelector('#lidMsg');
    const erro = t => { msg.style.color = 'var(--vermelho)'; msg.textContent = t; };
    corpo.querySelector('#btnLidCancelar').addEventListener('click', () => { this.fecharModal(); if (aoConcluir) aoConcluir(); });
    corpo.querySelector('#btnLidAplicar').addEventListener('click', async () => {
      const escolhas = { equipas: {}, departamentos: {} };
      corpo.querySelectorAll('tr[data-equipa]').forEach(tr => { const v = tr.querySelector('select').value; if (v !== 'manter') escolhas.equipas[tr.dataset.equipa] = v.slice(2); });
      corpo.querySelectorAll('tr[data-departamento]').forEach(tr => { const v = tr.querySelector('select').value; if (v !== 'manter') escolhas.departamentos[tr.dataset.departamento] = v.slice(2); });
      const plano = PessoasLogica.planearNovaLideranca(this.state, deId, escolhas, { hojeISO: DateUtil.todayISO() });
      if (plano.erros.length) return erro(plano.erros.join(' '));
      const n = plano.equipas.length + plano.departamentos.length;
      if (!n) return erro('Escolhe quem fica em pelo menos um cargo.');
      if (!confirm(`${n} cargo(s) de liderança mudam de pessoa. Confirmas?`)) return;
      const registo = PessoasLogica.aplicarNovaLideranca(this.state, plano, deId, this.perfilAtual()?.recursoId);
      this.persist();
      this.fecharModal();
      this.renderTudo();
      const aviso = await this.registarCargosNoHistorico(registo);
      this.toast(`Feito: ${n} cargo(s) de liderança com nova pessoa.${aviso}`);
      if (aoConcluir) aoConcluir();
    });
  },
  // Cartão do Início e sino: saídas de pessoas (a sair ou já inativas) com algo que ESTE utilizador pode resolver.
  htmlCartaoSaidas(itens) {
    return itens.map(it => {
      const linhas = [];
      it.trabalho.forEach(t => linhas.push(`<div class="dash-linha dash-linha-link" data-saida="trabalho|${escapeAttr(it.pessoa.id)}|${escapeAttr(t.projetoId)}">
        <span class="dash-linha-principal">${escapeHtml(this.montarRotuloProjeto(t.cliente, t.nome, t.idInterno))}</span>
        <span class="dash-linha-sub">${t.tarefas} tarefa(s)${t.nextSteps ? `, ${t.nextSteps} next step(s)` : ''} por passar →</span></div>`));
      if (it.gestor.length) linhas.push(`<div class="dash-linha dash-linha-link" data-saida="gestor|${escapeAttr(it.pessoa.id)}|">
        <span class="dash-linha-principal">${it.gestor.length} projeto(s) que gere</span><span class="dash-linha-sub">escolher novo Gestor →</span></div>`);
      const nl = it.lideranca.equipas.length + it.lideranca.departamentos.length;
      if (nl) linhas.push(`<div class="dash-linha dash-linha-link" data-saida="lideranca|${escapeAttr(it.pessoa.id)}|">
        <span class="dash-linha-principal">${[...it.lideranca.equipas.map(e => 'Líder da ' + e.nome), ...it.lideranca.departamentos.map(d => 'Diretor de ' + d.nome)].map(escapeHtml).join(', ')}</span><span class="dash-linha-sub">indicar quem fica →</span></div>`);
      return `<div style="margin-bottom:10px;"><b>${escapeHtml(it.pessoa.nome)}</b> <span class="badge-estado-pessoa ${it.pessoa.estado}">${escapeHtml(it.pessoa.rotulo)}</span>${linhas.join('')}</div>`;
    }).join('');
  },

  // ---------- Substituição de uma pessoa num projeto (Administrador ou Gestor do projeto) ----------
  // Passa o trabalho POR FAZER de "deId" neste projeto para outra pessoa (ou deixa-o por atribuir) — em bloco
  // ("Passar tudo para…") ou linha a linha. Só passa o remanescente das horas previstas; o que a pessoa já
  // registou fica com ela, e o registo de cada passagem fica guardado (pessoas_substituicoes). As regras estão
  // em PessoasLogica.planearSubstituicao/aplicarSubstituicao (testadas).
  abrirModalSubstituirPessoa(projetoId, deId, aoConcluir) {
    const p = this.state.projetos[projetoId];
    const de = this.state.recursos.find(r => r.id === deId);
    if (!p || !de) return;
    if (!this.possoEditarProjeto(projetoId)) { this.toast('Só o Administrador ou o Gestor deste projeto pode passar trabalho para outra pessoa.'); return; }
    const hoje = DateUtil.todayISO();
    const opcoesCalc = {
      horasRegistadas: (pr, t, rid) => this.horasJaRegistadasTarefa(pr, t, rid),
      pendente: pp => this.proximoPassoPendente(pp)
    };
    const pend = PessoasLogica.pendencias(this.state, deId, opcoesCalc);
    const tarefas = pend.tarefas.filter(t => t.projetoId === projetoId);
    const nextSteps = pend.nextSteps.filter(n => n.projetoId === projetoId);
    if (!tarefas.length && !nextSteps.length) { this.toast(`${de.nome} não tem trabalho por fazer neste projeto.`); return; }
    // Candidatos: só pessoas ativas e sem saída marcada; a equipa da pessoa que sai vem primeiro.
    const candidatos = this.state.recursos.filter(r => r.id !== deId && PessoasLogica.estado(r, hoje) === 'ativo');
    const grupos = new Map();
    candidatos.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt')).forEach(r => {
      const eq = this.state.equipas.find(x => x.id === r.equipaId);
      const chave = eq ? eq.nome : 'Sem equipa';
      if (!grupos.has(chave)) grupos.set(chave, { primeiro: !!eq && eq.id === de.equipaId, itens: [] });
      grupos.get(chave).itens.push(r);
    });
    const opcoesPessoas = [...grupos.entries()].sort((a, b) => (b[1].primeiro - a[1].primeiro) || a[0].localeCompare(b[0], 'pt'))
      .map(([nome, g]) => `<optgroup label="${escapeAttr(nome)}">${g.itens.map(r => `<option value="p:${escapeAttr(r.id)}">${escapeHtml(r.nome)}</option>`).join('')}</optgroup>`).join('');
    if (!candidatos.length) { this.toast('Não há outras pessoas ativas para ficar com o trabalho.'); return; }
    const linhaTarefa = t => `
      <tr data-tarefa="${escapeAttr(t.tarefaId)}">
        <td>${escapeHtml(t.tarefaNome)}</td>
        <td style="white-space:nowrap;">${escapeHtml(DateUtil.formatShort(DateUtil.parseISO(t.inicio)))} → ${escapeHtml(DateUtil.formatShort(DateUtil.parseISO(t.fim)))}</td>
        <td style="text-align:right;white-space:nowrap;">${t.restantes} h <span class="hint">de ${t.previstas} (feitas: ${t.registadas})</span></td>
        <td><select data-escolha><option value="manter">Manter com ${escapeHtml(de.nome)}</option><option value="remover">Deixar por atribuir</option>${opcoesPessoas}</select></td>
      </tr>`;
    const linhaNext = n => `
      <tr data-nextstep="${escapeAttr(n.ppId)}">
        <td colspan="3">${escapeHtml(n.descricao || '(sem descrição)')}${n.dataPrevista ? ` <span class="hint">até ${escapeHtml(DateUtil.formatShort(DateUtil.parseISO(n.dataPrevista)))}</span>` : ''}</td>
        <td><select data-escolha><option value="manter">Manter com ${escapeHtml(de.nome)}</option>${opcoesPessoas}</select></td>
      </tr>`;
    const html = `
      <p class="pagina-sub" style="margin-top:0;"><b>${escapeHtml(de.nome)}</b> — ${escapeHtml(PessoasLogica.rotuloEstado(de, hoje))} · projeto <b>${escapeHtml(this.rotuloProjetoCompleto(p))}</b></p>
      <p class="hint" style="margin-top:0;">Só passam as horas <b>por fazer</b>; as já registadas ficam com ${escapeHtml(de.nome)}. Se ele/ela já registou horas numa tarefa, continua associado(a) a ela (histórico); se não, sai da tarefa. Tarefas concluídas não se alteram.</p>
      <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;margin:8px 0;">
        <label style="margin:0;flex:1;min-width:200px;"><span class="rotulo-campo">Passar tudo para</span>
          <select id="substTodos"><option value="">Escolhe a pessoa…</option>${opcoesPessoas}</select></label>
        <button class="btn btn-sm" id="btnSubstTodos">Aplicar a todas as linhas</button>
      </div>
      <div class="table-scroll" style="max-height:44vh;overflow:auto;">
        <table class="tabela-crud" style="width:100%;">
          <thead><tr><th>Tarefa / Next step</th><th>Datas</th><th style="text-align:right;">Por fazer</th><th>Passa para</th></tr></thead>
          <tbody>${tarefas.map(linhaTarefa).join('')}${nextSteps.length ? `<tr><td colspan="4" class="hint" style="padding-top:10px;"><b>Next steps abertos</b></td></tr>` + nextSteps.map(linhaNext).join('') : ''}</tbody>
        </table>
      </div>
      <p id="substMsg" class="hint" style="margin:10px 0 0;min-height:16px;"></p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
        <button class="btn btn-primary" id="btnSubstAplicar">Aplicar</button>
        <button class="btn" id="btnSubstCancelar">Cancelar</button>
      </div>`;
    this.abrirModal(`Passar trabalho de ${de.nome}`, html);
    const corpo = this.els.modalCorpo;
    const msg = corpo.querySelector('#substMsg');
    const erro = t => { msg.style.color = 'var(--vermelho)'; msg.textContent = t; };
    corpo.querySelector('#btnSubstTodos').addEventListener('click', () => {
      const v = corpo.querySelector('#substTodos').value;
      if (!v) return erro('Escolhe primeiro a pessoa que fica com o trabalho.');
      corpo.querySelectorAll('select[data-escolha]').forEach(s => { s.value = v; });
      msg.textContent = '';
    });
    corpo.querySelector('#btnSubstCancelar').addEventListener('click', () => { this.fecharModal(); if (aoConcluir) aoConcluir(); });
    corpo.querySelector('#btnSubstAplicar').addEventListener('click', async () => {
      const escolhas = { tarefas: {}, nextSteps: {} };
      const ler = (tr, destino, id) => {
        const v = tr.querySelector('select[data-escolha]').value;
        destino[id] = v === 'manter' ? { acao: 'manter' } : v === 'remover' ? { acao: 'remover' } : { acao: 'passar', paraId: v.slice(2) };
      };
      corpo.querySelectorAll('tr[data-tarefa]').forEach(tr => ler(tr, escolhas.tarefas, tr.dataset.tarefa));
      corpo.querySelectorAll('tr[data-nextstep]').forEach(tr => ler(tr, escolhas.nextSteps, tr.dataset.nextstep));
      const plano = PessoasLogica.planearSubstituicao(this.state, projetoId, deId, escolhas, { horasRegistadas: opcoesCalc.horasRegistadas, hojeISO: hoje });
      if (plano.erros.length) return erro(plano.erros.join(' '));
      if (!plano.ops.length && !plano.nextSteps.length) return erro('Escolhe, em pelo menos uma linha, o que fazer (passar para alguém ou deixar por atribuir).');
      const nPassar = plano.ops.filter(o => o.paraId).length, nRemover = plano.ops.filter(o => !o.paraId).length;
      const resumo = [nPassar ? `${nPassar} tarefa(s) passam para outra pessoa` : '', nRemover ? `${nRemover} tarefa(s) ficam por atribuir` : '', plano.nextSteps.length ? `${plano.nextSteps.length} next step(s) mudam de responsável` : ''].filter(Boolean).join('; ');
      if (!confirm(`${resumo}. Confirmas?`)) return;
      const linhas = PessoasLogica.aplicarSubstituicao(this.state, projetoId, deId, plano, this.perfilAtual()?.recursoId);
      this.persist();
      this.fecharModal();
      this.renderTudo();
      let aviso = '';
      try { await Sync.registarSubstituicoes(linhas); }
      catch (err) { aviso = /pessoas_substituicoes|does not exist|schema cache/i.test(err.message || '') ? ' Atenção: o registo da substituição não ficou guardado (corre supabase/pessoas_substituicoes.sql).' : ` Atenção: o registo da substituição não ficou guardado (${err.message}).`; }
      this.toast(`Feito: ${resumo}.${aviso}`);
      if (aoConcluir) aoConcluir();
    });
  },

  // ---------- Saída de uma pessoa (só Administrador) ----------
  // Ecrã único para: marcar uma data de saída (a pessoa trabalha até esse dia), inativar já, ou
  // reativar. Mostra primeiro o que a pessoa tem em aberto (tarefas por concluir, projetos que gere,
  // next steps, liderança) — nesta fase só lista; passar isso para outra pessoa vem a seguir. NUNCA
  // apaga nada: só escreve "ativo"/"data_saida" (Sync.definirSaida).
  abrirModalSaidaPessoa(id) {
    if (!this.souAdmin()) return;
    const r = this.state.recursos.find(x => x.id === id);
    if (!r) return;
    const hoje = DateUtil.todayISO();
    const estado = PessoasLogica.estado(r, hoje);
    const pend = PessoasLogica.pendencias(this.state, id, {
      horasRegistadas: (p, t, rid) => this.horasJaRegistadasTarefa(p, t, rid),
      pendente: pp => this.proximoPassoPendente(pp)
    });
    const rotuloProj = x => this.montarRotuloProjeto(x.cliente, x.projetoNome || x.nome, x.idInterno);
    const lista = (itens, f, max) => {
      max = max || 8;
      return `<ul style="margin:4px 0 0;padding-left:18px;">${itens.slice(0, max).map(i => `<li>${f(i)}</li>`).join('')}${itens.length > max ? `<li>… e mais ${itens.length - max}</li>` : ''}</ul>`;
    };
    const bloco = (titulo, itens, f, nota) => itens.length
      ? `<div style="margin:10px 0;"><b>${titulo}</b> (${itens.length})${nota ? ` <span class="hint">${nota}</span>` : ''}${lista(itens, f)}</div>` : '';
    const pendHtml = pend.total === 0
      ? '<p class="hint">Esta pessoa não tem tarefas por concluir, projetos, next steps nem liderança em aberto.</p>'
      : `<p style="margin:10px 0 0;font-weight:600;">O que esta pessoa tem em aberto</p>` +
        bloco('Tarefas por concluir', pend.tarefas, t => `${escapeHtml(rotuloProj(t))} — ${escapeHtml(t.tarefaNome)} · ${t.restantes} h por fazer`) +
        bloco('Projetos que gere', pend.projetosGeridos, p => escapeHtml(rotuloProj(p)) + (p.suspenso ? ' (suspenso)' : ''), '— o Team Leader indica o novo gestor') +
        bloco('Next steps abertos', pend.nextSteps, n => `${escapeHtml(rotuloProj(n))} — ${escapeHtml(n.descricao || '(sem descrição)')}`) +
        bloco('Equipas que lidera', pend.equipasLideradas, e => escapeHtml(e.nome), '— altera o líder em Equipas') +
        bloco('Departamentos que dirige', pend.departamentosDirigidos, d => escapeHtml(d.nome), '— altera o diretor em Departamentos') +
        '<p class="hint" style="margin-top:10px;">Nada disto é alterado automaticamente. Tarefas e next steps passam para outra pessoa projeto a projeto (botões abaixo); projetos que gere e liderança de equipa/departamento passam para outra pessoa com os botões abaixo.</p>';
    const cargosHtml = (pend.projetosGeridos.length || pend.equipasLideradas.length || pend.departamentosDirigidos.length)
      ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;">
          ${pend.projetosGeridos.length ? '<button class="btn btn-sm" id="btnSaidaGestor">↔ Escolher novo Gestor dos projetos…</button>' : ''}
          ${pend.equipasLideradas.length || pend.departamentosDirigidos.length ? '<button class="btn btn-sm" id="btnSaidaLideranca">↔ Indicar novo líder / diretor…</button>' : ''}
        </div>` : '';
    const projsComTrabalho = [...new Map([...pend.tarefas, ...pend.nextSteps].map(x => [x.projetoId, x])).values()];
    const substHtml = projsComTrabalho.length
      ? `<div style="margin:10px 0;"><b>Passar o trabalho por fazer para outra pessoa</b> <span class="hint">(só o que falta; o já registado fica com ${escapeHtml(r.nome)})</span>
          <div style="display:flex;flex-direction:column;gap:6px;margin-top:6px;">${projsComTrabalho.map(x => `<button class="btn btn-sm" data-subst-proj="${escapeAttr(x.projetoId)}" style="text-align:left;">↔ ${escapeHtml(rotuloProj(x))}</button>`).join('')}</div></div>` : '';
    const estadoTxt = PessoasLogica.rotuloEstado(r, hoje);
    const html = `
      <p class="pagina-sub" style="margin-top:0;"><b>${escapeHtml(r.nome)}</b> — estado atual: ${escapeHtml(estadoTxt)}.</p>
      <p class="hint" style="margin-top:0;">A pessoa fica inativa no dia a seguir à data de saída: deixa de aparecer nas listas de escolha, na capacidade e nos lembretes, e perde o acesso. Todo o histórico (horas, tarefas, ausências, equipa) mantém-se.</p>
      <label><span class="rotulo-campo">Data de saída <span class="nota">(último dia de trabalho)</span></span>
        <input type="date" id="saidaData" value="${escapeAttr(r.dataSaida || '')}">
      </label>
      ${pendHtml}
      ${substHtml}
      ${cargosHtml}
      <div id="saidaHistorico"></div>
      <div class="barra-guardar">
        <span id="saidaMsg" class="hint barra-msg"></span>
        <button class="btn btn-primary" id="btnSaidaGuardar" data-guardar>Guardar data de saída</button>
        <button class="btn" id="btnSaidaInativar">Inativar já</button>
        ${estado !== 'ativo' ? '<button class="btn" id="btnSaidaReativar">Reativar</button>' : ''}
      </div>`;
    this.abrirModal(`Saída — ${r.nome}`, html);
    const corpo = this.els.modalCorpo;
    const msg = corpo.querySelector('#saidaMsg');
    const inpData = corpo.querySelector('#saidaData');
    const erro = t => { msg.style.color = 'var(--vermelho)'; msg.textContent = t; };
    const botoes = [...corpo.querySelectorAll('button')];
    corpo.querySelectorAll('[data-subst-proj]').forEach(b => b.addEventListener('click', () =>
      this.abrirModalSubstituirPessoa(b.dataset.substProj, id, () => this.abrirModalSaidaPessoa(id))));
    const btnGestor = corpo.querySelector('#btnSaidaGestor');
    if (btnGestor) btnGestor.addEventListener('click', () => this.abrirModalNovoGestor(id, () => this.abrirModalSaidaPessoa(id)));
    const btnLid = corpo.querySelector('#btnSaidaLideranca');
    if (btnLid) btnLid.addEventListener('click', () => this.abrirModalNovaLideranca(id, () => this.abrirModalSaidaPessoa(id)));
    // Histórico de substituições já feitas (tabela pessoas_substituicoes; se ainda não existir, não mostra nada).
    Sync.lerSubstituicoes(id, 15).then(linhas => {
      const el = corpo.querySelector('#saidaHistorico');
      if (!el || !el.isConnected || !linhas.length) return;
      el.innerHTML = `<div style="margin:10px 0;"><b>Substituições já feitas</b> (${linhas.length})<ul style="margin:4px 0 0;padding-left:18px;">${linhas.map(l =>
        `<li>${escapeHtml(DateUtil.formatShort(DateUtil.parseISO(String(l.feito_em).slice(0, 10))))} — ${l.projeto_nome ? escapeHtml(l.projeto_nome) + ': ' : ''}${escapeHtml(l.tarefa_nome || '')} → ${escapeHtml(l.para_nome || 'por atribuir')}${Number(l.horas) ? ` (${Number(l.horas)} h)` : ''}</li>`).join('')}</ul></div>`;
    }).catch(() => { /* tabela ainda não existe */ });
    const executar = async (acao) => {
      const data = inpData.value;
      if (acao === 'guardar') {
        if (!data) return erro('Indica a data de saída.');
        if (!this.anoDataPlausivel(data)) return erro('Data inválida.');
      }
      if (acao === 'inativar' && data && !this.anoDataPlausivel(data)) return erro('Data inválida.');
      const alvo = acao === 'reativar' ? { ativo: true, dataSaida: null }
        : acao === 'guardar' ? { ativo: true, dataSaida: data }
        : { ativo: false, dataSaida: data || hoje };
      if (acao !== 'reativar') {
        const v = PessoasLogica.podeInativar(this.state, id, hoje);
        if (!v.ok) return erro(v.motivo);
      }
      if (acao === 'inativar' && !confirm(`Inativar ${r.nome} já? Perde o acesso à plataforma e deixa de aparecer nas listas. O histórico mantém-se e podes reativar mais tarde.`)) return;
      botoes.forEach(b => { b.disabled = true; });
      msg.style.color = 'var(--cinza-500)';
      msg.textContent = 'A gravar…';
      try {
        await Sync.definirSaida(id, alvo);
      } catch (err) {
        botoes.forEach(b => { b.disabled = false; });
        return erro('Não foi possível gravar: ' + err.message);
      }
      r.ativo = alvo.ativo;
      r.dataSaida = alvo.dataSaida;
      this.fecharModal();
      this.renderTudo();
      // Acesso à plataforma: só quando a pessoa já está inativa (ou volta a estar ativa). Uma data
      // futura é tratada pela rotina diária da função "acesso-pessoa".
      const inativaAgora = PessoasLogica.estaInativo(r, hoje);
      let extra = '';
      if (inativaAgora || acao === 'reativar') {
        const res = await this.pedirAcessoPessoa(id, inativaAgora ? 'revogar' : 'restaurar');
        if (!res.ok) extra = ` Atenção: o acesso na conta não foi ${inativaAgora ? 'revogado' : 'restaurado'} automaticamente (${res.erro}).`;
      }
      this.toast(acao === 'reativar' ? `${r.nome} reativada.${extra}` : acao === 'guardar' ? `Saída de ${r.nome} marcada para ${PessoasLogica.dataPT(data)}.${extra}` : `${r.nome} inativada.${extra}`);
    };
    corpo.querySelector('#btnSaidaGuardar').addEventListener('click', () => executar('guardar'));
    corpo.querySelector('#btnSaidaInativar').addEventListener('click', () => executar('inativar'));
    const btnRe = corpo.querySelector('#btnSaidaReativar');
    if (btnRe) btnRe.addEventListener('click', () => executar('reativar'));
  },
  // Pede à função de servidor "acesso-pessoa" para (des)ativar a conta de login desta pessoa no Supabase
  // Auth. Nunca lança: devolve { ok, erro } — a saída já ficou gravada de qualquer forma e a app impede
  // a entrada por si; isto só fecha o buraco de uma sessão/chamada direta à API.
  async pedirAcessoPessoa(recursoId, acao) {
    try {
      const { data, error } = await supabaseClient.functions.invoke('acesso-pessoa', { body: { recurso_id: recursoId, acao } });
      if (error) {
        let detalhe = error.message || 'erro desconhecido';
        try { const corpo = await error.context.json(); if (corpo && corpo.erro) detalhe = corpo.erro; } catch (e) { /* mantém a mensagem */ }
        if (/not found|404|Failed to send|FunctionsFetchError/i.test(detalhe)) detalhe = 'a função "acesso-pessoa" ainda não está instalada no Supabase';
        return { ok: false, erro: detalhe };
      }
      if (data && data.ok === false) return { ok: false, erro: data.erro || 'erro desconhecido' };
      return { ok: true, detalhe: data };
    } catch (err) {
      return { ok: false, erro: err.message || 'erro desconhecido' };
    }
  },
  atualizarRecurso(id, campo, valor) {
    const r = this.state.recursos.find(x => x.id === id);
    if (!r) return;
    if (campo === 'nome' || campo === 'papel' || campo === 'email') r[campo] = valor;
    else if (campo === 'equipaId') {
      const novaEquipaId = valor || null;
      if (novaEquipaId !== r.equipaId) this.registarMudancaEquipa(r, novaEquipaId);
      r.equipaId = novaEquipaId;
    }
    else if (campo === 'pilotoLembretes') r.pilotoLembretes = !!valor;
    else r[campo] = parseFloat(valor) || 0;
    this.persist();
    this.renderTabelaRecursosCentral();
    this.renderTabelaTarefas();
    this.renderCapacidade();
  },
  // Regista no histórico (historico_equipas) que "r" mudou de equipa hoje — chamado sempre que
  // equipaId muda de verdade (nunca ao criar um recurso: a pessoa nova nunca "mudou" de lado
  // nenhum, só começou já numa equipa). Sem este histórico, uma tarefa/registo de horas antigo
  // ficaria associado à equipa ERRADA (a atual) sempre que alguém mudasse de equipa — grave para o
  // Acompanhamento Financeiro, que reparte proveito por equipa pelas horas de cada uma (ver
  // equipaIdDoRecursoEm/orgDoRecursoEm).
  registarMudancaEquipa(r, novaEquipaId) {
    if (!this.state.historicoEquipas) this.state.historicoEquipas = [];
    const hoje = DateUtil.todayISO();
    const ontem = DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(hoje), -1));
    let aberto = this.state.historicoEquipas.find(h => h.recursoId === r.id && !h.dataFim);
    // Primeira mudança de sempre para esta pessoa (nenhuma linha aberta a "fechar"): sem isto, uma
    // consulta a uma data passada não encontrava nada e caía no fallback de equipaIdDoRecursoEm
    // (a equipa ATUAL, que está prestes a deixar de ser esta) — ficava errado logo no primeiro uso.
    // dataInicio null = "desde sempre", já que não há como saber quando é que ela entrou de facto
    // nesta equipa antiga.
    if (!aberto) {
      aberto = { id: crypto.randomUUID(), recursoId: r.id, equipaId: r.equipaId || null, dataInicio: null, dataFim: null };
      this.state.historicoEquipas.push(aberto);
    }
    aberto.dataFim = ontem;
    this.state.historicoEquipas.push({ id: crypto.randomUUID(), recursoId: r.id, equipaId: novaEquipaId, dataInicio: hoje, dataFim: null });
  },
  // Em que equipa estava "recursoId" na data "dataISO"? Usa o histórico acima; sem nenhuma linha
  // para esta pessoa (nunca mudou de equipa desde que isto existe), assume que já lá estava desde
  // sempre — a equipa atual dela, que é tudo o que há para saber.
  equipaIdDoRecursoEm(recursoId, dataISO) {
    const entrada = (this.state.historicoEquipas || [])
      .find(h => h.recursoId === recursoId && (!h.dataInicio || h.dataInicio <= dataISO) && (!h.dataFim || h.dataFim >= dataISO));
    if (entrada) return entrada.equipaId;
    const r = this.state.recursos.find(x => x.id === recursoId);
    return r ? (r.equipaId || null) : null;
  },
  // Como orgDoRecurso, mas para uma data do passado (ver equipaIdDoRecursoEm) — o departamento de
  // uma equipa em si não tem histórico próprio (só se rastreia mudanças de PESSOA->equipa, nunca de
  // equipa->departamento), por isso usa sempre o departamento ATUAL dessa equipa.
  orgDoRecursoEm(recursoId, dataISO) {
    const equipaId = this.equipaIdDoRecursoEm(recursoId, dataISO);
    const eq = equipaId ? this.state.equipas.find(x => x.id === equipaId) : null;
    const dep = eq && eq.departamentoId ? this.state.departamentos.find(d => d.id === eq.departamentoId) : null;
    return { equipaId: eq ? eq.id : '', equipaNome: eq ? eq.nome : 'Sem equipa', deptId: dep ? dep.id : '', deptNome: dep ? dep.nome : 'Sem departamento' };
  },
  // Só remove — adicionar um consultor passa sempre por adicionarConsultorComHoras (horas obrigatórias).
  alternarRecursoTarefa(taskId, recursoId) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, taskId);
    if (!t) return;
    const idx = t.recursoIds.indexOf(recursoId);
    if (idx < 0) return;
    t.recursoIds.splice(idx, 1);
    if (t.alocacoesHoras) delete t.alocacoesHoras[recursoId];
    this.persist();
    this.renderTudo();
  },
  // Nº de dias úteis (seg-sex, sem descontar feriados/ausências) entre duas datas ISO, inclusive.
  // Cache de curta duração (um render — ver Capacidade.limparCaches, chamado a par desta função
  // nos mesmos sítios): sem depender de recurso nenhum (só conta dias da semana), esta conta é
  // chamada em massa por horasTempoInteiro/horasAlocadas sempre que uma tarefa não tem horas
  // explícitas definidas (o caso mais comum) — dentro de intervalosCriticos/avaliarAtribuicao,
  // isso pode significar repetir o mesmo varrimento da MESMA tarefa milhares de vezes num único
  // render (era o maior custo medido na tabela de tarefas e no modal "Associar consultores").
  _cacheDiasUteisEntre: new Map(),
  limparCacheDiasUteisEntre() {
    this._cacheDiasUteisEntre.clear();
  },
  diasUteisEntre(inicioISO, fimISO) {
    const chave = inicioISO + '|' + fimISO;
    const emCache = this._cacheDiasUteisEntre.get(chave);
    if (emCache !== undefined) return emCache;
    const inicio = DateUtil.parseISO(inicioISO), fim = DateUtil.parseISO(fimISO);
    let dias = 0;
    for (let d = new Date(inicio); d <= fim; d = DateUtil.addDays(d, 1)) {
      if (!Capacidade.ehFimDeSemana(d)) dias++;
    }
    this._cacheDiasUteisEntre.set(chave, dias);
    return dias;
  },
  diasUteisTarefa(t) {
    return this.diasUteisEntre(t.inicio, t.fim);
  },
  // Horas que um recurso a tempo inteiro (100%) trabalharia na duração ATUAL da tarefa.
  horasTempoInteiro(t) {
    return this.diasUteisTarefa(t) * Capacidade.HORAS_DIA;
  },
  // Horas totais planeadas de um recurso nesta tarefa. Por omissão, tempo inteiro (todos os dias
  // úteis da duração atual) — recalculado dinamicamente se a tarefa for esticada/encolhida, tal
  // como acontecia com a % antiga. Uma vez definido um valor explícito, esse valor fica fixo e
  // independente da duração — é precisamente para isto que esta funcionalidade existe: a duração
  // da tarefa (quando pode decorrer) e o esforço necessário (quanto trabalho realmente exige) são
  // coisas diferentes.
  horasAlocadas(t, recursoId) {
    if (t.alocacoesHoras && t.alocacoesHoras[recursoId] !== undefined) return t.alocacoesHoras[recursoId];
    return this.horasTempoInteiro(t);
  },
  // null quando ninguém ainda escreveu umas horas próprias para este par tarefa/recurso — usado só
  // para decidir COMO MOSTRAR o campo no modal "Associar consultores" (vazio + placeholder, em vez
  // de um número já preenchido que parece confirmado); os cálculos continuam todos a usar
  // horasAlocadas, que resolve este null para "tempo inteiro" como sempre fez.
  horasRecursoExplicita(t, recursoId) {
    return (t.alocacoesHoras && t.alocacoesHoras[recursoId] !== undefined) ? t.alocacoesHoras[recursoId] : null;
  },
  // Índice de "registos" por tarefa (tarefaId -> horas somadas; e à parte, para registos sem
  // tarefaId, "projeto|pessoa|nome da tarefa" -> horas) — horasJaRegistadasTarefa era chamada uma
  // vez por tarefa dentro de Capacidade.intervalosCriticos (por sua vez chamada por tarefa×recurso
  // em avaliarAtribuicao, usada na tabela de tarefas do Gantt e no modal "Associar consultores"),
  // e cada chamada percorria TODOS os registos — o mesmo array, vezes sem conta, por render. Aqui
  // percorre-se uma vez só; reconstrói-se sozinho sempre que "state.registos" passa a ser outro
  // array (undo/redo, recarregar do Supabase — nesses casos a referência muda). A única falha
  // desse cheque é editar um registo já existente SEM trocar o array (atualizarCampoRegisto/
  // gravarLinhaRegisto mutam o objeto no próprio sítio) — por isso essas duas funções chamam
  // invalidarIndiceRegistos() explicitamente a seguir a qualquer mudança que afete a soma.
  // O mesmo varrimento aproveita para montar mais dois índices:
  //  - "porDiaNaoProjeto" (chave "pessoa|data" -> horas somadas), só com registos de tipos SEM
  //    projeto (tipoTrabalhoId verdadeiro — ver TIPO_TRABALHO_PROJETO, cujo id é null) — usado por
  //    horasNaoProjetoNoDia, que a Capacidade consulta para descontar da capacidade diária de
  //    alguém o tempo já registado nesse dia noutras atividades (comercial, administrativo, etc.),
  //    ver Capacidade.capacidadeDiaria.
  //  - "porTarefaDia"/"legadoDia" (as mesmas chaves de porTarefa/legado, mas com "|data" no fim) —
  //    usados por horasRegistadasTarefaNoDia, que dá a Capacidade.horasTarefaNoDia o valor REAL
  //    registado num dia já passado, em vez de continuar a mostrar a distribuição teórica original
  //    desse dia (ver a nota grande em horasTarefaNoDia — não faz sentido "alocação prevista" num
  //    dia que já lá vai e nunca aconteceu).
  //  - "porDiaTotal" (chave "pessoa|data" -> horas somadas), com TUDO — projeto e sem projeto —
  //    usado por horasTotalRegistadasNoDia/diasIncompletosRecurso para saber se um dia ficou
  //    completo, independentemente de para onde foram as horas.
  indiceRegistosPorTarefa() {
    if (this._indiceRegistosRef !== this.state.registos) {
      const porTarefa = new Map(), legado = new Map(), porDiaNaoProjeto = new Map(), porDiaTotal = new Map();
      const porTarefaDia = new Map(), legadoDia = new Map();
      this.state.registos.forEach(r => {
        const horas = parseFloat(r.horas) || 0;
        if (r.tarefaId) {
          // Por tarefa E por pessoa: uma tarefa com vários consultores não pode atribuir a cada um as horas de todos.
          const chaveTarefaPessoa = r.tarefaId + '|' + r.pessoa;
          porTarefa.set(chaveTarefaPessoa, (porTarefa.get(chaveTarefaPessoa) || 0) + horas);
          const chaveDiaTarefa = chaveTarefaPessoa + '|' + r.data;
          porTarefaDia.set(chaveDiaTarefa, (porTarefaDia.get(chaveDiaTarefa) || 0) + horas);
        } else {
          const chaveProjeto = r.projetoId || r.projetoIdInterno;
          const chave = chaveProjeto + '|' + r.pessoa + '|' + r.tarefaNome;
          legado.set(chave, (legado.get(chave) || 0) + horas);
          const chaveDiaLegado = chave + '|' + r.data;
          legadoDia.set(chaveDiaLegado, (legadoDia.get(chaveDiaLegado) || 0) + horas);
        }
        if (r.tipoTrabalhoId) {
          const chaveDia = r.pessoa + '|' + r.data;
          porDiaNaoProjeto.set(chaveDia, (porDiaNaoProjeto.get(chaveDia) || 0) + horas);
        }
        const chaveDiaTotal = r.pessoa + '|' + r.data;
        porDiaTotal.set(chaveDiaTotal, (porDiaTotal.get(chaveDiaTotal) || 0) + horas);
      });
      this._indiceRegistosPorTarefa = porTarefa;
      this._indiceRegistosLegado = legado;
      this._indicePorDiaNaoProjeto = porDiaNaoProjeto;
      this._indicePorDiaTotal = porDiaTotal;
      this._indicePorTarefaDia = porTarefaDia;
      this._indiceLegadoDia = legadoDia;
      this._indiceRegistosRef = this.state.registos;
    }
    return {
      porTarefa: this._indiceRegistosPorTarefa, legado: this._indiceRegistosLegado,
      porDiaNaoProjeto: this._indicePorDiaNaoProjeto, porDiaTotal: this._indicePorDiaTotal,
      porTarefaDia: this._indicePorTarefaDia, legadoDia: this._indiceLegadoDia
    };
  },
  invalidarIndiceRegistos() {
    this._indiceRegistosRef = null;
  },
  // Quantas horas foram mesmo registadas, para esta tarefa e este recurso, NUM DIA CONCRETO
  // ("iso") — ao contrário de horasJaRegistadasTarefa (soma tudo, sem distinguir o dia), esta serve
  // para desenhar o passado tal como aconteceu (ver Capacidade.horasTarefaNoDia), não uma média.
  horasRegistadasTarefaNoDia(projeto, tarefa, recursoId, iso) {
    const recurso = this.state.recursos.find(r => r.id === recursoId);
    if (!recurso) return 0;
    const { porTarefaDia, legadoDia } = this.indiceRegistosPorTarefa();
    const viaId = porTarefaDia.get(tarefa.id + '|' + recurso.nome + '|' + iso) || 0;
    const chaveBase = '|' + recurso.nome + '|' + tarefa.nome + '|' + iso;
    const viaLegadoId = legadoDia.get(projeto.id + chaveBase) || 0;
    const viaLegadoInterno = legadoDia.get(projeto.idInterno + chaveBase) || 0;
    return viaId + viaLegadoId + viaLegadoInterno;
  },
  // Quantas horas este recurso já tem registadas neste dia em tipos de trabalho SEM projeto
  // (comercial, administrativo, etc.) — usado por Capacidade.capacidadeDiaria para descontar da
  // capacidade desse dia o que já foi ocupado por outras atividades, antes de repartir o trabalho
  // de projeto pelos dias que restam (ver o pedido do utilizador: um dia gasto em "atividade
  // comercial" tem de sobrar menos um dia útil para os projetos, empurrando a carga para a
  // frente). Ausências de dia(s) inteiro(s) (férias/baixas) não entram aqui — essas já zeram o dia
  // à parte, ver Capacidade.ehAusente; não há dupla contagem porque um dia com ausência inteira fica
  // bloqueado para registos (ver diaBloqueadoRegisto). Uma ausência só POR HORAS (tipo "criaAusencia"
  // registado como horas, ver abrirModalBlocoDia) é um registo sem projeto como outro qualquer, por
  // isso entra aqui: desconta essas horas à capacidade do dia.
  horasNaoProjetoNoDia(iso, recursoId) {
    const recurso = this.state.recursos.find(r => r.id === recursoId);
    if (!recurso) return 0;
    const { porDiaNaoProjeto } = this.indiceRegistosPorTarefa();
    return porDiaNaoProjeto.get(recurso.nome + '|' + iso) || 0;
  },
  // Quantas horas, ao todo (projeto + sem projeto), este recurso já tem registadas num dia — usada
  // só para saber se o dia ficou "completo" (ver diasIncompletosRecurso), não para onde foram.
  horasTotalRegistadasNoDia(recursoId, iso) {
    const recurso = this.state.recursos.find(r => r.id === recursoId);
    if (!recurso) return 0;
    const { porDiaTotal } = this.indiceRegistosPorTarefa();
    return porDiaTotal.get(recurso.nome + '|' + iso) || 0;
  },
  // Últimos "nDias" dias ÚTEIS (sem fim de semana, feriado, ou ausência de dia inteiro) em que este
  // recurso não chegou às 8h registadas — "hoje" nunca conta (ainda a decorrer, não é justo cobrar
  // já; ver o mesmo raciocínio em Capacidade.horasTarefaNoDia). Um feriado/ausência não conta nem a
  // favor nem contra — simplesmente não entra na contagem dos "nDias" considerados, tal como já não
  // entra em Capacidade.capacidadeDiaria. Devolve {iso, faltam} por ordem cronológica — "faltam" é
  // quanto falta para as 8h, para o Dashboard poder mostrar não só o dia mas quanto falta nele.
  diasIncompletosRecurso(recursoId, nDias) {
    const dias = [];
    let cursor = DateUtil.addDays(DateUtil.parseISO(DateUtil.todayISO()), -1);
    let vistos = 0;
    // Limite de segurança (nunca deve ser atingido em uso normal) — evita um ciclo sem fim se o
    // recurso estiver, por exemplo, com uma ausência que cobre todo o calendário.
    let guarda = 0;
    while (vistos < nDias && guarda < nDias * 20 + 90) {
      guarda++;
      if (!Capacidade.ehFimDeSemana(cursor) && !Capacidade.ehFeriado(cursor) && !Capacidade.ehAusente(cursor, recursoId)) {
        vistos++;
        const iso = DateUtil.toISO(cursor);
        const registadas = this.horasTotalRegistadasNoDia(recursoId, iso);
        if (registadas + 1e-9 < Capacidade.HORAS_DIA) dias.push({ iso, faltam: Capacidade.HORAS_DIA - registadas });
      }
      cursor = DateUtil.addDays(cursor, -1);
    }
    return dias.sort((a, b) => a.iso.localeCompare(b.iso));
  },
  // Soma das horas já registadas (Registo de Horas) para esta tarefa e este recurso — usada só
  // para prever carga FUTURA (ver Capacidade.horasRestantesTarefa), nunca para alterar o que foi
  // planeado (horasAlocadas continua a ser sempre o valor introduzido/editável). Registos novos
  // guardam "tarefaId" (referência direta, sem ambiguidade); registos anteriores a este campo só
  // têm o nome da tarefa em texto — para esses, casa por projeto + nome da tarefa + nome da
  // pessoa. Não é perfeito (um registo antigo "perde-se" se entretanto renomeares a tarefa), mas é
  // o melhor que dá com os dados que já existiam antes desta referência direta existir.
  horasJaRegistadasTarefa(projeto, tarefa, recursoId) {
    const recurso = this.state.recursos.find(r => r.id === recursoId);
    if (!recurso) return 0;
    const { porTarefa, legado } = this.indiceRegistosPorTarefa();
    const viaId = porTarefa.get(tarefa.id + '|' + recurso.nome) || 0;
    // O projeto pode ter sido casado por "projetoId" ou por "projetoIdInterno" (ver o índice
    // acima) — um registo antigo só bate contra UMA das duas formas, nunca as duas ao mesmo tempo,
    // por isso somar as duas chaves não arrisca contar nada em duplicado.
    const chaveBase = '|' + recurso.nome + '|' + tarefa.nome;
    const viaLegadoId = legado.get(projeto.id + chaveBase) || 0;
    const viaLegadoInterno = legado.get(projeto.idInterno + chaveBase) || 0;
    return viaId + viaLegadoId + viaLegadoInterno;
  },
  // As horas previstas de um consultor numa tarefa são obrigatórias e têm de ser > 0 — nunca se grava
  // vazio/zero (que antes significava, em silêncio, "tempo inteiro").
  definirHorasRecursoTarefa(projeto, taskId, recursoId, valor) {
    const t = this.tarefaPorId(projeto, taskId);
    if (!t || !t.recursoIds.includes(recursoId)) return false;
    const horas = Number(valor);
    if (!(horas > 0)) { this.toast('Indica as horas previstas (maior que 0).'); this.renderTudo(); return false; }
    if (!t.alocacoesHoras) t.alocacoesHoras = {};
    t.alocacoesHoras[recursoId] = horas;
    this.persist();
    this.renderTudo();
    return true;
  },
  adicionarConsultorComHoras(taskId, recursoId, horas) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, taskId);
    if (!t || !(horas > 0)) return false;
    if (!t.recursoIds.includes(recursoId)) t.recursoIds.push(recursoId);
    if (!t.alocacoesHoras) t.alocacoesHoras = {};
    t.alocacoesHoras[recursoId] = horas;
    this.persist();
    this.renderTudo();
    return true;
  },
  // Pares tarefa×consultor em que ninguém indicou horas (a app assume tempo inteiro — ver
  // horasAlocadas). Só tarefas-folha: uma tarefa com subtarefas é só um agrupador. "soAtivos" deixa
  // de fora projetos suspensos/fechados.
  alocacoesSemHoras(soAtivos) {
    const itens = [];
    Object.values(this.state.projetos).forEach(p => {
      if (soAtivos && p.ativo === false) return;
      const paisIds = new Set(p.tarefas.map(t => t.parentId).filter(Boolean));
      p.tarefas.forEach(t => {
        if (paisIds.has(t.id)) return;
        (t.recursoIds || []).forEach(rid => {
          if (this.horasRecursoExplicita(t, rid) !== null) return;
          const r = this.state.recursos.find(x => x.id === rid);
          itens.push({ p, t, rid, consultor: r ? r.nome : '—', dias: this.diasUteisTarefa(t), horasAssumidas: this.horasTempoInteiro(t) });
        });
      });
    });
    return itens;
  },
  // Rotina de manutenção (só Administrador — mexe em todos os projetos): lista as alocações sem
  // horas e deixa corrigir UMA A UMA — nada é alterado em bloco. Cada linha grava logo ao escrever
  // as horas (ou com "✓ Xh", para confirmar de propósito o tempo inteiro que a app já assume) e sai
  // da lista; cada gravação é um passo no ↶ Desfazer.
  abrirModalAlocacoesSemHoras() {
    if (!this.souAdmin()) return;
    Capacidade.limparCaches();
    this.limparCacheDiasUteisEntre();
    const html = `
      <div class="row-2">
        <label>Filtrar <input type="text" id="asFiltro" placeholder="projeto, cliente, tarefa ou consultor..."></label>
        <label style="flex-direction:row;align-items:center;gap:8px;align-self:end;">
          <input type="checkbox" id="asSoAtivos" checked> Só projetos ativos
        </label>
      </div>
      <p id="asResumo" class="rec-resumo"></p>
      <div id="asLista"></div>`;
    this.abrirModal('Alocações sem horas definidas', html, { largo: true });
    const m = this.els.modalCorpo;
    const filtro = m.querySelector('#asFiltro');
    const chkAtivos = m.querySelector('#asSoAtivos');
    const lista = m.querySelector('#asLista');
    const LIMITE_LINHAS = 300;
    const rotuloProjeto = (p) => this.rotuloProjetoCompleto(p);
    let itens = [];
    const render = () => {
      const termo = filtro.value.trim().toLowerCase();
      const todos = this.alocacoesSemHoras(chkAtivos.checked);
      itens = todos
        .filter(i => !termo || `${rotuloProjeto(i.p)} ${i.t.nome} ${i.consultor}`.toLowerCase().includes(termo))
        .sort((a, b) => rotuloProjeto(a.p).localeCompare(rotuloProjeto(b.p), 'pt') || a.t.inicio.localeCompare(b.t.inicio) || a.consultor.localeCompare(b.consultor, 'pt'));
      const projetos = new Set(itens.map(i => i.p.id)).size;
      m.querySelector('#asResumo').textContent = itens.length
        ? `${itens.length} alocação(ões) sem horas, em ${projetos} projeto(s). Escreve as horas reais de cada uma (grava ao sair do campo) ou confirma o tempo inteiro com o botão ✓.`
        : (todos.length ? `Nenhum resultado para este filtro (há ${todos.length} alocação(ões) por resolver).` : '✅ Nenhuma alocação sem horas definidas.');
      const linhas = itens.slice(0, LIMITE_LINHAS).map((i, idx) => `<tr>
        <td>${escapeHtml(rotuloProjeto(i.p))}</td>
        <td>${escapeHtml(i.t.nome)}</td><td>${escapeHtml(i.consultor)}</td>
        <td>${DateUtil.formatShort(DateUtil.parseISO(i.t.inicio))}</td><td>${i.dias}</td>
        <td style="white-space:nowrap;"><input type="number" class="rec-horas rec-horas-por-omissao" min="0" step="0.25" placeholder="${i.horasAssumidas}" data-as-horas="${idx}">h</td>
        <td><button type="button" class="btn btn-sm" data-as-confirmar="${idx}" title="Confirmar tempo inteiro (${i.horasAssumidas}h)">✓ ${i.horasAssumidas}h</button></td></tr>`).join('');
      lista.innerHTML = itens.length ? `
        <div class="table-scroll" style="max-height:50vh;"><table class="tabela-crud">
          <thead><tr><th>Projeto</th><th>Tarefa</th><th>Consultor</th><th>Início</th><th>Dias</th><th>Horas reais</th><th></th></tr></thead>
          <tbody>${linhas}</tbody></table></div>
        ${itens.length > LIMITE_LINHAS ? `<p class="hint">A mostrar as primeiras ${LIMITE_LINHAS} de ${itens.length} — à medida que resolves, entram as seguintes.</p>` : ''}` : '';
    };
    // Grava esta linha (a alocação sai da lista porque já tem horas explícitas) e volta a desenhar,
    // mantendo a posição de scroll para não "saltar" a cada linha resolvida.
    const gravar = (idx, valor) => {
      const i = itens[idx];
      if (!i) return;
      const sc = lista.querySelector('.table-scroll');
      const topo = sc ? sc.scrollTop : 0;
      this.definirHorasRecursoTarefa(i.p, i.t.id, i.rid, valor);
      render();
      const novo = lista.querySelector('.table-scroll');
      if (novo) novo.scrollTop = topo;
    };
    lista.addEventListener('change', (ev) => {
      const inp = ev.target.closest('[data-as-horas]');
      if (!inp || inp.value === '') return; // vazio = ainda não decidido, nunca grava 0 por engano
      gravar(Number(inp.dataset.asHoras), inp.value);
    });
    lista.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-as-confirmar]');
      if (!b) return;
      const i = itens[Number(b.dataset.asConfirmar)];
      if (i) gravar(Number(b.dataset.asConfirmar), i.horasAssumidas);
    });
    filtro.addEventListener('input', render);
    chkAtivos.addEventListener('change', render);
    render();
  },
  // Percentagem MÉDIA de ocupação diária, derivada das horas totais planeadas espalhadas pelos
  // dias úteis da tarefa — é o que o motor de capacidade (heatmap, deteção de conflitos em
  // capacidade.js) usa para saber quanto esta tarefa ocupa a pessoa em cada dia, sem precisar de
  // saber nada sobre horas. Pode passar de 100% se as horas pedidas não cabem na duração da tarefa
  // sozinha — é intencional, sinaliza logo essa sobrecarga.
  pctAlocacao(t, recursoId) {
    const dias = this.diasUteisTarefa(t);
    if (dias <= 0) return 100;
    return Math.round((this.horasAlocadas(t, recursoId) / dias / Capacidade.HORAS_DIA) * 100);
  },

  // ---------- Equipas (central) ----------
  adicionarEquipa() {
    this.state.equipas.push(this.novoEquipaObj('Nova equipa'));
    this.persist();
    this.renderTabelaEquipas();
    this.renderTabelaRecursosCentral();
    this.renderFiltroEquipaCap();
  },
  eliminarEquipa(id) {
    if (!confirm('Eliminar esta equipa? Os consultores associados ficam sem equipa atribuída.')) return;
    this.state.equipas = this.state.equipas.filter(eq => eq.id !== id);
    this.state.recursos.forEach(r => { if (r.equipaId === id) r.equipaId = null; });
    this.filtroEquipasCap.delete(String(id));
    this.persist();
    this.renderTabelaEquipas();
    this.renderTabelaRecursosCentral();
    this.renderFiltroEquipaCap();
    this.renderCapacidade();
  },
  atualizarEquipa(id, campo, valor) {
    const eq = this.state.equipas.find(x => x.id === id);
    if (!eq) return;
    eq[campo] = (campo === 'liderId' || campo === 'departamentoId') ? (valor || null) : valor;
    this.persist();
    this.renderTabelaRecursosCentral();
    this.renderFiltroEquipaCap();
  },

  // ---------- Departamentos (central) ----------
  // Agrupam várias equipas ("unidades") — uma unidade só pode pertencer a UM departamento (ver o
  // <select> em renderTabelaEquipas). O Diretor de um departamento é tratado, para efeitos de
  // permissões, como líder de TODAS as equipas desse departamento ao mesmo tempo — ver
  // recursosDaMinhaLideranca, que já soma este canal ao de liderId por equipa.
  adicionarDepartamento() {
    this.state.departamentos.push(this.novoDepartamentoObj('Novo departamento'));
    this.persist();
    this.renderTabelaDepartamentos();
    this.renderTabelaEquipas();
  },
  eliminarDepartamento(id) {
    if (!confirm('Eliminar este departamento? As equipas associadas ficam sem departamento atribuído.')) return;
    this.state.departamentos = this.state.departamentos.filter(d => d.id !== id);
    this.state.equipas.forEach(eq => { if (eq.departamentoId === id) eq.departamentoId = null; });
    this.persist();
    this.renderTabelaDepartamentos();
    this.renderTabelaEquipas();
  },
  atualizarDepartamento(id, campo, valor) {
    const d = this.state.departamentos.find(x => x.id === id);
    if (!d) return;
    d[campo] = campo === 'diretorId' ? (valor || null) : valor;
    this.persist();
    this.renderTabelaEquipas();
  },

  // ---------- Tipos de Trabalho (Registo do Dia) ----------
  // "Projeto" não é uma linha desta lista — é um pseudo-tipo fixo (id null), sempre disponível e
  // sempre a exigir projeto/tarefa; ver tipoTrabalhoPorId/tiposTrabalhoAtivos. Esta tabela só guarda
  // as outras categorias (Ausência justificada, Formação interna, etc.), geridas pelo Administrador.
  TIPO_TRABALHO_PROJETO: { id: null, nome: 'Projeto', cor: '#2563eb', requerProjeto: true, ativo: true, criaAusencia: false, comercial: false },
  tipoTrabalhoPorId(id) {
    if (!id) return this.TIPO_TRABALHO_PROJETO;
    return this.state.tiposTrabalho.find(tt => tt.id === id) || this.TIPO_TRABALHO_PROJETO;
  },
  // "Projeto" sempre primeiro, seguido dos tipos ativos (os desativados deixam de poder ser
  // escolhidos em registos novos, mas continuam a mostrar-se corretamente nos já existentes — ver
  // tipoTrabalhoPorId, que não filtra por "ativo").
  tiposTrabalhoAtivos() {
    return [this.TIPO_TRABALHO_PROJETO, ...this.state.tiposTrabalho.filter(tt => tt.ativo).sort((a, b) => (a.ordem || 0) - (b.ordem || 0))];
  },
  novoTipoTrabalhoObj(nome) {
    return { id: crypto.randomUUID(), nome: nome || 'Novo tipo', cor: '#64748b', ativo: true, criaAusencia: false, comercial: false, notasObrigatorias: false, orcprevAtividade: '', ordem: this.state.tiposTrabalho.length };
  },
  adicionarTipoTrabalho() {
    this.state.tiposTrabalho.push(this.novoTipoTrabalhoObj('Novo tipo'));
    this.persist();
    this.renderTabelaTiposTrabalho();
    this.renderRegistoDia();
  },
  eliminarTipoTrabalho(id) {
    if (!confirm('Eliminar este tipo de trabalho? Os registos já feitos com este tipo mantêm-se tal como estão, só deixam de o poder escolher para registos novos.')) return;
    this.state.tiposTrabalho = this.state.tiposTrabalho.filter(tt => tt.id !== id);
    this.persist();
    this.renderTabelaTiposTrabalho();
    this.renderRegistoDia();
  },
  // Tipos com "Notas obrigatórias" (ex.: Outras atividades): sem notas não se grava. Devolve o aviso, ou '' se está tudo bem.
  AVISO_NOTAS_OBRIGATORIAS: 'Para este tipo de trabalho as Notas são obrigatórias: indica em que foi gasto o tempo.',
  faltamNotas(tipo, notas) { return !!(tipo && tipo.notasObrigatorias) && !String(notas || '').trim(); },
  atualizarTipoTrabalho(id, campo, valor) {
    const tt = this.state.tiposTrabalho.find(x => x.id === id);
    if (!tt) return;
    tt[campo] = (campo === 'ativo' || campo === 'criaAusencia' || campo === 'comercial' || campo === 'notasObrigatorias') ? !!valor : valor;
    this.persist();
    this.renderTabelaTiposTrabalho();
    this.renderRegistoDia();
  },

  // ---------- Feriados ----------
  // Datas não úteis para toda a gente (feriados nacionais/empresa) — só o Administrador edita; um
  // Team Leader/Diretor só as vê (contexto para as ausências da sua equipa), nunca as altera.
  adicionarFeriado() {
    if (!this.souAdmin()) return;
    this.state.feriados.push(this.novoFeriadoObj(DateUtil.todayISO(), 'Novo feriado'));
    this.persist();
    this.renderTabelaFeriados();
    this.renderTabelaTarefas();
    this.renderCapacidade();
  },
  eliminarFeriado(id) {
    if (!this.souAdmin()) return;
    this.state.feriados = this.state.feriados.filter(f => f.id !== id);
    this.persist();
    this.renderTabelaFeriados();
    this.renderTabelaTarefas();
    this.renderCapacidade();
  },
  atualizarFeriado(id, campo, valor) {
    if (!this.souAdmin()) return;
    const f = this.state.feriados.find(x => x.id === id);
    if (!f) return;
    if (campo === 'data' && !this.anoDataPlausivel(valor)) return;
    f[campo] = valor;
    this.persist();
    this.renderTabelaTarefas();
    this.renderCapacidade();
  },

  // ---------- Ausências ----------
  // Administrador gere ausências de qualquer consultor; Team Leader/Diretor gere as da sua própria
  // equipa/departamento (recursosDaMinhaLideranca — o mesmo âmbito já usado no Registo de Horas e
  // nos Pedidos de Viatura), MAIS as suas próprias; qualquer outra pessoa só gere as suas próprias.
  //
  // Aprovação: uma ausência criada pela PRÓPRIA pessoa nasce "pendente" — só conta como
  // indisponibilidade (Capacidade/Registo de Horas já tratam "pendente" e "aprovada" da mesma forma,
  // só "rejeitada" fica de fora — ver Capacidade.ehAusente) para reservar o período enquanto se
  // aguarda decisão, evitando dois pedidos sobre os mesmos dias. Uma ausência criada por quem já a
  // pode aprovar (Team Leader/Diretor/Admin) nasce logo "aprovada" — não faz sentido aprovarem-se a
  // si próprios. Editar uma ausência já decidida, pela PRÓPRIA pessoa (exceto Admin), volta a pôr
  // "pendente" — precisa de nova decisão; quem já a decide edita sem reiniciar nada.
  //
  // Todas as funções abaixo repetem as verificações de permissão mesmo já escondendo os controlos na
  // UI para quem não tem acesso (ver aplicarPermissoesUI/renderTabelaAusencias).
  escopoAusenciasPermitido() {
    const meuRecurso = this.state.recursos.find(r => r.id === this.perfilAtual()?.recursoId);
    if (this.souAdmin()) return this.state.recursos;
    const liderados = this.recursosDaMinhaLideranca();
    if (!meuRecurso) return liderados;
    return liderados.some(r => r.id === meuRecurso.id) ? liderados : [meuRecurso, ...liderados];
  },
  possoGerirAusencia(a) {
    if (this.souAdmin()) return true;
    if (this.perfilAtual()?.recursoId === a.recursoId) return true;
    return this.souLiderDeAlgumaEquipa() && this.escopoAusenciasPermitido().some(r => r.id === a.recursoId);
  },
  // A vista "Lista" (tabela editável) só existe para quem aprova ausências — Admin, Team Leaders e Diretores. É só uma
  // simplificação do ecrã (pedido do utilizador: a Lista confundia os consultores); o que cada um pode ver/gerir continua
  // a ser decidido por escopoAusenciasPermitido/possoGerirAusencia.
  podeVerListaAusencias() { return this.souAdmin() || this.souLiderDeAlgumaEquipa(); },
  // Quem pode aprovar/rejeitar — nunca a própria pessoa (mesmo sendo Team Leader/Diretor), exceto o
  // Administrador: ninguém se aprova a si próprio.
  podeDecidirAusencia(a) {
    if (this.souAdmin()) return true;
    if (this.perfilAtual()?.recursoId === a.recursoId) return false;
    return this.souLiderDeAlgumaEquipa() && this.escopoAusenciasPermitido().some(r => r.id === a.recursoId);
  },
  adicionarAusencia() {
    const escopo = this.escopoAusenciasPermitido();
    if (!escopo.length) return;
    const meuRecursoId = this.perfilAtual()?.recursoId;
    const alvo = escopo.find(r => r.id === meuRecursoId) || escopo[0];
    const nova = this.novoAusenciaObj(alvo.id, DateUtil.todayISO(), DateUtil.todayISO(), 'Férias', '');
    nova.criadoPor = meuRecursoId || null;
    nova.estado = (nova.criadoPor === nova.recursoId && !this.souAdmin()) ? 'pendente' : 'aprovada';
    this.state.ausencias.push(nova);
    this.persist();
    this.renderTabelaAusencias();
    this.renderTabelaTarefas();
    this.renderCapacidade();
    this.enviarEmailAusencia(nova, 'criada');
  },
  eliminarAusencia(id) {
    const a = this.state.ausencias.find(x => x.id === id);
    if (!a || !this.possoGerirAusencia(a)) return;
    this.state.ausencias = this.state.ausencias.filter(x => x.id !== id);
    this.persist();
    this.renderTabelaAusencias();
    this.renderTabelaTarefas();
    this.renderCapacidade();
    this.enviarEmailAusencia(a, 'eliminada');
  },
  // Grava uma ou várias alterações de uma vez (campo → valor) — usado tanto pela edição
  // célula-a-célula da tabela de Feriados & Ausências (atualizarAusencia, um campo de cada vez) como
  // pelo modal de editar ausência do Registo do Dia (várias de uma vez, um único email no fim).
  guardarAusencia(id, alteracoes) {
    const a = this.state.ausencias.find(x => x.id === id);
    if (!a || !this.possoGerirAusencia(a)) return;
    if ('recursoId' in alteracoes) {
      // Reatribuir a ausência a outra pessoa só é permitido a quem decide (Team Leader/Diretor/
      // Admin), e só dentro do mesmo âmbito — a própria pessoa nunca "passa" a sua ausência a outra.
      if (!this.souAdmin() && !this.souLiderDeAlgumaEquipa()) return;
      if (!this.escopoAusenciasPermitido().some(r => r.id === alteracoes.recursoId)) return;
    }
    if ('dataInicio' in alteracoes && !this.anoDataPlausivel(alteracoes.dataInicio)) return;
    if ('dataFim' in alteracoes && !this.anoDataPlausivel(alteracoes.dataFim)) return;
    const antes = { dataInicio: a.dataInicio, dataFim: a.dataFim, tipo: a.tipo };
    Object.assign(a, alteracoes);
    if (DateUtil.parseISO(a.dataFim) < DateUtil.parseISO(a.dataInicio)) {
      if ('dataInicio' in alteracoes && !('dataFim' in alteracoes)) a.dataFim = a.dataInicio;
      else if ('dataFim' in alteracoes && !('dataInicio' in alteracoes)) a.dataInicio = a.dataFim;
      this.toast('A data de fim não pode ser anterior à de início — foi ajustada automaticamente.');
    }
    const souORequerente = this.perfilAtual()?.recursoId === a.recursoId;
    if (souORequerente && !this.souAdmin() && a.estado !== 'pendente') {
      a.estado = 'pendente';
      a.decididoPor = null; a.decididoEm = null; a.motivoRejeicao = '';
    }
    this.persist();
    this.renderTabelaAusencias();
    this.renderTabelaTarefas();
    this.renderCapacidade();
    this.renderRegistoDia();
    if (antes.dataInicio !== a.dataInicio || antes.dataFim !== a.dataFim || antes.tipo !== a.tipo) {
      this.enviarEmailAusencia(a, 'alterada', antes);
    }
  },
  atualizarAusencia(id, campo, valor) {
    this.guardarAusencia(id, { [campo]: valor });
  },
  aprovarAusencia(id) {
    const a = this.state.ausencias.find(x => x.id === id);
    if (!a || !this.podeDecidirAusencia(a) || a.estado === 'aprovada') return;
    a.estado = 'aprovada';
    a.decididoPor = this.perfilAtual()?.recursoId || null;
    a.decididoEm = new Date().toISOString();
    a.motivoRejeicao = '';
    this.persist();
    this.renderTabelaAusencias();
    this.renderTabelaTarefas();
    this.renderCapacidade();
    this.renderDashboard();
    this.enviarEmailAusencia(a, 'aprovada');
    this.toast('Ausência aprovada.');
  },
  abrirModalRejeitarAusencia(id) {
    const a = this.state.ausencias.find(x => x.id === id);
    if (!a || !this.podeDecidirAusencia(a)) return;
    const nomePessoa = (this.state.recursos.find(r => r.id === a.recursoId) || {}).nome || 'a pessoa';
    this.abrirModal('Rejeitar ausência', `
      <p class="hint">O motivo fica visível para ${escapeHtml(nomePessoa)}.</p>
      <label>Motivo <span style="font-weight:400;color:var(--cinza-500);">(opcional)</span>
        <textarea id="motivoRejeicaoAusencia" rows="2"></textarea>
      </label>
      <button type="button" class="btn btn-primary" id="btnConfirmarRejeicaoAusencia" style="margin-top:10px;">Rejeitar</button>`);
    document.getElementById('btnConfirmarRejeicaoAusencia').addEventListener('click', () => {
      const motivo = document.getElementById('motivoRejeicaoAusencia').value.trim();
      this.fecharModal();
      this.rejeitarAusencia(id, motivo);
    });
  },
  rejeitarAusencia(id, motivo) {
    const a = this.state.ausencias.find(x => x.id === id);
    if (!a || !this.podeDecidirAusencia(a)) return;
    a.estado = 'rejeitada';
    a.decididoPor = this.perfilAtual()?.recursoId || null;
    a.decididoEm = new Date().toISOString();
    a.motivoRejeicao = motivo || '';
    this.persist();
    this.renderTabelaAusencias();
    this.renderTabelaTarefas();
    this.renderCapacidade();
    this.renderDashboard();
    this.enviarEmailAusencia(a, 'rejeitada');
    this.toast('Ausência rejeitada.');
  },
  // Endereços a notificar sobre uma ausência: o Team Leader da equipa da pessoa, o Diretor do
  // departamento dessa equipa, e o email de RH configurado em Configurações → Definições — cada um
  // só entra se existir e tiver email preenchido (nunca bloqueia o fluxo por faltar algum).
  destinatariosAusencia(ausencia) {
    return this.destinatariosParaRecurso(ausencia.recursoId);
  },
  destinatariosParaRecurso(recursoId) {
    const recurso = this.state.recursos.find(r => r.id === recursoId);
    const equipa = recurso && recurso.equipaId ? this.state.equipas.find(eq => eq.id === recurso.equipaId) : null;
    const lider = equipa && equipa.liderId ? this.state.recursos.find(r => r.id === equipa.liderId) : null;
    const departamento = equipa && equipa.departamentoId ? this.state.departamentos.find(d => d.id === equipa.departamentoId) : null;
    const diretor = departamento && departamento.diretorId ? this.state.recursos.find(r => r.id === departamento.diretorId) : null;
    const emailRH = (this.state.configuracoes.emailRH || '').trim();
    return [...new Set([lider?.email, diretor?.email, emailRH].map(x => (x || '').trim()).filter(Boolean))];
  },
  // Um único email por submissão do Calendário de Férias, com todas as alterações juntas — ao
  // contrário de enviarEmailAusencia (um por registo), que aqui abriria uma janela de email por
  // cada período novo/removido.
  // "mensagem" é sempre texto livre de quem submete (ver abrirModalSubmissaoFerias) — nunca toca
  // no resumo das datas, que vem sempre calculado de aCriar/aEliminar, nunca escrito à mão.
  enviarEmailSubmissaoFerias(recurso, aCriar, aEliminar, mensagem) {
    const destinatarios = this.destinatariosParaRecurso(recurso.id);
    if (!destinatarios.length) return;
    const ator = this.state.recursos.find(r => r.id === this.perfilAtual()?.recursoId);
    const periodo = (r) => `${r.tipo || 'Férias'}: ${DateUtil.formatShort(DateUtil.parseISO(r.dataInicio))} a ${DateUtil.formatShort(DateUtil.parseISO(r.dataFim))}`;
    const soFerias = [...aCriar, ...aEliminar].every(r => AusenciasCal.categoria(r.tipo || 'Férias') === 'Férias');
    const oQue = soFerias ? 'férias' : 'ausências';
    const linhas = [];
    if (mensagem) linhas.push(mensagem, '');
    linhas.push(`Alterações às ${oQue} de ${recurso.nome}:`, '');
    if (aCriar.length) { linhas.push('Novos períodos pedidos:'); aCriar.forEach(r => linhas.push(`  + ${periodo(r)}`)); linhas.push(''); }
    if (aEliminar.length) { linhas.push('Períodos removidos:'); aEliminar.forEach(r => linhas.push(`  - ${periodo(r)}`)); linhas.push(''); }
    linhas.push(`Ação feita por: ${ator ? ator.nome : '—'}`);
    const assunto = `Alterações às ${oQue} — ${recurso.nome}`;
    window.open(`mailto:${destinatarios.join(',')}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(linhas.join('\n'))}`, '_blank');
  },
  // mailto: nunca envia sozinho — é sempre o browser de quem está a agir a abrir o cliente de email,
  // já pronto a enviar (mesma limitação/abordagem já usada em abrirEmailReservaViatura; não há
  // envio silencioso do lado do servidor). Chamado sempre que uma ausência é criada, alterada (com o
  // período/tipo anteriores, se mudaram), decidida (aprovada/rejeitada) ou eliminada, com o Team
  // Leader, o Diretor e o email de RH configurado como destinatários — ver destinatariosAusencia.
  enviarEmailAusencia(ausencia, acao, antes) {
    const destinatarios = this.destinatariosAusencia(ausencia);
    if (!destinatarios.length) return;
    const recurso = this.state.recursos.find(r => r.id === ausencia.recursoId);
    const ator = this.state.recursos.find(r => r.id === this.perfilAtual()?.recursoId);
    const ROTULOS_ACAO = { criada: 'Novo pedido de ausência', alterada: 'Alteração a um pedido de ausência', aprovada: 'Ausência aprovada', rejeitada: 'Ausência rejeitada', eliminada: 'Ausência cancelada' };
    const ROTULOS_ESTADO = { pendente: 'Pendente de aprovação', aprovada: 'Aprovada', rejeitada: 'Rejeitada' };
    const periodo = (x) => `${DateUtil.formatShort(DateUtil.parseISO(x.dataInicio))} a ${DateUtil.formatShort(DateUtil.parseISO(x.dataFim))}`;
    const assunto = `${ROTULOS_ACAO[acao] || 'Pedido de ausência'} — ${recurso ? recurso.nome : ''}`;
    const linhas = [
      `${ROTULOS_ACAO[acao] || 'Pedido de ausência'}.`, '',
      `Pessoa: ${recurso ? recurso.nome : '—'}`,
      `Tipo: ${ausencia.tipo}`,
      `Período: ${periodo(ausencia)}`
    ];
    if (antes && (antes.dataInicio !== ausencia.dataInicio || antes.dataFim !== ausencia.dataFim || antes.tipo !== ausencia.tipo)) {
      linhas.push(`Período/tipo anterior: ${periodo(antes)} — ${antes.tipo}`);
    }
    if (ausencia.notas) linhas.push(`Notas: ${ausencia.notas}`);
    if (acao === 'rejeitada' && ausencia.motivoRejeicao) linhas.push(`Motivo da rejeição: ${ausencia.motivoRejeicao}`);
    linhas.push('', `Ação feita por: ${ator ? ator.nome : '—'}`, `Estado atual: ${ROTULOS_ESTADO[ausencia.estado] || ausencia.estado}`);
    window.open(`mailto:${destinatarios.join(',')}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(linhas.join('\n'))}`, '_blank');
  },

  // ---------- Faturação ----------
  adicionarFatura() {
    // Usa o projeto selecionado no filtro desta página, se houver um — caso contrário cai para o
    // projeto ativo no separador Gantt. Sem isto, uma fatura podia ser criada "às cegas" num
    // projeto diferente do que a pessoa está a ver aqui, ficando escondida pelo próprio filtro.
    const idFiltro = this.els.fFatProjeto.value;
    const p = idFiltro ? this.state.projetos[idFiltro] : this.projetoAtivo();
    if (!p) { this.toast('Escolhe primeiro um projeto (no filtro acima ou no separador "Gantt do Projeto").'); return; }
    if (!this.possoEditarProjeto(p.id)) { this.toast('Não tens permissão para faturar este projeto.'); return; }
    const nova = this.novaFaturaObj();
    // Ao início do array (não ao fim) para ficar em primeiro em caso de empate na ordenação por
    // omissão (Data prevista ascendente — uma fatura nova tende a nascer com a data de hoje, igual
    // a outras já existentes) — ver renderTabelaFaturas/faturasFiltradasOrdenadas, sort estável.
    p.faturas.unshift(nova);
    this.persist();
    this.renderFaturacao();
    // Garante que a fatura acabada de criar fica sempre visível de imediato — fixa o filtro de
    // projeto neste e limpa filtros de data/nº de registo que a pudessem esconder.
    this.els.fFatProjeto.value = p.id;
    this.els.fFatDe.value = ''; this.els.fFatAte.value = ''; this.els.fFatNumRegisto.value = '';
    this.aplicarFiltrosFaturacao();
    this.renderGanttAtual();
    // Mesmo que o utilizador tenha a tabela ordenada por outra coluna (onde "unshift" sozinho não
    // garante topo nenhum), a linha nova continua sempre fácil de encontrar: sobe até ela e pisca.
    const trNova = this.els.corpoTabelaFaturas.querySelector(`[data-fatura-id="${nova.id}"]`);
    if (trNova) {
      trNova.scrollIntoView({ block: 'center', behavior: 'smooth' });
      trNova.classList.add('linha-nova');
      setTimeout(() => trNova.classList.remove('linha-nova'), 2000);
    }
    this.toast(`Fatura adicionada a "${p.nome}".`);
  },
  eliminarFatura(projetoId, faturaId) {
    const p = this.state.projetos[projetoId];
    if (!p || !this.possoEditarProjeto(p.id)) return;
    if (!confirm('Eliminar esta fatura?')) return;
    p.faturas = p.faturas.filter(f => f.id !== faturaId);
    this.persist();
    this.renderFaturacao();
    this.renderGanttAtual();
  },
  // Passa uma fatura para outro projeto (Faturação → coluna Projeto). Só Administrador, o Gestor ou o Diretor, e só entre projetos
  // que a pessoa pode editar (os dois lados). A fatura recebe um id novo: gravar_filhos_projeto escreve um projeto de cada vez e
  // reaproveitar o id podia chocar com a linha que ainda está no projeto de origem. Uma fatura "por rubricas" fica com o mesmo
  // valor mas fixo (as rubricas pertencem ao orçamento do projeto de origem); uma em % mantém a percentagem, por isso o valor
  // muda com o valor vendido do novo projeto (a confirmação diz quanto). Mover é uma alteração normal: o "Desfazer" repõe-na.
  moverFatura(projetoId, faturaId, destinoId) {
    const origem = this.state.projetos[projetoId], destino = this.state.projetos[destinoId];
    const f = origem && origem.faturas.find(x => x.id === faturaId);
    if (!origem || !destino || !f || origem.id === destino.id) { this.renderTabelaFaturas(); return; }
    if (!this.possoEditarProjeto(origem.id) || !this.possoEditarProjeto(destino.id)) { this.toast('Não tens permissão para mover faturas entre estes projetos.'); this.renderTabelaFaturas(); return; }
    const valorAntes = this.valorFatura(f, origem);
    const copia = JSON.parse(JSON.stringify(f));
    if (copia.tipo === 'rubricas') { copia.tipo = 'valor'; copia.valor = valorAntes; copia.rubricas = []; }
    const valorDepois = this.valorFatura(copia, destino);
    const eur = n => n.toLocaleString('pt-PT', { maximumFractionDigits: 2 }) + ' €';
    const linhas = [`Mover esta fatura de "${this.rotuloProjetoCompleto(origem)}" para "${this.rotuloProjetoCompleto(destino)}"?`];
    if (f.tipo === 'percentagem') linhas.push(`É de ${f.percentagem}%: o valor passa de ${eur(valorAntes)} para ${eur(valorDepois)}.`);
    if (f.tipo === 'rubricas') linhas.push(`Era uma fatura por rubricas do orçamento: passa a valor fixo de ${eur(valorAntes)}.`);
    if (f.emitida) linhas.push(`Atenção: já está emitida${f.numeroRegisto ? ` (nº ${f.numeroRegisto})` : ''}.`);
    if (!confirm(linhas.join('\n\n'))) { this.renderTabelaFaturas(); return; }
    copia.id = crypto.randomUUID();
    origem.faturas = origem.faturas.filter(x => x.id !== faturaId);
    destino.faturas.unshift(copia);
    this.persist();
    this.renderFaturacao();
    this.renderGanttAtual();
    this.renderInfoProjeto();
    this.toast(`Fatura movida para "${this.rotuloProjetoCompleto(destino)}".`);
    if (this.projetoSobreFaturado(destino)) this.toast(`⚠ "${destino.nome}" fica com ${eur(this.totalFaturadoProjeto(destino))} em faturas planeadas, acima dos ${eur(destino.valorVendido || 0)} vendidos.`);
  },
  atualizarFatura(projetoId, faturaId, campo, valor) {
    const p = this.state.projetos[projetoId];
    if (!p || !this.possoEditarProjeto(p.id)) return;
    const f = p.faturas.find(x => x.id === faturaId);
    if (!f) return;
    if (campo === 'emitida') {
      // Emitir = associar o nº da fatura do GIAF e dar a fatura por emitida: sem esse nº não se emite.
      if (valor && !String(f.numeroRegisto || '').trim()) {
        this.toast('Indica primeiro o nº da fatura do GIAF e depois marca-a como emitida.');
        this.renderTabelaFaturas();
        return;
      }
      f.emitida = !!valor;
      if (f.emitida && !f.dataEmissao) f.dataEmissao = DateUtil.todayISO();
      if (f.emitida && !String(f.emitidoPor || '').trim()) { const perfil = this.perfilAtual(); f.emitidoPor = perfil ? (perfil.nome || perfil.email || '') : ''; }
    } else if (campo === 'tipo' && valor === 'rubricas') {
      if (!p.orcamentoBase) { this.toast('Este projeto ainda não tem um orçamento validado associado.'); this.renderTabelaFaturas(); return; }
      f.tipo = 'rubricas'; f.rubricas = f.rubricas || [];
      this.persist(); this.renderTabelaFaturas();
      this.abrirModalRubricasFatura(projetoId, faturaId);
      return;
    } else if (campo === 'percentagem' || campo === 'valor') {
      f[campo] = parseFloat(valor) || 0;
    } else if (campo === 'dataPrevista' || campo === 'dataEmissao') {
      if (!this.anoDataPlausivel(valor)) return;
      f[campo] = valor;
    } else {
      f[campo] = valor;
    }
    this.persist();
    this.renderTabelaFaturas();
    this.renderGanttAtual();
    if ((campo === 'tipo' || campo === 'percentagem' || campo === 'valor') && this.projetoSobreFaturado(p)) {
      const total = this.totalFaturadoProjeto(p);
      this.toast(`⚠ "${p.nome}" tem ${total.toLocaleString('pt-PT', { maximumFractionDigits: 0 })} € em faturas planeadas, acima dos ${p.valorVendido.toLocaleString('pt-PT', { maximumFractionDigits: 0 })} € vendidos.`);
    }
  },

  // ---------- Registo de Horas ----------
  ULTIMA_PESSOA_KEY: 'gp_ultima_pessoa',
  // ---------- Registo de horas comercial: associar a cliente e oportunidade do CRM ----------
  // Para os tipos de trabalho marcados como "comerciais" (Tipos de Trabalho → Comercial). Mostra a lista de clientes e, ao
  // escolher um, as suas oportunidades em curso; "Outro/Outra…" deixa escrever à mão quando não existe. Quem tem acesso ao CRM
  // vê todos os clientes; os outros veem os da sua área (ver registo_comercial_opcoes em supabase/clientes_sem_crm.sql).
  // Se não der para ler a lista, ficam os dois campos de texto. Opcional: sem escolha, o registo fica como sempre.
  // Devolve { ler() } com { crmContaId, crmOportunidadeId, cliente, oportunidadeTexto }.
  _opcoesComerciais: null,   // { dono, lidoEm, promessa }
  carregarOpcoesComerciais() {
    const c = this._opcoesComerciais;
    if (c && c.dono === this.usuarioAtualId && Date.now() - c.lidoEm < 5 * 60 * 1000) return c.promessa;
    const promessa = (async () => {
      const { data, error } = await supabaseClient.rpc('registo_comercial_opcoes');
      if (error) throw error;
      return data;
    })();
    this._opcoesComerciais = { dono: this.usuarioAtualId, lidoEm: Date.now(), promessa };
    promessa.catch(() => { this._opcoesComerciais = null; }); // volta a tentar na próxima vez
    return promessa;
  },
  montarAssociacaoComercial(raiz, inicial) {
    const ini = inicial || {};
    const RC = RegistoComercial;
    const crmAcesso = Crm.podeVer();
    let estado = 'a-carregar';        // 'a-carregar' | 'lista' | 'texto'
    let sel = { conta: '', op: '', clienteTxt: ini.cliente || '', opTxt: ini.oportunidadeTexto || '' };
    let daArea = null;                // { contas, oportunidades, etapas } de quem não tem acesso ao CRM
    const dados = () => daArea || { contas: Crm.d.contas, oportunidades: Crm.d.oportunidades, etapas: Crm.idx.etapa || new Map() };
    const campoTexto = (rot, chave, valor, dica) => `<label><span class="rotulo-campo">${rot}${dica ? ` <span class="nota">${dica}</span>` : ''}</span><input type="text" data-rc="${chave}" value="${escapeAttr(valor)}" autocomplete="off"></label>`;
    const desenhar = () => {
      let corpo;
      if (estado === 'a-carregar') {
        corpo = '<p class="hint" style="margin:0;">A carregar os clientes e oportunidades…</p>';
      } else if (estado === 'texto') {
        corpo = `<div class="row-2">${campoTexto('Cliente', 'clienteTxt', sel.clienteTxt)}${campoTexto('Oportunidade', 'opTxt', sel.opTxt)}</div>
          <p class="hint" style="margin:0;">Não consegui ler a lista de clientes — escreve o cliente e a oportunidade à mão.</p>`;
      } else {
        const { contas: todas, oportunidades, etapas } = dados();
        const contas = RC.contasOrdenadas(todas);
        const opcoesConta = '<option value="">— Sem associação —</option>' +
          contas.map(c => `<option value="${escapeAttr(c.id)}" ${sel.conta === c.id ? 'selected' : ''}>${escapeHtml(c.nome)}</option>`).join('') +
          `<option value="${RC.OUTRO}" ${sel.conta === RC.OUTRO ? 'selected' : ''}>Outro cliente (não existe na lista)…</option>`;
        const abertas = sel.conta && sel.conta !== RC.OUTRO ? RC.oportunidadesAbertas(sel.conta, oportunidades, etapas) : [];
        const opcoesOp = '<option value="">— Só o cliente (sem oportunidade) —</option>' +
          abertas.map(o => `<option value="${escapeAttr(o.id)}" ${sel.op === o.id ? 'selected' : ''}>${escapeHtml(o.titulo)}${(etapas.get(o.etapa_id) || {}).nome ? ' · ' + escapeHtml(etapas.get(o.etapa_id).nome) : ''}</option>`).join('') +
          `<option value="${RC.OUTRA}" ${sel.op === RC.OUTRA ? 'selected' : ''}>Outra oportunidade (não existe na lista)…</option>`;
        const mostraCliente = sel.conta === RC.OUTRO, mostraOp = sel.conta === RC.OUTRO || sel.op === RC.OUTRA;
        corpo = `<div class="row-2">
            <label><span class="rotulo-campo">Cliente</span><select data-rc="conta">${opcoesConta}</select></label>
            <label><span class="rotulo-campo">Oportunidade em curso</span><select data-rc="op" ${!sel.conta || sel.conta === RC.OUTRO ? 'disabled' : ''}>${opcoesOp}</select></label>
          </div>
          ${mostraCliente || mostraOp ? `<div class="row-2">${mostraCliente ? campoTexto('Nome do cliente', 'clienteTxt', sel.clienteTxt) : '<span></span>'}${mostraOp ? campoTexto('Oportunidade', 'opTxt', sel.opTxt) : '<span></span>'}</div>` : ''}
          ${daArea ? `<p class="hint" style="margin:0;">${contas.length ? 'Aparecem os clientes e as oportunidades em curso da tua área.' : 'A tua área não tem clientes com oportunidades em curso nem projetos ativos.'} Se faltar, escolhe «Outro cliente» e escreve.</p>` : ''}`;
      }
      raiz.innerHTML = `<div class="rc-bloco"><p class="hint" style="margin:0 0 6px;"><b>Atividade comercial</b> — associa-a a uma oportunidade (opcional).</p>${corpo}</div>`;
      raiz.querySelectorAll('select[data-rc]').forEach(s => s.addEventListener('change', () => {
        sel[s.dataset.rc === 'conta' ? 'conta' : 'op'] = s.value;
        if (s.dataset.rc === 'conta') sel.op = '';
        desenhar();
      }));
      raiz.querySelectorAll('input[data-rc]').forEach(i => i.addEventListener('input', () => { sel[i.dataset.rc] = i.value; }));
    };
    const iniciar = () => {
      sel = Object.assign(sel, RC.estadoInicial(ini, dados().contas, dados().oportunidades));
      estado = 'lista';
      desenhar();
    };
    const semLista = err => { console.error(err); estado = 'texto'; desenhar(); };
    desenhar();
    if (!crmAcesso) this.carregarOpcoesComerciais().then(r => { daArea = RC.dasOpcoes(r, ini); iniciar(); }).catch(semLista);
    else if (Crm.carregado) iniciar();
    else Crm.carregar().then(iniciar).catch(semLista);
    return {
      ler: () => estado === 'lista' ? RC.resolver(sel, dados().contas, dados().oportunidades) : RC.resolverTexto(sel.clienteTxt, sel.opTxt, ini)
    };
  },

  novoRegistoObj(dados) {
    // Um registo que só traga o NOME da tarefa (importações, texto livre) liga-se já à tarefa se esse
    // nome identificar uma só tarefa do projeto — assim renomeá-la depois não lhe tira as horas.
    let tarefaId = dados.tarefaId || null;
    if (!tarefaId && dados.tarefaNome) {
      const proj = (dados.projetoId && this.state.projetos[dados.projetoId]) ||
        Object.values(this.state.projetos).find(x => dados.projetoIdInterno && x.idInterno === dados.projetoIdInterno);
      const nome = String(dados.tarefaNome).trim().toLowerCase();
      const candidatas = proj ? proj.tarefas.filter(t => String(t.nome || '').trim().toLowerCase() === nome) : [];
      if (candidatas.length === 1) tarefaId = candidatas[0].id;
    }
    return {
      id: crypto.randomUUID(),
      data: dados.data,
      pessoa: dados.pessoa,
      projetoIdInterno: dados.projetoIdInterno || '',
      projetoNome: dados.projetoNome || '',
      projetoId: dados.projetoId || null,
      cliente: dados.cliente || '',
      tarefaNome: dados.tarefaNome || '',
      tarefaId,
      tipoTrabalhoId: dados.tipoTrabalhoId || null,
      crmContaId: dados.crmContaId || null,
      crmOportunidadeId: dados.crmOportunidadeId || null,
      oportunidadeTexto: dados.oportunidadeTexto || '',
      horaInicio: dados.horaInicio || '',
      horaFim: dados.horaFim || '',
      horas: dados.horas,
      notas: dados.notas || '',
      origem: dados.origem || 'app',
      userId: dados.userId || null,
      submetidoEm: dados.submetidoEm || new Date().toISOString()
    };
  },
  submeterRegisto(dados) {
    const registo = this.novoRegistoObj(Object.assign({ origem: 'app' }, dados));
    // "push" muda o conteúdo mas não a referência do array — o índice de indiceRegistosPorTarefa
    // não notaria sozinho que há um registo novo (só deteta troca de array, ver esse método).
    this.state.registos.push(registo);
    this.invalidarIndiceRegistos();
    try { localStorage.setItem(this.ULTIMA_PESSOA_KEY, dados.pessoa); } catch (e) { /* ignora */ }
    this.persist();
    this.renderTabelaRegistos();
    this.renderTabelaTarefas();
    this.renderTabelaProjetos();
    this.renderInfoProjeto();
    this.renderPortefolio();
    this.renderRegistoDia();
    return registo;
  },
  // Mesmo que submeterRegisto, mas para vários de uma vez (ver prepararPreviaLoteRegisto) — um só
  // persist()/render no fim, em vez de um por linha: evita N sincronizações separadas com o
  // Supabase para o que é, na prática, uma única ação do utilizador.
  submeterRegistosLote(listaDados) {
    const registos = listaDados.map(dados => this.novoRegistoObj(Object.assign({ origem: 'app' }, dados)));
    registos.forEach(r => this.state.registos.push(r));
    this.invalidarIndiceRegistos();
    if (listaDados.length) { try { localStorage.setItem(this.ULTIMA_PESSOA_KEY, listaDados[0].pessoa); } catch (e) { /* ignora */ } }
    this.persist();
    this.renderTabelaRegistos();
    this.renderTabelaTarefas();
    this.renderTabelaProjetos();
    this.renderInfoProjeto();
    this.renderPortefolio();
    this.renderRegistoDia();
    return registos;
  },
  eliminarRegisto(id) {
    const r = this.state.registos.find(x => x.id === id);
    if (!r || !this.possoEditarRegisto(r)) return;
    if (!confirm('Eliminar este registo? A base de dados é partilhada — esta ação remove-o para toda a equipa, não só para ti.')) return;
    this.state.registos = this.state.registos.filter(r => r.id !== id);
    this.persist();
    this.renderTabelaRegistos();
    this.renderTabelaTarefas();
    this.renderTabelaProjetos();
    this.renderInfoProjeto();
    this.renderPortefolio();
    this.renderRegistoDia();
  },
  // Soma as horas reais desta tarefa. Casa por nome (sem sensibilidade a maiúsculas/espaços, para
  // não perder registos por diferenças triviais de escrita). Registos cuja "Tarefa" não corresponde
  // ao nome de nenhuma tarefa real do projeto — em branco, ou texto livre vindo de uma importação
  // em bloco do "Registo Diário" — só são atribuídos a esta tarefa se for a ÚNICA tarefa desta
  // pessoa neste projeto; havendo mais que uma, ficam por atribuir (contam à mesma no total do
  // projeto, só não sabemos a qual tarefa pertencem).
  // Um registo com referência direta a uma tarefa do projeto (tarefaId) conta SÓ para essa tarefa, pelo
  // id — renomear ou reestruturar tarefas não lhe tira as horas. O nome é só o recurso dos registos
  // antigos/importados sem essa referência.
  // Horas reais de uma tarefa. Dentro de comCacheHorasReais (um render inteiro) calculam-se TODAS as tarefas do projeto de uma vez
  // (HorasReaisLogica, uma passagem pelos registos) em vez de percorrer os registos todos por cada tarefa; fora disso usa-se a conta
  // tarefa a tarefa de sempre. As duas dão o mesmo resultado (tests/horas-reais-logica.test.js).
  horasReaisTarefa(p, t) {
    if (!p || !t) return 0;
    if (this._cacheHR) {
      let porTarefa = this._cacheHR.get(p.id);
      if (!porTarefa) { porTarefa = HorasReaisLogica.porTarefa(p, this.state.registos, this.state.recursos); this._cacheHR.set(p.id, porTarefa); }
      if (porTarefa.has(t.id)) return porTarefa.get(t.id);
    }
    return this._horasReaisTarefaLenta(p, t);
  },
  // Corre fn com o cache das horas reais ligado — só vale durante fn (nada muda os registos a meio de um render).
  comCacheHorasReais(fn) {
    const novo = !this._cacheHR;
    if (novo) this._cacheHR = new Map();
    try { return fn(); } finally { if (novo) this._cacheHR = null; }
  },
  _horasReaisTarefaLenta(p, t) {
    if (!p || !t) return 0;
    const normalizar = (s) => String(s || '').trim().toLowerCase();
    const nomeTarefa = normalizar(t.nome);
    const idsTarefas = new Set(p.tarefas.map(x => x.id));
    const ligado = (r) => !!r.tarefaId && idsTarefas.has(r.tarefaId);
    const registosProjeto = this.state.registos.filter(r => this.registoPertenceAoProjeto(r, p));
    // Nomes de TODAS as tarefas do projeto (resumo e folha) — um registo cujo texto bate certo com
    // o nome de qualquer uma delas já tem "casa" definida, mesmo que essa tarefa seja uma fase com
    // sub-tarefas (uma fase pode ter recursos e registos próprios, além dos das suas subtarefas).
    const nomesTodasTarefas = new Set(p.tarefas.map(x => normalizar(x.nome)));
    // Só conta pelo nome se for ÚNICO no projeto; com nomes repetidos, o registo (sem ligação por id)
    // fica por atribuir — não se soma a todas as tarefas com esse nome — até alguém escolher a certa.
    const nomeUnico = p.tarefas.filter(x => normalizar(x.nome) === nomeTarefa).length === 1;
    const diretas = registosProjeto.reduce((soma, r) => {
      if (ligado(r)) return r.tarefaId === t.id ? soma + (parseFloat(r.horas) || 0) : soma;
      const nomeRegisto = normalizar(r.tarefaNome);
      return nomeUnico && nomeRegisto && nomeRegisto === nomeTarefa ? soma + (parseFloat(r.horas) || 0) : soma;
    }, 0);
    if (this.temFilhos(p, t.id)) {
      return diretas + this.filhosDe(p, t.id).reduce((soma, filho) => soma + this._horasReaisTarefaLenta(p, filho), 0);
    }
    // Registos sem correspondência a nenhuma tarefa do projeto — em branco, ou texto livre vindo de
    // uma importação em bloco do "Registo Diário" — só são atribuídos a esta tarefa se for a ÚNICA
    // tarefa desta pessoa neste projeto; havendo mais que uma, ficam por atribuir (contam à mesma no
    // total do projeto, só não sabemos a qual tarefa pertencem).
    const semCorrespondencia = registosProjeto.reduce((soma, r) => {
      if (ligado(r)) return soma;
      const nomeRegisto = normalizar(r.tarefaNome);
      if (nomeRegisto && nomesTodasTarefas.has(nomeRegisto)) return soma;
      const recurso = this.state.recursos.find(x => normalizar(x.nome) === normalizar(r.pessoa));
      if (!recurso || !t.recursoIds.includes(recurso.id)) return soma;
      const outrasTarefasDaPessoa = p.tarefas.filter(x => x.id !== t.id && !this.temFilhos(p, x.id) && x.recursoIds.includes(recurso.id));
      return outrasTarefasDaPessoa.length === 0 ? soma + (parseFloat(r.horas) || 0) : soma;
    }, 0);
    return diretas + semCorrespondencia;
  },
  // ---------- % de conclusão automática (regras em js/progresso-logica.js) ----------
  horasPrevistasTarefa(t) {
    return t.recursoIds.reduce((soma, rid) => soma + this.horasAlocadas(t, rid), 0);
  },
  // O automático só faz sentido com horas previstas escritas de propósito: por omissão a tarefa conta tempo inteiro
  // (8h por dia útil), e comparar as horas reais com isso daria uma percentagem sem significado.
  temPrevistasExplicitas(t) {
    return t.recursoIds.length > 0 && t.recursoIds.every(rid => this.horasRecursoExplicita(t, rid) !== null);
  },
  // Põe em t.progresso o valor calculado das tarefas em modo automático (o valor fica gravado como as manuais, e os
  // restantes ecrãs — Gantt, portefólio, capacidade — leem-no sem saberem de modos).
  aplicarProgressoAuto(p) { this.comCacheHorasReais(() => this._aplicarProgressoAuto(p)); },
  _aplicarProgressoAuto(p) {
    let mudou = false;
    p.tarefas.forEach(t => {
      if (!t.progAuto || this.temFilhos(p, t.id) || !this.temPrevistasExplicitas(t)) return;
      const v = ProgressoLogica.auto(this.horasReaisTarefa(p, t), this.horasPrevistasTarefa(t));
      if (v !== null && v !== t.progresso) { t.progresso = v; mudou = true; }
    });
    if (mudou) this.recomputarResumos(p);
  },
  alternarProgAuto(id) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, id);
    if (!t || this.temFilhos(p, t.id)) return;
    if (t.progAuto) {
      t.progAuto = false;
      this.toast('% de conclusão manual: o valor atual ficou fixo e podes editá-lo.');
    } else {
      if (!this.temPrevistasExplicitas(t)) {
        this.toast('Para calcular pelas horas, indica primeiro as horas previstas de cada consultor (Associar). Sem isso a tarefa conta tempo inteiro.');
        return;
      }
      t.progAuto = true;
      this.aplicarProgressoAuto(p);
      this.toast('% automática: horas reais ÷ previstas, no máximo 99%. O 100% marca-se à mão.');
    }
    this.persist();
    this.renderTudo();
  },
  // ---------- Portefólio ----------
  progressoGeralProjeto(p) {
    const raizes = p.tarefas.filter(t => t.parentId === null);
    if (!raizes.length) return 0;
    let totalDur = 0, somaPond = 0;
    raizes.forEach(t => {
      const dur = DateUtil.diffDays(DateUtil.parseISO(t.inicio), DateUtil.parseISO(t.fim)) + 1;
      totalDur += dur;
      somaPond += dur * (t.progresso || 0);
    });
    return totalDur ? Math.round(somaPond / totalDur) : 0;
  },
  horasReaisProjeto(p) {
    return this.state.registos
      .filter(r => this.registoPertenceAoProjeto(r, p))
      .reduce((soma, r) => soma + (parseFloat(r.horas) || 0), 0);
  },
  // Reprevisão / EAC — por TAREFA (folha, sem sub-tarefas — uma fase/resumo só somaria em
  // duplicado com as suas próprias sub-tarefas), com a fórmula clássica de gestão de projetos
  // "Estimativa a Completar":
  //  - Concluída (100%): conta sempre as horas REAIS já lançadas — a estimativa deixou de
  //    importar, o que se gastou é o custo final desta tarefa, seja mais ou menos que o planeado.
  //  - Em curso, já com horas reais lançadas: EXTRAPOLA a partir do progresso indicado
  //    (reais ÷ %concluído) — ex.: 10h planeadas, 25% feito, 2h reais → reprevê-se 2÷0,25 = 8h no
  //    total (a correr melhor que o previsto, o EAC desce); se estivesse a correr pior (ex.: 6h
  //    reais aos 25%), dava 24h (o EAC sobe). Assume que o ritmo até agora se mantém até ao fim.
  //  - Ainda sem nenhuma hora real lançada (mesmo que o progresso já tenha sido marcado manualmente
  //    sem gastar horas): mantém-se o Planeado original — não há nada real para extrapolar a partir
  //    de zero.
  reprevisaoEAC(p) {
    let total = 0;
    p.tarefas.forEach(t => {
      if (this.temFilhos(p, t.id)) return;
      const reais = this.horasReaisTarefa(p, t);
      const progresso = t.progresso || 0;
      if (progresso >= 100) { total += reais; return; }
      // Em automático a % já é reais ÷ previstas: extrapolar daria sempre as previstas, e não captaria o estouro.
      if (t.progAuto && this.temPrevistasExplicitas(t)) { total += ProgressoLogica.eacAuto(reais, this.horasPrevistasTarefa(t)); return; }
      if (reais > 0 && progresso > 0) { total += reais / (progresso / 100); return; }
      total += t.recursoIds.reduce((soma, rid) => soma + this.horasAlocadas(t, rid), 0);
    });
    return total;
  },
  avaliarPrazoProjeto(p) {
    const progresso = this.progressoGeralProjeto(p);
    if (p.estado === 'Concluído' || p.estado === 'Cancelado') {
      return { nivel: 'neutro', motivo: p.estado, progresso };
    }
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const inicio = DateUtil.parseISO(p.dataInicio), fim = DateUtil.parseISO(p.dataFim);
    const duracaoTotal = Math.max(DateUtil.diffDays(inicio, fim), 1);
    const decorrido = Math.min(Math.max(DateUtil.diffDays(inicio, hoje), 0), duracaoTotal);
    const pctTempo = Math.round((decorrido / duracaoTotal) * 100);
    const desvio = pctTempo - progresso;
    const diasRestantes = DateUtil.diffDays(hoje, fim);

    if (hoje > fim && progresso < 100) {
      return { nivel: 'vermelho', motivo: `Prazo ultrapassado (previsto ${DateUtil.formatShort(fim)}) — ${progresso}% concluído`, progresso, pctTempo, diasRestantes };
    }
    if (desvio >= 20) {
      return { nivel: 'vermelho', motivo: `${desvio} pontos abaixo do previsto para esta fase do calendário`, progresso, pctTempo, diasRestantes };
    }
    if (desvio >= 10) {
      return { nivel: 'amarelo', motivo: `${desvio} pontos abaixo do previsto — a aproximar-se do limite`, progresso, pctTempo, diasRestantes };
    }
    return { nivel: 'verde', motivo: 'Dentro do planeado', progresso, pctTempo, diasRestantes };
  },
  // Estado orçamental do projeto em horas: compara o Real acumulado e a Reprevisão (EAC = Real +
  // Planeado restante dos meses ainda sem registo) com as Horas Vendidas. Vermelho quando a
  // reprevisão já ultrapassa o estimado (risco de derrapagem), amarelo quando o consumo real já
  // passa 85% do estimado, verde caso contrário — mesmos limiares do ficheiro de origem.
  avaliarOrcamentoProjeto(p) {
    const totalReal = this.horasReaisProjeto(p);
    const eac = this.reprevisaoEAC(p);
    if (!p.horasVendidas) {
      return { nivel: 'neutro', motivo: 'Sem orçamento de horas definido', totalReal, eac, saldoDisponivel: null, pctConsumido: null, desvioEAC: null };
    }
    const saldoDisponivel = p.horasVendidas - totalReal;
    const pctConsumido = totalReal / p.horasVendidas;
    const desvioEAC = eac - p.horasVendidas;
    if (desvioEAC > 0) return { nivel: 'vermelho', motivo: 'Risco de derrapagem (reprevisão acima do estimado)', totalReal, eac, saldoDisponivel, pctConsumido, desvioEAC };
    if (pctConsumido > 0.85) return { nivel: 'amarelo', motivo: 'Perto do limite do orçamento', totalReal, eac, saldoDisponivel, pctConsumido, desvioEAC };
    return { nivel: 'verde', motivo: 'Dentro do orçamento', totalReal, eac, saldoDisponivel, pctConsumido, desvioEAC };
  },
  renderPortefolio() {
    const e = this.els;
    if (!e.gridPortefolio) return;
    const projetos = this.meusProjetosEnvolvidos();
    if (!projetos.length) {
      e.statsPortefolio.innerHTML = '';
      e.gridPortefolio.innerHTML = '<p style="color:var(--cinza-500)">Sem projetos carregados.</p>';
      return;
    }
    const contagemPrazo = { verde: 0, amarelo: 0, vermelho: 0, neutro: 0 };
    const contagemOrc = { verde: 0, amarelo: 0, vermelho: 0, neutro: 0 };

    const cartoes = projetos.map(p => {
      const prazo = this.avaliarPrazoProjeto(p);
      const orc = this.avaliarOrcamentoProjeto(p);
      contagemPrazo[prazo.nivel]++;
      contagemOrc[orc.nivel]++;
      const diasTexto = prazo.diasRestantes === undefined ? '' :
        (prazo.diasRestantes >= 0 ? `${prazo.diasRestantes} dia(s) até ao fim previsto` : `${Math.abs(prazo.diasRestantes)} dia(s) de atraso face ao previsto`);
      const orcTexto = orc.pctConsumido === null ? 'Sem horas vendidas definidas'
        : `${orc.totalReal.toFixed(0)}h reais de ${p.horasVendidas}h vendidas (${Math.round(orc.pctConsumido * 100)}%) · Reprevisão: ${orc.eac.toFixed(0)}h`;
      return `
        <div class="card-portfolio">
          <div class="port-head">
            <div>
              <div class="port-titulo">${escapeHtml(p.idInterno || '—')} — ${escapeHtml(p.nome)}${p.ativo === false ? '<span class="badge-suspenso">Suspenso</span>' : ''}</div>
              <div class="port-sub">${escapeHtml(p.cliente || 'Sem cliente')} · ${escapeHtml(p.estado)}</div>
            </div>
            <div class="port-badges">
              <span class="rag-dot rag-${prazo.nivel}" title="Prazo: ${escapeAttr(prazo.motivo)}"></span>
              <span class="rag-dot rag-${orc.nivel}" title="Orçamento: ${escapeAttr(orc.motivo)}"></span>
            </div>
          </div>
          <div class="port-bar"><div class="port-bar-fill" style="width:${Math.min(prazo.progresso, 100)}%"></div></div>
          <div class="port-meta">${prazo.progresso}% concluído · ${DateUtil.formatShort(DateUtil.parseISO(p.dataInicio))} – ${DateUtil.formatShort(DateUtil.parseISO(p.dataFim))}${diasTexto ? ' · ' + diasTexto : ''}</div>
          <div class="port-linha">Prazo: <span class="rag-texto rag-${prazo.nivel}">${escapeHtml(prazo.motivo)}</span></div>
          <div class="port-linha">Orçamento: <span class="rag-texto rag-${orc.nivel}">${escapeHtml(orc.motivo)}</span><br><span style="color:var(--cinza-500);font-size:11px;">${escapeHtml(orcTexto)}</span></div>
          <div class="port-acoes"><button class="btn btn-sm" data-abrir-portefolio="${p.id}">Abrir no Gantt</button></div>
        </div>`;
    }).join('');

    e.statsPortefolio.innerHTML = `
      <span><b>${projetos.length}</b> projeto(s)</span>
      <span>Prazo: <span class="rag-texto rag-verde">${contagemPrazo.verde} verde</span> · <span class="rag-texto rag-amarelo">${contagemPrazo.amarelo} amarelo</span> · <span class="rag-texto rag-vermelho">${contagemPrazo.vermelho} vermelho</span></span>
      <span>Orçamento: <span class="rag-texto rag-verde">${contagemOrc.verde} verde</span> · <span class="rag-texto rag-amarelo">${contagemOrc.amarelo} amarelo</span> · <span class="rag-texto rag-vermelho">${contagemOrc.vermelho} vermelho</span></span>`;
    e.gridPortefolio.innerHTML = cartoes;
    e.gridPortefolio.querySelectorAll('[data-abrir-portefolio]').forEach(btn => {
      btn.addEventListener('click', () => this.abrirProjetoNoGantt(btn.dataset.abrirPortefolio));
    });

    this.renderPortfolioGantt();
  },

  renderPortfolioGantt() {
    const e = this.els;
    if (!e.chipsProjetosPortGantt) return;
    const projetosBrutos = this.meusProjetosEnvolvidos();
    if (!this.selecaoPortGantt) this.selecaoPortGantt = new Set();
    if (!this.projetosVistosPortGantt) this.projetosVistosPortGantt = new Set();
    if (!this.ordemPortGantt) this.ordemPortGantt = [];
    const idsAtuais = new Set(projetosBrutos.map(p => p.id));
    // remove seleções/ordem de projetos entretanto eliminados
    this.selecaoPortGantt.forEach(id => { if (!idsAtuais.has(id)) this.selecaoPortGantt.delete(id); });
    this.ordemPortGantt = this.ordemPortGantt.filter(id => idsAtuais.has(id));
    // projetos novos (nunca vistos nesta sessão) entram selecionados por omissão e no fim da ordem
    projetosBrutos.forEach(p => {
      if (!this.projetosVistosPortGantt.has(p.id)) {
        this.projetosVistosPortGantt.add(p.id);
        this.selecaoPortGantt.add(p.id);
      }
      if (!this.ordemPortGantt.includes(p.id)) this.ordemPortGantt.push(p.id);
    });

    const projetos = projetosBrutos.slice().sort((a, b) => this.ordemPortGantt.indexOf(a.id) - this.ordemPortGantt.indexOf(b.id));

    e.chipsProjetosPortGantt.innerHTML = projetos.map(p => `
      <button type="button" class="chip-projeto ${this.selecaoPortGantt.has(p.id) ? 'ativo' : ''}" data-chip-projeto="${p.id}">${escapeHtml(p.idInterno || p.nome)}</button>
    `).join('') || '<span style="color:var(--cinza-500);font-size:12px;">Sem projetos.</span>';
    e.chipsProjetosPortGantt.querySelectorAll('[data-chip-projeto]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.chipProjeto;
        if (this.selecaoPortGantt.has(id)) this.selecaoPortGantt.delete(id); else this.selecaoPortGantt.add(id);
        this.renderPortfolioGantt();
      });
    });

    if (!this.colapsadosPortGantt) this.colapsadosPortGantt = new Set();
    const selecionados = projetos.filter(p => this.selecaoPortGantt.has(p.id));
    const linhas = PortfolioGantt.construirLinhas(selecionados, this.colapsadosPortGantt);

    e.corpoTabelaPortGantt.innerHTML = linhas.length ? linhas.map(l => {
      if (l.tipo === 'projeto') {
        const p = l.projeto;
        const colapsado = this.colapsadosPortGantt.has(p.id);
        return `<tr class="linha-projeto-port">
          <td colspan="4">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <span><span class="toggle-filhos" data-toggle-projeto="${p.id}">${colapsado ? '▶' : '▼'}</span> ${escapeHtml(p.idInterno || '')} — ${escapeHtml(p.nome)}${p.cliente ? ` (${escapeHtml(p.cliente)})` : ''}</span>
              <span class="port-mover">
                <button type="button" class="btn-icon" data-mover-projeto="${p.id}" data-dir="-1" title="Mover projeto para cima">↑</button>
                <button type="button" class="btn-icon" data-mover-projeto="${p.id}" data-dir="1" title="Mover projeto para baixo">↓</button>
              </span>
            </div>
          </td>
        </tr>`;
      }
      const t = l.tarefa;
      return `<tr class="linha-tarefa-port" data-projeto-id="${l.projeto.id}" data-tarefa-id="${t.id}">
        <td style="padding-left:20px;">${escapeHtml(t.nome)}</td>
        <td>${DateUtil.formatShort(DateUtil.parseISO(t.inicio))}</td>
        <td>${DateUtil.formatShort(DateUtil.parseISO(t.fim))}</td>
        <td>${t.progresso}%</td>
      </tr>`;
    }).join('') : '<tr class="empty-row"><td colspan="4" style="text-align:center;color:var(--cinza-500);padding:16px">Seleciona pelo menos um projeto.</td></tr>';
    e.corpoTabelaPortGantt.querySelectorAll('[data-toggle-projeto]').forEach(span => {
      span.addEventListener('click', () => {
        const id = span.dataset.toggleProjeto;
        if (this.colapsadosPortGantt.has(id)) this.colapsadosPortGantt.delete(id); else this.colapsadosPortGantt.add(id);
        this.renderPortfolioGantt();
      });
    });
    e.corpoTabelaPortGantt.querySelectorAll('[data-mover-projeto]').forEach(btn => {
      btn.addEventListener('click', () => this.moverProjetoPortGantt(btn.dataset.moverProjeto, parseInt(btn.dataset.dir, 10)));
    });
    e.corpoTabelaPortGantt.querySelectorAll('.linha-tarefa-port').forEach(tr => {
      tr.addEventListener('click', () => {
        this.selecionarProjeto(tr.dataset.projetoId);
        this.selecionarTarefa(tr.dataset.tarefaId);
        this.renderProjetoSelect();
        this.irParaAba('gantt');
      });
    });

    const zoom = parseInt(e.selZoomPortGantt.value, 10) || 14;
    PortfolioGantt.render(e.ganttContainerPortfolio, selecionados, { zoom, colapsados: this.colapsadosPortGantt });
  },
  moverProjetoPortGantt(id, direcao) {
    if (!this.ordemPortGantt) return;
    const idx = this.ordemPortGantt.indexOf(id);
    const novoIdx = idx + direcao;
    if (idx === -1 || novoIdx < 0 || novoIdx >= this.ordemPortGantt.length) return;
    const tmp = this.ordemPortGantt[idx];
    this.ordemPortGantt[idx] = this.ordemPortGantt[novoIdx];
    this.ordemPortGantt[novoIdx] = tmp;
    this.renderPortfolioGantt();
  },

  // ---------- Agendamento automático ----------
  recalcularAgendamento(p) {
    for (let iter = 0; iter < 3; iter++) {
      this.recomputarResumos(p);
      this.relaxarPredecessoras(p);
    }
    this.recomputarResumos(p);
    this.aplicarProgressoAuto(p);
  },
  recomputarResumos(p) {
    const raizes = p.tarefas.filter(t => t.parentId === null);
    // Devolve as horas previstas (escritas de propósito) da tarefa e de tudo o que está por baixo dela — o peso da tarefa na % do resumo acima.
    const visitar = (t) => {
      const filhos = this.filhosDe(p, t.id);
      if (filhos.length === 0) return this.temPrevistasExplicitas(t) ? this.horasPrevistasTarefa(t) : 0;
      const previstas = filhos.map(visitar);
      const inicios = filhos.map(f => DateUtil.parseISO(f.inicio).getTime());
      const fins = filhos.map(f => DateUtil.parseISO(f.fim).getTime());
      t.inicio = DateUtil.toISO(new Date(Math.min(...inicios)));
      t.fim = DateUtil.toISO(new Date(Math.max(...fins)));
      // % do resumo: média das % das filhas pesada pelas horas previstas (js/progresso-logica.js).
      t.progresso = ProgressoLogica.mediaResumo(filhos.map((f, i) => ({
        progresso: f.progresso, previstas: previstas[i], dias: DateUtil.diffDays(DateUtil.parseISO(f.inicio), DateUtil.parseISO(f.fim)) + 1
      })));
      return previstas.reduce((a, b) => a + b, 0);
    };
    raizes.forEach(visitar);
  },
  // As regras (modo automático, data fixa, "como até aqui") vivem em js/agendamento-logica.js.
  relaxarPredecessoras(p) {
    const folhas = p.tarefas.filter(t => !this.temFilhos(p, t.id));
    Agendamento.relaxar(folhas, this.mapaTarefas(p), { feriados: this.feriadosSet() });
  },
  mapaTarefas(p) { return new Map(p.tarefas.map(t => [t.id, t])); },
  feriadosSet() { return new Set((this.state.feriados || []).map(f => f.data)); },

  // ---------- Flatten / render ----------
  flatten(p) {
    const out = [];
    const visitar = (parentId, nivel) => {
      p.tarefas.filter(t => t.parentId === parentId).forEach(t => {
        out.push({ tarefa: t, nivel });
        if (!this.colapsadas.has(t.id)) visitar(t.id, nivel + 1);
      });
    };
    visitar(null, 0);
    return out;
  },
  // O que se vê no Gantt (tabela e barras): igual a flatten, mas com o filtro "Consultor" aplicado — ficam as tarefas em que
  // essa pessoa está, mais as tarefas-pai que as contêm (para a estrutura continuar legível). As operações que mexem na ordem
  // ou na estrutura usam flatten (a lista toda) e os botões respetivos ficam escondidos enquanto o filtro está ativo.
  flattenVisivel(p) {
    const lista = this.flatten(p);
    if (!this.filtroConsultorGantt) return lista;
    const ids = this.idsTarefasDoConsultor(p, this.filtroConsultorGantt);
    return lista.filter(x => ids.has(x.tarefa.id));
  },
  idsTarefasDoConsultor(p, recursoId) {
    const ids = new Set();
    const porId = new Map(p.tarefas.map(t => [t.id, t]));
    const paisIds = new Set(p.tarefas.map(t => t.parentId).filter(Boolean));
    p.tarefas.forEach(t => {
      if (paisIds.has(t.id) || !(t.recursoIds || []).includes(recursoId)) return;
      for (let x = t; x && !ids.has(x.id); x = x.parentId ? porId.get(x.parentId) : null) ids.add(x.id);
    });
    return ids;
  },
  // Caixa "Consultor" do Gantt: só quem está em alguma tarefa do projeto aberto; guarda a escolha enquanto fizer sentido.
  renderFiltroConsultorGantt(p) {
    const sel = this.els.selConsultorFiltroGantt;
    if (!sel) return;
    const contagem = new Map();
    if (p) {
      const paisIds = new Set(p.tarefas.map(t => t.parentId).filter(Boolean));
      p.tarefas.forEach(t => { if (!paisIds.has(t.id)) (t.recursoIds || []).forEach(rid => contagem.set(rid, (contagem.get(rid) || 0) + 1)); });
    }
    const pessoas = [...contagem.keys()].map(id => this.state.recursos.find(r => r.id === id)).filter(Boolean)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    if (this.filtroConsultorGantt && !contagem.has(this.filtroConsultorGantt)) this.filtroConsultorGantt = '';
    sel.innerHTML = '<option value="">Todos os consultores</option>' +
      pessoas.map(r => `<option value="${escapeAttr(r.id)}">${escapeHtml(r.nome)} (${contagem.get(r.id)})</option>`).join('');
    sel.value = this.filtroConsultorGantt;
    sel.style.display = pessoas.length ? '' : 'none';
    sel.classList.toggle('filtro-ativo', !!this.filtroConsultorGantt);
  },

  // ---------- Cliente do projeto (conta do CRM) ----------
  // O projeto guarda a ligação à conta (contaId) e o nome dela (cliente). Escolher a conta é para quem tem acesso ao CRM; os outros veem o nome.
  podeEscolherConta() { return Crm.podeVer() && Crm.carregado && Sync.temContaId !== false; },
  // Carrega as contas em segundo plano (um pedido de cada vez) e redesenha as caixas de cliente quando chegarem.
  carregarContasParaProjetos() {
    if (!Crm.podeVer() || Crm.carregado || Sync.temContaId === false || this._contasAPedir) return;
    this._contasAPedir = true;
    Crm.carregar().then(() => { this._contasAPedir = false; if (Crm.carregado) { this.renderInfoProjeto(); this.renderTabelaProjetos(); } })
      .catch(() => { this._contasAPedir = false; });
  },
  opcoesContas(selecionadaId, vazio) {
    const contas = (Crm.d.contas || []).slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    return `<option value="">${escapeHtml(vazio)}</option>` +
      contas.map(c => `<option value="${escapeAttr(c.id)}"${c.id === selecionadaId ? ' selected' : ''}>${escapeHtml(c.nome)}</option>`).join('');
  },
  // Texto da opção vazia numa caixa de cliente: avisa que falta a conta (e mostra o texto antigo, se houver).
  rotuloSemConta(p) { return '⚠ Sem conta associada' + (p.cliente ? ` (texto atual: ${p.cliente})` : ''); },
  definirContaProjeto(p, contaId) {
    const conta = Crm.idx.conta && Crm.idx.conta.get(contaId);
    if (!p || !conta || !this.possoEditarProjeto(p.id)) { this.renderInfoProjeto(); this.renderTabelaProjetos(); return; } // escolher "sem conta" não desliga
    p.contaId = conta.id; p.cliente = conta.nome; p._contaAlterada = true;
    if (p.id === this.state.projetoAtivoId) this.filtroClienteGantt = '';
    this.persist();
    this.renderInfoProjeto(); this.renderTabelaProjetos(); this.renderProjetoSelect();
  },
  // Conta com o nome alterado, ou fundida noutra: os projetos das contas "antigasIds" ficam ligados a "novaId", com o seu nome.
  atualizarClienteDosProjetos(antigasIds, novaId, nome) {
    let mudou = 0;
    Object.values(this.state.projetos).forEach(p => {
      if (!p.contaId || !antigasIds.includes(p.contaId) || (p.contaId === novaId && p.cliente === nome)) return;
      p.contaId = novaId; p.cliente = nome; p._contaAlterada = true; mudou++;
    });
    if (mudou) { this.persist(); this.renderProjetoSelect(); this.renderInfoProjeto(); }
  },
  limparFiltrosProjetoGantt() {
    if (this.els.selGestorFiltroGantt) this.els.selGestorFiltroGantt.value = '';
    this.filtroGestorGantt = ''; this.filtroClienteGantt = '';
  },

  renderProjetoSelect() {
    const sel = this.els.selProjeto;
    const selGestor = this.els.selGestorFiltroGantt;
    let projetos = this.projetosQuePossoVer().slice().sort((a, b) => this.compararProjetos(a, b));
    if (this.souAdmin() && selGestor) {
      // Esta função é ao mesmo tempo o render E o "handler" do próprio <select> (não há um
      // aplicarFiltroGestorGantt à parte) — por isso um simples "||" com this.filtroGestorGantt
      // ficaria preso para sempre no valor por omissão (mesmo depois de o Administrador escolher
      // "Todos os gestores", o valor ficava "" só até este render seguinte, que o repunha). Semeia-
      // se o valor por omissão (de aplicarFiltrosPorDefeito) só UMA VEZ, no primeiro render desta
      // sessão; depois disso, o <select> é sempre a única fonte de verdade.
      const valorAtual = this._filtroGestorGanttSemeado ? selGestor.value : (this.filtroGestorGantt || '');
      this._filtroGestorGanttSemeado = true;
      selGestor.innerHTML = this.opcoesFiltroGestor('Todos os gestores', projetos);
      selGestor.value = valorAtual;
      this.filtroGestorGantt = selGestor.value;
      if (this.filtroGestorGantt) projetos = projetos.filter(p => this.ehGestorDoProjeto(p, this.filtroGestorGantt));
    }
    // Cliente: só os dos projetos que o filtro de gestor deixou; se o escolhido deixar de existir, volta a "todos".
    const selCliente = this.els.selClienteFiltroGantt;
    if (selCliente) {
      const clientes = CrmLogica.clientesParaFiltro(projetos);
      if (this.filtroClienteGantt && !clientes.some(c => c.chave === this.filtroClienteGantt)) this.filtroClienteGantt = '';
      selCliente.innerHTML = '<option value="">Todos os clientes</option>' +
        clientes.map(c => `<option value="${escapeAttr(c.chave)}">${escapeHtml(c.nome)} (${c.n})</option>`).join('');
      selCliente.value = this.filtroClienteGantt;
      selCliente.classList.toggle('filtro-ativo', !!this.filtroClienteGantt);
      if (this.filtroClienteGantt) projetos = projetos.filter(p => CrmLogica.chaveCliente(p.cliente) === this.filtroClienteGantt);
    }
    // O projeto ativo pode ter ficado de fora deste filtro (ex.: escolher um Gestor cujo projeto
    // ativo não é nenhum dos dele) — sem isto, o <select> mostrava visualmente o único projeto
    // desse Gestor (o browser seleciona a primeira opção por omissão, já que nenhuma tinha
    // "selected"), mas o Gantt continuava a mostrar o projeto anterior: nada chamava
    // selecionarProjeto/renderTudo só por o filtro ter mudado. Só há um sítio de onde escolher —
    // o primeiro da lista já filtrada — quando o próprio filtro deixa apenas essa opção.
    if (projetos.length && !projetos.some(p => p.id === this.state.projetoAtivoId)) {
      this.selecionarProjeto(projetos[0].id);
    }
    // O cliente já se escolhe na caixa ao lado: aqui o projeto aparece só pelo nome e referência. Com "Todos os clientes" as opções vêm
    // agrupadas por cliente (título do grupo), para distinguir projetos com o mesmo nome.
    sel.innerHTML = '';
    let grupo = null;
    projetos.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = this.montarRotuloProjeto('', p.nome, p.idInterno) + (p.ativo === false ? ' ⏸ Suspenso' : '');
      if (p.id === this.state.projetoAtivoId) opt.selected = true;
      if (this.filtroClienteGantt) { sel.appendChild(opt); return; }
      const cliente = String(p.cliente || '').trim() || '(sem cliente)';
      if (!grupo || grupo.label !== cliente) { grupo = document.createElement('optgroup'); grupo.label = cliente; sel.appendChild(grupo); }
      grupo.appendChild(opt);
    });
  },

  // Cada alteração chama renderTudo, e redesenhar TODOS os separadores a cada alteração custava quase um segundo num projeto grande.
  // Agora só se refaz o separador que está à vista; os outros ficam marcados como "sujos" e refazem-se quando se abrem (irParaAba).
  //  - REFEITAS_AO_ABRIR: o irParaAba já as desenha de qualquer maneira — basta não as desenhar enquanto o separador está escondido;
  //  - ABAS_SUJAS: o irParaAba não as desenha, por isso ficam marcadas e refazem-se na abertura (refazerAbaSuja).
  // O que é barato, ou que alimenta caixas de escolha usadas noutros sítios, continua a refazer-se sempre.
  REFEITAS_AO_ABRIR: { dashboard: ['renderDashboard'], gantt: ['renderGanttAtual'], dia: ['renderRegistoDia'], alocacoes: ['renderCalendarioAlocacoes'], definicoes: ['verEstadoBackup'] },
  ABAS_SUJAS: {
    gantt: ['renderTabelaTarefas'], projetos: ['renderTabelaProjetos'], portefolio: ['renderPortefolio'], orcprev: ['renderQuadroOrcprev'],
    ausencias: ['renderTabelaAusencias', 'renderCalendarioEquipaAusencias', 'renderCalendarioFerias'],
    capacidade: ['renderFiltroEquipaCap', 'renderCapacidade'], registo: ['renderTabelaRegistos'], faturacao: ['renderFaturacao'],
    acompanhamento: ['renderAcompanhamento']
  },
  _abasSujas: new Set(),
  refazerAbaSuja(aba) {
    if (!this._abasSujas.has(aba)) return;
    this._abasSujas.delete(aba);
    (this.ABAS_SUJAS[aba] || []).forEach(f => this[f]());
  },
  renderTudo() { this.comCacheHorasReais(() => this._renderTudo()); },
  _renderTudo() {
    // As horas reais podem ter mudado desde a última vez: atualiza a % das tarefas em modo automático.
    Object.values(this.state.projetos).forEach(pr => { if ((pr.tarefas || []).some(t => t.progAuto)) this.aplicarProgressoAuto(pr); });
    this.aplicarPermissoesUI();
    this.renderNotificacoes();
    this.renderInfoProjeto();
    Object.keys(this.ABAS_SUJAS).forEach(aba => { if (aba === this.abaAtiva) { this._abasSujas.add(aba); this.refazerAbaSuja(aba); } else this._abasSujas.add(aba); });
    Object.entries(this.REFEITAS_AO_ABRIR).forEach(([aba, fns]) => { if (aba === this.abaAtiva) fns.forEach(f => this[f]()); });
    this.renderTabelaRecursosCentral();
    this.renderTabelaDepartamentos();
    this.renderTabelaEquipas();
    this.renderTabelaTiposTrabalho();
    this.renderTabelaFeriados();
    this.renderFormRegisto();
    this.renderFormReservaViatura();
    this.renderTabelaReservasViatura();
    this.renderDefinicoes();
    if (this.abaAtiva === 'analise') this.renderAnalise();
    if (this.abaAtiva === 'financeiro') this.renderFinanceiro();
    if (this.abaAtiva === 'previsao') Previsao.render();
  },

  // Esconde/mostra grupos de navegação, separadores e botões consoante o papel do utilizador
  // autenticado. Chamado a cada renderTudo() — é barato (só toggles de style.display) e mantém a
  // interface correta mesmo depois de o próprio administrador alterar um papel.
  aplicarPermissoesUI() {
    const e = this.els;
    const admin = this.souAdmin();
    const gestorDeAlgo = this.souGestorDeAlgumProjeto();
    const liderDeAlgo = this.souLiderDeAlgumaEquipa();
    // O grupo "Equipa" fica sempre visível a toda a gente — "Feriados & Ausências" (as tuas
    // próprias ausências) já é para qualquer pessoa. Alocações/Capacidade, dentro dele, continuam
    // só para quem gere algo (Gestor de Projeto ou Team Leader/Diretor) — ver
    // recursosDaMinhaEquipaGestao/recursosDaMinhaLideranca e a nota grande em renderCapacidade.
    // "Faturação" fica só para Gestor de Projeto — um Team Leader puro (sem ser também gestor de
    // nenhum projeto) não gere dinheiro de projeto nenhum só por liderar pessoas.
    if (e.grupoBtnEquipa) e.grupoBtnEquipa.style.display = '';
    // "Comercial" (CRM): só Administradores, Diretores e Team Leaders — o mesmo critério das regras da
    // base de dados (ver crm_tem_acesso em schema.sql), que é quem realmente protege os dados.
    const verCrm = Crm.podeVer();
    if (e.grupoBtnComercial) e.grupoBtnComercial.style.display = verCrm ? '' : 'none';
    if (!verCrm && this.abaAtiva && this.abaAtiva.startsWith('crm')) this.irParaAba('dashboard');
    if (e.tabBtnAlocacoes) e.tabBtnAlocacoes.style.display = (admin || gestorDeAlgo || liderDeAlgo) ? '' : 'none';
    if (e.tabBtnCapacidade) e.tabBtnCapacidade.style.display = (admin || gestorDeAlgo || liderDeAlgo) ? '' : 'none';
    // "Feriados" (nacionais/empresa, ficheiro central) é só do Administrador ver e editar — não tem
    // nada de pessoal para mostrar a mais ninguém. "Ausências" (separador irmão) abre a toda a
    // gente: cada um gere as suas próprias (sujeitas a aprovação — ver
    // App.adicionarAusencia/aprovarAusencia), Team Leader/Diretor gere também as da sua equipa/
    // departamento.
    if (e.tabBtnFeriados) e.tabBtnFeriados.style.display = admin ? '' : 'none';
    // "Análise" de horas: só Administradores e Team Leaders/Diretores (cada um vê o seu âmbito).
    if (e.tabBtnAnalise) e.tabBtnAnalise.style.display = this.podeVerAnalise() ? '' : 'none';
    if (!this.podeVerAnalise() && this.abaAtiva === 'analise') this.irParaAba('dashboard');
    // Acompanhamento Financeiro (proveito reconhecido/planeado/faturado): dados sensíveis, cruzando
    // faturação com horas de toda a empresa — só o Administrador, para já (ver a conversa de
    // desenho no histórico; fácil de alargar a Diretores mais tarde se fizer falta).
    if (e.tabBtnFinanceiro) e.tabBtnFinanceiro.style.display = this.podeVerFinanceiro() ? '' : 'none';
    if (!this.podeVerFinanceiro() && this.abaAtiva === 'financeiro') this.irParaAba('dashboard');
    // Previsão: Administrador, diretores (o seu departamento) e team leaders (as suas áreas) — ver Previsao.ambito.
    if (e.tabBtnPrevisao) e.tabBtnPrevisao.style.display = Previsao.podeVer() ? '' : 'none';
    if (!Previsao.podeVer() && this.abaAtiva === 'previsao') this.irParaAba('dashboard');
    if (e.btnAddFeriado) e.btnAddFeriado.style.display = admin ? '' : 'none';
    // "Vista de Equipa" (calendário de ausências por dia, colorido por pessoa) só para quem lidera/
    // dirige alguma coisa, ou Admin — para os outros não há aqui equipa nenhuma para ver.
    if (e.btnModoAusEquipa) e.btnModoAusEquipa.style.display = (admin || liderDeAlgo) ? '' : 'none';
    // A "Lista" (tabela editável de ausências) é uma ferramenta de quem aprova: Team Leader/Diretor/Admin. Aos consultores
    // gerava confusão — ficam só com o Calendário de Ausências, onde marcam férias, baixas, formação e outras.
    if (e.btnModoAusLista) e.btnModoAusLista.style.display = this.podeVerListaAusencias() ? '' : 'none';
    if (this.abaAtiva === 'ausencias' && this.modoAusencias === 'lista' && !this.podeVerListaAusencias()) this.aplicarModoAusencias();
    // O grupo "Financeiro" também aparece a um team leader que não gere projetos: só com a Previsão, sem a Faturação.
    if (e.grupoBtnFaturacao) e.grupoBtnFaturacao.style.display = (gestorDeAlgo || Previsao.podeVer()) ? '' : 'none';
    const tabFaturacao = document.querySelector('.tab-btn[data-tab="faturacao"]');
    if (tabFaturacao) tabFaturacao.style.display = gestorDeAlgo ? '' : 'none';
    if (e.grupoBtnConfiguracoes) e.grupoBtnConfiguracoes.style.display = admin ? '' : 'none';
    // Ativos → Licenças: valores de custo, só Administrador e Diretores (a base de dados aplica a mesma regra — ver supabase/licencas.sql).
    const verLicencas = Licencas.podeVer();
    if (e.grupoBtnAtivos) e.grupoBtnAtivos.style.display = verLicencas ? '' : 'none';
    if (!verLicencas && this.abaAtiva === 'licencas') this.irParaAba('dashboard');
    if (e.tabBtnAcompanhamento) e.tabBtnAcompanhamento.style.display = gestorDeAlgo ? '' : 'none';
    if (e.selGestorFiltroGantt) e.selGestorFiltroGantt.style.display = admin ? '' : 'none';
    ['btnNovoProjeto', 'btnNovoProjeto2', 'btnDuplicarProjeto', 'btnEliminarProjeto'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.style.display = admin ? '' : 'none';
    });
    if (!admin && ['recursos', 'definicoes', 'tiposTrabalho', 'orcprev', 'feriados', 'crmFunil'].includes(this.abaAtiva)) this.irParaAba('dashboard');
    // "gestorDeAlgo" já inclui souAdmin() (ver souGestorDeAlgumProjeto) — não precisa de "!admin"
    // à parte em nenhuma destas condições.
    if (!gestorDeAlgo && !liderDeAlgo && (this.abaAtiva === 'capacidade' || this.abaAtiva === 'alocacoes')) this.irParaAba('dashboard');
    if (!gestorDeAlgo && ['faturacao', 'acompanhamento'].includes(this.abaAtiva)) this.irParaAba('dashboard');
  },

  // ---------- Tab: Início (Dashboard pessoal) ----------
  // Cartões de "o que preciso de saber hoje" — cada um só lê dados que já existem noutro lado
  // (tarefas, next steps, faturas, ausências); nada aqui é gravado, é tudo derivado no momento do
  // render. Os dois últimos (Faturação a vencer / Ausências da equipa) só fazem sentido para quem
  // gere alguma coisa — para um Consultor simples ficam sempre de fora, mesmo que os "ligasse" no
  // painel de personalizar (esse painel nem lhos oferece — ver renderPainelPersonalizarDashboard).
  // Janela de dias úteis olhada para trás pelo alerta de registo incompleto (widgets
  // "meusDiasIncompletos"/"equipaDiasIncompletos") — ver App.diasIncompletosRecurso.
  DIAS_JANELA_REGISTO_INCOMPLETO: 10,
  DASHBOARD_WIDGETS: [
    { key: 'agendaHoje', label: 'A minha agenda de hoje' },
    { key: 'proximos7dias', label: 'Próximos 7 dias' },
    { key: 'meusPassos', label: 'Os meus Next Steps' },
    { key: 'minhasAcoes', label: 'As minhas ações de reuniões' },
    { key: 'meusProjetos', label: 'Os meus projetos' },
    { key: 'registoRapido', label: 'Registar horas de hoje' },
    { key: 'meusDiasIncompletos', label: 'Os meus dias por preencher' },
    { key: 'minhasAusencias', label: 'As minhas ausências' },
    { key: 'ausenciasParaAprovar', label: 'Pedidos de ausência para aprovar (Team Leader/Diretor/Admin)' },
    { key: 'faturacaoAVencer', label: 'Faturação a vencer (Gestor/Admin)' },
    { key: 'ausenciasEquipa', label: 'Ausências da equipa (Gestor/Admin)' },
    { key: 'equipaDiasIncompletos', label: 'Registos incompletos da equipa (Team Leader/Diretor/Admin)' },
    { key: 'consultoresRisco', label: 'Consultores em risco de sobre-alocação (Gestor/Admin)' },
    { key: 'crmComercial', label: 'Comercial: as minhas oportunidades e follow-ups (Team Leader/Diretor/Admin)' },
    { key: 'interessesID', label: 'Interesses de I&D: registar e os que tenho para rever' },
    { key: 'saidasPorResolver', label: 'Saídas por resolver: pessoas que saem e o que tens de passar (Gestor/Team Leader/Diretor/Admin)' }
  ],
  // Visível para quem gere projetos OU lidera equipas (ou é Administrador) — ao contrário dos dois grupos acima, que são só de um deles.
  WIDGETS_RESPONSAVEL: ['saidasPorResolver'],
  WIDGETS_GESTOR_ADMIN: ['faturacaoAVencer', 'ausenciasEquipa', 'consultoresRisco'],
  WIDGETS_LIDER_ADMIN: ['ausenciasParaAprovar', 'equipaDiasIncompletos', 'crmComercial'],
  // Preferência só do lado do cliente (localStorage, tal como colunasEscondidasProjetosSet) — cada
  // browser/pessoa escolhe os seus, sem precisar de nenhuma tabela nova.
  dashboardWidgetsOcultosSet() {
    return new Set(this.lerPrefsUI().dashboardWidgetsOcultos || []);
  },
  alternarWidgetDashboard(key) {
    const ocultos = this.dashboardWidgetsOcultosSet();
    if (ocultos.has(key)) ocultos.delete(key); else ocultos.add(key);
    this.gravarPrefUI('dashboardWidgetsOcultos', [...ocultos]);
    this.renderDashboard();
  },
  renderPainelPersonalizarDashboard() {
    if (!this.els.painelPersonalizarDashboard) return;
    const ocultos = this.dashboardWidgetsOcultosSet();
    const gestorOuAdmin = this.souAdmin() || this.souGestorDeAlgumProjeto();
    const liderOuAdmin = this.souAdmin() || this.souLiderDeAlgumaEquipa();
    const widgets = this.DASHBOARD_WIDGETS.filter(w =>
      (gestorOuAdmin || !this.WIDGETS_GESTOR_ADMIN.includes(w.key)) &&
      (liderOuAdmin || !this.WIDGETS_LIDER_ADMIN.includes(w.key)) &&
      (gestorOuAdmin || liderOuAdmin || !this.WIDGETS_RESPONSAVEL.includes(w.key)));
    this.els.painelPersonalizarDashboard.innerHTML = widgets.map(w => `
      <label style="display:flex;gap:8px;align-items:center;padding:5px 12px;font-size:12.5px;cursor:pointer;">
        <input type="checkbox" data-widget="${w.key}" ${ocultos.has(w.key) ? '' : 'checked'}> ${escapeHtml(w.label)}
      </label>`).join('');
    this.els.painelPersonalizarDashboard.insertAdjacentHTML('beforeend', '<div style="padding:6px 12px 2px;font-size:12px;border-top:1px solid var(--cinza-200);margin-top:4px;"><a href="#" data-dash-repor-ordem="1">↺ Repor a ordem dos cartões</a><div class="hint" style="margin:2px 0 0;">Arrasta a pega ⠿ de um cartão para o mudar de sítio.</div></div>');
    const reporOrdem = this.els.painelPersonalizarDashboard.querySelector('[data-dash-repor-ordem]');
    if (reporOrdem) reporOrdem.addEventListener('click', (ev) => { ev.preventDefault(); this.reporOrdemDashboard(); });
    this.els.painelPersonalizarDashboard.querySelectorAll('input[data-widget]').forEach(chk => {
      chk.addEventListener('change', () => this.alternarWidgetDashboard(chk.dataset.widget));
    });
  },
  // ---------- Início: ordem dos cartões (arrastar) ----------
  // Cada cartão tem uma chave (data-cartao) e uma pega "⠿" no canto: arrastar muda o lugar, ou com a pega em foco as setas
  // movem-no. A ordem fica só neste browser (preferência "dashboardOrdem"), como o resto de "⚙ Personalizar". Regras puras em
  // js/dashboard-ordem.js.
  dashboardOrdemGuardada() {
    const o = this.lerPrefsUI().dashboardOrdem;
    return Array.isArray(o) ? o : [];
  },
  cartoesDoDashboard() {
    const g = this.els.dashboardGrelha;
    return g ? [...g.children].filter(c => c.classList && c.classList.contains('dash-cartao') && c.dataset.cartao) : [];
  },
  aplicarOrdemDashboard() {
    const g = this.els.dashboardGrelha;
    const cartoes = this.cartoesDoDashboard();
    if (!g || cartoes.length < 2) return;
    const porChave = new Map(cartoes.map(c => [c.dataset.cartao, c]));
    DashboardOrdem.ordenar(cartoes.map(c => c.dataset.cartao), this.dashboardOrdemGuardada()).forEach(k => g.appendChild(porChave.get(k)));
  },
  guardarOrdemDashboard() {
    this.gravarPrefUI('dashboardOrdem', DashboardOrdem.paraGuardar(this.cartoesDoDashboard().map(c => c.dataset.cartao), this.dashboardOrdemGuardada()));
  },
  reporOrdemDashboard() {
    this.gravarPrefUI('dashboardOrdem', []);
    this.renderDashboard();
  },
  ligarArrastarCartoesDashboard() {
    const g = this.els.dashboardGrelha;
    if (!g || g._arrastarLigado) return;
    g._arrastarLigado = true;
    let arrastado = null;
    // Só se arrasta pela pega (senão seria impossível selecionar texto ou deslizar a lista dentro de um cartão).
    g.addEventListener('mousedown', ev => { const h = ev.target.closest('.dash-arrastar'); if (h) h.closest('.dash-cartao').draggable = true; });
    g.addEventListener('dragstart', ev => {
      const c = ev.target.closest && ev.target.closest('.dash-cartao');
      if (!c || !c.draggable) return;
      arrastado = c;
      c.classList.add('a-arrastar');
      if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; try { ev.dataTransfer.setData('text/plain', c.dataset.cartao); } catch (e) { /* ignora */ } }
    });
    g.addEventListener('dragover', ev => {
      if (!arrastado) return;
      ev.preventDefault();
      const alvo = ev.target.closest('.dash-cartao');
      if (!alvo || alvo === arrastado) return;
      const r = alvo.getBoundingClientRect();
      const dx = (ev.clientX - (r.left + r.width / 2)) / r.width, dy = (ev.clientY - (r.top + r.height / 2)) / r.height;
      const antes = Math.abs(dx) > Math.abs(dy) ? dx < 0 : dy < 0;     // lado a lado decide pelo x; em coluna pelo y
      if (antes ? alvo.previousElementSibling === arrastado : alvo.nextElementSibling === arrastado) return;
      g.insertBefore(arrastado, antes ? alvo : alvo.nextElementSibling);
    });
    g.addEventListener('drop', ev => { if (arrastado) ev.preventDefault(); });
    g.addEventListener('dragend', () => {
      if (!arrastado) return;
      arrastado.classList.remove('a-arrastar');
      arrastado.draggable = false;
      arrastado = null;
      this.guardarOrdemDashboard();
    });
    // Teclado: com a pega em foco, setas para trás/para a frente.
    g.addEventListener('keydown', ev => {
      const h = ev.target.closest && ev.target.closest('.dash-arrastar');
      if (!h) return;
      const c = h.closest('.dash-cartao');
      let moveu = false;
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') { const p = c.previousElementSibling; if (p) { g.insertBefore(c, p); moveu = true; } }
      else if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') { const n = c.nextElementSibling; if (n) { g.insertBefore(n, c); moveu = true; } }
      else return;
      ev.preventDefault();
      if (moveu) { this.guardarOrdemDashboard(); c.querySelector('.dash-arrastar').focus(); }
    });
  },
  alternarPainelPersonalizarDashboard() {
    const aberto = this.els.painelPersonalizarDashboard.classList.toggle('aberto');
    if (aberto) this.renderPainelPersonalizarDashboard();
  },
  // "key", quando passado, casa com as chaves de "ocultos"/"contarNotificacoes" e marca o cartão
  // com data-cartao="chave" — é assim que o popup do sino (ver irParaCartaoDashboard) sabe para
  // onde saltar e qual destacar.
  cartaoDashboard(titulo, corpoHtml, extraHead, key) {
    return `<div class="dash-cartao"${key ? ` data-cartao="${key}"` : ''}>
      <div class="dash-cartao-head"><h3>${titulo}</h3>${extraHead || ''}${key ? '<button type="button" class="dash-arrastar" title="Arrasta para mudar a ordem dos cartões (ou usa as setas do teclado)" aria-label="Mudar a posição deste cartão">⠿</button>' : ''}</div>
      <div class="dash-cartao-corpo">${corpoHtml}</div>
    </div>`;
  },
  // Quantos dos meus próprios Next Steps (não fechados, atribuídos a mim) já passaram da data
  // prevista — mesmo critério do aviso "⚠" já usado na lista completa (ver proximoPassoAtrasado).
  meusPassosAtrasadosCount() {
    const perfil = this.perfilAtual();
    if (!perfil || !perfil.recursoId) return 0;
    let n = 0;
    Object.values(this.state.projetos).forEach(p => (p.proximosPassos || []).forEach(pp => {
      if (pp.responsavelId === perfil.recursoId && this.proximoPassoAtrasado(pp)) n++;
    }));
    return n;
  },
  // Quantas faturas por emitir vencem nos próximos 30 dias, nos projetos que posso editar — mesmo
  // critério do cartão "Faturação a vencer".
  faturasAVencerCount() {
    const daqui30ISO = DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(DateUtil.todayISO()), 30));
    let n = 0;
    this.meusProjetosEnvolvidos().filter(p => this.possoEditarProjeto(p.id)).forEach(p => {
      (p.faturas || []).forEach(f => { if (!f.emitida && f.dataPrevista && f.dataPrevista <= daqui30ISO) n++; });
    });
    return n;
  },
  // Quantas pessoas da minha equipa de gestão têm sobre-alocação real detetada — mesmo critério do
  // cartão "Consultores em risco".
  consultoresRiscoCount() {
    Capacidade.limparCaches();
    return this.recursosDaMinhaEquipaGestao().filter(r => Capacidade.intervalosCriticos({ id: r.id }).length > 0).length;
  },
  // Quantas pessoas da minha equipa (liderança, não gestão de projeto) têm pelo menos um dia por
  // preencher na janela — mesmo critério do cartão "Registos incompletos da equipa".
  equipaDiasIncompletosCount() {
    return this.recursosDaMinhaEquipaLideranca().filter(r => this.diasIncompletosRecurso(r.id, this.DIAS_JANELA_REGISTO_INCOMPLETO).length > 0).length;
  },
  // Soma tudo o que já é mostrado nos cartões do Dashboard num único número, para o sino da topbar
  // — não introduz nenhum critério novo, só agrega os já existentes (registo incompleto, next
  // steps atrasados, e para quem gere algo, faturação a vencer e sobre-alocação).
  // Interesses de I&D de que sou responsável com a data "Rever em" já chegada (ver js/interesses.js).
  interessesARever() {
    const eu = (this.perfilAtual() || {}).recursoId;
    return eu && Interesses.carregado ? InteressesLogica.aRever(Interesses.d.interesses, DateUtil.todayISO(), eu).length : 0;
  },
  contarNotificacoes() {
    const perfil = this.perfilAtual();
    const meuRecurso = perfil ? this.state.recursos.find(r => r.id === perfil.recursoId) : null;
    let n = 0;
    if (meuRecurso) n += this.diasIncompletosRecurso(meuRecurso.id, this.DIAS_JANELA_REGISTO_INCOMPLETO).length;
    n += this.meusPassosAtrasadosCount();
    n += Reunioes.acoesAtrasadas();
    if (Crm.podeVer()) n += Crm.followupsAtrasados;
    if (Licencas.podeVer()) n += Licencas.contarParaAprovar(); // licenças por aprovar pelo Diretor
    n += this.interessesARever();
    if (this.souAdmin() || this.souGestorDeAlgumProjeto()) {
      n += this.faturasAVencerCount();
      n += this.consultoresRiscoCount();
    }
    if (this.souAdmin() || this.souLiderDeAlgumaEquipa()) {
      n += this.ausenciasParaAprovarCount();
      n += this.equipaDiasIncompletosCount();
    }
    if (this.souAdmin() || this.souGestorDeAlgumProjeto() || this.souLiderDeAlgumaEquipa()) n += this.saidasPorResolverLista().length;
    if (this.avisoBackup()) n += 1;
    return n;
  },
  // Quantos pedidos de ausência (das pessoas que posso decidir) estão pendentes — mesmo critério do
  // cartão "Pedidos de ausência para aprovar" (nunca conta os meus próprios, ver podeDecidirAusencia).
  ausenciasParaAprovarCount() {
    return this.state.ausencias.filter(a => a.estado === 'pendente' && this.podeDecidirAusencia(a)).length;
  },
  renderNotificacoes() {
    const e = this.els;
    if (!e.notifBadge) return;
    const n = this.contarNotificacoes();
    e.notifBadge.textContent = n > 99 ? '99+' : String(n);
    e.notifBadge.style.display = n > 0 ? '' : 'none';
  },
  // Lista detalhada por trás do número do sino — uma linha por categoria com contagem > 0, cada uma
  // com a mesma chave do cartão do Dashboard de onde vem (ver cartaoDashboard/data-cartao), para
  // irParaCartaoDashboard saber para onde saltar e o que destacar. Mesmas regras de visibilidade de
  // contarNotificacoes, só decompostas em vez de somadas.
  itensNotificacoes() {
    const perfil = this.perfilAtual();
    const meuRecurso = perfil ? this.state.recursos.find(r => r.id === perfil.recursoId) : null;
    const itens = [];
    const backup = this.avisoBackup();
    if (backup) itens.push({ key: 'backup', texto: backup, sub: 'Configurações → Definições' });
    if (meuRecurso) {
      const n = this.diasIncompletosRecurso(meuRecurso.id, this.DIAS_JANELA_REGISTO_INCOMPLETO).length;
      if (n) itens.push({ key: 'meusDiasIncompletos', texto: `${n} dia(s) por preencher`, sub: 'Os meus dias por preencher' });
    }
    const passosAtrasados = this.meusPassosAtrasadosCount();
    if (passosAtrasados) itens.push({ key: 'meusPassos', texto: `${passosAtrasados} next step(s) atrasado(s)`, sub: 'Os meus Next Steps' });
    const acoesAtrasadas = Reunioes.acoesAtrasadas();
    if (acoesAtrasadas) itens.push({ key: 'minhasAcoes', texto: `${acoesAtrasadas} ação(ões) de reuniões em atraso`, sub: 'As minhas ações de reuniões' });
    const intRever = this.interessesARever();
    if (intRever) itens.push({ key: 'interessesRever', texto: `${intRever} interesse(s) de I&D para rever`, sub: Crm.podeVer() ? 'Comercial → Interesses I&D' : 'Início → Interesses de I&D' });
    if (Crm.podeVer() && Crm.followupsAtrasados) itens.push({ key: 'crmFollowups', texto: `${Crm.followupsAtrasados} follow-up(s) comercial(is) em atraso`, sub: 'Comercial → Follow-ups' });
    if (Licencas.podeVer()) {
      const lic = Licencas.contarParaAprovar();
      if (lic) itens.push({ key: 'licencasAprovar', texto: `${lic} licença(s) para aprovar`, sub: 'Ativos → Licenças: por aprovar' });
    }
    if (this.souAdmin() || this.souGestorDeAlgumProjeto()) {
      const faturas = this.faturasAVencerCount();
      if (faturas) itens.push({ key: 'faturacaoAVencer', texto: `${faturas} fatura(s) a vencer`, sub: 'Faturação a vencer (próx. 30 dias)' });
      const risco = this.consultoresRiscoCount();
      if (risco) itens.push({ key: 'consultoresRisco', texto: `${risco} consultor(es) em risco`, sub: 'Sobre-alocação detetada' });
    }
    if (this.souAdmin() || this.souLiderDeAlgumaEquipa()) {
      const aus = this.ausenciasParaAprovarCount();
      if (aus) itens.push({ key: 'ausenciasParaAprovar', texto: `${aus} pedido(s) de ausência`, sub: 'Para aprovar' });
      const eq = this.equipaDiasIncompletosCount();
      if (eq) itens.push({ key: 'equipaDiasIncompletos', texto: `${eq} pessoa(s) da equipa`, sub: 'Com registos incompletos' });
    }
    if (this.souAdmin() || this.souGestorDeAlgumProjeto() || this.souLiderDeAlgumaEquipa()) {
      const sai = this.saidasPorResolverLista().length;
      if (sai) itens.push({ key: 'saidasPorResolver', texto: `${sai} saída(s) por resolver`, sub: 'Pessoas que saem: trabalho, projetos e liderança' });
    }
    return itens;
  },
  renderPainelNotificacoes() {
    if (!this.els.notifDropdown) return;
    const itens = this.itensNotificacoes();
    this.els.notifDropdown.innerHTML = itens.length ? itens.map(it => `
      <div class="dash-linha dash-linha-link" data-notif-cartao="${it.key}">
        <span class="dash-linha-principal">${escapeHtml(it.texto)}</span>
        <span class="dash-linha-sub">${escapeHtml(it.sub)}</span>
      </div>`).join('') : '<p class="hint" style="margin:0;">Sem notificações.</p>';
  },
  alternarPainelNotificacoes() {
    if (!this.els.notifDropdown) return;
    const aberto = this.els.notifDropdown.classList.toggle('aberto');
    if (aberto) this.renderPainelNotificacoes();
  },
  // Vai ao Dashboard e pisca o cartão com esta chave (ver data-cartao em cartaoDashboard) — se a
  // pessoa tiver o cartão escondido em "⚙ Personalizar", volta a mostrá-lo primeiro.
  irParaCartaoDashboard(key) {
    // Follow-ups do CRM não são um cartão do Dashboard: levam ao separador respetivo.
    if (key === 'crmFollowups') { this.irParaAba('crmFollowups'); return; }
    if (key === 'interessesRever') { Interesses.verARever(); return; }
    if (key === 'licencasAprovar') { Licencas.verParaAprovar(); return; }
    if (key === 'backup') {
      this.irParaAba('definicoes');
      requestAnimationFrame(() => document.getElementById('backupEstado')?.scrollIntoView({ block: 'center' }));
      return;
    }
    if (this.dashboardWidgetsOcultosSet().has(key)) this.alternarWidgetDashboard(key);
    this.irParaAba('dashboard');
    this.renderDashboard();
    requestAnimationFrame(() => {
      const cartao = this.els.dashboardGrelha?.querySelector(`[data-cartao="${key}"]`);
      if (!cartao) return;
      cartao.scrollIntoView({ block: 'center' });
      cartao.classList.add('linha-nova');
      setTimeout(() => cartao.classList.remove('linha-nova'), 2000);
    });
  },
  renderDashboard() {
    const e = this.els;
    if (!e.dashboardGrelha) return;
    const perfil = this.perfilAtual();
    const meuRecurso = perfil ? this.state.recursos.find(r => r.id === perfil.recursoId) : null;
    const admin = this.souAdmin();
    const gestorOuAdmin = admin || this.souGestorDeAlgumProjeto();
    const liderOuAdmin = admin || this.souLiderDeAlgumaEquipa();
    const ocultos = this.dashboardWidgetsOcultosSet();
    const hojeISO = DateUtil.todayISO();
    const hojeObj = DateUtil.parseISO(hojeISO);
    const daqui7ISO = DateUtil.toISO(DateUtil.addDays(hojeObj, 7));
    const daqui30ISO = DateUtil.toISO(DateUtil.addDays(hojeObj, 30));
    const NOMES_DIA = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    if (e.dashboardSaudacao) {
      e.dashboardSaudacao.textContent = `Olá${perfil ? ', ' + perfil.nome.split(' ')[0] : ''} — hoje é ${NOMES_DIA[hojeObj.getDay()].toLowerCase()}, ${DateUtil.formatShort(hojeObj)}.`;
    }
    const projetosAtivos = Object.values(this.state.projetos).filter(p => p.ativo !== false);
    const semRecurso = '<p class="hint">A tua conta ainda não está associada a um consultor — contacta o administrador.</p>';

    let html = '';

    if (!ocultos.has('agendaHoje')) {
      let corpo = semRecurso;
      if (meuRecurso) {
        const feriadoHoje = this.state.feriados.find(f => f.data === hojeISO);
        const ausenciaHoje = this.state.ausencias.find(a => a.recursoId === meuRecurso.id && a.estado !== 'rejeitada' && hojeISO >= a.dataInicio && hojeISO <= a.dataFim);
        if (feriadoHoje) corpo = `<p class="hint">🎉 ${escapeHtml(feriadoHoje.descricao || 'Feriado')} — hoje não é dia útil.</p>`;
        else if (ausenciaHoje) corpo = `<p class="hint">🌴 ${escapeHtml(ausenciaHoje.tipo || 'Ausência')} — não estás disponível hoje.</p>`;
        else {
          const tarefasHoje = [];
          projetosAtivos.forEach(p => p.tarefas.forEach(t => {
            if (!t.recursoIds.includes(meuRecurso.id) || this.temFilhos(p, t.id)) return;
            if (hojeISO >= t.inicio && hojeISO <= t.fim) tarefasHoje.push({ p, t });
          }));
          // Nome COM a cadeia de tarefas-pai (rotuloTarefaComPai) — uma tarefa-folha como "Sessão 1"
          // sozinha não diz nada sobre em que fase/projeto se está a trabalhar.
          corpo = tarefasHoje.length ? tarefasHoje.map(({ p, t }) => `
            <div class="dash-linha dash-linha-link" data-dash-tarefa="${p.id}|${t.id}">
              <span class="dash-linha-principal">${escapeHtml(this.rotuloTarefaComPai(p, t))}</span>
              <span class="dash-linha-sub">${escapeHtml(this.rotuloProjetoCompleto(p))} · ${t.progresso || 0}%</span>
            </div>`).join('') : '<p class="hint">Sem tarefas previstas para hoje.</p>';
        }
      }
      html += this.cartaoDashboard('🗓 A minha agenda de hoje', corpo, null, 'agendaHoje');
    }

    if (!ocultos.has('proximos7dias')) {
      let corpo = semRecurso;
      if (meuRecurso) {
        const proximas = [];
        projetosAtivos.forEach(p => p.tarefas.forEach(t => {
          if (!t.recursoIds.includes(meuRecurso.id) || this.temFilhos(p, t.id)) return;
          if (t.inicio > hojeISO && t.inicio <= daqui7ISO) proximas.push({ p, t });
        }));
        proximas.sort((a, b) => a.t.inicio.localeCompare(b.t.inicio));
        corpo = proximas.length ? proximas.map(({ p, t }) => `
          <div class="dash-linha dash-linha-link" data-dash-tarefa="${p.id}|${t.id}">
            <span class="dash-linha-principal">${escapeHtml(this.rotuloTarefaComPai(p, t))}</span>
            <span class="dash-linha-sub">${escapeHtml(p.nome)} · começa ${DateUtil.formatShort(DateUtil.parseISO(t.inicio))}</span>
          </div>`).join('') : '<p class="hint">Nada a começar nos próximos 7 dias.</p>';
      }
      html += this.cartaoDashboard('📅 Próximos 7 dias', corpo, null, 'proximos7dias');
    }

    if (!ocultos.has('meusPassos')) {
      let corpo = semRecurso;
      if (meuRecurso) {
        const passos = [];
        Object.values(this.state.projetos).forEach(p => (p.proximosPassos || []).forEach(pp => {
          if (pp.responsavelId === meuRecurso.id && this.proximoPassoPendente(pp)) passos.push({ p, pp });
        }));
        passos.sort((a, b) => (a.pp.dataPrevista || '9999').localeCompare(b.pp.dataPrevista || '9999'));
        corpo = passos.length ? passos.map(({ p, pp }) => `
          <div class="dash-linha dash-linha-link" data-dash-passo="${p.id}|${pp.id}">
            <span class="dash-linha-principal">${this.proximoPassoAtrasado(pp) ? '⚠ ' : ''}${escapeHtml(pp.descricao)}</span>
            <span class="dash-linha-sub">${escapeHtml(p.nome)}${pp.dataPrevista ? ' · ' + DateUtil.formatShort(DateUtil.parseISO(pp.dataPrevista)) : ''}</span>
          </div>`).join('') : '<p class="hint">Sem next steps atribuídos.</p>';
      }
      html += this.cartaoDashboard('✅ Os meus Next Steps', corpo, null, 'meusPassos');
    }

    // Ações atribuídas a mim nas reuniões (do projeto ou comerciais): são tarefas a executar, tal como os Next Steps.
    if (!ocultos.has('minhasAcoes') && !Reunioes.semTabela) {
      const corpo = meuRecurso ? Reunioes.htmlCartaoAcoes() : semRecurso;
      if (corpo) html += this.cartaoDashboard('🗒 As minhas ações de reuniões', corpo, null, 'minhasAcoes');
    }

    if (!ocultos.has('meusProjetos')) {
      const meus = this.meusProjetosDiretamente();
      const corpo = meus.length ? meus.map(p => `
        <div class="dash-linha dash-linha-link" data-dash-projeto="${p.id}">
          <span class="dash-linha-principal">${escapeHtml(this.rotuloProjetoCompleto(p))}${p.ativo === false ? '<span class="badge-suspenso">Suspenso</span>' : ''}</span>
          <span class="dash-linha-sub">${escapeHtml(p.cliente || 'Sem cliente')} · ${escapeHtml(p.estado)}</span>
        </div>`).join('') : '<p class="hint">Ainda não és gestor nem consultor de nenhum projeto.</p>';
      html += this.cartaoDashboard('📁 Os meus projetos', corpo, null, 'meusProjetos');
    }

    if (!ocultos.has('registoRapido')) {
      html += this.cartaoDashboard('🕒 Registar horas de hoje', `<button type="button" class="btn btn-primary" id="btnDashRegistoRapido">Abrir Registo do Dia</button>`, null, 'registoRapido');
    }

    if (!ocultos.has('meusDiasIncompletos')) {
      let corpo = semRecurso;
      if (meuRecurso) {
        const dias = this.diasIncompletosRecurso(meuRecurso.id, this.DIAS_JANELA_REGISTO_INCOMPLETO);
        corpo = dias.length
          ? `<p class="hint">⚠ ${dias.length} dia(s) por preencher nos últimos ${this.DIAS_JANELA_REGISTO_INCOMPLETO} dias úteis:</p>` +
            dias.map(d => `<div class="dash-linha dash-linha-link" data-dash-dia="${d.iso}"><span class="dash-linha-principal">${DateUtil.formatShort(DateUtil.parseISO(d.iso))}</span><span class="dash-linha-sub">faltam ${d.faltam.toFixed(1)}h</span></div>`).join('')
          : `<p class="hint">✅ Registo em dia nos últimos ${this.DIAS_JANELA_REGISTO_INCOMPLETO} dias úteis.</p>`;
      }
      html += this.cartaoDashboard('📋 Os meus dias por preencher', corpo, null, 'meusDiasIncompletos');
    }

    if (!ocultos.has('minhasAusencias')) {
      let corpo = semRecurso;
      if (meuRecurso) {
        const ROTULOS_ESTADO = { pendente: '🟡 Pendente', aprovada: '✅ Aprovada', rejeitada: '❌ Rejeitada' };
        const minhas = this.state.ausencias
          .filter(a => a.recursoId === meuRecurso.id && a.dataFim >= hojeISO)
          .sort((a, b) => a.dataInicio.localeCompare(b.dataInicio));
        corpo = minhas.length ? minhas.map(a => `
          <div class="dash-linha dash-linha-link" data-dash-ausencia="${a.id}">
            <span class="dash-linha-principal">${escapeHtml(a.tipo)} — ${DateUtil.formatShort(DateUtil.parseISO(a.dataInicio))} a ${DateUtil.formatShort(DateUtil.parseISO(a.dataFim))}</span>
            <span class="dash-linha-sub">${ROTULOS_ESTADO[a.estado] || a.estado}${a.estado === 'rejeitada' && a.motivoRejeicao ? ' — ' + escapeHtml(a.motivoRejeicao) : ''}</span>
          </div>`).join('') : '<p class="hint">Sem ausências futuras.</p>';
      }
      html += this.cartaoDashboard('🌴 As minhas ausências', corpo, null, 'minhasAusencias');
    }

    if ((gestorOuAdmin || liderOuAdmin) && !ocultos.has('saidasPorResolver')) {
      const saidas = this.saidasPorResolverLista();
      if (saidas.length) html += this.cartaoDashboard('🚪 Saídas por resolver', this.htmlCartaoSaidas(saidas), null, 'saidasPorResolver');
    }

    if (liderOuAdmin && !ocultos.has('ausenciasParaAprovar')) {
      const pendentes = this.state.ausencias
        .filter(a => a.estado === 'pendente' && this.podeDecidirAusencia(a))
        .sort((a, b) => a.dataInicio.localeCompare(b.dataInicio));
      const corpo = pendentes.length ? pendentes.map(a => {
        const nomePessoa = (this.state.recursos.find(r => r.id === a.recursoId) || {}).nome || '—';
        return `
        <div class="dash-linha dash-linha-link" data-dash-ausencia="${a.id}">
          <span class="dash-linha-principal">${escapeHtml(nomePessoa)} — ${escapeHtml(a.tipo)}</span>
          <span class="dash-linha-sub">${DateUtil.formatShort(DateUtil.parseISO(a.dataInicio))} – ${DateUtil.formatShort(DateUtil.parseISO(a.dataFim))} · decidir →</span>
        </div>`;
      }).join('') : '<p class="hint">Sem pedidos pendentes.</p>';
      html += this.cartaoDashboard('🕒 Pedidos de ausência para aprovar', corpo, null, 'ausenciasParaAprovar');
    }

    if (liderOuAdmin && Crm.podeVer() && !ocultos.has('crmComercial')) {
      // Os dados do CRM não vivem no estado da app: carregam-se à parte, uma vez, e o Início volta a desenhar-se.
      let corpo;
      if (!Crm.carregado && !Crm.erroCarga) {
        corpo = '<p class="hint">A carregar…</p>';
        if (!Crm._aCarregar) Crm.carregar().catch(() => {}).finally(() => { if (this.abaAtiva === 'dashboard') this.renderDashboard(); });
      } else corpo = Crm.htmlCartaoInicio();
      html += this.cartaoDashboard('💼 Comercial', corpo, null, 'crmComercial');
    }

    if (!ocultos.has('interessesID')) {
      // Para toda a gente: quem visita empresas regista aqui o interesse, mesmo sem acesso ao CRM.
      if (!Interesses.carregado && !Interesses.erro) Interesses.carregarEmFundo();
      html += this.cartaoDashboard('💡 Interesses de I&D', Interesses.htmlCartaoInicio(), null, 'interessesID');
    }

    if (gestorOuAdmin && !ocultos.has('faturacaoAVencer')) {
      const linhas = [];
      this.meusProjetosEnvolvidos().filter(p => this.possoEditarProjeto(p.id)).forEach(p => {
        (p.faturas || []).forEach(f => {
          if (!f.emitida && f.dataPrevista && f.dataPrevista <= daqui30ISO) linhas.push({ p, f });
        });
      });
      linhas.sort((a, b) => a.f.dataPrevista.localeCompare(b.f.dataPrevista));
      const corpo = linhas.length ? linhas.map(({ p, f }) => `
        <div class="dash-linha dash-linha-link" data-dash-fatura="${p.id}">
          <span class="dash-linha-principal">${escapeHtml(p.nome)} — ${this.valorFatura(f, p).toLocaleString('pt-PT', { maximumFractionDigits: 0 })} €</span>
          <span class="dash-linha-sub">Prevista ${DateUtil.formatShort(DateUtil.parseISO(f.dataPrevista))}</span>
        </div>`).join('') : '<p class="hint">Sem faturas por emitir nos próximos 30 dias.</p>';
      html += this.cartaoDashboard('💶 Faturação a vencer', corpo, null, 'faturacaoAVencer');
    }

    if (gestorOuAdmin && !ocultos.has('ausenciasEquipa')) {
      const recursosEquipa = this.recursosDaMinhaEquipaGestao();
      const proximas = [];
      this.state.ausencias.forEach(a => {
        if (a.estado === 'rejeitada' || a.dataFim < hojeISO || a.dataInicio > daqui7ISO) return;
        const r = recursosEquipa.find(x => x.id === a.recursoId);
        if (r) proximas.push({ r, a });
      });
      proximas.sort((a, b) => a.a.dataInicio.localeCompare(b.a.dataInicio));
      const corpo = proximas.length ? proximas.map(({ r, a }) => `
        <div class="dash-linha dash-linha-link" data-dash-ausencia="${a.id}">
          <span class="dash-linha-principal">${escapeHtml(r.nome)} — ${escapeHtml(a.tipo)}</span>
          <span class="dash-linha-sub">${DateUtil.formatShort(DateUtil.parseISO(a.dataInicio))} – ${DateUtil.formatShort(DateUtil.parseISO(a.dataFim))}</span>
        </div>`).join('') : '<p class="hint">Sem ausências nos próximos 7 dias.</p>';
      html += this.cartaoDashboard('🌴 Ausências da equipa (próx. 7 dias)', corpo, null, 'ausenciasEquipa');
    }

    if (liderOuAdmin && !ocultos.has('equipaDiasIncompletos')) {
      const recursosEquipa = this.recursosDaMinhaEquipaLideranca();
      const comFalhas = recursosEquipa
        .map(r => ({ r, nDias: this.diasIncompletosRecurso(r.id, this.DIAS_JANELA_REGISTO_INCOMPLETO).length }))
        .filter(x => x.nDias > 0)
        .sort((a, b) => b.nDias - a.nDias);
      const corpo = comFalhas.length ? comFalhas.map(({ r, nDias }) => `
        <div class="dash-linha dash-linha-link" data-dash-pessoa-dia="${r.id}">
          <span class="dash-linha-principal">${escapeHtml(r.nome)}</span>
          <span class="dash-linha-sub">${nDias} dia(s) por preencher (últimos ${this.DIAS_JANELA_REGISTO_INCOMPLETO} dias úteis)</span>
        </div>`).join('') : `<p class="hint">✅ Toda a gente com o registo em dia nos últimos ${this.DIAS_JANELA_REGISTO_INCOMPLETO} dias úteis.</p>`;
      html += this.cartaoDashboard('📋 Registos incompletos da equipa', corpo, null, 'equipaDiasIncompletos');
    }

    if (gestorOuAdmin && !ocultos.has('consultoresRisco')) {
      const recursosEquipa = this.recursosDaMinhaEquipaGestao();
      // Ver a nota em renderTabelaTarefas — garante que este render nunca reaproveita um cache do
      // motor de capacidade calculado antes da última alteração a ausências/feriados/tarefas.
      Capacidade.limparCaches();
      const emRisco = recursosEquipa
        .map(r => {
          const violacoes = Capacidade.intervalosCriticos({ id: r.id });
          if (!violacoes.length) return null;
          const maisUrgente = violacoes.reduce((p, v) => (v.inicio < p.inicio ? v : p), violacoes[0]);
          const piorExcesso = Math.max(...violacoes.map(v => v.excesso));
          return { r, n: violacoes.length, piorExcesso, maisUrgente };
        })
        .filter(Boolean)
        .sort((a, b) => a.maisUrgente.inicio - b.maisUrgente.inicio);
      const corpo = emRisco.length ? emRisco.map(({ r, n, piorExcesso, maisUrgente }) => {
        const periodo = +maisUrgente.inicio === +maisUrgente.fim
          ? DateUtil.formatShort(maisUrgente.inicio)
          : `${DateUtil.formatShort(maisUrgente.inicio)}–${DateUtil.formatShort(maisUrgente.fim)}`;
        return `<div class="dash-linha dash-linha-link" data-dash-pessoa-risco="${r.id}">
          <span class="dash-linha-principal">⚠ ${escapeHtml(r.nome)}</span>
          <span class="dash-linha-sub">${n} período(s) crítico(s), até ${piorExcesso.toFixed(1)}h de excesso — o mais próximo: ${periodo}</span>
        </div>`;
      }).join('') : '<p class="hint">✅ Sem sobre-alocação real detetada.</p>';
      html += this.cartaoDashboard('⚠️ Consultores em risco', corpo, null, 'consultoresRisco');
    }

    e.dashboardGrelha.innerHTML = html || '<p class="hint">Sem cartões para mostrar — liga alguns em "⚙ Personalizar".</p>';
    this.aplicarOrdemDashboard();
    const btnRegisto = document.getElementById('btnDashRegistoRapido');
    if (btnRegisto) btnRegisto.addEventListener('click', () => {
      this.irParaGrupo('horas');
      this.irParaAba('dia');
      this.irParaHojeDiaRegisto();
    });
    // Cada registo do Dashboard leva a algum lado (ver os data-dash-* postos acima em cada cartão) —
    // um único listener delegado no contentor, mesmo espírito do e.diaGrelha.onclick em
    // renderRegistoDia, em vez de um listener por linha.
    e.dashboardGrelha.onclick = (ev) => {
      const elFeita = ev.target.closest('[data-dash-acao-feita]');
      if (elFeita) {
        const [reuniaoId, pontoId] = elFeita.dataset.dashAcaoFeita.split('|');
        Reunioes.alternarAcao(reuniaoId, pontoId, elFeita.checked).then(() => { this.renderDashboard(); this.renderNotificacoes(); });
        return;
      }
      const elAcaoReuniao = ev.target.closest('[data-dash-acao]');
      if (elAcaoReuniao) { Reunioes.abrirDeFora(elAcaoReuniao.dataset.dashAcao); return; }
      const elTarefa = ev.target.closest('[data-dash-tarefa]');
      if (elTarefa) {
        const [pid, tid] = elTarefa.dataset.dashTarefa.split('|');
        this.abrirProjetoNoGantt(pid);
        this.selecionarTarefa(tid);
        return;
      }
      const elPasso = ev.target.closest('[data-dash-passo]');
      if (elPasso) {
        const [pid, ppid] = elPasso.dataset.dashPasso.split('|');
        const proj = this.state.projetos[pid];
        const pp = proj && (proj.proximosPassos || []).find(x => x.id === ppid);
        // Com tarefa ligada: vai direto a ela no Gantt. Sem tarefa: quem gere o projeto vai ao
        // Acompanhamento (onde os Next Steps se editam); quem só é responsável (mas não gestor/
        // admin) não tem acesso a esse separador, por isso só abre o projeto no Gantt.
        if (pp && pp.tarefaId) { this.abrirProjetoNoGantt(pid); this.selecionarTarefa(pp.tarefaId); }
        else if (proj && this.possoEditarProjeto(pid)) {
          const meuId = this.perfilAtual()?.recursoId;
          this.acompanhamentoGestorId = this.ehGestorDoProjeto(proj, meuId) ? meuId : proj.gestorId;
          this.acompanhamentoProjetoId = pid;
          this.irParaAba('acompanhamento');
        } else if (proj) this.abrirProjetoNoGantt(pid);
        return;
      }
      const elProjeto = ev.target.closest('[data-dash-projeto]');
      if (elProjeto) { this.abrirProjetoNoGantt(elProjeto.dataset.dashProjeto); return; }
      const elDia = ev.target.closest('[data-dash-dia]');
      if (elDia) { this.irParaRegistoDoDia(elDia.dataset.dashDia, this.perfilAtual()?.recursoId); return; }
      const elAusencia = ev.target.closest('[data-dash-ausencia]');
      if (elAusencia) { this.irParaAusencia(elAusencia.dataset.dashAusencia); return; }
      const elFatura = ev.target.closest('[data-dash-fatura]');
      if (elFatura) { this.irParaFaturacaoDoProjeto(elFatura.dataset.dashFatura); return; }
      const elPessoaDia = ev.target.closest('[data-dash-pessoa-dia]');
      if (elPessoaDia) { this.irParaRegistoDoDia(null, elPessoaDia.dataset.dashPessoaDia); return; }
      const elCrm = ev.target.closest('[data-dash-crm]');
      if (elCrm) { const [tipo, id] = elCrm.dataset.dashCrm.split('|'); Crm.irPara(tipo, id); return; }
      const elPessoaRisco = ev.target.closest('[data-dash-pessoa-risco]');
      if (elPessoaRisco) { this.irParaCapacidadeDoRecurso(elPessoaRisco.dataset.dashPessoaRisco); return; }
      const elSaida = ev.target.closest('[data-saida]');
      if (elSaida) {
        const [acao, pessoaId, projetoId] = elSaida.dataset.saida.split('|');
        const volta = () => this.renderDashboard();
        if (acao === 'trabalho') this.abrirModalSubstituirPessoa(projetoId, pessoaId, volta);
        else if (acao === 'gestor') this.abrirModalNovoGestor(pessoaId, volta);
        else if (acao === 'lideranca') this.abrirModalNovaLideranca(pessoaId, volta);
        return;
      }
    };
  },
  // ---------- Dashboard: navegação a partir dos cartões (ver data-dash-* em renderDashboard) ----------
  // Vai a um dia concreto do Registo do Dia, já com a pessoa certa escolhida — recursoId, não nome,
  // porque quem chama (Dashboard) só tem o id à mão. Sem iso (caso "equipaDiasIncompletos", que só
  // sabe que HÁ dias em falta, não qual): abre no mês atual e centra em "hoje", tal como o botão
  // "Registar horas de hoje". Note-se que, tal como já acontecia em renderRegistoDia, um Team Leader
  // que não seja também Gestor/Admin não consegue escolher aqui outra pessoa que não ele próprio
  // (dropdown bloqueado) — nesse caso o pedido de pessoa é ignorado, sem erro.
  irParaRegistoDoDia(iso, recursoId) {
    const recurso = this.state.recursos.find(r => r.id === recursoId);
    if (!recurso) return;
    const dataAlvo = iso ? DateUtil.parseISO(iso) : new Date();
    this.mesRegistoDiaAtual = { ano: dataAlvo.getFullYear(), mes: dataAlvo.getMonth() };
    this.diaRegistoPessoa = recurso.nome;
    this.irParaAba('dia');
    if (iso) this.realcarDiaCalendario(iso); else this.centrarHojeCalendario();
  },
  // Pisca e centra a célula de um dia concreto na grelha mensal do Registo do Dia (ver data-dia-iso
  // em renderRegistoDia) — mesmo efeito visual que já existe para uma linha de tabela nova
  // (.linha-nova), só aplicado a uma célula do calendário.
  realcarDiaCalendario(iso) {
    requestAnimationFrame(() => {
      const cel = document.querySelector(`.tab-panel.active .cal-dia[data-dia-iso="${iso}"]`);
      if (!cel) return;
      cel.scrollIntoView({ block: 'center' });
      cel.classList.add('linha-nova');
      setTimeout(() => cel.classList.remove('linha-nova'), 2000);
    });
  },
  // Vai à lista de Ausências já filtrada pela pessoa desta ausência, e pisca a linha concreta (ver
  // data-ausencia-id em renderTabelaAusencias). Se a pessoa ficar fora do âmbito de quem clicou
  // (ex.: Gestor de projeto sem liderar a equipa dela), o filtro de pessoa simplesmente não pega
  // (ver renderTabelaAusencias) e mostra-se a lista completa dentro do que já se pode ver — nunca
  // mostra nada a mais.
  irParaAusencia(ausenciaId) {
    const a = this.state.ausencias.find(x => x.id === ausenciaId);
    if (!a) return;
    // Quem não aprova ausências não tem a Lista: vai para o Calendário de Férias, no ano dessa ausência.
    if (!this.podeVerListaAusencias()) {
      this.garantirCalendarioFerias();
      const ano = Number(String(a.dataInicio || '').slice(0, 4));
      if (ano) this.calFeriasAno = ano;
      this.modoAusencias = 'calendario';
      this.irParaAba('ausencias');
      return;
    }
    this.filtrosAusencias.pessoa = a.recursoId;
    this.filtrosAusencias.dept = '';
    this.filtrosAusencias.equipa = '';
    this.modoAusencias = 'lista';
    this.irParaAba('ausencias');
    this.renderTabelaAusencias();
    requestAnimationFrame(() => {
      const tr = this.els.corpoTabelaAusencias?.querySelector(`tr[data-ausencia-id="${ausenciaId}"]`);
      if (!tr) return;
      tr.scrollIntoView({ block: 'center' });
      tr.classList.add('linha-nova');
      setTimeout(() => tr.classList.remove('linha-nova'), 2000);
    });
  },
  // Vai ao heatmap de Capacidade já filtrado pela equipa desta pessoa, e pisca a linha dela (ver
  // data-recurso-id em renderCapacidade).
  irParaCapacidadeDoRecurso(recursoId) {
    const r = this.state.recursos.find(x => x.id === recursoId);
    if (!r) return;
    this.filtroEquipasCap = new Set(r.equipaId ? [String(r.equipaId)] : []);
    this.renderFiltroEquipaCap();
    this.irParaAba('capacidade');
    this.renderCapacidade();
    requestAnimationFrame(() => {
      const tr = this.els.heatmapCapBody?.querySelector(`tr[data-recurso-id="${recursoId}"]`);
      if (!tr) return;
      tr.scrollIntoView({ block: 'center' });
      tr.classList.add('linha-nova');
      setTimeout(() => tr.classList.remove('linha-nova'), 2000);
    });
  },

  renderInfoProjeto() {
    const p = this.projetoAtivo();
    const e = this.els;
    const campos = [e.projIdInterno, e.projEstado, e.projNome, e.projCliente, e.projDescricao, e.projInicio, e.projFim, e.projHorasVendidas, e.projValorVendido];
    this.renderGestorConsultores(p);
    Reunioes.renderCardProjeto(p);
    if (!p) {
      campos.forEach(c => { c.value = ''; c.disabled = true; });
      if (e.projTipoRef) e.projTipoRef.disabled = true;
      if (e.projTipoProjeto) { e.projTipoProjeto.value = ''; e.projTipoProjeto.disabled = true; }
      if (e.projSemFaturacao) { e.projSemFaturacao.checked = false; e.projSemFaturacao.disabled = true; }
      if (e.projAtivo) { e.projAtivo.checked = false; e.projAtivo.disabled = true; }
      if (e.projSuspensoAviso) e.projSuspensoAviso.style.display = 'none';
      this.renderConclusaoProjeto(null);
      e.projValorHoraMedio.textContent = '—';
      e.projVersao.textContent = '—';
      e.projFaturacaoResumo.textContent = '—';
      if (e.projOrcBaseLinha) e.projOrcBaseLinha.style.display = 'none';
      e.projHorasReais.textContent = '—';
      e.projHorasEAC.textContent = '—';
      e.projHorasSaldo.textContent = '—';
      e.projEstadoOrc.textContent = '—';
      this.renderTopicosProjeto(null);
      return;
    }
    const podeEditar = this.possoEditarProjeto(p.id);
    campos.forEach(c => { c.disabled = !podeEditar; });
    const linhaRel = document.getElementById('linhaRelatorioHorasProjeto');
    if (linhaRel) linhaRel.style.display = podeEditar ? '' : 'none';
    // "Ativo" é sempre só do Administrador, independentemente de podeEditar — um Gestor nunca se
    // suspende a si próprio, mesmo enquanto o projeto ainda está ativo (ver atualizarProjetoAtivo).
    if (e.projAtivo) { e.projAtivo.checked = p.ativo !== false; e.projAtivo.disabled = !this.souAdmin(); }
    if (e.projSuspensoAviso) e.projSuspensoAviso.style.display = (p.ativo === false) ? '' : 'none';
    e.projIdInterno.value = p.idInterno || '';
    // Interno: o código é gerado pela app, nunca escrito à mão. O tipo só o Administrador muda.
    if (e.projTipoRef) { e.projTipoRef.value = p.tipoReferencia === 'interno' ? 'interno' : 'giaf'; e.projTipoRef.disabled = !this.souAdmin(); }
    // Tipo de projeto e "sem faturação ao cliente": só o Administrador (alimentam a Previsão); precisam de supabase/projeto_tipo.sql.
    const semSqlTipo = typeof Sync !== 'undefined' && Sync.temTipoProjeto === false;
    if (e.projTipoProjeto) { e.projTipoProjeto.value = p.tipoProjeto || ''; e.projTipoProjeto.disabled = !this.souAdmin() || semSqlTipo; e.projTipoProjeto.title = semSqlTipo ? 'Corre primeiro supabase/projeto_tipo.sql no Supabase.' : ''; }
    if (e.projSemFaturacao) { e.projSemFaturacao.checked = !!p.semFaturacao; e.projSemFaturacao.disabled = !this.souAdmin() || semSqlTipo; }
    if (p.tipoReferencia === 'interno') e.projIdInterno.disabled = true;
    e.projEstado.value = p.estado || 'Por iniciar';
    this.renderConclusaoProjeto(p, podeEditar);
    e.projNome.value = p.nome;
    e.projCliente.value = p.cliente || '';
    this.carregarContasParaProjetos();
    const comContas = this.podeEscolherConta();
    e.projCliente.style.display = comContas ? 'none' : '';
    e.projCliente.readOnly = Sync.temContaId !== false; // o cliente escolhe-se pela conta do CRM
    e.projCliente.title = e.projCliente.readOnly ? 'O cliente é a conta do CRM associada ao projeto (escolhem-na o Administrador, Diretores e Team Leaders).' : '';
    if (e.projConta) {
      e.projConta.style.display = comContas ? '' : 'none';
      if (comContas) { e.projConta.innerHTML = this.opcoesContas(p.contaId, this.rotuloSemConta(p)); e.projConta.disabled = !podeEditar; }
      e.projConta.classList.toggle('sem-conta', comContas && !p.contaId);
    }
    e.projDescricao.value = p.descricao;
    e.projInicio.value = p.dataInicio;
    e.projFim.value = p.dataFim;
    e.projHorasVendidas.value = p.horasVendidas || 0;
    // Com orçamento, as horas são as dele (supabase/projeto_horas_orcamento.sql): não se escrevem à mão.
    e.projHorasVendidas.readOnly = !!p.orcamentoHoras;
    const origemHoras = document.getElementById('projHorasOrigem');
    if (origemHoras) origemHoras.style.display = p.orcamentoHoras ? '' : 'none';
    e.projValorVendido.value = p.valorVendido || 0;
    e.projValorHoraMedio.textContent = this.formatarValorHoraMedio(p);
    e.projVersao.textContent = DateUtil.formatDateTime(p.versao);
    const totalFaturado = this.totalFaturadoProjeto(p);
    const sobreFaturado = this.projetoSobreFaturado(p);
    const pctFaturado = p.valorVendido > 0 ? Math.round(totalFaturado / p.valorVendido * 100) : null;
    e.projFaturacaoResumo.textContent = `${totalFaturado.toLocaleString('pt-PT', { maximumFractionDigits: 0 })} €` + (p.valorVendido > 0 ? ` de ${p.valorVendido.toLocaleString('pt-PT', { maximumFractionDigits: 0 })} € (${pctFaturado}%)` : '');
    e.projFaturacaoResumo.style.color = sobreFaturado ? 'var(--vermelho)' : '';
    if (e.projOrcBaseLinha) {
      const b = p.orcamentoBase;
      e.projOrcBaseLinha.style.display = b ? '' : 'none';
      if (b) e.projOrcBase.textContent = `v${b.versao} — ${OrcLogica.euro(b.total)} · ${(b.horas || 0).toLocaleString('pt-PT', { maximumFractionDigits: 1 })} h`;
    }

    const orc = this.avaliarOrcamentoProjeto(p);
    const corNivel = { verde: 'var(--verde)', amarelo: 'var(--amarelo)', vermelho: 'var(--vermelho)', neutro: '' };
    e.projHorasReais.textContent = `${orc.totalReal.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}h` + (p.horasVendidas > 0 ? ` de ${p.horasVendidas}h (${Math.round(orc.pctConsumido * 100)}%)` : '');
    e.projHorasEAC.textContent = `${orc.eac.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}h`;
    e.projHorasSaldo.textContent = orc.saldoDisponivel === null ? '—' : `${orc.saldoDisponivel.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}h`;
    e.projHorasSaldo.style.color = orc.saldoDisponivel !== null && orc.saldoDisponivel < 0 ? 'var(--vermelho)' : '';
    e.projEstadoOrc.textContent = orc.motivo;
    e.projEstadoOrc.style.color = corNivel[orc.nivel] || '';
    this.renderTopicosProjeto(p, orc, podeEditar);
  },
  // Num projeto concluído, a data real de conclusão por baixo do estado (ou o aviso de que falta), com o botão para a indicar.
  renderConclusaoProjeto(p, podeEditar) {
    const wrap = document.getElementById('projConclusaoLinha');
    if (!wrap) return;
    const mostrar = !!p && p.estado === 'Concluído' && Sync.temDataConclusao !== false;
    wrap.style.display = mostrar ? '' : 'none';
    if (!mostrar) return;
    const texto = document.getElementById('projConclusaoTexto');
    texto.textContent = p.dataConclusao ? `Concluído em ${this.dataPt(p.dataConclusao)}` : 'Falta a data real de conclusão';
    texto.style.color = p.dataConclusao ? '' : 'var(--vermelho)';
    const botao = document.getElementById('btnProjConclusao');
    botao.textContent = p.dataConclusao ? 'Alterar data' : 'Indicar data';
    botao.style.display = podeEditar ? '' : 'none';
  },
  // Cabeçalho, resumos de uma linha dos tópicos (vistos com o tópico fechado) e a proposta adjudicada do cartão "Dados do Projeto".
  renderTopicosProjeto(p, orc, podeEditar) {
    const $ = (id) => document.getElementById(id);
    const txt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    const ids = ['dpResIdentificacao', 'dpResPrazos', 'dpResValores', 'dpResPessoas', 'dpResDocumentos', 'dpResConsumo', 'dpResClassificacao'];
    const ver = $('projPropostaVer'), editar = $('projPropostaEditar'), inp = $('projPropostaLink');
    this.renderHorasOrcamento(p, podeEditar);
    if (!p) {
      txt('dpCabNome', '—'); txt('dpCabSub', '');
      ids.forEach(id => txt(id, ''));
      if (ver) ver.innerHTML = '';
      if (editar) editar.style.display = 'none';
      return;
    }
    const dmy = (iso) => iso ? String(iso).split('-').reverse().join('/') : '—';
    const num = (n) => (Number(n) || 0).toLocaleString('pt-PT', { maximumFractionDigits: 1 });
    const euro = (n) => (Number(n) || 0).toLocaleString('pt-PT', { maximumFractionDigits: 0 }) + ' €';
    const link = String(p.propostaLink || '').trim();
    const consultores = new Set();
    p.tarefas.forEach(t => (t.recursoIds || []).forEach(rid => consultores.add(rid)));
    const gestores = PessoasLogica.gestoresDoProjeto(p).length;
    const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
    txt('dpCabNome', p.nome || 'Sem nome');
    txt('dpCabSub', `${p.idInterno || 'sem referência'} · ${p.estado || 'Por iniciar'}`);
    txt('dpResIdentificacao', p.cliente || 'sem cliente');
    txt('dpResPrazos', `${dmy(p.dataInicio)} → ${dmy(p.dataFim)}`);
    txt('dpResValores', (p.horasVendidas || p.valorVendido) ? `${num(p.horasVendidas)} h · ${euro(p.valorVendido)}` : 'sem valores');
    txt('dpResPessoas', `${plural(gestores, 'gestor', 'gestores')} · ${plural(consultores.size, 'consultor', 'consultores')}`);
    txt('dpResDocumentos', link ? 'proposta registada' : 'sem proposta');
    txt('dpResConsumo', orc ? `${num(orc.totalReal)} h` + (p.horasVendidas > 0 ? ` / ${num(p.horasVendidas)} h (${Math.round(orc.pctConsumido * 100)}%)` : '') : '');
    txt('dpResClassificacao', `${p.tipoReferencia === 'interno' ? 'Interno' : 'GIAF'} · ${{ servicos: 'Serviços', id: 'I&D' }[p.tipoProjeto] || 'por classificar'}`);

    // Proposta adjudicada: o link abre-se daqui; quem pode editar o projeto (Administrador e gestores) também o escreve/corrige.
    if (ver) {
      const c = typeof CrmLogica !== 'undefined' ? CrmLogica.tipoCaminho(link) : { tipo: link ? 'caminho' : 'vazio', texto: link, href: link };
      ver.innerHTML = c.tipo === 'vazio' ? '<span class="hint">Ainda sem proposta registada neste projeto.</span>'
        : c.tipo === 'url' ? `<a href="${escapeAttr(c.href)}" target="_blank" rel="noopener noreferrer">Abrir proposta adjudicada ↗</a>`
        : `<span>${escapeHtml(c.texto)}</span> <button type="button" class="btn btn-sm" data-dp-copiar="${escapeAttr(c.texto)}">Copiar</button>`;
    }
    if (editar && inp) {
      const semSql = typeof Sync !== 'undefined' && Sync.temPropostaLink === false;
      editar.style.display = podeEditar ? '' : 'none';
      inp.disabled = !podeEditar || semSql;
      inp.title = semSql ? 'Corre primeiro supabase/projeto_proposta.sql no Supabase.' : '';
      if (document.activeElement !== inp) inp.value = link;
    }
  },
  // Tópico "Horas do orçamento": as linhas (descrição, pessoa e horas, sem valores) copiadas do orçamento para o projeto.
  // Veem-no os gestores do projeto, quem o pode editar e quem tem acesso ao Comercial.
  renderHorasOrcamento(p, podeEditar) {
    const card = document.getElementById('cardHorasOrcamento');
    if (!card) return;
    const orc = p ? SugestaoGanttLogica.orcamentoDaCopia(p.orcamentoHoras) : null;
    const ver = !!orc && (podeEditar || this.souGestorDe(p.id) || Crm.podeVer());
    card.style.display = ver ? '' : 'none';
    if (!ver) return;
    const num = (n) => (Number(n) || 0).toLocaleString('pt-PT', { maximumFractionDigits: 2 });
    document.getElementById('dpResOrcHoras').textContent = `${num(orc.total)} h · v${orc.versao}`;
    const porPessoa = new Map();
    orc.linhas.forEach(l => porPessoa.set(l.recursoId, (porPessoa.get(l.recursoId) || 0) + l.horas));
    const nome = (id) => (id ? this.nomeUtilizador(id) : 'Sem pessoa atribuída');
    document.getElementById('dpOrcHoras').innerHTML = `
      ${orc.estado !== 'validado' ? `<p class="hint" style="margin-top:0;">Orçamento ainda por validar (${escapeHtml((OrcLogica.ESTADOS[orc.estado] || orc.estado).toLowerCase())}).</p>` : ''}
      <table class="dp-orc"><tbody>
        ${orc.linhas.map(l => `<tr><td>${escapeHtml(l.descricao)}<div class="dp-orc-quem">${escapeHtml(nome(l.recursoId))}${l.detalhe ? ' · ' + escapeHtml(l.detalhe) : ''}</div></td><td>${num(l.horas)} h</td></tr>`).join('')}
        <tr class="dp-orc-total"><td>Total</td><td>${num(orc.total)} h</td></tr>
      </tbody></table>
      <p class="hint" style="margin-bottom:2px;">Por pessoa: ${[...porPessoa].map(([id, h]) => `${escapeHtml(nome(id))} ${num(h)} h`).join(' · ')}</p>`;
  },
  // Relê da base de dados as horas que o orçamento pôs nos projetos (depois de mexer num orçamento no Comercial). Só
  // atualiza estes dois campos, sem contar como alteração por gravar.
  async relerHorasDoOrcamento(projetoIds) {
    if (!this.sessaoAtiva || Sync.temOrcamentoHoras !== true) return;
    const ids = [...new Set((projetoIds || []).filter(id => id && this.state.projetos[id]))];
    if (!ids.length) return;
    try {
      const { data, error } = await supabaseClient.from('projetos').select('id,horas_vendidas,orcamento_horas').in('id', ids);
      if (error) throw error;
      const gravado = this._ultimoEstadoPersistido ? JSON.parse(this._ultimoEstadoPersistido) : null;
      let mudou = false;
      (data || []).forEach(l => {
        const novo = { horasVendidas: Number(l.horas_vendidas) || 0, orcamentoHoras: l.orcamento_horas || null };
        const p = this.state.projetos[l.id];
        if (!p || (p.horasVendidas === novo.horasVendidas && JSON.stringify(p.orcamentoHoras || null) === JSON.stringify(novo.orcamentoHoras))) return;
        Object.assign(p, novo);
        if (gravado && gravado.projetos[l.id]) Object.assign(gravado.projetos[l.id], novo);
        mudou = true;
      });
      if (!mudou) return;
      if (gravado) this._ultimoEstadoPersistido = JSON.stringify(gravado);
      this.renderInfoProjeto();
      this.renderTabelaProjetos();
    } catch (err) { console.warn('Não consegui reler as horas do orçamento.', err); }
  },
  // Tópicos do cartão "Dados do Projeto": lembra, por pessoa e neste browser, quais ficam abertos.
  ligarTopicosProjeto() {
    const CHAVE = 'gestor.dadosProjeto.topicos';
    const secs = [...document.querySelectorAll('#sidebarGantt details[data-dp]')];
    if (!secs.length) return;
    let guardado = {};
    try { guardado = JSON.parse(localStorage.getItem(CHAVE) || '{}') || {}; } catch (err) { guardado = {}; }
    secs.forEach(d => { if (typeof guardado[d.dataset.dp] === 'boolean') d.open = guardado[d.dataset.dp]; });
    const gravar = () => {
      const o = {};
      secs.forEach(d => { o[d.dataset.dp] = d.open; });
      try { localStorage.setItem(CHAVE, JSON.stringify(o)); } catch (err) { /* sem armazenamento: só não lembra */ }
    };
    secs.forEach(d => d.addEventListener('toggle', gravar));
    const todos = (aberto) => (ev) => { ev.preventDefault(); secs.forEach(d => { d.open = aberto; }); };
    const ab = document.getElementById('dpAbrirTudo'), fe = document.getElementById('dpFecharTudo');
    if (ab) ab.addEventListener('click', todos(true));
    if (fe) fe.addEventListener('click', todos(false));
    const ver = document.getElementById('projPropostaVer');
    if (ver) ver.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-dp-copiar]');
      if (!b) return;
      try { await navigator.clipboard.writeText(b.dataset.dpCopiar); this.toast('Caminho copiado.'); }
      catch (err) { window.prompt('Copia o caminho:', b.dataset.dpCopiar); }
    });
  },
  formatarValorHoraMedio(p) {
    const horas = parseFloat(p.horasVendidas) || 0;
    const valor = parseFloat(p.valorVendido) || 0;
    if (!horas) return '—';
    return (valor / horas).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €/h';
  },
  // gestorId (e os ids dentro de recursoIds) são sempre ids de "recursos" — mesmo id que a app usa
  // em todo o lado para tarefas/capacidade/faturação.
  nomeUtilizador(recursoId) {
    const r = this.state.recursos.find(x => x.id === recursoId);
    return r ? (r.nome || r.email) : '—';
  },
  // Cartão "Gestor de Projeto" (atribuído pelo administrador) e lista, só de leitura, de quem já
  // está a trabalhar no projeto. Não há lista manual de consultores: aparece aqui quem já tem o
  // seu recurso atribuído a pelo menos uma tarefa — associar/desassociar faz-se no Gantt (coluna
  // "Consultores" da tabela de tarefas), nunca aqui.
  renderGestorConsultores(p) {
    const e = this.els;
    if (!e.projGestoresTexto) return;
    e.projGestoresTexto.textContent = p ? this.nomesGestoresProjeto(p, 'Sem gestor atribuído') : '—';
    e.btnProjGestores.style.display = p && this.souAdmin() ? '' : 'none';

    if (e.projEquipaId) {
      const opcoesEquipa = '<option value="">Sem equipa atribuída</option>' +
        [...this.state.equipas].sort((a, b) => a.nome.localeCompare(b.nome, 'pt')).map(eq => `<option value="${eq.id}">${escapeHtml(eq.nome)}</option>`).join('');
      e.projEquipaId.innerHTML = opcoesEquipa;
      e.projEquipaId.value = p ? (p.equipaId || '') : '';
      e.projEquipaId.disabled = !p || !this.souAdmin();
    }

    const cardConsultores = document.getElementById('cardConsultores');
    if (!p) { if (cardConsultores) cardConsultores.style.display = 'none'; return; }
    if (cardConsultores) cardConsultores.style.display = '';
    const idsConsultores = new Set();
    p.tarefas.forEach(t => (t.recursoIds || []).forEach(rid => idsConsultores.add(rid)));
    // Pessoas que saem (data de saída marcada) ou já inativas aparecem sinalizadas; quem pode editar o projeto
    // vê "↔ Substituir" se ainda tiverem trabalho por fazer aqui (ver abrirModalSubstituirPessoa).
    const hoje = DateUtil.todayISO();
    const pode = this.possoEditarProjeto(p.id) && p.ativo !== false;
    const pessoas = [...idsConsultores].map(rid => this.state.recursos.find(r => r.id === rid)).filter(Boolean);
    const trabalhoAqui = (rid) => p.tarefas.some(t => (t.recursoIds || []).includes(rid) && (t.progresso || 0) < 100)
      || (p.proximosPassos || []).some(pp => pp.responsavelId === rid && this.proximoPassoPendente(pp));
    e.listaConsultoresProjeto.innerHTML = pessoas.length
      ? pessoas.map(r => {
        const estado = PessoasLogica.estado(r, hoje);
        const badge = estado === 'ativo' ? '' : ` <span class="badge-estado-pessoa ${estado}">${escapeHtml(PessoasLogica.rotuloEstado(r, hoje))}</span>`;
        const botao = pode && estado !== 'ativo' && trabalhoAqui(r.id)
          ? ` <button class="btn btn-sm" data-substituir="${escapeAttr(r.id)}" title="Passar o trabalho por fazer desta pessoa para outra">↔ Substituir</button>` : '';
        return `<span class="chip">${escapeHtml(r.nome)}${badge}</span>${botao}`;
      }).join(' ')
      : 'Ainda sem consultores — associa consultores às tarefas no Gantt.';
    e.listaConsultoresProjeto.querySelectorAll('[data-substituir]').forEach(b =>
      b.addEventListener('click', () => this.abrirModalSubstituirPessoa(p.id, b.dataset.substituir)));
  },

  // ---------- Tab: Projetos ----------
  renderTabelaProjetos() {
    const tbody = this.els.corpoTabelaProjetos;
    tbody.innerHTML = '';
    const admin = this.souAdmin();
    // (as opções do Gestor de cada linha, com a pessoa atual mesmo se inativa, vêm de opcoesGestorProjeto)
    // Opções dos filtros (preservam o valor atual ao repopular).
    const e = this.els;
    const valorFiltroGestor = e.fProjGestor.value;
    e.fProjGestor.innerHTML = this.opcoesFiltroGestor('Todos', this.meusProjetosEnvolvidos());
    e.fProjGestor.value = valorFiltroGestor;
    const valorFiltroCliente = e.fProjCliente.value;
    const clientesDistintos = [...new Set(Object.values(this.state.projetos).map(p => p.cliente).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    e.fProjCliente.innerHTML = '<option value="">Todos</option>' + clientesDistintos.map(c => `<option value="${escapeAttr(c)}">${escapeHtml(c)}</option>`).join('');
    e.fProjCliente.value = valorFiltroCliente;

    const f = this.filtrosProjetos;
    let linhas = this.meusProjetosEnvolvidos().map(p => ({ p, orc: this.avaliarOrcamentoProjeto(p) }));
    linhas = linhas.filter(({ p, orc }) => {
      if (f.gestorId && !this.ehGestorDoProjeto(p, f.gestorId)) return false;
      if (f.cliente && p.cliente !== f.cliente) return false;
      if (f.estado && p.estado !== f.estado) return false;
      if (f.estadoOrc && orc.nivel !== f.estadoOrc) return false;
      if (f.tipoRef && (p.tipoReferencia === 'interno' ? 'interno' : 'giaf') !== f.tipoRef) return false;
      return true;
    });
    const ordenadas = this.aplicarOrdenacaoTabela('tabelaProjetos', linhas, (l, campo) => {
      const { p, orc } = l;
      switch (campo) {
        case 'nome': return p.nome.toLowerCase();
        // Cliente, depois projeto, depois código (os sem cliente, no fim).
        case 'cliente': return `${(p.cliente || '').trim() ? '0' : '1'}|${(p.cliente || '').toLowerCase()}|${p.nome.toLowerCase()}|${(p.idInterno || '').toLowerCase()}`;
        case 'gestor': return this.nomesGestoresProjeto(p, '').toLowerCase();
        case 'dataInicio': return p.dataInicio || '';
        case 'dataFim': return p.dataFim || '';
        case 'horasVendidas': return p.horasVendidas || 0;
        case 'valorVendido': return p.valorVendido || 0;
        case 'valorHoraMedio': return p.horasVendidas ? (p.valorVendido || 0) / p.horasVendidas : 0;
        case 'estado': return p.estado || '';
        case 'ativo': return p.ativo === false ? 0 : 1;
        case 'real': return orc.totalReal;
        case 'eac': return orc.eac;
        case 'saldo': return orc.saldoDisponivel === null ? -Infinity : orc.saldoDisponivel;
        case 'pctConsumido': return orc.pctConsumido === null ? -Infinity : orc.pctConsumido;
        case 'estadoOrc': return orc.motivo || '';
        default: return (p.idInterno || '').toLowerCase();
      }
    });
    this.carregarContasParaProjetos();
    const comContas = this.podeEscolherConta();
    ordenadas.forEach(({ p, orc }) => {
      const tr = document.createElement('tr');
      const corNivel = { verde: 'var(--verde)', amarelo: 'var(--amarelo)', vermelho: 'var(--vermelho)', neutro: 'var(--cinza-500)' };
      const podeEditar = this.possoEditarProjeto(p.id);
      const dis = podeEditar ? '' : 'disabled';
      tr.innerHTML = `
        <td>${comContas ? `<select data-campo="conta" class="sel-conta${p.contaId ? '' : ' sem-conta'}" ${dis}>${this.opcoesContas(p.contaId, this.rotuloSemConta(p))}</select>`
          : `<input type="text" value="${escapeAttr(p.cliente || '')}" data-campo="cliente" ${Sync.temContaId !== false ? 'readonly' : dis}>`}</td>
        <td><input type="text" value="${escapeAttr(p.nome)}" data-campo="nome" ${dis}></td>
        <td style="white-space:nowrap;"><input type="text" value="${escapeAttr(p.idInterno || '')}" data-campo="idInterno" autocomplete="new-password" spellcheck="false" readonly ${p.tipoReferencia === 'interno' ? 'disabled' : dis} style="width:${p.tipoReferencia === 'interno' ? '78' : '100'}%;">${p.tipoReferencia === 'interno' ? ' <span class="badge-interno" title="Projeto interno — sem referência GIAF">INT</span>' : ''}</td>
        <td>${escapeHtml(this.nomesGestoresProjeto(p))}${admin ? ' <button type="button" class="btn-icon" data-acao="gestores" title="Alterar os gestores deste projeto">✎</button>' : ''}</td>
        <td><input type="date" value="${p.dataInicio}" data-campo="dataInicio" ${dis}></td>
        <td><input type="date" value="${p.dataFim}" data-campo="dataFim" ${dis}></td>
        <td><input type="number" min="0" value="${p.horasVendidas || 0}" data-campo="horasVendidas" style="width:70px" ${dis} ${p.orcamentoHoras ? 'readonly title="Vêm do orçamento do projeto: para as mudar, altera o orçamento no Comercial."' : ''}></td>
        <td><input type="number" min="0" value="${p.valorVendido || 0}" data-campo="valorVendido" style="width:90px" ${dis}></td>
        <td>${this.formatarValorHoraMedio(p)}</td>
        <td>
          <select data-campo="estado" ${dis}>
            ${['Adjudicado', 'Por iniciar', 'Em curso', 'Concluído', 'Cancelado'].map(op => `<option ${p.estado === op ? 'selected' : ''}>${op}</option>`).join('')}
          </select>
          ${p.estado === 'Concluído' && Sync.temDataConclusao !== false ? `<button type="button" class="proj-conclusao${p.dataConclusao ? '' : ' em-falta'}" data-acao="conclusao" ${dis} title="Data real de conclusão">${p.dataConclusao ? 'em ' + this.dataPt(p.dataConclusao) : 'indicar data'}</button>` : ''}
        </td>
        <td style="text-align:center;">
          <input type="checkbox" data-campo="ativo" ${p.ativo !== false ? 'checked' : ''} ${admin ? '' : 'disabled'} title="${admin ? 'Ativar/suspender este projeto' : 'Só o Administrador pode ativar/suspender um projeto.'}">
          ${p.ativo === false ? '<span class="badge-suspenso">Suspenso</span>' : ''}
        </td>
        <td>${orc.totalReal.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}</td>
        <td>${orc.eac.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}</td>
        <td style="color:${orc.saldoDisponivel !== null && orc.saldoDisponivel < 0 ? 'var(--vermelho)' : 'inherit'}">${orc.saldoDisponivel === null ? '—' : orc.saldoDisponivel.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}</td>
        <td>${orc.pctConsumido === null ? '—' : Math.round(orc.pctConsumido * 100) + '%'}</td>
        <td style="color:${corNivel[orc.nivel]}">${escapeHtml(orc.motivo)}</td>
        <td class="col-acoes">
          <button class="btn btn-sm" data-acao="abrir">Abrir</button>
          ${admin ? '<button class="btn-icon" data-acao="eliminar" title="Eliminar">🗑</button>' : ''}
        </td>`;
      if (admin) {
        tr.querySelector('[data-acao="gestores"]').addEventListener('click', () => this.abrirModalGestoresProjeto(p.id));
        tr.querySelector('[data-campo="ativo"]').addEventListener('change', (ev) => this.atualizarProjetoAtivo(p.id, ev.target.checked));
      }
      const inpIdInterno = tr.querySelector('[data-campo="idInterno"]');
      inpIdInterno.addEventListener('focus', (ev) => ev.target.removeAttribute('readonly'), { once: true });
      this.bloquearPreenchimentoAutomatico(inpIdInterno);
      tr.querySelectorAll('input[data-campo]:not([data-campo="ativo"]),select[data-campo="estado"]').forEach(inp => {
        inp.addEventListener('change', () => {
          if (inp.dataset.campo === 'estado') { this.mudarEstadoProjeto(p.id, inp.value); return; }
          if (inp.dataset.campo === 'idInterno') {
            const r = this.aplicarCodigoProjeto(p, inp.value);
            if (!r.ok) { this.toast(r.mensagem); this.renderTabelaProjetos(); return; }
            if (r.aviso) this.toast(r.aviso);
          } else {
            p[inp.dataset.campo] = (inp.type === 'number') ? (parseFloat(inp.value) || 0) : inp.value.trim();
          }
          this.persist();
          this.renderTabelaProjetos();
          if (p.id === this.state.projetoAtivoId) { this.renderInfoProjeto(); this.renderProjetoSelect(); }
        });
      });
      const selConta = tr.querySelector('[data-campo="conta"]');
      if (selConta) selConta.addEventListener('change', () => this.definirContaProjeto(p, selConta.value));
      const bData = tr.querySelector('[data-acao="conclusao"]');
      if (bData) bData.addEventListener('click', () => this.abrirModalConclusao(p.id));
      tr.querySelector('[data-acao="abrir"]').addEventListener('click', () => this.abrirProjetoNoGantt(p.id));
      const btnEliminar = tr.querySelector('[data-acao="eliminar"]');
      if (btnEliminar) btnEliminar.addEventListener('click', () => this.eliminarProjeto(p.id));
      tbody.appendChild(tr);
    });
    this.aplicarVisibilidadeColunasProjetos();
  },
  aplicarFiltrosProjetos() {
    const e = this.els;
    this.filtrosProjetos = {
      gestorId: e.fProjGestor.value, cliente: e.fProjCliente.value,
      estado: e.fProjEstado.value, estadoOrc: e.fProjEstadoOrc.value,
      tipoRef: e.fProjTipoRef ? e.fProjTipoRef.value : ''
    };
    this.renderTabelaProjetos();
  },
  // Painel "⚙ Colunas" — quais ficam escondidas fica guardado em localStorage (gp_ui_prefs), como
  // as larguras/ordenação de outras tabelas; lido de fresco de cada vez, sem estado à parte.
  colunasEscondidasProjetosSet() {
    return new Set(this.lerPrefsUI().colunasEscondidasProjetos || []);
  },
  alternarColunaProjeto(key) {
    const escondidas = this.colunasEscondidasProjetosSet();
    if (escondidas.has(key)) escondidas.delete(key); else escondidas.add(key);
    this.gravarPrefUI('colunasEscondidasProjetos', [...escondidas]);
    this.aplicarVisibilidadeColunasProjetos();
  },
  renderPainelColunasProjetos() {
    const escondidas = this.colunasEscondidasProjetosSet();
    this.els.painelColunasProjetos.innerHTML = this.COLUNAS_PROJETOS.map(c => `
      <label style="display:flex;gap:8px;align-items:center;padding:5px 12px;font-size:12.5px;cursor:pointer;">
        <input type="checkbox" data-col="${c.key}" ${escondidas.has(c.key) ? '' : 'checked'}> ${escapeHtml(c.label)}
      </label>`).join('');
    this.els.painelColunasProjetos.querySelectorAll('input[data-col]').forEach(chk => {
      chk.addEventListener('change', () => this.alternarColunaProjeto(chk.dataset.col));
    });
  },
  alternarPainelColunasProjetos() {
    const aberto = this.els.painelColunasProjetos.classList.toggle('aberto');
    if (aberto) this.renderPainelColunasProjetos();
  },
  // Colunas escondidas identificam-se pela posição (nth-child), tal como o cabeçalho — esta
  // tabela não tem reordenação de colunas (ao contrário da tabela de tarefas do Gantt), por isso
  // a posição de cada <th data-col> corresponde sempre à mesma posição em cada <td> da linha.
  aplicarVisibilidadeColunasProjetos() {
    const escondidas = this.colunasEscondidasProjetosSet();
    const ths = document.querySelectorAll('#tabelaProjetos thead th[data-col]');
    ths.forEach((th, idx) => {
      const esconder = escondidas.has(th.dataset.col);
      th.style.display = esconder ? 'none' : '';
      document.querySelectorAll(`#tabelaProjetos tbody tr td:nth-child(${idx + 1})`).forEach(td => {
        td.style.display = esconder ? 'none' : '';
      });
    });
  },

  // ---------- Tab: Recursos ----------
  // "Pessoas" — lista única de recursos e acesso à plataforma (não duas entidades separadas):
  // criar conta cria/liga automaticamente um recurso com o mesmo email (ver handle_new_user no
  // schema); aqui só resta, para quem já tem conta, ajustar o papel de acesso (Administrador vs
  // Utilizador). Quem ainda não criou conta aparece como "Sem conta" — continua a poder ser usado
  // em tarefas/capacidade normalmente, só não pode ser Gestor/Consultor de projeto nem entrar na app.
  // Coluna "CRM": o nível de cada pessoa (Editar / Só ver / sem acesso); muda-se na ficha, em "Editar".
  renderTabelaRecursosCentral() {
    const tbody = this.els.corpoTabelaRecursosCentral;
    tbody.innerHTML = '';
    const nomeEquipaDe = (r) => (this.state.equipas.find(eq => eq.id === r.equipaId) || {}).nome || '';
    const recursos = this.aplicarOrdenacaoTabela('tabelaRecursosCentral', this.state.recursos, (r, campo) => {
      switch (campo) {
        case 'email': return (r.email || '').toLowerCase();
        case 'papel': return (r.papel || '').toLowerCase();
        case 'equipa': return nomeEquipaDe(r).toLowerCase();
        case 'precoCusto': return r.precoCusto || 0;
        case 'precoVenda': return r.precoVenda || 0;
        case 'margem': return r.precoVenda ? ((r.precoVenda - r.precoCusto) / r.precoVenda) : 0;
        case 'acesso': return (this.state.utilizadores.find(u => u.recursoId === r.id) || {}).papel || '';
        case 'piloto': return r.pilotoLembretes ? 1 : 0;
        case 'crm': return { editar: 2, ver: 1 }[PessoasLogica.nivelCrm(r, this.state)] || 0;
        case 'estado': return PessoasLogica.estado(r, DateUtil.todayISO());
        default: return r.nome.toLowerCase();
      }
    });
    recursos.forEach(r => {
      const margem = r.precoVenda ? ((r.precoVenda - r.precoCusto) / r.precoVenda * 100) : 0;
      const perfil = this.state.utilizadores.find(u => u.recursoId === r.id);
      const tr = document.createElement('tr');
      const estadoPessoa = PessoasLogica.estado(r, DateUtil.todayISO());
      if (estadoPessoa === 'inativo') tr.classList.add('linha-inativa');
      const acessoCelula = perfil ? (perfil.papel === 'admin' ? 'Administrador' : 'Utilizador') : '<span class="hint">Sem conta</span>';
      const nivelCrm = PessoasLogica.nivelCrm(r, this.state);
      const crmCelula = nivelCrm
        ? `<span class="badge-crm" title="${escapeAttr(PessoasLogica.rotuloAcessoCrm(r, this.state))}">${nivelCrm === 'ver' ? 'Só ver' : 'Editar'}</span>`
        : '<span class="hint">—</span>';
      tr.innerHTML = `
        <td><b>${escapeHtml(r.nome)}</b></td>
        <td>${escapeHtml(r.email || '')}</td>
        <td>${escapeHtml(r.papel || '')}</td>
        <td>${escapeHtml(nomeEquipaDe(r))}</td>
        <td>${r.precoCusto}</td>
        <td>${r.precoVenda}</td>
        <td>${margem.toFixed(1)}%</td>
        <td>${acessoCelula}</td>
        <td style="text-align:center;">${r.pilotoLembretes ? '✔' : '<span class="hint">—</span>'}</td>
        <td style="text-align:center;">${crmCelula}</td>
        <td><span class="badge-estado-pessoa ${estadoPessoa}">${escapeHtml(PessoasLogica.rotuloEstado(r, DateUtil.todayISO()))}</span></td>
        <td class="col-acoes">
          <button class="btn btn-sm btn-primary" data-acao="editar" title="Editar os dados desta pessoa (ou duplo clique na linha)">✏ Editar</button>
          <button class="btn btn-sm" data-acao="alocacoes" title="Ver projetos, atividades e datas em que este consultor está alocado">📅 Alocações</button>
          <button class="btn btn-sm" data-acao="saida" title="Registar a saída desta pessoa da empresa (fica inativa; o histórico mantém-se)">${estadoPessoa === 'ativo' ? '🚪 Saída' : '🚪 Saída / reativar'}</button>
          <button class="btn-icon" data-acao="eliminar" title="Eliminar (só pessoas sem histórico — para quem saiu, usa Saída)">🗑</button>
        </td>`;
      tr.querySelector('[data-acao="editar"]').addEventListener('click', () => this.abrirModalPessoa(r.id));
      tr.addEventListener('dblclick', (ev) => { if (!ev.target.closest('button')) this.abrirModalPessoa(r.id); });
      tr.querySelector('[data-acao="alocacoes"]').addEventListener('click', () => this.comSinalDeProcessamento('A calcular alocações e conflitos…', () => this.abrirModalAlocacoesRecurso(r.id)));
      tr.querySelector('[data-acao="saida"]').addEventListener('click', () => this.abrirModalSaidaPessoa(r.id));
      tr.querySelector('[data-acao="eliminar"]').addEventListener('click', () => this.eliminarRecurso(r.id));
      tbody.appendChild(tr);
    });
  },

  renderTabelaEquipas() {
    const tbody = this.els.corpoTabelaEquipas;
    if (!tbody) return;
    tbody.innerHTML = '';
    const equipas = this.aplicarOrdenacaoTabela('tabelaEquipas', this.state.equipas, (eq) => eq.nome.toLowerCase());
    // Team Leader é um <select> de recursos (não texto livre) — dá para usar em permissões (ver
    // App.souLiderDe/recursosDaMinhaLideranca): um team leader vê os registos de horas e os pedidos
    // de viatura de toda a sua equipa, em qualquer projeto. Departamento é um <select> das
    // Departamentos (ver renderTabelaDepartamentos, tabela à parte) — uma unidade só pertence a um.
    const opcoesDepartamento = '<option value="">— nenhum —</option>' + this.state.departamentos.map(d => `<option value="${escapeAttr(d.id)}">${escapeHtml(d.nome)}</option>`).join('');
    equipas.forEach(eq => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><input type="text" value="${escapeAttr(eq.nome)}" data-campo="nome"></td>
        <td><select data-campo="departamentoId">${opcoesDepartamento}</select></td>
        <td><select data-campo="liderId">${this.opcoesRecursos('— nenhum —', eq.liderId)}</select></td>
        <td class="col-acoes"><button class="btn-icon" title="Eliminar">🗑</button></td>`;
      tr.querySelector('[data-campo="departamentoId"]').value = eq.departamentoId || '';
      tr.querySelector('[data-campo="liderId"]').value = eq.liderId || '';
      tr.querySelectorAll('[data-campo]').forEach(inp => {
        inp.addEventListener('change', (e) => this.atualizarEquipa(eq.id, inp.dataset.campo, e.target.value));
      });
      tr.querySelector('button').addEventListener('click', () => this.eliminarEquipa(eq.id));
      tbody.appendChild(tr);
    });
  },
  renderTabelaDepartamentos() {
    const tbody = this.els.corpoTabelaDepartamentos;
    if (!tbody) return;
    tbody.innerHTML = '';
    [...this.state.departamentos].sort((a, b) => a.nome.localeCompare(b.nome, 'pt')).forEach(d => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><input type="text" value="${escapeAttr(d.nome)}" data-campo="nome"></td>
        <td><select data-campo="diretorId">${this.opcoesRecursos('— nenhum —', d.diretorId)}</select></td>
        <td class="col-acoes"><button class="btn-icon" title="Eliminar">🗑</button></td>`;
      tr.querySelector('[data-campo="diretorId"]').value = d.diretorId || '';
      tr.querySelectorAll('[data-campo]').forEach(inp => {
        inp.addEventListener('change', (e) => this.atualizarDepartamento(d.id, inp.dataset.campo, e.target.value));
      });
      tr.querySelector('button').addEventListener('click', () => this.eliminarDepartamento(d.id));
      tbody.appendChild(tr);
    });
  },

  renderTabelaTiposTrabalho() {
    const tbody = this.els.corpoTabelaTiposTrabalho;
    if (!tbody) return;
    tbody.innerHTML = '';
    const tipos = [...this.state.tiposTrabalho].sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    tipos.forEach(tt => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><input type="text" value="${escapeAttr(tt.nome)}" data-campo="nome"></td>
        <td><input type="color" value="${escapeAttr(tt.cor || '#64748b')}" data-campo="cor" style="width:44px;padding:2px;"></td>
        <td style="text-align:center;"><input type="checkbox" ${tt.ativo ? 'checked' : ''} data-campo="ativo"></td>
        <td style="text-align:center;"><input type="checkbox" ${tt.criaAusencia ? 'checked' : ''} data-campo="criaAusencia" title="No Registo do Dia, este tipo pode ser registado por DIAS (período início/fim; cria uma Ausência, a mesma coisa que Feriados &amp; Ausências, que a Capacidade já usa) ou só por HORAS de um dia (fica um registo normal, sem projeto)."></td>
        <td style="text-align:center;"><input type="checkbox" ${tt.comercial ? 'checked' : ''} data-campo="comercial" ${Sync.temComercial === false ? 'disabled' : ''} title="${Sync.temComercial === false ? 'Corre primeiro supabase/registo_comercial.sql no Supabase.' : 'No registo de horas, este tipo oferece a associação a um cliente e a uma oportunidade do CRM.'}"></td>
        <td style="text-align:center;"><input type="checkbox" ${tt.notasObrigatorias ? 'checked' : ''} data-campo="notasObrigatorias" ${Sync.temNotasObrig === false ? 'disabled' : ''} title="${Sync.temNotasObrig === false ? 'Corre primeiro supabase/tipos_notas_obrigatorias.sql no Supabase.' : 'No registo de horas, este tipo só se grava com o campo Notas preenchido (para se saber em que foi gasto o tempo).'}"></td>
        <td><select data-campo="orcprevAtividade" ${Sync.temOrcprevTipos === false ? 'disabled' : ''} title="${Sync.temOrcprevTipos === false ? 'Corre primeiro supabase/orcprev_integracao.sql no Supabase.' : 'Atividade do orcprev para onde vão as horas deste tipo. Em branco = não são enviadas ao orcprev.'}"><option value="">— não enviar —</option>${OrcprevLogica.ATIVIDADES.map(([cod, nome]) => `<option value="${cod}" ${tt.orcprevAtividade === cod ? 'selected' : ''}>${escapeHtml(nome)}</option>`).join('')}</select></td>
        <td class="col-acoes"><button class="btn-icon" title="Eliminar">🗑</button></td>`;
      tr.querySelector('[data-campo="orcprevAtividade"]').addEventListener('change', (e) => this.atualizarTipoTrabalho(tt.id, 'orcprevAtividade', e.target.value));
      tr.querySelector('[data-campo="comercial"]').addEventListener('change', (e) => this.atualizarTipoTrabalho(tt.id, 'comercial', e.target.checked));
      tr.querySelector('[data-campo="notasObrigatorias"]').addEventListener('change', (e) => this.atualizarTipoTrabalho(tt.id, 'notasObrigatorias', e.target.checked));
      tr.querySelector('[data-campo="nome"]').addEventListener('change', (e) => this.atualizarTipoTrabalho(tt.id, 'nome', e.target.value));
      tr.querySelector('[data-campo="cor"]').addEventListener('change', (e) => this.atualizarTipoTrabalho(tt.id, 'cor', e.target.value));
      tr.querySelector('[data-campo="ativo"]').addEventListener('change', (e) => this.atualizarTipoTrabalho(tt.id, 'ativo', e.target.checked));
      tr.querySelector('[data-campo="criaAusencia"]').addEventListener('change', (e) => this.atualizarTipoTrabalho(tt.id, 'criaAusencia', e.target.checked));
      tr.querySelector('button').addEventListener('click', () => this.eliminarTipoTrabalho(tt.id));
      tbody.appendChild(tr);
    });
  },

  // ---------- Configurações → orcprev: a que corresponde cada projeto do Gestor no orcprev ----------
  // Guarda-se em projetos.orcprev_ref (texto; ver OrcprevLogica.alvoDe): projeto de I&D (nome/código), serviço de
  // consultoria/prototipagem, ou "Outras atividades". O Gestor não vê a lista do orcprev (o orcprev não aceita pedidos
  // deste site), por isso "Estado" só diz se a correspondência foi definida à mão ou fica "pelo nome" — é o importador,
  // dentro do orcprev, que confirma se o nome existe e pergunta se houver dúvida.
  filtroOrcprev: { texto: '', soPorDefinir: false, suspensos: false },
  renderQuadroOrcprev() {
    const tbody = document.getElementById('corpoTabelaOrcprev');
    if (!tbody) return;
    const semColuna = Sync.temOrcprevProjetos === false;
    const aviso = document.getElementById('orcAvisoSql');
    if (aviso) aviso.style.display = semColuna ? '' : 'none';
    const f = this.filtroOrcprev;
    const todos = Object.values(this.state.projetos).filter(p => f.suspensos || p.ativo !== false);
    const visiveis = todos.filter(p => {
      if (f.soPorDefinir && String(p.orcprevRef || '').trim()) return false;
      if (!f.texto) return true;
      return [p.nome, p.cliente, p.idInterno].some(t => String(t || '').toLowerCase().includes(f.texto));
    }).sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt'));
    const porDefinir = todos.filter(p => !String(p.orcprevRef || '').trim()).length;
    const resumo = document.getElementById('orcResumo');
    if (resumo) resumo.textContent = `${todos.length - porDefinir} definidos · ${porDefinir} por definir (procuram pelo nome)`;
    const PLACEHOLDER = { projeto: 'vazio = mesmo nome que no Gestor; ou código, ex.: 005323', candidatura: 'projeto do orcprev da candidatura (nome ou código)', consultoria: 'Cliente · Serviço, como no orcprev', prototipagem: 'Cliente · Serviço, como no orcprev', outras: '' };
    tbody.innerHTML = '';
    visiveis.forEach(p => {
      const tipo = OrcprevLogica.tipoDoAlvo(p.orcprevRef);
      const alvo = OrcprevLogica.alvoDe(p.orcprevRef);
      const valor = alvo.tipo === 'atividade' ? '' : alvo.valor;
      const definido = !!String(p.orcprevRef || '').trim();
      const rotulo = `${p.cliente ? escapeHtml(p.cliente) + ' — ' : ''}<b>${escapeHtml(p.nome || '')}</b>${p.idInterno ? ' <span class="hint">(' + escapeHtml(p.idInterno) + ')</span>' : ''}${p.ativo === false ? ' <span class="badge-suspenso">Suspenso</span>' : ''}`;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${rotulo}</td>
        <td><select data-campo="tipo" ${semColuna ? 'disabled' : ''}>
          <option value="projeto">Projeto de I&amp;D</option><option value="consultoria">Serviço de consultoria</option>
          <option value="candidatura">Preparação de candidaturas</option><option value="prototipagem">Serviço de prototipagem</option><option value="outras">Outras atividades</option></select></td>
        <td><input type="text" data-campo="valor" value="${escapeAttr(valor)}" placeholder="${escapeAttr(PLACEHOLDER[tipo])}" autocomplete="off" spellcheck="false" style="width:100%;min-width:220px;" ${semColuna || tipo === 'outras' ? 'disabled' : ''}></td>
        <td class="hint">${definido ? '✓ definido' : 'pelo nome'}</td>`;
      tr.querySelector('[data-campo="tipo"]').value = tipo;
      const gravar = () => {
        const t = tr.querySelector('[data-campo="tipo"]').value;
        p.orcprevRef = OrcprevLogica.codificarAlvo(t, tr.querySelector('[data-campo="valor"]').value);
        this.persist();
        this.renderQuadroOrcprev();
      };
      tr.querySelector('[data-campo="tipo"]').addEventListener('change', gravar);
      tr.querySelector('[data-campo="valor"]').addEventListener('change', gravar);
      tbody.appendChild(tr);
    });
    if (!visiveis.length) tbody.innerHTML = '<tr><td colspan="4" class="hint">Nenhum projeto para mostrar com estes filtros.</td></tr>';
  },

  // Seletor de várias equipas (caixas de seleção num painel); sem nenhuma marcada = todas.
  renderFiltroEquipaCap() {
    const painel = this.els.painelEquipasCap, btn = this.els.btnEquipasCap;
    if (!painel || !btn) return;
    const existentes = new Set(this.state.equipas.map(eq => String(eq.id)));
    Array.from(this.filtroEquipasCap).forEach(id => { if (!existentes.has(id)) this.filtroEquipasCap.delete(id); });
    const sel = this.filtroEquipasCap;
    painel.innerHTML = `<label class="multi-op"><input type="checkbox" data-eq="" ${sel.size === 0 ? 'checked' : ''}> <b>Todas</b></label>`
      + this.state.equipas.map(eq => `<label class="multi-op"><input type="checkbox" data-eq="${escapeAttr(String(eq.id))}" ${sel.has(String(eq.id)) ? 'checked' : ''}> ${escapeHtml(eq.nome)}</label>`).join('');
    const nomes = this.state.equipas.filter(eq => sel.has(String(eq.id))).map(eq => eq.nome);
    btn.textContent = 'Equipas: ' + (!nomes.length ? 'todas' : nomes.length <= 2 ? nomes.join(', ') : nomes.length + ' selecionadas') + ' ▾';
  },

  // ---------- Tab: Feriados & Ausências ----------
  renderTabelaFeriados() {
    const tbody = this.els.corpoTabelaFeriados;
    tbody.innerHTML = '';
    const admin = this.souAdmin();
    const feriados = this.aplicarOrdenacaoTabela('tabelaFeriados', this.state.feriados, (f, campo) => campo === 'descricao' ? (f.descricao || '').toLowerCase() : f.data);
    feriados.forEach(f => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><input type="date" value="${f.data}" data-campo="data" ${admin ? '' : 'disabled'}></td>
        <td><input type="text" value="${escapeAttr(f.descricao)}" data-campo="descricao" style="min-width:200px" ${admin ? '' : 'disabled'}></td>
        <td class="col-acoes">${admin ? '<button class="btn-icon" title="Eliminar">🗑</button>' : ''}</td>`;
      tr.querySelectorAll('input[data-campo]').forEach(inp => {
        inp.addEventListener('change', () => this.atualizarFeriado(f.id, inp.dataset.campo, inp.value));
      });
      if (admin) tr.querySelector('button').addEventListener('click', () => this.eliminarFeriado(f.id));
      tbody.appendChild(tr);
    });
  },
  // Partilhado pela Lista e pela Vista de Equipa (ver aplicarModoAusencias) — os três <select>s são
  // os mesmos nos dois modos, só muda o que se faz com o resultado.
  aplicarFiltrosAusencias() {
    const e = this.els;
    this.filtrosAusencias = this.reagirMudancaFiltroOrg(this.filtrosAusencias,
      { dept: e.fAusDept.value, equipa: e.fAusEquipa.value, pessoa: e.fAusPessoa.value });
    if (this.modoAusencias === 'equipa') this.renderCalendarioEquipaAusencias();
    else this.renderTabelaAusencias();
  },
  renderTabelaAusencias() {
    const e = this.els;
    const tbody = e.corpoTabelaAusencias;
    if (!tbody) return;
    tbody.innerHTML = '';
    const admin = this.souAdmin();
    const liderDeAlgo = this.souLiderDeAlgumaEquipa();
    const meuRecursoId = this.perfilAtual()?.recursoId;
    // Qualquer pessoa vê e gere as suas próprias ausências; Team Leader/Diretor vê e gere também as
    // da sua própria equipa/departamento (recursosDaMinhaLideranca) — ver escopoAusenciasPermitido.
    const escopo = this.escopoAusenciasPermitido();
    const opcoesRecursos = escopo.map(r => `<option value="${r.id}">${escapeHtml(r.nome)}</option>`).join('');
    const nomeRecursoDe = (a) => (this.state.recursos.find(r => r.id === a.recursoId) || {}).nome || '';
    // Direção → Área → Colaborador — a mesma hierarquia de Alocações/Registo do Dia (vista de
    // equipa), aqui só para NAVEGAR dentro do que já se pode ver, nunca para o alargar.
    const recursosOrg = this.aplicarFiltroOrg(e.fAusDept, e.fAusEquipa, escopo, this.filtrosAusencias);
    const valorPessoa = this.filtrosAusencias.pessoa;
    const pessoasOrdenadas = [...recursosOrg].sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    e.fAusPessoa.innerHTML = '<option value="">Todos</option>' + pessoasOrdenadas.map(r => `<option value="${r.id}">${escapeHtml(r.nome)}</option>`).join('');
    e.fAusPessoa.value = recursosOrg.some(r => r.id === valorPessoa) ? valorPessoa : '';
    this.filtrosAusencias.pessoa = e.fAusPessoa.value;
    const idsPermitidos = new Set((this.filtrosAusencias.pessoa ? recursosOrg.filter(r => r.id === this.filtrosAusencias.pessoa) : recursosOrg).map(r => r.id));
    const visiveis = this.state.ausencias.filter(a => idsPermitidos.has(a.recursoId));
    const ROTULOS_ESTADO = { pendente: '🟡 Pendente', aprovada: '✅ Aprovada', rejeitada: '❌ Rejeitada' };
    const ausencias = this.aplicarOrdenacaoTabela('tabelaAusencias', visiveis, (a, campo) => {
      switch (campo) {
        case 'recurso': return nomeRecursoDe(a).toLowerCase();
        case 'tipo': return a.tipo || '';
        case 'dataFim': return a.dataFim || '';
        case 'notas': return (a.notas || '').toLowerCase();
        case 'estado': return a.estado === 'pendente' ? 0 : a.estado === 'rejeitada' ? 1 : 2;
        default: return a.dataInicio || '';
      }
    });
    ausencias.forEach(a => {
      const podeGerir = this.possoGerirAusencia(a);
      const podeDecidir = this.podeDecidirAusencia(a) && a.estado === 'pendente';
      const podeReatribuir = admin || liderDeAlgo;
      const souORequerente = a.recursoId === meuRecursoId;
      const tr = document.createElement('tr');
      tr.dataset.ausenciaId = a.id; // usado por App.irParaAusencia (vindo do Dashboard) para realçar a linha
      if (a.estado === 'pendente') tr.classList.add('linha-pendente');
      tr.innerHTML = `
        <td><select data-campo="recursoId" ${podeReatribuir ? '' : 'disabled'}>${opcoesRecursos}</select></td>
        <td>
          <select data-campo="tipo" ${podeGerir ? '' : 'disabled'}>
            ${['Férias', 'Baixa', 'Formação', 'Outro'].map(op => `<option ${a.tipo === op ? 'selected' : ''}>${op}</option>`).join('')}
          </select>
        </td>
        <td><input type="date" value="${a.dataInicio}" data-campo="dataInicio" ${podeGerir ? '' : 'disabled'}></td>
        <td><input type="date" value="${a.dataFim}" data-campo="dataFim" min="${a.dataInicio}" ${podeGerir ? '' : 'disabled'}></td>
        <td><input type="text" value="${escapeAttr(a.notas)}" data-campo="notas" style="min-width:140px" ${podeGerir ? '' : 'disabled'}></td>
        <td title="${a.estado === 'rejeitada' && a.motivoRejeicao ? escapeAttr('Motivo: ' + a.motivoRejeicao) : ''}">${ROTULOS_ESTADO[a.estado] || a.estado}</td>
        <td class="col-acoes">
          ${podeDecidir ? `<button class="btn btn-sm" data-acao="aprovar" title="Aprovar">✓ Aprovar</button> <button class="btn btn-sm" data-acao="rejeitar" title="Rejeitar" style="color:var(--vermelho)">✕ Rejeitar</button>` : ''}
          ${podeGerir ? `<button class="btn-icon" data-acao="eliminar" title="${souORequerente ? 'Cancelar' : 'Eliminar'}">🗑</button>` : ''}
        </td>`;
      tr.querySelector('[data-campo="recursoId"]').value = a.recursoId;
      if (podeGerir) {
        tr.querySelectorAll('[data-campo]').forEach(inp => {
          inp.addEventListener('change', () => this.atualizarAusencia(a.id, inp.dataset.campo, inp.value));
        });
      }
      const btnAprovar = tr.querySelector('[data-acao="aprovar"]');
      if (btnAprovar) btnAprovar.addEventListener('click', () => this.aprovarAusencia(a.id));
      const btnRejeitar = tr.querySelector('[data-acao="rejeitar"]');
      if (btnRejeitar) btnRejeitar.addEventListener('click', () => this.abrirModalRejeitarAusencia(a.id));
      const btnEliminar = tr.querySelector('[data-acao="eliminar"]');
      if (btnEliminar) btnEliminar.addEventListener('click', () => this.eliminarAusencia(a.id));
      tbody.appendChild(tr);
    });
  },

  // ---------- Ausências: alternador Lista / Vista de Equipa / Calendário de Férias ----------
  aplicarModoAusencias() {
    const e = this.els;
    if (!e.ausModoLista || !e.ausModoCalendario) return;
    // "Vista de Equipa" só existe para quem lidera/dirige algo ou é Admin — se a pessoa perder
    // esse acesso (ex.: o Administrador troca de papel a meio da sessão) enquanto lá estava, cai
    // de volta para a Lista, em vez de ficar presa num modo que já não pode ver.
    const podeVerEquipa = this.souAdmin() || this.souLiderDeAlgumaEquipa();
    if (this.modoAusencias === 'equipa' && !podeVerEquipa) this.modoAusencias = 'lista';
    // A Lista é só para quem aprova ausências (ver podeVerListaAusencias): os outros ficam no Calendário de Ausências.
    if (this.modoAusencias === 'lista' && !this.podeVerListaAusencias()) this.modoAusencias = 'calendario';
    const lista = this.modoAusencias === 'lista';
    const equipa = this.modoAusencias === 'equipa';
    const calendario = this.modoAusencias === 'calendario';
    e.ausModoLista.hidden = !lista;
    if (e.ausModoEquipa) e.ausModoEquipa.hidden = !equipa;
    e.ausModoCalendario.hidden = !calendario;
    if (e.ausFiltrosPartilhados) e.ausFiltrosPartilhados.style.display = calendario ? 'none' : 'flex';
    if (e.btnModoAusLista) e.btnModoAusLista.classList.toggle('ativo', lista);
    if (e.btnModoAusEquipa) e.btnModoAusEquipa.classList.toggle('ativo', equipa);
    if (e.btnModoAusCalendario) e.btnModoAusCalendario.classList.toggle('ativo', calendario);
    if (equipa) { this.renderCalendarioEquipaAusencias(); this.centrarHojeCalendario(); }
    if (calendario) this.renderCalendarioFerias();
  },
  alternarModoAusencias(modo) {
    this.modoAusencias = modo;
    this.aplicarModoAusencias();
  },

  // ---------- Calendário de Ausências ----------
  // (Os nomes "Ferias" ficaram de quando este calendário só marcava férias.) Vê-se o ano inteiro de UMA pessoa; escolhe-se o
  // tipo (Férias/Baixa/Formação/Outro) e clica-se nos dias — fins de semana e feriados vêm bloqueados. Um clique nunca grava:
  // só "Submeter alterações" envia a diferença face ao que estava gravado (regras em js/ausencias-calendario.js). O resumo por
  // cima mostra os dias aprovados e em aprovação dessa pessoa — o mesmo para ela, para o seu Team Leader/Diretor e para o Admin.
  garantirCalendarioFerias() {
    if (!this.calFeriasAno) this.calFeriasAno = new Date().getFullYear();
    if (!AusenciasCal.TIPOS.includes(this.calAusTipo)) this.calAusTipo = 'Férias';
    if (!this.filtrosCalAus) this.filtrosCalAus = { dept: '', equipa: '' };
    if (this.calFeriasRecursoId === null) {
      const meuRecursoId = this.perfilAtual()?.recursoId;
      const escopo = this.escopoAusenciasPermitido();
      this.calFeriasRecursoId = (meuRecursoId && escopo.some(r => r.id === meuRecursoId)) ? meuRecursoId : (escopo[0] ? escopo[0].id : null);
    }
    if (!(this.calFeriasSelecao instanceof Map)) this.recarregarSelecaoFerias();
    if (!this.decisoesFerias) this.decisoesFerias = new Map();
  },
  ausenciasDoCalendario(recursoId) { return this.state.ausencias.filter(a => a.recursoId === recursoId); },
  // O pedido pendente (de qualquer tipo) que cobre este dia para este recurso — usado para saber se um clique deve entrar
  // no ciclo de decisão (aprovar/rejeitar) em vez de marcar/desmarcar (ver alternarDiaFerias).
  registoPendenteNoDia(iso, recursoId) {
    return this.state.ausencias.find(a => a.recursoId === recursoId && a.estado === 'pendente' && iso >= a.dataInicio && iso <= a.dataFim) || null;
  },
  // (Re)constrói o que está marcado no ecrã (Map dia → tipo) a partir do que está gravado para a pessoa atual (pendente ou
  // aprovada; só "rejeitada" fica de fora) — é o "estado anterior" com que a seleção é comparada ao Submeter.
  recarregarSelecaoFerias() {
    this.calFeriasSelecao = AusenciasCal.selecaoDeAusencias(this.ausenciasDoCalendario(this.calFeriasRecursoId));
  },
  // Porque é que este dia não se pode marcar — fim de semana ou feriado; '' se estiver livre.
  motivoDiaBloqueadoFerias(iso) {
    const diaSemana = DateUtil.parseISO(iso).getDay();
    if (diaSemana === 0 || diaSemana === 6) return 'Fim de semana';
    const feriado = this.state.feriados.find(f => f.data === iso);
    return feriado ? (feriado.descricao || 'Feriado') : '';
  },
  // Há marcações ou decisões no ecrã ainda por submeter?
  calAusTemAlteracoes() {
    if (!(this.calFeriasSelecao instanceof Map) || !this.calFeriasRecursoId) return false;
    const { aCriar, aEliminar } = this.diffCalendarioFerias(this.calFeriasRecursoId);
    return aCriar.length > 0 || aEliminar.length > 0 || !!(this.decisoesFerias && this.decisoesFerias.size);
  },
  selecionarPessoaCalFerias(recursoId) {
    if (this.calFeriasRecursoId !== recursoId && this.calAusTemAlteracoes()
      && !confirm('Tens alterações/decisões por submeter — mudar de colaborador descarta-as. Continuar?')) {
      this.renderCalendarioFerias(); // repõe o <select> no valor anterior
      return;
    }
    this.calFeriasRecursoId = recursoId;
    this.recarregarSelecaoFerias();
    if (this.decisoesFerias) this.decisoesFerias.clear();
    this.renderCalendarioFerias();
  },
  // Filtros Direção/Área do calendário: só servem para encurtar a lista de colaboradores (dentro do que já se pode ver).
  // Se a pessoa em vista deixar de caber no filtro, passa-se para a primeira da lista (perguntando antes, se houver
  // alterações por submeter).
  mudarFiltroCalAus() {
    const e = this.els;
    this.garantirCalendarioFerias();
    const nova = this.reagirMudancaFiltroOrg(Object.assign({ pessoa: '' }, this.filtrosCalAus), { dept: e.fCalAusDept.value, equipa: e.fCalAusEquipa.value, pessoa: '' });
    const lista = this.escopoAusenciasPermitido().filter(r => {
      const o = this.orgDoRecurso(r);
      return (!nova.dept || (o.deptId || '__sem__') === nova.dept) && (!nova.equipa || o.equipaId === nova.equipa);
    }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const fica = lista.some(r => r.id === this.calFeriasRecursoId);
    if (!fica && this.calAusTemAlteracoes() && !confirm('Tens alterações/decisões por submeter — mudar de colaborador descarta-as. Continuar?')) {
      this.renderCalendarioFerias(); // repõe os filtros
      return;
    }
    this.filtrosCalAus = { dept: nova.dept, equipa: nova.equipa };
    if (!fica) {
      this.calFeriasRecursoId = lista[0] ? lista[0].id : null;
      this.recarregarSelecaoFerias();
      if (this.decisoesFerias) this.decisoesFerias.clear();
    }
    this.renderCalendarioFerias();
  },
  escolherTipoCalAus(tipo) {
    if (!AusenciasCal.TIPOS.includes(tipo)) return;
    this.calAusTipo = tipo;
    this.renderCalendarioFerias();
  },
  navegarAnoFerias(delta) {
    this.garantirCalendarioFerias();
    this.calFeriasAno += delta;
    this.renderCalendarioFerias();
  },
  // Um dia que já tem um pedido pendente, visto por quem o pode decidir (nunca a própria pessoa — ver podeDecidirAusencia),
  // entra num ciclo de decisão em vez de marcar/desmarcar: cada clique passa o registo INTEIRO (um pedido é sempre um
  // intervalo com um único estado) por: por decidir → aprovar → rejeitar → por decidir. Fora disso: um dia livre fica com o
  // tipo escolhido em "Marcar como"; um dia já marcado (de qualquer tipo) fica livre.
  alternarDiaFerias(iso) {
    const recursoId = this.calFeriasRecursoId;
    const pendente = this.registoPendenteNoDia(iso, recursoId);
    if (pendente && this.podeDecidirAusencia(pendente)) {
      const atual = this.decisoesFerias.get(pendente.id);
      const seguinte = atual === undefined ? 'aprovar' : atual === 'aprovar' ? 'rejeitar' : undefined;
      if (seguinte === undefined) this.decisoesFerias.delete(pendente.id); else this.decisoesFerias.set(pendente.id, seguinte);
      this.renderCalendarioFerias();
      return;
    }
    if (this.motivoDiaBloqueadoFerias(iso)) return;
    if (this.calFeriasSelecao.has(iso)) this.calFeriasSelecao.delete(iso); else this.calFeriasSelecao.set(iso, this.calAusTipo);
    this.renderCalendarioFerias();
  },
  // Um mês compacto (7×6 células, cabeçalho com o nome) — cada dia é só um número clicável (ver .dia-ferias em css/style.css).
  // "gravado" = AusenciasCal.mapaDias da pessoa (o que está na base de dados), para distinguir aprovado / em aprovação / por submeter.
  construirMesFerias(ano, mes, recursoId, hojeISO, gravado) {
    const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    const primeiroDiaMes = new Date(ano, mes, 1);
    const inicioGrelha = new Date(primeiroDiaMes);
    inicioGrelha.setDate(inicioGrelha.getDate() - inicioGrelha.getDay());
    let html = `<div class="mes-ferias"><h4>${NOMES_MES[mes]}</h4><div class="mes-ferias-cab">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(d => `<span>${d}</span>`).join('')}</div><div class="mes-ferias-grelha">`;
    let cursor = new Date(inicioGrelha);
    for (let i = 0; i < 42; i++) {
      const foraMes = cursor.getMonth() !== mes;
      if (foraMes) {
        html += '<div class="dia-ferias fora-mes"></div>';
      } else {
        const iso = DateUtil.toISO(cursor);
        const pendente = this.registoPendenteNoDia(iso, recursoId);
        const emDecisao = pendente && this.podeDecidirAusencia(pendente);
        const classes = ['dia-ferias'];
        let titulo;
        if (emDecisao) {
          const decisao = this.decisoesFerias.get(pendente.id);
          classes.push(decisao === 'aprovar' ? 'decisao-aprovar' : decisao === 'rejeitar' ? 'decisao-rejeitar' : 'decisao-pendente');
          titulo = `${pendente.tipo} — ` + (decisao === 'aprovar' ? 'marcado para aprovar — clica para rejeitar' : decisao === 'rejeitar' ? 'marcado para rejeitar — clica para limpar' : 'pedido pendente — clica para aprovar');
        } else {
          const motivo = this.motivoDiaBloqueadoFerias(iso);
          const tipo = this.calFeriasSelecao.get(iso);
          if (motivo) { classes.push('bloqueado'); titulo = motivo; }
          else if (tipo) {
            const g = gravado.get(iso);
            const igual = g && g.tipo === tipo;
            classes.push('t-' + AusenciasCal.classe(tipo));
            if (igual && g.estado === 'pendente') classes.push('por-aprovar');
            if (!igual) classes.push('por-submeter');
            titulo = `${tipo} — ${igual ? (g.estado === 'pendente' ? 'em aprovação' : 'aprovada') : 'por submeter'} — clica para desmarcar`;
          } else {
            if (gravado.has(iso)) classes.push('por-submeter');
            titulo = gravado.has(iso) ? `Desmarcado (era ${gravado.get(iso).tipo}) — por submeter; clica para marcar ${this.calAusTipo}` : `Clica para marcar ${this.calAusTipo}`;
          }
        }
        if (iso === hojeISO) classes.push('hoje');
        html += `<div class="${classes.join(' ')}" data-dia-ferias="${iso}" title="${escapeAttr(titulo)}">${cursor.getDate()}</div>`;
      }
      cursor = DateUtil.addDays(cursor, 1);
    }
    html += '</div></div>';
    return html;
  },
  renderCalendarioFerias() {
    const e = this.els;
    if (!e.calendarioFerias) return;
    this.garantirCalendarioFerias();
    const escopo = this.escopoAusenciasPermitido();
    // Direção → Área → Colaborador: o Admin escolhe qualquer pessoa, o Diretor as das suas equipas, o Team Leader as da sua
    // equipa; quem só se vê a si próprio não tem filtros (nem escolha).
    const varios = escopo.length > 1;
    let recursosOrg = escopo;
    if (e.fCalAusDept && e.fCalAusEquipa) {
      if (varios) {
        recursosOrg = this.aplicarFiltroOrg(e.fCalAusDept, e.fCalAusEquipa, escopo, this.filtrosCalAus);
        this.filtrosCalAus = { dept: e.fCalAusDept.value, equipa: e.fCalAusEquipa.value };
      }
      const lblDept = e.fCalAusDept.closest('label'), lblEq = e.fCalAusEquipa.closest('label');
      if (lblDept) lblDept.style.display = varios && e.fCalAusDept.options.length > 2 ? '' : 'none';
      if (lblEq) lblEq.style.display = varios && e.fCalAusEquipa.options.length > 2 ? '' : 'none';
    }
    if (e.selPessoaCalFerias) {
      const valorAtual = this.calFeriasRecursoId;
      const lista = [...recursosOrg].sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
      e.selPessoaCalFerias.innerHTML = lista.map(r => `<option value="${r.id}">${escapeHtml(r.nome)}</option>`).join('');
      e.selPessoaCalFerias.value = lista.some(r => r.id === valorAtual) ? valorAtual : (lista[0] ? lista[0].id : '');
      if (e.selPessoaCalFerias.value !== this.calFeriasRecursoId) { this.calFeriasRecursoId = e.selPessoaCalFerias.value || null; this.recarregarSelecaoFerias(); this.decisoesFerias.clear(); }
      const lblPessoa = e.selPessoaCalFerias.closest('label');
      if (lblPessoa) lblPessoa.style.display = varios ? '' : 'none';
    }
    if (e.calFeriasAnoLabel) e.calFeriasAnoLabel.textContent = this.calFeriasAno;
    document.querySelectorAll('#calAusTipos [data-cal-aus-tipo]').forEach(b => b.classList.toggle('ativo', b.dataset.calAusTipo === this.calAusTipo));
    const recurso = this.state.recursos.find(r => r.id === this.calFeriasRecursoId);
    if (!recurso) {
      e.calendarioFerias.innerHTML = '<p class="hint">Sem colaborador disponível.</p>';
      if (e.resumoDiasFerias) e.resumoDiasFerias.innerHTML = '';
      if (e.resumoFerias) e.resumoFerias.textContent = '';
      if (e.btnSubmeterFerias) e.btnSubmeterFerias.disabled = true;
      return;
    }
    const hojeISO = DateUtil.todayISO();
    const ausencias = this.ausenciasDoCalendario(recurso.id);
    const gravado = AusenciasCal.mapaDias(ausencias);
    let html = '';
    for (let mes = 0; mes < 12; mes++) html += this.construirMesFerias(this.calFeriasAno, mes, recurso.id, hojeISO, gravado);
    e.calendarioFerias.innerHTML = html;
    e.calendarioFerias.querySelectorAll('[data-dia-ferias]').forEach(el => {
      el.addEventListener('click', () => this.alternarDiaFerias(el.dataset.diaFerias));
    });

    if (e.resumoDiasFerias) e.resumoDiasFerias.innerHTML = this.htmlResumoCalAus(recurso, ausencias);

    const { aCriar, aEliminar } = this.diffCalendarioFerias(recurso.id);
    if (e.resumoFerias) {
      e.resumoFerias.textContent = (aCriar.length || aEliminar.length)
        ? `${aCriar.length} período(s) novo(s), ${aEliminar.length} removido(s) — por submeter.`
        : 'Sem alterações.';
    }
    if (e.btnSubmeterFerias) e.btnSubmeterFerias.disabled = !(aCriar.length || aEliminar.length);

    const nAprovar = [...this.decisoesFerias.values()].filter(d => d === 'aprovar').length;
    const nRejeitar = [...this.decisoesFerias.values()].filter(d => d === 'rejeitar').length;
    if (e.resumoDecisoesFerias) {
      e.resumoDecisoesFerias.textContent = (nAprovar || nRejeitar)
        ? `${nAprovar} a aprovar, ${nRejeitar} a rejeitar — por submeter.`
        : '';
    }
    if (e.btnSubmeterDecisoesFerias) e.btnSubmeterDecisoesFerias.hidden = !(nAprovar || nRejeitar);
  },
  // Resumo do ano da pessoa em vista, pelo que está GRAVADO (o que ainda não foi submetido não entra): dias úteis de férias
  // aprovados e em aprovação, o mesmo para as outras ausências, e a lista dos períodos.
  htmlResumoCalAus(recurso, ausencias) {
    const ano = this.calFeriasAno;
    const r = AusenciasCal.resumo(ausencias, ano, iso => !!this.motivoDiaBloqueadoFerias(iso));
    const dias = n => `${n} dia${n === 1 ? '' : 's'}`;
    const cartoes = r.linhas.map(l => `<div class="cal-aus-cartao">
        <span class="cal-aus-cartao-tit"><span class="legend-swatch t-${AusenciasCal.classe(l.categoria)}"></span> ${escapeHtml(l.categoria)}</span>
        <span><b>${l.aprovados}</b> aprovado${l.aprovados === 1 ? '' : 's'}</span>
        <span class="${l.pendentes ? 'cal-aus-pend' : 'hint'}"><b>${l.pendentes}</b> em aprovação</span>
        <span class="hint">total ${dias(l.aprovados + l.pendentes)}</span>
      </div>`).join('');
    const semOutras = r.linhas.length === 1 ? `<span class="hint" style="align-self:center;">Sem outras ausências em ${ano}.</span>` : '';
    const fmt = p => p.dataInicio === p.dataFim ? DateUtil.formatShort(DateUtil.parseISO(p.dataInicio))
      : `${DateUtil.formatShort(DateUtil.parseISO(p.dataInicio))} a ${DateUtil.formatShort(DateUtil.parseISO(p.dataFim))}`;
    const periodos = r.periodos.length
      ? `<p class="hint" style="margin:6px 0 0;">Períodos em ${ano}: ${r.periodos.map(p => `${escapeHtml(p.tipo)} ${fmt(p)}${p.estado === 'pendente' ? ' 🟡' : ''}`).join(' · ')}${r.periodos.some(p => p.estado === 'pendente') ? ' <span title="Em aprovação">(🟡 = em aprovação)</span>' : ''}</p>`
      : '';
    return `<div class="cal-aus-resumo-tit">${escapeHtml(recurso.nome)} — ${ano} <span class="hint">(dias úteis)</span></div>
      <div class="cal-aus-resumo">${cartoes}${semOutras}</div>${periodos}`;
  },
  // Compara a seleção atual do ecrã com o que já está gravado e devolve só a diferença: "aCriar" (períodos novos, com o
  // tipo) e "aEliminar" (registos existentes que contêm um dia alterado) — ver AusenciasCal.diff.
  diffCalendarioFerias(recursoId) {
    return AusenciasCal.diff(this.ausenciasDoCalendario(recursoId), this.calFeriasSelecao, iso => !!this.motivoDiaBloqueadoFerias(iso));
  },
  submeterCalendarioFerias() {
    const recurso = this.state.recursos.find(r => r.id === this.calFeriasRecursoId);
    if (!recurso || !this.escopoAusenciasPermitido().some(r => r.id === recurso.id)) { this.toast('Não tens permissão para editar as ausências desta pessoa.'); return; }
    const { aCriar, aEliminar } = this.diffCalendarioFerias(recurso.id);
    if (!aCriar.length && !aEliminar.length) { this.toast('Sem alterações para submeter.'); return; }
    this.abrirModalSubmissaoFerias(recurso, aCriar, aEliminar);
  },
  // O resumo das datas (o que muda) nunca é editável aqui — só a mensagem de acompanhamento o é
  // (ver pedido do utilizador: customizável, "exceto na componente de alterações das datas").
  abrirModalSubmissaoFerias(recurso, aCriar, aEliminar) {
    const fmt = (r) => `${r.tipo}: ${DateUtil.formatShort(DateUtil.parseISO(r.dataInicio))} a ${DateUtil.formatShort(DateUtil.parseISO(r.dataFim))}`;
    const linhas = [
      ...aCriar.map(r => `<li>+ Novo período — ${escapeHtml(fmt(r))}</li>`),
      ...aEliminar.map(r => `<li>− Período removido — ${escapeHtml(fmt(r))}</li>`)
    ].join('');
    const souORequerente = this.perfilAtual()?.recursoId === recurso.id;
    const soFerias = [...aCriar, ...aEliminar].every(r => AusenciasCal.categoria(r.tipo) === 'Férias');
    const oQue = soFerias ? 'férias' : 'ausências';
    const mensagemDefeito = souORequerente ? `Solicito a aprovação/atualização das minhas ${oQue}.` : `Atualização das ${oQue} de ${recurso.nome}.`;
    this.abrirModal(`Submeter ${oQue} — ${recurso.nome}`, `
      <p class="hint">Isto vai para o Team Leader/Diretor, com conhecimento de RH:</p>
      <ul style="margin:0 0 10px 18px;padding:0;">${linhas}</ul>
      <label>Mensagem <span style="font-weight:400;color:var(--cinza-500);">(o texto é teu; as datas acima não se editam aqui)</span>
        <textarea id="mensagemSubmissaoFerias" rows="2">${escapeHtml(mensagemDefeito)}</textarea>
      </label>
      <button type="button" class="btn btn-primary" id="btnConfirmarSubmissaoFerias" style="margin-top:10px;">Confirmar e enviar</button>`);
    document.getElementById('btnConfirmarSubmissaoFerias').addEventListener('click', () => {
      const mensagem = document.getElementById('mensagemSubmissaoFerias').value.trim();
      this.fecharModal();
      this.confirmarSubmissaoFerias(recurso, aCriar, aEliminar, mensagem);
    });
  },
  confirmarSubmissaoFerias(recurso, aCriar, aEliminar, mensagem) {
    const meuRecursoId = this.perfilAtual()?.recursoId;
    const idsRemovidos = new Set(aEliminar.map(a => a.id));
    this.state.ausencias = this.state.ausencias.filter(a => !idsRemovidos.has(a.id));
    const novos = aCriar.map(r => {
      const nova = this.novoAusenciaObj(recurso.id, r.dataInicio, r.dataFim, r.tipo || 'Férias', '');
      nova.criadoPor = meuRecursoId || null;
      nova.estado = (nova.criadoPor === nova.recursoId && !this.souAdmin()) ? 'pendente' : 'aprovada';
      return nova;
    });
    this.state.ausencias.push(...novos);
    this.persist();
    this.renderTabelaAusencias();
    this.renderTabelaTarefas();
    this.renderCapacidade();
    this.renderDashboard();
    this.recarregarSelecaoFerias();
    this.renderCalendarioFerias();
    this.enviarEmailSubmissaoFerias(recurso, aCriar, aEliminar, mensagem);
    this.toast('Alterações submetidas.');
  },
  // Junta as decisões (aprovar/rejeitar) marcadas no calendário — sempre todas do mesmo
  // colaborador, porque decisoesFerias só é preenchido enquanto se vê o calendário dele (ver
  // alternarDiaFerias) — e valida outra vez podeDecidirAusencia (defesa extra, caso o estado tenha
  // mudado entretanto por outra via) antes de abrir o modal de confirmação.
  submeterDecisoesFerias() {
    if (!this.decisoesFerias || !this.decisoesFerias.size) { this.toast('Sem decisões para submeter.'); return; }
    const recurso = this.state.recursos.find(r => r.id === this.calFeriasRecursoId);
    if (!recurso) return;
    const itens = [...this.decisoesFerias.entries()]
      .map(([id, decisao]) => ({ registo: this.state.ausencias.find(a => a.id === id), decisao }))
      .filter(x => x.registo && this.podeDecidirAusencia(x.registo));
    if (!itens.length) { this.decisoesFerias.clear(); this.renderCalendarioFerias(); return; }
    this.abrirModalSubmissaoDecisoesFerias(recurso, itens);
  },
  // Tal como abrirModalSubmissaoFerias, o resumo de quem está a ser aprovado/rejeitado nunca é
  // editável aqui — só a mensagem de acompanhamento o é.
  abrirModalSubmissaoDecisoesFerias(recurso, itens) {
    const fmt = (r) => `${r.tipo}: ${DateUtil.formatShort(DateUtil.parseISO(r.dataInicio))} a ${DateUtil.formatShort(DateUtil.parseISO(r.dataFim))}`;
    const linhas = itens.map(({ registo, decisao }) =>
      `<li>${decisao === 'aprovar' ? '✓ Aprovar' : '✗ Rejeitar'} — ${escapeHtml(fmt(registo))}</li>`
    ).join('');
    const mensagemDefeito = 'Segue a decisão sobre o(s) pedido(s) de ausência abaixo.';
    this.abrirModal(`Submeter decisões — ${recurso.nome}`, `
      <p class="hint">Isto vai para o Team Leader/Diretor, com conhecimento de RH:</p>
      <ul style="margin:0 0 10px 18px;padding:0;">${linhas}</ul>
      <label>Mensagem <span style="font-weight:400;color:var(--cinza-500);">(o texto é teu; as decisões acima não se editam aqui)</span>
        <textarea id="mensagemDecisaoFerias" rows="2">${escapeHtml(mensagemDefeito)}</textarea>
      </label>
      <button type="button" class="btn btn-primary" id="btnConfirmarDecisoesFerias" style="margin-top:10px;">Confirmar decisões</button>`);
    document.getElementById('btnConfirmarDecisoesFerias').addEventListener('click', () => {
      const mensagem = document.getElementById('mensagemDecisaoFerias').value.trim();
      this.fecharModal();
      this.confirmarDecisoesFerias(recurso, itens, mensagem);
    });
  },
  confirmarDecisoesFerias(recurso, itens, mensagem) {
    const agora = new Date().toISOString();
    const meuRecursoId = this.perfilAtual()?.recursoId || null;
    const aprovadas = [];
    const rejeitadas = [];
    itens.forEach(({ registo, decisao }) => {
      const a = this.state.ausencias.find(x => x.id === registo.id);
      if (!a) return;
      a.estado = decisao === 'aprovar' ? 'aprovada' : 'rejeitada';
      a.decididoPor = meuRecursoId;
      a.decididoEm = agora;
      a.motivoRejeicao = decisao === 'rejeitar' ? mensagem : '';
      (decisao === 'aprovar' ? aprovadas : rejeitadas).push(a);
    });
    this.decisoesFerias.clear();
    this.persist();
    this.renderTabelaAusencias();
    this.renderTabelaTarefas();
    this.renderCapacidade();
    this.renderDashboard();
    this.recarregarSelecaoFerias();
    this.renderCalendarioFerias();
    this.enviarEmailDecisoesFerias(recurso, aprovadas, rejeitadas, mensagem);
    this.toast('Decisões submetidas.');
  },
  // Um único email por submissão de decisões, com todas as aprovações/rejeições juntas — mesmo
  // padrão do enviarEmailSubmissaoFerias, e os mesmos destinatários de sempre (Team Leader/Diretor/
  // RH — ver destinatariosParaRecurso; a própria pessoa não entra na lista, tal como no resto do
  // fluxo de ausências já implementado).
  enviarEmailDecisoesFerias(recurso, aprovadas, rejeitadas, mensagem) {
    const destinatarios = this.destinatariosParaRecurso(recurso.id);
    if (!destinatarios.length) return;
    const ator = this.state.recursos.find(r => r.id === this.perfilAtual()?.recursoId);
    const periodo = (a) => `${a.tipo}: ${DateUtil.formatShort(DateUtil.parseISO(a.dataInicio))} a ${DateUtil.formatShort(DateUtil.parseISO(a.dataFim))}`;
    const linhas = [];
    if (mensagem) linhas.push(mensagem, '');
    linhas.push(`Decisões sobre os pedidos de ausência de ${recurso.nome}:`, '');
    if (aprovadas.length) { linhas.push('Aprovado:'); aprovadas.forEach(a => linhas.push(`  ✓ ${periodo(a)}`)); linhas.push(''); }
    if (rejeitadas.length) { linhas.push('Rejeitado:'); rejeitadas.forEach(a => linhas.push(`  ✗ ${periodo(a)}`)); linhas.push(''); }
    linhas.push(`Decidido por: ${ator ? ator.nome : '—'}`);
    const assunto = `Decisões sobre ausências — ${recurso.nome}`;
    window.open(`mailto:${destinatarios.join(',')}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(linhas.join('\n'))}`, '_blank');
  },

  // ---------- Ausências: Vista de Equipa (calendário mensal, colorido por pessoa) ----------
  // Mesmo padrão visual dos outros calendários de equipa (Alocações/Registo do Dia — .cal-grelha/
  // .cal-dia/.cal-bloco, cor por pessoa via corPessoaCalendario), mas a fonte de dados é
  // state.ausencias (qualquer tipo, não só Férias) em vez de tarefas/registos. Usa os mesmos
  // filtros Direção/Área/Colaborador partilhados com a Lista (fAusDept/fAusEquipa/fAusPessoa).
  navegarMesEquipaAusencias(delta) {
    if (!this.calEquipaAusenciasMes) { const hoje = new Date(); this.calEquipaAusenciasMes = { ano: hoje.getFullYear(), mes: hoje.getMonth() }; }
    let { ano, mes } = this.calEquipaAusenciasMes;
    mes += delta;
    if (mes < 0) { mes = 11; ano--; } else if (mes > 11) { mes = 0; ano++; }
    this.calEquipaAusenciasMes = { ano, mes };
    this.renderCalendarioEquipaAusencias();
    this.centrarHojeCalendario();
  },
  irParaHojeEquipaAusencias() {
    const hoje = new Date();
    this.calEquipaAusenciasMes = { ano: hoje.getFullYear(), mes: hoje.getMonth() };
    this.renderCalendarioEquipaAusencias();
    this.centrarHojeCalendario();
  },
  renderCalendarioEquipaAusencias() {
    const e = this.els;
    if (!e.calendarioEquipaAusencias) return;
    if (!this.calEquipaAusenciasMes) { const hoje = new Date(); this.calEquipaAusenciasMes = { ano: hoje.getFullYear(), mes: hoje.getMonth() }; }

    // Direção → Área → Colaborador — os mesmos <select>s da Lista (ver renderTabelaAusencias);
    // funcionam em qualquer um dos dois modos porque só dependem de escopoAusenciasPermitido() e
    // de filtrosAusencias, nunca do modo ativo.
    const escopo = this.escopoAusenciasPermitido();
    const recursosOrg = this.aplicarFiltroOrg(e.fAusDept, e.fAusEquipa, escopo, this.filtrosAusencias);
    const valorPessoa = this.filtrosAusencias.pessoa;
    const pessoasOrdenadas = [...recursosOrg].sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    e.fAusPessoa.innerHTML = '<option value="">Todos</option>' + pessoasOrdenadas.map(r => `<option value="${r.id}">${escapeHtml(r.nome)}</option>`).join('');
    e.fAusPessoa.value = recursosOrg.some(r => r.id === valorPessoa) ? valorPessoa : '';
    this.filtrosAusencias.pessoa = e.fAusPessoa.value;
    const recursosFinal = this.filtrosAusencias.pessoa ? recursosOrg.filter(r => r.id === this.filtrosAusencias.pessoa) : recursosOrg;
    const idsFinal = new Set(recursosFinal.map(r => r.id));

    const { ano, mes } = this.calEquipaAusenciasMes;
    const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    if (e.equipaAusMesLabel) e.equipaAusMesLabel.textContent = `${NOMES_MES[mes]} ${ano}`;

    const primeiroDiaMes = new Date(ano, mes, 1);
    const ultimoDiaMes = new Date(ano, mes + 1, 0);
    const inicioGrelha = new Date(primeiroDiaMes);
    inicioGrelha.setDate(inicioGrelha.getDate() - inicioGrelha.getDay());
    const fimGrelha = new Date(ultimoDiaMes);
    fimGrelha.setDate(fimGrelha.getDate() + (6 - fimGrelha.getDay()));

    const hojeISO = DateUtil.todayISO();
    const mostrarPessoaNaBarra = !this.filtrosAusencias.pessoa && recursosFinal.length > 1;
    const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    let html = '<div class="cal-cabecalho">' + DIAS_SEMANA.map(d => `<div>${d}</div>`).join('') + '</div><div class="cal-grelha">';
    let cursor = new Date(inicioGrelha);
    while (cursor <= fimGrelha) {
      const iso = DateUtil.toISO(cursor);
      const foraDoMes = cursor.getMonth() !== mes;
      const ausenciasDoDia = this.state.ausencias
        .filter(a => idsFinal.has(a.recursoId) && a.estado !== 'rejeitada' && iso >= a.dataInicio && iso <= a.dataFim)
        .map(a => ({ a, r: this.state.recursos.find(x => x.id === a.recursoId) }))
        .sort((x, y) => (x.r?.nome || '').localeCompare(y.r?.nome || '', 'pt'));
      const blocos = ausenciasDoDia.map(({ a, r }) => {
        const cor = this.corPessoaCalendario(r ? r.nome : a.recursoId);
        const pendente = a.estado === 'pendente';
        const rotuloCompleto = `${r ? r.nome : '—'} — ${a.tipo}${pendente ? ' (pendente de aprovação)' : ''}`;
        const linha1 = mostrarPessoaNaBarra ? `${r ? r.nome : '—'} — ${a.tipo}` : a.tipo;
        return `<div class="cal-bloco" style="height:24px;background:${cor};${pendente ? 'border:2px dashed rgba(0,0,0,.4);' : ''}" title="${escapeAttr(rotuloCompleto)}">
          <span class="cal-bloco-linha1">${escapeHtml(linha1)}${pendente ? ' 🟡' : ''}</span>
        </div>`;
      }).join('');
      html += `<div class="cal-dia${foraDoMes ? ' fora-mes' : ''}${iso === hojeISO ? ' hoje' : ''}">
        <div class="cal-dia-cabecalho"><span class="cal-dia-numero">${cursor.getDate()}</span></div>
        <div class="cal-dia-blocos">${blocos}</div>
      </div>`;
      cursor = DateUtil.addDays(cursor, 1);
    }
    html += '</div>';
    e.calendarioEquipaAusencias.innerHTML = html;
  },

  // ---------- Tab: Equipa — Alocações ----------
  // Mesma vista mensal tipo Outlook do Calendário de Registo de Horas, mas com dados PLANEADOS
  // (tarefas do Gantt com recurso atribuído), não horas efetivamente lançadas — reaproveita as
  // funções de repartição diária já existentes em Capacidade (horasTarefaNoDia), em vez de
  // reimplementar o cálculo. Permissão igual à do Registo de Horas: Admin vê toda a gente; Gestor
  // só vê pessoas que já têm alguma tarefa nos projetos que gere (recursosPermitidosRegisto()).
  // Mostra sempre o quadro completo da pessoa (todos os projetos em que trabalha, não só os do
  // Gestor que está a ver) — é a mesma vista que a Capacidade já mostra ao Administrador, agora
  // também acessível ao Gestor para as pessoas dos seus próprios projetos.
  projetosAlocacaoPermitidos() {
    const todos = Object.values(this.state.projetos);
    return this.souAdmin() ? todos : todos.filter(p => this.souGestorDe(p.id));
  },
  navegarMesAlocacoes(delta) {
    if (!this.alocMesAtual) { const hoje = new Date(); this.alocMesAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() }; }
    let { ano, mes } = this.alocMesAtual;
    mes += delta;
    if (mes < 0) { mes = 11; ano--; } else if (mes > 11) { mes = 0; ano++; }
    this.alocMesAtual = { ano, mes };
    this.renderCalendarioAlocacoes();
    this.centrarHojeCalendario();
  },
  irParaHojeAlocacoes() {
    const hoje = new Date();
    this.alocMesAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() };
    this.renderCalendarioAlocacoes();
    this.centrarHojeCalendario();
  },
  aplicarFiltrosAlocacoes() {
    const e = this.els;
    this.filtrosAlocacoes = this.reagirMudancaFiltroOrg(this.filtrosAlocacoes,
      { dept: e.fAlocDept.value, equipa: e.fAlocEquipa.value, pessoa: e.fAlocPessoa.value, projeto: e.fAlocProjeto.value, cliente: e.fAlocCliente.value });
    this.renderCalendarioAlocacoes();
  },
  renderCalendarioAlocacoes() {
    const e = this.els;
    if (!e.calendarioAlocacoes) return;
    this.renderLegendaOcupacao('legendaOcupacao');
    if (!this.souGestorDeAlgumProjeto() && !this.souLiderDeAlgumaEquipa()) return; // sem acesso (separador nem devia estar visível)
    // Ver a nota em renderTabelaTarefas — garante que este render nunca reaproveita um cache do
    // motor de capacidade calculado antes da última alteração a ausências/feriados/tarefas.
    Capacidade.limparCaches();
    this.limparCacheDiasUteisEntre();
    if (!this.alocMesAtual) { const hoje = new Date(); this.alocMesAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() }; }

    const recursosPermitidos = this.recursosAtivos(this.recursosPermitidosRegisto());
    const projetosPermitidos = this.projetosAlocacaoPermitidos();

    // Departamento → Equipa → Pessoa (pessoas agrupadas por departamento no próprio select).
    const recursosOrg = this.aplicarFiltroOrg(e.fAlocDept, e.fAlocEquipa, recursosPermitidos, this.filtrosAlocacoes);
    if (e.fAlocPessoa) {
      const valorPessoa = this.filtrosAlocacoes.pessoa;
      e.fAlocPessoa.innerHTML = '<option value="">Todas</option>' + this.opcoesPessoasPorDepartamento(recursosOrg, r => r.id);
      e.fAlocPessoa.value = recursosOrg.some(r => r.id === valorPessoa) ? valorPessoa : '';
    }
    if (e.fAlocProjeto) {
      const valorProjeto = this.filtrosAlocacoes.projeto;
      e.fAlocProjeto.innerHTML = '<option value="">Todos</option>' + projetosPermitidos.slice().sort((a, b) => this.compararProjetos(a, b)).map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(this.rotuloProjetoCompleto(p))}</option>`).join('');
      e.fAlocProjeto.value = projetosPermitidos.some(p => p.id === valorProjeto) ? valorProjeto : '';
    }
    if (e.fAlocCliente) {
      const clientes = [...new Set(projetosPermitidos.map(p => p.cliente).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt'));
      const valorCliente = this.filtrosAlocacoes.cliente;
      e.fAlocCliente.innerHTML = '<option value="">Todos</option>' + clientes.map(c => `<option value="${escapeAttr(c)}">${escapeHtml(c)}</option>`).join('');
      e.fAlocCliente.value = clientes.includes(valorCliente) ? valorCliente : '';
    }
    this.filtrosAlocacoes = {
      dept: e.fAlocDept ? e.fAlocDept.value : '',
      equipa: e.fAlocEquipa ? e.fAlocEquipa.value : '',
      pessoa: e.fAlocPessoa ? e.fAlocPessoa.value : '',
      projeto: e.fAlocProjeto ? e.fAlocProjeto.value : '',
      cliente: e.fAlocCliente ? e.fAlocCliente.value : ''
    };
    const f = this.filtrosAlocacoes;
    const recursosAtivos = f.pessoa ? recursosOrg.filter(r => r.id === f.pessoa) : recursosOrg;

    const { ano, mes } = this.alocMesAtual;
    const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    if (e.alocMesLabel) e.alocMesLabel.textContent = `${NOMES_MES[mes]} ${ano}`;

    const primeiroDiaMes = new Date(ano, mes, 1);
    const ultimoDiaMes = new Date(ano, mes + 1, 0);
    const inicioGrelha = new Date(primeiroDiaMes);
    inicioGrelha.setDate(inicioGrelha.getDate() - inicioGrelha.getDay());
    const fimGrelha = new Date(ultimoDiaMes);
    fimGrelha.setDate(fimGrelha.getDate() + (6 - fimGrelha.getDay()));

    const hojeISO = DateUtil.todayISO();
    const mostrarPessoaNaBarra = !f.pessoa && recursosAtivos.length > 1;
    // Calculado uma vez para o mês inteiro (não uma vez por dia) — ver nota grande em
    // Capacidade.intervalosCriticos; só interessa quando há uma Pessoa escolhida (é o que ativa o
    // semáforo de ocupação por dia, mais abaixo).
    const intervalosCriticosPessoa = f.pessoa ? Capacidade.intervalosCriticos({ id: f.pessoa }) : [];
    const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    let html = '<div class="cal-cabecalho">' + DIAS_SEMANA.map(d => `<div>${d}</div>`).join('') + '</div><div class="cal-grelha">';
    let cursor = new Date(inicioGrelha);
    while (cursor <= fimGrelha) {
      const iso = DateUtil.toISO(cursor);
      const foraDoMes = cursor.getMonth() !== mes;
      const itens = [];
      recursosAtivos.forEach(r => {
        Capacidade.tarefasAtivasNoDia(cursor, r.id).forEach(({ projeto, tarefa }) => {
          if (f.projeto && projeto.id !== f.projeto) return;
          if (f.cliente && projeto.cliente !== f.cliente) return;
          const horas = Capacidade.horasTarefaNoDia(projeto, tarefa, r.id, cursor);
          if (horas <= 0) return;
          itens.push({ pessoa: r.nome, dept: this.orgDoRecurso(r).deptNome, projetoId: projeto.id, projetoNome: projeto.nome, cliente: projeto.cliente || '', tarefaNome: tarefa.nome, horas });
        });
      });
      itens.sort((a, b) => a.dept.localeCompare(b.dept, 'pt') || a.pessoa.localeCompare(b.pessoa, 'pt') || a.projetoNome.localeCompare(b.projetoNome, 'pt'));
      const totalHoras = itens.reduce((s, x) => s + x.horas, 0);
      // Cor sempre por PROJETO (não por pessoa): mantém-se útil mesmo com uma só pessoa
      // selecionada no filtro, caso em que uma cor por pessoa seria sempre a mesma para tudo.
      // Cada bloco é um link para o Gantt desse projeto (data-projeto-id, ligado depois de montar
      // o HTML — ver o forEach de ".cal-bloco-link" mais abaixo).
      const blocos = itens.map(it => {
        const altura = Math.max(20, Math.min(it.horas * 12, 96));
        const cor = this.corPessoaCalendario(it.projetoNome);
        const nomeComCliente = `${it.projetoNome}${it.cliente ? ' (' + it.cliente + ')' : ''}`;
        const linha1 = mostrarPessoaNaBarra ? `${it.pessoa} — ${nomeComCliente}` : nomeComCliente;
        // Só é link se eu próprio tiver acesso ao Gantt desse projeto — um Gestor pode ver aqui um
        // projeto de outra pessoa partilhada que ele não gere nem consulta (vê o quadro completo
        // da pessoa, ver nota acima); clicar nesse caso levaria a um Gantt sem esse projeto na
        // lista, um beco sem saída confuso, por isso fica só informativo (sem link).
        const podeAbrir = this.estouEnvolvidoEm(it.projetoId);
        const titulo = `${escapeAttr(it.pessoa)} · ${escapeAttr(nomeComCliente)} · ${escapeAttr(it.tarefaNome)} · ${it.horas.toFixed(1)}h/dia útil${podeAbrir ? ' — clica para abrir no Gantt' : ''}`;
        return `<div class="cal-bloco${podeAbrir ? ' cal-bloco-link' : ''}" ${podeAbrir ? `data-projeto-id="${escapeAttr(it.projetoId)}"` : ''} style="height:${altura}px;background:${cor};" title="${titulo}">
          <span class="cal-bloco-linha1">${escapeHtml(linha1)}</span>
          <span class="cal-bloco-linha2">${escapeHtml(it.tarefaNome)} · ${it.horas.toFixed(1)}h</span>
        </div>`;
      }).join('');
      // Semáforo de ocupação no fundo da célula — só faz sentido com uma pessoa escolhida no
      // filtro (com "Todas" a célula mistura gente diferente, uma única cor de fundo enganava).
      const classeOcupacao = f.pessoa ? ` ocupacao-${Capacidade.classeDia(cursor, f.pessoa, intervalosCriticosPessoa)}` : '';
      html += `<div class="cal-dia${classeOcupacao}${foraDoMes ? ' fora-mes' : ''}${iso === hojeISO ? ' hoje' : ''}">
        <div class="cal-dia-cabecalho"><span class="cal-dia-numero">${cursor.getDate()}</span>${totalHoras ? `<span class="cal-dia-total">${totalHoras.toFixed(1)}h</span>` : ''}</div>
        <div class="cal-dia-blocos">${blocos}</div>
      </div>`;
      cursor = DateUtil.addDays(cursor, 1);
    }
    html += '</div>';
    e.calendarioAlocacoes.innerHTML = html;
    e.calendarioAlocacoes.querySelectorAll('.cal-bloco-link').forEach(el => {
      el.addEventListener('click', () => this.abrirProjetoNoGantt(el.dataset.projetoId));
    });
  },

  // ---------- Tab: Capacidade ----------
  // Avança/recua um mês o "A partir de" da Capacidade — mantém o mesmo horizonte, só desloca o
  // início da janela (incluindo para trás, para ver meses já passados).
  navegarAnoCap(delta) {
    const e = this.els;
    e.selAnoCap.value = String((parseInt(e.selAnoCap.value, 10) || new Date().getFullYear()) + delta);
    this.renderCapacidade();
  },
  navegarMesCap(delta) {
    const e = this.els;
    const atual = e.selMesInicioCap.value || DateUtil.todayISO().slice(0, 7);
    const [ano, mes] = atual.split('-').map(Number);
    const d = new Date(ano, mes - 1 + delta, 1);
    e.selMesInicioCap.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    this.renderCapacidade();
  },
  // Legenda dinâmica de ocupação/alocação — usada tanto na Capacidade como nas Alocações, sempre
  // com os mesmos limiares configuráveis (Configurações → Definições) e as mesmas cores; nunca
  // hardcoded, para nunca poder ficar dessincronizada dos valores reais (ver Capacidade.classeResumo).
  renderLegendaOcupacao(elId) {
    const el = document.getElementById(elId);
    if (!el) return;
    const lim = Capacidade.limiaresOcupacao();
    const baixo = Math.round(lim.baixo * 100), alto = Math.round(lim.alto * 100), critico = Math.round(lim.critico * 100);
    el.innerHTML = `
      <span><span class="legend-swatch" style="background:#f3e3b6;"></span> Subutilizado (&lt;${baixo}%)</span>
      <span><span class="legend-swatch" style="background:#cde4d8;"></span> Confortável (${baixo}–${alto}%)</span>
      <span><span class="legend-swatch" style="background:#f6ddc4;"></span> Perto do limite (${alto}–${critico}%)</span>
      <span><span class="legend-swatch" style="background:#f1cfc9;"></span> Sobre-alocado (&gt;${critico}%)</span>
      <span><span class="legend-swatch" style="background:#f4f5f7;"></span> Sem capacidade/alocação</span>`;
  },
  renderCapacidade() {
    const e = this.els;
    if (!e.gridCapacidade) return;
    this.renderLegendaOcupacao('legendaCapacidade');
    // Ver a nota em renderTabelaTarefas — garante que este render nunca reaproveita um cache do
    // motor de capacidade calculado antes da última alteração a ausências/feriados/tarefas.
    Capacidade.limparCaches();
    this.limparCacheDiasUteisEntre();
    // Horizonte: N meses a partir de um mês, ou um ANO CIVIL inteiro (jan–dez) à escolha — para ver, por exemplo, todo o 2027.
    const modoAno = e.selHorizonteCap.value === 'ano';
    if (e.lblMesInicioCap) e.lblMesInicioCap.style.display = modoAno ? 'none' : '';
    if (e.lblAnoCap) e.lblAnoCap.style.display = modoAno ? '' : 'none';
    let nMeses, meses;
    if (modoAno) {
      if (!e.selAnoCap.value) e.selAnoCap.value = String(new Date().getFullYear());
      nMeses = 12;
      meses = Capacidade.horizonteMeses(12, { ano: parseInt(e.selAnoCap.value, 10) || new Date().getFullYear(), mes: 0 });
    } else {
      nMeses = parseInt(e.selHorizonteCap.value, 10) || 6;
      // "A partir de" (input type=month) — por omissão o mês atual (mantém o comportamento de
      // sempre mostrar os 6 meses seguintes), mas dá para recuar e ver meses passados.
      if (!e.selMesInicioCap.value) {
        const hoje = new Date();
        e.selMesInicioCap.value = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
      }
      const [anoIni, mesIni] = e.selMesInicioCap.value.split('-').map(Number);
      meses = Capacidade.horizonteMeses(nMeses, { ano: anoIni, mes: mesIni - 1 });
    }

    e.heatmapCapHead.innerHTML = '<th>Consultor</th>' + meses.map(m => `<th>${escapeHtml(m.label)}</th>`).join('');
    e.heatmapCapBody.innerHTML = '';
    e.gridCapacidade.innerHTML = '';
    if (e.infoCapProjecao) e.infoCapProjecao.hidden = true; // volta a mostrar-se só se a linha das oportunidades for desenhada

    this.tipoCap = e.selTipoCap.value || 'total';
    this.vistaCap = e.selVistaCap.value || 'pct';
    this._dadosCap = null;
    // Um Gestor (não-admin) só vê aqui a sua própria equipa de gestão — o mesmo âmbito já usado
    // pelos cartões de equipa do Dashboard (ver recursosDaMinhaEquipaGestao). O filtro de equipas
    // aplica-se por cima disto, nunca alarga o que já está limitado aqui.
    const recursosBase = this.recursosAtivos(this.recursosDaMinhaEquipaGestao());
    const recursosFiltrados = this.filtroEquipasCap.size
      ? recursosBase.filter(r => this.filtroEquipasCap.has(String(r.equipaId || '')))
      : recursosBase;
    // Horas só dos projetos de um tipo (Serviços / I&D)? Então a % é a fatia da capacidade ocupada por esse tipo —
    // não se avalia como sobre/subutilização (isso só faz sentido para a totalidade), por isso as células ficam neutras.
    const filtroProjeto = Capacidade.filtroTipoProjeto(this.tipoCap);
    const parcial = !!filtroProjeto;
    const classe = (res) => parcial ? (res.alocado > 0 ? 'neutro' : 'vazio') : Capacidade.classeResumo(res);
    const fmtH = (h) => Math.round(h).toLocaleString('pt-PT') + 'h';
    const fmtPct = (res) => isFinite(res.pct) ? Math.round(res.pct * 100) + '%' : '⚠';
    const textoCelula = (res) => {
      if (!(res.capacidade > 0 || res.alocado > 0)) return '—';
      if (this.vistaCap === 'horas') return fmtH(res.alocado);
      if (this.vistaCap === 'ambos') return fmtH(res.alocado) + ' · ' + fmtPct(res);
      return fmtPct(res);
    };
    if (parcial) {
      const leg = document.getElementById('legendaCapacidade');
      if (leg) leg.innerHTML = '<span><span class="legend-swatch" style="background:#d6e6f4;"></span> Fatia da capacidade ocupada por este tipo de projetos</span><span><span class="legend-swatch" style="background:#f4f5f7;"></span> Sem horas deste tipo</span>';
    }
    const infoParcial = document.getElementById('infoCapParcial');
    if (infoParcial) {
      if (parcial) {
        const semTipo = Object.values(this.state.projetos).filter(p => p.ativo !== false && !p.tipoProjeto).length;
        infoParcial.hidden = false;
        infoParcial.textContent = `Só conta as horas dos projetos de ${{ servicos: 'Serviços', id: 'I&D', 'servicos+id': 'Serviços e I&D' }[this.tipoCap]}; a capacidade é sempre a total de cada consultor.`
          + (semTipo ? ` ${semTipo} projeto(s) ativo(s) ainda sem tipo só entram na Totalidade (define-o em Projeto → Tipo).` : '');
      } else infoParcial.hidden = true;
    }
    const totaisMes = meses.map(() => ({ alocado: 0, capacidade: 0 }));
    const linhasCap = [];

    if (this.state.recursos.length === 0) {
      e.gridCapacidade.innerHTML = '<p style="color:var(--cinza-500)">Sem consultores definidos. Adiciona no separador "Pessoas".</p>';
      return;
    }
    if (recursosFiltrados.length === 0) {
      e.gridCapacidade.innerHTML = '<p style="color:var(--cinza-500)">Nenhum consultor nesta equipa.</p>';
      return;
    }

    recursosFiltrados.forEach(r => {
      // Calculado uma vez por recurso (não uma vez por mês) — é o mesmo conjunto de conflitos
      // reais em todo o horizonte, ver nota grande em Capacidade.intervalosCriticos.
      const intervalosCriticos = Capacidade.intervalosCriticos(r);
      const resumos = meses.map(m => Object.assign({ label: m.label }, Capacidade.resumoMes(r, m.ano, m.mes, intervalosCriticos, filtroProjeto)));
      resumos.forEach((res, i) => { totaisMes[i].alocado += res.alocado; totaisMes[i].capacidade += res.capacidade; });
      linhasCap.push({ recurso: r, nome: r.nome, equipa: (this.state.equipas.find(eq => eq.id === r.equipaId) || {}).nome || '', resumos });

      const tr = document.createElement('tr');
      tr.dataset.recursoId = r.id; // usado por App.irParaCapacidadeDoRecurso (vindo do Dashboard) para realçar a linha
      const celulas = resumos.map(res => {
        const cls = classe(res);
        const texto = textoCelula(res);
        let dica = '';
        if (res.diasSobreAlocado > 0) dica += ` — ⚠ sobre-alocado(a) em ${this.formatarIntervalosConflito(res.intervalosSobreAlocados)}`;
        if (res.diasConflitoDisponibilidade > 0) dica += ` — ⚠ conflito com ausência/feriado em ${this.formatarDatasConflito(res.datasConflitoDisponibilidade)}`;
        return `<td class="occ-${cls}" title="${res.alocado.toFixed(0)}h alocadas / ${res.capacidade.toFixed(0)}h capacidade (${fmtPct(res)})${dica}">${texto}</td>`;
      }).join('');
      tr.innerHTML = `<th>${escapeHtml(r.nome)}</th>${celulas}`;
      e.heatmapCapBody.appendChild(tr);

      // O cartão mostra o MÊS ATUAL quando ele está dentro do horizonte (mesmo que "A partir de" ainda esteja num mês passado); senão, o primeiro mês da janela.
      const mesAtual = resumos[Math.max(0, meses.findIndex(m => m.ano === new Date().getFullYear() && m.mes === new Date().getMonth()))];
      const equipa = this.state.equipas.find(eq => eq.id === r.equipaId);
      // Previsão de faturação (preço de venda × horas) fica reservada ao Administrador e ao Diretor
      // do departamento DESTA pessoa — um Gestor de Projeto ou Team Leader normal já vê aqui a
      // ocupação e os conflitos, mas não os valores monetários, tal como o botão "Ver todas as
      // tarefas" (permite editar horas alocadas em QUALQUER projeto dessa pessoa, incluindo
      // projetos que o Gestor não gere — ver abrirModalAlocacoesRecurso).
      const admin = this.souAdmin();
      const vejoValoresDesteRecurso = admin || this.souDiretorDe(equipa ? equipa.departamentoId : null);
      const revenueTotal = vejoValoresDesteRecurso ? resumos.reduce((s, res) => s + res.alocado, 0) * (r.precoVenda || 0) : 0;
      const projetos = Capacidade.projetosDoRecurso(r.id).filter(pr => !filtroProjeto || filtroProjeto(pr.projeto));
      const datasConflito = resumos.reduce((acc, res) => acc.concat(res.datasConflitoDisponibilidade), []);
      const clsMesAtual = classe(mesAtual);
      const card = document.createElement('div');
      card.className = 'card-capacidade';
      card.innerHTML = `
        <div class="cap-head">
          <div><b>${escapeHtml(r.nome)}</b><div class="cap-papel">${escapeHtml(r.papel || '')}${equipa ? ' · ' + escapeHtml(equipa.nome) : ''}</div></div>
          <div class="cap-pct cap-${clsMesAtual}">${this.vistaCap === 'horas' ? ((mesAtual.capacidade > 0 || mesAtual.alocado > 0) ? fmtH(mesAtual.alocado) : '—') : ((mesAtual.capacidade > 0 || mesAtual.alocado > 0) ? fmtPct(mesAtual) : '—')}</div>
        </div>
        <div class="cap-bar"><div class="cap-bar-fill cap-${clsMesAtual}" style="width:${Math.min(isFinite(mesAtual.pct) ? mesAtual.pct * 100 : 100, 100)}%"></div></div>
        <div class="cap-meta">${escapeHtml(mesAtual.label)}: ${mesAtual.alocado.toFixed(0)}h alocadas / ${mesAtual.capacidade.toFixed(0)}h disponíveis</div>
        <div class="cap-meses">
          ${resumos.map(res => `<div class="cap-mes-barra" title="${escapeHtml(res.label)}: ${isFinite(res.pct) ? Math.round(res.pct * 100) : 0}%"><div class="cap-mes-fill cap-${classe(res)}" style="height:${Math.max(Math.min(res.pct * 100, 100), res.alocado > 0 ? 6 : 0)}%"></div></div>`).join('')}
        </div>
        ${vejoValoresDesteRecurso ? `<div class="cap-revenue">Revenue previsto (${nMeses}m): <b>${revenueTotal.toLocaleString('pt-PT', { maximumFractionDigits: 0 })} €</b></div>` : ''}
        ${intervalosCriticos.length ? `<div class="cap-alerta">⚠ Sobre-alocado em: ${this.formatarIntervalosConflito(intervalosCriticos, 10)}</div>` : ''}
        ${datasConflito.length ? `<div class="cap-alerta cap-alerta-conflito">⚠ Conflito com ausência/feriado em: ${this.formatarDatasConflito(datasConflito, 10)}</div>` : ''}
        <div class="cap-projetos">
          ${projetos.length ? projetos.map(pr => `<div class="cap-projeto-linha">${escapeHtml(pr.projeto.nome)}<span class="cap-projeto-datas">${DateUtil.formatShort(DateUtil.parseISO(pr.inicio))} – ${DateUtil.formatShort(DateUtil.parseISO(pr.fim))}</span></div>`).join('') : '<span style="color:var(--cinza-500)">Sem alocações.</span>'}
        </div>
        ${vejoValoresDesteRecurso ? '<button class="btn btn-sm" style="margin-top:8px;width:100%;" data-acao="ver-tarefas">📋 Ver todas as tarefas</button>' : ''}`;
      if (vejoValoresDesteRecurso) card.querySelector('[data-acao="ver-tarefas"]').addEventListener('click', () => this.comSinalDeProcessamento('A calcular alocações e conflitos…', () => this.abrirModalAlocacoesRecurso(r.id)));
      e.gridCapacidade.appendChild(card);
    });
    // Linha de totais das equipas/consultores que estão no ecrã.
    const totaisRes = totaisMes.map(t => Object.assign({}, t, { pct: t.capacidade > 0 ? t.alocado / t.capacidade : (t.alocado > 0 ? Infinity : 0) }));
    const trTotal = document.createElement('tr');
    trTotal.className = 'cap-total';
    trTotal.innerHTML = `<th>Total (${recursosFiltrados.length})</th>` + totaisRes.map(res =>
      `<td class="occ-total" title="${res.alocado.toFixed(0)}h alocadas / ${res.capacidade.toFixed(0)}h capacidade (${fmtPct(res)})">${textoCelula(res)}</td>`).join('');
    e.heatmapCapBody.appendChild(trTotal);
    // Capacidade total da equipa por mês, sempre em horas (as células do Total mostram o que está alocado; aqui vê-se o que a equipa pode dar).
    const trCapacidade = document.createElement('tr');
    trCapacidade.className = 'cap-capacidade';
    trCapacidade.innerHTML = '<th title="Capacidade total da equipa em cada mês: soma, por consultor, dos dias úteis × 8h, a descontar feriados, ausências e horas registadas fora de projetos.">Capacidade da equipa</th>' + totaisRes.map((res, i) =>
      `<td class="occ-capacidade" title="${escapeAttr(`${meses[i].label}: ${res.capacidade.toFixed(0)}h de capacidade (${recursosFiltrados.length} consultor${recursosFiltrados.length === 1 ? '' : 'es'})`)}">${fmtH(res.capacidade)}</td>`).join('');
    e.heatmapCapBody.appendChild(trCapacidade);
    this.renderProjecaoComercialCap({ meses, totaisRes, recursosFiltrados, recursosBase, parcial, textoCelula });
    this._dadosCap = { meses, linhas: linhasCap, totais: totaisRes, tipo: this.tipoCap, equipasIds: Array.from(this.filtroEquipasCap), projecao: this._projecaoCap };
  },
  // Linhas de projeção da Capacidade (todas "projeção, sujeita a erros", só para filtros que incluam Serviços):
  //  - "Oportunidades de Serviços (projeção)": as horas que as oportunidades de Serviços ainda sem projeto vão pedir, ponderadas pela
  //    probabilidade de sucesso, só da(s) equipa(s) do filtro (campo "área responsável" da oportunidade). Só para quem vê o Comercial;
  //  - "Folga de Serviços adjudicados (projeção)": a folga entre as horas vendidas e a reprevisão dos projetos de Serviços da(s)
  //    equipa(s) do filtro, repartida pelo que falta de cada projeto e somada em bolo;
  //  - "Total + projeção": o já alocado mais as duas linhas acima.
  // As contas estão em js/capacidade-comercial.js (testadas).
  renderProjecaoComercialCap({ meses, totaisRes, recursosFiltrados, recursosBase, parcial, textoCelula }) {
    const e = this.els, info = e.infoCapProjecao;
    const esconder = () => { if (info) info.hidden = true; };
    this._projecaoCap = null;   // horas projetadas por mês, para o Excel (ver exportarCapacidadeExcel)
    if (this.tipoCap === 'id') return esconder();
    const AVISO = 'Projeção, sujeita a erros.';
    const mesesISO = meses.map(m => `${m.ano}-${String(m.mes + 1).padStart(2, '0')}`);
    // Sem filtro de equipas: o Administrador vê tudo; os restantes, as equipas que têm no ecrã.
    const todas = !this.filtroEquipasCap.size && this.souAdmin();
    const equipasIds = this.filtroEquipasCap.size ? new Set(this.filtroEquipasCap) : new Set(recursosBase.map(r => String(r.equipaId || '')).filter(Boolean));
    const euros = (v) => Math.round(v).toLocaleString('pt-PT') + ' €';
    const horasFmt = (h) => Math.round(h).toLocaleString('pt-PT') + 'h';
    const partes = [`<b>⚠ ${AVISO}</b>`];
    const trs = [];
    const criarLinha = (cls, rotulo, titulo, celulas) => {
      const tr = document.createElement('tr');
      tr.className = cls;
      tr.innerHTML = `<th title="${escapeAttr(titulo)}">${escapeHtml(rotulo)}</th>${celulas.join('')}`;
      trs.push(tr);
    };
    const celulaProj = (h, i, m, oQue) => {
      const cap = totaisRes[i].capacidade;
      const res = { alocado: h, capacidade: cap, pct: cap > 0 ? h / cap : (h > 0 ? Infinity : 0) };
      return `<td class="occ-projecao" title="${escapeAttr(`${Math.round(h)}h projetadas — ${oQue} — para ${m.label}. ${AVISO}`)}">${textoCelula(res)}</td>`;
    };

    // ---- 1) Oportunidades de Serviços (precisa do Comercial) ----
    let horasOp = null;
    if (Crm.podeVer()) {
      if (!Crm.carregado) {
        // As oportunidades vivem no módulo Comercial: carrega-se à parte, uma vez, e a Capacidade volta a desenhar-se.
        if (!Crm.erroCarga && !this._aCarregarCapCrm) {
          this._aCarregarCapCrm = true;
          Crm.carregar().catch(() => {}).finally(() => { this._aCarregarCapCrm = false; if (this.abaAtiva === 'capacidade') this.renderCapacidade(); });
        }
      } else {
        const vh = CapacidadeComercial.valorHoraMedio(recursosFiltrados);
        const mostraValor = this.souAdmin();   // o preço/hora é dado sensível: só o Administrador o vê
        if (!(vh.valor > 0)) {
          partes.push('Projeção das oportunidades indisponível: os consultores no ecrã não têm preço de venda por hora definido (define-o em Pessoas), e é com ele que se converte o valor das oportunidades em horas.');
        } else {
          const proj = CapacidadeComercial.projetar(Crm.d.oportunidades, {
            incluir: op => PrevisaoLogica.tipoDeProjeto({ tipoCrmNome: (Crm.idx.tipo.get(op.tipo_id) || {}).nome }).codigo === 'servicos',
            categoriaDe: op => CrmLogica.categoriaDe(op, Crm.idx.etapa),
            probabilidade: op => CrmLogica.probabilidadeDe(op, Crm.idx.etapa) / 100,
            // Mesmo valor do mapa de Previsão: o da proposta vigente (reflexo dos orçamentos) se existir, senão o valor estimado.
            valorDe: op => { const v = CrmLogica.propostaVigente(Crm.d.propostas, op.id); const vp = v ? Crm.valorProposta(v) : 0; return vp > 0 ? vp : (Number(op.valor_estimado) || 0); },
            defeitosDoTipo: id => Crm.defeitosDoTipo(id),
            temProjeto: op => !!(op.projeto_id && this.state.projetos[op.projeto_id]),
            equipasIds: todas ? null : equipasIds, valorHora: vh.valor, meses: mesesISO, hojeISO: DateUtil.todayISO()
          });
          horasOp = mesesISO.map(m => proj.porMes[m] || 0);
          criarLinha('cap-projecao', 'Oportunidades de Serviços (projeção)', 'Horas das oportunidades de Serviços ainda sem projeto, ponderadas pela probabilidade de sucesso. ' + AVISO,
            meses.map((m, i) => celulaProj(horasOp[i], i, m, 'oportunidades de Serviços ponderadas pela probabilidade')));
          partes.push(`A linha «Oportunidades de Serviços» soma as horas das oportunidades comerciais de Serviços que ainda não são projetos: valor da oportunidade ÷ valor/hora médio${mostraValor ? ` (${euros(vh.valor)}/h, média do preço de venda de ${vh.n} consultor${vh.n === 1 ? '' : 'es'} no ecrã)` : ' dos consultores no ecrã'} × probabilidade de sucesso (as ganhas sem projeto contam a 100%), repartidas em partes iguais pela duração prevista de cada uma. Entram ${proj.linhas.length} oportunidade${proj.linhas.length === 1 ? '' : 's'} ${todas ? 'de todas as áreas' : 'da(s) área(s) escolhida(s)'}, num total de ${horasFmt(proj.total)} ponderadas${proj.foraDoHorizonte > 0.5 ? ` (${horasFmt(proj.foraDoHorizonte)} caem fora destes meses)` : ''}.`
            + (proj.semArea ? ` ${proj.semArea} oportunidade${proj.semArea === 1 ? ' sem área responsável não entra' : 's sem área responsável não entram'} (define a área na oportunidade).` : '')
            + (proj.semValor ? ` ${proj.semValor} oportunidade${proj.semValor === 1 ? ' sem valor não entra' : 's sem valor não entram'}.` : ''));
        }
      }
    }

    // ---- 2) Folga dos projetos de Serviços adjudicados (só precisa dos projetos) ----
    let horasFolga = null;
    const folga = this.comCacheHorasReais(() => {
      const projetos = Object.values(this.state.projetos).map(p => {
        const vivo = p.ativo !== false && p.estado !== 'Concluído' && p.estado !== 'Cancelado' && Number(p.horasVendidas) > 0;
        const ultimaTarefa = (p.tarefas || []).reduce((max, t) => (t.fim > max ? t.fim : max), '');
        return { id: p.id, nome: this.rotuloProjetoCompleto(p), tipoCodigo: Previsao.tipoDoProjeto(p).codigo, ativo: p.ativo !== false, estado: p.estado,
          horasVendidas: Number(p.horasVendidas) || 0, equipaId: p.equipaId || '', eac: vivo ? this.reprevisaoEAC(p) : 0, fim: p.dataFim || ultimaTarefa };
      });
      return CapacidadeComercial.folgaProjetos(projetos, { equipasIds: todas ? null : equipasIds, meses: mesesISO, hojeISO: DateUtil.todayISO() });
    });
    if (folga.linhas.length) {
      horasFolga = mesesISO.map(m => folga.porMes[m] || 0);
      const detalhe = folga.linhas.slice().sort((a, b) => b.folga - a.folga).slice(0, 8).map(l => `${l.projeto.nome}: ${horasFmt(l.folga)}`).join(' · ');
      criarLinha('cap-projecao', 'Folga de Serviços adjudicados (projeção)',
        `Folga entre as horas vendidas e a reprevisão dos projetos de Serviços (${folga.linhas.length}), repartida pelo que falta de cada projeto e atribuída à equipa do projeto. ${AVISO} Maiores folgas — ${detalhe}`,
        meses.map((m, i) => celulaProj(horasFolga[i], i, m, 'folga dos projetos de Serviços adjudicados')));
      partes.push(`A linha «Folga de Serviços adjudicados» junta, para os projetos de Serviços adjudicados ${todas ? 'de todas as equipas' : 'da(s) equipa(s) escolhida(s)'}, a folga entre as horas vendidas e a reprevisão (já gasto mais o que ainda está planeado), repartida pelos dias úteis que faltam até ao fim de cada projeto e atribuída à equipa do projeto, sem saber se vai ser usada nem por quem. Entram ${folga.linhas.length} projeto${folga.linhas.length === 1 ? '' : 's'}, num total de ${horasFmt(folga.total)}${folga.foraDoHorizonte > 0.5 ? ` (${horasFmt(folga.foraDoHorizonte)} caem fora destes meses)` : ''}.`
        + (folga.semEquipa ? ` ${folga.semEquipa} projeto${folga.semEquipa === 1 ? ' sem equipa definida não entra' : 's sem equipa definida não entram'} (define a equipa no projeto).` : '')
        + (folga.semTipo ? ` ${folga.semTipo} projeto${folga.semTipo === 1 ? ' sem tipo definido não entra' : 's sem tipo definido não entram'} (define-o em Projeto → Tipo).` : ''));
    }

    // ---- 3) Total + projeção ----
    this._projecaoCap = (horasOp || horasFolga) ? { op: horasOp, folga: horasFolga } : null;
    if (!horasOp && !horasFolga) {
      trs.forEach(tr => e.heatmapCapBody.appendChild(tr));
      if (partes.length > 1) { info.hidden = false; info.innerHTML = partes.join(' '); } else esconder();
      return;
    }
    const fmtPct = (res) => isFinite(res.pct) ? Math.round(res.pct * 100) + '%' : '⚠';
    const celulasSoma = meses.map((m, i) => {
      const cap = totaisRes[i].capacidade, alocado = totaisRes[i].alocado, op = horasOp ? horasOp[i] : 0, fo = horasFolga ? horasFolga[i] : 0;
      const resSoma = { alocado: alocado + op + fo, capacidade: cap, pct: cap > 0 ? (alocado + op + fo) / cap : (alocado + op + fo > 0 ? Infinity : 0) };
      // Cor pelos mesmos limiares das células reais, exceto quando o ecrã só conta um tipo de projetos.
      const cls = parcial ? '' : ' occ-' + Capacidade.classeResumo(Object.assign({}, resSoma, { diasSobreAlocado: 0, diasConflitoDisponibilidade: 0 }));
      const conta = [`${Math.round(alocado)}h alocadas`, horasOp ? `${Math.round(op)}h de oportunidades` : '', horasFolga ? `${Math.round(fo)}h de folga` : ''].filter(Boolean).join(' + ');
      return `<td class="occ-total occ-soma${cls}" title="${escapeAttr(`${conta} = ${Math.round(resSoma.alocado)}h / ${Math.round(cap)}h de capacidade (${fmtPct(resSoma)}). Inclui projeções, sujeitas a erros.`)}">${textoCelula(resSoma)}</td>`;
    });
    criarLinha('cap-total cap-total-proj', 'Total + projeção', `Horas alocadas (reais) mais ${[horasOp ? 'a projeção das oportunidades de Serviços' : '', horasFolga ? 'a folga dos Serviços adjudicados' : ''].filter(Boolean).join(' e ')}. ${AVISO}`, celulasSoma);
    // ---- 4) Total + projeção harmonizado: o que excede a capacidade da equipa transita para o mês seguinte (só com a Totalidade das horas:
    // com um só tipo de projetos a capacidade é a total e o que falta já não seria "tudo o que a equipa tem a fazer") ----
    let harm = null;
    if (this.tipoCap === 'total') {
      const mesHoje = DateUtil.todayISO().slice(0, 7);
      const primeiro = mesesISO.findIndex(m => m >= mesHoje);
      const procura = meses.map((m, i) => totaisRes[i].alocado + (horasOp ? horasOp[i] : 0) + (horasFolga ? horasFolga[i] : 0));
      harm = CapacidadeComercial.harmonizar(procura, totaisRes.map(t => t.capacidade), primeiro < 0 ? meses.length : primeiro);
      const passado = (i) => mesesISO[i] < mesHoje;
      const celulasHarm = meses.map((m, i) => {
        const cap = totaisRes[i].capacidade, carga = harm.carga[i], sai = harm.transita[i], entra = harm.entrada[i];
        const res = { alocado: carga, capacidade: cap, pct: cap > 0 ? carga / cap : (carga > 0 ? Infinity : 0) };
        const cls = Capacidade.classeResumo(Object.assign({}, res, { diasSobreAlocado: 0, diasConflitoDisponibilidade: 0 }));
        const conta = passado(i) ? 'Mês já passado: fica como está, sem transitar nada.'
          : `${Math.round(procura[i])}h pedidas${entra > 0.5 ? ` + ${Math.round(entra)}h transitadas do mês anterior` : ''} para ${Math.round(cap)}h de capacidade: ficam ${Math.round(carga)}h neste mês${sai > 0.5 ? ` e ${Math.round(sai)}h transitam para o mês seguinte` : ''}.`;
        return `<td class="occ-total occ-soma occ-${cls}" title="${escapeAttr(`${m.label}: ${conta} Projeção harmonizada, sujeita a erros.`)}">${textoCelula(res)}</td>`;
      });
      // As horas que chegam do mês anterior e as que passam ao seguinte, sempre em horas ("—" nos meses que já passaram).
      const celulasTransicao = (valores, dica) => meses.map((m, i) => passado(i)
        ? `<td class="occ-transicao" title="${escapeAttr(`${m.label}: mês já passado, não transita nada.`)}">—</td>`
        : `<td class="occ-transicao" title="${escapeAttr(`${m.label}: ${Math.round(valores[i])}h ${dica}`)}">${horasFmt(valores[i])}</td>`);
      criarLinha('cap-transicao', '↳ Transitadas do mês anterior', 'Horas que o mês anterior não coube na capacidade e passam para este mês. ' + AVISO, celulasTransicao(harm.entrada, 'transitadas do mês anterior.'));
      criarLinha('cap-total cap-total-proj cap-harmonizado', 'Total + projeção (harmonizado)',
        'O total com projeções, mas com o que excede a capacidade da equipa a transitar para o mês seguinte (e assim sucessivamente): pedido + transitadas − a transitar = o que fica no mês. ' + AVISO, celulasHarm);
      criarLinha('cap-transicao', '↴ A transitar para o mês seguinte', 'Horas que não cabem na capacidade deste mês e passam para o seguinte. No último mês mostrado, é o excesso que ainda fica por alocar. ' + AVISO, celulasTransicao(harm.transita, 'a transitar para o mês seguinte.'));
      harm.desde = primeiro < 0 ? meses.length : primeiro;
      if (this._projecaoCap) this._projecaoCap.harm = harm;
    }
    trs.forEach(tr => e.heatmapCapBody.appendChild(tr));
    partes.push('A linha «Total + projeção» soma o que já está alocado com estas projeções. As oportunidades de I&D não entram.');
    if (harm) partes.push(`A linha «Total + projeção (harmonizado)» faz transitar para o mês seguinte as horas que excedem a capacidade da equipa (e, se esse também ficar acima, o que sobra passa para o seguinte), a partir do mês atual; as linhas «Transitadas do mês anterior» e «A transitar para o mês seguinte» mostram o que passa de um mês para o outro.${harm.sobra > 0.5 ? ` Ainda ficam ${horasFmt(harm.sobra)} por alocar para além do último mês mostrado.` : ''}`);
    info.hidden = false;
    info.innerHTML = partes.join(' ');
  },
  // Exporta para Excel os consultores e os meses que estão no ecrã da Capacidade (equipas e período escolhidos). Por
  // consultor e por mês: horas de Serviços, de I&D e Totais — o Total são TODAS as horas alocadas (inclui projetos sem
  // tipo e outros), por isso não é a soma de Serviços + I&D —, a capacidade e a ocupação total. Não depende do filtro
  // "Horas de" do ecrã. O ficheiro é montado com formatação própria (ver js/xlsx-estilo.js).
  async exportarCapacidadeExcel() {
    const d = this._dadosCap;
    if (!d || !d.linhas.length) { this.toast('Não há nada para exportar com estes filtros.'); return; }
    const btn = this.els.btnCapExportar;
    if (btn) btn.disabled = true;
    this.toast('A gerar o Excel…');
    try {
      await new Promise(resolver => setTimeout(resolver, 30)); // deixa o aviso aparecer antes do cálculo
      const fServicos = Capacidade.filtroTipoProjeto('servicos'), fID = Capacidade.filtroTipoProjeto('id');
      const AZ = '1F3A5F', AZ2 = '2A6A9A', NUM = '#,##0.0;-#,##0.0;"–"';
      const COR = { critico: ['F1CFC9', '6E241C'], aviso: ['F6DDC4', '7A3A10'], conflito: ['F6DDC4', '7A3A10'], ok: ['CDE4D8', '1F4B34'], subutilizado: ['F3E3B6', '6B4F0F'], vazio: ['F4F5F7', '6B7280'] };
      const r1 = (n) => Math.round(n * 10) / 10;
      const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
      const calc = (rec, m) => {
        // Sem os intervalos de sobre-alocação ([]): aqui só interessam as horas.
        const total = Capacidade.resumoMes(rec, m.ano, m.mes, [], null);
        return { s: Capacidade.resumoMes(rec, m.ano, m.mes, [], fServicos).alocado, i: Capacidade.resumoMes(rec, m.ano, m.mes, [], fID).alocado, t: total.alocado, cap: total.capacidade };
      };
      const nColunas = 2 + d.meses.length * 5;
      // As linhas de dados (consultores, total e projeções) vêm de js/capacidade-excel.js, já com fórmulas do Excel nas contas.
      const proj = d.projecao;
      const modeloExcel = CapacidadeExcel.construir({
        consultores: d.linhas.map(l => ({ nome: l.nome, equipa: l.equipa, meses: d.meses.map(m => calc(l.recurso, m)) })),
        nMeses: d.meses.length,
        projecao: proj ? { op: proj.op, folga: proj.folga, desde: proj.harm ? proj.harm.desde : null } : null
      }, { primeiraLinha: 6, COR, classe: (pct) => Capacidade.classeResumo({ pct, diasSobreAlocado: 0, diasConflitoDisponibilidade: 0 }) });
      const nomesEq = this.state.equipas.filter(eq => d.equipasIds.includes(String(eq.id))).map(eq => eq.nome);
      const periodo = `${maiuscula(d.meses[0].label)} a ${maiuscula(d.meses[d.meses.length - 1].label)}`;
      const nota = (texto) => ({ celulas: [{ v: texto, e: { italico: true, tam: 9, cor: '6B7280' }, colspan: nColunas }] });
      const linhas = [
        { altura: 28, celulas: [{ v: 'Capacidade & Alocação', e: { negrito: true, tam: 16, cor: AZ }, colspan: nColunas }] },
        { altura: 16, celulas: [{ v: `Equipas: ${nomesEq.length ? nomesEq.join(', ') : 'todas'}  ·  Período: ${periodo}  ·  Gerado em ${new Date().toLocaleDateString('pt-PT')}`, e: { italico: true, tam: 10, cor: '6B7280' }, colspan: nColunas }] },
        { altura: 8, celulas: [] },
        { altura: 22, celulas: [{ v: '', e: { fundo: AZ }, colspan: 2 }].concat(d.meses.map((m, mi) => ({ v: maiuscula(m.label), colspan: 5, e: { negrito: true, tam: 11, cor: 'FFFFFF', fundo: mi % 2 ? AZ2 : AZ, alinha: 'center' } }))) },
        { altura: 32, celulas: [
          { v: 'Consultor', e: { negrito: true, cor: AZ, fundo: 'D3E3F3', borda: 'fina' } },
          { v: 'Equipa', e: { negrito: true, cor: AZ, fundo: 'D3E3F3', borda: 'fina' } }
        ].concat(d.meses.reduce((acc, m, mi) => acc.concat(['Serviços (h)', 'I&D (h)', 'Total (h)', 'Capacidade (h)', 'Ocupação'].map(t =>
          ({ v: t, e: { negrito: true, cor: AZ, fundo: mi % 2 ? 'E3EEF8' : 'D3E3F3', alinha: 'center', quebra: true, borda: 'fina' } }))), [])) }
      ].concat(modeloExcel.linhas, [{ altura: 8, celulas: [] },
        nota('Total = todas as horas alocadas ao consultor no mês (inclui projetos sem tipo e outras atividades), por isso não é a soma de Serviços + I&D.'),
        nota('Ocupação = Total ÷ Capacidade. Cores: verde confortável · amarelo subutilizado · laranja perto do limite · vermelho sobre-alocado (limiares das Definições).'),
        nota('Capacidade = dias úteis × 8h, a descontar feriados, ausências e horas registadas fora de projetos.')], modeloExcel.notas.map(t => nota(t)));
      const spec = {
        nome: 'Capacidade', paisagem: true,
        larguras: [26, 16].concat(d.meses.reduce((acc) => acc.concat([13, 12, 12, 15, 13]), [])),
        congelar: { linhas: 5, colunas: 2 },
        autofiltro: { linha: 5, de: 0, ate: nColunas - 1, ultimaLinha: 5 + d.linhas.length },
        linhas
      };
      const blob = await XlsxEstilo.gerar(spec, JSZip, 'blob');
      this.descarregarBlob(blob, `Capacidade_${d.meses[0].ano}-${String(d.meses[0].mes + 1).padStart(2, '0')}.xlsx`);
      this.toast('Capacidade exportada para Excel.');
    } catch (err) {
      console.error(err);
      this.toast('Erro ao gerar o Excel: ' + err.message);
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  // ---------- Tab: Registo de Horas ----------
  // Recursos que o utilizador autenticado pode escolher como "Pessoa": Admin vê todos; um team
  // leader vê toda a sua equipa (ver souLiderDe); um Gestor de Projeto vê os recursos já
  // atribuídos a alguma tarefa nos projetos que gere; qualquer um destes soma-se sempre ao próprio
  // (recurso ligado ao seu login). Um Consultor simples (nem admin, nem líder, nem gestor de nada)
  // só se vê a si próprio — nunca em nome de outra pessoa. IMPORTANTE: isto só decide QUEM aparece
  // nos seletores de Pessoa — QUAIS registos dessa pessoa se veem/editam depois é decidido à parte
  // (ver possoVerRegisto, que aplica o recorte por projeto a um Gestor sem liderança de equipa; um
  // team leader continua sem esse recorte, vê a equipa em qualquer projeto).
  recursosPermitidosRegisto() {
    if (this.souAdmin()) return this.state.recursos;
    const meuRecursoId = this.perfilAtual()?.recursoId;
    const idsPermitidos = new Set(meuRecursoId ? [meuRecursoId] : []);
    this.recursosDaMinhaLideranca().forEach(r => idsPermitidos.add(r.id));
    if (this.souGestorDeAlgumProjeto()) {
      Object.values(this.state.projetos).forEach(p => {
        if (!this.souGestorDe(p.id)) return;
        p.tarefas.forEach(t => (t.recursoIds || []).forEach(rid => idsPermitidos.add(rid)));
      });
    }
    return this.state.recursos.filter(r => idsPermitidos.has(r.id));
  },
  // Posso ver ESTE registo concreto (separadores Registo/Dia/Calendário)? Admin vê tudo. Depois,
  // dois canais que se somam: (1) sou team leader da equipa desta pessoa — vejo-a por inteiro,
  // qualquer projeto (ver recursosDaMinhaLideranca); (2) a pessoa está no meu leque de
  // recursosPermitidosRegisto (self, ou tenho-a numa tarefa de um projeto que giro) — mas aqui só
  // vejo os registos SEM projeto (Ausências/Tipos de Trabalho) ou os de um projeto em que eu
  // próprio estou envolvido (projetosRegistoPermitidos) — nunca os de projetos alheios.
  possoVerRegisto(r) {
    if (this.souAdmin()) return true;
    const recurso = this.state.recursos.find(x => x.nome === r.pessoa);
    if (recurso && this.souLiderDe(recurso.equipaId)) return true;
    if (!this.recursosPermitidosRegisto().some(rec => rec.nome === r.pessoa)) return false;
    if (!r.projetoIdInterno) return true;
    return this.projetosRegistoPermitidos().some(p => p.idInterno === r.projetoIdInterno);
  },
  // Projetos em que o utilizador pode registar horas: Admin todos; Gestor só os que gere;
  // Consultor só os em que está envolvido.
  // Um projeto suspenso/fechado nunca aparece aqui, nem para o Administrador — deixa mesmo de se
  // poder registar horas nele, o próprio ponto de o suspender (ver possoEditarProjeto).
  projetosRegistoPermitidos() {
    const comId = Object.values(this.state.projetos).filter(p => p.idInterno && p.ativo !== false);
    if (this.souAdmin()) return comId;
    return comId.filter(p => this.estouEnvolvidoEm(p.id));
  },
  renderFormRegisto() {
    const e = this.els;
    if (!e.regPessoa) return;
    const recursosPermitidos = this.recursosPermitidosRegisto();
    const somenteEuProprio = !this.souAdmin() && !this.souGestorDeAlgumProjeto();
    const valorAtualPessoa = e.regPessoa.value;
    e.regPessoa.innerHTML = '<option value="">Seleciona…</option>' + recursosPermitidos.filter(r => this.souAdmin() || !this.recursoInativo(r))
      .map(r => `<option value="${escapeAttr(r.nome)}">${escapeHtml(r.nome)}${this.recursoInativo(r) ? ' (inativa)' : ''}</option>`).join('');
    let ultimaPessoa = '';
    try { ultimaPessoa = localStorage.getItem(this.ULTIMA_PESSOA_KEY) || ''; } catch (err) { /* ignora */ }
    e.regPessoa.value = valorAtualPessoa || (somenteEuProprio && recursosPermitidos[0] ? recursosPermitidos[0].nome : ultimaPessoa);
    e.regPessoa.disabled = somenteEuProprio;
    if (e.regMsg) {
      if (!recursosPermitidos.length) {
        e.regMsg.textContent = somenteEuProprio ? 'A tua conta ainda não está associada a um consultor — contacta o administrador.' : '';
        e.regMsg.style.color = 'var(--vermelho)';
      } else if (e.regMsg.textContent.includes('associada a um consultor')) {
        e.regMsg.textContent = '';
      }
    }
    if (e.formRegisto) e.formRegisto.querySelectorAll('input,select,textarea,button').forEach(c => { if (c !== e.regPessoa) c.disabled = !recursosPermitidos.length; });

    // Tipo de trabalho: "Projeto" (por omissão) ou qualquer outro tipo ativo que não exija projeto.
    // Os tipos "cria ausência" também aparecem, mas aqui só por HORAS de um dia (um período de
    // vários dias pede-se no Registo do Dia, que cria a Ausência com aprovação).
    const tiposForm = this.tiposTrabalhoAtivos();
    const tipoAtual = e.regTipo.value;
    e.regTipo.innerHTML = tiposForm.map(tt => `<option value="${escapeAttr(tt.id || '')}">${escapeHtml(tt.nome)}${tt.criaAusencia ? ' (só horas)' : ''}</option>`).join('');
    e.regTipo.value = tiposForm.some(tt => String(tt.id || '') === tipoAtual) ? tipoAtual : '';
    this.aplicarTipoRegisto();

    this.renderProjetosRegisto();

    if (!e.regData.value) e.regData.value = DateUtil.todayISO();

    const projetosComId = this.projetosRegistoPermitidos();
    const filtrosProjetos = '<option value="">Todos</option>' + projetosComId.slice().sort((a, b) => this.compararProjetos(a, b)).map(p => `<option value="${escapeAttr(p.idInterno)}">${escapeHtml(this.rotuloProjetoCompleto(p))}</option>`).join('');
    const valorFiltroProjeto = e.fRegProjeto.value;
    e.fRegProjeto.innerHTML = filtrosProjetos;
    e.fRegProjeto.value = valorFiltroProjeto;
    const filtrosPessoas = '<option value="">Todas</option>' + recursosPermitidos.map(r => `<option value="${escapeAttr(r.nome)}">${escapeHtml(r.nome)}</option>`).join('');
    // "|| this.filtrosRegisto.pessoa": ao primeiro render depois de entrar, o <select> ainda não
    // tem nada escolhido — cai no valor por omissão de aplicarFiltrosPorDefeito() (a própria
    // pessoa). Depois disso, qualquer mudança do utilizador já fica em filtrosRegisto.pessoa (ver
    // aplicarFiltrosRegisto), por isso nunca volta a reimpor o valor por omissão por cima.
    const valorFiltroPessoa = e.fRegPessoa.value || this.filtrosRegisto.pessoa;
    e.fRegPessoa.innerHTML = filtrosPessoas;
    e.fRegPessoa.value = valorFiltroPessoa;
  },
  // Um tipo de trabalho que não exige projeto (ex.: Formação interna) esconde Projeto/Tarefa — e o
  // registo em lote nem faz sentido sem uma tarefa com datas para repartir, por isso esconde-se e
  // desliga-se também.
  aplicarTipoRegisto() {
    const e = this.els;
    const tipo = this.tipoTrabalhoPorId(e.regTipo.value || null);
    e.regProjetoWrap.style.display = tipo.requerProjeto ? '' : 'none';
    const rotNotas = document.getElementById('regNotasRotulo');
    if (rotNotas) { rotNotas.textContent = tipo.notasObrigatorias ? '(obrigatório)' : '(opcional)'; rotNotas.style.color = tipo.notasObrigatorias ? 'var(--vermelho)' : ''; }
    // Tipos comerciais: associação opcional a cliente/oportunidade do CRM (montada uma vez; volta a limpar-se ao guardar).
    if (e.regComercialWrap) {
      const comercial = !!tipo.comercial && !tipo.criaAusencia;
      e.regComercialWrap.style.display = comercial ? '' : 'none';
      if (comercial && !this._rcRegisto) this._rcRegisto = this.montarAssociacaoComercial(e.regComercialWrap, {});
    }
    if (e.regModoLoteWrap) e.regModoLoteWrap.style.display = tipo.requerProjeto ? '' : 'none';
    if (!tipo.requerProjeto && e.regModoLote) e.regModoLote.checked = false;
    // Horas de ausência: opcionalmente por intervalo (das … às …).
    if (e.regIntervaloWrap) {
      const comIntervalo = !!tipo.criaAusencia && this.intervaloDisponivel();
      e.regIntervaloWrap.style.display = comIntervalo ? '' : 'none';
      if (!comIntervalo) { e.regHoraInicio.value = ''; e.regHoraFim.value = ''; }
      this.sincronizarIntervaloUI(e.regHoraInicio, e.regHoraFim, e.regHoras, e.regIntervaloHint);
    }
    this.aplicarModoLoteRegisto();
  },
  // Alterna entre registo dia-a-dia (o de sempre) e registo em lote: um total de horas para a
  // tarefa inteira, repartido automaticamente pelos dias úteis em que a pessoa está disponível
  // (ver prepararPreviaLoteRegisto/Capacidade.capacidadeDiaria) — pensado para consultores sem
  // acesso à app, cujas horas só o Gestor consegue lançar, dia a dia seria muito mais lento.
  aplicarModoLoteRegisto() {
    const e = this.els;
    if (!e.regModoLote) return;
    const lote = e.regModoLote.checked;
    e.regDataWrap.style.display = lote ? 'none' : '';
    e.regData.required = !lote;
    e.regLotePeriodoWrap.style.display = lote ? '' : 'none';
    e.regHorasHint.textContent = lote ? '— total da tarefa, a repartir pelos dias úteis' : '';
    e.btnSubmeterRegisto.textContent = lote ? 'Pré-visualizar distribuição' : 'Registar Horas';
    // Ao ligar o modo (ou ao trocar de tarefa com o modo já ligado), propõe logo o período da
    // própria tarefa — o caso mais comum de longe; continua editável a seguir, para quem só quer
    // repartir uma parte do período.
    if (lote) {
      const p = Object.values(this.state.projetos).find(pr => pr.idInterno === e.regProjeto.value);
      const recurso = this.state.recursos.find(r => r.nome === e.regPessoa.value);
      const tarefa = (p && recurso) ? this.tarefasDoProjetoParaPessoaRegisto(e.regProjeto.value, e.regPessoa.value).find(t => t.id === e.regTarefa.value) : null;
      if (tarefa) { e.regLoteDe.value = tarefa.inicio; e.regLoteAte.value = tarefa.fim; }
    }
  },
  // Só mostra, no registo de horas, os projetos aos quais a pessoa selecionada já está
  // efetivamente associada (tem pelo menos uma tarefa com o seu recurso atribuído) — evita
  // registos de horas em projetos/atividades a que a pessoa não pertence.
  renderProjetosRegisto() {
    const e = this.els;
    const valorAtualProjeto = e.regProjeto.value;
    const recurso = this.recursosPermitidosRegisto().find(r => r.nome === e.regPessoa.value);
    const projetosComId = this.projetosRegistoPermitidos();
    const projetosDaPessoa = recurso ? projetosComId.filter(p => p.tarefas.some(t => t.recursoIds.includes(recurso.id))) : [];
    e.regProjeto.innerHTML = `<option value="">${recurso ? 'Seleciona…' : 'Seleciona primeiro a pessoa…'}</option>` + projetosDaPessoa.slice().sort((a, b) => this.compararProjetos(a, b)).map(p => `<option value="${escapeAttr(p.idInterno)}">${escapeHtml(this.rotuloProjetoCompleto(p))}</option>`).join('');
    e.regProjeto.disabled = !recurso;
    e.regProjeto.value = projetosDaPessoa.some(p => p.idInterno === valorAtualProjeto) ? valorAtualProjeto : '';
    this.renderTarefasRegisto();
  },
  renderTarefasRegisto() {
    const e = this.els;
    const p = Object.values(this.state.projetos).find(pr => pr.idInterno === e.regProjeto.value);
    const recurso = this.state.recursos.find(r => r.nome === e.regPessoa.value);
    const opcoes = (p && recurso) ? this.opcoesTarefasRegisto(p.idInterno, this.tarefasDoProjetoParaPessoaRegisto(p.idInterno, recurso.nome)) : '';
    e.regTarefa.innerHTML = `<option value="">${p ? 'Seleciona…' : 'Seleciona primeiro o projeto…'}</option>` + opcoes;
    e.regTarefa.disabled = !p;
    this.aplicarModoLoteRegisto();
  },
  // Mesma lógica de "a que projetos/tarefas esta pessoa está ligada" do formulário de criar
  // registo, reutilizada para editar linhas já existentes na tabela de Registos (Administrador ou
  // Gestor do projeto — ver possoEditarRegisto/renderTabelaRegistos, que filtra o resultado desta
  // função aos projetos que o Gestor gere; devolve tudo sem filtrar, é o chamador que restringe).
  projetosDaPessoaRegisto(nomePessoa) {
    const recurso = this.state.recursos.find(r => r.nome === nomePessoa);
    if (!recurso) return [];
    return Object.values(this.state.projetos).filter(p => p.idInterno && p.tarefas.some(t => t.recursoIds.includes(recurso.id)));
  },
  // Inclui tarefas-resumo (com subtarefas) quando a pessoa está associada diretamente a ELAS — uma
  // fase/tarefa-pai pode ter recursos e registos próprios, à parte dos das suas subtarefas (ver a
  // nota grande em horasReaisTarefa, que já soma os dois); nunca ofereceria essa fase para registar
  // se filtrássemos sempre por "sem filhos".
  tarefasDoProjetoParaPessoaRegisto(idInternoProjeto, nomePessoa) {
    const p = Object.values(this.state.projetos).find(pr => pr.idInterno === idInternoProjeto);
    const recurso = this.state.recursos.find(r => r.nome === nomePessoa);
    if (!p || !recurso) return [];
    return this.flatten(p).filter(x => x.tarefa.recursoIds.includes(recurso.id)).map(x => x.tarefa);
  },
  // "Pai › Filha" — a cadeia de tarefas-resumo acima desta tarefa. Duas tarefas com o mesmo nome em
  // grupos diferentes (ex.: "Atividades de Preparação" em cada sessão) só se distinguem por aqui.
  rotuloTarefaComPai(p, t) {
    const nomes = [t.nome];
    let atual = t;
    for (let guarda = 0; atual.parentId && guarda < 20; guarda++) {
      const pai = this.tarefaPorId(p, atual.parentId);
      if (!pai) break;
      nomes.unshift(pai.nome);
      atual = pai;
    }
    return nomes.join(' › ');
  },
  // <option>s das tarefas para os selects do Registo de Horas: o VALOR é o id da tarefa (nunca o
  // nome — com nomes repetidos, escolher a segunda gravava horas na primeira), o texto inclui o pai.
  opcoesTarefasRegisto(idInternoProjeto, tarefas) {
    const p = Object.values(this.state.projetos).find(pr => pr.idInterno === idInternoProjeto);
    return tarefas.map(t => `<option value="${escapeAttr(t.id)}">${escapeHtml(p ? this.rotuloTarefaComPai(p, t) : t.nome)}</option>`).join('');
  },
  // Nome ATUAL da tarefa de um registo (pelo id) — o texto guardado no registo (tarefaNome) pode ter
  // ficado para trás se a tarefa foi renomeada.
  nomeTarefaRegisto(r) {
    const p = r.projetoId ? this.state.projetos[r.projetoId] : null;
    const t = p && r.tarefaId ? this.tarefaPorId(p, r.tarefaId) : null;
    return t ? t.nome : (r.tarefaNome || '');
  },
  // Texto de um registo já gravado: com o pai, se a referência direta à tarefa (tarefaId) ainda existir.
  rotuloTarefaRegisto(r) {
    const p = r.projetoId ? this.state.projetos[r.projetoId] : null;
    const t = p && r.tarefaId ? this.tarefaPorId(p, r.tarefaId) : null;
    return t ? this.rotuloTarefaComPai(p, t) : (r.tarefaNome || '');
  },
  // Edição direta de um registo já existente (Administrador, ou o Gestor do projeto a que o
  // registo pertence — ver possoEditarRegisto) — ao contrário da criação, isto não passa pelo
  // undo/redo nem pelo diff de sincronização normal (registos, por design, só são sincronizados
  // como "novo" ou "apagado" — ver Sync.sincronizarListaSimples/sincronizarRegistos); por isso
  // escreve logo na Supabase, como já acontece com atualizarUtilizador/atualizarConta.
  async atualizarCampoRegisto(id, campo, valor) {
    const r = this.state.registos.find(x => x.id === id);
    if (!r || !this.possoEditarRegisto(r)) return;
    const campos = {};
    if (campo === 'data') {
      if (!this.anoDataPlausivel(valor)) return;
      r.data = valor; campos.data = valor;
      this.invalidarIndiceRegistos();
    } else if (campo === 'horas') {
      // Horas é obrigatório e tem de ser maior que zero — nunca se aceita vazio/zero/negativo,
      // nem na criação nem aqui.
      const h = parseFloat(valor);
      if (!h || h <= 0) { this.toast('Horas é obrigatório e tem de ser maior que zero.'); this.renderTabelaRegistos(); return; }
      r.horas = h; campos.horas = h;
      // Horas escritas à mão deixam de bater com o intervalo guardado: o intervalo sai (a pessoa pode voltar a indicá-lo ao editar).
      if (r.horaInicio && Math.abs(h - (IntervaloHoras.horas(r.horaInicio, r.horaFim) || 0)) > 0.005) {
        r.horaInicio = ''; r.horaFim = '';
        if (Sync.temIntervalo !== false) { campos.hora_inicio = null; campos.hora_fim = null; }
      }
      this.invalidarIndiceRegistos();
    } else if (campo === 'notas') {
      if (this.faltamNotas(this.tipoTrabalhoPorId(r.tipoTrabalhoId || null), valor)) { this.toast(this.AVISO_NOTAS_OBRIGATORIAS); this.renderTabelaRegistos(); return; }
      r.notas = valor.trim(); campos.notas = r.notas;
    } else {
      return;
    }
    try {
      await Sync.atualizarRegisto(id, campos);
    } catch (err) {
      this.toast('Erro ao atualizar registo: ' + err.message);
    }
    this.renderTabelaRegistos();
    this.renderRegistoDia();
  },
  // Pessoa/Projeto/Tarefa mudam sempre em conjunto (ver as chamadas em renderTabelaRegistos) —
  // um registo nunca pode ficar sem tarefa associada, por isso as três só se gravam juntas, já
  // com a combinação final validada (a tarefa escolhida tem mesmo de pertencer ao projeto e a
  // pessoa indicados).
  // Também usado pelo popover de edição do Registo do Dia (ver abrirModalBlocoDia) — daí aceitar,
  // além de pessoa/projeto/tarefa, também tipoTrabalhoId/horas/notas (a Tabela nunca muda estes
  // dois últimos por aqui, continua a usar atualizarCampoRegisto campo a campo).
  async gravarLinhaRegisto(id, alteracoes) {
    const r = this.state.registos.find(x => x.id === id);
    if (!r || !this.possoEditarRegisto(r)) return;
    // Um Gestor (não-admin) só pode mover o registo para outro projeto que ele próprio também
    // gira — nunca "emprestar" um registo a um projeto alheio. A interface já só lhe oferece essas
    // opções (ver renderTabelaRegistos); isto é só a defesa a mais, verificada ANTES de mexer em
    // qualquer coisa, para nunca deixar `r` a meio de uma alteração parcial.
    if ('projetoIdInterno' in alteracoes && alteracoes.projetoIdInterno && !this.souAdmin()) {
      const projAlvo = Object.values(this.state.projetos).find(p => p.idInterno === alteracoes.projetoIdInterno);
      if (!projAlvo || !this.souGestorDe(projAlvo.id)) return;
    }
    const campos = {};
    if ('data' in alteracoes) {
      if (!this.anoDataPlausivel(alteracoes.data)) return;
      r.data = alteracoes.data; campos.data = r.data;
    }
    if ('pessoa' in alteracoes) { r.pessoa = alteracoes.pessoa; campos.pessoa = r.pessoa; }
    if ('tipoTrabalhoId' in alteracoes) { r.tipoTrabalhoId = alteracoes.tipoTrabalhoId; campos.tipo_trabalho_id = r.tipoTrabalhoId; }
    if ('horas' in alteracoes) { r.horas = alteracoes.horas; campos.horas = r.horas; }
    if ('notas' in alteracoes) { r.notas = alteracoes.notas; campos.notas = r.notas; }
    // Intervalo de horas (só nas ausências por horas — ver IntervaloHoras): vazio = sem intervalo.
    if ('horaInicio' in alteracoes || 'horaFim' in alteracoes) {
      r.horaInicio = alteracoes.horaInicio || ''; r.horaFim = alteracoes.horaFim || '';
      if (Sync.temIntervalo !== false) { campos.hora_inicio = r.horaInicio || null; campos.hora_fim = r.horaFim || null; }
    }
    if ('projetoIdInterno' in alteracoes) {
      const proj = Object.values(this.state.projetos).find(p => p.idInterno === alteracoes.projetoIdInterno);
      r.projetoIdInterno = alteracoes.projetoIdInterno || '';
      r.projetoNome = proj ? proj.nome : (alteracoes.projetoIdInterno || '');
      r.projetoId = proj ? proj.id : null;
      r.cliente = proj ? (proj.cliente || '') : '';
      campos.projeto_id_interno = r.projetoIdInterno;
      campos.projeto_nome = r.projetoNome;
      campos.projeto_id = r.projetoId;
      campos.cliente = r.cliente;
    }
    // Atividade comercial: cliente/oportunidade do CRM (ou texto livre). Aplica-se depois do projeto, para prevalecer.
    if ('crmContaId' in alteracoes || 'crmOportunidadeId' in alteracoes || 'oportunidadeTexto' in alteracoes) {
      r.crmContaId = alteracoes.crmContaId || null;
      r.crmOportunidadeId = alteracoes.crmOportunidadeId || null;
      r.oportunidadeTexto = alteracoes.oportunidadeTexto || '';
      if ('cliente' in alteracoes && !r.projetoIdInterno) { r.cliente = alteracoes.cliente || ''; campos.cliente = r.cliente; }
      if (Sync.temComercial !== false) { campos.crm_conta_id = r.crmContaId; campos.crm_oportunidade_id = r.crmOportunidadeId; campos.oportunidade_texto = r.oportunidadeTexto; }
    }
    // "tarefaId" (escolha num <select>) identifica a tarefa sem ambiguidade — o nome vem dela. Só
    // depois de pessoa/projeto já aplicados acima, porque a tarefa tem de pertencer a essa combinação.
    let tarefaIdEscolhida;
    if ('tarefaId' in alteracoes) {
      const t = this.tarefasDoProjetoParaPessoaRegisto(r.projetoIdInterno, r.pessoa).find(x => x.id === alteracoes.tarefaId);
      tarefaIdEscolhida = t ? t.id : null;
      alteracoes = { ...alteracoes, tarefaNome: t ? t.nome : '' };
    }
    if ('tarefaNome' in alteracoes) { r.tarefaNome = alteracoes.tarefaNome || ''; campos.tarefa_nome = r.tarefaNome; }
    // Sempre que pessoa/projeto/tarefa mudam, tenta re-resolver a referência direta à tarefa (só
    // usada para saber quanto já foi feito dela — ver App.horasJaRegistadasTarefa); fica null se a
    // combinação final não corresponder a nenhuma tarefa real (não deve acontecer, nem para um
    // registo sem projeto, que nunca corresponde a nenhuma, mas não bloqueia).
    if ('pessoa' in alteracoes || 'projetoIdInterno' in alteracoes || 'tarefaNome' in alteracoes) {
      const tarefaReal = this.tarefasDoProjetoParaPessoaRegisto(r.projetoIdInterno, r.pessoa).find(t => t.nome === r.tarefaNome);
      r.tarefaId = tarefaIdEscolhida !== undefined ? tarefaIdEscolhida : (tarefaReal ? tarefaReal.id : null);
      campos.tarefa_id = r.tarefaId;
    }
    this.invalidarIndiceRegistos();
    try {
      await Sync.atualizarRegisto(id, campos);
    } catch (err) {
      this.toast('Erro ao atualizar registo: ' + err.message);
    }
    this.renderTabelaRegistos();
    this.renderRegistoDia();
  },
  // ---------- Horas de ausência por intervalo (das … às …) ----------
  // Só se oferece se a base de dados já tiver as colunas (supabase/registo_intervalo.sql).
  intervaloDisponivel() { return Sync.temIntervalo !== false; },
  // Quando início e fim são válidos, as horas calculam-se e o campo fica só de leitura; senão voltam a ser editáveis à mão.
  sincronizarIntervaloUI(inpIni, inpFim, inpHoras, hint) {
    const h = IntervaloHoras.horas(inpIni.value, inpFim.value);
    if (h !== null) {
      inpHoras.value = h; inpHoras.readOnly = true;
      hint.textContent = `= ${String(h).replace('.', ',')} h`;
    } else {
      inpHoras.readOnly = false;
      hint.textContent = (inpIni.value || inpFim.value)
        ? 'Indica o início e o fim (o fim tem de ser depois do início) — ou limpa os dois e escreve só as horas.'
        : 'Opcional: indica o intervalo e as horas calculam-se sozinhas — ou escreve só as horas.';
    }
  },
  // Valida o intervalo de um registo (vazio = sem intervalo, é válido) e devolve { horaInicio, horaFim, horas } ou { erro }.
  validarIntervaloRegisto(ini, fim, { pessoa, data, ignorarId, tipoNome }) {
    if (!ini && !fim) return { horaInicio: '', horaFim: '', horas: null };
    if (!IntervaloHoras.valido(ini, fim)) return { erro: 'Intervalo inválido: indica a hora de início e a de fim (o fim tem de ser depois do início).' };
    const c = IntervaloHoras.conflito(this.state.registos, { pessoa, data, ini, fim, ignorarId });
    if (c) return { erro: `Já há horas de ausência registadas das ${c.horaInicio} às ${c.horaFim} neste dia — o intervalo ${ini}–${fim} sobrepõe-se.` };
    return { horaInicio: ini, horaFim: fim, horas: IntervaloHoras.horas(ini, fim) };
  },
  submeterFormRegisto() {
    const e = this.els;
    const pessoa = e.regPessoa.value;
    const data = e.regData.value;
    const projetoIdInterno = e.regProjeto.value;
    const tarefaSelecionadaId = e.regTarefa.value;
    const horas = parseFloat(e.regHoras.value);
    const notas = e.regNotas.value.trim();
    const tipo = this.tipoTrabalhoPorId(e.regTipo.value || null);

    if (tipo.requerProjeto && e.regModoLote && e.regModoLote.checked) {
      this.prepararPreviaLoteRegisto();
      return;
    }

    if (!tipo.requerProjeto) {
      // Atividade que não é de projeto (Formação interna, etc.) — sem projeto nem tarefa.
      if (!pessoa || !data || !horas || horas <= 0) {
        e.regMsg.textContent = 'Preenche pessoa, data e horas.';
        e.regMsg.style.color = 'var(--vermelho)';
        return;
      }
      if (this.faltamNotas(tipo, notas)) {
        e.regMsg.textContent = this.AVISO_NOTAS_OBRIGATORIAS;
        e.regMsg.style.color = 'var(--vermelho)';
        e.regNotas.focus();
        return;
      }
      if (!this.recursosPermitidosRegisto().some(r => r.nome === pessoa)) {
        e.regMsg.textContent = 'Não tens permissão para registar horas nesta pessoa.';
        e.regMsg.style.color = 'var(--vermelho)';
        return;
      }
      // Horas de ausência (tipo "cria ausência"): só para quem pode gerir ausências desta pessoa, e
      // nunca num dia já bloqueado (fim de semana, feriado, ou ausência de dia inteiro).
      if (tipo.criaAusencia) {
        const recursoAus = this.state.recursos.find(r => r.nome === pessoa);
        const motivo = recursoAus ? this.diaBloqueadoRegisto(data, recursoAus) : '';
        if (!recursoAus || !this.escopoAusenciasPermitido().some(r => r.id === recursoAus.id)) {
          e.regMsg.textContent = 'Não podes marcar ausências para esta pessoa.';
          e.regMsg.style.color = 'var(--vermelho)';
          return;
        }
        if (motivo) {
          e.regMsg.textContent = `Não é possível registar horas em ${DateUtil.formatShort(DateUtil.parseISO(data))} — ${motivo}.`;
          e.regMsg.style.color = 'var(--vermelho)';
          return;
        }
      }
      let horaInicio = '', horaFim = '', horasFinais = horas;
      if (tipo.criaAusencia && this.intervaloDisponivel()) {
        const iv = this.validarIntervaloRegisto(e.regHoraInicio.value, e.regHoraFim.value, { pessoa, data, tipoNome: tipo.nome });
        if (iv.erro) { e.regMsg.textContent = iv.erro; e.regMsg.style.color = 'var(--vermelho)'; return; }
        horaInicio = iv.horaInicio; horaFim = iv.horaFim;
        if (iv.horas !== null) horasFinais = iv.horas;
      }
      const rc = tipo.comercial && !tipo.criaAusencia && this._rcRegisto ? this._rcRegisto.ler() : null;
      this.submeterRegisto({
        data, pessoa, tipoTrabalhoId: tipo.id, projetoIdInterno: '', projetoNome: '', projetoId: null, cliente: rc ? rc.cliente : '',
        crmContaId: rc ? rc.crmContaId : null, crmOportunidadeId: rc ? rc.crmOportunidadeId : null, oportunidadeTexto: rc ? rc.oportunidadeTexto : '',
        tarefaNome: '', tarefaId: null, horas: horasFinais, horaInicio, horaFim, notas,
        origem: 'app-gestor-projetos', userId: this.usuarioAtualId, submetidoEm: new Date().toISOString()
      });
      e.regMsg.textContent = 'Registo guardado.';
      e.regMsg.style.color = 'var(--verde)';
      e.regHoras.value = '';
      e.regNotas.value = '';
      if (e.regHoraInicio) { e.regHoraInicio.value = ''; e.regHoraFim.value = ''; this.sincronizarIntervaloUI(e.regHoraInicio, e.regHoraFim, e.regHoras, e.regIntervaloHint); }
      if (rc) { this._rcRegisto = null; e.regComercialWrap.innerHTML = ''; this.aplicarTipoRegisto(); }   // bloco novo para o próximo registo
      return;
    }

    if (!pessoa || !data || !projetoIdInterno || !tarefaSelecionadaId || !horas || horas <= 0) {
      e.regMsg.textContent = 'Preenche pessoa, data, projeto, tarefa e horas.';
      e.regMsg.style.color = 'var(--vermelho)';
      return;
    }
    // Reforça na submissão as mesmas restrições já aplicadas ao preencher os selects — o valor
    // guardado no <select> nunca deve sair fora do que o papel do utilizador autoriza.
    if (!this.recursosPermitidosRegisto().some(r => r.nome === pessoa) || !this.projetosRegistoPermitidos().some(p => p.idInterno === projetoIdInterno)) {
      e.regMsg.textContent = 'Não tens permissão para registar horas nesta pessoa/projeto.';
      e.regMsg.style.color = 'var(--vermelho)';
      return;
    }
    const proj = Object.values(this.state.projetos).find(pr => pr.idInterno === projetoIdInterno);
    const projetoNome = proj ? proj.nome : projetoIdInterno;
    const tarefaReal = this.tarefasDoProjetoParaPessoaRegisto(projetoIdInterno, pessoa).find(t => t.id === tarefaSelecionadaId);
    if (!tarefaReal) {
      e.regMsg.textContent = 'A tarefa escolhida já não está disponível — escolhe-a outra vez.';
      e.regMsg.style.color = 'var(--vermelho)';
      this.renderTarefasRegisto();
      return;
    }
    const tarefaNome = tarefaReal.nome;
    // A tarefa já está dada como concluída — não é um erro (pode haver um saldo real por acertar,
    // ou o registo ser de antes de a marcarem concluída), só um aviso: avança se confirmar.
    if (tarefaReal && tarefaReal.progresso >= 100) {
      if (!confirm(`A tarefa "${tarefaReal.nome}" já está marcada como concluída (100%). Registar horas nela na mesma?`)) return;
    }
    const payload = {
      data, pessoa, projetoIdInterno, projetoNome, projetoId: proj ? proj.id : null, cliente: proj ? (proj.cliente || '') : '',
      tarefaNome, tarefaId: tarefaReal ? tarefaReal.id : null, horas, notas,
      origem: 'app-gestor-projetos', userId: this.usuarioAtualId, submetidoEm: new Date().toISOString()
    };

    this.submeterRegisto(payload);

    e.regMsg.textContent = 'Registo guardado.';
    e.regMsg.style.color = 'var(--verde)';
    e.regProjeto.value = '';
    this.renderTarefasRegisto();
    e.regHoras.value = '';
    e.regNotas.value = '';
  },
  // Valida os campos do registo em lote e calcula a distribuição, mas não grava nada ainda — só
  // abre a pré-visualização (abrirModalPreviaLoteRegisto). Pensado para consultores sem acesso à
  // app: o Gestor sabe quantas horas totais alguém dedicou a uma tarefa, mas não tem paciência (nem
  // motivo) para lançar dia a dia — ver a conversa de desenho no histórico.
  prepararPreviaLoteRegisto() {
    const e = this.els;
    const pessoa = e.regPessoa.value;
    const projetoIdInterno = e.regProjeto.value;
    const tarefaSelecionadaId = e.regTarefa.value;
    const totalHoras = parseFloat(e.regHoras.value);
    const de = e.regLoteDe.value, ate = e.regLoteAte.value;
    const notas = e.regNotas.value.trim();
    const tipo = this.tipoTrabalhoPorId(e.regTipo.value || null);

    if (!pessoa || !projetoIdInterno || !tarefaSelecionadaId || !totalHoras || totalHoras <= 0 || !de || !ate) {
      e.regMsg.textContent = 'Preenche pessoa, projeto, tarefa, período (De/Até) e o total de horas.';
      e.regMsg.style.color = 'var(--vermelho)';
      return;
    }
    if (de > ate) {
      e.regMsg.textContent = 'A data "De" não pode ser depois da data "Até".';
      e.regMsg.style.color = 'var(--vermelho)';
      return;
    }
    if (!this.recursosPermitidosRegisto().some(r => r.nome === pessoa) || !this.projetosRegistoPermitidos().some(p => p.idInterno === projetoIdInterno)) {
      e.regMsg.textContent = 'Não tens permissão para registar horas nesta pessoa/projeto.';
      e.regMsg.style.color = 'var(--vermelho)';
      return;
    }
    const proj = Object.values(this.state.projetos).find(pr => pr.idInterno === projetoIdInterno);
    const tarefaReal = this.tarefasDoProjetoParaPessoaRegisto(projetoIdInterno, pessoa).find(t => t.id === tarefaSelecionadaId);
    if (!tarefaReal) {
      e.regMsg.textContent = 'A tarefa escolhida já não está disponível — escolhe-a outra vez.';
      e.regMsg.style.color = 'var(--vermelho)';
      this.renderTarefasRegisto();
      return;
    }
    if (tarefaReal.progresso >= 100 && !confirm(`A tarefa "${tarefaReal.nome}" já está marcada como concluída (100%). Registar horas nela na mesma?`)) return;
    const recurso = this.state.recursos.find(r => r.nome === pessoa);

    // Dias em que a pessoa está mesmo disponível (sem fins de semana, feriados, nem ausências
    // aprovadas dela) — nunca uma divisão ingénua pelos dias corridos do período, senão apareciam
    // horas lançadas num sábado ou durante férias. Mesma conta usada em todo o motor de Capacidade.
    Capacidade.limparCaches();
    const diasDisponiveis = [];
    for (let d = DateUtil.parseISO(de); d <= DateUtil.parseISO(ate); d = DateUtil.addDays(d, 1)) {
      if (Capacidade.capacidadeDiaria(d, recurso) > 0) diasDisponiveis.push(DateUtil.toISO(d));
    }
    if (!diasDisponiveis.length) {
      e.regMsg.textContent = 'Não há nenhum dia disponível para esta pessoa neste período (fins de semana, feriados ou ausências cobrem tudo).';
      e.regMsg.style.color = 'var(--vermelho)';
      return;
    }
    // Um dia que já tenha registo desta pessoa nesta tarefa fica de fora — nunca soma por cima às
    // cegas de um registo já existente.
    const diasComRegistoExistente = new Set(this.state.registos.filter(r => r.pessoa === pessoa && r.tarefaId === tarefaReal.id).map(r => r.data));
    const diasParaDistribuir = diasDisponiveis.filter(d => !diasComRegistoExistente.has(d));
    if (!diasParaDistribuir.length) {
      e.regMsg.textContent = 'Todos os dias disponíveis deste período já têm registo desta pessoa nesta tarefa.';
      e.regMsg.style.color = 'var(--vermelho)';
      return;
    }
    // Reparte em passos de 0,25h; a diferença de arredondamento fica sempre no último dia, para a
    // soma dar exatamente o total pedido — nunca menos nem mais por causa do arredondamento.
    const n = diasParaDistribuir.length;
    const base = Math.floor((totalHoras / n) / 0.25) * 0.25;
    const linhas = diasParaDistribuir.map(dataDia => ({ data: dataDia, horas: base }));
    linhas[linhas.length - 1].horas = Math.round((base + (totalHoras - base * n)) * 100) / 100;

    const dadosComuns = {
      pessoa, projetoIdInterno, projetoNome: proj ? proj.nome : projetoIdInterno, projetoId: proj ? proj.id : null,
      cliente: proj ? (proj.cliente || '') : '', tarefaNome: tarefaReal.nome, tarefaId: tarefaReal.id,
      tipoTrabalhoId: tipo.id, notas
    };
    this.abrirModalPreviaLoteRegisto({ linhas, diasComRegistoExistente: [...diasComRegistoExistente].filter(d => diasDisponiveis.includes(d)), dadosComuns, tarefaReal });
  },
  // Mostra o resultado da distribuição antes de gravar nada — dia a dia, com o total, avisos (dias
  // acima de um dia normal de trabalho, dias excluídos por já terem registo) e só grava ao confirmar.
  abrirModalPreviaLoteRegisto({ linhas, diasComRegistoExistente, dadosComuns, tarefaReal }) {
    const somaFinal = linhas.reduce((s, l) => s + l.horas, 0);
    const avisos = [];
    if (linhas.some(l => l.horas > Capacidade.HORAS_DIA)) {
      avisos.push(`⚠ Pelo menos um dia fica com mais de ${Capacidade.HORAS_DIA}h — confirma se faz sentido antes de gravar.`);
    }
    if (diasComRegistoExistente.length) {
      avisos.push(`${diasComRegistoExistente.length} dia(s) já tinham registo desta pessoa nesta tarefa e ficam de fora: ${diasComRegistoExistente.map(d => DateUtil.formatShort(DateUtil.parseISO(d))).join(', ')}.`);
    }
    const html = `
      <p>Vai criar <b>${linhas.length}</b> registo(s) para <b>${escapeHtml(dadosComuns.pessoa)}</b>, na tarefa <b>${escapeHtml(tarefaReal.nome)}</b>, somando <b>${somaFinal.toLocaleString('pt-PT', { maximumFractionDigits: 2 })}h</b>.</p>
      ${avisos.map(a => `<p class="hint" style="color:var(--amarelo);">${escapeHtml(a)}</p>`).join('')}
      <div class="table-scroll" style="max-height:40vh;">
        <table class="tabela-crud"><thead><tr><th>Data</th><th style="text-align:right;">Horas</th></tr></thead>
          <tbody>${linhas.map(l => `<tr><td>${DateUtil.formatShort(DateUtil.parseISO(l.data))}</td><td style="text-align:right;">${l.horas.toLocaleString('pt-PT', { maximumFractionDigits: 2 })}h</td></tr>`).join('')}</tbody>
        </table>
      </div>
      <div style="margin-top:14px;display:flex;gap:10px;">
        <button type="button" class="btn btn-primary" id="btnConfirmarLoteRegisto">Confirmar e registar</button>
        <button type="button" class="btn btn-sm" id="btnCancelarLoteRegisto">Cancelar</button>
      </div>`;
    this.abrirModal('Pré-visualização — registo em lote', html);
    const m = this.els.modalCorpo;
    m.querySelector('#btnCancelarLoteRegisto').addEventListener('click', () => this.fecharModal());
    m.querySelector('#btnConfirmarLoteRegisto').addEventListener('click', () => {
      const listaDados = linhas.map(l => Object.assign({}, dadosComuns, {
        data: l.data, horas: l.horas, origem: 'app-gestor-lote', userId: this.usuarioAtualId, submetidoEm: new Date().toISOString()
      }));
      this.submeterRegistosLote(listaDados);
      this.fecharModal();
      const e = this.els;
      e.regMsg.textContent = `${listaDados.length} registo(s) criado(s) (${somaFinal.toLocaleString('pt-PT', { maximumFractionDigits: 2 })}h no total).`;
      e.regMsg.style.color = 'var(--verde)';
      e.regHoras.value = '';
      e.regNotas.value = '';
      e.regModoLote.checked = false;
      e.regProjeto.value = '';
      this.renderTarefasRegisto();
      this.aplicarModoLoteRegisto();
    });
  },
  aplicarFiltrosRegisto() {
    const e = this.els;
    this.filtrosRegisto = {
      pessoa: e.fRegPessoa.value, projeto: e.fRegProjeto.value,
      de: e.fRegDe.value, ate: e.fRegAte.value, texto: e.fRegTexto.value.trim().toLowerCase(),
      ligacao: e.fRegLigacao ? e.fRegLigacao.value : ''
    };
    this.paginaRegistos = 1;
    this.renderTabelaRegistos();
  },
  // Extrai de um registo o valor comparável para a coluna de ordenação atual.
  valorOrdenacaoRegisto(r, campo) {
    switch (campo) {
      case 'tipo': return this.tipoTrabalhoPorId(r.tipoTrabalhoId).nome.toLowerCase();
      case 'projeto': return `${r.projetoIdInterno || ''} ${r.projetoNome || ''}`.toLowerCase();
      case 'tarefaNome': return this.nomeTarefaRegisto(r).toLowerCase();
      case 'horas': return parseFloat(r.horas) || 0;
      case 'notas': return (r.notas || '').toLowerCase();
      case 'cliente': return (r.cliente || '').toLowerCase();
      case 'origem': return (r.origem || '').toLowerCase();
      case 'pessoa': return (r.pessoa || '').toLowerCase();
      default: return r.data || '';
    }
  },
  // Auditoria da ligação de um registo à tarefa. null = não se aplica (registo sem projeto: ausência,
  // formação…). Senão { ok, motivo }: ok quando tarefaId aponta para uma tarefa que existe hoje no
  // projeto do registo; o motivo explica o que está mal e, se o nome antigo ajudar, porquê.
  auditarLigacaoRegisto(r) {
    if (!r.projetoId && !r.projetoIdInterno) return null;
    const p = this.projetoDoRegisto(r);
    if (!p) return { ok: false, motivo: 'O projeto do registo já não existe' };
    if (r.tarefaId) {
      return this.tarefaPorId(p, r.tarefaId)
        ? { ok: true, motivo: '' }
        : { ok: false, motivo: 'A tarefa ligada já não existe no projeto' };
    }
    const norm = (x) => String(x || '').trim().toLowerCase();
    const nome = norm(r.tarefaNome);
    const iguais = nome ? p.tarefas.filter(t => norm(t.nome) === nome).length : 0;
    if (!nome) return { ok: false, motivo: 'Sem tarefa (registo sem nome de tarefa)' };
    if (iguais > 1) return { ok: false, motivo: `Sem ligação: ${iguais} tarefas atuais têm o nome "${r.tarefaNome}"` };
    if (iguais === 1) return { ok: false, motivo: `Sem ligação (existe uma tarefa com o nome "${r.tarefaNome}")` };
    return { ok: false, motivo: `Sem ligação: a tarefa "${r.tarefaNome}" já não existe com esse nome` };
  },
  // Registos que o utilizador pode ver e que não têm tarefa atual bem identificada.
  registosSemTarefaAtual() {
    return this.state.registos.filter(r => {
      if (!this.possoVerRegisto(r)) return false;
      const a = this.auditarLigacaoRegisto(r);
      return a && !a.ok;
    });
  },
  // Registos filtrados (filtrosRegisto) e ordenados (ordenacaoRegistos) — partilhado entre a
  // tabela (paginada) e a exportação CSV (sempre tudo, sem paginar), para nunca poderem divergir.
  // CRÍTICO: começa sempre em possoVerRegisto, nunca em state.registos diretamente — sem isto, a
  // tabela e o CSV mostravam/exportavam os registos de TODA a gente em TODOS os projetos, a
  // qualquer utilizador autenticado (só a edição estava protegida, nunca a leitura).
  registosFiltradosOrdenados() {
    const f = this.filtrosRegisto;
    const { campo, dir } = this.ordenacaoRegistos;
    const mult = dir === 'desc' ? -1 : 1;
    return this.state.registos.filter(r => {
      if (!this.possoVerRegisto(r)) return false;
      if (f.pessoa && r.pessoa !== f.pessoa) return false;
      if (f.projeto && r.projetoIdInterno !== f.projeto) return false;
      if (f.de && r.data < f.de) return false;
      if (f.ate && r.data > f.ate) return false;
      if (f.ligacao === 'auditoria') { const a = this.auditarLigacaoRegisto(r); if (!a || a.ok) return false; }
      if (f.texto && !(this.nomeTarefaRegisto(r).toLowerCase().includes(f.texto) || r.notas.toLowerCase().includes(f.texto))) return false;
      return true;
    }).sort((a, b) => {
      const va = this.valorOrdenacaoRegisto(a, campo), vb = this.valorOrdenacaoRegisto(b, campo);
      if (va < vb) return -1 * mult;
      if (va > vb) return 1 * mult;
      return b.id - a.id;
    });
  },
  renderTabelaRegistos() {
    const e = this.els;
    if (!e.corpoTabelaRegistos) return;
    const filtrados = this.registosFiltradosOrdenados();
    const { campo, dir } = this.ordenacaoRegistos;

    document.querySelectorAll('#tabelaRegistos thead th[data-sort]').forEach(th => {
      const ativo = th.dataset.sort === campo;
      th.classList.toggle('ord-asc', ativo && dir === 'asc');
      th.classList.toggle('ord-desc', ativo && dir === 'desc');
    });

    const totalHoras = filtrados.reduce((s, r) => s + (parseFloat(r.horas) || 0), 0);
    const nomesPessoas = new Set(filtrados.map(r => r.pessoa)).size;
    const nomesProjetos = new Set(filtrados.map(r => r.projetoIdInterno)).size;
    e.statsRegisto.innerHTML = `
      <span><b>${filtrados.length}</b> registo(s)</span>
      <span><b>${totalHoras.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}h</b> total</span>
      <span><b>${nomesPessoas}</b> pessoa(s)</span>
      <span><b>${nomesProjetos}</b> projeto(s)</span>${(() => {
        const sem = this.registosSemTarefaAtual();
        if (!sem.length) return '';
        const h = sem.reduce((s, r) => s + (parseFloat(r.horas) || 0), 0);
        return `<button type="button" class="btn btn-sm" id="btnVerSemTarefa" title="Registos de projeto que não estão ligados a nenhuma tarefa atual — clica para os listar">⚠ ${sem.length} sem tarefa atual (${h.toLocaleString('pt-PT', { maximumFractionDigits: 1 })}h)</button>`;
      })()}`;
    const btnSem = document.getElementById('btnVerSemTarefa');
    if (btnSem) btnSem.addEventListener('click', () => { e.fRegLigacao.value = 'auditoria'; this.aplicarFiltrosRegisto(); });

    const tamanho = this.TAMANHO_PAGINA_REGISTOS;
    const totalPaginas = Math.max(1, Math.ceil(filtrados.length / tamanho));
    this.paginaRegistos = Math.min(Math.max(1, this.paginaRegistos), totalPaginas);
    const inicio = (this.paginaRegistos - 1) * tamanho;
    const pagina = filtrados.slice(inicio, inicio + tamanho);

    e.corpoTabelaRegistos.innerHTML = '';
    if (!pagina.length) {
      e.corpoTabelaRegistos.innerHTML = '<tr class="empty-row"><td colspan="10" style="text-align:center;color:var(--cinza-500);padding:20px">Sem registos para os filtros selecionados.</td></tr>';
    }
    pagina.forEach(r => {
      const tr = document.createElement('tr');
      const podeEditar = this.possoEditarRegisto(r);
      const tipo = this.tipoTrabalhoPorId(r.tipoTrabalhoId);
      const tipoHtml = `<span class="tipo-dot" style="background:${tipo.cor}"></span>${escapeHtml(tipo.nome)}`;
      if (!podeEditar) {
        tr.innerHTML = `
          <td>${DateUtil.formatShort(DateUtil.parseISO(r.data))}</td>
          <td>${escapeHtml(r.pessoa)}</td>
          <td>${tipoHtml}</td>
          <td>${r.projetoIdInterno ? escapeHtml(this.montarRotuloProjeto(r.cliente, r.projetoNome, r.projetoIdInterno)) : '<span style="color:var(--cinza-500)">—</span>'}</td>
          <td>${escapeHtml(r.cliente) || '<span style="color:var(--cinza-500)">—</span>'}</td>
          <td>${escapeHtml(this.rotuloTarefaRegisto(r)) || '<span style="color:var(--cinza-500)">—</span>'}</td>
          <td>${(parseFloat(r.horas) || 0).toLocaleString('pt-PT', { maximumFractionDigits: 2 })}h</td>
          <td>${escapeHtml(r.notas)}</td>
          <td><span style="color:var(--cinza-500);font-size:11px">${escapeHtml(r.origem)}</span></td>
          <td class="col-acoes"></td>`;
        e.corpoTabelaRegistos.appendChild(tr);
        return;
      }
      // Administrador: todos os campos editáveis, sem restrição de Pessoa/Projeto. Gestor de
      // Projeto (não-admin): mesma edição, mas as opções de Pessoa/Projeto ficam limitadas ao que
      // ele próprio gere (recursosPermitidosRegisto/só projetos onde souGestorDe) — nunca pode
      // "emprestar" horas a um projeto ou consultor fora da sua gestão (ver também a defesa em
      // gravarLinhaRegisto). Projeto/Tarefa em cascata sobre a Pessoa — as mesmas regras de "a que
      // projetos/tarefas esta pessoa está ligada" do formulário de criar registo
      // (renderProjetosRegisto/renderTarefasRegisto), só que por linha já existente.
      // Cliente nunca se edita à parte — segue sempre o Projeto escolhido (ver atualizarCampoRegisto).
      const admin = this.souAdmin();
      const pessoasPermitidas = admin ? this.state.recursos : this.recursosPermitidosRegisto();
      const opcoesPessoa = pessoasPermitidas.map(rec => `<option value="${escapeAttr(rec.nome)}">${escapeHtml(rec.nome)}</option>`).join('');
      // O Tipo de trabalho não se edita aqui (só no popover do Registo do Dia, ou por troca
      // completa apagar+recriar) — para um tipo sem projeto (Ausência, Formação, etc.), as células
      // de Projeto/Tarefa nem fazem sentido, por isso ficam estáticas em vez do <select> em cascata.
      const semProjeto = !tipo.requerProjeto;
      tr.innerHTML = `
        <td><input type="date" value="${r.data}" data-campo="data" style="min-width:120px"></td>
        <td><select data-campo="pessoa">${opcoesPessoa}</select></td>
        <td>${tipoHtml}</td>
        <td>${semProjeto ? '<span style="color:var(--cinza-500)">—</span>' : '<select data-campo="projetoIdInterno" style="min-width:200px"></select>'}</td>
        <td class="cel-cliente">${escapeHtml(r.cliente) || '<span style="color:var(--cinza-500)">—</span>'}</td>
        <td>${semProjeto ? (r.oportunidadeTexto ? `<span title="Oportunidade associada (atividade comercial)">${escapeHtml(r.oportunidadeTexto)}</span>` : '<span style="color:var(--cinza-500)">—</span>') : '<select data-campo="tarefaNome" style="min-width:160px"></select>'}</td>
        <td><input type="number" min="0.1" step="0.1" value="${parseFloat(r.horas) || 0}" data-campo="horas" style="width:60px"${r.horaInicio ? ` title="${escapeAttr(IntervaloHoras.rotulo(r.horaInicio, r.horaFim))}"` : ''}>${r.horaInicio ? `<div class="hint" style="font-size:10.5px;white-space:nowrap;">${escapeHtml(IntervaloHoras.rotulo(r.horaInicio, r.horaFim))}</div>` : ''}</td>
        <td><input type="text" value="${escapeAttr(r.notas)}" data-campo="notas" style="min-width:160px"></td>
        <td><span style="color:var(--cinza-500);font-size:11px">${escapeHtml(r.origem)}</span></td>
        <td class="col-acoes"><button class="btn-icon" data-editar-registo="${r.id}" title="Editar este registo (todos os campos, como no Registo do Dia)">✎</button><button class="btn-icon" data-eliminar="${r.id}" title="Eliminar">🗑</button></td>`;
      tr.querySelector('[data-campo="pessoa"]').value = r.pessoa;
      tr.querySelector('[data-campo="data"]').addEventListener('change', (ev) => this.atualizarCampoRegisto(r.id, 'data', ev.target.value));
      tr.querySelector('[data-campo="horas"]').addEventListener('change', (ev) => this.atualizarCampoRegisto(r.id, 'horas', ev.target.value));
      tr.querySelector('[data-campo="notas"]').addEventListener('change', (ev) => this.atualizarCampoRegisto(r.id, 'notas', ev.target.value));
      tr.querySelector('[data-eliminar]').addEventListener('click', () => this.eliminarRegisto(r.id));
      tr.querySelector('[data-editar-registo]').addEventListener('click', () => this.abrirModalBlocoDia(r.id, null, null, { mudarPessoa: true }));
      if (semProjeto) {
        // Sem projeto, só a Pessoa é reatribuível — mantém o resto do registo (tipo/horas/notas)
        // como está, sem a cascata Projeto/Tarefa que só faz sentido para o tipo "Projeto".
        tr.querySelector('[data-campo="pessoa"]').addEventListener('change', (ev) => this.gravarLinhaRegisto(r.id, { pessoa: ev.target.value }));
        e.corpoTabelaRegistos.appendChild(tr);
        return;
      }
      // Projeto e Tarefa nunca podem ficar por preencher — um registo sem tarefa associada não é
      // permitido (nem na criação, nem aqui). Sempre que a Pessoa ou o Projeto mudam de forma a
      // invalidar a escolha atual, escolhe-se automaticamente a primeira opção válida em vez de
      // deixar a célula vazia.
      const preencherProjetos = (manterSelecao) => {
        const selProjeto = tr.querySelector('[data-campo="projetoIdInterno"]');
        const nomePessoa = tr.querySelector('[data-campo="pessoa"]').value;
        // Gestor (não-admin): só projetos que ele próprio gere, mesmo que a pessoa tenha tarefas
        // noutros — nunca oferecer como opção um projeto onde não tem permissão para mexer.
        const projetos = this.projetosDaPessoaRegisto(nomePessoa).filter(p => admin || this.souGestorDe(p.id));
        if (!projetos.length) {
          selProjeto.innerHTML = '<option value="">Sem projetos atribuídos</option>';
          selProjeto.disabled = true;
          preencherTarefas();
          return;
        }
        selProjeto.disabled = false;
        selProjeto.innerHTML = projetos.slice().sort((a, b) => this.compararProjetos(a, b)).map(p => `<option value="${escapeAttr(p.idInterno)}">${escapeHtml(this.rotuloProjetoCompleto(p))}</option>`).join('');
        const mantemProjeto = manterSelecao && projetos.some(p => p.idInterno === r.projetoIdInterno);
        selProjeto.value = mantemProjeto ? r.projetoIdInterno : projetos[0].idInterno;
        preencherTarefas(mantemProjeto);
      };
      const preencherTarefas = (manterSelecao) => {
        const selTarefa = tr.querySelector('[data-campo="tarefaNome"]');
        const nomePessoa = tr.querySelector('[data-campo="pessoa"]').value;
        const idInternoProjeto = tr.querySelector('[data-campo="projetoIdInterno"]').value;
        const tarefas = this.tarefasDoProjetoParaPessoaRegisto(idInternoProjeto, nomePessoa);
        if (!tarefas.length) {
          selTarefa.innerHTML = '<option value="">Sem tarefas neste projeto</option>';
          selTarefa.disabled = true;
          return;
        }
        selTarefa.disabled = false;
        selTarefa.innerHTML = this.opcoesTarefasRegisto(idInternoProjeto, tarefas);
        // Prefere a referência direta (tarefaId); só recorre ao nome em registos antigos sem ela.
        const projetoReg = Object.values(this.state.projetos).find(pr => pr.idInterno === idInternoProjeto);
        const porNome = projetoReg ? this.tarefaUnicaPorNome(projetoReg, r.tarefaNome) : null;
        const atual = tarefas.find(t => r.tarefaId && t.id === r.tarefaId) || (porNome && tarefas.find(t => t.id === porNome.id));
        if (atual) { selTarefa.value = atual.id; return; }
        // Registo antigo/importado cuja tarefa já não existe (renomeada, ou texto livre): mostrar a 1.ª
        // da lista dava a ideia de estar atribuído a ela, sem estar — fica assinalado até escolherem.
        if (manterSelecao) {
          selTarefa.insertAdjacentHTML('afterbegin', '<option value="">⚠ Escolher tarefa…</option>');
          selTarefa.value = '';
          selTarefa.title = `Este registo não está ligado a nenhuma tarefa do projeto (guardado como "${r.tarefaNome || 'sem tarefa'}"). Escolhe a tarefa certa para as horas aparecerem nela.`;
          selTarefa.style.outline = '2px solid var(--amarelo)';
        } else selTarefa.value = tarefas[0].id;
      };
      preencherProjetos(true);
      tr.querySelector('[data-campo="pessoa"]').addEventListener('change', (ev) => {
        preencherProjetos(false);
        const selProjeto = tr.querySelector('[data-campo="projetoIdInterno"]');
        const selTarefa = tr.querySelector('[data-campo="tarefaNome"]');
        if (!selProjeto.value || !selTarefa.value) { this.toast('Esta pessoa não tem tarefas atribuídas em nenhum projeto — o registo não pode ficar sem tarefa.'); this.renderTabelaRegistos(); return; }
        this.gravarLinhaRegisto(r.id, { pessoa: ev.target.value, projetoIdInterno: selProjeto.value, tarefaId: selTarefa.value });
      });
      tr.querySelector('[data-campo="projetoIdInterno"]').addEventListener('change', (ev) => {
        preencherTarefas();
        const selTarefa = tr.querySelector('[data-campo="tarefaNome"]');
        if (!selTarefa.value) { this.toast('Este projeto não tem tarefas atribuídas a esta pessoa — o registo não pode ficar sem tarefa.'); this.renderTabelaRegistos(); return; }
        this.gravarLinhaRegisto(r.id, { projetoIdInterno: ev.target.value, tarefaId: selTarefa.value });
      });
      tr.querySelector('[data-campo="tarefaNome"]').addEventListener('change', (ev) => {
        if (!ev.target.value) { this.toast('Tem de escolher uma tarefa.'); this.renderTabelaRegistos(); return; }
        this.gravarLinhaRegisto(r.id, { tarefaId: ev.target.value });
      });
      // data/horas/notas/eliminar já ficaram ligados mais acima (comuns aos dois casos, com/sem
      // projeto) — nada a repetir aqui.
      e.corpoTabelaRegistos.appendChild(tr);
    });

    if (e.paginacaoRegistos) {
      e.paginacaoRegistos.innerHTML = filtrados.length ? `
        <button class="btn btn-sm" id="btnPaginaRegistosAnt" ${this.paginaRegistos <= 1 ? 'disabled' : ''}>‹ Anterior</button>
        <span>Página ${this.paginaRegistos} de ${totalPaginas}</span>
        <button class="btn btn-sm" id="btnPaginaRegistosSeg" ${this.paginaRegistos >= totalPaginas ? 'disabled' : ''}>Seguinte ›</button>` : '';
      const btnAnt = document.getElementById('btnPaginaRegistosAnt');
      const btnSeg = document.getElementById('btnPaginaRegistosSeg');
      if (btnAnt) btnAnt.addEventListener('click', () => { this.paginaRegistos--; this.renderTabelaRegistos(); });
      if (btnSeg) btnSeg.addEventListener('click', () => { this.paginaRegistos++; this.renderTabelaRegistos(); });
    }
    this.renderCalendarioRegisto();
  },

  // ---------- Tab: Registo de Horas — Calendário ----------
  // Cor estável por pessoa (mesmo hash sempre dá a mesma cor), só para diferenciar visualmente
  // várias pessoas no mesmo mês — não tem nenhum significado além disso.
  corPessoaCalendario(nome) {
    const cores = this.CORES_CALENDARIO;
    let hash = 0;
    for (let i = 0; i < nome.length; i++) hash = (hash * 31 + nome.charCodeAt(i)) >>> 0;
    return cores[hash % cores.length];
  },
  // Mesma regra de permissão do Registo de Horas — ver possoVerRegisto (Admin vê tudo; um team
  // leader vê a sua equipa em qualquer projeto; um Gestor só nos projetos que gere; Consultor só os
  // seus próprios registos).
  registosCalendarioPermitidos() {
    return this.state.registos.filter(r => this.possoVerRegisto(r));
  },
  navegarMesCalendario(delta) {
    if (!this.calMesAtual) { const hoje = new Date(); this.calMesAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() }; }
    let { ano, mes } = this.calMesAtual;
    mes += delta;
    if (mes < 0) { mes = 11; ano--; } else if (mes > 11) { mes = 0; ano++; }
    this.calMesAtual = { ano, mes };
    this.renderCalendarioRegisto();
    this.centrarHojeCalendario();
  },
  irParaHojeCalendario() {
    const hoje = new Date();
    this.calMesAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() };
    this.renderCalendarioRegisto();
    this.centrarHojeCalendario();
  },
  aplicarFiltrosCalendarioRegisto() {
    const e = this.els;
    this.filtrosCalendarioRegisto = this.reagirMudancaFiltroOrg(this.filtrosCalendarioRegisto,
      { equipa: e.fCalEquipa.value, pessoa: e.fCalPessoa.value, projeto: e.fCalProjeto.value });
    this.renderCalendarioRegisto();
  },
  // Vista mensal tipo Outlook: uma grelha de semanas/dias, com uma barra por registo em cada dia
  // (altura proporcional às horas desse registo). Só leitura — não há aqui edição/arrastar.
  renderCalendarioRegisto() {
    const e = this.els;
    if (!e.calendarioRegistos) return;
    if (!this.calMesAtual) { const hoje = new Date(); this.calMesAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() }; }

    const registosPermitidos = this.registosCalendarioPermitidos();
    const pessoasDisponiveis = [...new Set(registosPermitidos.map(r => r.pessoa))].sort((a, b) => a.localeCompare(b, 'pt'));
    const projetosDisponiveis = [];
    const idsProjetoVistos = new Set();
    registosPermitidos.forEach(r => {
      // Registos sem projeto (Ausência justificada, Formação, etc.) não entram no filtro de
      // Projeto — não há nada de útil para filtrar por aí, sempre aparecem independentemente dele.
      if (!r.projetoIdInterno || idsProjetoVistos.has(r.projetoIdInterno)) return;
      idsProjetoVistos.add(r.projetoIdInterno);
      projetosDisponiveis.push({ idInterno: r.projetoIdInterno, nome: r.projetoNome, cliente: r.cliente });
    });
    projetosDisponiveis.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt'));

    // Só Equipa → Pessoa, sem Departamento (ver filtrosCalendarioRegisto/aplicarFiltroEquipaSimples)
    // — pessoas continuam agrupadas por departamento no próprio select, só não dá para escolher um
    // departamento inteiro de uma vez.
    const recursosCal = pessoasDisponiveis.map(n => this.state.recursos.find(r => r.nome === n) || { id: '', nome: n, equipaId: null });
    const recursosOrg = this.aplicarFiltroEquipaSimples(e.fCalEquipa, recursosCal, this.filtrosCalendarioRegisto);
    if (e.fCalPessoa) {
      const valorPessoa = this.filtrosCalendarioRegisto.pessoa;
      e.fCalPessoa.innerHTML = '<option value="">Todas</option>' + this.opcoesPessoasPorDepartamento(recursosOrg, r => r.nome);
      e.fCalPessoa.value = recursosOrg.some(r => r.nome === valorPessoa) ? valorPessoa : '';
    }
    const nomesOrg = new Set(recursosOrg.map(r => r.nome));
    if (e.fCalProjeto) {
      const valorProjeto = this.filtrosCalendarioRegisto.projeto;
      e.fCalProjeto.innerHTML = '<option value="">Todos</option>' + projetosDisponiveis.slice().sort((a, b) => this.compararProjetos(a, b)).map(p => `<option value="${escapeAttr(p.idInterno)}">${escapeHtml(this.rotuloProjetoCompleto(p))}</option>`).join('');
      e.fCalProjeto.value = projetosDisponiveis.some(p => p.idInterno === valorProjeto) ? valorProjeto : '';
    }
    // Nunca reatribui this.filtrosCalendarioRegisto a partir do <select> aqui (ao contrário de
    // aplicarFiltrosCalendarioRegisto, que o faz mesmo, ao reagir a uma mudança real do
    // utilizador) — fazê-lo apagava para sempre uma preferência válida (ex.: "eu próprio", posto
    // por aplicarFiltrosPorDefeito) só por ainda não haver nenhum registo dessa pessoa NESTE
    // render específico; assim que ela registar a primeira hora, o próximo render volta a
    // encontrá-la sozinho. O filtro real usa antes os valores já mostrados no ecrã.
    const pessoaFiltro = e.fCalPessoa ? e.fCalPessoa.value : '';
    const projetoFiltro = e.fCalProjeto ? e.fCalProjeto.value : '';
    const registosFiltrados = registosPermitidos.filter(r => nomesOrg.has(r.pessoa) && (!pessoaFiltro || r.pessoa === pessoaFiltro) && (!projetoFiltro || r.projetoIdInterno === projetoFiltro));

    const { ano, mes } = this.calMesAtual;
    const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    if (e.calMesLabel) e.calMesLabel.textContent = `${NOMES_MES[mes]} ${ano}`;

    const primeiroDiaMes = new Date(ano, mes, 1);
    const ultimoDiaMes = new Date(ano, mes + 1, 0);
    const inicioGrelha = new Date(primeiroDiaMes);
    inicioGrelha.setDate(inicioGrelha.getDate() - inicioGrelha.getDay());
    const fimGrelha = new Date(ultimoDiaMes);
    fimGrelha.setDate(fimGrelha.getDate() + (6 - fimGrelha.getDay()));

    const porDia = {};
    registosFiltrados.forEach(r => { (porDia[r.data] = porDia[r.data] || []).push(r); });
    const deptDe = new Map(recursosOrg.map(r => [r.nome, this.orgDoRecurso(r).deptNome]));
    Object.values(porDia).forEach(lista => lista.sort((a, b) => (deptDe.get(a.pessoa) || '').localeCompare(deptDe.get(b.pessoa) || '', 'pt') || a.pessoa.localeCompare(b.pessoa, 'pt') || a.projetoNome.localeCompare(b.projetoNome, 'pt')));

    const hojeISO = DateUtil.todayISO();
    const mostrarPessoaNaBarra = !pessoaFiltro && recursosOrg.length > 1;
    const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    let html = '<div class="cal-cabecalho">' + DIAS_SEMANA.map(d => `<div>${d}</div>`).join('') + '</div><div class="cal-grelha">';
    let cursor = new Date(inicioGrelha);
    while (cursor <= fimGrelha) {
      const iso = DateUtil.toISO(cursor);
      const foraDoMes = cursor.getMonth() !== mes;
      const registosDoDia = porDia[iso] || [];
      const totalHoras = registosDoDia.reduce((s, r) => s + (parseFloat(r.horas) || 0), 0);
      const blocos = registosDoDia.map(r => {
        const horas = parseFloat(r.horas) || 0;
        const altura = Math.max(20, Math.min(horas * 12, 96));
        const cor = this.corPessoaCalendario(r.pessoa);
        // Um registo sem projeto (Ausência justificada, Formação, etc.) não tem "projetoNome" — usa
        // o nome do Tipo de Trabalho no lugar, para nunca mostrar uma barra em branco.
        const rotulo = r.projetoNome || (r.cliente ? `${this.tipoTrabalhoPorId(r.tipoTrabalhoId).nome} — ${r.cliente}` : this.tipoTrabalhoPorId(r.tipoTrabalhoId).nome);
        const linha1 = mostrarPessoaNaBarra ? `${escapeHtml(r.pessoa)} — ${escapeHtml(rotulo)}` : escapeHtml(rotulo);
        const titulo = `${escapeAttr(r.pessoa)} · ${escapeAttr(rotulo)}${this.nomeTarefaRegisto(r) ? ' · ' + escapeAttr(this.nomeTarefaRegisto(r)) : ''} · ${horas}h${r.horaInicio ? ' (' + escapeAttr(IntervaloHoras.rotulo(r.horaInicio, r.horaFim)) + ')' : ''}${r.notas ? ' · ' + escapeAttr(r.notas) : ''}`;
        return `<div class="cal-bloco" style="height:${altura}px;background:${cor};" title="${titulo}">
          <span class="cal-bloco-linha1">${linha1}</span>
          <span class="cal-bloco-linha2">${escapeHtml(this.nomeTarefaRegisto(r) || r.oportunidadeTexto || '')} · ${horas}h</span>
        </div>`;
      }).join('');
      html += `<div class="cal-dia${foraDoMes ? ' fora-mes' : ''}${iso === hojeISO ? ' hoje' : ''}">
        <div class="cal-dia-cabecalho"><span class="cal-dia-numero">${cursor.getDate()}</span>${totalHoras ? `<span class="cal-dia-total">${totalHoras}h</span>` : ''}</div>
        <div class="cal-dia-blocos">${blocos}</div>
      </div>`;
      cursor = DateUtil.addDays(cursor, 1);
    }
    html += '</div>';
    e.calendarioRegistos.innerHTML = html;
  },

  // Alterna entre as duas vistas do separador "Dia" — "pessoal" (editável, a antiga aba "Dia") e
  // "equipa" (só leitura, a antiga aba "Calendário") — sem trocar de separador nenhum: são dois
  // blocos na mesma página, um deles sempre escondido (ver "hidden" no index.html). Cada bloco já
  // se mantém atualizado sozinho (renderRegistoDia/renderCalendarioRegisto correm sempre nos dois,
  // independentemente de qual está visível — ver renderTudo/renderTabelaRegistos), por isso alternar
  // o modo é só uma troca de visibilidade, nunca precisa de voltar a calcular nada.
  aplicarModoRegistoDia() {
    const e = this.els;
    if (!e.diaModoPessoal || !e.diaModoEquipa) return;
    const pessoal = this.modoRegistoDia !== 'equipa';
    e.diaModoPessoal.hidden = !pessoal;
    e.diaModoEquipa.hidden = pessoal;
    if (e.btnModoDiaPessoal) e.btnModoDiaPessoal.classList.toggle('ativo', pessoal);
    if (e.btnModoDiaEquipa) e.btnModoDiaEquipa.classList.toggle('ativo', !pessoal);
  },
  alternarModoRegistoDia(modo) {
    this.modoRegistoDia = modo;
    this.gravarPrefUI('modoRegistoDia', modo);
    this.aplicarModoRegistoDia();
    this.centrarHojeCalendario();
  },

  // ---------- Tab: Registo do Dia (vista mensal) ----------
  // Um único ecrã para lançar tudo o que preencheu cada dia de uma pessoa, num mês inteiro — projeto
  // ou qualquer outro Tipo de Trabalho (Ausência, Formação, Comercial, etc.). Cada segmento colorido
  // do dia é, por baixo, o mesmo "registo" de sempre; a posição/largura é só visual — a app não
  // guarda a que hora do dia cada bloco pertence, só a duração (ver supabase/schema.sql, tabela
  // "registos": nunca teve colunas de hora). A grelha reaproveita as classes .cal-* já usadas no
  // Calendário (separador vizinho) para ter o mesmo aspeto — só a barra fina dentro de cada dia é
  // nova (.dia-mes-barra), porque aqui cada dia tem de ficar clicável para adicionar/editar.
  CAPACIDADE_DIA_REGISTO: 8,
  // Motivo por que não se pode registar horas neste dia para este recurso — fim de semana, feriado,
  // ou uma ausência (férias, baixa, etc., já geridas em Feriados & Ausências) que o cubra — ou ''
  // se o dia estiver livre. Usado tanto para desenhar a grelha (esconde o "+ Adicionar") como para
  // validar, ao gravar, que a data escolhida/movida no popover não cai nesses dias.
  diaBloqueadoRegisto(iso, recurso) {
    const diaSemana = DateUtil.parseISO(iso).getDay();
    if (diaSemana === 0 || diaSemana === 6) return 'Fim de semana';
    const feriado = this.state.feriados.find(f => f.data === iso);
    if (feriado) return feriado.descricao || 'Feriado';
    const ausencia = this.ausenciaNoDia(iso, recurso);
    if (ausencia) return (ausencia.tipo || 'Ausência') + (ausencia.estado === 'pendente' ? ' (pendente)' : '');
    return '';
  },
  // Ausência (férias, baixa, etc.) que cobre este dia para este recurso, ou null — usado tanto por
  // diaBloqueadoRegisto (motivo do bloqueio) como para saber, na grelha, se o motivo mostrado
  // corresponde a uma ausência de verdade (e por isso clicável para editar/eliminar) em vez de um
  // feriado/fim de semana (globais, não editáveis a partir daqui).
  // "pendente" bloqueia tal como "aprovada" (ver Capacidade.ehAusente); só "rejeitada" já não conta.
  ausenciaNoDia(iso, recurso) {
    return recurso ? this.state.ausencias.find(a => a.recursoId === recurso.id && a.estado !== 'rejeitada' && iso >= a.dataInicio && iso <= a.dataFim) : null;
  },
  navegarMesRegistoDia(delta) {
    if (!this.mesRegistoDiaAtual) { const hoje = new Date(); this.mesRegistoDiaAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() }; }
    let { ano, mes } = this.mesRegistoDiaAtual;
    mes += delta;
    if (mes < 0) { mes = 11; ano--; } else if (mes > 11) { mes = 0; ano++; }
    this.mesRegistoDiaAtual = { ano, mes };
    this.renderRegistoDia();
    this.centrarHojeCalendario();
  },
  irParaHojeDiaRegisto() {
    const hoje = new Date();
    this.mesRegistoDiaAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() };
    this.renderRegistoDia();
    this.centrarHojeCalendario();
  },
  renderRegistoDia() {
    const e = this.els;
    if (!e.diaPessoa) return;
    const recursosPermitidos = this.recursosPermitidosRegisto();
    const somenteEuProprio = !this.souAdmin() && !this.souGestorDeAlgumProjeto();
    // Equipa → Pessoa (agrupada por departamento), mesmo espírito do filtro da Vista de equipa (ver
    // aplicarFiltroEquipaSimples/opcoesPessoasPorDepartamento) — só esconde a Equipa para quem só se
    // pode ver a si próprio, onde escolher equipa não tem nenhum efeito.
    if (e.fDiaEquipa) e.fDiaEquipa.closest('.zoom-label').style.display = somenteEuProprio ? 'none' : '';
    const recursosOrg = somenteEuProprio ? recursosPermitidos : this.aplicarFiltroEquipaSimples(e.fDiaEquipa, recursosPermitidos, { equipa: this.filtroEquipaDia });
    const nomesPermitidos = new Set(recursosOrg.map(r => r.nome));
    e.diaPessoa.innerHTML = '<option value="">Seleciona…</option>' + this.opcoesPessoasPorDepartamento(recursosOrg, r => r.nome);
    // Ao contrário de renderProjetoSelect (que É o seu próprio change-handler, daí a necessidade de
    // uma "semente única" — ver _filtroGestorGanttSemeado), aqui o change do <select> tem um
    // handler à parte (ver wireEvents) que já escreve em this.diaRegistoPessoa ANTES de chamar este
    // render — por isso este é sempre a fonte de verdade, nunca se lê e.diaPessoa.value de volta
    // (que aliás já foi apagado pela troca de innerHTML acima).
    if (!nomesPermitidos.has(this.diaRegistoPessoa)) {
      this.diaRegistoPessoa = (somenteEuProprio && recursosPermitidos[0]) ? recursosPermitidos[0].nome : '';
    }
    e.diaPessoa.value = this.diaRegistoPessoa;
    e.diaPessoa.disabled = somenteEuProprio;
    if (e.diaMsg) e.diaMsg.textContent = (somenteEuProprio && !recursosPermitidos.length) ? 'A tua conta ainda não está associada a um consultor — contacta o administrador.' : '';

    if (!this.mesRegistoDiaAtual) { const hoje = new Date(); this.mesRegistoDiaAtual = { ano: hoje.getFullYear(), mes: hoje.getMonth() }; }
    const { ano, mes } = this.mesRegistoDiaAtual;
    const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    if (e.diaDataLabel) e.diaDataLabel.textContent = `${NOMES_MES[mes]} ${ano}`;

    const pessoa = this.diaRegistoPessoa;
    if (!pessoa) {
      if (e.diaResumo) e.diaResumo.innerHTML = '';
      if (e.diaGrelha) e.diaGrelha.innerHTML = '<p class="hint">Escolhe uma pessoa para ver e lançar o registo do mês.</p>';
      return;
    }

    const recurso = this.state.recursos.find(r => r.nome === pessoa);
    const mesISO = `${ano}-${String(mes + 1).padStart(2, '0')}`;
    // possoVerRegisto, não só "pessoa === X" — sem isto, escolher aqui alguém que só vejo por ser
    // gestor de UM dos seus projetos mostrava também as horas dela noutros projetos alheios.
    const registosDoMes = this.state.registos.filter(r => r.pessoa === pessoa && (r.data || '').startsWith(mesISO) && this.possoVerRegisto(r));

    if (e.diaResumo) {
      const totalMes = registosDoMes.reduce((s, r) => s + (parseFloat(r.horas) || 0), 0);
      e.diaResumo.innerHTML = `<b>${totalMes.toLocaleString('pt-PT', { maximumFractionDigits: 2 })}h</b> registadas em ${NOMES_MES[mes].toLowerCase()}`;
    }
    if (!e.diaGrelha) return;

    const CAP = this.CAPACIDADE_DIA_REGISTO;
    const primeiroDiaMes = new Date(ano, mes, 1);
    const ultimoDiaMes = new Date(ano, mes + 1, 0);
    const inicioGrelha = new Date(primeiroDiaMes);
    inicioGrelha.setDate(inicioGrelha.getDate() - inicioGrelha.getDay());
    const fimGrelha = new Date(ultimoDiaMes);
    fimGrelha.setDate(fimGrelha.getDate() + (6 - fimGrelha.getDay()));
    const hojeISO = DateUtil.todayISO();
    const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

    // A grelha mostra sempre semanas completas, o que traz uns dias do mês anterior/seguinte para
    // preencher as pontas (ver "fora-mes" abaixo) — "porDia" tem de incluir também esses, senão essas
    // células ficam sempre vazias mesmo quando a pessoa lá tem horas lançadas (bug: só se via o
    // registo na Tabela, nunca nesta grelha, enquanto se estivesse a ver o mês vizinho).
    const inicioGrelhaISO = DateUtil.toISO(inicioGrelha);
    const fimGrelhaISO = DateUtil.toISO(fimGrelha);
    const registosGrelha = this.state.registos.filter(r => r.pessoa === pessoa && r.data >= inicioGrelhaISO && r.data <= fimGrelhaISO && this.possoVerRegisto(r));
    const porDia = {};
    registosGrelha.forEach(r => { (porDia[r.data] = porDia[r.data] || []).push(r); });
    Object.values(porDia).forEach(lista => lista.sort((a, b) => (a.submetidoEm || '').localeCompare(b.submetidoEm || '')));

    let html = '<div class="cal-cabecalho">' + DIAS_SEMANA.map(d => `<div>${d}</div>`).join('') + '</div><div class="cal-grelha">';
    let cursor = new Date(inicioGrelha);
    while (cursor <= fimGrelha) {
      const iso = DateUtil.toISO(cursor);
      const foraDoMes = cursor.getMonth() !== mes;
      const registosDoDia = porDia[iso] || [];
      const totalHoras = registosDoDia.reduce((s, r) => s + (parseFloat(r.horas) || 0), 0);
      const denom = Math.max(CAP, totalHoras);
      const blocosHtml = registosDoDia.map(r => {
        const tipo = this.tipoTrabalhoPorId(r.tipoTrabalhoId);
        const horas = parseFloat(r.horas) || 0;
        const largura = denom > 0 ? (horas / denom * 100) : 0;
        // Só junta "Projeto — " ao título quando há mesmo um projeto (senão repete o nome do tipo
        // duas vezes seguidas, já que sem projeto o rótulo do bloco É o nome do tipo).
        const titulo = `${r.projetoNome ? r.projetoNome + ' — ' : ''}${tipo.nome}${r.projetoNome ? ' · ' + r.projetoNome : ''}${this.nomeTarefaRegisto(r) ? ' · ' + this.nomeTarefaRegisto(r) : ''} · ${horas}h${r.notas ? ' · ' + r.notas : ''}`;
        return `<div class="dia-bloco-mini" style="width:${largura}%;background:${tipo.cor}" data-editar-bloco="${r.id}" title="${escapeAttr(titulo)}"></div>`;
      }).join('');
      const ausenciaDoDia = this.ausenciaNoDia(iso, recurso);
      const motivoBloqueio = this.diaBloqueadoRegisto(iso, recurso);
      const restante = denom > 0 ? Math.max(0, CAP - totalHoras) / denom * 100 : 100;
      const vazioHtml = (!motivoBloqueio && restante > 0) ? `<div class="dia-bloco-vazio-mini" style="width:${restante}%" data-novo-bloco="${iso}" title="Adicionar a ${DateUtil.formatShort(cursor)}">+</div>` : '';
      // O motivo só é clicável quando vem de uma Ausência de verdade que eu possa gerir (editável/
      // eliminável aqui) — um feriado, um fim de semana, ou a ausência de alguém fora do meu âmbito
      // (ver possoGerirAusencia) não têm nada para editar nesta página.
      const motivoHtml = !motivoBloqueio ? '' : (ausenciaDoDia && this.possoGerirAusencia(ausenciaDoDia))
        ? `<span class="dia-motivo-bloqueio dia-motivo-clicavel" data-editar-ausencia="${ausenciaDoDia.id}" title="${escapeAttr(motivoBloqueio + ' — clica para editar')}">${escapeHtml(motivoBloqueio)}</span>`
        : `<span class="dia-motivo-bloqueio" title="${escapeAttr(motivoBloqueio)}">${escapeHtml(motivoBloqueio)}</span>`;
      html += `<div class="cal-dia${foraDoMes ? ' fora-mes' : ''}${iso === hojeISO ? ' hoje' : ''}${motivoBloqueio ? ' dia-bloqueado' : ''}" data-dia-iso="${iso}">
        <div class="cal-dia-cabecalho"><span class="cal-dia-numero">${cursor.getDate()}</span>${totalHoras ? `<span class="cal-dia-total">${totalHoras}h</span>` : ''}</div>
        <div class="dia-mes-barra">${blocosHtml}${vazioHtml}</div>
        ${motivoHtml}
      </div>`;
      cursor = DateUtil.addDays(cursor, 1);
    }
    html += '</div>';
    e.diaGrelha.innerHTML = html;

    // Delegação de eventos num único listener no contentor — mais simples e barato do que ligar um
    // listener a cada uma das ~35-42 células/segmentos do mês (mesmo espírito do "ligarEventosLinha"
    // usado no modal "Associar consultores", só que aqui nem precisa de reatribuir a cada render:
    // basta substituir o handler uma vez, já que .onclick aceita ser reatribuído sem se acumular).
    e.diaGrelha.onclick = (ev) => {
      const elAusencia = ev.target.closest('[data-editar-ausencia]');
      if (elAusencia) { this.abrirModalAusenciaDia(elAusencia.dataset.editarAusencia); return; }
      const elBloco = ev.target.closest('[data-editar-bloco]');
      if (elBloco) { this.abrirModalBlocoDia(elBloco.dataset.editarBloco); return; }
      const elVazio = ev.target.closest('[data-novo-bloco]');
      if (elVazio) this.abrirModalBlocoDia(null, null, elVazio.dataset.novoBloco);
    };
  },
  // registoId: null para criar um bloco novo; id de um registo existente para o editar/consultar.
  // tipoPreSelecionadoId: reservado para um atalho futuro por tipo (não usado hoje — a grelha mensal
  // só abre o modal a partir de um dia concreto, nunca de um tipo).
  // dataISO: o dia (célula do mês) onde se clicou "+", usado só para um registo novo — a editar um
  // já existente, a data vem do próprio registo (e é a única coisa que este modal deixa mudar sem
  // ser através do tipo/projeto/tarefa/horas/notas habituais).
  // opts.mudarPessoa (botão ✎ da tabela de Registos): abre o registo com a pessoa DELE (não a do Registo
  // do Dia) e deixa mudá-la também — assim edita-se tudo (pessoa, data, tipo, projeto, tarefa, horas,
  // notas, cliente/oportunidade) no mesmo formulário do Registo do Dia.
  abrirModalBlocoDia(registoId, tipoPreSelecionadoId, dataISO, opts) {
    const registoExistente = registoId ? this.state.registos.find(r => r.id === registoId) : null;
    if (registoId && !registoExistente) return;
    const mudarPessoa = !!(opts && opts.mudarPessoa && registoExistente);
    let pessoa = mudarPessoa ? registoExistente.pessoa : this.diaRegistoPessoa;
    if (!pessoa) return;
    let recurso = this.state.recursos.find(r => r.nome === pessoa);
    const dataAlvo = registoExistente ? registoExistente.data : dataISO;
    if (!dataAlvo) return;

    if (registoExistente && !this.possoEditarRegisto(registoExistente)) {
      const tipoRO = this.tipoTrabalhoPorId(registoExistente.tipoTrabalhoId);
      this.abrirModal('Bloco de trabalho', `
        <p><b>Data:</b> ${DateUtil.formatShort(DateUtil.parseISO(registoExistente.data))}</p>
        <p><b>Tipo:</b> ${escapeHtml(tipoRO.nome)}</p>
        ${registoExistente.projetoNome ? `<p><b>Projeto:</b> ${escapeHtml(registoExistente.projetoNome)}</p><p><b>Tarefa:</b> ${escapeHtml(this.rotuloTarefaRegisto(registoExistente) || '—')}</p>` : ''}
        ${!registoExistente.projetoNome && registoExistente.cliente ? `<p><b>Cliente:</b> ${escapeHtml(registoExistente.cliente)}</p>` : ''}
        ${registoExistente.oportunidadeTexto ? `<p><b>Oportunidade:</b> ${escapeHtml(registoExistente.oportunidadeTexto)}</p>` : ''}
        <p><b>Horas:</b> ${registoExistente.horas}h${registoExistente.horaInicio ? ` (${escapeHtml(IntervaloHoras.rotulo(registoExistente.horaInicio, registoExistente.horaFim))})` : ''}</p>
        ${registoExistente.notas ? `<p><b>Notas:</b> ${escapeHtml(registoExistente.notas)}</p>` : ''}
        <p class="hint">Só o Administrador (ou o Gestor do projeto, quando aplicável) pode editar este registo.</p>`);
      return;
    }

    // Um registo já existente nunca é de um tipo "cria ausência" (esses nunca chegam a virar
    // registos — ver ramo abaixo, que cria antes uma Ausência); por isso só se oferece esses tipos
    // como opção quando se está mesmo a criar um bloco novo, e só para quem pode gerir ausências
    // desta pessoa (própria conta, ou a sua equipa/departamento — ver escopoAusenciasPermitido).
    const podeMarcarAusenciaAqui = !!recurso && this.escopoAusenciasPermitido().some(r => r.id === recurso.id);
    let tipos = this.tiposTrabalhoAtivos().filter(tt => !tt.criaAusencia || (!registoExistente && podeMarcarAusenciaAqui));
    const tipoInicialId = registoExistente ? (registoExistente.tipoTrabalhoId || '') : (tipoPreSelecionadoId || '');
    // Um tipo entretanto desativado continua a aparecer aqui, só para ESTE registo — senão a
    // edição ficava sempre a mostrar "Projeto" (o <select> cai na primeira opção quando nenhuma
    // bate certo), mesmo não sendo esse o tipo real, e arriscava reclassificar o registo sem se
    // dar por isso ao gravar. Se o tipo tiver sido mesmo ELIMINADO (não só desativado), não há
    // nome nenhum para recuperar — em vez de fingir que passou a ser "Projeto" (o que obrigaria a
    // escolher projeto/tarefa só para poderes corrigir horas/notas), oferece-se um marcador
    // "manter como estava": herda de "requerProjeto" o que os PRÓPRIOS campos do registo já
    // indicam (tinha projeto ou não), e ao gravar sem o mudar preserva o mesmo tipoTrabalhoId
    // (continua "perdido", tal e qual estava, sem inventar um valor novo).
    let tipoOriginalEliminado = false;
    let valorSelecionadoInicial = tipoInicialId;
    if (tipoInicialId && !tipos.some(tt => String(tt.id || '') === String(tipoInicialId))) {
      const tipoDesativado = this.state.tiposTrabalho.find(tt => tt.id === tipoInicialId);
      if (tipoDesativado) {
        tipos = [...tipos, tipoDesativado];
      } else {
        tipoOriginalEliminado = true;
        valorSelecionadoInicial = '__perdido__';
        tipos = [...tipos, {
          id: '__perdido__', nome: 'Tipo original (eliminado) — manter', cor: '#94a3b8',
          requerProjeto: !!registoExistente.projetoIdInterno, criaAusencia: false
        }];
      }
    }
    const outrasHorasDoDia = this.state.registos
      .filter(r => r.pessoa === pessoa && r.data === dataAlvo && r.id !== registoId)
      .reduce((s, r) => s + (parseFloat(r.horas) || 0), 0);
    const horasDefeito = registoExistente ? (parseFloat(registoExistente.horas) || 1) : Math.min(1, Math.max(0.25, this.CAPACIDADE_DIA_REGISTO - outrasHorasDoDia));

    // Pessoas oferecidas ao editar a partir da tabela: o Administrador escolhe qualquer uma; um Gestor só as
    // que já pode registar (mais a atual do registo, para o <select> não a "perder").
    const pessoasModal = !mudarPessoa ? [] : (() => {
      const lista = (this.souAdmin() ? this.state.recursos : this.recursosPermitidosRegisto()).slice();
      if (!lista.some(r => r.nome === pessoa)) { const atual = this.state.recursos.find(r => r.nome === pessoa); if (atual) lista.push(atual); }
      return lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    })();
    const html = `
      ${mudarPessoa ? `<label>Pessoa <select id="blocoPessoa">${pessoasModal.map(r => `<option value="${escapeAttr(r.nome)}" ${r.nome === pessoa ? 'selected' : ''}>${escapeHtml(r.nome)}</option>`).join('')}</select></label>` : ''}
      <div class="row-2">
        <label><span id="blocoDataLabelTxt">Data</span> <input type="date" id="blocoData" value="${dataAlvo}"></label>
        <label id="blocoDataFimWrap" style="display:none;">Data fim <input type="date" id="blocoDataFim" value="${dataAlvo}"></label>
      </div>
      <label>Tipo de trabalho
        <select id="blocoTipo">
          ${tipos.map(tt => `<option value="${tt.id || ''}" ${String(tt.id || '') === String(valorSelecionadoInicial) ? 'selected' : ''}>${escapeHtml(tt.nome)}</option>`).join('')}
        </select>
      </label>
      ${tipoOriginalEliminado ? '<p class="hint" style="color:var(--vermelho);">⚠ O tipo de trabalho original deste registo foi entretanto eliminado em Tipos de Trabalho. Continua marcado como tal — dá para editar horas/notas à mesma sem escolher outro; troca aqui o tipo só se quiseres mesmo reclassificar este registo.</p>' : ''}
      <div id="blocoDuracaoWrap" style="display:none;">
        <div class="row-2">
          <label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;"><input type="radio" name="blocoDuracao" value="dias" checked> Um ou vários dias</label>
          <label class="zoom-label" style="flex-direction:row;align-items:center;gap:8px;"><input type="radio" name="blocoDuracao" value="horas"> Só algumas horas</label>
        </div>
        <p class="hint" id="blocoDuracaoHint" style="margin:2px 0 8px;"></p>
      </div>
      <div id="blocoProjetoWrap" class="row-2">
        <label>Projeto <select id="blocoProjeto"><option value="">Seleciona…</option></select></label>
        <label>Tarefa <select id="blocoTarefa"><option value="">Seleciona…</option></select></label>
      </div>
      <div id="blocoComercialWrap" style="display:none;"></div>
      <div id="blocoIntervaloWrap" style="display:none;">
        <div class="row-2">
          <label>Das <input type="time" id="blocoHoraInicio" value="${escapeAttr(registoExistente ? registoExistente.horaInicio || '' : '')}"></label>
          <label>Às <input type="time" id="blocoHoraFim" value="${escapeAttr(registoExistente ? registoExistente.horaFim || '' : '')}"></label>
        </div>
        <p class="hint" id="blocoIntervaloHint" style="margin:2px 0 8px;"></p>
      </div>
      <div id="blocoHorasWrap"><label>Horas <input type="number" id="blocoHoras" min="0.25" step="0.25" value="${horasDefeito}"></label></div>
      <label><span>Notas <span id="blocoNotasRotulo" style="font-weight:400;color:var(--cinza-500);">(opcional)</span></span>
        <textarea id="blocoNotas" rows="2">${escapeHtml(registoExistente ? registoExistente.notas : '')}</textarea>
      </label>
      <div class="barra-guardar" style="justify-content:space-between;">
        ${registoExistente ? '<button type="button" class="btn btn-sm" id="blocoEliminar" style="color:var(--vermelho)">🗑 Eliminar</button>' : '<span></span>'}
        <button type="button" class="btn btn-primary" id="blocoGuardar" data-guardar>Guardar</button>
      </div>`;
    this.abrirModal(mudarPessoa ? 'Editar registo de horas' : registoExistente ? 'Editar bloco de trabalho' : 'Novo bloco de trabalho', html);

    const m = this.els.modalCorpo;
    const inpData = m.querySelector('#blocoData');
    const lblData = m.querySelector('#blocoDataLabelTxt');
    const wrapDataFim = m.querySelector('#blocoDataFimWrap');
    const inpDataFim = m.querySelector('#blocoDataFim');
    const selTipo = m.querySelector('#blocoTipo');
    const wrapProjeto = m.querySelector('#blocoProjetoWrap');
    const wrapComercial = m.querySelector('#blocoComercialWrap');
    let rcModal = null;
    const wrapHoras = m.querySelector('#blocoHorasWrap');
    const selProjeto = m.querySelector('#blocoProjeto');
    const selTarefa = m.querySelector('#blocoTarefa');
    const wrapDuracao = m.querySelector('#blocoDuracaoWrap');
    const hintDuracao = m.querySelector('#blocoDuracaoHint');
    // Intervalo de horas (das … às …) — só nas ausências por horas; as horas calculam-se sozinhas quando o intervalo é válido.
    const wrapIntervalo = m.querySelector('#blocoIntervaloWrap');
    const inpHoraInicio = m.querySelector('#blocoHoraInicio');
    const inpHoraFim = m.querySelector('#blocoHoraFim');
    const hintIntervalo = m.querySelector('#blocoIntervaloHint');
    const inpHoras = m.querySelector('#blocoHoras');
    const sincronizarIntervalo = () => this.sincronizarIntervaloUI(inpHoraInicio, inpHoraFim, inpHoras, hintIntervalo);
    // Num tipo "cria ausência" novo, escolhe-se entre período (dias) e só algumas horas de um dia.
    const modoDias = () => { const r = m.querySelector('input[name="blocoDuracao"]:checked'); return !r || r.value === 'dias'; };

    const preencherTarefas = () => {
      const tarefas = recurso ? this.tarefasDoProjetoParaPessoaRegisto(selProjeto.value, pessoa) : [];
      selTarefa.innerHTML = '<option value="">Seleciona…</option>' + this.opcoesTarefasRegisto(selProjeto.value, tarefas);
      if (registoExistente) {
        const atual = tarefas.find(t => registoExistente.tarefaId && t.id === registoExistente.tarefaId) || tarefas.find(t => t.nome === registoExistente.tarefaNome);
        if (atual) selTarefa.value = atual.id;
      }
    };
    const preencherProjetos = () => {
      const projetosDaPessoa = recurso ? this.projetosRegistoPermitidos().filter(p => p.tarefas.some(t => t.recursoIds.includes(recurso.id))) : [];
      selProjeto.innerHTML = '<option value="">Seleciona…</option>' + projetosDaPessoa.slice().sort((a, b) => this.compararProjetos(a, b)).map(p => `<option value="${escapeAttr(p.idInterno)}">${escapeHtml(this.rotuloProjetoCompleto(p))}</option>`).join('');
      if (registoExistente && projetosDaPessoa.some(p => p.idInterno === registoExistente.projetoIdInterno)) selProjeto.value = registoExistente.projetoIdInterno;
      preencherTarefas();
    };
    // "__perdido__" (ver acima) não é um tipo real de state.tiposTrabalho — tipoTrabalhoPorId não o
    // reconheceria e cairia sempre em "Projeto". Este resolvedor local sabe também lidar com ele.
    const resolverTipoSelecionado = () => {
      if (selTipo.value === '__perdido__') {
        // O marcador em si não é um id real — devolve-se com o id ORIGINAL (o uuid órfão), para
        // que gravar sem mudar o tipo preserve exatamente o que já lá estava, em vez de gravar a
        // string "__perdido__" como se fosse um tipoTrabalhoId válido.
        const marcador = tipos.find(tt => tt.id === '__perdido__');
        return { ...marcador, id: tipoInicialId };
      }
      return this.tipoTrabalhoPorId(selTipo.value || null);
    };
    // Um tipo "cria ausência" (Férias, Baixa, etc. — ver App.state.tiposTrabalho / coluna "Cria
    // Ausência" no separador Tipos de Trabalho) pode ser registado de duas formas: por DIAS (um período
    // Data início → Data fim; ao guardar cria uma linha em Ausências, com aprovação) ou só por HORAS
    // (um dia, X horas; fica um registo normal desse tipo, sem projeto — desconta essas horas à
    // capacidade do dia e conta para as 8h, mas o resto do dia continua disponível). Um registo já
    // existente de um destes tipos (as tais horas) edita-se sempre como horas.
    const atualizarCamposPorTipo = () => {
      const tipo = resolverTipoSelecionado();
      const escolheDuracao = !!tipo.criaAusencia && !registoExistente;
      const porDias = escolheDuracao && modoDias();
      wrapProjeto.style.display = tipo.requerProjeto ? '' : 'none';
      if (tipo.requerProjeto) preencherProjetos();
      const comercial = !!tipo.comercial && !tipo.criaAusencia;
      wrapComercial.style.display = comercial ? '' : 'none';
      if (comercial && !rcModal) rcModal = this.montarAssociacaoComercial(wrapComercial, registoExistente || {});
      const lblNotas = m.querySelector('#blocoNotasRotulo');
      if (lblNotas) lblNotas.textContent = tipo.notasObrigatorias ? '(obrigatório)' : '(opcional)';
      wrapDuracao.style.display = escolheDuracao ? '' : 'none';
      hintDuracao.textContent = !escolheDuracao ? '' : (porDias
        ? 'Cria uma ausência para esses dias (as tuas passam por aprovação do Team Leader/Diretor).'
        : 'Fica registado como horas neste dia (sem aprovação) — o resto do dia continua disponível para trabalho.');
      wrapDataFim.style.display = porDias ? '' : 'none';
      wrapHoras.style.display = porDias ? 'none' : '';
      lblData.textContent = porDias ? 'Data início' : 'Data';
      const comIntervalo = !!tipo.criaAusencia && !porDias && this.intervaloDisponivel();
      wrapIntervalo.style.display = comIntervalo ? '' : 'none';
      if (!comIntervalo) { inpHoraInicio.value = ''; inpHoraFim.value = ''; }
      sincronizarIntervalo();
    };
    inpHoraInicio.addEventListener('input', sincronizarIntervalo);
    inpHoraFim.addEventListener('input', sincronizarIntervalo);
    atualizarCamposPorTipo();
    selTipo.addEventListener('change', atualizarCamposPorTipo);
    const selPessoa = m.querySelector('#blocoPessoa');
    if (selPessoa) selPessoa.addEventListener('change', () => {
      // Outra pessoa = outros projetos/tarefas possíveis; o registo mantém a escolha se ainda for válida.
      pessoa = selPessoa.value;
      recurso = this.state.recursos.find(r => r.nome === pessoa);
      atualizarCamposPorTipo();
    });
    m.querySelectorAll('input[name="blocoDuracao"]').forEach(r => r.addEventListener('change', atualizarCamposPorTipo));
    selProjeto.addEventListener('change', preencherTarefas);

    m.querySelector('#blocoGuardar').addEventListener('click', () => {
      const data = inpData.value;
      if (!this.anoDataPlausivel(data)) { this.toast('Indica uma data válida.'); return; }
      const tipo = resolverTipoSelecionado();
      const notas = m.querySelector('#blocoNotas').value.trim();
      if (this.faltamNotas(tipo, notas)) { this.toast(this.AVISO_NOTAS_OBRIGATORIAS); m.querySelector('#blocoNotas').focus(); return; }

      if (tipo.criaAusencia && !registoExistente && !this.escopoAusenciasPermitido().some(r => r.id === recurso.id)) { this.toast('Não podes marcar ausências para esta pessoa.'); return; }
      if (tipo.criaAusencia && !registoExistente && modoDias()) {
        const dataFim = inpDataFim.value;
        if (!this.anoDataPlausivel(dataFim)) { this.toast('Indica uma data de fim válida.'); return; }
        if (DateUtil.parseISO(dataFim) < DateUtil.parseISO(data)) { this.toast('A data de fim não pode ser anterior à de início.'); return; }
        const novaAusencia = this.novoAusenciaObj(recurso.id, data, dataFim, tipo.nome, notas);
        const meuRecursoId = this.perfilAtual()?.recursoId;
        novaAusencia.criadoPor = meuRecursoId || null;
        novaAusencia.estado = (novaAusencia.criadoPor === novaAusencia.recursoId && !this.souAdmin()) ? 'pendente' : 'aprovada';
        this.state.ausencias.push(novaAusencia);
        this.persist();
        this.renderTabelaAusencias();
        this.renderTabelaTarefas();
        this.renderCapacidade();
        this.renderRegistoDia();
        this.fecharModal();
        this.enviarEmailAusencia(novaAusencia, 'criada');
        return;
      }

      // Só valida contra fim de semana/feriado/ausência quando a data é mesmo nova ou mudou — um
      // registo antigo que por alguma razão já lá estivesse (dados de antes desta regra, ou uma
      // exceção lançada de outra forma) continua editável nos outros campos sem ficar bloqueado.
      if (!registoExistente || data !== registoExistente.data) {
        const motivo = this.diaBloqueadoRegisto(data, recurso);
        if (motivo) { this.toast(`Não é possível registar horas em ${DateUtil.formatShort(DateUtil.parseISO(data))} — ${motivo}.`); return; }
      }
      let horaInicio = '', horaFim = '', horasIntervalo = null;
      if (tipo.criaAusencia && this.intervaloDisponivel()) {
        const iv = this.validarIntervaloRegisto(inpHoraInicio.value, inpHoraFim.value, { pessoa, data, ignorarId: registoId, tipoNome: tipo.nome });
        if (iv.erro) { this.toast(iv.erro); return; }
        horaInicio = iv.horaInicio; horaFim = iv.horaFim; horasIntervalo = iv.horas;
      }
      const horas = horasIntervalo !== null ? horasIntervalo : parseFloat(inpHoras.value);
      if (!horas || horas <= 0) { this.toast('Indica quantas horas.'); return; }
      let projetoIdInterno = '', tarefaSelecionadaId = '';
      if (tipo.requerProjeto) {
        projetoIdInterno = selProjeto.value;
        tarefaSelecionadaId = selTarefa.value;
        if (!projetoIdInterno || !tarefaSelecionadaId) { this.toast('Escolhe projeto e tarefa.'); return; }
      }
      const proj = projetoIdInterno ? Object.values(this.state.projetos).find(pr => pr.idInterno === projetoIdInterno) : null;
      const tarefaReal = proj ? this.tarefasDoProjetoParaPessoaRegisto(projetoIdInterno, pessoa).find(t => t.id === tarefaSelecionadaId) : null;
      if (tipo.requerProjeto && !tarefaReal) { this.toast('A tarefa escolhida já não está disponível — escolhe-a outra vez.'); return; }
      const tarefaNome = tarefaReal ? tarefaReal.nome : '';
      if (tarefaReal && tarefaReal.progresso >= 100 && !confirm(`A tarefa "${tarefaReal.nome}" já está marcada como concluída (100%). Registar horas nela na mesma?`)) return;

      // Atividade comercial: cliente/oportunidade escolhidos (ou escritos); noutros tipos, a associação limpa-se.
      const rc = tipo.comercial && !tipo.criaAusencia && rcModal ? rcModal.ler() : { crmContaId: null, crmOportunidadeId: null, cliente: '', oportunidadeTexto: '' };
      if (registoExistente) {
        this.gravarLinhaRegisto(registoExistente.id, {
          ...(mudarPessoa ? { pessoa } : {}),
          data, tipoTrabalhoId: tipo.id, horas, horaInicio, horaFim, notas, projetoIdInterno, ...(projetoIdInterno ? { tarefaId: tarefaSelecionadaId } : { tarefaNome: '' }),
          cliente: rc.cliente, crmContaId: rc.crmContaId, crmOportunidadeId: rc.crmOportunidadeId, oportunidadeTexto: rc.oportunidadeTexto
        });
      } else {
        this.submeterRegisto({
          data, pessoa, tipoTrabalhoId: tipo.id,
          projetoIdInterno, projetoNome: proj ? proj.nome : '', projetoId: proj ? proj.id : null,
          crmContaId: rc.crmContaId, crmOportunidadeId: rc.crmOportunidadeId, oportunidadeTexto: rc.oportunidadeTexto,
          cliente: proj ? (proj.cliente || '') : rc.cliente, tarefaNome, tarefaId: tarefaReal ? tarefaReal.id : null,
          horas, horaInicio, horaFim, notas, origem: 'app-gestor-projetos-dia', userId: this.usuarioAtualId, submetidoEm: new Date().toISOString()
        });
      }
      this.fecharModal();
    });
    const btnEliminar = m.querySelector('#blocoEliminar');
    if (btnEliminar) btnEliminar.addEventListener('click', () => { this.fecharModal(); this.eliminarRegisto(registoExistente.id); });
  },
  // Editar/eliminar uma Ausência já existente, a partir do motivo mostrado num dia bloqueado do
  // Registo do Dia (ver renderRegistoDia) — reaproveita as mesmas Ausências do separador Feriados &
  // Ausências, só que aqui a pessoa gere as suas próprias (ou as de quem já podia gerir antes — ver
  // recursosPermitidosRegisto, a mesma lista que já limita quem aparece no seletor "Pessoa" desta
  // página).
  abrirModalAusenciaDia(ausenciaId) {
    const ausencia = this.state.ausencias.find(a => a.id === ausenciaId);
    if (!ausencia) return;
    if (!this.possoGerirAusencia(ausencia)) return;

    const tiposAusencia = this.state.tiposTrabalho.filter(tt => tt.criaAusencia);
    const nomesTipos = tiposAusencia.map(tt => tt.nome);
    if (!nomesTipos.includes(ausencia.tipo)) nomesTipos.push(ausencia.tipo); // preserva um tipo antigo/manual (ex.: vindo do separador Feriados & Ausências)
    const ROTULOS_ESTADO = { pendente: '🟡 Pendente de aprovação', aprovada: '✅ Aprovada', rejeitada: '❌ Rejeitada' };

    const html = `
      <p class="hint">Estado: ${ROTULOS_ESTADO[ausencia.estado] || ausencia.estado}${ausencia.estado === 'rejeitada' && ausencia.motivoRejeicao ? ' — ' + escapeHtml(ausencia.motivoRejeicao) : ''}</p>
      <div class="row-2">
        <label>Data início <input type="date" id="ausDataInicio" value="${ausencia.dataInicio}"></label>
        <label>Data fim <input type="date" id="ausDataFim" value="${ausencia.dataFim}"></label>
      </div>
      <label>Tipo <select id="ausTipo">${nomesTipos.map(n => `<option ${n === ausencia.tipo ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('')}</select></label>
      <label><span>Notas <span style="font-weight:400;color:var(--cinza-500);">(opcional)</span></span>
        <textarea id="ausNotas" rows="2">${escapeHtml(ausencia.notas)}</textarea>
      </label>
      <div class="barra-guardar" style="justify-content:space-between;">
        <button type="button" class="btn btn-sm" id="ausEliminar" style="color:var(--vermelho)">🗑 Eliminar</button>
        <button type="button" class="btn btn-primary" id="ausGuardar" data-guardar>Guardar</button>
      </div>`;
    this.abrirModal('Editar ausência', html);

    const m = this.els.modalCorpo;
    m.querySelector('#ausGuardar').addEventListener('click', () => {
      const dataInicio = m.querySelector('#ausDataInicio').value;
      const dataFim = m.querySelector('#ausDataFim').value;
      if (!this.anoDataPlausivel(dataInicio) || !this.anoDataPlausivel(dataFim)) { this.toast('Indica datas válidas.'); return; }
      if (DateUtil.parseISO(dataFim) < DateUtil.parseISO(dataInicio)) { this.toast('A data de fim não pode ser anterior à de início.'); return; }
      this.guardarAusencia(ausencia.id, { dataInicio, dataFim, tipo: m.querySelector('#ausTipo').value, notas: m.querySelector('#ausNotas').value.trim() });
      this.fecharModal();
    });
    m.querySelector('#ausEliminar').addEventListener('click', () => {
      this.fecharModal();
      this.eliminarAusencia(ausencia.id);
      this.renderRegistoDia();
    });
  },

  // ---------- Tab: Faturação ----------
  renderFaturacao() {
    const e = this.els;
    if (!e.corpoTabelaFaturas) return;
    const valorFiltro = e.fFatProjeto.value;
    const todosProjetos = Object.values(this.state.projetos).filter(p => this.possoEditarProjeto(p.id));
    e.fFatProjeto.innerHTML = '<option value="">Todos</option>' + todosProjetos.slice().sort((a, b) => this.compararProjetos(a, b)).map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(this.rotuloProjetoCompleto(p))}</option>`).join('');
    e.fFatProjeto.value = valorFiltro;
    this.renderTabelaFaturas();
  },
  aplicarFiltrosFaturacao() {
    const e = this.els;
    this.filtrosFaturacao = {
      projeto: e.fFatProjeto.value, de: e.fFatDe.value, ate: e.fFatAte.value,
      numRegisto: e.fFatNumRegisto.value.trim().toLowerCase()
    };
    this.renderTabelaFaturas();
  },
  // Extrai de uma linha {projeto, fatura} o valor comparável para a coluna de ordenação atual.
  valorOrdenacaoFatura(l, campo) {
    const p = l.projeto, f = l.fatura;
    switch (campo) {
      case 'projeto': return (p.idInterno || p.nome).toLowerCase();
      case 'tipo': return f.tipo;
      case 'percentagem': return f.tipo === 'percentagem' ? (parseFloat(f.percentagem) || 0) : -1;
      case 'valor': return this.valorFatura(f, p);
      case 'emitida': return f.emitida ? 1 : 0;
      case 'emitidoPor': return (f.emitidoPor || '').toLowerCase();
      case 'numeroRegisto': return (f.numeroRegisto || '').toLowerCase();
      case 'dataEmissao': return f.dataEmissao || '';
      default: return f.dataPrevista || '';
    }
  },
  // Faturas (de projetos editáveis pelo utilizador) filtradas e ordenadas — partilhado entre a
  // tabela e a exportação CSV, para nunca poderem divergir. "linhasTodas" (sem filtro) fica à
  // parte porque renderTabelaFaturas também precisa dela para os totais/alerta de sobrefaturação
  // (que são sobre TODAS as faturas visíveis, não só as que passam o filtro).
  linhasFaturas() {
    const linhas = [];
    Object.values(this.state.projetos).filter(p => this.possoEditarProjeto(p.id)).forEach(p => {
      (p.faturas || []).forEach(fat => linhas.push({ projeto: p, fatura: fat }));
    });
    return linhas;
  },
  faturasFiltradasOrdenadas(linhasTodas) {
    const f = this.filtrosFaturacao || {};
    const { campo, dir } = this.ordenacaoFaturas;
    const mult = dir === 'desc' ? -1 : 1;
    return linhasTodas.filter(({ projeto: p, fatura: fat }) => {
      if (f.projeto && p.id !== f.projeto) return false;
      if (f.de && fat.dataPrevista < f.de) return false;
      if (f.ate && fat.dataPrevista > f.ate) return false;
      if (f.numRegisto && !(fat.numeroRegisto || '').toLowerCase().includes(f.numRegisto)) return false;
      return true;
    }).sort((a, b) => {
      const va = this.valorOrdenacaoFatura(a, campo), vb = this.valorOrdenacaoFatura(b, campo);
      if (va < vb) return -1 * mult;
      if (va > vb) return 1 * mult;
      return 0;
    });
  },
  renderTabelaFaturas() {
    const e = this.els;
    if (!e.corpoTabelaFaturas) return;
    const { campo, dir } = this.ordenacaoFaturas;
    const linhas = this.linhasFaturas();
    const filtradas = this.faturasFiltradasOrdenadas(linhas);

    document.querySelectorAll('#tabelaFaturas thead th[data-sort]').forEach(th => {
      const ativo = th.dataset.sort === campo;
      th.classList.toggle('ord-asc', ativo && dir === 'asc');
      th.classList.toggle('ord-desc', ativo && dir === 'desc');
    });

    const totalPrevisto = linhas.reduce((s, l) => s + this.valorFatura(l.fatura, l.projeto), 0);
    const totalEmitido = linhas.filter(l => l.fatura.emitida).reduce((s, l) => s + this.valorFatura(l.fatura, l.projeto), 0);
    const projetosSobreFaturados = new Set(linhas.filter(l => this.projetoSobreFaturado(l.projeto)).map(l => l.projeto.id)).size;
    e.statsFaturacao.innerHTML = `
      <span><b>${linhas.length}</b> fatura(s)</span>
      <span><b>${totalPrevisto.toLocaleString('pt-PT', { maximumFractionDigits: 0 })} €</b> previsto</span>
      <span><b>${totalEmitido.toLocaleString('pt-PT', { maximumFractionDigits: 0 })} €</b> emitido</span>
      ${projetosSobreFaturados ? `<span style="color:#dc2626;"><b>⚠ ${projetosSobreFaturados}</b> projeto(s) acima do valor vendido</span>` : ''}`;

    e.corpoTabelaFaturas.innerHTML = '';
    if (!filtradas.length) {
      e.corpoTabelaFaturas.innerHTML = '<tr class="empty-row"><td colspan="10" style="text-align:center;color:var(--cinza-500);padding:20px">Sem faturas para os filtros selecionados.</td></tr>';
      return;
    }
    // Projetos para onde se pode mover uma fatura: os que esta pessoa pode editar (os mesmos de que vê as faturas).
    const destinosProjeto = Object.values(this.state.projetos).filter(x => this.possoEditarProjeto(x.id)).sort((a, b) => this.compararProjetos(a, b));
    filtradas.forEach(({ projeto: p, fatura: fat }) => {
      const valor = this.valorFatura(fat, p);
      const sobreFaturado = this.projetoSobreFaturado(p);
      const tr = document.createElement('tr');
      tr.className = sobreFaturado ? 'linha-sobre-faturado' : '';
      tr.dataset.faturaId = fat.id;
      tr.innerHTML = `
        <td><select data-mover-projeto class="sel-projeto-fatura" title="Projeto a que esta fatura pertence — escolhe outro para a mover">${destinosProjeto.map(d => `<option value="${escapeAttr(d.id)}"${d.id === p.id ? ' selected' : ''}>${escapeHtml(this.rotuloProjetoCompleto(d))}</option>`).join('')}</select></td>
        <td><input type="date" value="${fat.dataPrevista}" data-campo="dataPrevista"></td>
        <td>
          <select data-campo="tipo">
            <option value="percentagem" ${fat.tipo === 'percentagem' ? 'selected' : ''}>%</option>
            <option value="valor" ${fat.tipo === 'valor' ? 'selected' : ''}>Valor (€)</option>
            ${p.orcamentoBase || fat.tipo === 'rubricas' ? `<option value="rubricas" ${fat.tipo === 'rubricas' ? 'selected' : ''}>Rubricas do orçamento</option>` : ''}
          </select>
        </td>
        <td><input type="number" min="0" max="100" step="1" value="${fat.percentagem}" data-campo="percentagem" ${fat.tipo !== 'percentagem' ? 'disabled' : ''} style="width:56px"></td>
        <td>${sobreFaturado ? `<span title="Este projeto tem faturas acima do valor vendido.">⚠</span> ` : ''}${fat.tipo === 'percentagem'
          ? `<span>${valor.toLocaleString('pt-PT', { maximumFractionDigits: 2 })} €</span>`
          : (fat.tipo === 'rubricas'
            ? `<span>${valor.toLocaleString('pt-PT', { maximumFractionDigits: 2 })} €</span> <button type="button" class="btn btn-sm" data-acao-rubricas title="${(fat.rubricas || []).length} rubrica(s) do orçamento">${fat.emitida ? 'Ver' : 'Rubricas…'}</button>`
            : `<input type="number" min="0" step="0.01" value="${fat.valor}" data-campo="valor" style="width:90px">`)}</td>
        <td style="text-align:center"><input type="checkbox" data-campo="emitida" ${fat.emitida ? 'checked' : ''}></td>
        <td><input type="date" value="${fat.dataEmissao || ''}" data-campo="dataEmissao" ${!fat.emitida ? 'disabled' : ''}></td>
        <td><input type="text" value="${escapeAttr(fat.emitidoPor)}" data-campo="emitidoPor" ${!fat.emitida ? 'disabled' : ''} style="width:110px"></td>
        <td><input type="text" value="${escapeAttr(fat.numeroRegisto)}" data-campo="numeroRegisto" placeholder="ex.: FT 2026/123" title="Nº atribuído pelo GIAF — indica-o antes de marcar a fatura como emitida" style="width:110px"></td>
        <td class="col-acoes"><button class="btn-icon" title="Eliminar">🗑</button></td>`;
      tr.querySelectorAll('[data-campo]').forEach(inp => {
        inp.addEventListener('change', () => {
          const valorCampo = inp.type === 'checkbox' ? inp.checked : inp.value;
          this.atualizarFatura(p.id, fat.id, inp.dataset.campo, valorCampo);
        });
      });
      tr.querySelector('.col-acoes button').addEventListener('click', () => this.eliminarFatura(p.id, fat.id));
      tr.querySelector('[data-mover-projeto]').addEventListener('change', (ev) => this.moverFatura(p.id, fat.id, ev.target.value));
      const bRub = tr.querySelector('[data-acao-rubricas]');
      if (bRub) bRub.addEventListener('click', () => this.abrirModalRubricasFatura(p.id, fat.id));
      e.corpoTabelaFaturas.appendChild(tr);
    });
  },
  // Fatura "por rubricas": que rubricas do orçamento validado se faturam, e quanto (% da rubrica ou valor fixo).
  abrirModalRubricasFatura(projetoId, faturaId) {
    const p = this.state.projetos[projetoId];
    const f = p && p.faturas.find(x => x.id === faturaId);
    const base = p && p.orcamentoBase;
    if (!f || !base) { this.toast('Este projeto ainda não tem um orçamento validado associado.'); return; }
    const bloqueada = !!f.emitida || !this.possoEditarProjeto(p.id);
    const E = OrcLogica;
    const jaPrevisto = E.planeadoPorRubrica(p.faturas, base.rubricas, f.id);
    const estado = base.rubricas.map(r => { const l = (f.rubricas || []).find(x => x.k === r.k) || {}; return { k: r.k, tipo: l.tipo === 'valor' ? 'valor' : 'percentagem', percentagem: this.n0(l.percentagem), valor: this.n0(l.valor) }; });
    const linhasHtml = base.rubricas.map((r, i) => {
      const resto = E.arred(r.valor - jaPrevisto[r.k]);
      return `<tr data-i="${i}">
        <td><b>${escapeHtml(r.rotulo)}</b></td><td>${E.euro(r.valor)}</td><td>${E.euro(jaPrevisto[r.k])}</td><td style="${resto < 0 ? 'color:var(--vermelho)' : ''}">${E.euro(resto)}</td>
        <td><select data-rub="tipo"${bloqueada ? ' disabled' : ''}><option value="percentagem">%</option><option value="valor">€</option></select>
          <input type="number" step="any" min="0" data-rub="n" style="width:90px"${bloqueada ? ' disabled' : ''}>
          ${bloqueada ? '' : `<button type="button" class="btn btn-sm" data-rub="resto" title="Faturar o que resta desta rubrica">Restante</button>`}</td>
        <td data-rub="valor">—</td></tr>`;
    }).join('');
    this.abrirModal(`Fatura por rubricas — ${p.idInterno || p.nome}`, `
      <p class="hint" style="margin:0 0 8px;">Orçamento base: v${base.versao}, ${E.euro(base.total)}. Escolhe, para esta fatura, quanto se fatura de cada rubrica (% da rubrica ou valor fixo).${bloqueada ? ' <b>Fatura já emitida — só leitura.</b>' : ''}</p>
      <div class="table-scroll"><table class="tabela-crud"><thead><tr><th>Rubrica</th><th>Orçamento</th><th>Já previsto</th><th>Restante</th><th>Esta fatura</th><th>Valor</th></tr></thead><tbody>${linhasHtml}</tbody></table></div>
      <p id="rubTotal" style="margin:8px 0;font-weight:700;"></p><ul id="rubAvisos" class="orc-avisos"></ul>
      ${bloqueada ? '' : '<div class="barra-guardar"><button type="button" class="btn btn-primary" id="rubGuardar" data-guardar>Guardar</button></div>'}`, { largo: true });
    const m = this.els.modalCorpo;
    const linhasDe = () => estado.filter(l => (l.tipo === 'percentagem' ? l.percentagem : l.valor) > 0).map(l => ({ k: l.k, tipo: l.tipo, percentagem: l.tipo === 'percentagem' ? l.percentagem : 0, valor: l.tipo === 'valor' ? l.valor : 0 }));
    const atualizar = () => {
      const linhas = linhasDe();
      base.rubricas.forEach((r, i) => { m.querySelector(`tr[data-i="${i}"] [data-rub="valor"]`).textContent = E.euro(E.valorLinhaRubrica(estado[i], base.rubricas)); });
      m.querySelector('#rubTotal').textContent = `Total desta fatura: ${E.euro(E.valorRubricas(linhas, base.rubricas))}`;
      m.querySelector('#rubAvisos').innerHTML = E.excessosRubricas(linhas, base.rubricas, p.faturas, f.id).map(x => `<li style="color:var(--vermelho)">${escapeHtml(x.rotulo)}: ultrapassa o orçamento em ${E.euro(x.excesso)}.</li>`).join('');
    };
    base.rubricas.forEach((r, i) => {
      const tr = m.querySelector(`tr[data-i="${i}"]`), sel = tr.querySelector('[data-rub="tipo"]'), inp = tr.querySelector('[data-rub="n"]');
      const mostrar = () => { sel.value = estado[i].tipo; const v = estado[i].tipo === 'percentagem' ? estado[i].percentagem : estado[i].valor; inp.value = v ? v : ''; };
      mostrar();
      sel.addEventListener('change', () => { estado[i].tipo = sel.value; mostrar(); atualizar(); });
      inp.addEventListener('input', () => { const v = Number(inp.value) || 0; if (estado[i].tipo === 'percentagem') estado[i].percentagem = v; else estado[i].valor = v; atualizar(); });
      const bResto = tr.querySelector('[data-rub="resto"]');
      if (bResto) bResto.addEventListener('click', () => { estado[i].tipo = 'valor'; estado[i].valor = Math.max(0, E.arred(r.valor - jaPrevisto[r.k])); mostrar(); atualizar(); });
    });
    atualizar();
    const bG = m.querySelector('#rubGuardar');
    if (bG) bG.addEventListener('click', () => {
      const linhas = linhasDe();
      if (!linhas.length) { this.toast('Escolhe pelo menos uma rubrica a faturar.'); return; }
      const exc = E.excessosRubricas(linhas, base.rubricas, p.faturas, f.id);
      if (exc.length && !confirm(`${exc.map(x => `${x.rotulo} (+${E.euro(x.excesso)})`).join(', ')} — ultrapassa o orçamento. Guardar mesmo assim?`)) return;
      f.tipo = 'rubricas'; f.rubricas = linhas; f.valor = E.valorRubricas(linhas, base.rubricas);
      this.persist(); this.fecharModal(); this.renderFaturacao(); this.renderGanttAtual(); this.renderInfoProjeto();
      this.toast('Fatura por rubricas guardada.');
    });
  },
  n0(v) { const x = Number(v); return Number.isFinite(x) ? x : 0; },
  exportarFaturasCsv() {
    const filtradas = this.faturasFiltradasOrdenadas(this.linhasFaturas());
    if (!filtradas.length) { this.toast('Sem faturas para exportar — revê os filtros.'); return; }
    const linhas = [['Projeto', 'Cliente', 'Data Prevista', 'Tipo', '%', 'Valor (€)', 'Emitida', 'Data Emissão', 'Emitido Por', 'Nº Fatura (GIAF)']];
    filtradas.forEach(({ projeto: p, fatura: fat }) => linhas.push([
      p.idInterno || p.nome, p.cliente || '', fat.dataPrevista, fat.tipo === 'percentagem' ? '%' : (fat.tipo === 'rubricas' ? 'Rubricas' : 'Valor'),
      fat.tipo === 'percentagem' ? fat.percentagem : '', this.valorFatura(fat, p).toFixed(2),
      fat.emitida ? 'Sim' : 'Não', fat.dataEmissao || '', fat.emitidoPor || '', fat.numeroRegisto || ''
    ]));
    this.descarregarBlob(this.csvParaBlob(linhas), `Faturacao_${DateUtil.todayISO()}.csv`);
  },
  // Relatório de horas de UM projeto, pronto a entregar a um cliente para suportar uma fatura —
  // usa o Projeto e o período (De/Até) já escolhidos nos filtros de Faturação, exatamente o corte
  // de tempo de uma fatura. Só horas (sem valores monetários — quem define o valor faturado
  // continua a ser a própria Faturação, %/valor fixo, não este relatório). Agrupado por tarefa,
  // com subtotal de cada uma, e um resumo por consultor no fim. Entrega-se por impressão do
  // browser (mesmo mecanismo do "PDF" do Gantt) — ver a regra @media print em css/style.css.
  // Chamado a partir da Faturação (sem argumentos: usa os filtros de lá) ou do planeamento do
  // projeto (projetoIdArg + De/Até escolhidos no modal de abrirModalRelatorioHorasProjeto).
  abrirModalRelatorioHorasProjeto() {
    const p = this.projetoAtivo();
    if (!p || !this.possoEditarProjeto(p.id)) return;
    this.abrirModal(`Relatório de horas — ${p.nome}`, `
      <p class="hint">Deixa as datas vazias para incluir todo o histórico do projeto.</p>
      <div class="row-2">
        <label>De <input type="date" id="relHorasDe"></label>
        <label>Até <input type="date" id="relHorasAte"></label>
      </div>
      <button type="button" class="btn btn-primary" id="btnGerarRelHoras" style="margin-top:10px;">📄 Gerar relatório</button>`);
    document.getElementById('btnGerarRelHoras').addEventListener('click', () => {
      const de = document.getElementById('relHorasDe').value || null;
      const ate = document.getElementById('relHorasAte').value || null;
      this.fecharModal();
      this.abrirRelatorioHoras(p.id, de, ate);
    });
  },
  abrirRelatorioHoras(projetoIdArg, deArg, ateArg) {
    const e = this.els;
    const doModal = !!projetoIdArg;
    const projetoId = doModal ? projetoIdArg : e.fFatProjeto.value;
    if (!projetoId) { this.toast('Escolhe um projeto no filtro para gerar o relatório.'); return; }
    const p = this.state.projetos[projetoId];
    // Só Administrador, ou o Gestor DESTE projeto — nunca um Gestor de outro projeto, mesmo que
    // consiga chamar isto diretamente (a lista de projetos do filtro já só mostra os dele, isto é
    // só a defesa a mais, como em todo o Acompanhamento/Faturação).
    if (!p || !this.possoEditarProjeto(p.id)) return;
    const de = doModal ? (deArg || null) : (e.fFatDe.value || null);
    const ate = doModal ? (ateArg || null) : (e.fFatAte.value || null);
    const registos = this.state.registos.filter(r => {
      if (!this.registoPertenceAoProjeto(r, p)) return false;
      if (de && r.data < de) return false;
      if (ate && r.data > ate) return false;
      return true;
    }).sort((a, b) => a.data.localeCompare(b.data));
    if (!registos.length) { this.toast('Sem registos de horas neste projeto para o período escolhido.'); return; }

    const fmtHoras = (h) => h.toLocaleString('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
    const totalHoras = registos.reduce((s, r) => s + (parseFloat(r.horas) || 0), 0);
    const porPessoa = new Map();
    registos.forEach(r => porPessoa.set(r.pessoa, (porPessoa.get(r.pessoa) || 0) + (parseFloat(r.horas) || 0)));

    const periodoTexto = de && ate ? `${DateUtil.parseISO(de).toLocaleDateString('pt-PT')} a ${DateUtil.parseISO(ate).toLocaleDateString('pt-PT')}`
      : de ? `a partir de ${DateUtil.parseISO(de).toLocaleDateString('pt-PT')}`
      : ate ? `até ${DateUtil.parseISO(ate).toLocaleDateString('pt-PT')}`
      : 'todo o histórico';

    // "registos" já vem ordenado por data (ver o .sort acima, ao filtrar) — aqui é só listar linha
    // a linha, sem agrupar por tarefa como antes; a tarefa passa a ser mais uma coluna.
    const linhasRegistos = registos.map(r => `
      <tr>
        <td>${DateUtil.parseISO(r.data).toLocaleDateString('pt-PT')}</td>
        <td>${escapeHtml(r.pessoa)}</td>
        <td>${escapeHtml(this.nomeTarefaRegisto(r) || '—')}</td>
        <td style="text-align:right;">${fmtHoras(parseFloat(r.horas) || 0)}</td>
        <td>${escapeHtml(r.notas || '')}</td>
      </tr>`).join('');

    const linhasPessoas = [...porPessoa.entries()].sort((a, b) => b[1] - a[1]).map(([nome, horas]) => `
      <tr><td>${escapeHtml(nome)}</td><td style="text-align:right;">${fmtHoras(horas)}h</td></tr>`).join('');

    this.els.relatorioHorasContainer.innerHTML = `
      <div class="rh-cabecalho">
        <h1>Relatório de Horas</h1>
        <table class="rh-info">
          <tr><td>Cliente</td><td>${escapeHtml(p.cliente || '—')}</td></tr>
          <tr><td>Projeto</td><td>${escapeHtml(this.rotuloProjetoCompleto(p))}</td></tr>
          <tr><td>Período</td><td>${periodoTexto}</td></tr>
          <tr><td>Emitido em</td><td>${new Date().toLocaleDateString('pt-PT')}</td></tr>
        </table>
      </div>
      <table class="rh-tabela">
        <thead><tr><th>Data</th><th>Consultor</th><th>Tarefa do projeto</th><th style="text-align:right;">Horas</th><th>Notas</th></tr></thead>
        <tbody>${linhasRegistos}</tbody>
        <tfoot><tr class="rh-total"><td colspan="3">Total do período</td><td style="text-align:right;">${fmtHoras(totalHoras)}h</td><td></td></tr></tfoot>
      </table>
      <h3>Horas por consultor</h3>
      <table class="rh-tabela rh-resumo">
        <tbody>${linhasPessoas}</tbody>
      </table>`;
    document.body.classList.add('imprimindo-relatorio');
    window.print();
  },

  // ---------- Tab: Viaturas ----------
  // Requisitante é sempre quem está autenticado (pedido pessoal, sem "pedir em nome de outro").
  // A associação a um Projeto NÃO é obrigatória — um pedido pode em vez disso ser para uma destas
  // três atividades sem projeto (RESERVA_TIPOS_ATIVIDADE), com o "para quê" descrito na própria
  // Justificação (ver reservaTipoAssociacao/reservaProjetoWrap). Só quando é mesmo um Projeto é que
  // a escolha fica limitada aos que a pessoa está envolvida (meusProjetosEnvolvidos() — admin vê
  // todos), tal como no resto da app. Gestor de Projeto e Empresa/Evento são sugeridos ao escolher o
  // tipo/projeto (gestor da base de dados + cliente do projeto; nas atividades, o próprio requisitante
  // e em branco) e a pessoa pode sempre editá-los; Localidade vem do cliente do CRM e também se edita. Área/Unidade e Chefia vêm sempre da
  // equipa da pessoa (também só leitura, independente do tipo escolhido): "Área/Unidade" impressa
  // no Mapa de Despesas é, na prática, o Departamento da equipa (não o nome da equipa/área em si —
  // são níveis diferentes); "Chefia" é sempre o Diretor dessa equipa.
  RESERVA_TIPOS_ATIVIDADE: { comercial: 'Atividade Comercial', interna: 'Atividade Interna', outra: 'Outra' },
  novaReservaViaturaObj(dados) {
    return {
      id: crypto.randomUUID(),
      projetoId: dados.projetoId || null, projetoNome: dados.projetoNome || '',
      requisitanteId: dados.requisitanteId || null, requisitanteNome: dados.requisitanteNome || '',
      area: dados.area || '', chefia: dados.chefia || '', gestor: dados.gestor || '',
      justificacao: dados.justificacao || '',
      dataPedido: dados.dataPedido, dataInicio: dados.dataInicio, horaInicio: dados.horaInicio,
      dataFim: dados.dataFim, horaFim: dados.horaFim,
      nomeFicheiro: dados.nomeFicheiro || '',
      participantes: dados.participantes || [],
      criadoEm: new Date().toISOString()
    };
  },
  emailsViaturasConfigurados() {
    const c = this.state.configuracoes || {};
    return [c.emailViaturas1, c.emailViaturas2].map(x => (x || '').trim()).filter(Boolean);
  },
  renderFormReservaViatura() {
    const e = this.els;
    if (!e.formReservaViatura) return;
    const original = this.reservaEmAlteracao();
    // O requisitante é quem pede; ao alterar um pedido, continua a ser quem o fez (mesmo que altere outra pessoa).
    const recurso = this.requisitanteDoFormReserva();
    const equipa = recurso && recurso.equipaId ? this.state.equipas.find(eq => eq.id === recurso.equipaId) : null;
    const departamento = equipa && equipa.departamentoId ? this.state.departamentos.find(d => d.id === equipa.departamentoId) : null;
    const diretor = departamento && departamento.diretorId ? this.state.recursos.find(r => r.id === departamento.diretorId) : null;
    // Um projeto suspenso/fechado não aceita novos pedidos de viatura — o próprio ponto de o
    // suspender (ver possoEditarProjeto/projetosRegistoPermitidos, a mesma regra).
    const projetos = this.meusProjetosEnvolvidos().filter(p => p.ativo !== false);
    // O projeto do pedido que se está a alterar tem de continuar escolhível, mesmo não sendo um dos meus.
    const doPedido = original && original.projetoId ? this.state.projetos[original.projetoId] : null;
    if (doPedido && !projetos.some(p => p.id === doPedido.id)) projetos.push(doPedido);
    if (e.reservaRequisitanteInfo) e.reservaRequisitanteInfo.textContent = original ? original.requisitanteNome : (recurso ? recurso.nome : '—');
    // "Área/Unidade" impressa = nome do Departamento da equipa/unidade da pessoa; "Chefia" = Diretor
    // desse departamento. Ambos só leitura, tal como o Gestor de Projeto abaixo.
    e.reservaArea.value = (original && original.area) || (departamento ? departamento.nome : '');
    e.reservaChefia.value = (original && original.chefia) || (diretor ? diretor.nome : '');
    this.mostrarModoReserva(original);
    const valorAtual = e.reservaProjeto.value;
    e.reservaProjeto.innerHTML = '<option value="">Seleciona…</option>' +
      projetos.slice().sort((a, b) => this.compararProjetos(a, b)).map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(this.rotuloProjetoCompleto(p))}</option>`).join('');
    e.reservaProjeto.value = projetos.some(p => p.id === valorAtual) ? valorAtual : '';
    // Gestor e Empresa/Evento NÃO se repreenchem aqui (isto corre a cada render e apagava o que a
    // pessoa editou) — só ao mudar o tipo ou o projeto (ver preencherAutomaticosReserva).

    // "Projeto" (e o Gestor associado) só aparece e só é obrigatório quando "Associar a" = Projeto —
    // para as outras três opções o pedido não tem projeto nenhum, e o "para quê" fica todo na
    // Justificação (ver reservaJustificacaoHint, e a leitura do tipo em submeterFormReservaViatura).
    const tipo = e.reservaTipoAssociacao ? e.reservaTipoAssociacao.value : 'projeto';
    const ehProjeto = tipo === 'projeto';
    if (e.reservaProjetoWrap) e.reservaProjetoWrap.style.display = ehProjeto ? '' : 'none';
    e.reservaProjeto.required = ehProjeto;
    if (e.reservaJustificacaoHint) {
      e.reservaJustificacaoHint.textContent = (ehProjeto || !tipo) ? '' :
        `— descreve aqui do que se trata esta ${this.RESERVA_TIPOS_ATIVIDADE[tipo].toLowerCase()}`;
    }
    if (e.reservaEmpresaHint) e.reservaEmpresaHint.textContent = ehProjeto ? '(cliente do projeto; podes editar)' : '(procura ou escreve)';

    const semAcesso = !original && (!recurso || !e.reservaArea.value || !e.reservaChefia.value);
    if (e.reservaMsg && original && e.reservaMsg.style.color === 'var(--vermelho)') e.reservaMsg.textContent = '';
    if (e.reservaMsg && !original && (!e.reservaMsg.textContent || e.reservaMsg.style.color === 'var(--vermelho)')) {
      if (!recurso) { e.reservaMsg.style.color = 'var(--vermelho)'; e.reservaMsg.textContent = 'A tua conta ainda não está associada a um consultor — contacta o administrador.'; }
      else if (!e.reservaArea.value) { e.reservaMsg.style.color = 'var(--vermelho)'; e.reservaMsg.textContent = 'A tua equipa não está associada a nenhum departamento — contacta o administrador.'; }
      else if (!e.reservaChefia.value) { e.reservaMsg.style.color = 'var(--vermelho)'; e.reservaMsg.textContent = 'O teu departamento não tem Diretor definido — contacta o administrador.'; }
      // Não bloqueia (a pessoa pode sempre optar por uma atividade sem projeto) — só avisa enquanto
      // "Projeto" continuar por escolher ou selecionado sem ela ter nenhum projeto disponível.
      else if (!projetos.length && (ehProjeto || !tipo)) { e.reservaMsg.style.color = 'var(--vermelho)'; e.reservaMsg.textContent = 'Não estás associado a nenhum projeto — escolhe "Atividade Comercial/Interna/Outra" em "Associar a", ou contacta o administrador se devias ter um projeto.'; }
      else { e.reservaMsg.textContent = ''; }
    }
    e.formReservaViatura.querySelectorAll('input,select,textarea,button').forEach(c => { c.disabled = semAcesso; });
    if (!e.reservaDataPedido.value) e.reservaDataPedido.value = DateUtil.todayISO();
    ReservaPessoas.mostrar();
  },
  // Valores sugeridos ao escolher o tipo ou o projeto — sempre editáveis depois:
  //  - Projeto: Gestor = o que consta na base de dados; Empresa = cliente do projeto.
  //  - Atividade comercial/interna/outra: Gestor = o próprio requisitante; Empresa/Evento em branco
  //    para a pessoa indicar o cliente ou evento a que vai.
  //  - Localidade: a do cliente, quando ele existe no CRM (ver js/reserva-clientes.js).
  preencherAutomaticosReserva() {
    const e = this.els;
    const tipo = e.reservaTipoAssociacao ? e.reservaTipoAssociacao.value : '';
    const recurso = this.requisitanteDoFormReserva();
    const p = tipo === 'projeto' ? this.state.projetos[e.reservaProjeto.value] : null;
    if (tipo === 'projeto') {
      e.reservaGestor.value = p ? this.nomesGestoresProjeto(p, '') : '';
      e.reservaEmpresa.value = p && p.cliente ? p.cliente : '';
    } else {
      e.reservaGestor.value = tipo && recurso ? recurso.nome : '';
      e.reservaEmpresa.value = '';
    }
    ReservaClientes.doProjeto(p ? p.contaId : null);
  },
  // ---------- Alterar um pedido já enviado ----------
  reservaEmAlteracaoId: null,
  // O pedido que está no formulário para ser alterado (null = pedido novo). Se entretanto desapareceu, ou deixei de o poder
  // ver, o formulário volta a pedido novo.
  reservaEmAlteracao() {
    if (!this.reservaEmAlteracaoId) return null;
    const r = this.state.reservasViatura.find(x => x.id === this.reservaEmAlteracaoId);
    if (r && this.possoAlterarReservaViatura(r)) return r;
    this.reservaEmAlteracaoId = null;
    return null;
  },
  requisitanteDoFormReserva() {
    const original = this.reservaEmAlteracao();
    const id = original ? original.requisitanteId : this.perfilAtual()?.recursoId;
    return this.state.recursos.find(r => r.id === id) || null;
  },
  mostrarModoReserva(original) {
    const aviso = document.getElementById('reservaAlteracaoAviso');
    if (aviso) {
      aviso.style.display = original ? '' : 'none';
      if (original) {
        const dia = iso => DateUtil.formatShort(DateUtil.parseISO(iso));
        document.getElementById('reservaAlteracaoTexto').textContent =
          `Estás a alterar o pedido de ${original.requisitanteNome} — ${original.projetoNome}, de ${dia(original.dataInicio)} ${original.horaInicio} a ${dia(original.dataFim)} ${original.horaFim}.`;
      }
    }
    this.els.btnReservaViatura.textContent = original ? 'Guardar Alteração e Voltar a Enviar' : 'Gerar Excel e Enviar por Email';
  },
  // Põe um pedido do histórico no formulário. A data do pedido passa a ser a de hoje (é um novo envio), mas pode mudar-se.
  alterarReservaViatura(id) {
    const e = this.els;
    const r = this.state.reservasViatura.find(x => x.id === id);
    if (!r || !this.possoAlterarReservaViatura(r)) return;
    this.irParaAba('viaturas');
    this.reservaEmAlteracaoId = id;
    e.formReservaViatura.reset();
    e.reservaMsg.textContent = '';
    const tipoSemProjeto = Object.keys(this.RESERVA_TIPOS_ATIVIDADE).find(k => this.RESERVA_TIPOS_ATIVIDADE[k] === r.projetoNome) || '';
    // Um projeto entretanto eliminado deixa o "Associar a" por escolher.
    e.reservaTipoAssociacao.value = r.projetoId && this.state.projetos[r.projetoId] ? 'projeto' : tipoSemProjeto;
    this.renderFormReservaViatura();   // cria a lista de projetos já com o do pedido
    e.reservaProjeto.value = r.projetoId || '';
    const j = ReservaViatura.decomporJustificacao(r.justificacao);
    e.reservaGestor.value = r.gestor || '';
    e.reservaEmpresa.value = j.empresa;
    e.reservaLocalidade.value = j.localidade;
    e.reservaJustificacao.value = j.texto;
    e.reservaDistanciaKm.value = j.distanciaKm;
    ReservaPessoas.carregar(r.participantes, j.numPessoas);
    e.reservaDataPedido.value = DateUtil.todayISO();
    e.reservaDataInicio.value = r.dataInicio || '';
    e.reservaHoraInicio.value = r.horaInicio || '';
    e.reservaDataFim.value = r.dataFim || '';
    e.reservaHoraFim.value = r.horaFim || '';
    ReservaClientes.reiniciar();
    this.renderTabelaReservasViatura();
    e.formReservaViatura.scrollIntoView({ behavior: 'smooth', block: 'start' });
    e.reservaJustificacao.focus({ preventScroll: true });
  },
  cancelarAlteracaoReserva() {
    const e = this.els;
    this.reservaEmAlteracaoId = null;
    e.formReservaViatura.reset();
    ReservaClientes.reiniciar();
    ReservaPessoas.reiniciar();
    e.reservaMsg.textContent = '';
    e.reservaDataPedido.value = DateUtil.todayISO();
    this.renderFormReservaViatura();
    this.renderTabelaReservasViatura();
  },
  async submeterFormReservaViatura() {
    const e = this.els;
    const original = this.reservaEmAlteracao();
    const recurso = this.requisitanteDoFormReserva();
    const requisitante = original ? { id: original.requisitanteId, nome: original.requisitanteNome }
      : (recurso ? { id: recurso.id, nome: recurso.nome } : null);
    const tipo = e.reservaTipoAssociacao ? e.reservaTipoAssociacao.value : 'projeto';
    const ehProjeto = tipo === 'projeto';
    const projeto = ehProjeto ? this.state.projetos[e.reservaProjeto.value] : null;
    const textoJustificacao = e.reservaJustificacao.value.trim();
    const distanciaKm = e.reservaDistanciaKm.value.trim();
    const empresa = e.reservaEmpresa.value.trim();
    const localidade = e.reservaLocalidade.value.trim();
    // Nº de pessoas na viatura (por omissão 1): inteiro >= 1. Também vai para a Justificação.
    const numPessoas = Math.floor(Number(e.reservaNumPessoas.value));
    // Sem projeto (uma das três atividades — RESERVA_TIPOS_ATIVIDADE), é o próprio tipo que ocupa o
    // lugar onde normalmente iria o nome do projeto (célula F15 do Mapa de Despesas); a Justificação,
    // escrita pela pessoa, é que explica do que se trata em concreto (ver reservaJustificacaoHint).
    const rotuloAssociacao = ehProjeto
      ? (projeto ? `${projeto.idInterno ? projeto.idInterno + ' - ' : ''}${projeto.nome}` : '')
      : (this.RESERVA_TIPOS_ATIVIDADE[tipo] || '');
    // A empresa/evento, a localidade e a distância (ida e volta) não são campos próprios no Mapa de
    // Despesas oficial — juntam-se à Justificação, com hífenes, porque é essa a única célula de
    // texto livre do template.
    const dados = {
      area: e.reservaArea.value.trim(),
      requisitante: requisitante ? requisitante.nome : '',
      chefia: e.reservaChefia.value.trim(),
      // Num projeto vem sugerido o gestor da base de dados; nas atividades, o próprio requisitante.
      // Em ambos os casos a pessoa pode ter editado o campo, por isso lê-se sempre o que lá está.
      gestor: e.reservaGestor.value.trim(),
      projeto: rotuloAssociacao,
      justificacao: ReservaViatura.comporJustificacao({ texto: textoJustificacao, empresa, localidade, distanciaKm, numPessoas }),
      data_pedido: e.reservaDataPedido.value,
      data_inicio: e.reservaDataInicio.value,
      hora_inicio: e.reservaHoraInicio.value,
      data_fim: e.reservaDataFim.value,
      hora_fim: e.reservaHoraFim.value
    };
    if (!requisitante) { this.toast('A tua conta ainda não está associada a um consultor.'); return; }
    const porJuntar = document.getElementById('reservaPessoaProcura').value.trim();
    if (porJuntar) { this.toast(`«${porJuntar}» não foi adicionado: escolhe a pessoa na lista ou apaga o texto.`); return; }
    const participantes = ReservaPessoas.escolhidas.filter(p => p.id !== requisitante.id).map(p => ({ id: p.id, nome: p.nome }));
    if (!Number.isFinite(numPessoas) || numPessoas < 1) { this.toast('Indica quantas pessoas vão na viatura (mínimo 1).'); return; }
    if (!tipo) { this.toast('Escolhe a que associar este pedido, em "Associar a".'); return; }
    if (ehProjeto && !projeto) { this.toast('Escolhe o projeto.'); return; }
    if (!dados.area || !dados.chefia || !textoJustificacao || !empresa || !localidade || !distanciaKm || !dados.data_pedido || !dados.data_inicio || !dados.hora_inicio || !dados.data_fim || !dados.hora_fim) {
      this.toast('Preenche todos os campos obrigatórios (*).'); return;
    }
    if (dados.data_fim < dados.data_inicio || (dados.data_fim === dados.data_inicio && dados.hora_fim <= dados.hora_inicio)) {
      this.toast('A data/hora de fim tem de ser depois da data/hora de início.'); return;
    }
    e.btnReservaViatura.disabled = true;
    e.reservaMsg.style.color = 'var(--cinza-500)';
    e.reservaMsg.textContent = 'A gerar o Excel…';
    try {
      const { blob, nomeFicheiro } = await ReservaViatura.gerarBlob(dados);
      this.descarregarBlob(blob, nomeFicheiro);

      const reserva = this.novaReservaViaturaObj({
        projetoId: ehProjeto && projeto ? projeto.id : null, projetoNome: rotuloAssociacao,
        requisitanteId: requisitante.id, requisitanteNome: requisitante.nome,
        area: dados.area, chefia: dados.chefia, gestor: dados.gestor, justificacao: dados.justificacao,
        dataPedido: dados.data_pedido, dataInicio: dados.data_inicio, horaInicio: dados.hora_inicio,
        dataFim: dados.data_fim, horaFim: dados.hora_fim, nomeFicheiro, participantes
      });
      let opcoesEmail = {};
      if (original) {
        // Substitui o pedido no histórico (mesmo id e mesma data de criação). Procura-se de novo: os dados podem ter sido
        // atualizados enquanto o Excel era gerado.
        const i = this.state.reservasViatura.findIndex(r => r.id === original.id);
        if (i < 0) throw new Error('o pedido que estavas a alterar já não existe.');
        const anterior = this.state.reservasViatura[i];
        this.state.reservasViatura[i] = Object.assign(reserva, { id: anterior.id, criadoEm: anterior.criadoEm });
        const eu = this.state.recursos.find(r => r.id === this.perfilAtual()?.recursoId);
        opcoesEmail = { anterior, alteradoPor: eu && eu.id !== requisitante.id ? eu.nome : '' };
        this.reservaEmAlteracaoId = null;
      } else {
        this.state.reservasViatura.push(reserva);
      }
      this.persist();
      this.renderTabelaReservasViatura();

      const feito = original ? 'Pedido alterado. ' : '';
      const emails = this.emailsViaturasConfigurados();
      const semEmail = ReservaPessoas.emails(participantes, this.state.recursos).semEmail;
      const emCopia = ReservaPessoas.juntar(participantes.map(p => p.nome).filter(n => !semEmail.includes(n)));
      const faltaAvisar = semEmail.length ? ` Sem email registado: ${ReservaPessoas.juntar(semEmail)} — avisa à parte.` : '';
      if (emails.length) {
        this.abrirEmailReservaViatura(dados, nomeFicheiro, emails, Object.assign({ participantes }, opcoesEmail));
        e.reservaMsg.textContent = `${feito}Excel descarregado (${nomeFicheiro}). A abrir o email${emCopia ? `, com ${emCopia} em conhecimento` : ''} — não te esqueças de anexar o ficheiro antes de enviar.${faltaAvisar}`;
      } else {
        e.reservaMsg.textContent = `${feito}Excel descarregado (${nomeFicheiro}). Não há emails da equipa de viaturas configurados (o Administrador configura em "⚙ Definições") — envia o ficheiro manualmente${emCopia ? `, com ${emCopia} em conhecimento` : ''}.${faltaAvisar}`;
      }
      e.reservaMsg.style.color = 'var(--verde)';
      e.formReservaViatura.reset();
      ReservaClientes.reiniciar();
      ReservaPessoas.reiniciar();
      e.reservaDataPedido.value = DateUtil.todayISO();
      this.renderFormReservaViatura();
    } catch (err) {
      console.error(err);
      e.reservaMsg.style.color = 'var(--vermelho)';
      e.reservaMsg.textContent = 'Erro ao gerar o Excel: ' + err.message;
    } finally {
      e.btnReservaViatura.disabled = false;
    }
  },
  // mailto: nunca consegue anexar ficheiros (limitação da própria plataforma web) — por isso o
  // Excel já foi descarregado antes disto ser chamado, e o corpo do email pede explicitamente
  // para o anexar à mão. É a aproximação mais próxima possível de "abrir o Outlook com tudo
  // pronto" sem precisar de nenhuma extensão de browser nem de automação do lado do servidor.
  // "opts.anterior" = o pedido que este substitui: o email diz que é uma alteração e qual era, para a equipa de viaturas
  // não o contar como uma segunda reserva. "opts.alteradoPor" = quem alterou, se não foi o requisitante.
  // Quem vai na viatura além do requisitante ("opts.participantes") segue em conhecimento (cc).
  abrirEmailReservaViatura(dados, nomeFicheiro, emails, opts) {
    window.location.href = this.urlEmailReservaViatura(dados, nomeFicheiro, emails, opts);
  },
  urlEmailReservaViatura(dados, nomeFicheiro, emails, opts) {
    const { anterior, alteradoPor, participantes } = opts || {};
    const dia = iso => DateUtil.formatShort(DateUtil.parseISO(iso));
    const assunto = `${anterior ? 'ALTERAÇÃO — ' : ''}Reserva de Viatura — ${dados.projeto} — ${dia(dados.data_inicio)}`;
    const corpo = [
      ...(anterior ? [
        'Alteração a um pedido de reserva de viatura já enviado — substitui o anterior.',
        `Pedido anterior (de ${dia(anterior.dataPedido)}): ${anterior.projetoNome}, de ${dia(anterior.dataInicio)} ${anterior.horaInicio} até ${dia(anterior.dataFim)} ${anterior.horaFim}`,
        ...(alteradoPor ? [`Alterado por: ${alteradoPor}`] : []), '',
        'Pedido atualizado:', ''
      ] : ['Pedido de reserva de viatura:', '']),
      `Projeto/Atividade: ${dados.projeto}`,
      `Requisitante: ${dados.requisitante}`,
      ...(participantes && participantes.length ? [`Também vão: ${participantes.map(p => p.nome).join(', ')}`] : []),
      `De: ${DateUtil.formatShort(DateUtil.parseISO(dados.data_inicio))} ${dados.hora_inicio}`,
      `Até: ${DateUtil.formatShort(DateUtil.parseISO(dados.data_fim))} ${dados.hora_fim}`,
      `Justificação: ${dados.justificacao}`, '',
      `⚠ Anexa o ficheiro "${nomeFicheiro}" (acabou de ser descarregado) antes de enviares este email.`
    ].join('\n');
    const copia = ReservaPessoas.emails(participantes, this.state.recursos).emails.filter(x => !emails.includes(x))
      .map(x => encodeURIComponent(x).replace(/%40/g, '@'));
    return `mailto:${emails.join(',')}?${copia.length ? `cc=${copia.join(',')}&` : ''}subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
  },
  // Posso alterar este pedido? Admin todos. Depois, três canais independentes: (1) fui eu que pedi; (2) sou team leader da
  // equipa do requisitante — a minha equipa em qualquer projeto; (3) sou gestor do projeto associado ao pedido — só os
  // pedidos DESSE projeto, mesmo que o requisitante também trabalhe noutros que eu não giro.
  possoAlterarReservaViatura(reserva) {
    if (this.souAdmin()) return true;
    const meuRecursoId = this.perfilAtual()?.recursoId;
    if (meuRecursoId && reserva.requisitanteId === meuRecursoId) return true;
    const requisitante = this.state.recursos.find(r => r.id === reserva.requisitanteId);
    if (requisitante && this.souLiderDe(requisitante.equipaId)) return true;
    if (reserva.projetoId && this.souGestorDe(reserva.projetoId)) return true;
    return false;
  },
  // Vejo os que posso alterar e aqueles em que vou na viatura (esses só para consulta).
  possoVerReservaViatura(reserva) {
    if (this.possoAlterarReservaViatura(reserva)) return true;
    const meuRecursoId = this.perfilAtual()?.recursoId;
    return !!meuRecursoId && (reserva.participantes || []).some(p => p.id === meuRecursoId);
  },
  // ---------- Histórico de pedidos ----------
  filtrosReservas: null, // ver js/reserva-historico.js
  renderTabelaReservasViatura() {
    const e = this.els;
    if (!e.corpoTabelaReservasViatura) return;
    const admin = this.souAdmin();
    const ctx = {
      projetos: this.state.projetos, recursos: this.state.recursos, equipas: this.state.equipas,
      decompor: j => ReservaViatura.decomporJustificacao(j), rotuloProjeto: p => this.rotuloProjetoCompleto(p)
    };
    const todas = this.state.reservasViatura.filter(r => this.possoVerReservaViatura(r)).map(r => ReservaHistorico.linha(r, ctx));
    const opcoes = ReservaHistorico.opcoes(todas, this.filtrosReservas || ReservaHistorico.vazios(), { departamentos: this.state.departamentos, equipas: this.state.equipas });
    this.filtrosReservas = opcoes.filtros;
    this.renderFiltrosReservas(opcoes);
    const lista = this.aplicarOrdenacaoTabela('tabelaReservasViatura', ReservaHistorico.filtrar(todas, opcoes.filtros), (l, campo) => {
      const r = l.r;
      switch (campo) {
        case 'dataPedido': return r.dataPedido || '';
        case 'requisitante': return (r.requisitanteNome || '').toLowerCase();
        case 'cliente': return l.empresa.toLowerCase();
        case 'projeto': return l.projetoRotulo.toLowerCase();
        case 'inicio': return `${r.dataInicio || ''} ${r.horaInicio || ''}`;
        case 'fim': return `${r.dataFim || ''} ${r.horaFim || ''}`;
        case 'justificacao': return (r.justificacao || '').toLowerCase();
        default: return r.criadoEm || '';
      }
    });
    const contagem = document.getElementById('reservasContagem');
    if (contagem) {
      const pedidos = n => n === 1 ? '1 pedido' : `${n} pedidos`;
      contagem.textContent = !todas.length ? '' : lista.length === todas.length ? pedidos(todas.length) : `${lista.length} de ${pedidos(todas.length)}`;
    }
    e.corpoTabelaReservasViatura.innerHTML = '';
    if (!lista.length) {
      e.corpoTabelaReservasViatura.innerHTML = `<tr class="empty-row"><td colspan="8" style="text-align:center;color:var(--cinza-500);padding:20px">${todas.length ? 'Nenhum pedido com estes filtros.' : 'Ainda não há pedidos de reserva de viatura.'}</td></tr>`;
      return;
    }
    const dia = iso => escapeHtml(DateUtil.formatShort(DateUtil.parseISO(iso)));
    lista.forEach(l => {
      const r = l.r, alterar = this.possoAlterarReservaViatura(r);
      const vao = (r.participantes || []).map(p => p.nome);
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${dia(r.dataPedido)}</td>
        <td>${escapeHtml(r.requisitanteNome)}${vao.length ? `<div class="nota-celula">com ${escapeHtml(ReservaPessoas.juntar(vao))}</div>` : ''}</td>
        <td>${escapeHtml(l.empresa || '—')}${l.localidade ? `<div class="nota-celula">${escapeHtml(l.localidade)}</div>` : ''}</td>
        <td>${escapeHtml(l.projetoRotulo)}</td>
        <td>${dia(r.dataInicio)} ${escapeHtml(r.horaInicio)}</td>
        <td>${dia(r.dataFim)} ${escapeHtml(r.horaFim)}</td>
        <td>${escapeHtml(r.justificacao)}</td>
        <td class="col-acoes">${alterar ? '<button type="button" class="btn-icon" data-reserva="alterar" title="Alterar e voltar a enviar" aria-label="Alterar e voltar a enviar">✏️</button>' : ''}${admin ? '<button type="button" class="btn-icon" data-reserva="eliminar" title="Eliminar" aria-label="Eliminar">🗑</button>' : ''}</td>`;
      if (r.id === this.reservaEmAlteracaoId) tr.classList.add('linha-em-alteracao');
      const bAlterar = tr.querySelector('[data-reserva="alterar"]'), bEliminar = tr.querySelector('[data-reserva="eliminar"]');
      if (bAlterar) bAlterar.addEventListener('click', () => this.alterarReservaViatura(r.id));
      if (bEliminar) bEliminar.addEventListener('click', () => this.eliminarReservaViatura(r.id));
      e.corpoTabelaReservasViatura.appendChild(tr);
    });
  },
  renderFiltrosReservas(opcoes) {
    const caixa = document.getElementById('filtrosReservas');
    if (!caixa) return;
    const todos = { cliente: 'Todos', projeto: 'Todos', departamento: 'Todos', equipa: 'Todas', requisitante: 'Todas' };
    caixa.querySelectorAll('[data-filtro]').forEach(c => {
      const campo = c.dataset.filtro;
      if (c.tagName === 'SELECT') {
        c.innerHTML = `<option value="">${todos[campo]}</option>` +
          opcoes[campo].map(o => `<option value="${escapeAttr(o.valor)}">${escapeHtml(o.rotulo)}</option>`).join('');
      }
      if (c.value !== opcoes.filtros[campo]) c.value = opcoes.filtros[campo]; // sem mexer numa data a meio de escrever
    });
    document.getElementById('btnLimparFiltrosReservas').disabled = !ReservaHistorico.temFiltros(opcoes.filtros);
  },
  ligarHistoricoReservas() {
    const caixa = document.getElementById('filtrosReservas');
    if (!caixa) return;
    caixa.addEventListener('change', ev => {
      const c = ev.target.closest('[data-filtro]');
      if (!c) return;
      this.filtrosReservas = Object.assign(this.filtrosReservas || ReservaHistorico.vazios(), { [c.dataset.filtro]: c.value });
      this.renderTabelaReservasViatura();
    });
    document.getElementById('btnLimparFiltrosReservas').addEventListener('click', () => {
      this.filtrosReservas = null;
      this.renderTabelaReservasViatura();
    });
    document.getElementById('btnNovoPedidoViatura').addEventListener('click', () => {
      if (this.reservaEmAlteracaoId) this.cancelarAlteracaoReserva();
      this.irParaAba('viaturas');
    });
  },
  eliminarReservaViatura(id) {
    if (!this.souAdmin()) return;
    if (!confirm('Eliminar este pedido do histórico? Isto não cancela nada junto da equipa de viaturas, só remove o registo da app.')) return;
    this.state.reservasViatura = this.state.reservasViatura.filter(r => r.id !== id);
    this.persist();
    if (id === this.reservaEmAlteracaoId) this.cancelarAlteracaoReserva();
    else this.renderTabelaReservasViatura();
  },

  // ---------- Tab: Acompanhamento (pontos de situação + next steps) ----------
  // O projeto aberto aqui é PRÓPRIO deste separador (acompanhamentoProjetoId), independente do
  // projeto ativo no Gantt — permite trabalhar vários projetos do mesmo Gestor sem ir mudar o
  // projeto ativo lá, exatamente o fluxo de uma reunião de acompanhamento (escolher o Gestor,
  // depois o projeto, repetir para outro projeto do mesmo Gestor sem sair daqui).
  //
  // "reuniaoAtiva" (data + feedback) é só estado de sessão do browser, nunca gravado à parte —
  // serve de valores por omissão para o botão "+ Ponto de Situação" (ver criarPontoSituacao), que
  // é a ÚNICA forma de criar um Ponto de Situação: nunca é criado sozinho.
  //
  // Pontos de situação: só o Administrador cria (pelo botão); qualquer um pode editar o
  // feedback/data depois (mesma regra de sempre). Next steps:
  // Administrador e Gestor do projeto podem criar — sempre através do modal (nunca ficam sem
  // tarefa ligada: ou já existe uma que sirva, ou cria-se logo uma nova a partir da descrição, ver
  // abrirModalNovoProximoPasso) — e cada um só edita/apaga os que criou, exceto o Administrador
  // que pode editar/apagar qualquer um (ver podeEditarProximoPasso/podeEliminarProximoPasso).
  projetoAcompanhamento() {
    return this.state.projetos[this.acompanhamentoProjetoId] || null;
  },
  // A lista de Next Steps em baixo acompanha o Gestor/Projeto escolhidos aqui em cima (os
  // dropdowns dela continuam a poder alargar a seleção a mais gestores/projetos).
  selecionarGestorAcompanhamento(gestorId) {
    this.acompanhamentoGestorId = gestorId;
    const pAtual = this.projetoAcompanhamento();
    if (!pAtual || !this.ehGestorDoProjeto(pAtual, gestorId)) this.acompanhamentoProjetoId = '';
    this.filtrosNextSteps.gestores = gestorId ? [gestorId] : [];
    this.filtrosNextSteps.projetos = [];
    this.renderAcompanhamento();
  },
  selecionarProjetoAcompanhamento(projetoId) {
    this.acompanhamentoProjetoId = projetoId;
    const p = this.projetoAcompanhamento();
    if (p) {
      // Com vários gestores, mantém-se o que já está escolhido se gere este projeto (senão, o principal).
      const atual = this.acompanhamentoGestorId;
      this.filtrosNextSteps.gestores = this.ehGestorDoProjeto(p, atual) ? [atual] : (p.gestorId ? [p.gestorId] : []);
      this.filtrosNextSteps.projetos = [p.id];
    }
    else this.filtrosNextSteps.projetos = [];
    this.renderAcompanhamento();
  },
  // Data/feedback da reunião: só ficam guardados em memória até se clicar em "+ Ponto de
  // Situação" — nunca criam nem alteram nada sozinhos.
  atualizarReuniaoAtiva(campo, valor) {
    if (campo === 'data' && valor && !this.anoDataPlausivel(valor)) return;
    this.reuniaoAtiva[campo] = valor;
  },
  // Ponto de Situação a que um novo next step fica associado: o da data da reunião, senão o mais
  // recente do projeto (ou null se ainda não há nenhum — cria-se com o botão, nunca sozinho).
  pontoSituacaoDaReuniao(p) {
    const data = this.reuniaoAtiva.data || DateUtil.todayISO();
    const ordenados = [...p.pontosSituacao].sort((a, b) => a.data.localeCompare(b.data) || a.criadoEm.localeCompare(b.criadoEm));
    return p.pontosSituacao.find(x => x.data === data) || ordenados[ordenados.length - 1] || null;
  },
  criarPontoSituacao() {
    if (!this.souAdmin()) return;
    const p = this.projetoAcompanhamento();
    if (!p) return;
    const data = this.reuniaoAtiva.data || DateUtil.todayISO();
    if (p.pontosSituacao.some(x => x.data === data)) { this.toast('Já existe um Ponto de Situação neste projeto nessa data.'); return; }
    const ps = this.novoPontoSituacaoObj(this.reuniaoAtiva.feedback, this.perfilAtual()?.recursoId);
    ps.data = data;
    p.pontosSituacao.push(ps);
    this.persist();
    this.renderAcompanhamento();
    this.toast('Ponto de Situação criado.');
  },
  atualizarPontoSituacao(id, campo, valor) {
    if (!this.souAdmin()) return;
    const p = this.projetoAcompanhamento();
    const ps = p && p.pontosSituacao.find(x => x.id === id);
    if (!ps) return;
    if (campo === 'data' && !this.anoDataPlausivel(valor)) return;
    ps[campo] = valor;
    this.persist();
    this.renderAcompanhamento();
  },
  eliminarPontoSituacao(id) {
    if (!this.souAdmin()) return;
    const p = this.projetoAcompanhamento();
    if (!p || !confirm('Eliminar este ponto de situação?')) return;
    p.pontosSituacao = p.pontosSituacao.filter(x => x.id !== id);
    this.persist();
    this.renderAcompanhamento();
  },
  // Um next step é sempre criado através deste modal — nunca fica sem tarefa ligada: ou já existe
  // uma que sirva (escolhe-se), ou cria-se logo uma nova a partir da descrição. Se um responsável
  // for escolhido, pode logo indicar-se quantas horas se prevê que ele vá dedicar — grava
  // diretamente em alocacoesHoras da tarefa, exatamente como "Associar consultores" no Gantt.
  abrirModalNovoProximoPasso() {
    const p = this.projetoAcompanhamento();
    if (!p || !this.possoEditarProjeto(p.id)) return;
    const ps = this.pontoSituacaoDaReuniao(p);
    if (!ps) { this.toast('Este projeto ainda não tem nenhum Ponto de Situação — cria primeiro um com o botão "+ Ponto de Situação" (ou pede a um Administrador).'); return; }
    const tarefasFolha = this.flatten(p).filter(x => !this.temFilhos(p, x.tarefa.id)).map(x => x.tarefa);
    // Nome COM a cadeia de tarefas-pai (ver rotuloTarefaComPai) — sem isto, duas tarefas com o
    // mesmo nome em sessões/fases diferentes (ex.: "Reconhecimento de Processos" em duas sessões)
    // ficavam indistinguíveis nesta lista, e não dava para perceber onde se estava mesmo a alocar.
    const opcoesTarefa = tarefasFolha.map(t => `<option value="${t.id}">${escapeHtml(this.rotuloTarefaComPai(p, t))}</option>`).join('');
    const consultores = this.recursosAtivos(this.consultoresDoProjeto(p));
    const opcoesResponsavel = '<option value="">— Sem responsável —</option>' + consultores.map(r => `<option value="${r.id}">${escapeHtml(r.nome)}</option>`).join('');
    const temTarefas = tarefasFolha.length > 0;
    const html = `
      <label><span class="rotulo-campo"><span class="obrig">*</span> Descrição</span>
        <input type="text" id="npDescricao" placeholder="O que precisa de acontecer?">
      </label>
      <div class="row-2" style="margin-top:10px;align-items:center;">
        <label style="display:flex;align-items:center;gap:6px;font-weight:400;">
          <input type="radio" name="npTarefaModo" value="existente" ${temTarefas ? 'checked' : 'disabled'}> Tarefa existente
        </label>
        <label style="display:flex;align-items:center;gap:6px;font-weight:400;">
          <input type="radio" name="npTarefaModo" value="nova" ${temTarefas ? '' : 'checked'}> + Nova tarefa
        </label>
      </div>
      <div id="npTarefaExistenteWrap" style="margin-top:6px;${temTarefas ? '' : 'display:none;'}">
        <label>Tarefa <select id="npTarefaId">${opcoesTarefa}</select></label>
      </div>
      <div id="npTarefaNovaWrap" style="margin-top:6px;${temTarefas ? 'display:none;' : ''}">
        <label>Nome da nova tarefa <input type="text" id="npTarefaNome" placeholder="Por omissão, usa a descrição"></label>
      </div>
      <div class="row-2" style="margin-top:10px;">
        <label>Responsável <select id="npResponsavel">${opcoesResponsavel}</select></label>
        <label>Data prevista <input type="date" id="npDataPrevista" value="${DateUtil.todayISO()}"></label>
      </div>
      <label id="npHorasWrap" style="margin-top:10px;display:none;"><span class="rotulo-campo"><span class="obrig">*</span> Horas previstas para o responsável</span> <input type="number" id="npHoras" min="0.25" step="0.25" placeholder="ex.: 4"></label>
      <p class="hint" style="margin-top:12px;">Fica associado ao Ponto de Situação de ${DateUtil.formatShort(DateUtil.parseISO(ps.data))}${ps.feedback ? ' — ' + escapeHtml(ps.feedback.slice(0, 60)) : ''}.</p>
      <div class="barra-guardar sem-estado"><button type="button" class="btn btn-primary" id="btnCriarNovoPasso" data-guardar>Criar Next Step</button></div>`;
    this.abrirModal(`Novo Next Step — ${p.nome}`, html);
    const wrapExistente = document.getElementById('npTarefaExistenteWrap');
    const wrapNova = document.getElementById('npTarefaNovaWrap');
    this.els.modalCorpo.querySelectorAll('input[name="npTarefaModo"]').forEach(r => r.addEventListener('change', () => {
      const modo = this.els.modalCorpo.querySelector('input[name="npTarefaModo"]:checked').value;
      wrapExistente.style.display = modo === 'existente' ? '' : 'none';
      wrapNova.style.display = modo === 'nova' ? '' : 'none';
    }));
    const selResp = document.getElementById('npResponsavel');
    const horasWrap = document.getElementById('npHorasWrap');
    selResp.addEventListener('change', () => { horasWrap.style.display = selResp.value ? '' : 'none'; });
    document.getElementById('btnCriarNovoPasso').addEventListener('click', () => this.criarProximoPassoDoModal(p.id, ps.id));
  },
  criarProximoPassoDoModal(projetoId, pontoSituacaoId) {
    const p = this.state.projetos[projetoId];
    if (!p) return;
    const descricao = document.getElementById('npDescricao').value.trim();
    if (!descricao) { this.toast('A descrição é obrigatória.'); return; }
    const modoEl = this.els.modalCorpo.querySelector('input[name="npTarefaModo"]:checked');
    const modo = modoEl ? modoEl.value : 'nova';
    const responsavelId = document.getElementById('npResponsavel').value || null;
    const dataPrevista = document.getElementById('npDataPrevista').value || null;
    const horas = parseFloat(document.getElementById('npHoras').value) || 0;

    let tarefa;
    if (modo === 'existente') {
      const tid = document.getElementById('npTarefaId').value;
      tarefa = this.tarefaPorId(p, tid);
      if (!tarefa) { this.toast('Escolhe uma tarefa existente, ou "+ Nova tarefa".'); return; }
    }
    // O responsável passa a consultor da tarefa — as horas previstas dele são obrigatórias, a não ser
    // que ele já as tenha definidas nessa tarefa (tarefa existente).
    if (responsavelId && !(horas > 0) && !(tarefa && this.horasRecursoExplicita(tarefa, responsavelId) > 0)) {
      this.toast('Indica as horas previstas para o responsável.');
      return;
    }
    if (modo !== 'existente') {
      const nomeTarefa = (document.getElementById('npTarefaNome').value || descricao).trim();
      const hojeISO = DateUtil.todayISO();
      const fim = (dataPrevista && dataPrevista > hojeISO) ? dataPrevista : DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(hojeISO), 1));
      const recursoIds = responsavelId ? [responsavelId] : [];
      tarefa = this.novaTarefaObj(p, nomeTarefa, null, hojeISO, fim, recursoIds);
      p.tarefas.push(tarefa);
    }
    if (responsavelId) {
      if (!tarefa.recursoIds.includes(responsavelId)) tarefa.recursoIds.push(responsavelId);
      if (horas > 0) {
        if (!tarefa.alocacoesHoras) tarefa.alocacoesHoras = {};
        tarefa.alocacoesHoras[responsavelId] = horas;
      }
    }
    const pp = this.novoProximoPassoObj(descricao, tarefa.id, pontoSituacaoId, responsavelId, this.perfilAtual()?.recursoId);
    pp.dataPrevista = dataPrevista;
    p.proximosPassos.push(pp);
    this.recalcularAgendamento(p);
    this.fecharModal();
    this.persist();
    this.renderTudo();
    this.toast('Next step criado.');
  },
  // Localiza o projeto "dono" de um next step pelo id — as ações abaixo já não podem assumir que é
  // sempre o projeto ativo no seletor "Reunião" (this.projetoAcompanhamento()), porque a lista de
  // Next Steps agora mostra vários projetos ao mesmo tempo (ver renderNextStepsGlobal).
  projetoDoProximoPasso(ppId) {
    for (const p of Object.values(this.state.projetos)) {
      const pp = p.proximosPassos.find(x => x.id === ppId);
      if (pp) return { p, pp };
    }
    return null;
  },
  atualizarProximoPasso(id, campo, valor) {
    const achado = this.projetoDoProximoPasso(id);
    if (!achado) return;
    const { p, pp } = achado;
    if (!this.podeEditarProximoPasso(p, pp)) return;
    if ((campo === 'dataPrevista' || campo === 'dataReal') && valor && !this.anoDataPlausivel(valor)) return;
    pp[campo] = ['tarefaId', 'pontoSituacaoId', 'responsavelId', 'dataPrevista', 'dataReal'].includes(campo) ? (valor || null) : valor;
    pp.atualizadoEm = new Date().toISOString();
    if (campo === 'estado' && valor === 'concluido') this.concluirTarefaDoProximoPasso(p, pp);
    this.persist();
    this.renderTudo();
  },
  // Concluir um next step dá por terminada a atividade ligada (sobe a 100%), para não ficar parada a meio no Gantt. Se essa tarefa
  // ainda não chegou ao fim no calendário (ex.: um "Acompanhamento do projeto" que dura anos), pergunta-se primeiro.
  concluirTarefaDoProximoPasso(p, pp) {
    const t = pp.tarefaId ? this.tarefaPorId(p, pp.tarefaId) : null;
    if (!t || (t.progresso || 0) >= 100) return;
    if (t.fim > DateUtil.todayISO() && !confirm(`O next step fica concluído. Dar também por terminada a tarefa "${t.nome}" (100%)?\n\nEla vai até ${this.dataPt(t.fim)} e está a ${t.progresso || 0}%. "Cancelar" deixa a tarefa como está.`)) return;
    t.progresso = 100;
  },
  // ---------- Janela de um next step: tudo o que tem, a tarefa a que está ligado e o salto para ela no Gantt ----------
  descricaoTarefaDoPasso(p, t) {
    if (!t) return 'Sem tarefa ligada.';
    const nomes = (t.recursoIds || []).map(id => (this.state.recursos.find(r => r.id === id) || {}).nome).filter(Boolean);
    return `${this.rotuloTarefaComPai(p, t)} · ${this.dataPt(t.inicio)} a ${this.dataPt(t.fim)} · ${t.progresso || 0}% concluída${nomes.length ? ' · ' + nomes.join(', ') : ''}`;
  },
  abrirModalProximoPasso(id) {
    const achado = this.projetoDoProximoPasso(id);
    if (!achado) return;
    const { p, pp } = achado;
    const pode = this.podeEditarProximoPasso(p, pp), dis = pode ? '' : ' disabled';
    const folhas = this.flatten(p).filter(x => !this.temFilhos(p, x.tarefa.id)).map(x => x.tarefa);
    const ligada = pp.tarefaId ? this.tarefaPorId(p, pp.tarefaId) : null;
    const tarefas = ligada && !folhas.includes(ligada) ? folhas.concat([ligada]) : folhas;
    const consultores = this.consultoresDoProjeto(p);
    const responsavel = this.state.recursos.find(r => r.id === pp.responsavelId);
    if (responsavel && !consultores.includes(responsavel)) consultores.push(responsavel);
    const sessoes = [...p.pontosSituacao].sort((a, b) => a.data.localeCompare(b.data));
    const op = (valor, rotulo, atual) => `<option value="${escapeAttr(valor)}"${valor === (atual || '') ? ' selected' : ''}>${escapeHtml(rotulo)}</option>`;
    this.abrirModal(`Next step — ${p.nome}`, `
      <label><span class="rotulo-campo"><span class="obrig">*</span> Descrição</span><textarea id="epDescricao" rows="2"${dis}>${escapeHtml(pp.descricao || '')}</textarea></label>
      <label>Tarefa do Gantt <select id="epTarefa"${dis}>${op('', '— Sem tarefa —', pp.tarefaId)}${tarefas.map(t => op(t.id, this.rotuloTarefaComPai(p, t), pp.tarefaId)).join('')}</select></label>
      <div class="passo-tarefa"><span id="epTarefaInfo"></span> <button type="button" class="btn btn-sm" id="epVerGantt">Ver no Gantt</button></div>
      <div class="row-2">
        <label>Responsável <select id="epResp"${dis}>${op('', '— Sem responsável —', pp.responsavelId)}${consultores.map(r => op(r.id, r.nome, pp.responsavelId)).join('')}</select></label>
        <label id="epHorasWrap"><span class="rotulo-campo">Horas previstas <span class="nota" id="epHorasReais"></span></span><input type="number" id="epHoras" min="0.25" step="0.25"${dis}></label>
      </div>
      <div class="row-2">
        <label>Data prevista <input type="date" id="epPrevista" value="${escapeAttr(pp.dataPrevista || '')}"${dis}></label>
        <label>Data real <input type="date" id="epReal" value="${escapeAttr(pp.dataReal || '')}"${dis}></label>
      </div>
      <div class="row-2">
        <label>Estado <select id="epEstado"${dis}>${this.ESTADOS_PROXIMO_PASSO.map(e => op(e.id, e.nome, pp.estado)).join('')}</select></label>
        <label>Ponto de situação <select id="epSessao"${dis}>${op('', '—', pp.pontoSituacaoId)}${sessoes.map(ps => op(ps.id, `${this.dataPt(ps.data)}${ps.feedback ? ' — ' + ps.feedback.slice(0, 50) : ''}`, pp.pontoSituacaoId)).join('')}</select></label>
      </div>
      <label>Notas <textarea id="epNotas" rows="3"${dis}>${escapeHtml(pp.notas || '')}</textarea></label>
      <div class="crm-acoes-form barra-guardar">
        <span id="epMsg" class="calc-line barra-msg" style="color:var(--vermelho);"></span>
        ${pode ? '<button type="button" class="btn btn-primary" id="epGuardar" data-guardar>Guardar</button>' : ''}
        <button type="button" class="btn" id="epFechar">${pode ? 'Cancelar' : 'Fechar'}</button>
      </div>
      ${pode ? '' : '<p class="hint">Só o Administrador, ou o gestor do projeto que o criou (enquanto não estiver fechado), pode alterar este next step.</p>'}`);
    const m = this.els.modalCorpo, $ = sel => m.querySelector(sel);
    let horasIniciais = '';
    const mostrarTarefa = () => {
      const t = $('#epTarefa').value ? this.tarefaPorId(p, $('#epTarefa').value) : null;
      const r = $('#epResp').value;
      $('#epTarefaInfo').textContent = this.descricaoTarefaDoPasso(p, t);
      $('#epVerGantt').style.display = t ? '' : 'none';
      $('#epHorasWrap').style.display = t && r ? '' : 'none';
      horasIniciais = t && r && (t.recursoIds || []).includes(r) ? String(this.horasAlocadas(t, r)) : '';
      $('#epHoras').value = horasIniciais;
      $('#epHorasReais').textContent = t && r ? `(já registadas: ${this.horasJaRegistadasTarefa(p, t, r).toFixed(1)} h)` : '';
    };
    $('#epTarefa').addEventListener('change', mostrarTarefa);
    $('#epResp').addEventListener('change', mostrarTarefa);
    mostrarTarefa();
    $('#epFechar').addEventListener('click', () => this.fecharModal());
    $('#epVerGantt').addEventListener('click', () => {
      if (this.modalTemAlteracoes() && !confirm('Tens alterações por guardar. Ir para o Gantt mesmo assim?')) return;
      const de = this.abaAtiva, tarefaId = $('#epTarefa').value;
      if (de && de !== 'gantt' && this.nomeDaAba(de)) this.empurrarRetorno({ rotulo: this.nomeDaAba(de), aba: de });
      this.irParaTarefaNoGantt(p.id, tarefaId, null);
    });
    if (!pode) return;
    $('#epGuardar').addEventListener('click', () => {
      // Os dados podem ter sido atualizados com a janela aberta: procura-se de novo.
      const agora = this.projetoDoProximoPasso(id);
      if (!agora || !this.podeEditarProximoPasso(agora.p, agora.pp)) { this.toast('Este next step já não se pode alterar.'); this.fecharModal(); return; }
      const erro = t => { $('#epMsg').textContent = t; };
      const descricao = $('#epDescricao').value.trim();
      if (!descricao) return erro('A descrição é obrigatória.');
      const prevista = $('#epPrevista').value, real = $('#epReal').value;
      if ((prevista && !this.anoDataPlausivel(prevista)) || (real && !this.anoDataPlausivel(real))) return erro('Há uma data inválida.');
      const tarefaId = $('#epTarefa').value || null, responsavelId = $('#epResp').value || null;
      const horas = $('#epHoras').value;
      const mudouHoras = !!(tarefaId && responsavelId) && horas !== horasIniciais;
      if (mudouHoras && !(Number(horas) > 0)) return erro('As horas previstas têm de ser maiores que 0.');
      const x = agora.pp, estadoAntes = x.estado;
      Object.assign(x, { descricao, tarefaId, responsavelId, dataPrevista: prevista || null, dataReal: real || null, estado: $('#epEstado').value,
        pontoSituacaoId: $('#epSessao').value || null, notas: $('#epNotas').value, atualizadoEm: new Date().toISOString() });
      const t = tarefaId ? this.tarefaPorId(agora.p, tarefaId) : null;
      if (mudouHoras && t) {
        if (!t.recursoIds.includes(responsavelId)) t.recursoIds.push(responsavelId);
        if (!t.alocacoesHoras) t.alocacoesHoras = {};
        t.alocacoesHoras[responsavelId] = Number(horas);
      }
      if (x.estado === 'concluido' && estadoAntes !== 'concluido') this.concluirTarefaDoProximoPasso(agora.p, x);
      this.persist();
      this.fecharModal();
      this.renderTudo();
      this.toast('Next step guardado.');
    });
  },
  // No Gantt: marca as tarefas com next steps por fazer (num grupo fechado, os das tarefas lá dentro).
  proximosPassosNaTarefa(p, t) {
    const ids = new Set([t.id]);
    if (this.temFilhos(p, t.id) && this.colapsadas.has(t.id)) this.descendentesDe(p, t.id).forEach(d => ids.add(d.id));
    return (p.proximosPassos || []).filter(pp => ids.has(pp.tarefaId) && this.proximoPassoPendente(pp))
      .sort((a, b) => String(a.dataPrevista || '9999').localeCompare(String(b.dataPrevista || '9999')));
  },
  marcaProximosPassos(p, t) {
    const passos = this.proximosPassosNaTarefa(p, t);
    if (!passos.length) return '';
    const atraso = passos.some(pp => this.proximoPassoAtrasado(pp));
    const dica = `${passos.length} next step(s) por fazer:\n` + passos.map(pp => `• ${pp.descricao}${pp.dataPrevista ? ' (' + this.dataPt(pp.dataPrevista) + ')' : ''}`).join('\n');
    return `<button type="button" class="btn-icon marca-passos${atraso ? ' atraso' : ''}" data-acao="passos" title="${escapeAttr(dica)}" aria-label="Next steps desta tarefa" style="flex-shrink:0;">⚑${passos.length}</button>`;
  },
  abrirPassosDaTarefa(tarefaId) {
    const p = this.projetoAtivo(), t = p && this.tarefaPorId(p, tarefaId);
    if (!t) return;
    const passos = this.proximosPassosNaTarefa(p, t);
    if (passos.length === 1) { this.abrirModalProximoPasso(passos[0].id); return; }
    this.abrirModal(`Next steps — ${t.nome}`, `<div class="crm-lista">${passos.map(pp => `<div class="crm-item crm-item-linha">
      <span class="crm-item-texto">${this.proximoPassoAtrasado(pp) ? '⚠ ' : ''}<b>${escapeHtml(pp.descricao)}</b></span>
      <span class="hint">${escapeHtml((this.state.recursos.find(r => r.id === pp.responsavelId) || {}).nome || 'sem responsável')}${pp.dataPrevista ? ' · ' + this.dataPt(pp.dataPrevista) : ''}</span>
      <button type="button" class="btn btn-sm" data-passo="${escapeAttr(pp.id)}">Abrir</button></div>`).join('')}</div>`);
    this.els.modalCorpo.querySelectorAll('[data-passo]').forEach(b => b.addEventListener('click', () => this.abrirModalProximoPasso(b.dataset.passo)));
  },
  // Horas previstas do responsável atual de um next step — grava direto em alocacoesHoras da
  // tarefa ligada (mesmo campo que "Associar consultores" usa no Gantt); só faz sentido havendo
  // tarefa E responsável.
  atualizarHorasPrevistasProximoPasso(id, valor) {
    const achado = this.projetoDoProximoPasso(id);
    if (!achado) return;
    const { p, pp } = achado;
    if (!this.podeEditarProximoPasso(p, pp) || !pp.tarefaId || !pp.responsavelId) return;
    this.definirHorasRecursoTarefa(p, pp.tarefaId, pp.responsavelId, valor);
  },
  // Cria uma tarefa nova no Gantt deste projeto a partir de um next step antigo, criado antes desta
  // ligação ser obrigatória — para os que valem a pena passar a ser uma atividade acompanhada no
  // plano. Pré-preenche nome (descrição), responsável (se já for um consultor válido deste
  // projeto) e data prevista como fim (início é sempre hoje); sem data prevista, ou já no passado,
  // fica uma tarefa de 1 dia, tal como "+ Tarefa" já faz por omissão. Só se pode promover uma vez;
  // depois disso, o próprio dropdown de Tarefa já mostra a ligação.
  promoverProximoPassoATarefa(id) {
    const achado = this.projetoDoProximoPasso(id);
    if (!achado) return;
    const { p, pp } = achado;
    if (!this.possoEditarProjeto(p.id) || pp.tarefaId) return;
    const hojeISO = DateUtil.todayISO();
    const fim = (pp.dataPrevista && pp.dataPrevista > hojeISO) ? pp.dataPrevista : DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(hojeISO), 1));
    // Não associa o responsável à tarefa: um consultor só entra numa tarefa com as horas previstas
    // definidas (ver "Associar consultores" no Gantt).
    const t = this.novaTarefaObj(p, pp.descricao || 'Nova tarefa', null, hojeISO, fim, []);
    p.tarefas.push(t);
    pp.tarefaId = t.id;
    pp.atualizadoEm = new Date().toISOString();
    this.recalcularAgendamento(p);
    this.persist();
    this.renderTudo();
    this.toast(`Tarefa "${t.nome}" criada no Gantt a partir deste next step. Associa o consultor e as suas horas no Gantt.`);
  },
  eliminarProximoPasso(id) {
    const achado = this.projetoDoProximoPasso(id);
    if (!achado) return;
    const { p, pp } = achado;
    if (!this.podeEliminarProximoPasso(p, pp)) return;
    if (!confirm('Eliminar este next step?')) return;
    p.proximosPassos = p.proximosPassos.filter(x => x.id !== id);
    this.persist();
    this.renderAcompanhamento();
  },
  // Se o estado ainda não é "Concluído" nem "Abandonado", pergunta primeiro se quer corrigir o
  // estado antes de fechar — quem responder "sim" só cancela este fecho (o estado corrige-se no
  // próprio select da linha; o fecho fica para o próximo clique em "Fechar").
  fecharProximoPasso(id) {
    if (!this.souAdmin()) return;
    const achado = this.projetoDoProximoPasso(id);
    if (!achado) return;
    const { pp } = achado;
    if (!['concluido', 'abandonado'].includes(pp.estado)) {
      const corrigirEstado = confirm('O estado ainda não está "Concluído" nem "Abandonado". Queres alterar o estado antes de fechar este next step?');
      if (corrigirEstado) return;
    }
    pp.fechado = true;
    pp.fechadoEm = pp.atualizadoEm = new Date().toISOString();
    this.persist();
    this.renderAcompanhamento();
  },
  // Atalho para "já executei isto, quanto gastei" — vai para o Registo de Horas com Pessoa/
  // Projeto/Tarefa já escolhidos (o responsável do next step, este projeto, a tarefa ligada); as
  // horas ficam associadas à tarefa automaticamente (ver App.horasJaRegistadasTarefa/tarefaId no
  // registo), tal como pedido — só falta escrever a data e as horas.
  registarHorasDoProximoPasso(id) {
    const achado = this.projetoDoProximoPasso(id);
    if (!achado) return;
    const { p, pp } = achado;
    const tarefa = pp.tarefaId ? this.tarefaPorId(p, pp.tarefaId) : null;
    const recurso = pp.responsavelId ? this.state.recursos.find(r => r.id === pp.responsavelId) : null;
    const e = this.els;
    this.irParaAba('registo');
    e.regTipo.value = '';
    this.aplicarTipoRegisto();
    e.regPessoa.value = recurso ? recurso.nome : '';
    this.renderProjetosRegisto();
    e.regProjeto.value = p.idInterno || '';
    this.renderTarefasRegisto();
    if (tarefa) e.regTarefa.value = tarefa.id;
    e.regHoras.focus();
  },
  renderAcompanhamento() {
    const e = this.els;
    if (!e.corpoPontosSituacao) return;
    const admin = this.souAdmin();
    // Gestor: Admin vê e escolhe qualquer um; um Gestor (não-admin) só se vê a si próprio, já
    // pré-escolhido — não faz sentido oferecer-lhe outros Gestores, nunca teria acesso aos
    // projetos deles (ver possoEditarProjeto mais abaixo).
    const meuRecursoId = this.perfilAtual()?.recursoId;
    if (!admin) this.acompanhamentoGestorId = meuRecursoId || '';
    const idsGestores = new Set(Object.values(this.state.projetos).flatMap(p => this.gestoresDoProjeto(p)));
    const gestoresDisponiveis = admin
      ? this.state.recursos.filter(r => idsGestores.has(r.id)).sort((a, b) => a.nome.localeCompare(b.nome))
      : this.state.recursos.filter(r => r.id === meuRecursoId);
    e.acompGestor.innerHTML = '<option value="">Escolhe…</option>' + gestoresDisponiveis.map(r => `<option value="${escapeAttr(r.id)}">${escapeHtml(r.nome)}</option>`).join('');
    e.acompGestor.value = this.acompanhamentoGestorId;
    e.acompGestor.disabled = !admin;

    const projetosDoGestor = this.acompanhamentoGestorId
      ? Object.values(this.state.projetos).filter(p => this.ehGestorDoProjeto(p, this.acompanhamentoGestorId))
      : [];
    e.acompProjeto.innerHTML = '<option value="">Escolhe…</option>' + projetosDoGestor.slice().sort((a, b) => this.compararProjetos(a, b)).map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(this.rotuloProjetoCompleto(p))}</option>`).join('');
    e.acompProjeto.value = this.acompanhamentoProjetoId;
    e.acompProjeto.disabled = !this.acompanhamentoGestorId;
    if (e.acompProjeto.value !== this.acompanhamentoProjetoId) this.acompanhamentoProjetoId = '';

    e.acompReuniaoData.value = this.reuniaoAtiva.data || DateUtil.todayISO();
    e.acompReuniaoFeedback.value = this.reuniaoAtiva.feedback;

    const p = this.projetoAcompanhamento();
    const podeVer = !!p && this.possoEditarProjeto(p.id);
    const btnAddPS = document.getElementById('btnAddPontoSituacao');
    const btnAddPP = document.getElementById('btnAddProximoPasso');
    e.acompanhamentoProjetoNome.textContent = p ? p.nome : '—';
    e.acompanhamentoConteudo.style.display = podeVer ? '' : 'none';
    e.acompanhamentoSemProjeto.style.display = podeVer ? 'none' : '';
    e.acompanhamentoSemProjeto.textContent = p ? 'Não tens acesso ao acompanhamento deste projeto.' : 'Escolhe um Gestor e um projeto acima primeiro.';
    if (btnAddPS) btnAddPS.style.display = (podeVer && admin) ? '' : 'none';
    if (btnAddPP) btnAddPP.style.display = podeVer ? '' : 'none';
    if (podeVer) {
      const pontos = this.aplicarOrdenacaoTabela('tabelaPontosSituacao', p.pontosSituacao, (ps, campo) => campo === 'feedback' ? (ps.feedback || '').toLowerCase() : ps.data);
      e.corpoPontosSituacao.innerHTML = pontos.length ? '' : '<tr class="empty-row"><td colspan="3" style="text-align:center;color:var(--cinza-500);padding:16px">Sem pontos de situação registados.</td></tr>';
      pontos.forEach(ps => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${admin ? `<input type="date" value="${ps.data}" data-campo="data">` : escapeHtml(DateUtil.formatShort(DateUtil.parseISO(ps.data)))}</td>
          <td>${admin ? `<textarea data-campo="feedback" rows="2" style="width:100%;resize:vertical;">${escapeHtml(ps.feedback)}</textarea>` : escapeHtml(ps.feedback)}</td>
          <td class="col-acoes">${admin ? '<button class="btn-icon" data-acao="eliminar" title="Eliminar">🗑</button>' : ''}</td>`;
        if (admin) {
          tr.querySelectorAll('[data-campo]').forEach(inp => {
            inp.addEventListener('change', () => this.atualizarPontoSituacao(ps.id, inp.dataset.campo, inp.value));
          });
          tr.querySelector('[data-acao="eliminar"]').addEventListener('click', () => this.eliminarPontoSituacao(ps.id));
        }
        e.corpoPontosSituacao.appendChild(tr);
      });
    }
    this.renderNextStepsGlobal();
  },

  // ---------- Next Steps (lista global, dentro de Acompanhamento) ----------
  // Substitui a antiga janela "Todos os Next Steps": mostra os next steps de TODOS os projetos a
  // que o utilizador tem acesso (Admin: todos; Gestor/Diretor: só os seus, via
  // projetosAcompanhamentoPermitidos), com checkboxes de Gestor/Projeto para restringir — sem nada
  // marcado, mostra tudo. Cada linha já é a mesma tabela editável de sempre (autoria/permissão via
  // podeEditarProximoPasso/podeEliminarProximoPasso) — editar aqui não obriga a escolher primeiro
  // esse projeto no seletor "Reunião" acima.
  projetosAcompanhamentoPermitidos() {
    const todos = Object.values(this.state.projetos);
    return this.souAdmin() ? todos : todos.filter(p => this.possoEditarProjeto(p.id));
  },
  alternarFiltroNextSteps(campo, id) {
    const f = this.filtrosNextSteps;
    const lista = f[campo];
    const i = lista.indexOf(id);
    if (i === -1) lista.push(id); else lista.splice(i, 1);
    if (campo === 'gestores') {
      // Um projeto marcado que já não pertença a nenhum gestor marcado sai da seleção — evita um
      // filtro "invisível" (projeto continuar marcado sem aparecer na lista de checkboxes).
      const permitidos = this.projetosAcompanhamentoPermitidos();
      f.projetos = f.projetos.filter(pid => {
        const proj = permitidos.find(p => p.id === pid);
        return proj && (!f.gestores.length || this.gestoresDoProjeto(proj).some(g => f.gestores.includes(g)));
      });
    }
    this.renderNextStepsGlobal();
  },
  limparFiltrosNextSteps() {
    this.filtrosNextSteps = { gestores: [], projetos: [], estados: [], pontoSituacao: '', responsavel: '', criadoDe: '', criadoAte: '' };
    this.renderNextStepsGlobal();
  },
  // "(Todos)" no topo de cada dropdown de Gestor/Projeto — limpa só esse filtro (os outros mantêm-se).
  limparFiltroNextStepsCampo(campo) {
    this.filtrosNextSteps[campo] = [];
    this.renderNextStepsGlobal();
  },
  // Um projeto nunca se identifica só pelo código interno (ex.: "2025/890") — sem o nome/cliente ao
  // lado fica ininteligível para quem não decorou os códigos de cor. Mesmo formato já usado nos
  // selects de projeto espalhados pela app (Alocações, Faturação, Reserva de Viatura, Acompanhamento).
  rotuloProjeto(p) {
    return this.rotuloProjetoCompleto(p);
  },
  // Texto do botão que abre cada dropdown — "Todos" sem seleção, o nome quando é só um, ou a
  // contagem quando são vários (mesma ideia do filtro "(Todos)" de uma tabela dinâmica).
  rotuloFiltroNextSteps(ids, opcoes, singular) {
    if (!ids.length) return `${singular}: Todos`;
    if (ids.length === 1) {
      const o = opcoes.find(x => x.id === ids[0]);
      return `${singular}: ${o ? o.nome : '1 selecionado'}`;
    }
    return `${singular}: ${ids.length} selecionados`;
  },
  aplicarFiltrosNextStepsSimples() {
    const e = this.els;
    const f = this.filtrosNextSteps;
    f.pontoSituacao = e.nsFiltroSessao.value;
    f.responsavel = e.nsFiltroResponsavel.value;
    f.criadoDe = e.nsFiltroCriadoDe.value;
    f.criadoAte = e.nsFiltroCriadoAte.value;
    this.renderNextStepsGlobal();
  },
  renderNextStepsGlobal() {
    const e = this.els;
    if (!e.corpoNextStepsGlobal) return;
    const admin = this.souAdmin();
    const f = this.filtrosNextSteps;
    const permitidos = this.projetosAcompanhamentoPermitidos();

    const linhaFiltro = (marcado, rotulo, ehTodos) => `
      <label style="display:flex;gap:8px;align-items:center;padding:6px 12px;font-size:12.5px;cursor:pointer;white-space:nowrap;${ehTodos ? 'border-bottom:1px solid var(--cinza-200);margin-bottom:2px;font-weight:600;' : ''}">
        ${marcado}${escapeHtml(rotulo)}
      </label>`;

    const idsGestores = new Set(permitidos.flatMap(p => this.gestoresDoProjeto(p)));
    const gestoresDisponiveis = this.state.recursos.filter(r => idsGestores.has(r.id)).sort((a, b) => a.nome.localeCompare(b.nome));
    e.btnFiltroGestoresNS.textContent = this.rotuloFiltroNextSteps(f.gestores, gestoresDisponiveis, 'Gestor');
    e.painelFiltroGestoresNS.innerHTML =
      linhaFiltro(`<input type="checkbox" data-todos ${f.gestores.length === 0 ? 'checked' : ''}>`, '(Todos)', true) +
      gestoresDisponiveis.map(r => linhaFiltro(`<input type="checkbox" data-gestor="${r.id}" ${f.gestores.includes(r.id) ? 'checked' : ''}>`, r.nome, false)).join('');
    e.painelFiltroGestoresNS.querySelector('[data-todos]').addEventListener('change', () => this.limparFiltroNextStepsCampo('gestores'));
    e.painelFiltroGestoresNS.querySelectorAll('input[data-gestor]').forEach(cb => {
      cb.addEventListener('change', () => this.alternarFiltroNextSteps('gestores', cb.dataset.gestor));
    });

    const projetosParaCheckbox = f.gestores.length ? permitidos.filter(p => this.gestoresDoProjeto(p).some(g => f.gestores.includes(g))) : permitidos;
    e.btnFiltroProjetosNS.textContent = this.rotuloFiltroNextSteps(f.projetos, projetosParaCheckbox.map(p => ({ id: p.id, nome: this.rotuloProjeto(p) })), 'Projeto');
    e.painelFiltroProjetosNS.innerHTML =
      linhaFiltro(`<input type="checkbox" data-todos ${f.projetos.length === 0 ? 'checked' : ''}>`, '(Todos)', true) +
      projetosParaCheckbox.map(p => linhaFiltro(`<input type="checkbox" data-projeto="${p.id}" ${f.projetos.includes(p.id) ? 'checked' : ''}>`, this.rotuloProjeto(p), false)).join('');
    e.painelFiltroProjetosNS.querySelector('[data-todos]').addEventListener('change', () => this.limparFiltroNextStepsCampo('projetos'));
    e.painelFiltroProjetosNS.querySelectorAll('input[data-projeto]').forEach(cb => {
      cb.addEventListener('change', () => this.alternarFiltroNextSteps('projetos', cb.dataset.projeto));
    });

    e.btnFiltroEstadosNS.textContent = this.rotuloFiltroNextSteps(f.estados, this.ESTADOS_PROXIMO_PASSO, 'Estado');
    e.painelFiltroEstadosNS.innerHTML =
      linhaFiltro(`<input type="checkbox" data-todos ${f.estados.length === 0 ? 'checked' : ''}>`, '(Todos)', true) +
      this.ESTADOS_PROXIMO_PASSO.map(est => linhaFiltro(`<input type="checkbox" data-estado="${est.id}" ${f.estados.includes(est.id) ? 'checked' : ''}>`, est.nome, false)).join('');
    e.painelFiltroEstadosNS.querySelector('[data-todos]').addEventListener('change', () => this.limparFiltroNextStepsCampo('estados'));
    e.painelFiltroEstadosNS.querySelectorAll('input[data-estado]').forEach(cb => {
      cb.addEventListener('change', () => this.alternarFiltroNextSteps('estados', cb.dataset.estado));
    });

    // A lista de sessões filtra-se pelos Gestores/Projetos marcados; se a seleção deixar de fazer
    // sentido, o filtro de sessão reinicia sozinho.
    const projetosParaSessoes = f.projetos.length ? permitidos.filter(p => f.projetos.includes(p.id)) : projetosParaCheckbox;
    const opcoesSessao = [];
    projetosParaSessoes.forEach(p => {
      [...p.pontosSituacao].sort((a, b) => a.data.localeCompare(b.data)).forEach(ps => {
        opcoesSessao.push(`<option value="${ps.id}">${escapeHtml(this.rotuloProjeto(p))} — ${escapeHtml(DateUtil.formatShort(DateUtil.parseISO(ps.data)))}</option>`);
      });
    });
    e.nsFiltroSessao.innerHTML = '<option value="">Todas</option>' + opcoesSessao.join('');
    e.nsFiltroSessao.value = f.pontoSituacao;
    if (e.nsFiltroSessao.value !== f.pontoSituacao) { f.pontoSituacao = ''; e.nsFiltroSessao.value = ''; }

    const responsaveisOrdenados = [...this.state.recursos].sort((a, b) => a.nome.localeCompare(b.nome));
    e.nsFiltroResponsavel.innerHTML = '<option value="">Todos</option>' + responsaveisOrdenados.map(r => `<option value="${r.id}">${escapeHtml(r.nome)}</option>`).join('');
    e.nsFiltroResponsavel.value = f.responsavel;
    e.nsFiltroCriadoDe.value = f.criadoDe;
    e.nsFiltroCriadoAte.value = f.criadoAte;

    const linhas = [];
    permitidos.forEach(p => p.proximosPassos.forEach(pp => linhas.push({ p, pp })));
    const filtradas = linhas.filter(({ p, pp }) => {
      if (f.gestores.length && !this.gestoresDoProjeto(p).some(g => f.gestores.includes(g))) return false;
      if (f.projetos.length && !f.projetos.includes(p.id)) return false;
      if (f.pontoSituacao && pp.pontoSituacaoId !== f.pontoSituacao) return false;
      if (f.responsavel && pp.responsavelId !== f.responsavel) return false;
      if (f.estados.length && !f.estados.includes(pp.estado)) return false;
      if (f.criadoDe && pp.criadoEm.slice(0, 10) < f.criadoDe) return false;
      if (f.criadoAte && pp.criadoEm.slice(0, 10) > f.criadoAte) return false;
      return true;
    });

    const ordenadas = this.aplicarOrdenacaoTabela('tabelaNextStepsGlobal', filtradas, ({ p, pp }, campo) => {
      switch (campo) {
        case 'gestor': return this.nomesGestoresProjeto(p, '').toLowerCase();
        case 'projeto': return (p.idInterno || p.nome).toLowerCase();
        case 'sessao': return (p.pontosSituacao.find(ps => ps.id === pp.pontoSituacaoId) || {}).data || '';
        case 'tarefa': return ((p.tarefas.find(t => t.id === pp.tarefaId) || {}).nome || '').toLowerCase();
        case 'descricao': return (pp.descricao || '').toLowerCase();
        case 'responsavel': return ((this.state.recursos.find(r => r.id === pp.responsavelId) || {}).nome || '').toLowerCase();
        case 'dataPrevista': return pp.dataPrevista || '';
        case 'dataReal': return pp.dataReal || '';
        case 'estado': return pp.estado || '';
        case 'notas': return (pp.notas || '').toLowerCase();
        case 'criadoPor': return ((this.state.recursos.find(r => r.id === pp.criadoPor) || {}).nome || '').toLowerCase();
        case 'horas': { const t = p.tarefas.find(x => x.id === pp.tarefaId); return t && pp.responsavelId ? this.horasAlocadas(t, pp.responsavelId) : -1; }
        default: return pp.fechado ? 1 : 0;
      }
    });

    e.corpoNextStepsGlobal.innerHTML = ordenadas.length ? '' : '<tr class="empty-row"><td colspan="13" style="text-align:center;color:var(--cinza-500);padding:20px">Sem next steps para os filtros selecionados.</td></tr>';
    ordenadas.forEach(({ p, pp }) => {
      const tarefasFolha = this.flatten(p).filter(x => !this.temFilhos(p, x.tarefa.id)).map(x => x.tarefa);
      // Idem — ver a nota em abrirModalNovoProximoPasso.
      const opcoesTarefa = '<option value="">—</option>' + tarefasFolha.map(t => `<option value="${t.id}">${escapeHtml(this.rotuloTarefaComPai(p, t))}</option>`).join('');
      const sessoesOrdenadas = [...p.pontosSituacao].sort((a, b) => a.data.localeCompare(b.data) || a.criadoEm.localeCompare(b.criadoEm));
      const opcoesSessaoLinha = sessoesOrdenadas.map(ps => `<option value="${ps.id}">${escapeHtml(DateUtil.formatShort(DateUtil.parseISO(ps.data)))}${ps.feedback ? ' — ' + escapeHtml(ps.feedback.slice(0, 30)) : ''}</option>`).join('');
      const consultores = this.consultoresDoProjeto(p);
      const opcoesResponsavel = '<option value="">— Sem responsável —</option>' + consultores.map(r => `<option value="${r.id}">${escapeHtml(r.nome)}</option>`).join('');
      const sessao = p.pontosSituacao.find(ps => ps.id === pp.pontoSituacaoId);
      const nomeCriador = (this.state.recursos.find(r => r.id === pp.criadoPor) || {}).nome || '—';
      const podeEditar = this.podeEditarProximoPasso(p, pp);
      const podeEliminar = this.podeEliminarProximoPasso(p, pp);
      const podePromover = !pp.tarefaId && this.possoEditarProjeto(p.id);
      const dis = podeEditar ? '' : 'disabled';
      const marcadorAtraso = this.proximoPassoAtrasado(pp) ? '⚠ ' : '';
      // Horas: só faz sentido havendo tarefa E responsável — previstas (editável, alocacoesHoras
      // da tarefa) e reais (só leitura, soma dos registos já ligados a esta tarefa+pessoa).
      const tarefaLigada = pp.tarefaId ? this.tarefaPorId(p, pp.tarefaId) : null;
      const temHoras = !!(tarefaLigada && pp.responsavelId);
      const horasPrevistas = temHoras ? this.horasAlocadas(tarefaLigada, pp.responsavelId) : null;
      const horasReais = temHoras ? this.horasJaRegistadasTarefa(p, tarefaLigada, pp.responsavelId) : null;
      const tr = document.createElement('tr');
      tr.className = this.proximoPassoAtrasado(pp) ? 'linha-atrasada' : '';
      tr.innerHTML = `
        <td class="hint">${escapeHtml(this.nomesGestoresProjeto(p))}</td>
        <td>${escapeHtml(p.idInterno || p.nome)}${p.cliente ? ` <span style="color:var(--cinza-500);">(${escapeHtml(p.cliente)})</span>` : ''}</td>
        <td title="${escapeAttr(pp.descricao)}"><div class="passo-descricao"><button type="button" class="btn-icon" data-acao="abrir-passo" title="${podeEditar ? 'Editar este next step e ver a tarefa ligada' : 'Ver este next step e a tarefa ligada'}" aria-label="Abrir next step">${podeEditar ? '✏️' : '👁'}</button>${podeEditar ? `<input type="text" value="${escapeAttr(pp.descricao)}" data-campo="descricao" style="min-width:180px">` : `<span>${escapeHtml(pp.descricao)}</span>`}</div></td>
        <td>${podeEditar ? `<select data-campo="pontoSituacaoId">${opcoesSessaoLinha}</select>` : escapeHtml(sessao ? DateUtil.formatShort(DateUtil.parseISO(sessao.data)) : '—')}</td>
        <td title="${escapeAttr(pp.tarefaId && this.tarefaPorId(p, pp.tarefaId) ? this.rotuloTarefaComPai(p, this.tarefaPorId(p, pp.tarefaId)) : 'Sem tarefa ligada')}">${podeEditar ? `<select data-campo="tarefaId">${opcoesTarefa}</select>` : escapeHtml((tarefasFolha.find(t => t.id === pp.tarefaId) || {}).nome || '—')}
          ${podePromover ? '<button type="button" class="btn btn-sm" data-acao="promover" style="margin-top:4px;" title="Cria uma tarefa nova no Gantt deste projeto a partir deste next step (nome, responsável e data prevista já vêm preenchidos)">↳ Promover a Tarefa</button>' : ''}</td>
        <td>${podeEditar ? `<select data-campo="responsavelId">${opcoesResponsavel}</select>` : escapeHtml((consultores.find(r => r.id === pp.responsavelId) || {}).nome || '—')}</td>
        <td>${temHoras
          ? `${podeEditar ? `<input type="number" min="0" step="0.5" value="${horasPrevistas}" data-acao="horas-previstas" style="width:56px">` : escapeHtml(String(horasPrevistas))}h / ${horasReais.toFixed(1)}h`
          : '<span class="hint">—</span>'}</td>
        <td>${podeEditar ? `<input type="date" value="${pp.dataPrevista || ''}" data-campo="dataPrevista">` : marcadorAtraso + escapeHtml(pp.dataPrevista ? DateUtil.formatShort(DateUtil.parseISO(pp.dataPrevista)) : '—')}</td>
        <td>${podeEditar ? `<input type="date" value="${pp.dataReal || ''}" data-campo="dataReal">` : escapeHtml(pp.dataReal ? DateUtil.formatShort(DateUtil.parseISO(pp.dataReal)) : '—')}</td>
        <td><select data-campo="estado" ${dis}>
          <option value="aberto" ${pp.estado === 'aberto' ? 'selected' : ''}>Aberto</option>
          <option value="em_curso" ${pp.estado === 'em_curso' ? 'selected' : ''}>Em curso</option>
          <option value="concluido" ${pp.estado === 'concluido' ? 'selected' : ''}>Concluído</option>
          <option value="abandonado" ${pp.estado === 'abandonado' ? 'selected' : ''}>Abandonado</option>
        </select></td>
        <td>${podeEditar ? `<textarea data-campo="notas" rows="1" style="width:100%;resize:vertical;">${escapeHtml(pp.notas)}</textarea>` : escapeHtml(pp.notas)}</td>
        <td class="hint" title="Criado por">${escapeHtml(nomeCriador)}</td>
        <td class="col-acoes">
          ${tarefaLigada ? '<button class="btn btn-sm" data-acao="registar-horas" title="Ir para o Registo de Horas com Pessoa/Projeto/Tarefa já escolhidos">🕒 Horas</button>' : ''}
          ${admin && !pp.fechado ? '<button class="btn btn-sm" data-acao="fechar">Fechar</button>' : ''}
          ${pp.fechado ? '<span class="hint">Fechado</span>' : ''}
          ${podeEliminar ? '<button class="btn-icon" data-acao="eliminar" title="Eliminar">🗑</button>' : ''}
        </td>`;
      const selSessao = tr.querySelector('[data-campo="pontoSituacaoId"]');
      if (selSessao) selSessao.value = pp.pontoSituacaoId || '';
      const selTarefa = tr.querySelector('[data-campo="tarefaId"]');
      if (selTarefa) selTarefa.value = pp.tarefaId || '';
      const selResponsavel = tr.querySelector('[data-campo="responsavelId"]');
      if (selResponsavel) selResponsavel.value = pp.responsavelId || '';
      tr.querySelectorAll('[data-campo]').forEach(inp => {
        inp.addEventListener('change', () => this.atualizarProximoPasso(pp.id, inp.dataset.campo, inp.value));
      });
      const inpHoras = tr.querySelector('[data-acao="horas-previstas"]');
      if (inpHoras) inpHoras.addEventListener('change', () => this.atualizarHorasPrevistasProximoPasso(pp.id, inpHoras.value));
      const btnFechar = tr.querySelector('[data-acao="fechar"]');
      if (btnFechar) btnFechar.addEventListener('click', () => this.fecharProximoPasso(pp.id));
      const btnEliminar = tr.querySelector('[data-acao="eliminar"]');
      if (btnEliminar) btnEliminar.addEventListener('click', () => this.eliminarProximoPasso(pp.id));
      const btnPromover = tr.querySelector('[data-acao="promover"]');
      if (btnPromover) btnPromover.addEventListener('click', () => this.promoverProximoPassoATarefa(pp.id));
      tr.querySelector('[data-acao="abrir-passo"]').addEventListener('click', () => this.abrirModalProximoPasso(pp.id));
      const btnHoras = tr.querySelector('[data-acao="registar-horas"]');
      if (btnHoras) btnHoras.addEventListener('click', () => this.registarHorasDoProximoPasso(pp.id));
      e.corpoNextStepsGlobal.appendChild(tr);
    });
  },

  // ---------- Tab: Gantt (tabela de tarefas) ----------
  renderTabelaTarefas() { this.comCacheHorasReais(() => this._renderTabelaTarefas()); },
  _renderTabelaTarefas() {
    const p = this.projetoAtivo();
    const tbody = this.els.corpoTabelaTarefas;
    tbody.innerHTML = '';
    this.renderFiltroConsultorGantt(p);
    const filtrado = !!this.filtroConsultorGantt;
    // Limpa os caches de curta duração do motor de capacidade (ver Capacidade.limparCaches) — este
    // render pede avaliarAtribuicao uma vez por (tarefa, consultor), e cada uma delas pode repetir
    // o mesmo trabalho de "quantos dias tem esta janela disponíveis" várias vezes; limpar aqui
    // garante que nunca se reaproveita nada de um render anterior (tarefas/ausências podem ter
    // mudado entretanto), só dentro deste.
    Capacidade.limparCaches();
    this.limparCacheDiasUteisEntre();
    const podeEditar = !!p && this.possoEditarProjeto(p.id);
    // Com o filtro por consultor ativo escondem-se as ferramentas que mexem na estrutura (criar, subir/descer, indentar): a lista
    // está incompleta e a ordem/hierarquia só se altera com todas as tarefas à vista.
    ['btnAddTarefa', 'btnAddSubtarefa', 'btnAddRecorrente', 'btnSugerirGantt', 'btnSubir','btnDescer', 'btnOrdenarData', 'btnIndent', 'btnOutdent', 'btnAssociarLote', 'btnDelTarefa'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.style.display = (podeEditar && !filtrado) ? '' : 'none';
    });
    if (!p) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="8" style="text-align:center;color:var(--cinza-500);padding:24px">Sem projeto carregado — cria um novo projeto para começar.</td></tr>';
      this.atualizarBotoesTarefaSelecionada(null, false);
      return;
    }
    this.recomputarResumos(p); // as % das tarefas-resumo seguem sempre a regra atual (pesadas pelas horas previstas), mesmo em projetos gravados antes
    this.aplicarProgressoAuto(p);
    const lista = this.flattenVisivel(p);
    const hojeISO = DateUtil.todayISO();
    const pendentesCap = [];
    if (filtrado && !lista.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="8" style="text-align:center;color:var(--cinza-500);padding:24px">Este consultor não tem tarefas neste projeto.</td></tr>';
    }
    lista.forEach(({ tarefa: t, nivel }) => {
      const filhos = this.temFilhos(p, t.id);
      const atrasada = t.fim < hojeISO && t.progresso < 100;
      const tr = document.createElement('tr');
      tr.dataset.id = t.id;
      tr.dataset.nivel = nivel;
      tr.className = (this.selecionadasIds.has(t.id) ? 'selecionada ' : '') + (filhos ? 'resumo' : '');
      const nomesRec = t.recursoIds.map(rid => {
        const r = this.state.recursos.find(x => x.id === rid);
        if (!r) return '';
        const pct = this.pctAlocacao(t, rid);
        const explicito = t.alocacoesHoras && t.alocacoesHoras[rid] !== undefined;
        const horasFmt = Math.round(this.horasAlocadas(t, rid) * 100) / 100;
        const sufixoPct = explicito ? ` (${horasFmt}h)` : '';
        if (filhos) return `<span class="badge-rec">${escapeHtml(r.nome)}${sufixoPct}</span>`;
        // A verificação de sobrecarga é a parte pesada (percorre a agenda inteira da pessoa por cada par tarefa/consultor): a lista
        // aparece já com os nomes e os avisos ⚠ chegam logo a seguir, por ordem de proximidade ao que está à vista (ver
        // agendarAvaliacaoCapacidade). "subutilizado" não é um problema, só "aviso"/"crítico" acendem ⚠.
        pendentesCap.push({ tr, r, t, rid, pct, sufixo: sufixoPct, idx: tbody.children.length });
        return `<span class="badge-rec" data-cap="${escapeAttr(rid)}">${escapeHtml(r.nome)}${sufixoPct}</span>`;
      }).join('');
      const fixaComPred = t.modoData === 'fixa' && t.predecessores.length > 0;
      const chipsPred = (fixaComPred ? '<span title="Data fixa: as ligações não movem esta tarefa">📌</span> ' : '') + t.predecessores.map(pr => {
        const pt = this.tarefaPorId(p, pr.id);
        const conflito = pt && Agendamento.linkEmConflito(t, pr, new Map([[pr.id, pt]]));
        return `<span class="pred-tag${conflito ? ' conflito' : ''}"${conflito ? ' title="A predecessora termina depois da data fixa desta tarefa"' : ''}>${conflito ? '⚠ ' : ''}${pt ? escapeHtml(pt.nome.slice(0, 14)) : '?'} (${pr.tipo})</span>`;
      }).join('');
      const duracao = DateUtil.diffDays(DateUtil.parseISO(t.inicio), DateUtil.parseISO(t.fim)) + 1;
      const horasReais = this.horasReaisTarefa(p, t);
      // Uma célula por coluna, montadas depois pela ordem atual dos cabeçalhos — assim arrastar
      // uma coluna para outra posição reordena automaticamente as células de todas as linhas.
      const celulas = {
        nome: `<td class="col-nome">
          <div class="nome-cell" style="padding-left:${nivel * 16}px">
            ${(podeEditar && !filtrado) ? `<span class="linha-handle" title="Arrastar para mover (e indentar/promover, conforme a posição)">⠿</span>` : ''}
            <span class="toggle-filhos">${filhos ? (this.colapsadas.has(t.id) ? '▶' : '▼') : ''}</span>
            <input type="text" value="${escapeAttr(t.nome)}" data-campo="nome" ${podeEditar ? '' : 'disabled'}
              style="${t.negrito ? 'font-weight:700;' : ''}${t.italico ? 'font-style:italic;' : ''}${t.cor ? 'color:' + escapeAttr(t.cor) + ';' : ''}">
            ${this.marcaProximosPassos(p, t)}
            ${this.marcaComentarios(p, t)}
          </div>
        </td>`,
        inicio: `<td><input type="date" value="${t.inicio}" data-campo="inicio" ${(filhos || !podeEditar) ? 'disabled' : ''}></td>`,
        fim: `<td><input type="date" value="${t.fim}" data-campo="fim" ${(filhos || !podeEditar) ? 'disabled' : ''} style="${atrasada ? 'color:#dc2626;font-weight:600' : ''}"></td>`,
        dias: `<td><input type="number" min="1" value="${duracao}" data-campo="duracao" ${(filhos || !podeEditar) ? 'disabled' : ''} style="width:40px"></td>`,
        prog: `<td class="col-prog-cell"><input type="number" min="0" max="100" value="${t.progresso}" data-campo="progresso" ${(filhos || !podeEditar) ? 'disabled' : ''} style="width:44px">${(filhos || !podeEditar) ? '' : `<button type="button" class="prog-modo${t.progAuto ? ' ativo' : ''}" data-acao="progmodo" aria-pressed="${t.progAuto ? 'true' : 'false'}" title="${t.progAuto ? 'Automático: horas reais ÷ previstas (máx. 99%). Clica para passar a manual.' : 'Manual. Clica para calcular pelas horas reais ÷ previstas.'}">A</button>`}</td>`,
        horasReais: `<td title="Soma dos registos de horas ligados a esta tarefa">${horasReais > 0 ? horasReais.toLocaleString('pt-PT', { maximumFractionDigits: 2 }) + 'h' : '<span style="color:var(--cinza-500)">—</span>'}</td>`,
        recursos: `<td class="rec-cell" data-acao="recursos">${nomesRec || '<span style="color:var(--cinza-500)">+ associar</span>'}</td>`,
        pred: `<td class="pred-cell-wrap" data-acao="pred">${filhos ? '<span style="color:var(--cinza-500)">n/d</span>' : (chipsPred || '<span style="color:var(--cinza-500)">+ ligar</span>')}</td>`
      };
      tr.innerHTML = this.ordemColunasTarefas().map(k => celulas[k]).join('');

      tr.addEventListener('click', (e) => {
        if (e.target.closest('input') || e.target.closest('[data-acao]') || e.target.closest('.toggle-filhos')) return;
        this.selecionarTarefa(t.id, e);
      });
      tr.querySelector('.toggle-filhos').addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.colapsadas.has(t.id)) this.colapsadas.delete(t.id); else this.colapsadas.add(t.id);
        this.renderTabelaTarefas();
        this.renderGanttAtual();
      });
      tr.querySelectorAll('input[data-campo]').forEach(inp => {
        inp.addEventListener('click', (e) => e.stopPropagation());
        inp.addEventListener('change', () => { this.selecionadaId = t.id; this.selecionadasIds = new Set([t.id]); this.atualizarCampoTarefa(t.id, inp.dataset.campo, inp.value); });
      });
      const btnComentarios = tr.querySelector('[data-acao="comentarios"]');
      if (btnComentarios) btnComentarios.addEventListener('click', (e) => { e.stopPropagation(); this.abrirComentarios(t.id); });
      const btnPassos = tr.querySelector('[data-acao="passos"]');
      if (btnPassos) btnPassos.addEventListener('click', (e) => { e.stopPropagation(); this.abrirPassosDaTarefa(t.id); });
      if (podeEditar) {
        tr.querySelector('[data-acao="recursos"]').addEventListener('click', (e) => { e.stopPropagation(); this.selecionadaId = t.id; this.selecionadasIds = new Set([t.id]); this.abrirModalRecursos(t.id); });
        const predCell = tr.querySelector('[data-acao="pred"]');
        if (predCell && !filhos) predCell.addEventListener('click', (e) => { e.stopPropagation(); this.selecionadaId = t.id; this.selecionadasIds = new Set([t.id]); this.abrirModalPredecessoras(t.id); });
        const btnProgModo = tr.querySelector('[data-acao="progmodo"]');
        if (btnProgModo) btnProgModo.addEventListener('click', (e) => { e.stopPropagation(); this.alternarProgAuto(t.id); });
      }

      tbody.appendChild(tr);
    });
    this.atualizarBotoesTarefaSelecionada(p, podeEditar);
    this.agendarAvaliacaoCapacidade(p, pendentesCap);
  },
  // Avalia a sobrecarga de cada (tarefa, consultor) aos poucos, sem bloquear: um pedaço de ~12 ms de cada vez, começando pelas linhas
  // mais próximas do topo visível. Um desenho novo da tabela cancela o que ficou por fazer (this._tokenCap), e só acende ⚠ onde há
  // mesmo aviso/crítico — exatamente o mesmo critério de antes, só que chega alguns instantes depois da lista.
  agendarAvaliacaoCapacidade(p, pendentes) {
    const token = this._tokenCap = (this._tokenCap || 0) + 1;
    if (!pendentes.length) return;
    const painel = this.els.painelTabela;
    const topo = Math.floor(((painel && painel.scrollTop) || 0) / 34);
    const ordem = pendentes.slice().sort((a, b) => Math.abs(a.idx - topo) - Math.abs(b.idx - topo));
    let i = 0;
    const passo = () => {
      if (token !== this._tokenCap) return;
      const limite = performance.now() + 12;
      while (i < ordem.length && performance.now() < limite) {
        const x = ordem[i++];
        if (!x.tr.isConnected) continue;
        const marca = [...x.tr.querySelectorAll('[data-cap]')].find(el => el.dataset.cap === x.rid);
        if (!marca) continue;
        const resultado = Capacidade.avaliarAtribuicao(x.r, p.id, x.t.id, x.t.inicio, x.t.fim, x.pct);
        if (resultado.nivel !== 'aviso' && resultado.nivel !== 'critico') continue;
        marca.className = 'badge-rec ' + resultado.nivel;
        marca.title = Capacidade.descreverProblema(x.r.nome, resultado);
        marca.textContent = '⚠ ' + x.r.nome + x.sufixo;
      }
      if (i < ordem.length) setTimeout(passo, 0);
    };
    setTimeout(passo, 0);
  },
  // Formatar e Comentários vivem na barra de cima e atuam na tarefa selecionada (a última em que se clicou).
  atualizarBotoesTarefaSelecionada(p, podeEditar) {
    const btnFmt = document.getElementById('btnFormatarTarefa');
    if (btnFmt) btnFmt.style.display = podeEditar ? '' : 'none';
    const btn = document.getElementById('btnComentarios');
    if (!btn) return;
    const pode = !!p && !!Sync.temComentarios && this.possoVerProjeto(p.id);
    btn.style.display = pode ? '' : 'none';
    btn.querySelector('.ib-badge')?.remove();
    if (!pode) return;
    const t = this.selecionadaId ? this.tarefaPorId(p, this.selecionadaId) : null;
    const l = t ? this.comentariosDaTarefa(t.id) : [];
    const novos = t ? ComentariosLogica.porLer(l, this.usuarioAtualId, this._comUltimaVista(t.id)) : 0;
    btn.classList.toggle('com-novo', novos > 0);
    btn.dataset.tip = !t ? 'Comentários: seleciona primeiro uma tarefa' : (l.length ? `Comentários da tarefa selecionada (${l.length}${novos ? `, ${novos} por ler` : ''})` : 'Comentários da tarefa selecionada');
    if (l.length) btn.insertAdjacentHTML('beforeend', `<span class="ib-badge">${l.length}</span>`);
  },

  // Ordem atual das colunas da tabela de tarefas, lida diretamente do DOM do cabeçalho — assim
  // fica sempre sincronizada com o que o utilizador vê, sem precisar de guardar estado à parte.
  ordemColunasTarefas() {
    const ths = document.querySelectorAll('#tabelaTarefas thead th[data-col]');
    if (ths.length) return Array.from(ths).map(th => th.dataset.col);
    return ['nome', 'inicio', 'fim', 'dias', 'prog', 'horasReais', 'recursos', 'pred'];
  },
  // Clique normal seleciona só a linha; Ctrl/Cmd+clique acrescenta/remove; Shift+clique
  // seleciona o intervalo entre a última âncora e a linha clicada (como numa folha de cálculo).
  selecionarTarefa(id, e) {
    const p = this.projetoAtivo();
    const multi = e && (e.ctrlKey || e.metaKey);
    const intervalo = e && e.shiftKey;
    if (intervalo && this._ancoraSelecao && p) {
      const ordemIds = this.flattenVisivel(p).map(x => x.tarefa.id);
      const i1 = ordemIds.indexOf(this._ancoraSelecao), i2 = ordemIds.indexOf(id);
      if (i1 !== -1 && i2 !== -1) {
        const [a, b] = i1 < i2 ? [i1, i2] : [i2, i1];
        this.selecionadasIds = new Set(ordemIds.slice(a, b + 1));
      } else {
        this.selecionadasIds = new Set([id]);
      }
    } else if (multi) {
      if (this.selecionadasIds.has(id)) this.selecionadasIds.delete(id); else this.selecionadasIds.add(id);
      this._ancoraSelecao = id;
    } else {
      this.selecionadasIds = new Set([id]);
      this._ancoraSelecao = id;
    }
    this.selecionadaId = id;
    this.renderTabelaTarefas();
    this.renderGanttAtual();
  },
  // Lista de IDs de tarefas alvo das ações em lote (Subir/Descer/Indentar/Promover/Eliminar).
  idsSelecionados() {
    if (this.selecionadasIds && this.selecionadasIds.size) return Array.from(this.selecionadasIds);
    return this.selecionadaId ? [this.selecionadaId] : [];
  },

  renderGanttAtual() {
    const p = this.projetoAtivo();
    if (!p || !this.ganttVisivel) { this.els.ganttContainer.innerHTML = ''; return; }
    const lista = this.flattenVisivel(p);
    Gantt.render(this.els.ganttContainer, p, lista, {
      zoom: this.zoom,
      selecionadaId: this.selecionadaId,
      selecionadasIds: this.selecionadasIds,
      colapsadas: this.colapsadas
    });
  },

  // ---------- Exportar Gantt (CSV / Imagem / PDF) ----------
  nomeFicheiroExport(p, ext) {
    return `Gantt_${(p.idInterno || p.nome)}_${DateUtil.todayISO()}.${ext}`.replace(/[\\/:*?"<>|]/g, '_');
  },
  descarregarBlob(blob, nomeFicheiro) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nomeFicheiro;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  csvEscape(v) {
    const s = String(v === undefined || v === null ? '' : v);
    // Delimitador ";" (não ",") porque em pt-PT a vírgula é o separador decimal — o Excel local
    // só reconhece as colunas certas se usarmos ";".
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  },
  exportarCsv() {
    const p = this.projetoAtivo();
    if (!p) { this.toast('Escolhe um projeto primeiro.'); return; }
    const lista = this.flatten(p);
    const linhas = [['Tarefa', 'Início', 'Fim', 'Dias', '% Concl.', 'Horas Reais', 'Consultores', 'Predecessoras']];
    lista.forEach(({ tarefa: t, nivel }) => {
      const duracao = DateUtil.diffDays(DateUtil.parseISO(t.inicio), DateUtil.parseISO(t.fim)) + 1;
      const horasReais = this.horasReaisTarefa(p, t);
      const nomesRec = t.recursoIds.map(rid => (this.state.recursos.find(r => r.id === rid) || {}).nome).filter(Boolean).join('; ');
      const nomesPred = t.predecessores.map(pr => { const pt = this.tarefaPorId(p, pr.id); return pt ? `${pt.nome} (${pr.tipo})` : ''; }).filter(Boolean).join('; ');
      linhas.push(['  '.repeat(nivel) + t.nome, t.inicio, t.fim, duracao, t.progresso, horasReais || '', nomesRec, nomesPred]);
    });
    this.descarregarBlob(this.csvParaBlob(linhas), this.nomeFicheiroExport(p, 'csv'));
  },
  // Junta as linhas (array de arrays) num único ".csv" pronto a descarregar — mesmo separador ";"
  // e BOM UTF-8 usados em todas as exportações CSV da app (ver csvEscape).
  csvParaBlob(linhas) {
    const csv = linhas.map(l => l.map(v => this.csvEscape(v)).join(';')).join('\r\n');
    return new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  },
  exportarRegistosCsv() {
    const filtrados = this.registosFiltradosOrdenados();
    if (!filtrados.length) { this.toast('Sem registos para exportar — revê os filtros.'); return; }
    const linhas = [['Data', 'Pessoa', 'Tipo de Trabalho', 'Projeto', 'Cliente', 'Tarefa', 'Horas', 'Notas', 'Origem', 'Ligação à tarefa', 'Texto guardado no registo', 'Oportunidade (comercial)']];
    filtrados.forEach(r => {
      const a = this.auditarLigacaoRegisto(r);
      linhas.push([
        r.data, r.pessoa, this.tipoTrabalhoPorId(r.tipoTrabalhoId).nome, [r.projetoIdInterno, r.projetoNome].filter(Boolean).join(' — '), r.cliente || '',
        this.nomeTarefaRegisto(r), parseFloat(r.horas) || 0, r.notas || '', r.origem || '',
        !a ? 'n/a (sem projeto)' : (a.ok ? 'OK' : a.motivo), r.tarefaNome || '', r.oportunidadeTexto || ''
      ]);
    });
    this.descarregarBlob(this.csvParaBlob(linhas), `Registos_${DateUtil.todayISO()}.csv`);
  },
  // Copia, do SVG ainda ligado ao documento (onde var(--...) e as classes CSS já estão
  // resolvidas), as propriedades visuais para o clone que vai ser serializado sozinho — um SVG
  // isolado (fora do documento) não tem acesso à folha de estilos nem às variáveis CSS.
  inlinarEstilosSvg(orig, clone) {
    const props = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'font-size', 'font-weight', 'font-style', 'font-family', 'opacity', 'text-anchor'];
    const computado = getComputedStyle(orig);
    props.forEach(prop => {
      const v = computado.getPropertyValue(prop);
      if (v) clone.style.setProperty(prop, v);
    });
    for (let i = 0; i < orig.children.length; i++) this.inlinarEstilosSvg(orig.children[i], clone.children[i]);
  },
  svgParaImagem(svgEl, w, h) {
    return new Promise((resolve, reject) => {
      const clone = svgEl.cloneNode(true);
      this.inlinarEstilosSvg(svgEl, clone);
      clone.setAttribute('width', w);
      clone.setAttribute('height', h);
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const svgStr = new XMLSerializer().serializeToString(clone);
      const url = URL.createObjectURL(new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }));
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('falha ao converter o Gantt em imagem')); };
      img.src = url;
    });
  },
  async exportarImagem() {
    const p = this.projetoAtivo();
    if (!p) { this.toast('Escolhe um projeto primeiro.'); return; }
    if (!this.ganttVisivel) { this.toast('O mapa de Gantt está escondido: mostra-o primeiro (botão do gráfico na barra) para o exportar.'); return; }
    const svgs = this.els.ganttContainer.querySelectorAll('svg');
    if (svgs.length < 2) { this.toast('Nada para exportar.'); return; }
    const [headerSvg, bodySvg] = svgs;
    const w = Math.max(parseFloat(headerSvg.getAttribute('width')) || 0, parseFloat(bodySvg.getAttribute('width')) || 0);
    const hHeader = parseFloat(headerSvg.getAttribute('height')) || 0;
    const hBody = parseFloat(bodySvg.getAttribute('height')) || 0;
    const escala = 2; // exporta a 2x para ficar nítido também em ecrãs de alta densidade
    const canvas = document.createElement('canvas');
    canvas.width = w * escala;
    canvas.height = (hHeader + hBody) * escala;
    const ctx = canvas.getContext('2d');
    ctx.scale(escala, escala);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, hHeader + hBody);
    try {
      const imgHeader = await this.svgParaImagem(headerSvg, w, hHeader);
      ctx.drawImage(imgHeader, 0, 0, w, hHeader);
      const imgBody = await this.svgParaImagem(bodySvg, w, hBody);
      ctx.drawImage(imgBody, 0, hHeader, w, hBody);
    } catch (err) {
      this.toast('Erro ao gerar a imagem: ' + err.message);
      return;
    }
    canvas.toBlob(blob => this.descarregarBlob(blob, this.nomeFicheiroExport(p, 'png')), 'image/png');
  },
  // PDF via diálogo de impressão do browser — sem bibliotecas novas. A regra @media print em
  // style.css já esconde tudo menos o Gantt sozinha (só se ativa em impressão, nunca no ecrã).
  exportarPdf() {
    const p = this.projetoAtivo();
    if (!p) { this.toast('Escolhe um projeto primeiro.'); return; }
    window.print();
  },

  // ---------- Horas → Análise ----------
  // Onde as equipas registam horas (por equipa/departamento/pessoa/projeto/tipo de trabalho), com
  // período e filtros, mais a exportação CSV dos registos de um período. Só para Administradores e
  // Team Leaders/Diretores: um Administrador vê tudo; os outros só os registos das pessoas das
  // equipas que lideram (recursosDaMinhaLideranca), em qualquer projeto. Só leitura; as contas
  // vivem em js/analise-horas.js (testado à parte).
  filtrosAnalise: { preset: 'mes', de: '', ate: '', dept: '', equipa: '', pessoa: '', tipo: '', cliente: '', oportunidade: '', projeto: '', agrupar: 'equipa', gran: 'semana' },
  ANALISE_DIMENSOES: {
    equipa: { chave: i => i.equipaId || '__sem__', filtro: 'equipa', titulo: 'equipa' },
    departamento: { chave: i => i.deptId || '__sem__', filtro: 'dept', titulo: 'departamento' },
    pessoa: { chave: i => i.pessoa, filtro: 'pessoa', titulo: 'pessoa' },
    projeto: { chave: i => i.projetoKey || '__sem__', filtro: 'projeto', titulo: 'projeto' },
    cliente: { chave: i => App.chaveClienteAnalise(i), filtro: 'cliente', titulo: 'cliente' },
    oportunidade: { chave: i => App.chaveOportunidadeAnalise(i), filtro: 'oportunidade', titulo: 'oportunidade' },
    tipo: { chave: i => i.tipoKey, filtro: 'tipo', titulo: 'tipo de trabalho' }
  },
  // Cliente/oportunidade de um item: horas internas não têm cliente (não é falta de preenchimento); horas comerciais sem oportunidade
  // indicada, sim — ficam numa linha própria para se ver quanto tempo ainda não diz a quê se dedicou.
  chaveClienteAnalise(i) { return i.clienteKey || ((i.emProjeto || i.comercial) ? '__sem__' : '__interno__'); },
  chaveOportunidadeAnalise(i) { return i.oportunidadeKey || (AnaliseHoras.ehComercial(i) ? '__sem__' : '__fora__'); },
  podeVerAnalise() { return this.souAdmin() || this.souLiderDeAlgumaEquipa(); },
  analiseRecursosEscopo() { return this.souAdmin() ? this.state.recursos : this.recursosDaMinhaLideranca(); },
  // Registos do período (dentro do que o papel deixa ver), já com departamento/equipa/tipo/projeto
  // resolvidos. "comFiltros" aplica os filtros de Direção/Área/Pessoa/Tipo/Projeto — por omissão os
  // do ecrã (filtrosAnalise), mas abrirModalExportarRegistos passa aqui os seus próprios (filtros
  // independentes, só para a exportação, sem mexer no que está visível no ecrã de Análise).
  itensAnalise({ de, ate, comFiltros, filtros }) {
    const f = filtros || this.filtrosAnalise;
    const admin = this.souAdmin();
    const idsEscopo = new Set(this.analiseRecursosEscopo().map(r => r.id));
    const porNome = new Map(this.state.recursos.map(r => [r.nome, r]));
    const rotulos = { equipa: new Map(), departamento: new Map(), pessoa: new Map(), projeto: new Map(), tipo: new Map(), cliente: new Map(), oportunidade: new Map() };
    const itens = [];
    // Registos antigos só trazem o código interno do projeto; os recentes trazem também o id. Para o mesmo projeto não
    // aparecer duas vezes (nos filtros, nos gráficos e no "real vs. previsto"), a chave é sempre o id do projeto
    // quando ele existe, e o rótulo vem do projeto (não do texto de cada registo).
    const projetoDoRegisto = (r) => {
      if (r.projetoId && this.state.projetos[r.projetoId]) return this.state.projetos[r.projetoId];
      return r.projetoIdInterno ? Object.values(this.state.projetos).find(p => p.idInterno === r.projetoIdInterno) || null : null;
    };
    this.state.registos.forEach(r => {
      if (!r.data || r.data < de || r.data > ate) return;
      const rec = porNome.get(r.pessoa) || null;
      if (!admin && !(rec && idsEscopo.has(rec.id))) return;
      const org = this.orgDoRecurso(rec);
      const tipo = this.tipoTrabalhoPorId(r.tipoTrabalhoId);
      const emProjeto = !!(r.projetoIdInterno || r.projetoId);
      const projReal = emProjeto ? projetoDoRegisto(r) : null;
      const idInt = projReal ? (projReal.idInterno || '') : (r.projetoIdInterno || '');
      const nomeProj = projReal ? projReal.nome : (r.projetoNome || '');
      const clienteProj = projReal ? (projReal.cliente || '') : (r.cliente || '');
      const projetoRotulo = emProjeto ? this.montarRotuloProjeto(clienteProj, nomeProj, idInt) : 'Sem projeto';
      // Cliente: o do projeto ou, nas horas comerciais (sem projeto), o que o registo indica. Oportunidade: só nas horas comerciais.
      const comercial = !!tipo.comercial;
      const clienteNome = emProjeto ? clienteProj : (comercial ? (r.cliente || '') : '');
      const opComercial = comercial && !emProjeto;
      const i = {
        registo: r, data: r.data, horas: parseFloat(r.horas) || 0, pessoa: r.pessoa,
        comercial, clienteNome, clienteKey: AnaliseHoras.chaveCliente(clienteNome),
        oportunidade: opComercial ? (r.oportunidadeTexto || '') : '',
        oportunidadeKey: opComercial ? (r.crmOportunidadeId || (r.oportunidadeTexto ? 't:' + AnaliseHoras.chaveCliente(r.oportunidadeTexto) : '')) : '',
        tarefa: emProjeto ? (r.tarefaNome || '') : '',
        equipaId: org.equipaId, equipa: org.equipaNome, deptId: org.deptId, dept: org.deptNome,
        projetoKey: emProjeto ? (projReal ? projReal.id : (r.projetoId || r.projetoIdInterno)) : '', projeto: projetoRotulo, emProjeto, cliente: emProjeto ? clienteProj : '',
        tipoKey: tipo.id || '__projeto__', tipo: tipo.nome
      };
      if (comFiltros) {
        if (f.dept && (i.deptId || '__sem__') !== f.dept) return;
        if (f.equipa && i.equipaId !== f.equipa) return;
        if (f.pessoa && i.pessoa !== f.pessoa) return;
        if (f.tipo && i.tipoKey !== f.tipo) return;
        if (f.projeto && (i.projetoKey || '__sem__') !== f.projeto) return;
        if (f.cliente && this.chaveClienteAnalise(i) !== f.cliente) return;
        if (f.oportunidade && this.chaveOportunidadeAnalise(i) !== f.oportunidade) return;
      }
      itens.push(i);
      rotulos.equipa.set(i.equipaId || '__sem__', i.equipa);
      rotulos.departamento.set(i.deptId || '__sem__', i.dept);
      rotulos.pessoa.set(i.pessoa, i.pessoa);
      rotulos.projeto.set(i.projetoKey || '__sem__', i.projeto);
      rotulos.tipo.set(i.tipoKey, i.tipo);
      const kc = this.chaveClienteAnalise(i);
      if (!rotulos.cliente.has(kc)) rotulos.cliente.set(kc, kc === '__sem__' ? AnaliseHoras.SEM_CLIENTE : kc === '__interno__' ? 'Sem cliente (trabalho interno)' : i.clienteNome);
      const ko = this.chaveOportunidadeAnalise(i);
      if (!rotulos.oportunidade.has(ko)) rotulos.oportunidade.set(ko, ko === '__sem__' ? AnaliseHoras.SEM_OPORTUNIDADE : ko === '__fora__' ? 'Fora da atividade comercial' : (i.oportunidade || 'Oportunidade do registo'));
    });
    return { itens, rotulos };
  },
  formatarHorasAnalise(h) { return (Math.round(h * 10) / 10).toLocaleString('pt-PT') + 'h'; },
  renderAnalise() {
    const e = this.els;
    if (!e.anKpis || !this.podeVerAnalise()) return;
    const f = this.filtrosAnalise;
    const hoje = DateUtil.todayISO();
    if (f.preset !== 'custom') { const iv = AnaliseHoras.intervaloPreset(f.preset, hoje); f.de = iv.de; f.ate = iv.ate; }
    else if (!f.de || !f.ate) { const iv = AnaliseHoras.intervaloPreset('mes', hoje); f.de = f.de || iv.de; f.ate = f.ate || iv.ate; }
    e.anPeriodo.value = f.preset; e.anDe.value = f.de; e.anAte.value = f.ate; e.anAgrupar.value = f.agrupar; e.anGran.value = f.gran;
    const rec = this.aplicarFiltroOrg(e.anDept, e.anEquipa, this.analiseRecursosEscopo(), f);
    f.dept = e.anDept.value; f.equipa = e.anEquipa.value;
    e.anPessoa.innerHTML = '<option value="">Todas</option>' + this.opcoesPessoasPorDepartamento(rec, r => r.nome);
    e.anPessoa.value = rec.some(r => r.nome === f.pessoa) ? f.pessoa : ''; f.pessoa = e.anPessoa.value;
    // Opções de Tipo/Projeto: tudo o que existe nos registos deste âmbito (independente do período).
    const baseAn = this.itensAnalise({ de: '0000-01-01', ate: '9999-12-31', comFiltros: false });
    const base = baseAn.rotulos;
    const ordenar = (m) => [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt'));
    e.anTipo.innerHTML = '<option value="">Todos</option>' + ordenar(base.tipo).map(([k, n]) => `<option value="${escapeAttr(k)}">${escapeHtml(n)}</option>`).join('');
    e.anTipo.value = base.tipo.has(f.tipo) ? f.tipo : ''; f.tipo = e.anTipo.value;
    e.anProjeto.innerHTML = '<option value="">Todos</option>' + ordenar(base.projeto).map(([k, n]) => `<option value="${escapeAttr(k)}">${escapeHtml(n)}</option>`).join('');
    e.anProjeto.value = base.projeto.has(f.projeto) ? f.projeto : ''; f.projeto = e.anProjeto.value;
    // Cliente: os clientes reais (do projeto ou indicados nas horas comerciais). Oportunidade: só as das horas comerciais, e só as do
    // cliente escolhido quando há um.
    const especial = k => k === '__sem__' || k === '__interno__' || k === '__fora__';
    e.anCliente.innerHTML = '<option value="">Todos</option>' + ordenar(new Map([...base.cliente].filter(([k]) => !especial(k)))).map(([k, n]) => `<option value="${escapeAttr(k)}">${escapeHtml(n)}</option>`).join('');
    e.anCliente.value = base.cliente.has(f.cliente) && !especial(f.cliente) ? f.cliente : ''; f.cliente = e.anCliente.value;
    const opsOpcoes = new Map();
    baseAn.itens.filter(i => AnaliseHoras.ehComercial(i) && i.oportunidadeKey && (!f.cliente || this.chaveClienteAnalise(i) === f.cliente))
      .forEach(i => { if (!opsOpcoes.has(i.oportunidadeKey)) opsOpcoes.set(i.oportunidadeKey, (i.oportunidade || 'Oportunidade do registo') + (i.clienteNome ? ' — ' + i.clienteNome : '')); });
    e.anOportunidade.innerHTML = '<option value="">Todas</option>' + ordenar(opsOpcoes).map(([k, n]) => `<option value="${escapeAttr(k)}">${escapeHtml(n)}</option>`).join('');
    e.anOportunidade.value = opsOpcoes.has(f.oportunidade) ? f.oportunidade : ''; f.oportunidade = e.anOportunidade.value;
    this.renderMigalhasAnalise();

    this.aplicarVisibilidadeGraficosAnalise();
    const dim = this.ANALISE_DIMENSOES[f.agrupar] || this.ANALISE_DIMENSOES.equipa;
    e.anTituloBarras.textContent = `Horas por ${dim.titulo}`;
    if (f.de > f.ate) {
      e.anKpis.innerHTML = '<p class="hint">A data inicial é depois da final.</p>';
      e.anBarras.innerHTML = e.anEvolucao.innerHTML = e.anLegenda.innerHTML = e.anTabela.innerHTML = e.anRegistosTabela.innerHTML = ''; e.anRegistos.hidden = true;
      this.limparGraficosAnalise('');
      return;
    }
    const { itens, rotulos } = this.itensAnalise({ de: f.de, ate: f.ate, comFiltros: true });
    const rotulo = (chave) => chave === 'Outros' ? 'Outros' : (rotulos[f.agrupar].get(chave) || chave);
    const k = AnaliseHoras.kpis(itens);
    const kpi = (valor, texto) => `<div class="an-kpi"><b>${valor}</b><span>${texto}</span></div>`;
    e.anKpis.innerHTML = kpi(this.formatarHorasAnalise(k.horas), 'Horas registadas') + kpi(k.pessoas, 'Pessoas') + kpi(k.projetos, 'Projetos') +
      kpi(Math.round(k.pctProjeto * 100) + '%', 'Horas em projeto') +
      (k.horasComercial > 0 ? kpi(this.formatarHorasAnalise(k.horasComercial), 'Horas comerciais') + kpi(k.clientes, 'Clientes') + kpi(k.oportunidades, 'Oportunidades') : '');
    if (!itens.length) {
      const vazio = '<p class="hint">Sem registos neste período/filtro.</p>';
      e.anBarras.innerHTML = vazio; e.anEvolucao.innerHTML = ''; e.anLegenda.innerHTML = ''; e.anTabela.innerHTML = ''; e.anRegistosTabela.innerHTML = ''; e.anRegistos.hidden = true;
      this.limparGraficosAnalise(vazio);
      this.renderPreenchimentoAnalise(rec, f, hoje);    // quem não registou nada também conta (0%)
      return;
    }
    const serie = AnaliseHoras.seriePorCategoria(itens, f.gran, dim.chave, f.de, f.ate);
    const cor = new Map(serie.categorias.map(c => [c.chave, c.cor]));

    // Barras: o que cada categoria pesa no total — clicar filtra por ela.
    const totais = AnaliseHoras.totaisPor(itens, dim.chave);
    const maximo = totais[0].horas || 1;
    const MAX_LINHAS = 12;
    e.anBarras.innerHTML = totais.slice(0, MAX_LINHAS).map(t => `
      <div class="an-linha" role="button" tabindex="0" data-an-chave="${escapeAttr(t.chave)}" title="${escapeAttr(rotulo(t.chave))} — ${this.formatarHorasAnalise(t.horas)}. Clica para filtrar.">
        <span class="an-rot">${escapeHtml(rotulo(t.chave))}</span>
        <span class="an-barra"><i style="width:${Math.max(2, t.horas / maximo * 100)}%;background:${cor.get(t.chave) || AnaliseHoras.COR_OUTROS}"></i></span>
        <span class="an-val">${this.formatarHorasAnalise(t.horas)} · ${Math.round(t.horas / k.horas * 100)}%</span>
      </div>`).join('') + (totais.length > MAX_LINHAS ? `<p class="hint" style="margin:6px 6px 0;">+ ${totais.length - MAX_LINHAS} mais na tabela abaixo.</p>` : '');

    // Evolução: colunas empilhadas por período, pela mesma dimensão e cores das barras.
    const teto = Math.max(...serie.periodos.map(p => serie.totais[p]), 1);
    e.anEvolucao.innerHTML = `<div class="an-evol">${serie.periodos.map(p => {
      const segs = serie.categorias.filter(c => serie.valores[p][c.chave]).map(c => {
        const h = serie.valores[p][c.chave];
        return `<div class="an-seg" style="height:${h / teto * 100}%;background:${c.cor}" title="${escapeAttr(AnaliseHoras.rotuloPeriodo(p, f.gran))} · ${escapeAttr(rotulo(c.chave))}: ${this.formatarHorasAnalise(h)}"></div>`;
      }).join('');
      return `<div class="an-col" title="${escapeAttr(AnaliseHoras.rotuloPeriodo(p, f.gran))}: ${this.formatarHorasAnalise(serie.totais[p])}">${segs}</div>`;
    }).join('')}</div>
      <div class="an-eixo">${serie.periodos.map((p, idx) => `<span>${idx % Math.ceil(serie.periodos.length / 12) === 0 ? AnaliseHoras.rotuloPeriodo(p, f.gran) : ''}</span>`).join('')}</div>`;
    e.anLegenda.innerHTML = serie.categorias.map(c => `<span><i style="background:${c.cor}"></i>${escapeHtml(rotulo(c.chave))}</span>`).join('');

    // Tabela de detalhe: todas as categorias, com pessoas e projetos distintos.
    const linhas = totais.map(t => {
      const doGrupo = itens.filter(i => dim.chave(i) === t.chave);
      return `<tr><td>${escapeHtml(rotulo(t.chave))}</td><td>${this.formatarHorasAnalise(t.horas)}</td><td>${Math.round(t.horas / k.horas * 1000) / 10}%</td>
        <td>${new Set(doGrupo.map(i => i.pessoa)).size}</td><td>${new Set(doGrupo.filter(i => i.emProjeto).map(i => i.projetoKey)).size}</td></tr>`;
    }).join('');
    e.anTabela.innerHTML = `<thead><tr><th>${escapeHtml(dim.titulo.charAt(0).toUpperCase() + dim.titulo.slice(1))}</th><th>Horas</th><th>% do total</th><th>Pessoas</th><th>Projetos</th></tr></thead>
      <tbody>${linhas}</tbody>
      <tfoot><tr><td><b>Total</b></td><td><b>${this.formatarHorasAnalise(k.horas)}</b></td><td>100%</td><td>${k.pessoas}</td><td>${k.projetos}</td></tr></tfoot>`;

    this.renderRegistosAnalise(itens);

    // ---- Painéis extra (independentes de "Ver por"; respeitam todos os filtros do ecrã) ----
    const horas = h => this.formatarHorasAnalise(h);
    // 1) Horas por tipo de atividade — gráfico circular + legenda (clicar filtra por esse tipo).
    const tipos = AnaliseHoras.composicao(itens, i => i.tipoKey, 7);
    const nomeTipo = (chave) => chave === 'Outros' ? 'Outros' : (rotulos.tipo.get(chave) || chave);
    const RAIO = 44, CIRC = 2 * Math.PI * RAIO;
    const fatias = AnaliseHoras.fatiasCirculares(tipos);
    e.anTipoDonut.innerHTML = `<div class="an-donut-wrap">
        <svg class="an-donut" viewBox="0 0 120 120" role="img" aria-label="Horas por tipo de atividade">
          <circle cx="60" cy="60" r="${RAIO}" class="an-donut-fundo"></circle>
          ${fatias.map(f => `<circle class="an-donut-fatia" cx="60" cy="60" r="${RAIO}" stroke="${f.cor}" stroke-dasharray="${(f.pct * CIRC).toFixed(2)} ${CIRC.toFixed(2)}" stroke-dashoffset="${(-f.inicio * CIRC).toFixed(2)}" transform="rotate(-90 60 60)"${f.chave === 'Outros' ? '' : ` data-an-tipo="${escapeAttr(f.chave)}"`}><title>${escapeHtml(nomeTipo(f.chave))}: ${horas(tipos.find(t => t.chave === f.chave).horas)} (${Math.round(f.pct * 100)}%)</title></circle>`).join('')}
          <text x="60" y="58" class="an-donut-total">${escapeHtml(horas(k.horas))}</text>
          <text x="60" y="73" class="an-donut-sub">registadas</text>
        </svg>
        <div class="an-donut-leg">${tipos.map(t => `
          <div class="an-leg-linha${t.chave === 'Outros' ? ' an-leg-fixa' : ''}"${t.chave === 'Outros' ? '' : ` role="button" tabindex="0" data-an-tipo="${escapeAttr(t.chave)}" title="Clica para filtrar por este tipo."`}>
            <i style="background:${t.cor}"></i><span class="an-rot">${escapeHtml(nomeTipo(t.chave))}</span>
            <span class="an-val">${horas(t.horas)} · ${Math.round(t.pct * 100)}%</span>
          </div>`).join('')}</div>
      </div>`;

    // 2) Por pessoa: horas em projeto vs. horas nas demais atividades (clicar filtra pela pessoa).
    const pv = AnaliseHoras.projetoVsOutras(itens, 12);
    const topoPv = pv.linhas[0] ? pv.linhas[0].total || 1 : 1;
    const COR_PROJETO = AnaliseHoras.PALETA[0], COR_OUTRAS = AnaliseHoras.PALETA[1];
    e.anPessoasPV.innerHTML = pv.linhas.map(l => `
      <div class="an-linha" role="button" tabindex="0" data-an-pessoa="${escapeAttr(l.pessoa)}" title="${escapeAttr(l.pessoa)} — ${horas(l.projeto)} em projeto, ${horas(l.outras)} nas demais atividades. Clica para filtrar.">
        <span class="an-rot">${escapeHtml(l.pessoa)}</span>
        <span class="an-barra"><span class="an-pv" style="width:${Math.max(2, l.total / topoPv * 100)}%">${l.projeto ? `<i style="flex:${l.projeto};background:${COR_PROJETO}"></i>` : ''}${l.outras ? `<i style="flex:${l.outras};background:${COR_OUTRAS}"></i>` : ''}</span></span>
        <span class="an-val">${horas(l.total)} · ${Math.round(l.projeto / (l.total || 1) * 100)}% projeto</span>
      </div>`).join('') +
      `<div class="an-legenda"><span><i style="background:${COR_PROJETO}"></i>Horas em projeto</span><span><i style="background:${COR_OUTRAS}"></i>Horas nas demais atividades</span></div>` +
      (pv.restantes ? `<p class="hint" style="margin:6px 6px 0;">+ ${pv.restantes} pessoa(s) com menos horas, só na tabela do Excel exportado.</p>` : '');

    // 3) Desdobrar: clientes (projeto + atividade comercial), oportunidades (comerciais) e tarefas (de um só projeto). Clicar filtra e os
    //    outros painéis acompanham. As oportunidades e as tarefas só aparecem quando há com que as preencher.
    const cli = AnaliseHoras.porCliente(itens, 10);
    e.anClientes.innerHTML = this.htmlLinhasDesdobro(cli, 'an-cliente', 'Sem horas de projeto nem comerciais neste período/filtro.') +
      (() => { const sem = cli.linhas.find(l => !l.chave && l.comercial > 0); return sem ? `<p class="hint" style="margin:6px 6px 0;">⚠ ${horas(sem.comercial)} de atividade comercial sem cliente indicado: convém indicá-lo ao registar as horas.</p>` : ''; })();
    const mostraOp = !this.analiseGraficoOculto('oportunidades') && AnaliseHoras.temComerciais(itens);
    this.mostrarCartaoAnalise('oportunidades', mostraOp);
    if (mostraOp) e.anOportunidades.innerHTML = this.htmlLinhasDesdobro(AnaliseHoras.porOportunidade(itens, 10), 'an-oportunidade', 'Sem horas comerciais neste período/filtro.');
    const mostraTar = !this.analiseGraficoOculto('tarefas') && k.projetos === 1;
    this.mostrarCartaoAnalise('tarefas', mostraTar);
    if (mostraTar) e.anTarefas.innerHTML = this.htmlLinhasDesdobro(AnaliseHoras.porTarefa(itens, 12), null, 'Sem horas em projeto neste período/filtro.');

    // ---- Gráficos extra (só se estiverem visíveis) ----
    this.renderPreenchimentoAnalise(rec, f, hoje);
    const precisaAcumulado = !this.analiseGraficoOculto('previstoReal') || !this.analiseGraficoOculto('acumulado');
    const todosAcum = precisaAcumulado ? this.itensAnalise({ de: '0000-01-01', ate: '9999-12-31', comFiltros: false }).itens : [];
    this.renderPrevistoRealAnalise(itens, rotulos, todosAcum);
    this.renderCalorAnalise(itens, f);
    this.renderDiaSemanaAnalise(itens);
    this.renderAcumuladoAnalise(f, todosAcum, hoje);
  },
  // ---------- Análise: escolha dos gráficos e gráficos extra ----------
  // Cada cartão do ecrã tem data-grafico="chave"; a pessoa escolhe os que quer ver em "⚙ Gráficos" (preferência só deste
  // browser, como o painel do Início). Os gráficos escondidos nem se calculam.
  GRAFICOS_ANALISE: [
    { key: 'barras', label: 'Horas por equipa / pessoa / projeto… (segundo "Ver por")' },
    { key: 'evolucao', label: 'Evolução no tempo' },
    { key: 'tipo', label: 'Horas por tipo de atividade' },
    { key: 'pv', label: 'Horas em projeto vs. horas nas demais atividades, por pessoa' },
    { key: 'clientes', label: 'Horas por cliente (projeto + atividade comercial)' },
    { key: 'oportunidades', label: 'Horas por oportunidade (aparece quando há atividade comercial)' },
    { key: 'tarefas', label: 'Horas por tarefa (aparece ao escolher um só projeto)' },
    { key: 'preenchimento', label: 'Preenchimento do registo, por pessoa' },
    { key: 'previstoReal', label: 'Real vs. previsto (e vendido), por projeto' },
    { key: 'calor', label: 'Mapa de calor: pessoa × período' },
    { key: 'diaSemana', label: 'Horas por dia da semana' },
    { key: 'acumulado', label: 'Acumulado: real vs. previsto (de um projeto)' }
  ],
  GRAFICOS_ANALISE_ESCONDIDOS_POR_OMISSAO: ['calor', 'acumulado'],
  analiseGraficosOcultosSet() {
    const guardado = this.lerPrefsUI().analiseGraficosOcultos;
    return new Set(Array.isArray(guardado) ? guardado : this.GRAFICOS_ANALISE_ESCONDIDOS_POR_OMISSAO);
  },
  analiseGraficoOculto(key) { return this.analiseGraficosOcultosSet().has(key); },
  aplicarVisibilidadeGraficosAnalise() {
    const ocultos = this.analiseGraficosOcultosSet();
    document.querySelectorAll('#anGraficos [data-grafico]').forEach(c => { c.hidden = ocultos.has(c.dataset.grafico) || this.CARTOES_CONTEXTUAIS_ANALISE.includes(c.dataset.grafico); });
  },
  renderPainelGraficosAnalise() {
    const painel = this.els.painelAnaliseGraficos;
    if (!painel) return;
    const ocultos = this.analiseGraficosOcultosSet();
    painel.innerHTML = this.GRAFICOS_ANALISE.map(g => `
      <label style="display:flex;gap:8px;align-items:center;padding:5px 12px;font-size:12.5px;cursor:pointer;">
        <input type="checkbox" data-grafico-escolha="${g.key}" ${ocultos.has(g.key) ? '' : 'checked'}> ${escapeHtml(g.label)}
      </label>`).join('') + `<div style="padding:6px 12px 2px;display:flex;gap:10px;font-size:12px;">
        <a href="#" data-grafico-todos="1">Mostrar todos</a><a href="#" data-grafico-todos="0">Repor padrão</a></div>`;
    painel.querySelectorAll('input[data-grafico-escolha]').forEach(chk => chk.addEventListener('change', () => {
      const s = this.analiseGraficosOcultosSet();
      if (chk.checked) s.delete(chk.dataset.graficoEscolha); else s.add(chk.dataset.graficoEscolha);
      this.gravarPrefUI('analiseGraficosOcultos', [...s]);
      this.renderAnalise();
    }));
    painel.querySelectorAll('a[data-grafico-todos]').forEach(a => a.addEventListener('click', (ev) => {
      ev.preventDefault();
      this.gravarPrefUI('analiseGraficosOcultos', a.dataset.graficoTodos === '1' ? [] : this.GRAFICOS_ANALISE_ESCONDIDOS_POR_OMISSAO);
      this.renderPainelGraficosAnalise();
      this.renderAnalise();
    }));
  },
  alternarPainelGraficosAnalise() {
    const aberto = this.els.painelAnaliseGraficos.classList.toggle('aberto');
    if (aberto) this.renderPainelGraficosAnalise();
  },
  limparGraficosAnalise(texto) {
    const e = this.els;
    [e.anTipoDonut, e.anPessoasPV, e.anClientes, e.anOportunidades, e.anTarefas, e.anPreench, e.anPrevReal, e.anCalor, e.anDiaSemana, e.anAcumulado].forEach(el => { if (el) el.innerHTML = texto || ''; });
  },
  // Horas esperadas de uma pessoa num período: 8h por dia útil, sem fins de semana, feriados nem ausências.
  horasEsperadasPeriodo(recursoId, deISO, ateISO) {
    let h = 0;
    for (let d = DateUtil.parseISO(deISO), fim = DateUtil.parseISO(ateISO); d <= fim; d = DateUtil.addDays(d, 1)) {
      if (!Capacidade.ehFimDeSemana(d) && !Capacidade.ehFeriado(d) && !Capacidade.ehAusente(d, recursoId)) h += Capacidade.HORAS_DIA;
    }
    return h;
  },
  // Preenchimento do registo (horas registadas / esperadas até ontem). Não segue os filtros de Tipo/Projeto: conta todas as horas.
  renderPreenchimentoAnalise(rec, f, hoje) {
    const e = this.els;
    if (this.analiseGraficoOculto('preenchimento') || !e.anPreench) return;
    const ontem = DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(hoje), -1));
    const fim = f.ate < ontem ? f.ate : ontem;
    if (fim < f.de) { e.anPreench.innerHTML = '<p class="hint">O período ainda não começou.</p>'; return; }
    const registado = new Map();
    this.itensAnalise({ de: f.de, ate: fim, comFiltros: false }).itens.forEach(i => registado.set(i.pessoa, (registado.get(i.pessoa) || 0) + i.horas));
    const pessoas = rec.filter(r => !PessoasLogica.estaInativo(r, f.de) && (!f.pessoa || r.nome === f.pessoa))
      .map(r => ({ nome: r.nome, esperado: this.horasEsperadasPeriodo(r.id, f.de, fim), registado: registado.get(r.nome) || 0 }));
    const pr = AnaliseHoras.preenchimento(pessoas, 12);
    if (!pr.linhas.length) { e.anPreench.innerHTML = '<p class="hint">Sem pessoas com dias úteis neste período.</p>'; return; }
    const P = AnaliseHoras.PALETA;
    const corDe = pct => pct >= 0.95 ? P[2] : pct >= 0.7 ? P[4] : P[5];
    e.anPreench.innerHTML = `<p class="hint" style="margin:0 6px 6px;">Até ontem: ${this.formatarHorasAnalise(pr.registado)} registadas de ${this.formatarHorasAnalise(pr.esperado)} esperadas — <b>${Math.round(pr.pctGlobal * 100)}%</b>. Pior preenchimento primeiro.</p>` +
      pr.linhas.map(l => `
      <div class="an-linha an-linha-fixa" title="${escapeAttr(l.nome)} — ${this.formatarHorasAnalise(l.registado)} de ${this.formatarHorasAnalise(l.esperado)}">
        <span class="an-rot">${escapeHtml(l.nome)}</span>
        <span class="an-barra"><i style="width:${Math.max(2, Math.min(1, l.pct) * 100)}%;background:${corDe(l.pct)}"></i></span>
        <span class="an-val">${Math.round(l.pct * 100)}% · ${this.formatarHorasAnalise(l.registado)}/${this.formatarHorasAnalise(l.esperado)}</span>
      </div>`).join('') +
      `<div class="an-legenda"><span><i style="background:${P[2]}"></i>95% ou mais</span><span><i style="background:${P[4]}"></i>70–95%</span><span><i style="background:${P[5]}"></i>abaixo de 70%</span></div>` +
      (pr.restantes ? `<p class="hint" style="margin:6px 6px 0;">+ ${pr.restantes} pessoa(s) com melhor preenchimento.</p>` : '');
  },
  // Horas previstas (soma das horas atribuídas às tarefas-folha) de um projeto, só das pessoas que o utilizador pode ver.
  horasPrevistasProjetoAnalise(p, idsEscopo, admin) {
    let previsto = 0;
    (p.tarefas || []).filter(t => !this.temFilhos(p, t.id)).forEach(t =>
      Object.entries(t.alocacoesHoras || {}).forEach(([rid, h]) => { if (admin || idsEscopo.has(rid)) previsto += Number(h) || 0; }));
    return previsto;
  },
  renderPrevistoRealAnalise(itens, rotulos, todosAcum) {
    const e = this.els;
    if (this.analiseGraficoOculto('previstoReal') || !e.anPrevReal) return;
    const admin = this.souAdmin();
    const idsEscopo = new Set(this.analiseRecursosEscopo().map(r => r.id));
    const real = new Map();
    todosAcum.forEach(i => { if (i.emProjeto) real.set(i.projetoKey, (real.get(i.projetoKey) || 0) + i.horas); });
    const projetos = Object.values(this.state.projetos);
    const lista = [...new Set(itens.filter(i => i.emProjeto).map(i => i.projetoKey))].map(chave => {
      const p = projetos.find(x => x.id === chave || x.idInterno === chave);
      if (!p) return null;
      return { chave, rotulo: rotulos.projeto.get(chave) || p.nome, real: real.get(chave) || 0, previsto: this.horasPrevistasProjetoAnalise(p, idsEscopo, admin), vendido: admin ? (Number(p.horasVendidas) || 0) : null };
    }).filter(Boolean);
    const r = AnaliseHoras.previstoVsReal(lista, 8);
    if (!r.linhas.length) { e.anPrevReal.innerHTML = '<p class="hint">Sem projetos neste período/filtro.</p>'; return; }
    const P = AnaliseHoras.PALETA;
    const teto = Math.max(...r.linhas.flatMap(l => [l.real, l.previsto, l.vendido || 0]), 1);
    const barra = (rot, h, cor) => `<div class="an-pr-linha"><span>${rot}</span><span class="an-barra"><i style="width:${h > 0 ? Math.max(2, h / teto * 100) : 0}%;background:${cor}"></i></span><span class="an-val">${this.formatarHorasAnalise(h)}</span></div>`;
    e.anPrevReal.innerHTML = r.linhas.map(l => `
      <div class="an-pr" title="${escapeAttr(l.rotulo)}">
        <div class="an-pr-rot"><span class="an-rot">${escapeHtml(l.rotulo)}</span>${l.pct === null ? '' : `<b class="${l.pct > 1 ? 'an-pr-acima' : ''}">${Math.round(l.pct * 100)}% do previsto</b>`}</div>
        ${barra('Real', l.real, P[0])}${barra('Previsto', l.previsto, P[1])}${l.vendido ? barra('Vendido', l.vendido, P[2]) : ''}
      </div>`).join('') + (r.restantes ? `<p class="hint" style="margin:6px 6px 0;">+ ${r.restantes} projeto(s) com menos horas.</p>` : '') +
      `<p class="hint" style="margin:6px 6px 0;">Real = todas as horas registadas no projeto (não só as do período).</p>`;
  },
  renderCalorAnalise(itens, f) {
    const e = this.els;
    if (this.analiseGraficoOculto('calor') || !e.anCalor) return;
    const m = AnaliseHoras.matrizPessoaSemana(itens, f.de, f.ate, f.gran, 15);
    if (!m.linhas.length) { e.anCalor.innerHTML = '<p class="hint">Sem registos neste período/filtro.</p>'; return; }
    const n = m.periodos.length, passo = Math.ceil(n / 12);
    const cab = m.periodos.map((p, i) => `<span class="an-calor-cab">${i % passo === 0 ? AnaliseHoras.rotuloPeriodo(p, f.gran) : ''}</span>`).join('');
    const COR = '42,110,166', TETO = f.gran === 'mes' ? 160 : 40;
    const linhas = m.linhas.map(l => `<span class="an-rot an-calor-rot" title="${escapeAttr(l.pessoa)}">${escapeHtml(l.pessoa)}</span>` + l.valores.map((h, i) =>
      `<span class="an-cel" style="${h ? `background:rgba(${COR},${(0.15 + Math.min(1, h / TETO) * 0.85).toFixed(2)})` : ''}" title="${escapeAttr(l.pessoa)} · ${AnaliseHoras.rotuloPeriodo(m.periodos[i], f.gran)}: ${this.formatarHorasAnalise(h)}"></span>`).join('')).join('');
    e.anCalor.innerHTML = `<div class="an-calor" style="grid-template-columns:minmax(80px,18%) repeat(${n},minmax(8px,1fr));"><span></span>${cab}${linhas}</div>
      <div class="an-legenda"><span><i style="background:rgba(${COR},.15)"></i>pouco</span><span><i style="background:rgba(${COR},1)"></i>${TETO}h ou mais por ${f.gran === 'mes' ? 'mês' : 'semana'}</span><span><i style="background:var(--cinza-100)"></i>sem registos</span></div>` +
      (m.restantes ? `<p class="hint" style="margin:6px 6px 0;">+ ${m.restantes} pessoa(s) com menos horas.</p>` : '');
  },
  renderDiaSemanaAnalise(itens) {
    const e = this.els;
    if (this.analiseGraficoOculto('diaSemana') || !e.anDiaSemana) return;
    const dias = AnaliseHoras.porDiaSemana(itens).filter(d => d.dia < 5 || d.horas > 0);
    const teto = Math.max(...dias.map(d => d.horas), 1), total = dias.reduce((s, d) => s + d.horas, 0) || 1;
    e.anDiaSemana.innerHTML = `<div class="an-evol">${dias.map(d => `<div class="an-col" title="${d.rotulo}: ${this.formatarHorasAnalise(d.horas)} (${Math.round(d.horas / total * 100)}%)"><div class="an-seg" style="height:${d.horas / teto * 100}%;background:${AnaliseHoras.PALETA[0]}"></div></div>`).join('')}</div>
      <div class="an-eixo">${dias.map(d => `<span>${d.rotulo}<br>${this.formatarHorasAnalise(d.horas)}</span>`).join('')}</div>`;
  },
  renderAcumuladoAnalise(f, todosAcum, hoje) {
    const e = this.els;
    if (this.analiseGraficoOculto('acumulado') || !e.anAcumulado) return;
    const p = f.projeto ? Object.values(this.state.projetos).find(x => x.id === f.projeto || x.idInterno === f.projeto) : null;
    if (!p) { e.anAcumulado.innerHTML = '<p class="hint">Escolhe um projeto no filtro "Projeto" para ver as horas acumuladas contra o previsto (ignora o período).</p>'; return; }
    const admin = this.souAdmin();
    const idsEscopo = new Set(this.analiseRecursosEscopo().map(r => r.id));
    const registos = todosAcum.filter(i => i.projetoKey === f.projeto).map(i => ({ data: i.data, horas: i.horas }));
    const tarefas = (p.tarefas || []).filter(t => !this.temFilhos(p, t.id)).map(t => ({
      inicio: t.inicio, fim: t.fim,
      horas: Object.entries(t.alocacoesHoras || {}).reduce((s, [rid, h]) => s + (admin || idsEscopo.has(rid) ? Number(h) || 0 : 0), 0)
    }));
    const r = AnaliseHoras.acumuladoSemanal({ registos, tarefas, hojeISO: hoje });
    if (!r.semanas.length) { e.anAcumulado.innerHTML = '<p class="hint">Este projeto ainda não tem horas registadas nem tarefas com horas previstas.</p>'; return; }
    const W = 440, H = 200, L = 42, R = 12, T = 12, B = 26, n = r.semanas.length;
    const teto = Math.max(...r.previsto, ...r.real.filter(v => v !== null), 1);
    const x = i => L + (n === 1 ? (W - L - R) / 2 : i * (W - L - R) / (n - 1));
    const y = v => T + (H - T - B) * (1 - v / teto);
    const linha = (serie) => serie.map((v, i) => v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`).filter(Boolean).join(' ');
    const iHoje = r.semanas.indexOf(r.semanaHoje);
    const P = AnaliseHoras.PALETA;
    const ticks = [0, teto / 2, teto];
    const ultimoReal = r.real.filter(v => v !== null).pop() || 0;
    e.anAcumulado.innerHTML = `<svg class="an-acum" viewBox="0 0 ${W} ${H}" role="img" aria-label="Horas acumuladas: real contra previsto">
        ${ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" class="an-acum-grelha"/><text x="${L - 5}" y="${(y(t) + 3).toFixed(1)}" class="an-acum-eixo" text-anchor="end">${Math.round(t)}h</text>`).join('')}
        ${iHoje >= 0 ? `<line x1="${x(iHoje).toFixed(1)}" x2="${x(iHoje).toFixed(1)}" y1="${T}" y2="${H - B}" class="an-acum-hoje"/><text x="${x(iHoje).toFixed(1)}" y="${H - B + 12}" class="an-acum-eixo" text-anchor="middle">hoje</text>` : ''}
        <polyline points="${linha(r.previsto)}" fill="none" stroke="${P[1]}" stroke-width="2" stroke-dasharray="5 4"/>
        <polyline points="${linha(r.real)}" fill="none" stroke="${P[0]}" stroke-width="2.5"/>
        <text x="${L}" y="${H - 6}" class="an-acum-eixo" text-anchor="start">${AnaliseHoras.rotuloPeriodo(r.semanas[0], 'semana')}</text>
        <text x="${W - R}" y="${H - 6}" class="an-acum-eixo" text-anchor="end">${AnaliseHoras.rotuloPeriodo(r.semanas[n - 1], 'semana')}</text>
      </svg>
      <div class="an-legenda"><span><i style="background:${P[0]}"></i>Real: ${this.formatarHorasAnalise(ultimoReal)}</span><span><i style="background:${P[1]}"></i>Previsto (total): ${this.formatarHorasAnalise(r.previsto[n - 1])}</span></div>`;
  },


  // Os cartões "contextuais" (oportunidades, tarefas) começam escondidos e só se mostram quando há com que os preencher.
  CARTOES_CONTEXTUAIS_ANALISE: ['oportunidades', 'tarefas'],
  mostrarCartaoAnalise(chave, mostrar) {
    const c = document.querySelector(`#anGraficos [data-grafico="${chave}"]`);
    if (c) c.hidden = !mostrar;
  },
  // Linhas de um painel de desdobro (cliente/oportunidade/tarefa): barra empilhada projeto + atividade comercial, e clicar filtra
  // (atributo "data-<atrib>"; sem atrib ou sem chave a linha é só informação).
  htmlLinhasDesdobro(r, atrib, vazio) {
    if (!r.linhas.length) return `<p class="hint">${escapeHtml(vazio)}</p>`;
    const P = AnaliseHoras.PALETA, horas = h => this.formatarHorasAnalise(h);
    const topo = r.linhas[0].horas || 1;
    const temP = r.linhas.some(l => l.projeto > 0), temC = r.linhas.some(l => l.comercial > 0);
    const linhas = r.linhas.map(l => {
      const filtravel = !!(atrib && l.chave);
      const parte = [l.projeto ? `${horas(l.projeto)} em projeto` : '', l.comercial ? `${horas(l.comercial)} em atividade comercial` : ''].filter(Boolean).join(', ');
      const dica = `${l.rotulo}${l.cliente ? ' (' + l.cliente + ')' : ''} — ${horas(l.horas)}${temP && temC && parte ? ' (' + parte + ')' : ''} · ${l.pessoas} pessoa(s)${filtravel ? '. Clica para filtrar.' : ''}`;
      return `<div class="an-linha${filtravel ? '' : ' an-linha-fixa'}"${filtravel ? ` role="button" tabindex="0" data-${atrib}="${escapeAttr(l.chave)}"` : ''} title="${escapeAttr(dica)}">
        <span class="an-rot">${escapeHtml(l.rotulo)}${l.cliente ? `<small class="an-rot-sub">${escapeHtml(l.cliente)}</small>` : ''}</span>
        <span class="an-barra"><span class="an-pv" style="width:${Math.max(2, l.horas / topo * 100)}%">${l.projeto ? `<i style="flex:${l.projeto};background:${P[0]}"></i>` : ''}${l.comercial ? `<i style="flex:${l.comercial};background:${P[1]}"></i>` : ''}</span></span>
        <span class="an-val">${horas(l.horas)} · ${Math.round(l.horas / (r.total || 1) * 100)}%</span>
      </div>`;
    }).join('');
    const leg = temP && temC ? `<div class="an-legenda"><span><i style="background:${P[0]}"></i>Em projeto</span><span><i style="background:${P[1]}"></i>Atividade comercial</span></div>` : '';
    return linhas + leg + (r.restantes ? `<p class="hint" style="margin:6px 6px 0;">+ ${r.restantes} com menos horas: escolhe um filtro para os ver.</p>` : '');
  },
  // Registos que compõem os números (com as notas: é aí que se vê em que foi gasto o tempo). Abre sozinho quando há filtros de
  // drill-down (pessoa, tipo, cliente, oportunidade, projeto); sem filtros fica fechado, mas à mão.
  renderRegistosAnalise(itens) {
    const e = this.els, f = this.filtrosAnalise;
    const MAX = 300;
    const ordenados = [...itens].sort((a, b) => b.data.localeCompare(a.data) || a.pessoa.localeCompare(b.pessoa, 'pt'));
    const exigeNotas = i => !!this.tipoTrabalhoPorId(i.registo.tipoTrabalhoId || null).notasObrigatorias;
    const semNotas = ordenados.filter(i => !String(i.registo.notas || '').trim());
    const semNotasObrig = semNotas.filter(exigeNotas).length;
    const drill = !!(f.pessoa || f.tipo || f.cliente || f.oportunidade || f.projeto);
    e.anRegistos.hidden = !ordenados.length;
    if (!ordenados.length) { e.anRegistosTabela.innerHTML = ''; return; }
    if (drill && !e.anRegistos.dataset.fechadoPeloUtilizador) e.anRegistos.open = true;
    e.anRegistosTitulo.innerHTML = `Registos (${ordenados.length})` + (semNotas.length ? ` <span class="hint">· ${semNotas.length} sem notas${semNotasObrig ? `, <b style="color:var(--vermelho)">${semNotasObrig} de tipos com notas obrigatórias</b>` : ''}</span>` : '');
    const aonde = i => i.emProjeto ? `${i.projeto}${i.tarefa ? ' · ' + i.tarefa : ''}` : [i.clienteNome, i.oportunidade].filter(Boolean).join(' · ');
    e.anRegistosTabela.innerHTML = `<thead><tr><th>Data</th><th>Pessoa</th><th>Tipo</th><th>Projeto / cliente · oportunidade</th><th>Horas</th><th>Notas</th></tr></thead><tbody>` +
      ordenados.slice(0, MAX).map(i => {
        const notas = String(i.registo.notas || '').trim();
        const falta = !notas;
        return `<tr><td>${escapeHtml(DateUtil.formatShort(DateUtil.parseISO(i.data)))}</td><td>${escapeHtml(i.pessoa)}</td><td>${escapeHtml(i.tipo)}</td><td>${escapeHtml(aonde(i))}</td><td>${this.formatarHorasAnalise(i.horas)}</td>
          <td>${falta ? `<span class="hint"${exigeNotas(i) ? ' style="color:var(--vermelho);"' : ''}>— sem notas${exigeNotas(i) ? ' (obrigatórias)' : ''}</span>` : escapeHtml(notas)}</td></tr>`;
      }).join('') + `</tbody>` + (ordenados.length > MAX ? `<tfoot><tr><td colspan="6" class="hint">Mostram-se os ${MAX} mais recentes de ${ordenados.length}: restringe com os filtros para ver os restantes.</td></tr></tfoot>` : '');
  },
  // "A ver: Tipo: Atividade comercial › Cliente: X" — os filtros ativos, cada um com ✕ para o tirar.
  renderMigalhasAnalise() {
    const e = this.els, f = this.filtrosAnalise;
    const nome = sel => (sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent : '');
    const chips = [['dept', 'Direção', e.anDept], ['equipa', 'Área', e.anEquipa], ['pessoa', 'Pessoa', e.anPessoa], ['tipo', 'Tipo', e.anTipo],
      ['cliente', 'Cliente', e.anCliente], ['oportunidade', 'Oportunidade', e.anOportunidade], ['projeto', 'Projeto', e.anProjeto]]
      .filter(([k]) => f[k]).map(([k, rot, sel]) => `<button type="button" class="an-chip" data-an-limpar="${k}" title="Tirar este filtro">${rot}: <b>${escapeHtml(nome(sel))}</b> ✕</button>`);
    e.anMigalhas.hidden = !chips.length;
    e.anMigalhas.innerHTML = chips.length ? `<span class="hint">A ver:</span>${chips.join('<span class="an-chip-sep">›</span>')}` : '';
  },
  // Clicar numa fatia/linha dos painéis extra filtra por esse tipo, pessoa, cliente ou oportunidade.
  filtrarPainelExtra(ev) {
    if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
    const f = this.filtrosAnalise;
    const t = ev.target.closest('[data-an-tipo]');
    if (t) { ev.preventDefault(); f.tipo = t.dataset.anTipo; this.renderAnalise(); return; }
    const p = ev.target.closest('[data-an-pessoa]');
    if (p) { ev.preventDefault(); f.pessoa = p.dataset.anPessoa; this.renderAnalise(); return; }
    const c = ev.target.closest('[data-an-cliente]');
    if (c) { ev.preventDefault(); f.cliente = c.dataset.anCliente; f.oportunidade = ''; this.renderAnalise(); return; }
    const o = ev.target.closest('[data-an-oportunidade]');
    if (o) { ev.preventDefault(); f.oportunidade = o.dataset.anOportunidade; this.renderAnalise(); }
  },
  // Tirar um filtro pelo seu "✕". Tirar a Direção tira também a Área e a Pessoa (que dependem dela).
  tirarFiltroAnalise(k) {
    const f = this.filtrosAnalise;
    if (k === 'dept') Object.assign(f, { dept: '', equipa: '', pessoa: '' });
    else if (k === 'equipa') Object.assign(f, { equipa: '', pessoa: '' });
    else if (k === 'cliente') Object.assign(f, { cliente: '', oportunidade: '' });
    else f[k] = '';
    this.renderAnalise();
  },
  aplicarFiltrosAnalise(origem) {
    const e = this.els;
    const f = this.filtrosAnalise;
    const anterior = { dept: f.dept, equipa: f.equipa, pessoa: f.pessoa };
    f.preset = e.anPeriodo.value;
    if (origem === e.anDe || origem === e.anAte) f.preset = 'custom';
    if (f.preset === 'custom') { f.de = e.anDe.value || f.de; f.ate = e.anAte.value || f.ate; }
    f.agrupar = e.anAgrupar.value; f.gran = e.anGran.value;
    Object.assign(f, this.reagirMudancaFiltroOrg(anterior, { dept: e.anDept.value, equipa: e.anEquipa.value, pessoa: e.anPessoa.value }));
    f.tipo = e.anTipo.value; f.projeto = e.anProjeto.value;
    if (origem === e.anCliente) f.oportunidade = '';
    f.cliente = e.anCliente.value; if (origem !== e.anCliente) f.oportunidade = e.anOportunidade.value;
    this.renderAnalise();
  },
  // Clicar numa barra passa a filtrar por essa categoria (uma equipa também fixa o seu departamento).
  filtrarPelaBarra(chave) {
    const f = this.filtrosAnalise;
    const dim = this.ANALISE_DIMENSOES[f.agrupar];
    if (!dim || chave === '__sem__' || chave === '__interno__' || chave === '__fora__') { this.toast('Esta linha não se pode usar como filtro.'); return; }
    if (dim.filtro === 'equipa') {
      const eq = this.state.equipas.find(x => x.id === chave);
      f.dept = eq && eq.departamentoId ? eq.departamentoId : '__sem__'; f.pessoa = '';
    } else if (dim.filtro === 'dept') { f.equipa = ''; f.pessoa = ''; }
    f[dim.filtro] = chave;
    this.renderAnalise();
  },
  limparFiltrosAnalise() {
    Object.assign(this.filtrosAnalise, { preset: 'mes', dept: '', equipa: '', pessoa: '', tipo: '', cliente: '', oportunidade: '', projeto: '' });
    this.renderAnalise();
  },
  // Texto livre de um CSV: neutraliza células que o Excel interpretaria como fórmula (=, +, -, @).
  csvTexto(v) {
    const s = String(v === undefined || v === null ? '' : v);
    return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  },
  // Horas do Gestor que seguem para o orcprev nessa semana, por dia (arredondadas a 2 casas) — o que fica registado como "a carregar".
  horasEnviaveisSemana(recurso, sem) {
    const registos = this.state.registos.filter(r => r.pessoa === recurso.nome).filter(r => this.possoVerRegisto(r));
    const m = OrcprevLogica.horasEnviaveisPorDia(registos, id => this.state.tiposTrabalho.find(tt => tt.id === id), sem.inicio, sem.fim);
    Object.keys(m).forEach(d => { m[d] = Math.round(m[d] * 100) / 100; });
    return m;
  },
  // Linha de estado da semana no topo da modal "Horas → orcprev" ("já carregada", "por carregar: dias…").
  estadoOrcprevHtml(recurso, inicio) {
    if (typeof OrcprevEstado === 'undefined' || !OrcprevEstado.disponivel()) return '';
    const e = OrcprevEstado.estadoDe(recurso, inicio);
    if (e.estado === 'vazia') return '';
    const dias = e.diasEmFalta.map(d => `${d.slice(8)}/${d.slice(5, 7)}`).join(', ');
    const txt = e.estado === 'carregada' ? `✔ Esta semana já foi carregada no orcprev${e.manual ? ' (marcada como lançada à mão)' : ''}.`
      : e.estado === 'alterada' ? `⚠ Já carregada, mas mudou desde então — por carregar: ${dias}.` : `⏳ Ainda por carregar no orcprev: ${dias}.`;
    const cor = e.estado === 'carregada' ? ['#dcfce7', '#166534'] : e.estado === 'alterada' ? ['#ffedd5', '#9a3412'] : ['#fee2e2', '#991b1b'];
    return `<p style="margin:6px 0;padding:7px 10px;border-radius:8px;background:${cor[0]};color:${cor[1]};font-size:13px;">${txt}${e.copiada ? ' (há uma cópia por confirmar no orcprev)' : ''}</p>`;
  },
  // ---------- Horas → orcprev (Via A) ----------
  // O orcprev (ferramenta do CITEVE) também pede as horas da semana. Em vez de as preencher duas vezes, copia-se
  // daqui a semana e importa-se lá com um marcador do browser (js/orcprev-importar.js), que usa a sessão da própria
  // pessoa — o Gestor não consegue falar diretamente com o orcprev (ele não aceita pedidos de outros sites).
  // As regras de soma/arredondamento/nota estão em OrcprevLogica (testadas); aqui só há o ecrã.
  abrirModalOrcprev(semanaInicial) {
    const pessoa = this.diaRegistoPessoa;
    const recurso = pessoa ? this.state.recursos.find(r => r.nome === pessoa) : null;
    if (!recurso) { this.toast('Escolhe primeiro uma pessoa no Registo do Dia.'); return; }
    // Semana inicial: a de hoje se o mês mostrado for o atual, senão a do dia 1 do mês mostrado.
    const hoje = DateUtil.todayISO();
    const { ano, mes } = this.mesRegistoDiaAtual || { ano: new Date().getFullYear(), mes: new Date().getMonth() };
    const mesMostrado = `${ano}-${String(mes + 1).padStart(2, '0')}`;
    let inicio = OrcprevLogica.segundaDaSemana(semanaInicial || (hoje.startsWith(mesMostrado) ? hoje : `${mesMostrado}-01`));
    const ehEu = !!(this.perfilAtual() && this.perfilAtual().recursoId === recurso.id);

    const baseSite = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
    const codigoMarcador = "javascript:(function(){if(location.hostname!=='orcprev.citeve.pt'){alert('Abre primeiro o orcprev (orcprev.citeve.pt) e só depois clica neste marcador.');return}var s=document.createElement('script');s.src='" + baseSite + "js/orcprev-importar.js?t='+Date.now();document.head.appendChild(s)})();";

    this.abrirModal('Horas → orcprev', `
      <p class="hint" style="margin-top:0;">Copia a semana daqui e importa-a no orcprev com um clique — sem preencher duas vezes. Só enviamos o que está no Gestor; o que lançaste à mão no orcprev não é tocado. No orcprev podes ainda reajustar qualquer linha antes de enviar (projeto, serviço ou atividade, e a nota).</p>
      <div class="cal-topbar" style="margin-bottom:6px;">
        <button type="button" class="btn btn-sm" id="orcSemAnt">‹</button>
        <strong id="orcSemLabel"></strong>
        <button type="button" class="btn btn-sm" id="orcSemSeg">›</button>
        <span style="margin-left:auto;font-size:12.5px;" id="orcSemPessoa"></span>
      </div>
      <div id="orcSemCorpo"></div>
      <div style="display:flex;gap:10px;align-items:center;margin:10px 0 4px;flex-wrap:wrap;">
        <button class="btn btn-primary" id="btnOrcCopiar">Copiar semana</button>
        ${ehEu ? '<button class="btn btn-sm" id="btnOrcManual" title="Se já lançaste esta semana à mão no orcprev, marca-a como carregada (deixa de aparecer como em falta e de entrar no lembrete semanal)">Já lancei à mão</button>' : ''}
        <span class="hint" id="orcCopiarMsg"></span>
      </div>
      <details style="margin-top:10px;">
        <summary><b>Primeira vez? Instalar o marcador no browser</b></summary>
        <ol style="margin:8px 0 0 18px;padding:0;line-height:1.5;">
          <li>Mostra a barra de favoritos (Ctrl+Shift+B).</li>
          <li>Arrasta este botão para lá: <a id="orcMarcador" href="${escapeAttr(codigoMarcador)}" class="btn btn-sm" style="text-decoration:none;display:inline-block;" draggable="true">Importar do Gestor</a></li>
          <li>Abre o orcprev, entra com a tua conta, e clica no marcador. Ele lê o que copiaste aqui, mostra o que vai enviar e só grava quando confirmares.</li>
        </ol>
        <p class="hint" style="margin-bottom:0;">Sem barra de favoritos? <button type="button" class="btn btn-sm" id="btnOrcCopiarMarcador">Copiar o código do marcador</button> e cola-o como endereço de um favorito novo.</p>
      </details>`);

    const m = this.els.modalCorpo;
    const NOMES_DIA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const fmtH = n => String(Math.round(n * 100) / 100).replace('.', ',');
    const fmtDia = iso => { const [, mm, dd] = iso.split('-'); return `${dd}/${mm}`; };
    const semanaAtual = () => {
      const registos = this.state.registos.filter(r => r.pessoa === pessoa && this.possoVerRegisto(r));
      return OrcprevLogica.linhasDaSemana({
        registos, inicioISO: inicio,
        tipoPorId: id => this.state.tiposTrabalho.find(tt => tt.id === id),
        projetoPorId: id => this.state.projetos[id],
        nomeTarefa: r => this.nomeTarefaRegisto(r)
      });
    };
    const render = () => {
      const sem = semanaAtual();
      m.querySelector('#orcSemLabel').textContent = `${fmtDia(sem.inicio)} a ${fmtDia(sem.fim)}/${sem.fim.slice(0, 4)}`;
      m.querySelector('#orcSemPessoa').textContent = pessoa;
      const est = this.estadoOrcprevHtml(recurso, sem.inicio);
      const semEmail = !String(recurso.email || '').trim();
      // Projeto · Cliente · nº do projeto: o mesmo texto que segue na nota para o orcprev.
      const nomeOrigem = l => escapeHtml((l.origens && l.origens.length ? l.origens.map(o => OrcprevLogica.rotuloOrigem(o)).join('; ') : (l.projeto && l.projeto.nome)) || '(sem projeto)');
      const linhasHtml = sem.linhas.map(l => {
        const destino = l.tipo === 'PROJECT' ? nomeOrigem(l) + (l.projeto && l.projeto.ref ? ` <span class="hint">→ ${escapeHtml(l.projeto.ref)}</span>` : '')
          : l.tipo === 'APPLICATION' ? nomeOrigem(l) + ` <span class="hint">→ Preparação de candidaturas${l.projeto && l.projeto.ref ? ': ' + escapeHtml(l.projeto.ref) : ''}</span>`
          : l.tipo === 'SERVICE' ? nomeOrigem(l) + ` <span class="hint">→ ${l.atividade === 'PROTOTYPING' ? 'Prototipagem' : 'Consultoria'}${l.projeto && l.projeto.ref ? ': ' + escapeHtml(l.projeto.ref) : ''}</span>`
            : `${escapeHtml(OrcprevLogica.nomeAtividade(l.atividade))} <span class="hint">(atividade)</span>`;
        return `<tr><td>${NOMES_DIA[new Date(l.data + 'T00:00:00Z').getUTCDay()]} ${fmtDia(l.data)}</td><td>${destino}</td><td style="text-align:right;">${fmtH(l.horas)} h</td></tr>`;
      }).join('');
      m.querySelector('#orcSemCorpo').innerHTML =
        est
        + (semEmail ? `<p class="hint" style="color:var(--vermelho);">${escapeHtml(pessoa)} não tem email no Gestor — o importador usa o email para garantir que as horas vão para a conta certa. Define-o em Pessoas.</p>` : '')
        + (sem.linhas.length ? `<table class="tabela-crud" style="width:100%;"><thead><tr><th>Dia</th><th>Vai para (no orcprev)</th><th style="text-align:right;">Horas</th></tr></thead><tbody>${linhasHtml}</tbody></table>`
          : '<p class="hint">Sem horas para enviar nesta semana.</p>')
        + `<p style="margin:8px 0 0;"><b>${fmtH(sem.totalEnvio)} h</b> a enviar${Math.abs(sem.totalGestor - sem.totalEnvio) > 0.001 ? ` <span class="hint">(registaste ${fmtH(sem.totalGestor)} h; o orcprev trabalha em quartos de hora)</span>` : ''}</p>`
        + sem.avisos.map(a => `<p class="hint" style="color:#b45309;margin:4px 0 0;">⚠ ${escapeHtml(a)}</p>`).join('');
      m.querySelector('#btnOrcCopiar').disabled = !sem.linhas.length || semEmail;
      m.querySelector('#orcCopiarMsg').textContent = '';
    };
    m.querySelector('#orcSemAnt').addEventListener('click', () => { inicio = OrcprevLogica.somarDias(inicio, -7); render(); });
    m.querySelector('#orcSemSeg').addEventListener('click', () => { inicio = OrcprevLogica.somarDias(inicio, 7); render(); });
    m.querySelector('#btnOrcCopiar').addEventListener('click', async () => {
      const sem = semanaAtual();
      const msg = m.querySelector('#orcCopiarMsg');
      // Só a própria pessoa regista o envio (o código secreto fica ligado à sua conta); para um colega a cópia funciona como antes.
      let registo = null;
      if (ehEu) {
        const horas = Object.values(this.horasEnviaveisSemana(recurso, sem)).reduce((a, b) => a + b, 0);
        registo = OrcprevEstado.registoParaPacote(await OrcprevEstado.novoEnvio(sem, horas));
      }
      const texto = OrcprevLogica.textoDoPacote(OrcprevLogica.pacote({ email: recurso.email, pessoa, semana: sem, registo }));
      try { await navigator.clipboard.writeText(texto); msg.textContent = '✓ Copiado. Agora clica no marcador no orcprev.' + (ehEu && !registo && OrcprevEstado.disponivel() ? ' (Não consegui preparar o registo: a semana não ficará marcada como carregada sozinha.)' : ''); }
      catch (e) {
        // Sem permissão para a área de transferência: mostra o texto selecionado para copiar à mão.
        msg.innerHTML = 'Não consegui copiar sozinho — copia isto (Ctrl+C): <textarea readonly rows="3" style="width:100%;font:11px monospace;"></textarea>';
        const ta = msg.querySelector('textarea'); ta.value = texto; ta.focus(); ta.select();
      }
    });
    const btnManual = m.querySelector('#btnOrcManual');
    if (btnManual) btnManual.addEventListener('click', async () => {
      const sem = semanaAtual();
      const dias = this.horasEnviaveisSemana(recurso, sem);
      if (!Object.keys(dias).length) { this.toast('Sem horas para marcar nesta semana.'); return; }
      if (!confirm(`Marcar a semana ${fmtDia(sem.inicio)} a ${fmtDia(sem.fim)} como já lançada à mão no orcprev (${fmtH(Object.values(dias).reduce((a, b) => a + b, 0))} h)?`)) return;
      try { await OrcprevEstado.marcarManual(sem.inicio, sem.fim, dias); this.toast('Semana marcada como carregada.'); render(); }
      catch (e) { this.toast('Não foi possível marcar: ' + e.message); }
    });
    // O marcador é para arrastar para os favoritos — clicar nele aqui não deve fazer nada.
    m.querySelector('#orcMarcador').addEventListener('click', ev => { ev.preventDefault(); this.toast('Arrasta este botão para a barra de favoritos — não o cliques aqui.'); });
    m.querySelector('#btnOrcCopiarMarcador').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(codigoMarcador); this.toast('Código do marcador copiado.'); } catch (e) { this.toast('Não consegui copiar.'); }
    });
    render();
  },

  // Exportação para Excel (não CSV — pedido explícito) dos registos de horas de um período e
  // critérios à escolha, dentro do que o papel deixa ver (ver podeVerAnalise/analiseRecursosEscopo).
  // Os mesmos cinco filtros do ecrã de Análise (Direção/Área/Pessoa/Tipo/Projeto), só que numa cópia
  // independente ("filtros", não this.filtrosAnalise) — abre já com os valores atuais do ecrã como
  // ponto de partida cómodo, mas mexer aqui nunca faz o ecrã de Análise por trás mudar, nem vice-
  // versa. Mesmo padrão de dois níveis (renderSelects só mostra; aoMudarOrg decide os resets em
  // cascata) que o próprio ecrã usa em renderAnalise/aplicarFiltrosAnalise — ver reagirMudancaFiltroOrg.
  abrirModalExportarRegistos() {
    if (!this.podeVerAnalise()) return;
    const fEcra = this.filtrosAnalise;
    const filtros = { dept: fEcra.dept, equipa: fEcra.equipa, pessoa: fEcra.pessoa, tipo: fEcra.tipo, projeto: fEcra.projeto };
    const html = `
      <div class="row-2">
        <label>De <input type="date" id="expDe" value="${escapeAttr(fEcra.de)}"></label>
        <label>Até <input type="date" id="expAte" value="${escapeAttr(fEcra.ate)}"></label>
      </div>
      <div class="row-2">
        <label>Direção <select id="expDept"><option value="">Todas</option></select></label>
        <label>Área <select id="expEquipa"><option value="">Todas</option></select></label>
      </div>
      <div class="row-2">
        <label>Pessoa <select id="expPessoa"><option value="">Todas</option></select></label>
        <label>Tipo <select id="expTipo"><option value="">Todos</option></select></label>
      </div>
      <label>Projeto <select id="expProjeto"><option value="">Todos</option></select></label>
      <p id="expResumo" class="rec-resumo"></p>
      <div style="display:flex;gap:10px;align-items:center;">
        <button class="btn btn-primary" id="btnExpDescarregar">Descarregar Excel</button>
        <button type="button" class="btn btn-sm" id="btnExpLimpar">Limpar filtros</button>
      </div>`;
    this.abrirModal('Exportar registos de horas', html);
    const m = this.els.modalCorpo;
    const elDe = m.querySelector('#expDe'), elAte = m.querySelector('#expAte');
    const elDept = m.querySelector('#expDept'), elEquipa = m.querySelector('#expEquipa'), elPessoa = m.querySelector('#expPessoa');
    const elTipo = m.querySelector('#expTipo'), elProjeto = m.querySelector('#expProjeto');
    const elResumo = m.querySelector('#expResumo'), btnDescarregar = m.querySelector('#btnExpDescarregar');
    let ultimoResultado = null;

    const renderResumo = () => {
      const de = elDe.value, ate = elAte.value;
      if (!de || !ate || de > ate) {
        elResumo.textContent = 'Indica um período válido (a data inicial não pode ser depois da final).';
        btnDescarregar.disabled = true; ultimoResultado = null; return;
      }
      const { itens } = this.itensAnalise({ de, ate, comFiltros: true, filtros });
      elResumo.textContent = `${itens.length} registo(s), ${this.formatarHorasAnalise(itens.reduce((s, i) => s + i.horas, 0))} entre ${DateUtil.formatShort(DateUtil.parseISO(de))} e ${DateUtil.formatShort(DateUtil.parseISO(ate))}.`;
      btnDescarregar.disabled = !itens.length;
      ultimoResultado = { de, ate, itens };
    };
    // Só repõe as opções dos <select>s a partir do "filtros" atual — nunca decide sozinha nenhum
    // reset em cascata (isso é só aoMudarOrg, ao reagir a uma mudança real de Direção/Área).
    const renderSelects = () => {
      const rec = this.aplicarFiltroOrg(elDept, elEquipa, this.analiseRecursosEscopo(), filtros);
      filtros.dept = elDept.value; filtros.equipa = elEquipa.value;
      elPessoa.innerHTML = '<option value="">Todas</option>' + this.opcoesPessoasPorDepartamento(rec, r => r.nome);
      elPessoa.value = rec.some(r => r.nome === filtros.pessoa) ? filtros.pessoa : '';
      filtros.pessoa = elPessoa.value;
      // Opções de Tipo/Projeto: tudo o que existe no âmbito do papel, sempre — independente dos
      // outros filtros já escolhidos aqui (mesmo critério do ecrã de Análise).
      const base = this.itensAnalise({ de: '0000-01-01', ate: '9999-12-31', comFiltros: false, filtros }).rotulos;
      const ordenar = (mapa) => [...mapa.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt'));
      elTipo.innerHTML = '<option value="">Todos</option>' + ordenar(base.tipo).map(([k, n]) => `<option value="${escapeAttr(k)}">${escapeHtml(n)}</option>`).join('');
      elTipo.value = base.tipo.has(filtros.tipo) ? filtros.tipo : '';
      filtros.tipo = elTipo.value;
      elProjeto.innerHTML = '<option value="">Todos</option>' + ordenar(base.projeto).map(([k, n]) => `<option value="${escapeAttr(k)}">${escapeHtml(n)}</option>`).join('');
      elProjeto.value = base.projeto.has(filtros.projeto) ? filtros.projeto : '';
      filtros.projeto = elProjeto.value;
    };
    const aoMudarOrg = () => {
      const anterior = { dept: filtros.dept, equipa: filtros.equipa, pessoa: filtros.pessoa };
      Object.assign(filtros, this.reagirMudancaFiltroOrg(anterior, { dept: elDept.value, equipa: elEquipa.value, pessoa: elPessoa.value }));
      renderSelects(); renderResumo();
    };
    renderSelects(); renderResumo();
    elDe.addEventListener('change', renderResumo);
    elAte.addEventListener('change', renderResumo);
    elDept.addEventListener('change', aoMudarOrg);
    elEquipa.addEventListener('change', aoMudarOrg);
    elPessoa.addEventListener('change', () => { filtros.pessoa = elPessoa.value; renderResumo(); });
    elTipo.addEventListener('change', () => { filtros.tipo = elTipo.value; renderResumo(); });
    elProjeto.addEventListener('change', () => { filtros.projeto = elProjeto.value; renderResumo(); });
    m.querySelector('#btnExpLimpar').addEventListener('click', () => {
      Object.assign(filtros, { dept: '', equipa: '', pessoa: '', tipo: '', projeto: '' });
      renderSelects(); renderResumo();
    });

    m.querySelector('#btnExpDescarregar').addEventListener('click', async () => {
      if (!ultimoResultado || !ultimoResultado.itens.length) return;
      const { de, ate, itens } = ultimoResultado;
      const textoAnterior = elResumo.textContent;
      btnDescarregar.disabled = true;
      elResumo.textContent = 'A gerar o Excel…';
      try {
        // ~860KB, só interessa a quem exporta e só nesta ação — ver a nota grande em
        // carregarScript (mesmo padrão já usado no Backup manual).
        if (typeof XLSX === 'undefined') await this.carregarScript('lib/xlsx.full.min.js');
        const linhas = itens.slice().sort((a, b) => a.data.localeCompare(b.data) || a.pessoa.localeCompare(b.pessoa, 'pt')).map(i => {
          const reg = i.registo;
          return {
            'Data': DateUtil.formatShort(DateUtil.parseISO(reg.data)),
            'Departamento': i.dept, 'Equipa': i.equipa, 'Pessoa': i.pessoa, 'Tipo de Trabalho': i.tipo,
            'Referência': reg.projetoIdInterno || '', 'Projeto': reg.projetoNome || '', 'Cliente': reg.cliente || '',
            'Tarefa': this.rotuloTarefaRegisto(reg) || '', 'Horas': i.horas, 'Notas': reg.notas || '', 'Origem': reg.origem || ''
          };
        });
        const ws = XLSX.utils.json_to_sheet(linhas);
        // Cabeçalho já com AutoFiltro e colunas com largura razoável — o pedido era mesmo poder
        // continuar a filtrar/ordenar à vontade depois de aberto no Excel.
        ws['!autofilter'] = { ref: ws['!ref'] };
        ws['!cols'] = Object.keys(linhas[0]).map(k => ({ wch: Math.max(k.length, 10) + 2 }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Registos');
        const arrayBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([arrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        this.descarregarBlob(blob, `Registos_${de}_a_${ate}.xlsx`);
        this.fecharModal();
        this.toast(`${itens.length} registo(s) exportado(s).`);
      } catch (err) {
        console.error(err);
        elResumo.textContent = 'Erro ao gerar o Excel: ' + err.message;
      } finally {
        btnDescarregar.disabled = false;
        if (elResumo.textContent === 'A gerar o Excel…') elResumo.textContent = textoAnterior;
      }
    });
  },

  // ---------- Faturação → Financeiro ----------
  // Reconhecimento de proveito pelo método da percentagem de acabamento (POC), repartido por
  // equipa/departamento/projeto — ver a conversa de desenho no histórico da app para o modelo
  // completo. As contas puras (por projeto, mês a mês) vivem em js/analise-financeira.js, testadas
  // à parte (tests/analise-financeira.test.js); aqui só se junta o que vem do state (recursos,
  // registos, faturas, histórico de equipas) e se agrega pelos filtros escolhidos. Só leitura, só
  // Administrador (dados sensíveis, cruza faturação com horas de toda a empresa).
  filtrosFinanceiro: { preset: '6m', de: '', ate: '', dept: '', equipa: '', projeto: '', agrupar: 'equipa' },
  podeVerFinanceiro() { return this.souAdmin(); },
  // Monta os inputs de UM projeto (horas já com a equipa HISTÓRICA de quem as lançou — ver
  // orgDoRecursoEm — e faturas já a valor em €, via valorFatura) e pede a curva mensal a
  // AnaliseFinanceira. null se o projeto não tiver orçamento de horas definido (mesmo critério de
  // avaliarOrcamentoProjeto/Portefólio — "Sem orçamento de horas definido").
  curvaFinanceiraProjeto(p, meses) {
    const horas = this.state.registos
      .filter(r => this.registoPertenceAoProjeto(r, p))
      .map(r => {
        const recurso = this.state.recursos.find(x => x.nome === r.pessoa);
        const equipaId = recurso ? this.orgDoRecursoEm(recurso.id, r.data).equipaId : '';
        return { data: r.data, equipaId: equipaId || null, valor: parseFloat(r.horas) || 0 };
      });
    // I&D sem faturas registadas: a mesma faturação mensal estimada da Previsão.
    const mensal = PrevisaoLogica.faturacaoMensalID(p, DateUtil.todayISO());
    const faturas = mensal ? mensal.faturas : (p.faturas || []).map(f => ({
      dataPrevista: f.dataPrevista, valor: this.valorFatura(f, p), emitida: !!f.emitida, dataEmissao: f.dataEmissao || ''
    }));
    const dataConclusao = p.estado === 'Concluído' ? (p.dataConclusao || '') : '';
    return AnaliseFinanceira.curvaProjeto({ valorVendido: p.valorVendido, horasVendidas: p.horasVendidas, equipaIdProjeto: p.equipaId || null, horas, faturas, meses, dataConclusao });
  },
  // Agrega a curva de todos os projetos elegíveis (com orçamento de horas, e dentro do filtro de
  // Projeto) mês a mês, filtrando e agrupando pela mesma repartição por equipa que já vem de
  // curvaFinanceiraProjeto — Direção/Área filtram QUAL FATIA de cada projeto entra (a das equipas
  // dessa Direção/Área), não que projetos entram inteiros; só o filtro de Projeto restringe ao
  // nível do próprio projeto. "Agrupar por" decide só como a tabela de detalhe (finTabelaGrupos)
  // junta essas fatias — Equipa, Departamento (via a equipa de cada fatia) ou Projeto.
  dadosFinanceiros() {
    const f = this.filtrosFinanceiro;
    const meses = AnaliseFinanceira.mesesEntre(f.de, f.ate);
    const projetos = Object.values(this.state.projetos).filter(p => p.valorVendido > 0 && p.horasVendidas > 0 && (!f.projeto || p.id === f.projeto));
    const orgPorEquipa = new Map();
    this.state.equipas.forEach(eq => {
      const dep = eq.departamentoId ? this.state.departamentos.find(d => d.id === eq.departamentoId) : null;
      orgPorEquipa.set(eq.id, { equipaNome: eq.nome, deptId: dep ? dep.id : '', deptNome: dep ? dep.nome : 'Sem departamento' });
    });
    // Uma fatia "sem equipa" (SEM_EQUIPA) só entra quando NENHum filtro de Direção/Área está ativo
    // — não pertence a nenhuma das duas, não faz sentido aparecer dentro de um filtro por uma delas.
    const passaFiltroOrg = (equipaId) => {
      if (!equipaId || equipaId === AnaliseFinanceira.SEM_EQUIPA) return !f.equipa && !f.dept;
      if (f.equipa && equipaId !== f.equipa) return false;
      if (f.dept && (orgPorEquipa.get(equipaId) || {}).deptId !== f.dept) return false;
      return true;
    };
    const rotuloGrupo = (equipaId, p) => {
      if (f.agrupar === 'projeto') return { chave: p.id, nome: this.rotuloProjeto(p) };
      if (!equipaId || equipaId === AnaliseFinanceira.SEM_EQUIPA) {
        return f.agrupar === 'departamento' ? { chave: '__sem_dept__', nome: 'Sem departamento' } : { chave: AnaliseFinanceira.SEM_EQUIPA, nome: 'Sem equipa' };
      }
      const org = orgPorEquipa.get(equipaId);
      if (f.agrupar === 'departamento') return { chave: org ? (org.deptId || '__sem_dept__') : '__sem_dept__', nome: org ? org.deptNome : 'Sem departamento' };
      return { chave: equipaId, nome: org ? org.equipaNome : 'Equipa eliminada' };
    };

    const porMes = {};
    meses.forEach(m => { porMes[m] = { planeado: 0, reconhecido: 0, faturado: 0, grupos: new Map() }; });
    projetos.forEach(p => {
      const curva = this.curvaFinanceiraProjeto(p, meses);
      if (!curva) return;
      meses.forEach(m => {
        const destino = porMes[m];
        Object.entries(curva.porMes[m].porEquipa).forEach(([equipaId, v]) => {
          if (!passaFiltroOrg(equipaId)) return;
          destino.planeado += v.planeado; destino.reconhecido += v.reconhecido; destino.faturado += v.faturado;
          const { chave, nome } = rotuloGrupo(equipaId, p);
          if (!destino.grupos.has(chave)) destino.grupos.set(chave, { nome, planeado: 0, reconhecido: 0, faturado: 0 });
          const g = destino.grupos.get(chave);
          g.planeado += v.planeado; g.reconhecido += v.reconhecido; g.faturado += v.faturado;
        });
      });
    });
    return { meses, porMes };
  },
  // Pequeno gráfico de linhas em SVG puro (sem biblioteca nenhuma) — 3 linhas acumuladas desde o
  // início de cada projeto até ao fim de cada mês. Cores fixas (não var(--...) — SVG só resolve
  // variáveis CSS dentro de "style=", nunca em atributos de apresentação soltos como fill="var(..)").
  svgLinhasFinanceiro(meses, porMes) {
    const W = 760, H = 260, padL = 60, padR = 15, padT = 15, padB = 26;
    const valores = meses.map(m => porMes[m]);
    const maximo = Math.max(1, ...valores.flatMap(v => [v.planeado, v.reconhecido, v.faturado]));
    const x = (i) => padL + (meses.length <= 1 ? 0 : i * (W - padL - padR) / (meses.length - 1));
    const y = (v) => H - padB - (v / maximo) * (H - padT - padB);
    const linha = (chave, cor, tracejado) => {
      const pontos = valores.map((v, i) => `${x(i).toFixed(1)},${y(v[chave]).toFixed(1)}`).join(' ');
      return `<polyline points="${pontos}" fill="none" stroke="${cor}" stroke-width="2.5"${tracejado ? ' stroke-dasharray="5,4"' : ''}/>`;
    };
    const eixoX = meses.map((m, i) => `<text x="${x(i).toFixed(1)}" y="${H - 8}" font-size="10" text-anchor="middle" style="fill:var(--cinza-500)">${escapeHtml(AnaliseHoras.rotuloPeriodo(m, 'mes'))}</text>`).join('');
    const eixoY = [0, 0.5, 1].map(fr => {
      const yy = y(maximo * fr);
      return `<line x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}" style="stroke:var(--cinza-200)" stroke-width="1"/>` +
        `<text x="${padL - 6}" y="${(yy + 3).toFixed(1)}" font-size="10" text-anchor="end" style="fill:var(--cinza-500)">${Math.round(maximo * fr / 1000)}k€</text>`;
    }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;max-height:280px;">${eixoY}${eixoX}${linha('planeado', '#2a6ea6', true)}${linha('reconhecido', '#3a9d6b', false)}${linha('faturado', '#c8951f', false)}</svg>`;
  },
  // Projetos concluídos sem data real: o valor que as horas não cobriram não entra no reconhecido enquanto a data faltar.
  renderAvisoConclusao(soProjetoId) {
    const el = document.getElementById('finAvisos');
    if (!el) return;
    const lista = Sync.temDataConclusao === false ? [] : this.concluidosSemData().filter(x => !soProjetoId || x.p.id === soProjetoId);
    el.innerHTML = lista.length ? `⚠ Concluídos <b>sem data de conclusão</b> — o valor que as horas não cobriram fica por reconhecer: ${lista.map(x =>
      `<a href="#" data-conclusao="${escapeAttr(x.p.id)}">${escapeHtml(this.rotuloProjeto(x.p))}</a> ${Math.round(x.falta).toLocaleString('pt-PT')} €`).join('; ')}.` : '';
    el.style.display = lista.length ? '' : 'none';
    el.querySelectorAll('[data-conclusao]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); this.abrirModalConclusao(a.dataset.conclusao); }));
  },
  renderFinanceiro() {
    const e = this.els;
    if (!e.finKpis || !this.podeVerFinanceiro()) return;
    const f = this.filtrosFinanceiro;
    const hojeISO = DateUtil.todayISO();
    const [anoAtual, mesAtual] = hojeISO.split('-').map(Number);
    const fimMesAtual = AnaliseFinanceira.fimDoMes(`${anoAtual}-${String(mesAtual).padStart(2, '0')}`);
    if (f.preset !== 'custom') {
      if (f.preset === 'ano') { f.de = `${anoAtual}-01-01`; }
      else { const mesesAtras = f.preset === '12m' ? 11 : 5; f.de = DateUtil.toISO(new Date(anoAtual, mesAtual - 1 - mesesAtras, 1)); }
      f.ate = fimMesAtual;
    } else if (!f.de || !f.ate) { f.de = f.de || DateUtil.toISO(new Date(anoAtual, mesAtual - 6, 1)); f.ate = f.ate || fimMesAtual; }
    e.finPeriodo.value = f.preset; e.finDe.value = f.de; e.finAte.value = f.ate; e.finAgrupar.value = f.agrupar;

    // Direção/Área: universo é toda a gente (qualquer equipa pode ter lançado horas em qualquer
    // projeto) — só para preencher os <select>s com todas as equipas/departamentos que existem.
    this.aplicarFiltroOrg(e.finDept, e.finEquipa, this.state.recursos, f);
    f.dept = e.finDept.value; f.equipa = e.finEquipa.value;
    const projetosComOrcamento = Object.values(this.state.projetos).filter(p => p.valorVendido > 0 && p.horasVendidas > 0);
    e.finProjeto.innerHTML = '<option value="">Todos</option>' + projetosComOrcamento
      .sort((a, b) => this.rotuloProjeto(a).localeCompare(this.rotuloProjeto(b), 'pt'))
      .map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(this.rotuloProjeto(p))}</option>`).join('');
    e.finProjeto.value = projetosComOrcamento.some(p => p.id === f.projeto) ? f.projeto : '';
    f.projeto = e.finProjeto.value;
    this.renderAvisoConclusao(f.projeto);

    if (f.de > f.ate) {
      e.finKpis.innerHTML = '<p class="hint">A data inicial é depois da final.</p>';
      e.finGrafico.innerHTML = ''; e.finLegenda.innerHTML = ''; e.finTabelaMeses.innerHTML = ''; e.finTabelaGrupos.innerHTML = '';
      return;
    }
    const { meses, porMes } = this.dadosFinanceiros();
    const euro = (v) => v.toLocaleString('pt-PT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
    const comSinal = (v) => (v >= 0 ? '+' : '') + euro(v);
    if (!projetosComOrcamento.length) {
      e.finKpis.innerHTML = '<p class="hint">Nenhum projeto tem Valor Vendido e Horas Vendidas definidos — sem isso não há nada para reconhecer (ver Portefólio → Estado Orçamental).</p>';
      e.finGrafico.innerHTML = ''; e.finLegenda.innerHTML = ''; e.finTabelaMeses.innerHTML = ''; e.finTabelaGrupos.innerHTML = '';
      return;
    }
    const ultimoMes = meses[meses.length - 1];
    const tot = porMes[ultimoMes];
    const desvioRP = tot.reconhecido - tot.planeado, desvioFR = tot.faturado - tot.reconhecido;
    const kpi = (valor, texto, cor) => `<div class="an-kpi"><b${cor ? ` style="color:${cor}"` : ''}>${valor}</b><span>${texto}</span></div>`;
    e.finKpis.innerHTML = kpi(euro(tot.planeado), 'Planeado (acumulado)') + kpi(euro(tot.reconhecido), 'Reconhecido (acumulado)') + kpi(euro(tot.faturado), 'Faturado (acumulado)') +
      kpi(comSinal(desvioRP), 'Reconhecido − Planeado', desvioRP < 0 ? 'var(--vermelho)' : 'var(--verde)') +
      kpi(comSinal(desvioFR), 'Faturado − Reconhecido', desvioFR > 0 ? 'var(--amarelo)' : 'var(--verde)');

    e.finGrafico.innerHTML = this.svgLinhasFinanceiro(meses, porMes);
    e.finLegenda.innerHTML = '<span><i style="background:#2a6ea6"></i>Planeado</span><span><i style="background:#3a9d6b"></i>Reconhecido</span><span><i style="background:#c8951f"></i>Faturado</span>';

    const linhaDesvio = (v, corSeNegativo) => `<td style="color:${v < 0 ? corSeNegativo : 'var(--verde)'}">${comSinal(v)}</td>`;
    e.finTabelaMeses.innerHTML = `<thead><tr><th>Mês</th><th>Planeado</th><th>Reconhecido</th><th>Faturado</th><th title="Reconhecido menos Planeado — negativo: a executar/ganhar mais devagar do que o plano de faturação previa">Reconhecido − Planeado</th><th title="Faturado menos Reconhecido — positivo: a faturar à frente do trabalho já feito">Faturado − Reconhecido</th></tr></thead>
      <tbody>${meses.map(m => {
        const v = porMes[m];
        return `<tr><td>${escapeHtml(AnaliseHoras.rotuloPeriodo(m, 'mes'))}</td><td>${euro(v.planeado)}</td><td>${euro(v.reconhecido)}</td><td>${euro(v.faturado)}</td>
          ${linhaDesvio(v.reconhecido - v.planeado, 'var(--vermelho)')}
          <td style="color:${(v.faturado - v.reconhecido) > 0 ? 'var(--amarelo)' : 'var(--verde)'}">${comSinal(v.faturado - v.reconhecido)}</td></tr>`;
      }).join('')}</tbody>`;

    const ROTULOS_DIM = { equipa: 'equipa', departamento: 'departamento', projeto: 'projeto' };
    const dimTitulo = ROTULOS_DIM[f.agrupar] || 'equipa';
    e.finTituloGrupos.textContent = `Por ${dimTitulo} (acumulado até ${AnaliseHoras.rotuloPeriodo(ultimoMes, 'mes')})`;
    const grupos = [...tot.grupos.entries()].sort((a, b) => b[1].reconhecido - a[1].reconhecido);
    e.finTabelaGrupos.innerHTML = grupos.length ? `<thead><tr><th>${escapeHtml(dimTitulo.charAt(0).toUpperCase() + dimTitulo.slice(1))}</th><th>Planeado</th><th>Reconhecido</th><th>Faturado</th><th>Reconhecido − Planeado</th><th>Faturado − Reconhecido</th></tr></thead>
      <tbody>${grupos.map(([, g]) => `<tr><td>${escapeHtml(g.nome)}</td><td>${euro(g.planeado)}</td><td>${euro(g.reconhecido)}</td><td>${euro(g.faturado)}</td>
        ${linhaDesvio(g.reconhecido - g.planeado, 'var(--vermelho)')}
        <td style="color:${(g.faturado - g.reconhecido) > 0 ? 'var(--amarelo)' : 'var(--verde)'}">${comSinal(g.faturado - g.reconhecido)}</td></tr>`).join('')}</tbody>`
      : '<tbody><tr class="empty-row"><td colspan="6" style="text-align:center;color:var(--cinza-500);padding:20px">Sem dados para o âmbito selecionado.</td></tr></tbody>';
  },
  aplicarFiltrosFinanceiro(origem) {
    const e = this.els;
    const f = this.filtrosFinanceiro;
    const anterior = { dept: f.dept, equipa: f.equipa };
    f.preset = e.finPeriodo.value;
    if (origem === e.finDe || origem === e.finAte) f.preset = 'custom';
    if (f.preset === 'custom') { f.de = e.finDe.value || f.de; f.ate = e.finAte.value || f.ate; }
    f.agrupar = e.finAgrupar.value;
    // reagirMudancaFiltroOrg só olha para dept/equipa/pessoa — sem campo "pessoa" aqui, passa-se ''
    // dos dois lados, nunca dispara o reset (inofensivo).
    Object.assign(f, this.reagirMudancaFiltroOrg(Object.assign({ pessoa: '' }, anterior), { dept: e.finDept.value, equipa: e.finEquipa.value, pessoa: '' }));
    f.projeto = e.finProjeto.value;
    this.renderFinanceiro();
  },
  limparFiltrosFinanceiro() {
    this.filtrosFinanceiro = { preset: '6m', de: '', ate: '', dept: '', equipa: '', projeto: '', agrupar: 'equipa' };
    this.renderFinanceiro();
  },

  // ---------- Abas ----------
  gruposAbas: { dashboard: 'inicio', reunioes: 'planeamento', crmDashboard: 'comercial', crmOportunidades: 'comercial', crmContas: 'comercial', crmContactos: 'comercial', crmPropostas: 'comercial', crmFollowups: 'comercial', crmInteresses: 'comercial', crmCalls: 'comercial', crmFunil: 'configuracoes', gantt: 'planeamento', projetos: 'planeamento', portefolio: 'planeamento', acompanhamento: 'planeamento', alocacoes: 'equipa', capacidade: 'equipa', feriados: 'equipa', ausencias: 'equipa', dia: 'horas', registo: 'horas', analise: 'horas', orcprevEstado: 'horas', faturacao: 'faturacao', financeiro: 'faturacao', previsao: 'faturacao', viaturas: 'viaturas', viaturasHistorico: 'viaturas', licencas: 'ativos', recursos: 'configuracoes', tiposTrabalho: 'configuracoes', orcprev: 'configuracoes', definicoes: 'configuracoes' },
  primeiroTabDoGrupo: { inicio: 'dashboard', comercial: 'crmDashboard', planeamento: 'gantt', equipa: 'alocacoes', horas: 'dia', faturacao: 'faturacao', viaturas: 'viaturas', ativos: 'licencas', configuracoes: 'recursos' },
  // "Reuniões" aparece nos submenus de Comercial e de Planeamento (é o mesmo ecrã): fica no grupo de onde se veio, ou no último usado.
  ultimoGrupoReunioes: 'planeamento',
  grupoDaAba(nome) { return nome === 'reunioes' ? this.ultimoGrupoReunioes : this.gruposAbas[nome]; },
  irParaAba(nome) {
    let grupo = this.gruposAbas[nome];
    if (nome === 'reunioes') {
      const vindoDe = this.grupoDaAba(this.abaAtiva);
      grupo = vindoDe === 'comercial' || vindoDe === 'planeamento' ? vindoDe : this.ultimoGrupoReunioes;
      this.ultimoGrupoReunioes = grupo;
    }
    this.abaAtiva = nome;
    document.querySelectorAll('.tab-btn').forEach(b => {
      const g = b.closest('.tabs-grupo');
      b.classList.toggle('active', b.dataset.tab === nome && (!g || g.dataset.grupo === grupo)); // o botão repetido do outro grupo não acende
    });
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + nome));
    document.querySelectorAll('.grupo-btn').forEach(b => b.classList.toggle('active', b.dataset.grupo === grupo));
    document.querySelectorAll('.tabs-grupo').forEach(g => g.classList.toggle('active', g.dataset.grupo === grupo));
    this.refazerAbaSuja(nome); // o que mudou enquanto este separador estava escondido (ver renderTudo)
    if (nome === 'dashboard') this.renderDashboard();
    if (nome === 'definicoes') this.verEstadoBackup();
    if (nome === 'gantt') this.renderGanttAtual();
    if (nome === 'dia') { this.renderRegistoDia(); this.renderCalendarioRegisto(); this.centrarHojeCalendario(); }
    if (nome === 'alocacoes') { this.renderCalendarioAlocacoes(); this.centrarHojeCalendario(); }
    if (nome === 'viaturas' && this.sessaoAtiva) ReservaClientes.carregar();
    if (nome === 'ausencias') this.aplicarModoAusencias();
    if (nome === 'analise') this.renderAnalise();
    if (nome === 'financeiro') this.renderFinanceiro();
    if (nome === 'previsao') Previsao.aoAbrir();
    if (nome === 'reunioes') Reunioes.aoAbrir();
    if (nome === 'licencas') Licencas.aoAbrir();
    if (nome === 'orcprevEstado') OrcprevEstado.aoAbrir();
    if (nome.startsWith('crm')) Crm.aoAbrirAba(nome);
  },
  // Ao abrir um ecrã com calendário mensal, ou ao carregar em "Hoje"/mudar de mês, o dia de hoje
  // (se o mês mostrado o incluir) fica centrado no ecrã — nem encostado ao fundo nem ao topo.
  // Nunca corre num render normal, para não "roubar" o scroll a quem está a trabalhar.
  centrarHojeCalendario() {
    requestAnimationFrame(() => {
      const hoje = [...document.querySelectorAll('.tab-panel.active .cal-dia.hoje')].find(el => el.offsetParent !== null);
      if (hoje) hoje.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
  },
  irParaGrupo(grupo) {
    if (this.grupoDaAba(this.abaAtiva) === grupo) return;
    // "Equipa" está sempre visível (ver aplicarPermissoesUI), mas o primeiro separador por omissão
    // (Alocações) só é para quem gere algo — quem não gere nada entra antes em Ausências (as suas
    // próprias), senão ficava a saltar logo para o Dashboard sem nunca lá chegar.
    if (grupo === 'equipa' && !this.souGestorDeAlgumProjeto() && !this.souLiderDeAlgumaEquipa()) {
      this.irParaAba('ausencias');
      return;
    }
    if (grupo === 'faturacao' && !this.souGestorDeAlgumProjeto()) {
      this.irParaAba('previsao');
      return;
    }
    this.irParaAba(this.primeiroTabDoGrupo[grupo]);
  },
  verFaturacaoDoProjeto() {
    const p = this.projetoAtivo();
    if (!p) return;
    this.irParaFaturacaoDoProjeto(p.id);
  },
  // Mesmo destino que verFaturacaoDoProjeto, mas para um projeto arbitrário (não precisa de ser o
  // projeto ativo do Gantt) — usado pelo cartão "Faturação a vencer" do Dashboard.
  irParaFaturacaoDoProjeto(projetoId) {
    this.irParaAba('faturacao');
    this.els.fFatProjeto.value = projetoId;
    this.aplicarFiltrosFaturacao();
  },

  // ---------- Modais ----------
  // Clicar fora NÃO fecha a janela (um clique enganado deitava fora o sítio onde se estava): fecha-se no ✕, em Cancelar ou ao
  // gravar. "opts.alteracoes": função que diz se há algo por guardar — para janelas que gravam logo (Formatar) ou que têm um
  // rascunho próprio (Comentários, Orçamento); sem ela, vale qualquer edição feita à mão.
  abrirModal(titulo, corpoHtml, opts) {
    this._modalSujo = false;
    this._modalAlteracoes = (opts && opts.alteracoes) || null;
    this.els.modalTitulo.textContent = titulo;
    this.els.modalCorpo.innerHTML = corpoHtml;
    const bVoltar = document.getElementById('modalVoltar');
    if (bVoltar) bVoltar.style.display = 'none'; // só as janelas do CRM o mostram (Crm.abrir), quando há para onde voltar
    this.els.modal.classList.toggle('modal-largo', !!(opts && opts.largo));
    this.els.modal.classList.remove('modal-orc');
    this.els.modal.style.transform = ''; // recomeça centrado, mesmo que o anterior tenha sido arrastado
    this.els.modalBackdrop.classList.add('aberto');
  },
  fecharModal() {
    this._modalSujo = false;
    this._modalAlteracoes = null;
    this.els.modalBackdrop.classList.remove('aberto');
    if (typeof Crm !== 'undefined' && Crm.aoFecharModal) Crm.aoFecharModal(); // fechar a janela = deixar de navegar (a pilha de "Voltar" esvazia-se)
  },
  // O ✕: antes de deitar fora o que está por guardar (a janela que mostra "● Alterações por guardar"), pergunta.
  pedirFecharModal() {
    const porGuardar = this._modalAlteracoes ? !!this._modalAlteracoes() : !!this.els.modalCorpo.querySelector('.barra-guardar.form-alterado:not(.sem-estado)');
    if (porGuardar && !confirm('Tens alterações por guardar nesta janela. Fechar mesmo e perder o que escreveste?')) return;
    this.fecharModal();
  },
  // ---------- Navegação "Voltar" ----------
  // Atalho na barra de cima: quando se salta de um sítio para o Gantt de um projeto (da ficha de uma conta, de uma
  // oportunidade, do Dashboard…), guarda-se de onde se veio e o botão "Voltar a…" repõe-no (separador e, se era uma janela
  // do CRM, a própria janela) sem refazer a pesquisa. Regras em js/navegacao.js. Quem clica num separador/grupo do menu
  // está a navegar por conta própria: o atalho desaparece.
  retornos: [],
  nomeDaAba(aba) {
    const b = document.querySelector(`.tab-btn[data-tab="${aba}"]`);
    return b ? b.textContent.trim() : '';
  },
  empurrarRetorno(r) { this.retornos = Navegacao.empurrarRetorno(this.retornos, r); this.atualizarBotaoVoltar(); },
  limparRetornos() { if (this.retornos.length) { this.retornos = []; this.atualizarBotaoVoltar(); } },
  atualizarBotaoVoltar() {
    const wrap = document.getElementById('navVoltarWrap'), btn = document.getElementById('btnNavVoltar');
    if (!wrap || !btn) return;
    const r = this.retornos[this.retornos.length - 1];
    wrap.style.display = r ? '' : 'none';
    if (r) { btn.textContent = '↩ Voltar a ' + Navegacao.curto(r.rotulo, 36); btn.title = 'Voltar a ' + r.rotulo; }
  },
  voltarRetorno() {
    const r = this.retornos.pop();
    this.atualizarBotaoVoltar();
    if (!r) return;
    if (this.modalTemAlteracoes() && !confirm('Tens alterações por guardar na janela aberta. Sair mesmo assim?')) { this.retornos.push(r); this.atualizarBotaoVoltar(); return; }
    this.irParaAba(r.aba);
    if (r.reabrir && typeof Crm !== 'undefined') Crm.restaurar(r);
    if (typeof r.acao === 'function') r.acao();
  },
  // ---------- Formulários que se gravam: a mesma regra em toda a app ----------
  // As ações ficam numa ".barra-guardar" (sempre à vista, ver CSS) e o botão de gravar leva data-guardar. Daqui vem o resto: o aviso
  // "alterações por guardar" na barra do formulário onde se escreveu, e o Ctrl+S a carregar nesse "Guardar".
  ligarBarrasDeGravacao() {
    ['input', 'change'].forEach(tipo => document.addEventListener(tipo, (ev) => {
      if (!ev.isTrusted) return;
      for (let n = ev.target.parentElement; n && n !== document.body; n = n.parentElement) {
        const barra = n.querySelector(':scope > .barra-guardar');
        if (barra) { barra.classList.add('form-alterado'); return; }
      }
    }, true));
    window.addEventListener('keydown', (ev) => {
      if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.shiftKey || String(ev.key).toLowerCase() !== 's') return;
      const porCima = document.querySelector('.modal-por-cima');
      const janela = porCima || (this.els.modalBackdrop.classList.contains('aberto') ? this.els.modalCorpo : null);
      const camada = janela || document.querySelector('.tab-panel.active');
      if (!camada) return;
      const botoes = Array.from(camada.querySelectorAll('[data-guardar]')).filter(b => b.offsetParent);
      // O do formulário onde está o cursor; se o cursor não está em nenhum, o primeiro.
      const campo = document.activeElement;
      let alvo = null;
      for (let n = campo; n && camada.contains(n) && !alvo; n = n.parentElement) alvo = botoes.find(b => n.contains(b));
      alvo = alvo || botoes[0];
      if (alvo || janela) ev.preventDefault(); // nunca o "guardar página" do browser por cima de um formulário
      if (!alvo || alvo.disabled || ev.repeat) return;
      // Como num clique: o campo onde se estava a escrever dá primeiro o valor por terminado.
      const aEscrever = campo && camada.contains(campo) && /^(INPUT|TEXTAREA|SELECT)$/.test(campo.tagName);
      if (aEscrever) { campo.blur(); campo.focus({ preventScroll: true }); }
      alvo.click();
    });
  },
  // Para um formulário que fica aberto depois de gravar: deixa de contar como "por guardar".
  formGuardado(contentor) {
    contentor.querySelectorAll('.barra-guardar.form-alterado').forEach(b => b.classList.remove('form-alterado'));
    if (contentor === this.els.modalCorpo) this._modalSujo = false;
  },
  // Antes de redesenhar um formulário que fica aberto depois de gravar: devolve a função que repõe a posição e o cursor.
  guardarSitio(contentor) {
    const rolar = contentor.scrollTop;
    const el = contentor.contains(document.activeElement) ? document.activeElement : null;
    const seletor = !el ? '' : el.id ? '#' + CSS.escape(el.id) : el.dataset.orc ? `[data-orc="${el.dataset.orc}"]` : '';
    const inicio = el ? el.selectionStart : null, fim = el ? el.selectionEnd : null;
    return () => {
      const novo = seletor ? contentor.querySelector(seletor) : null;
      if (novo && !novo.disabled) {
        novo.focus({ preventScroll: true });
        if (typeof inicio === 'number') { try { novo.setSelectionRange(inicio, fim); } catch (e) { /* tipo sem seleção */ } }
      }
      contentor.scrollTop = rolar;
    };
  },
  modalTemAlteracoes() {
    return this._modalAlteracoes ? !!this._modalAlteracoes() : !!this._modalSujo;
  },
  // Deixa arrastar o modal pelo cabeçalho, para se poder ver o que está por trás (o fundo já é
  // quase transparente de propósito, ver style.css) — desloca-se por transform, a posição
  // "centrado" original é sempre o ponto de partida de cada vez que abrirModal() é chamado.
  ligarArrastarModal() {
    const header = document.querySelector('.modal-header');
    const modal = this.els.modal;
    if (!header || !modal) return;
    let arrastando = false, startX = 0, startY = 0, origX = 0, origY = 0;
    header.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return; // não interfere com o "✕" de fechar
      arrastando = true;
      startX = e.clientX; startY = e.clientY;
      const atual = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(modal.style.transform || '');
      origX = atual ? parseFloat(atual[1]) : 0;
      origY = atual ? parseFloat(atual[2]) : 0;
      header.setPointerCapture(e.pointerId);
    });
    header.addEventListener('pointermove', (e) => {
      if (!arrastando) return;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      modal.style.transform = `translate(${origX + dx}px, ${origY + dy}px)`;
    });
    header.addEventListener('pointerup', () => { arrastando = false; });
  },
  // Secções do resumo diário por email que cada pessoa pode ligar/desligar. A chave é a mesma do servidor
  // (supabase/functions/lembrete-agenda, ResumoDia); "so" limita a quem faz sentido (chefias).
  SECOES_RESUMO: [
    { k: 'hoje', rotulo: 'Tarefas de hoje (com horas previstas e registadas)' },
    { k: 'atrasadas', rotulo: 'Tarefas em atraso' },
    { k: 'passos', rotulo: 'Next steps abertos (os meus)' },
    { k: 'acoes', rotulo: 'Ações de reuniões (as minhas, com prazo até 7 dias)' },
    { k: 'proximas', rotulo: 'Tarefas que começam nos próximos 7 dias' },
    { k: 'aprovacoes', rotulo: 'Pedidos de ausência por aprovar', so: 'decisor' },
    { k: 'followups', rotulo: 'Comercial — follow-ups', so: 'crm' },
    { k: 'oportunidades', rotulo: 'Comercial — oportunidades a fechar', so: 'crm' },
    { k: 'interesses', rotulo: 'Interesses de I&D para rever (de que sou responsável)' }
  ],
  abrirModalMinhaConta() {
    const perfil = this.perfilAtual();
    if (!perfil) return;
    const meuRecurso = this.state.recursos.find(r => r.id === perfil.recursoId);
    const receberLembretes = !meuRecurso || meuRecurso.lembretesEmail !== false;
    const prefsResumo = (meuRecurso && meuRecurso.resumoSecoes) || {};
    const secoesVisiveis = this.SECOES_RESUMO.filter(s => !s.so || (s.so === 'decisor' ? (this.souAdmin() || this.souLiderDeAlgumaEquipa()) : Crm.podeVer()));
    const html = `
      <label>Nome
        <input type="text" id="contaNome" value="${escapeAttr(perfil.nome || '')}" autocomplete="off" name="nome-completo" data-lpignore="true" data-1p-ignore>
      </label>
      <div class="calc-line">Email: <b>${escapeHtml(perfil.email || '')}</b></div>
      <label style="flex-direction:row;align-items:center;gap:8px;">
        <input type="checkbox" id="contaLembretes" ${receberLembretes ? 'checked' : ''}> Receber lembretes automáticos por email (horas em falta, resumo diário das tarefas)
      </label>
      <fieldset id="contaResumo" style="border:1px solid var(--cinza-200);border-radius:8px;padding:8px 12px;margin:4px 0;">
        <legend class="hint" style="padding:0 6px;">O que quero receber no resumo diário</legend>
        ${secoesVisiveis.map(s => `<label style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" data-resumo="${s.k}" ${prefsResumo[s.k] === false ? '' : 'checked'}> ${escapeHtml(s.rotulo)}</label>`).join('')}
        <span class="hint">Cada secção só aparece no email quando tiver alguma coisa para mostrar; se desligares tudo, deixas de receber o resumo.</span>
      </fieldset>
      <label><span class="rotulo-campo">Nova password <span class="nota">(deixa em branco para não alterar)</span></span>
        <input type="password" id="contaPassword" minlength="6" placeholder="••••••" autocomplete="new-password">
      </label>
      <label>Confirmar nova password
        <input type="password" id="contaPassword2" minlength="6" placeholder="••••••" autocomplete="new-password">
      </label>
      <div class="barra-guardar">
        <span id="contaMsg" class="calc-line barra-msg"></span>
        <button class="btn btn-primary" id="btnGuardarConta" data-guardar>Guardar</button>
      </div>`;
    this.abrirModal('A minha conta', html);
    const m = this.els.modalCorpo;
    const msg = m.querySelector('#contaMsg');
    // O gestor de passwords do browser trata o campo de texto antes de um campo de password como "utilizador"
    // e preenche-o com o email guardado — e gravar assim trocava o NOME da pessoa pelo email em toda a app.
    this.bloquearPreenchimentoAutomatico(m.querySelector('#contaNome'));
    m.querySelector('#btnGuardarConta').addEventListener('click', async () => {
      const nome = m.querySelector('#contaNome').value.trim();
      const nomeMudou = nome !== (perfil.nome || '');
      if (nomeMudou && /@/.test(nome)) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'O nome não pode ser um endereço de email — escreve o teu nome (o browser pode ter preenchido o campo sozinho).'; return; }
      const password = m.querySelector('#contaPassword').value;
      const password2 = m.querySelector('#contaPassword2').value;
      if (!nome) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'O nome não pode ficar vazio.'; return; }
      if (password || password2) {
        if (password.length < 6) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'A password tem de ter pelo menos 6 caracteres.'; return; }
        if (password !== password2) { msg.style.color = 'var(--vermelho)'; msg.textContent = 'As passwords não coincidem.'; return; }
      }
      msg.style.color = 'var(--cinza-500)';
      msg.textContent = 'A guardar...';
      try {
        // Só se envia se a pessoa mexeu na opção — assim gravar só o nome/password continua a
        // funcionar mesmo antes de a coluna lembretes_email existir na base de dados.
        const querLembretes = m.querySelector('#contaLembretes').checked;
        const mudouLembretes = querLembretes !== receberLembretes;
        // Guarda só o que ficou DESLIGADO — secções que esta pessoa nem vê (chefias) mantêm o que já tinham.
        const novasPrefs = { ...prefsResumo };
        m.querySelectorAll('[data-resumo]').forEach(c => { if (c.checked) delete novasPrefs[c.dataset.resumo]; else novasPrefs[c.dataset.resumo] = false; });
        const mudouResumo = JSON.stringify(novasPrefs) !== JSON.stringify(prefsResumo);
        await Sync.atualizarConta({
          nome: nomeMudou ? nome : undefined, password: password || null, recursoId: perfil.recursoId,
          lembretesEmail: mudouLembretes ? querLembretes : undefined, resumoSecoes: mudouResumo ? novasPrefs : undefined
        });
        if (nomeMudou) perfil.nome = nome;
        const recurso = this.state.recursos.find(r => r.id === perfil.recursoId);
        if (recurso) { if (nomeMudou) recurso.nome = nome; if (mudouLembretes) recurso.lembretesEmail = querLembretes; if (mudouResumo) recurso.resumoSecoes = novasPrefs; }
        this.fecharModal();
        this.renderTudo();
        this.toast('Conta atualizada.');
      } catch (err) {
        msg.style.color = 'var(--vermelho)';
        msg.textContent = 'Erro: ' + err.message;
      }
    });
  },
  // Definições gerais da app (separador "Configurações → Definições", só Administrador): emails
  // da equipa de viaturas, e os limiares (%) de ocupação/alocação usados em toda a app.
  renderDefinicoes() {
    const e = this.els;
    if (!e.defEmail1) return;
    const c = this.state.configuracoes || {};
    // Não pisa o que a pessoa esteja a escrever se isto for re-renderizado por outra razão
    // enquanto o separador está aberto (renderTudo corre a cada alteração, em qualquer separador).
    if (document.activeElement !== e.defEmail1) e.defEmail1.value = c.emailViaturas1 || '';
    if (document.activeElement !== e.defEmail2) e.defEmail2.value = c.emailViaturas2 || '';
    if (document.activeElement !== e.defEmailRH) e.defEmailRH.value = c.emailRH || '';
    if (e.defLembreteHoras && document.activeElement !== e.defLembreteHoras) e.defLembreteHoras.checked = !!c.lembreteHorasAtivo;
    if (e.defLembreteHorasHora && document.activeElement !== e.defLembreteHorasHora) e.defLembreteHorasHora.value = c.lembreteHorasHora || '08:00';
    if (e.defLembreteAgenda && document.activeElement !== e.defLembreteAgenda) e.defLembreteAgenda.checked = !!c.lembreteAgendaAtivo;
    if (e.defLembreteAgendaHora && document.activeElement !== e.defLembreteAgendaHora) e.defLembreteAgendaHora.value = c.lembreteAgendaHora || '07:30';
    if (e.defLembretePiloto && document.activeElement !== e.defLembretePiloto) e.defLembretePiloto.checked = !!c.lembretesPilotoAtivo;
    if (document.activeElement !== e.ocupLimiteBaixo) e.ocupLimiteBaixo.value = c.ocupacaoLimiteBaixo ?? 60;
    if (document.activeElement !== e.ocupLimiteAlto) e.ocupLimiteAlto.value = c.ocupacaoLimiteAlto ?? 80;
    if (document.activeElement !== e.ocupLimiteCritico) e.ocupLimiteCritico.value = c.ocupacaoLimiteCritico ?? 100;
  },
  async guardarDefinicoes() {
    const e = this.els;
    const email1 = e.defEmail1.value.trim();
    const email2 = e.defEmail2.value.trim();
    const emailRH = e.defEmailRH.value.trim();
    e.defMsg.style.color = 'var(--cinza-500)';
    e.defMsg.textContent = 'A guardar...';
    try {
      const lembreteHorasAtivo = !!(e.defLembreteHoras && e.defLembreteHoras.checked);
      const lembreteHorasHora = (e.defLembreteHorasHora && e.defLembreteHorasHora.value) || '08:00';
      const lembreteAgendaAtivo = !!(e.defLembreteAgenda && e.defLembreteAgenda.checked);
      const lembreteAgendaHora = (e.defLembreteAgendaHora && e.defLembreteAgendaHora.value) || '07:30';
      const lembretesPilotoAtivo = !!(e.defLembretePiloto && e.defLembretePiloto.checked);
      await Sync.atualizarConfiguracoes({
        email_viaturas_1: email1, email_viaturas_2: email2, email_rh: emailRH,
        lembrete_horas_ativo: lembreteHorasAtivo, lembrete_horas_hora: lembreteHorasHora,
        lembrete_agenda_ativo: lembreteAgendaAtivo, lembrete_agenda_hora: lembreteAgendaHora,
        lembretes_piloto_ativo: lembretesPilotoAtivo
      });
      Object.assign(this.state.configuracoes, { emailViaturas1: email1, emailViaturas2: email2, emailRH, lembreteHorasAtivo, lembreteHorasHora, lembreteAgendaAtivo, lembreteAgendaHora, lembretesPilotoAtivo });
      e.defMsg.style.color = 'var(--verde)';
      e.defMsg.textContent = 'Definições guardadas.';
      this.formGuardado(e.btnGuardarDefinicoes.closest('.card'));
    } catch (err) {
      e.defMsg.style.color = 'var(--vermelho)';
      e.defMsg.textContent = 'Erro: ' + err.message;
    }
  },
  async guardarLimiaresOcupacao() {
    const e = this.els;
    const baixo = parseFloat(e.ocupLimiteBaixo.value);
    const alto = parseFloat(e.ocupLimiteAlto.value);
    const critico = parseFloat(e.ocupLimiteCritico.value);
    if (!(baixo > 0) || !(alto > baixo) || !(critico > alto)) {
      e.ocupMsg.style.color = 'var(--vermelho)';
      e.ocupMsg.textContent = 'Os limiares têm de ser crescentes (subutilizado < perto do limite < sobre-alocado) e maiores que zero.';
      return;
    }
    e.ocupMsg.style.color = 'var(--cinza-500)';
    e.ocupMsg.textContent = 'A guardar...';
    try {
      await Sync.atualizarConfiguracoes({ ocupacao_limite_baixo: baixo, ocupacao_limite_alto: alto, ocupacao_limite_critico: critico });
      Object.assign(this.state.configuracoes, { ocupacaoLimiteBaixo: baixo, ocupacaoLimiteAlto: alto, ocupacaoLimiteCritico: critico });
      e.ocupMsg.style.color = 'var(--verde)';
      e.ocupMsg.textContent = 'Limiares guardados.';
      this.formGuardado(e.btnGuardarOcupacao.closest('.card'));
      this.renderCapacidade();
      this.renderCalendarioAlocacoes();
    } catch (err) {
      e.ocupMsg.style.color = 'var(--vermelho)';
      e.ocupMsg.textContent = 'Erro: ' + err.message;
    }
  },
  // Carrega um <script> só quando é mesmo preciso (usado para lib/xlsx.full.min.js — ~860KB, só
  // interessa ao Administrador e só nesta ação, não faz sentido pesar no arranque da app para
  // toda a gente). Idempotente: se já estiver carregado (XLSX definido), não volta a inserir a tag.
  carregarScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Falha ao carregar ${src}`));
      document.head.appendChild(s);
    });
  },
  // Backup completo para fora do Supabase (ver js/backup.js e supabase/backup_completo.sql) — só Administrador. É a base de
  // dados que gera os ficheiros, por isso vão sempre todas as tabelas, tal como estão gravadas neste momento.
  async exportarBackup() {
    if (!this.souAdmin()) return;
    const e = this.els;
    e.backupMsg.style.color = 'var(--cinza-500)';
    e.backupMsg.textContent = 'A gerar backup...';
    e.btnExportarBackup.disabled = true;
    try {
      const dataStr = DateUtil.todayISO().replace(/-/g, '');
      const { data, error } = await supabaseClient.rpc('backup_completo_admin');
      if (error) throw error;
      const resumo = Backup.conferir(data);
      if (typeof XLSX === 'undefined') await this.carregarScript('lib/xlsx.full.min.js');
      const zip = await Backup.gerarZip(data, resumo, dataStr, JSZip, XLSX);
      this.descarregarBlob(zip, `fio_backup_completo_${dataStr}.zip`);

      e.backupMsg.style.color = 'var(--verde)';
      e.backupMsg.textContent = `Backup descarregado: ${resumo.nTabelas} tabelas e ${resumo.nLinhas} linhas conferidas, mais estrutura e contas.`;
    } catch (err) {
      console.error(err);
      e.backupMsg.style.color = 'var(--vermelho)';
      e.backupMsg.textContent = 'Erro ao gerar backup: ' + err.message;
    } finally {
      e.btnExportarBackup.disabled = false;
    }
  },
  // Estado das cópias automáticas (Configurações → Definições). Também alimenta o aviso no sino do Administrador, para uma
  // falha não passar despercebida. Lê no máximo de 5 em 5 minutos.
  _backup: { lidoEm: 0, estado: null, erro: '' },
  async verEstadoBackup() {
    if (!this.souAdmin() || !this.sessaoAtiva) return;
    const b = this._backup;
    if (Date.now() - b.lidoEm >= 5 * 60 * 1000) {
      b.lidoEm = Date.now();
      try {
        const { data, error } = await supabaseClient.rpc('backup_estado_admin');
        if (error) throw error;
        b.estado = Backup.estadoAutomatico(data);
        b.erro = '';
      } catch (err) {
        console.error(err);
        b.estado = null;
        b.erro = err.message || String(err);
      }
      this.renderNotificacoes();
    }
    this.mostrarEstadoBackup();
  },
  avisoBackup() {
    const estado = this._backup.estado;
    if (!this.souAdmin() || !estado || estado.ok) return '';
    return 'Backup automático a verificar: ' + estado.partes.filter(p => p.situacao !== 'ok').map(p => p.nome.toLowerCase()).join(', ');
  },
  mostrarEstadoBackup() {
    const el = document.getElementById('backupEstado');
    if (!el) return;
    const { estado, erro } = this._backup;
    if (!estado) { el.innerHTML = erro ? `<p class="backup-erro">Não foi possível ler o estado dos backups: ${escapeHtml(erro)}</p>` : ''; return; }
    const quando = iso => new Date(iso).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const tamanho = n => n >= 1048576 ? (n / 1048576).toLocaleString('pt-PT', { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
    el.innerHTML = '<ul>' + estado.partes.map(p => p.situacao === 'sem'
      ? `<li class="sem"><b>– ${p.nome}</b><span>ainda sem cópia automática</span></li>`
      : `<li class="${p.situacao}"><b>${p.situacao === 'ok' ? '✓' : '⚠'} ${p.nome}</b><span>${p.situacao === 'ok' ? '' : 'atrasado · '}${quando(p.quando)} · ${tamanho(p.bytes)} · ${p.total} ${p.total === 1 ? 'cópia' : 'cópias'}</span></li>`).join('') + '</ul>';
  },
  // Até 3 deslocamentos (±1..±5 dias úteis, os mais pequenos primeiro, para a frente antes de para
  // trás) que resolvem o conflito de "recurso" sem criar outro — a simulação vive em
  // Capacidade.avaliarDeslocamento. Para trás só se a tarefa não tiver predecessoras (senão
  // recalcularAgendamento voltava a empurrá-la) e nunca para antes de hoje.
  sugestoesDeslocamento(p, t, recurso, conflitosAntes) {
    const hojeISO = DateUtil.todayISO();
    const sugestoes = [];
    for (const delta of [1, -1, 2, -2, 3, -3, 4, -4, 5, -5]) {
      if (sugestoes.length >= 3) break;
      if (delta < 0 && (t.predecessores || []).length) continue;
      const novoInicio = Capacidade.deslocarDiasUteis(t.inicio, delta);
      const novoInicioISO = DateUtil.toISO(novoInicio);
      if (delta < 0 && novoInicioISO < hojeISO) continue;
      const deltaCal = DateUtil.diffDays(DateUtil.parseISO(t.inicio), novoInicio);
      const novoFimISO = DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(t.fim), deltaCal));
      const av = Capacidade.avaliarDeslocamento(p, t, recurso, novoInicioISO, novoFimISO, conflitosAntes);
      if (av.resolve) sugestoes.push({ delta, novoInicioISO, novoFimISO, problemasOutros: av.problemasOutros });
    }
    return sugestoes;
  },
  // Recomendações para aliviar UMA tarefa de UM consultor em conflito (janela de Alocações e aviso no Gantt). Cada item:
  // { tipo: 'mover' | 'horas', texto, aviso, destaque, dados } — "dados" alimenta o botão Aplicar.
  //  - tarefa em atraso (prazo passado e ainda com horas por fazer): o que falta conta todo em hoje, por isso o que ajuda é
  //    prolongar o prazo até haver folga;
  //  - tarefa por fazer: deslocamentos pequenos que resolvem o conflito; se nenhum resolve, a próxima disponibilidade;
  //  - havendo excesso: reduzir a alocação do consultor nesta tarefa.
  // "contexto": { conflitosAntes (nº de violações do consultor), folga (Capacidade.criarFolga), moverCache (Map) }.
  recomendacoesAlocacao(p, t, r, violacao, contexto) {
    const hojeISO = DateUtil.todayISO();
    const fmt = (iso) => DateUtil.formatShort(DateUtil.parseISO(iso));
    const periodo = (ini, fim) => ini === fim ? fmt(ini) : `${fmt(ini)}–${fmt(fim)}`;
    const arred = (n) => Math.round(n * 100) / 100;
    const avisoOutros = (nomes) => nomes.length ? `⚠ criaria conflito a ${nomes.join(', ')}` : '';
    const restantes = Capacidade.horasRestantesTarefa(p, t, r.id);
    const emAtraso = t.fim < hojeISO && (t.progresso || 0) < 100 && restantes > 0;
    const chave = p.id + '|' + t.id;
    if (!contexto.moverCache.has(chave)) {
      const mover = [];
      const pequenos = emAtraso ? [] : this.sugestoesDeslocamento(p, t, r, contexto.conflitosAntes);
      pequenos.forEach(s => {
        const dias = Math.abs(s.delta);
        mover.push({ tipo: 'mover', texto: `Mover ${dias} ${dias > 1 ? 'dias úteis' : 'dia útil'} para ${s.delta > 0 ? 'a frente' : 'trás'} (${periodo(s.novoInicioISO, s.novoFimISO)})`, aviso: avisoOutros(s.problemasOutros), dados: [p.id, t.id, s.novoInicioISO, s.novoFimISO] });
      });
      if (!pequenos.length) {
        const j = Capacidade.proximaJanela(p, t, r, contexto.folga);
        if (j) {
          mover.push({
            tipo: 'mover', destaque: true,
            texto: j.modo === 'estender'
              ? `Prolongar o prazo até ${fmt(j.novoFimISO)} (primeira folga de ${r.nome} para as ${arred(restantes)}h que faltam)`
              : `Mover para a próxima disponibilidade (${periodo(j.novoInicioISO, j.novoFimISO)})`,
            aviso: avisoOutros(j.problemasOutros), dados: [p.id, t.id, j.novoInicioISO, j.novoFimISO]
          });
        }
      }
      contexto.moverCache.set(chave, mover);
    }
    const itens = contexto.moverCache.get(chave).slice();
    if (violacao && violacao.excesso > 0.05 && restantes > 0) {
      const previstas = this.horasAlocadas(t, r.id);
      const feitas = this.horasJaRegistadasTarefa(p, t, r.id);
      // Corta o que falta para cobrir o excesso, mas nunca mais de metade (um corte maior que isso já é decidir que a tarefa
      // quase não se faz — não é uma recomendação automática); se não chegar, o aviso diz quanto alivia.
      const corte = Math.min(violacao.excesso, restantes * 0.5);
      const novas = Math.max(Math.ceil((previstas - corte) * 4) / 4, feitas, 0.25);
      if (novas < previstas - 0.01) {
        const alivio = arred(previstas - novas);
        itens.push({
          tipo: 'horas',
          texto: `Reduzir a alocação de ${r.nome} nesta tarefa de ${arred(previstas)}h para ${arred(novas)}h` + (alivio < violacao.excesso - 0.01 ? ` (alivia ${alivio}h das ${arred(violacao.excesso)}h em excesso)` : ''),
          aviso: '', dados: [p.id, t.id, r.id, arred(novas)]
        });
      }
    }
    return { emAtraso, restantes, itens };
  },
  htmlRecomendacoes(p, itens) {
    if (!itens.length) return '<div class="hint" style="margin-top:3px;">Sem recomendação automática que resolva isto — considera passar a tarefa a outro consultor.</div>';
    const pode = this.possoEditarProjeto(p.id);
    return itens.map(it => {
      const texto = (it.destaque ? '💡 ' : '') + it.texto;
      const aviso = it.aviso ? ` <span style="color:#b45309;">${escapeHtml(it.aviso)}</span>` : '';
      const attr = `${it.tipo === 'mover' ? 'data-aplicar-desloc' : 'data-aplicar-horas'}="${escapeAttr(it.dados.join('|'))}"`;
      return pode
        ? `<div style="margin-top:3px;"><button type="button" class="btn btn-sm" ${attr}>${escapeHtml(texto)}</button>${aviso}</div>`
        : `<div class="hint" style="margin-top:3px;">${escapeHtml(texto)} (só o gestor do projeto pode aplicar)${aviso}</div>`;
    }).join('');
  },
  // Liga os botões de uma janela/aviso com recomendações: Aplicar (mover datas / reduzir horas) e Ver no Gantt. "aposAplicar"
  // volta a desenhar o que estiver à vista (a janela de Alocações ou o aviso do Gantt) já com os conflitos recalculados.
  ligarAcoesAlocacao(raiz, aposAplicar, recursoId) {
    raiz.querySelectorAll('[data-aplicar-desloc]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [projetoId, taskId, novoInicio, novoFim] = btn.dataset.aplicarDesloc.split('|');
        const projeto = this.state.projetos[projetoId];
        if (!projeto || !this.possoEditarProjeto(projetoId)) { this.toast('Não tens permissão para alterar este projeto.'); return; }
        this.comSinalDeProcessamento('A aplicar e a recalcular conflitos…', () => {
          this.moverTarefa(taskId, novoInicio, novoFim, projeto);
          aposAplicar();
        });
      });
    });
    raiz.querySelectorAll('[data-aplicar-horas]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [projetoId, taskId, rid, horas] = btn.dataset.aplicarHoras.split('|');
        const projeto = this.state.projetos[projetoId];
        if (!projeto || !this.possoEditarProjeto(projetoId)) { this.toast('Não tens permissão para alterar este projeto.'); return; }
        this.comSinalDeProcessamento('A aplicar e a recalcular conflitos…', () => {
          this.definirHorasRecursoTarefa(projeto, taskId, rid, horas);
          aposAplicar();
        });
      });
    });
    raiz.querySelectorAll('[data-ver-gantt]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [projetoId, taskId] = btn.dataset.verGantt.split('|');
        this.irParaTarefaNoGantt(projetoId, taskId, recursoId);
      });
    });
  },
  // Secção "conflitos" no topo da janela de Alocações de uma pessoa: só o que está em conflito, com as tarefas envolvidas e,
  // para cada uma, as recomendações (botão "Aplicar" quando se pode editar o projeto) e a ligação ao Gantt. Devolve '' se não
  // houver nada em conflito.
  montarSecaoConflitosAlocacao(r, linhas) {
    const violacoes = Capacidade.intervalosCriticos(r);
    // Uma tarefa de fim de semana já listada como conflito (tem horas por fazer) não se repete abaixo.
    const idsEmConflito = new Set(violacoes.flatMap(v => (v.tarefasInfo || []).map(i => i.taskId)));
    const soFimDeSemana = linhas.filter(l => l.resultado.semDiasUteis && !idsEmConflito.has(l.tarefa.id));
    if (!violacoes.length && !soFimDeSemana.length) return '';
    const contexto = { conflitosAntes: violacoes.length, folga: Capacidade.criarFolga(r), moverCache: new Map() };
    const fmt = (iso) => DateUtil.formatShort(DateUtil.parseISO(iso));
    const periodoTarefa = (t) => t.inicio === t.fim ? fmt(t.inicio) : `${fmt(t.inicio)}–${fmt(t.fim)}`;
    const botaoGantt = (p, t) => `<button type="button" class="btn btn-sm" style="margin-left:6px;" data-ver-gantt="${escapeAttr(p.id + '|' + t.id)}" title="Abrir esta tarefa no Gantt do projeto">🎯 Ver no Gantt</button>`;
    const blocos = violacoes.map(v => {
      const periodo = +v.inicio === +v.fim ? DateUtil.formatShort(v.inicio) : `${DateUtil.formatShort(v.inicio)}–${DateUtil.formatShort(v.fim)}`;
      const itens = (v.tarefasInfo || []).map(info => {
        const p = this.state.projetos[info.projetoId];
        const t = p && this.tarefaPorId(p, info.taskId);
        if (!t) return '';
        const rec = this.recomendacoesAlocacao(p, t, r, v, contexto);
        const atraso = rec.emAtraso ? ` <span style="color:#b45309;" title="O que falta fazer desta tarefa conta todo em hoje, por isso pesa tanto no excesso.">⏰ em atraso desde ${fmt(t.fim)}</span>` : '';
        return `<div style="padding:6px 0;border-top:1px solid var(--cinza-100);">
          <b>${escapeHtml(p.nome)}</b> · ${escapeHtml(t.nome)} · ${periodoTarefa(t)} · ${Math.round(info.horas * 100) / 100}h por fazer${atraso}${botaoGantt(p, t)}
          ${this.htmlRecomendacoes(p, rec.itens)}
        </div>`;
      }).join('');
      return `<div style="margin-bottom:10px;">
        <div style="font-weight:600;color:#b91c1c;">📅 ${periodo} — excesso de ${v.excesso.toFixed(1)}h <span class="hint" style="font-weight:400;">(${v.demanda.toFixed(1)}h por fazer para ${v.capacidade.toFixed(1)}h disponíveis)</span></div>
        ${itens}
      </div>`;
    }).join('');
    const blocosFds = soFimDeSemana.map(l => {
      const t = l.tarefa, p = l.projeto;
      const novoInicio = Capacidade.deslocarDiasUteis(t.inicio, 1);
      const deltaCal = DateUtil.diffDays(DateUtil.parseISO(t.inicio), novoInicio);
      const s = { novoInicioISO: DateUtil.toISO(novoInicio), novoFimISO: DateUtil.toISO(DateUtil.addDays(DateUtil.parseISO(t.fim), deltaCal)) };
      const item = { tipo: 'mover', texto: `Mover para o próximo dia útil (${fmt(s.novoInicioISO)})`, aviso: '', dados: [p.id, t.id, s.novoInicioISO, s.novoFimISO] };
      return `<div style="padding:6px 0;border-top:1px solid var(--cinza-100);">
        <b>${escapeHtml(p.nome)}</b> · ${escapeHtml(t.nome)} · ${periodoTarefa(t)} — cai só em fim de semana${botaoGantt(p, t)}
        ${this.htmlRecomendacoes(p, [item])}
      </div>`;
    }).join('');
    return `<div style="border:1px solid rgba(220,38,38,0.35);background:rgba(220,38,38,0.07);border-radius:8px;padding:10px 12px;margin-bottom:12px;">
      <h4 style="margin:0 0 8px;font-size:13px;color:#b91c1c;">⚠ Conflitos de ${escapeHtml(r.nome)}</h4>
      ${blocos}
      ${blocosFds ? `<div style="font-weight:600;color:#b91c1c;margin-top:4px;">Tarefas em fim de semana</div>${blocosFds}` : ''}
    </div>`;
  },
  // De uma tarefa na janela de Alocações para o Gantt do projeto: abre o projeto, expande o que estiver fechado, seleciona e
  // pisca a tarefa e mostra, por cima do Gantt, o conflito com as recomendações. O "↩ Voltar" reabre as Alocações da pessoa.
  irParaTarefaNoGantt(projetoId, taskId, recursoId) {
    const p = this.state.projetos[projetoId];
    if (!p || !this.tarefaPorId(p, taskId)) return;
    if (!this.projetosQuePossoVer().some(x => x.id === projetoId)) { this.toast('Não tens acesso ao Gantt deste projeto.'); return; }
    const r = this.state.recursos.find(x => x.id === recursoId);
    const de = this.abaAtiva;
    this.fecharModal();
    if (r && de && de !== 'gantt') this.empurrarRetorno({ rotulo: 'Alocações de ' + r.nome, aba: de, acao: () => this.abrirModalAlocacoesRecurso(recursoId) });
    this.abrirProjetoNoGantt(projetoId, { semRetorno: true });
    // abrirProjetoNoGantt redesenha daqui a ~20 ms (ver selecionarProjeto): só depois se pode selecionar e centrar a linha.
    const foco = { projetoId, taskId, recursoId };
    setTimeout(() => this.aplicarFocoTarefa(foco), 60);
  },
  aplicarFocoTarefa(foco) {
    const p = this.projetoAtivo();
    if (!p || p.id !== foco.projetoId) return;
    const t = this.tarefaPorId(p, foco.taskId);
    if (!t) return;
    for (let pid = t.parentId; pid; pid = (this.tarefaPorId(p, pid) || {}).parentId) this.colapsadas.delete(pid);
    if (this.filtroConsultorGantt && !this.idsTarefasDoConsultor(p, this.filtroConsultorGantt).has(t.id)) this.filtroConsultorGantt = '';
    this.selecionadaId = t.id;
    this.selecionadasIds = new Set([t.id]);
    this._ancoraSelecao = t.id;
    this.renderTabelaTarefas();
    this.renderGanttAtual();
    const tr = this.els.corpoTabelaTarefas.querySelector(`tr[data-id="${(window.CSS && CSS.escape) ? CSS.escape(t.id) : t.id}"]`);
    if (tr) {
      tr.scrollIntoView({ block: 'center' });
      tr.classList.add('tarefa-foco');
      setTimeout(() => tr.classList.remove('tarefa-foco'), 2600);
    }
    this.mostrarFocoGantt(foco);
  },
  esconderFocoGantt() {
    const el = document.getElementById('ganttFoco');
    if (el) { el.style.display = 'none'; el.innerHTML = ''; }
  },
  // Faixa por cima do Gantt: a tarefa a que se veio, o conflito do consultor e as recomendações (as mesmas da janela de Alocações).
  mostrarFocoGantt(foco) {
    const el = document.getElementById('ganttFoco');
    if (!el) return;
    const p = this.state.projetos[foco.projetoId];
    const t = p && this.tarefaPorId(p, foco.taskId);
    const r = this.state.recursos.find(x => x.id === foco.recursoId);
    if (!p || !t || !r) { this.esconderFocoGantt(); return; }
    Capacidade.limparCaches();
    this.limparCacheDiasUteisEntre();
    const todas = Capacidade.intervalosCriticos(r);
    const violacoes = todas.filter(v => (v.tarefasInfo || []).some(i => i.taskId === t.id));
    const contexto = { conflitosAntes: todas.length, folga: Capacidade.criarFolga(r), moverCache: new Map() };
    const fmt = (iso) => DateUtil.formatShort(DateUtil.parseISO(iso));
    let corpo;
    if (!violacoes.length) {
      corpo = `<div class="hint">${escapeHtml(r.nome)} já não tem conflito de alocação nesta tarefa. ✓</div>`;
    } else {
      corpo = violacoes.slice(0, 2).map(v => {
        const periodo = +v.inicio === +v.fim ? DateUtil.formatShort(v.inicio) : `${DateUtil.formatShort(v.inicio)}–${DateUtil.formatShort(v.fim)}`;
        const rec = this.recomendacoesAlocacao(p, t, r, v, contexto);
        const atraso = rec.emAtraso ? ` <span style="color:#b45309;">⏰ em atraso desde ${fmt(t.fim)} — o que falta conta todo em hoje</span>` : '';
        return `<div style="margin-top:4px;"><span style="font-weight:600;color:#b91c1c;">📅 ${periodo} — excesso de ${v.excesso.toFixed(1)}h</span>${atraso}${this.htmlRecomendacoes(p, rec.itens)}</div>`;
      }).join('');
    }
    const ultimo = this.retornos[this.retornos.length - 1];
    const voltar = ultimo && typeof ultimo.acao === 'function' ? `<button type="button" class="btn btn-sm" data-foco-voltar>↩ ${escapeHtml(Navegacao.curto(ultimo.rotulo, 40))}</button>` : '';
    el.innerHTML = `<div class="gantt-foco-cab"><b>🎯 ${escapeHtml(t.nome)}</b> · ${escapeHtml(r.nome)} <span class="spacer"></span>${voltar}<button type="button" class="btn btn-sm" data-foco-fechar title="Fechar este aviso">✕</button></div>${corpo}`;
    el.style.display = '';
    this.ligarAcoesAlocacao(el, () => this.mostrarFocoGantt(foco), foco.recursoId);
    const bFechar = el.querySelector('[data-foco-fechar]');
    if (bFechar) bFechar.addEventListener('click', () => this.esconderFocoGantt());
    const bVoltar = el.querySelector('[data-foco-voltar]');
    if (bVoltar) bVoltar.addEventListener('click', () => { this.esconderFocoGantt(); this.voltarRetorno(); });
  },
  abrirModalAlocacoesRecurso(recursoId) {
    const r = this.state.recursos.find(x => x.id === recursoId);
    if (!r) return;
    // Ver a nota em renderTabelaTarefas — garante que este modal nunca reaproveita um cache do
    // motor de capacidade calculado antes da última alteração a ausências/feriados/tarefas.
    Capacidade.limparCaches();
    this.limparCacheDiasUteisEntre();
    const linhas = [];
    Object.values(this.state.projetos).forEach(p => {
      p.tarefas.forEach(t => {
        if (!t.recursoIds.includes(recursoId)) return;
        if (this.temFilhos(p, t.id)) return;
        linhas.push({ projeto: p, tarefa: t });
      });
    });
    linhas.sort((a, b) => a.tarefa.inicio < b.tarefa.inicio ? -1 : (a.tarefa.inicio > b.tarefa.inicio ? 1 : 0));

    // O estado (e o destaque de conflito) usa sempre a % média de ocupação diária desta pessoa
    // nesta tarefa, derivada das horas planeadas — duas tarefas com datas sobrepostas não são um
    // problema, por si só, se as ocupações não ultrapassarem 100% no total no período.
    linhas.forEach(l => {
      l.horas = this.horasAlocadas(l.tarefa, recursoId);
      const pct = this.pctAlocacao(l.tarefa, recursoId);
      l.resultado = Capacidade.avaliarAtribuicao(r, l.projeto.id, l.tarefa.id, l.tarefa.inicio, l.tarefa.fim, pct);
    });

    const hojeISO = DateUtil.todayISO();
    const numConflito = linhas.filter(l => l.resultado.nivel === 'critico').length;
    const resumoTopo = linhas.length
      ? `<p class="hint" style="margin:0 0 10px;">${linhas.length} alocação(ões) em ${new Set(linhas.map(l => l.projeto.id)).size} projeto(s).${numConflito ? ` <b style="color:#dc2626;">⚠ ${numConflito} com conflito de alocação.</b>` : ' Sem conflitos de alocação.'} Ajusta as horas de alocação diretamente aqui para resolver.</p>`
      : '';

    const secaoConflitos = this.montarSecaoConflitosAlocacao(r, linhas);
    const html = linhas.length ? `
      ${resumoTopo}
      ${secaoConflitos}
      ${secaoConflitos ? '<h4 style="margin:4px 0 6px;font-size:13px;color:var(--cinza-700);">Todas as alocações</h4>' : ''}
      <div class="table-scroll" style="max-height:50vh;">
        <table class="tabela-crud">
          <thead><tr><th></th><th>Projeto</th><th>Cliente</th><th>Tarefa</th><th>Início</th><th>Fim</th><th>Dias</th><th>Horas</th><th></th></tr></thead>
          <tbody>
            ${linhas.map(l => {
              const disp = this.rotuloDisponibilidade(l.resultado);
              const classeLinha = l.resultado.nivel === 'critico' ? 'linha-sobreposta' : '';
              const dias = DateUtil.diffDays(DateUtil.parseISO(l.tarefa.inicio), DateUtil.parseISO(l.tarefa.fim)) + 1;
              const dicaEstado = Capacidade.descreverProblema(r.nome, l.resultado) || 'Sem conflitos conhecidos neste período.';
              return `<tr class="${classeLinha}">
                <td><span class="disp-tag disp-${disp.classe}" title="${escapeAttr(dicaEstado)}">${disp.texto}</span></td>
                <td>${escapeHtml(l.projeto.nome)}</td>
                <td>${escapeHtml(l.projeto.cliente || '—')}</td>
                <td>${escapeHtml(l.tarefa.nome)}</td>
                <td>${DateUtil.formatShort(DateUtil.parseISO(l.tarefa.inicio))}</td>
                <td>${DateUtil.formatShort(DateUtil.parseISO(l.tarefa.fim))}${l.tarefa.fim < hojeISO && (l.tarefa.progresso || 0) < 100 && Capacidade.horasRestantesTarefa(l.projeto, l.tarefa, recursoId) > 0 ? ' <span style="color:#b45309;" title="Em atraso: ainda tem horas por fazer">⏰</span>' : ''}</td>
                <td>${dias}</td>
                <td><input type="number" class="rec-horas" min="0" step="0.25" value="${l.horas}" data-horas-alocacao-tarefa="${l.tarefa.id}" data-projeto-alocacao="${l.projeto.id}"></td>
                <td><button type="button" class="btn btn-sm" data-ver-gantt="${escapeAttr(l.projeto.id + '|' + l.tarefa.id)}" title="Abrir esta tarefa no Gantt do projeto">🎯 Gantt</button></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>` : '<p style="color:var(--cinza-500)">Sem alocações em nenhum projeto carregado.</p>';
    this.abrirModal(`Alocações — ${r.nome}`, html, { largo: true });
    this.ligarAcoesAlocacao(this.els.modalCorpo, () => this.abrirModalAlocacoesRecurso(recursoId), recursoId);
    this.els.modalCorpo.querySelectorAll('[data-horas-alocacao-tarefa]').forEach(inp => {
      inp.addEventListener('change', () => {
        const projeto = this.state.projetos[inp.dataset.projetoAlocacao];
        this.comSinalDeProcessamento('A recalcular conflitos…', () => {
          this.definirHorasRecursoTarefa(projeto, inp.dataset.horasAlocacaoTarefa, recursoId, inp.value);
          this.abrirModalAlocacoesRecurso(recursoId);
        });
      });
    });
  },
  rotuloDisponibilidade(resultado) {
    if (resultado.nivel === 'critico') {
      const temAusencia = resultado.diasIndisponivel > 0;
      if (temAusencia) return { texto: '● Ausente / sobre-alocado', classe: 'critico' };
      return { texto: '● Sobre-alocado', classe: 'critico' };
    }
    if (resultado.nivel === 'aviso') return { texto: `● Perto do limite (${Math.round(resultado.pct * 100)}%)`, classe: 'aviso' };
    return { texto: '● Livre', classe: 'ok' };
  },
  // Monta o <label> de UM consultor na lista do modal "Associar consultores" — usado tanto para
  // montar o modal inteiro (na primeira abertura) como para atualizar só esta linha depois (ver
  // abrirModalRecursos), sem recalcular nem tocar nas linhas dos outros consultores.
  // "pendente": o consultor foi marcado mas ainda não tem horas — só entra na tarefa quando se escreve
  // um número de horas maior que 0 (ver abrirModalRecursos). Já associados sem horas (dados de antes
  // desta regra) continuam a aparecer com aviso, mas não são alterados.
  montarLinhaModalRecursos(p, t, r, pendente) {
    const resultado = Capacidade.avaliarAtribuicao(r, p.id, t.id, t.inicio, t.fim, this.pctAlocacao(t, r.id));
    const horasExplicitas = this.horasRecursoExplicita(t, r.id);
    const horasTempoInteiro = this.horasTempoInteiro(t);
    const equipa = this.state.equipas.find(eq => eq.id === r.equipaId);
    const disp = this.rotuloDisponibilidade(resultado);
    const dica = Capacidade.descreverProblema(r.nome, resultado) || 'Sem conflitos conhecidos neste período.';
    const associado = t.recursoIds.includes(r.id);
    const marcado = associado || !!pendente;
    const livreHoras = Capacidade.capacidadeLivreHoras(r, t.id, t.inicio, t.fim);
    const semHoras = associado && horasExplicitas === null;
    const diasUteis = this.diasUteisTarefa(t);
    return `
      <label class="rec-check${(semHoras || pendente) ? ' rec-check-por-confirmar' : ''}" data-linha-recurso="${r.id}">
        <input type="checkbox" value="${r.id}" ${marcado ? 'checked' : ''}>
        <span class="rec-check-nome">${escapeHtml(r.nome)} <span style="color:var(--cinza-500)">— ${escapeHtml(r.papel || '')}${equipa ? ' · ' + escapeHtml(equipa.nome) : ''}</span></span>
        <span class="rec-horas-wrap">
          <input type="number" class="rec-horas${horasExplicitas === null ? ' rec-horas-por-omissao' : ''}" min="0.25" step="0.25" value="${horasExplicitas === null ? '' : horasExplicitas}" placeholder="horas" data-horas-recurso="${r.id}" ${marcado ? '' : 'disabled'}>h
          ${livreHoras !== null ? `<span class="hint-livre" title="Horas livres deste consultor neste período, sem ultrapassar 100% em nenhum dia, dadas as outras tarefas desta pessoa">Livre: ${livreHoras.toFixed(1)}h</span>` : ''}
        </span>
        <span class="disp-tag disp-${disp.classe}" title="${escapeAttr(dica)}">${disp.texto}</span>
        ${pendente ? `<span class="rec-horas-aviso">⚠ Indica as horas previstas de ${escapeHtml(r.nome)} nesta tarefa para a associar (a tarefa tem ${diasUteis} dias úteis = ${horasTempoInteiro}h a tempo inteiro).</span>` : ''}
        ${semHoras ? `<span class="rec-horas-aviso">⚠ Sem horas previstas definidas — escreve o esforço real (a tarefa tem ${diasUteis} dias úteis = ${horasTempoInteiro}h a tempo inteiro).</span>` : ''}
      </label>`;
  },
  // Equipa por omissão do modal "Associar consultores": a equipa "dona" do próprio projeto
  // (p.equipaId, definida no cartão "Dados do Projeto" — ver renderGestorConsultores), para a
  // alocação ser mais rápida sem ter de se escolher isto à mão de cada vez. Cai em "Todas" (string
  // vazia) se o projeto não tiver equipa atribuída.
  equipaDefeitoAssociarConsultores(p) {
    return (p && p.equipaId) || '';
  },
  // Departamento por omissão: o da equipa do projeto (equipaDefeitoAssociarConsultores) — só cai
  // para o departamento do GESTOR do projeto (via recurso->equipa->departamento) se o projeto ainda
  // não tiver equipa própria atribuída (compatibilidade com projetos antigos/sem equipa). Nunca
  // esconde consultores por falta de dados, só quando há mesmo uma correspondência.
  departamentoDefeitoAssociarConsultores(p) {
    const equipaId = this.equipaDefeitoAssociarConsultores(p);
    if (equipaId) {
      const equipaProjeto = this.state.equipas.find(eq => eq.id === equipaId);
      return (equipaProjeto && equipaProjeto.departamentoId) || '';
    }
    if (!p || !p.gestorId) return '';
    const recGestor = this.state.recursos.find(r => r.id === p.gestorId);
    const equipaGestor = recGestor && this.state.equipas.find(eq => eq.id === recGestor.equipaId);
    return (equipaGestor && equipaGestor.departamentoId) || '';
  },
  abrirModalRecursos(taskId, filtrosIniciais) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, taskId);
    if (!t) return;
    if (!this.state.recursos.length) {
      this.abrirModal(`Associar consultores — ${t.nome}`, '<p>Sem consultores definidos. Adiciona no separador "Pessoas".</p>');
      return;
    }
    Capacidade.limparCaches();
    this.limparCacheDiasUteisEntre();
    // A ordenação por nível (crítico primeiro) só se faz UMA vez, ao abrir — mexer nas horas ou na
    // atribuição de UM consultor nunca muda o resultado de avaliarAtribuicao de outro (cada um só
    // olha para as SUAS PRÓPRIAS outras tarefas, nunca para as dos colegas), por isso não há razão
    // nenhuma para recalcular e reordenar a lista inteira sempre que um único campo muda — só essa
    // linha precisa de se atualizar (ver ligarEventosLinha/atualizarLinha, mais abaixo), o que era
    // o maior custo sentido ao usar este modal com uma equipa grande. Os filtros de Departamento/
    // Equipa/Nome (abaixo) só escondem/mostram linhas já calculadas — não recalculam nada.
    const ordemNivel = { critico: 0, aviso: 1, ok: 2, subutilizado: 2, vazio: 2 };
    // Pessoas inativas só aparecem se já estiverem atribuídas a esta tarefa (para poderem ser retiradas).
    const linhas = this.state.recursos.filter(r => !this.recursoInativo(r) || (t.recursoIds || []).includes(r.id)).map(r => ({ r, resultado: Capacidade.avaliarAtribuicao(r, p.id, t.id, t.inicio, t.fim, this.pctAlocacao(t, r.id)) }))
      .sort((a, b) => ordemNivel[a.resultado.nivel] - ordemNivel[b.resultado.nivel]);
    const horasCheias = this.horasTempoInteiro(t);
    const departamentos = [...this.state.departamentos].sort((a, b) => a.nome.localeCompare(b.nome, 'pt'));
    const filtros = Object.assign(
      { departamento: this.departamentoDefeitoAssociarConsultores(p), equipa: this.equipaDefeitoAssociarConsultores(p), nome: '' },
      filtrosIniciais || {}
    );
    const html = `
      <p class="hint" style="margin:0 0 10px;">Disponibilidade de cada consultor neste período (${DateUtil.formatShort(DateUtil.parseISO(t.inicio))} – ${DateUtil.formatShort(DateUtil.parseISO(t.fim))}), considerando as suas outras tarefas, feriados e ausências. As datas de início/fim e as horas de cada pessoa são coisas diferentes: as datas são quando a tarefa PODE decorrer; as horas são o esforço real que cada consultor vai dedicar. <b>As horas previstas são obrigatórias</b> — um consultor só fica associado depois de indicares as suas horas (a tempo inteiro seriam ${horasCheias}h, toda a duração útil).</p>
      <p id="recResumoAssociados" class="rec-resumo"></p>
      <div class="rec-filtros">
        <select id="recFiltroDepartamento">
          <option value="">Todos os departamentos</option>
          ${departamentos.map(d => `<option value="${escapeAttr(d.id)}">${escapeHtml(d.nome)}</option>`).join('')}
        </select>
        <select id="recFiltroEquipa"></select>
        <input type="text" id="recFiltroNome" placeholder="Procurar por nome...">
      </div>
      <div id="recListaConsultores"></div>`;
    this.abrirModal(`Associar consultores — ${t.nome}`, html);

    const m = this.els.modalCorpo;
    const selDept = m.querySelector('#recFiltroDepartamento');
    const selEquipa = m.querySelector('#recFiltroEquipa');
    const inpNome = m.querySelector('#recFiltroNome');
    const listaEl = m.querySelector('#recListaConsultores');
    const resumoEl = m.querySelector('#recResumoAssociados');
    const pendentes = new Set();

    const popularEquipas = () => {
      const equipasDoDept = this.state.equipas.filter(eq => !filtros.departamento || eq.departamentoId === filtros.departamento);
      selEquipa.innerHTML = `<option value="">Todas as equipas</option>` +
        equipasDoDept.map(eq => `<option value="${eq.id}">${escapeHtml(eq.nome)}</option>`).join('');
      if (filtros.equipa && !equipasDoDept.some(eq => eq.id === filtros.equipa)) filtros.equipa = '';
      selEquipa.value = filtros.equipa;
    };
    // Resumo fixo dos já associados — não depende dos filtros ativos, para nunca "perder de vista"
    // quem já está atribuído noutro departamento/equipa enquanto se procura mais gente.
    const renderResumo = () => {
      const nomes = t.recursoIds.map(id => (this.state.recursos.find(r => r.id === id) || {}).nome).filter(Boolean);
      resumoEl.textContent = nomes.length ? `✓ ${nomes.length} já associado(s): ${nomes.join(', ')}` : 'Ainda sem consultores associados a esta tarefa.';
    };
    const renderLista = () => {
      const termo = filtros.nome.trim().toLowerCase();
      const visiveis = linhas.filter(({ r }) => {
        if (filtros.departamento) {
          const eq = this.state.equipas.find(x => x.id === r.equipaId);
          if (!eq || eq.departamentoId !== filtros.departamento) return false;
        }
        if (filtros.equipa && r.equipaId !== filtros.equipa) return false;
        if (termo && !r.nome.toLowerCase().includes(termo)) return false;
        return true;
      });
      listaEl.innerHTML = visiveis.length
        ? visiveis.map(({ r }) => this.montarLinhaModalRecursos(p, t, r, pendentes.has(r.id))).join('')
        : '<p class="rec-sem-resultado">Nenhum consultor corresponde a este filtro.</p>';
      listaEl.querySelectorAll('[data-linha-recurso]').forEach(ligarEventosLinha);
    };
    const atualizarLinha = (recursoId) => {
      const r = this.state.recursos.find(x => x.id === recursoId);
      const linhaAtual = listaEl.querySelector(`[data-linha-recurso="${recursoId}"]`);
      if (!r || !linhaAtual) return;
      const wrapper = document.createElement('div');
      wrapper.innerHTML = this.montarLinhaModalRecursos(p, t, r, pendentes.has(recursoId));
      const novaLinha = wrapper.firstElementChild;
      ligarEventosLinha(novaLinha);
      linhaAtual.replaceWith(novaLinha);
    };
    // Pergunta se se estende a tarefa para compensar feriados/ausências deste consultor; devolve true
    // se as datas mudaram.
    const compensarIndisponibilidade = (r) => {
      const novoFim = Capacidade.calcularFimComCompensacao(r, t.inicio, t.fim);
      if (!novoFim) return false;
      const estender = confirm(
        `${r.nome} tem dias indisponíveis (feriado/ausência) entre ${DateUtil.formatShort(DateUtil.parseISO(t.inicio))} e ${DateUtil.formatShort(DateUtil.parseISO(t.fim))}.\n\n` +
        `Queres estender a tarefa até ${DateUtil.formatShort(novoFim)} para compensar esses dias, ou manter as datas atuais e aceitar que ${r.nome} fica indisponível nesses dias?\n\n` +
        `OK = Estender a tarefa\nCancelar = Manter as datas atuais`
      );
      if (!estender) return false;
      t.fim = DateUtil.toISO(novoFim);
      this.recalcularAgendamento(p);
      return true;
    };
    const ligarEventosLinha = (linhaEl) => {
      linhaEl.querySelector('[data-horas-recurso]').addEventListener('change', (ev) => {
        const recursoId = ev.target.dataset.horasRecurso;
        const horas = parseFloat(ev.target.value);
        if (!(horas > 0)) {
          this.toast('Indica as horas previstas (maior que 0).');
          atualizarLinha(recursoId);
          const campo = listaEl.querySelector(`[data-horas-recurso="${recursoId}"]`);
          if (campo && !campo.disabled) campo.focus();
          return;
        }
        if (pendentes.has(recursoId)) {
          pendentes.delete(recursoId);
          const datasMudaram = compensarIndisponibilidade(this.state.recursos.find(x => x.id === recursoId));
          this.adicionarConsultorComHoras(taskId, recursoId, horas);
          // Só quando o PRAZO da tarefa muda (compensação de indisponibilidade) é que todas as
          // linhas passam a depender de uma janela diferente — só nesse caso vale a pena refazer o
          // modal inteiro (preservando os filtros escolhidos).
          if (datasMudaram) this.abrirModalRecursos(taskId, filtros);
          else { atualizarLinha(recursoId); renderResumo(); }
          return;
        }
        this.definirHorasRecursoTarefa(p, taskId, recursoId, horas);
        atualizarLinha(recursoId);
      });
      linhaEl.querySelector('input[type=checkbox]').addEventListener('change', (ev) => {
        const recursoId = ev.target.value;
        if (ev.target.checked) {
          // Só fica "pendente": entra na tarefa quando se escrever as horas (ver o handler acima).
          pendentes.add(recursoId);
          atualizarLinha(recursoId);
          const campo = listaEl.querySelector(`[data-horas-recurso="${recursoId}"]`);
          if (campo) campo.focus();
          return;
        }
        if (pendentes.has(recursoId)) { pendentes.delete(recursoId); atualizarLinha(recursoId); return; }
        this.alternarRecursoTarefa(taskId, recursoId);
        atualizarLinha(recursoId);
        renderResumo();
      });
    };

    selDept.value = filtros.departamento;
    popularEquipas();
    renderResumo();
    renderLista();
    selDept.addEventListener('change', () => { filtros.departamento = selDept.value; popularEquipas(); renderLista(); });
    selEquipa.addEventListener('change', () => { filtros.equipa = selEquipa.value; renderLista(); });
    inpNome.addEventListener('input', () => { filtros.nome = inpNome.value; renderLista(); });
  },
  abrirModalPredecessoras(taskId) {
    const p = this.projetoAtivo();
    const t = this.tarefaPorId(p, taskId);
    if (!t) return;
    const mapa = this.mapaTarefas(p);
    const opcoes = p.tarefas.filter(x => x.id !== taskId)
      .map(x => `<option value="${x.id}">${escapeHtml(x.nome)}</option>`).join('');
    const auto = t.modoData === 'auto';
    const linhasAtuais = t.predecessores.map(pr => {
      const pt = this.tarefaPorId(p, pr.id);
      const conflito = Agendamento.linkEmConflito(t, pr, mapa);
      return `<div class="pred-linha">
        <span style="flex:1">${pt ? escapeHtml(pt.nome) : '?'} — ${pr.tipo}${pr.atraso ? ' +' + pr.atraso + (auto ? ' dia(s) útil(eis)' : 'd') : ''}${conflito ? ' <span class="pred-conflito">⚠ a predecessora termina depois desta data</span>' : ''}</span>
        <button class="btn-icon" data-remover="${pr.id}">🗑</button>
      </div>`;
    }).join('') || '<p style="color:var(--cinza-500)">Sem predecessoras.</p>';
    const modo = t.modoData || '';
    const legado = !modo && t.predecessores.length > 0;
    const dicas = {
      auto: 'A tarefa fica sempre no dia útil seguinte ao fim da predecessora (salta fins de semana e feriados) e acompanha-a se esta mudar de data. Se a arrastares à mão, passa a data fixa.',
      fixa: 'As ligações não movem esta tarefa. Se a predecessora terminar depois da data, a ligação fica assinalada com ⚠, sem mudar nada.',
      '': legado
        ? 'Como até aqui: a tarefa só é empurrada para a frente se a predecessora terminar depois; nunca é puxada para trás. Escolhe outro modo para a alterar.'
        : 'Por defeito, ao ligar a uma predecessora a tarefa passa a segui-la (dia útil seguinte).'
    };
    const html = `
      <label class="zoom-label" style="display:block;margin-bottom:4px;">Data desta tarefa
        <select id="predModoData" style="width:100%;">
          ${legado ? '<option value="" selected>Como até aqui — só é empurrada para a frente</option>' : ''}
          <option value="auto"${modo === 'auto' || (!modo && !legado) ? ' selected' : ''}>Segue as predecessoras (dia útil seguinte)</option>
          <option value="fixa"${modo === 'fixa' ? ' selected' : ''}>📌 Data fixa — as ligações não a movem</option>
        </select></label>
      <p class="hint" style="margin:0 0 10px;">${dicas[modo]}</p>
      <div id="listaPred">${linhasAtuais}</div>
      <hr style="margin:12px 0;border:none;border-top:1px solid #e5e7eb">
      <div class="pred-linha">
        <select id="novaPredTarefa" style="flex:1">${opcoes}</select>
        <select id="novaPredTipo">
          <option value="FS">Fim→Início</option>
          <option value="SS">Início→Início</option>
          <option value="FF">Fim→Fim</option>
          <option value="SF">Início→Fim</option>
        </select>
        <input type="number" id="novaPredAtraso" value="0" title="Atraso (dias; dias úteis nas tarefas que seguem as predecessoras)" style="width:52px">
        <button class="btn btn-sm btn-primary" id="btnAddPred">Adicionar</button>
      </div>`;
    this.abrirModal(`Predecessoras — ${t.nome}`, html);
    const selModo = document.getElementById('predModoData');
    if (selModo) selModo.addEventListener('change', () => {
      if (this.definirModoData(taskId, selModo.value)) this.renderTudo();
      this.abrirModalPredecessoras(taskId);
    });
    this.els.modalCorpo.querySelectorAll('[data-remover]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.removerPredecessor(taskId, btn.dataset.remover);
        this.renderTudo();
        this.abrirModalPredecessoras(taskId);
      });
    });
    const btnAdd = document.getElementById('btnAddPred');
    if (btnAdd) btnAdd.addEventListener('click', () => {
      const predId = document.getElementById('novaPredTarefa').value;
      const tipo = document.getElementById('novaPredTipo').value;
      const atraso = parseInt(document.getElementById('novaPredAtraso').value, 10) || 0;
      if (this.ligarTarefas(taskId, predId, tipo, atraso)) {
        this.renderTudo();
        this.abrirModalPredecessoras(taskId);
      }
    });
  },


  toast(msg) {
    const el = this.els.toast;
    el.textContent = msg;
    el.classList.add('mostrar');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('mostrar'), 2600);
  },

  // Sinal visual de "a carregar" para chamadas ao Supabase que podem demorar (login inicial,
  // "Atualizar dados", migração de dados locais) — sem isto, o ecrã fica parado enquanto as várias
  // tabelas chegam, e pode parecer que encravou. Chamadas encaixadas contam-se (mostrar/esconder em
  // pares, sempre num try/finally do lado de quem chama) para não desaparecer cedo demais se, por
  // algum motivo, duas operações destas alguma vez se sobrepuserem.
  mostrarCarregamento(texto) {
    this._carregamentosAtivos = (this._carregamentosAtivos || 0) + 1;
    // aoMudarSessao pode disparar antes de App.init() correr (o listener de "auth-mudou" é
    // registado logo na análise do script, de propósito, para não perder esse evento — ver o
    // comentário junto a esse addEventListener) — nesse instante this.els ainda não existe.
    if (!this.els) return;
    if (this.els.loadingOverlayTexto) this.els.loadingOverlayTexto.textContent = texto || 'A carregar dados…';
    if (this.els.loadingOverlay) this.els.loadingOverlay.classList.add('aberto');
  },
  esconderCarregamento() {
    this._carregamentosAtivos = Math.max(0, (this._carregamentosAtivos || 1) - 1);
    if (this._carregamentosAtivos > 0) return;
    if (!this.els) return;
    if (this.els.loadingOverlay) this.els.loadingOverlay.classList.remove('aberto');
  },
  // Corre "fn" depois de o browser ter pintado o sinal de "a processar" — o JavaScript é síncrono, por
  // isso sem este setTimeout o spinner só seria pintado quando o trabalho já tivesse acabado (ver a
  // nota em selecionarProjeto). O finally garante que nunca fica preso no ecrã.
  comSinalDeProcessamento(texto, fn) {
    this.mostrarCarregamento(texto);
    setTimeout(() => {
      try { fn(); } finally { this.esconderCarregamento(); }
    }, 20);
  },

  // ---------- Tooltip automático para texto cortado ----------
  // Em qualquer listagem da app, uma célula/campo cujo texto não caiba no espaço visível (coluna
  // estreita, célula com "text-overflow:ellipsis") ganha sozinho um "title" com o conteúdo completo
  // — é o balão amarelo nativo do próprio browser, que já aparece ao fim de um instante parado em
  // cima (nada de tooltip customizado, é sempre o do sistema). Um único listener delegado no
  // document, ligado uma vez no arranque — cobre qualquer tabela/lista futura sem precisar de mexer
  // em cada render. Nunca sobrepõe um "title" que já exista de propósito (ex.: botões "Eliminar").
  ligarTooltipTextoCortado() {
    document.addEventListener('mouseover', (ev) => {
      const el = ev.target;
      if (!(el instanceof HTMLElement) || el.title) return;
      const ehCampo = el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA';
      if (!ehCampo && el.children.length > 0) return; // só nós "folha" de texto, nunca um wrapper
      const estilo = getComputedStyle(el);
      if (estilo.overflow !== 'hidden' && estilo.textOverflow !== 'ellipsis' && estilo.whiteSpace !== 'nowrap') return;
      if (el.scrollWidth <= el.clientWidth + 1) return;
      const texto = (el.tagName === 'SELECT' ? (el.selectedOptions[0]?.text || '') : ehCampo ? el.value : el.textContent).trim();
      if (texto) el.title = texto;
    }, true);
  },

  // ---------- Eventos ----------
  wireEvents() {
    const e = this.els;
    this.ligarTooltipTextoCortado();
    document.getElementById('tabsNav').addEventListener('click', (ev) => {
      const btn = ev.target.closest('.tab-btn');
      if (btn) { this.limparRetornos(); this.irParaAba(btn.dataset.tab); }
    });
    document.getElementById('gruposNav').addEventListener('click', (ev) => {
      const btn = ev.target.closest('.grupo-btn');
      if (btn) { this.limparRetornos(); this.irParaGrupo(btn.dataset.grupo); }
    });
    document.getElementById('btnNavVoltar').addEventListener('click', () => this.voltarRetorno());
    document.getElementById('btnNavVoltarFechar').addEventListener('click', () => this.limparRetornos());
    document.getElementById('modalVoltar').addEventListener('click', () => {
      if (this.modalTemAlteracoes() && !confirm('Tens alterações por guardar nesta janela. Voltar mesmo e perder o que escreveste?')) return;
      Crm.voltar();
    });

    e.btnDesfazer.addEventListener('click', () => this.desfazer());
    e.btnRefazer.addEventListener('click', () => this.refazer());
    const btnMigrar = document.getElementById('btnMigrarDadosLocais');
    if (btnMigrar) btnMigrar.addEventListener('click', () => this.migrarDadosLocais());
    document.addEventListener('keydown', (ev) => {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!(ev.ctrlKey || ev.metaKey)) return;
      const tecla = ev.key.toLowerCase();
      if (tecla === 'z' && !ev.shiftKey) { ev.preventDefault(); this.desfazer(); }
      else if (tecla === 'y' || (tecla === 'z' && ev.shiftKey)) { ev.preventDefault(); this.refazer(); }
    });

    e.selProjeto.addEventListener('change', () => this.selecionarProjeto(e.selProjeto.value));
    if (e.selGestorFiltroGantt) e.selGestorFiltroGantt.addEventListener('change', () => this.renderProjetoSelect());
    if (e.selClienteFiltroGantt) e.selClienteFiltroGantt.addEventListener('change', () => { this.filtroClienteGantt = e.selClienteFiltroGantt.value; this.renderProjetoSelect(); });
    if (e.projConta) e.projConta.addEventListener('change', () => this.definirContaProjeto(this.projetoAtivo(), e.projConta.value));
    if (e.selConsultorFiltroGantt) e.selConsultorFiltroGantt.addEventListener('change', () => {
      this.filtroConsultorGantt = e.selConsultorFiltroGantt.value;
      // Uma seleção que ficou escondida pelo filtro não deve continuar a ser alvo das ações em lote.
      const p = this.projetoAtivo();
      if (p && this.filtroConsultorGantt) {
        const visiveis = this.idsTarefasDoConsultor(p, this.filtroConsultorGantt);
        this.selecionadasIds = new Set([...this.selecionadasIds].filter(id => visiveis.has(id)));
        if (this.selecionadaId && !visiveis.has(this.selecionadaId)) this.selecionadaId = null;
      }
      this.renderTabelaTarefas();
      this.renderGanttAtual();
    });
    document.getElementById('btnNovoProjeto').addEventListener('click', () => this.criarProjeto());
    document.getElementById('btnNovoProjeto2').addEventListener('click', () => this.criarProjeto());
    document.getElementById('btnDuplicarProjeto').addEventListener('click', () => this.duplicarProjeto());
    document.getElementById('btnEliminarProjeto').addEventListener('click', () => this.eliminarProjeto());

    // "readonly" até ao primeiro clique (trava o autofill do próprio browser) + bloqueio de
    // preenchimento não fidedigno (trava extensões como o RoboForm — ver bloquearPreenchimentoAutomatico).
    e.projIdInterno.addEventListener('focus', () => e.projIdInterno.removeAttribute('readonly'), { once: true });
    this.bloquearPreenchimentoAutomatico(e.projIdInterno);
    e.projIdInterno.addEventListener('change', () => {
      const p = this.projetoAtivo();
      if (!p) return;
      const r = this.aplicarCodigoProjeto(p, e.projIdInterno.value);
      e.projIdInterno.value = p.idInterno || '';
      if (!r.ok) { this.toast(r.mensagem); return; }
      if (r.aviso) this.toast(r.aviso);
      this.persist(); this.renderProjetoSelect(); this.renderTabelaProjetos();
    });
    if (e.projTipoProjeto) e.projTipoProjeto.addEventListener('change', () => {
      const p = this.projetoAtivo();
      if (!p || !this.souAdmin()) return;
      p.tipoProjeto = e.projTipoProjeto.value || '';
      this.persist(); this.renderTabelaProjetos();
    });
    if (e.projSemFaturacao) e.projSemFaturacao.addEventListener('change', () => {
      const p = this.projetoAtivo();
      if (!p || !this.souAdmin()) return;
      p.semFaturacao = !!e.projSemFaturacao.checked;
      this.persist(); this.renderInfoProjeto();
    });
    if (e.projTipoRef) e.projTipoRef.addEventListener('change', () => {
      const p = this.projetoAtivo();
      if (!p || !this.souAdmin()) return;
      p.tipoReferencia = e.projTipoRef.value === 'interno' ? 'interno' : 'giaf';
      // Passar a Interno sem referência gera já o INT-…; quem já tem uma mantém-na (os registos
      // de horas apontam para ela). Passar a GIAF nunca apaga nada.
      if (p.tipoReferencia === 'interno' && !String(p.idInterno || '').trim()) p.idInterno = this.proximoCodigoInterno();
      this.persist(); this.renderProjetoSelect(); this.renderTudo();
    });
    if (e.btnAuditoriaCodigos) e.btnAuditoriaCodigos.addEventListener('click', () => this.abrirModalAuditoriaCodigos());
    e.projEstado.addEventListener('change', () => { if (this.projetoAtivo()) this.mudarEstadoProjeto(this.projetoAtivo().id, e.projEstado.value); });
    const bConclusao = document.getElementById('btnProjConclusao');
    if (bConclusao) bConclusao.addEventListener('click', () => { if (this.projetoAtivo()) this.abrirModalConclusao(this.projetoAtivo().id); });
    if (e.projAtivo) e.projAtivo.addEventListener('change', () => { if (!this.projetoAtivo()) return; this.atualizarProjetoAtivo(this.projetoAtivo().id, e.projAtivo.checked); });
    e.projNome.addEventListener('change', () => { if (!this.projetoAtivo()) return; this.projetoAtivo().nome = e.projNome.value; this.persist(); this.renderProjetoSelect(); this.renderTabelaProjetos(); });
    e.projCliente.addEventListener('change', () => { if (!this.projetoAtivo()) return; this.projetoAtivo().cliente = e.projCliente.value; this.persist(); this.renderTabelaProjetos(); });
    e.projDescricao.addEventListener('change', () => { if (!this.projetoAtivo()) return; this.projetoAtivo().descricao = e.projDescricao.value; this.persist(); });
    e.projInicio.addEventListener('change', () => { if (!this.projetoAtivo() || !this.anoDataPlausivel(e.projInicio.value)) return; this.projetoAtivo().dataInicio = e.projInicio.value; this.persist(); this.renderGanttAtual(); this.renderTabelaProjetos(); });
    e.projFim.addEventListener('change', () => { if (!this.projetoAtivo() || !this.anoDataPlausivel(e.projFim.value)) return; this.projetoAtivo().dataFim = e.projFim.value; this.persist(); this.renderGanttAtual(); this.renderTabelaProjetos(); });
    e.projHorasVendidas.addEventListener('change', () => { if (!this.projetoAtivo()) return; this.projetoAtivo().horasVendidas = parseFloat(e.projHorasVendidas.value) || 0; this.persist(); this.renderInfoProjeto(); this.renderTabelaProjetos(); });
    e.projValorVendido.addEventListener('change', () => { if (!this.projetoAtivo()) return; this.projetoAtivo().valorVendido = parseFloat(e.projValorVendido.value) || 0; this.persist(); this.renderInfoProjeto(); this.renderTabelaProjetos(); });
    e.btnProjGestores.addEventListener('click', () => { if (this.projetoAtivo() && this.souAdmin()) this.abrirModalGestoresProjeto(this.projetoAtivo().id); });
    if (e.projEquipaId) e.projEquipaId.addEventListener('change', () => { if (!this.projetoAtivo() || !this.souAdmin()) return; this.projetoAtivo().equipaId = e.projEquipaId.value || null; this.persist(); this.renderTudo(); });
    const inpProposta = document.getElementById('projPropostaLink');
    if (inpProposta) inpProposta.addEventListener('change', () => {
      const p = this.projetoAtivo();
      if (!p || !this.possoEditarProjeto(p.id)) return;
      p.propostaLink = inpProposta.value.trim();
      p._propostaLinkAlterada = true; // só assim o link segue na gravação (ver Sync): não se sobrepõe ao que o CRM escreveu na base de dados
      this.persist(); this.renderInfoProjeto();
    });
    this.ligarTopicosProjeto();

    document.getElementById('btnAddTarefa').addEventListener('click', () => this.adicionarTarefa(false));
    document.getElementById('btnAddSubtarefa').addEventListener('click', () => this.adicionarTarefa(true));
    document.getElementById('btnAddRecorrente').addEventListener('click', () => this.abrirModalTarefaRecorrente());
    document.getElementById('btnSugerirGantt').addEventListener('click', () => SugestaoGantt.abrir());
    document.getElementById('btnSubir').addEventListener('click', () => this.moverOrdemSelecionada(-1));
    document.getElementById('btnDescer').addEventListener('click', () => this.moverOrdemSelecionada(1));
    document.getElementById('btnOrdenarData').addEventListener('click', () => this.ordenarTarefasPorData());
    document.getElementById('btnIndent').addEventListener('click', () => this.indentarSelecionada());
    document.getElementById('btnOutdent').addEventListener('click', () => this.promoverSelecionada());
    document.getElementById('btnAssociarLote').addEventListener('click', () => this.abrirModalAssociarRecursoLote());
    document.getElementById('btnFormatarTarefa').addEventListener('click', () => {
      if (!this.selecionadaId) { this.toast('Seleciona primeiro uma tarefa.'); return; }
      this.abrirModalFormatoTarefa(this.selecionadaId);
    });
    document.getElementById('btnComentarios').addEventListener('click', () => {
      if (!this.selecionadaId) { this.toast('Seleciona primeiro uma tarefa.'); return; }
      this.abrirComentarios(this.selecionadaId);
    });
    document.getElementById('btnDelTarefa').addEventListener('click', () => this.eliminarTarefaSelecionada());
    e.btnToggleSidebar.addEventListener('click', () => this.alternarSidebar());

    if (e.chkMostrarMapa) e.chkMostrarMapa.addEventListener('change', () => {
      this.ganttVisivel = e.chkMostrarMapa.checked;
      this.gravarPrefUI('ganttVisivel', this.ganttVisivel);
      this.aplicarMapaVisivel();
      this.renderGanttAtual();
    });

    e.selZoom.addEventListener('input', () => {
      this.zoom = parseInt(e.selZoom.value, 10);
      this.els.zoomLabel.textContent = this.rotuloZoom(this.zoom);
      this.renderGanttAtual();
      this.gravarPrefUI('zoomGantt', this.zoom);
    });

    document.getElementById('btnAddRecursoTab').addEventListener('click', () => this.adicionarRecurso());
    document.getElementById('btnAddDepartamento').addEventListener('click', () => this.adicionarDepartamento());
    document.getElementById('btnAddEquipa').addEventListener('click', () => this.adicionarEquipa());
    document.getElementById('btnAddFeriado').addEventListener('click', () => this.adicionarFeriado());
    document.getElementById('btnAddAusencia').addEventListener('click', () => this.adicionarAusencia());
    if (e.btnModoAusLista) e.btnModoAusLista.addEventListener('click', () => this.alternarModoAusencias('lista'));
    if (e.btnModoAusEquipa) e.btnModoAusEquipa.addEventListener('click', () => this.alternarModoAusencias('equipa'));
    if (e.btnModoAusCalendario) e.btnModoAusCalendario.addEventListener('click', () => this.alternarModoAusencias('calendario'));
    const btnEquipaAusAnt = document.getElementById('btnEquipaAusMesAnt');
    if (btnEquipaAusAnt) btnEquipaAusAnt.addEventListener('click', () => this.navegarMesEquipaAusencias(-1));
    const btnEquipaAusHoje = document.getElementById('btnEquipaAusHoje');
    if (btnEquipaAusHoje) btnEquipaAusHoje.addEventListener('click', () => this.irParaHojeEquipaAusencias());
    const btnEquipaAusSeg = document.getElementById('btnEquipaAusMesSeg');
    if (btnEquipaAusSeg) btnEquipaAusSeg.addEventListener('click', () => this.navegarMesEquipaAusencias(1));
    if (e.selPessoaCalFerias) e.selPessoaCalFerias.addEventListener('change', () => this.selecionarPessoaCalFerias(e.selPessoaCalFerias.value));
    if (e.fCalAusDept) e.fCalAusDept.addEventListener('change', () => this.mudarFiltroCalAus());
    if (e.fCalAusEquipa) e.fCalAusEquipa.addEventListener('change', () => this.mudarFiltroCalAus());
    const calAusTipos = document.getElementById('calAusTipos');
    if (calAusTipos) calAusTipos.addEventListener('click', (ev) => { const b = ev.target.closest('[data-cal-aus-tipo]'); if (b) this.escolherTipoCalAus(b.dataset.calAusTipo); });
    const btnAnoFeriasAnt = document.getElementById('btnAnoFeriasAnterior');
    if (btnAnoFeriasAnt) btnAnoFeriasAnt.addEventListener('click', () => this.navegarAnoFerias(-1));
    const btnAnoFeriasSeg = document.getElementById('btnAnoFeriasSeguinte');
    if (btnAnoFeriasSeg) btnAnoFeriasSeg.addEventListener('click', () => this.navegarAnoFerias(1));
    if (e.btnSubmeterFerias) e.btnSubmeterFerias.addEventListener('click', () => this.submeterCalendarioFerias());
    if (e.btnSubmeterDecisoesFerias) e.btnSubmeterDecisoesFerias.addEventListener('click', () => this.submeterDecisoesFerias());
    e.selHorizonteCap.addEventListener('change', () => this.renderCapacidade());
    e.btnEquipasCap.addEventListener('click', (ev) => { ev.stopPropagation(); e.painelEquipasCap.hidden = !e.painelEquipasCap.hidden; });
    e.painelEquipasCap.addEventListener('click', (ev) => ev.stopPropagation());
    document.addEventListener('click', () => { e.painelEquipasCap.hidden = true; });
    e.painelEquipasCap.addEventListener('change', (ev) => {
      const cb = ev.target.closest('input[data-eq]');
      if (!cb) return;
      if (cb.dataset.eq === '') this.filtroEquipasCap.clear();
      else if (cb.checked) this.filtroEquipasCap.add(cb.dataset.eq);
      else this.filtroEquipasCap.delete(cb.dataset.eq);
      this.renderFiltroEquipaCap();
      this.renderCapacidade();
    });
    e.selTipoCap.addEventListener('change', () => this.renderCapacidade());
    e.selVistaCap.addEventListener('change', () => this.renderCapacidade());
    e.btnCapExportar.addEventListener('click', () => this.exportarCapacidadeExcel());
    e.selMesInicioCap.addEventListener('change', () => this.renderCapacidade());
    e.selAnoCap.addEventListener('change', () => this.renderCapacidade());
    document.getElementById('btnCapAnoAnt').addEventListener('click', () => this.navegarAnoCap(-1));
    document.getElementById('btnCapAnoSeg').addEventListener('click', () => this.navegarAnoCap(1));
    document.getElementById('btnCapAnoHoje').addEventListener('click', () => { e.selAnoCap.value = ''; this.renderCapacidade(); });
    document.getElementById('btnCapMesAnt').addEventListener('click', () => this.navegarMesCap(-1));
    document.getElementById('btnCapMesSeg').addEventListener('click', () => this.navegarMesCap(1));
    document.getElementById('btnCapHoje').addEventListener('click', () => { e.selMesInicioCap.value = ''; this.renderCapacidade(); });

    document.querySelectorAll('.link-tab').forEach(a => a.addEventListener('click', (ev) => { ev.preventDefault(); this.verFaturacaoDoProjeto(); }));
    e.regPessoa.addEventListener('change', () => this.renderProjetosRegisto());
    e.regProjeto.addEventListener('change', () => this.renderTarefasRegisto());
    e.regTipo.addEventListener('change', () => this.aplicarTipoRegisto());
    [e.regHoraInicio, e.regHoraFim].forEach(inp => { if (inp) inp.addEventListener('input', () => this.sincronizarIntervaloUI(e.regHoraInicio, e.regHoraFim, e.regHoras, e.regIntervaloHint)); });
    if (e.regTarefa) e.regTarefa.addEventListener('change', () => this.aplicarModoLoteRegisto());
    if (e.regModoLote) e.regModoLote.addEventListener('change', () => this.aplicarModoLoteRegisto());
    e.formRegisto.addEventListener('submit', (ev) => { ev.preventDefault(); this.submeterFormRegisto(); });
    [e.fRegPessoa, e.fRegProjeto, e.fRegLigacao, e.fRegDe, e.fRegAte].filter(Boolean).forEach(el => el.addEventListener('change', () => this.aplicarFiltrosRegisto()));
    e.fRegTexto.addEventListener('input', () => this.aplicarFiltrosRegisto());
    document.getElementById('btnLimparFiltrosRegisto').addEventListener('click', () => {
      e.fRegPessoa.value = ''; e.fRegProjeto.value = ''; e.fRegDe.value = ''; e.fRegAte.value = ''; e.fRegTexto.value = ''; if (e.fRegLigacao) e.fRegLigacao.value = '';
      this.aplicarFiltrosRegisto();
    });
    document.getElementById('btnExportRegistosCsv').addEventListener('click', () => this.exportarRegistosCsv());

    if (e.fCalEquipa) e.fCalEquipa.addEventListener('change', () => this.aplicarFiltrosCalendarioRegisto());
    if (e.fCalPessoa) e.fCalPessoa.addEventListener('change', () => this.aplicarFiltrosCalendarioRegisto());
    if (e.fCalProjeto) e.fCalProjeto.addEventListener('change', () => this.aplicarFiltrosCalendarioRegisto());
    if (e.btnCalMesAnt) e.btnCalMesAnt.addEventListener('click', () => this.navegarMesCalendario(-1));
    if (e.btnCalMesSeg) e.btnCalMesSeg.addEventListener('click', () => this.navegarMesCalendario(1));
    if (e.btnCalHoje) e.btnCalHoje.addEventListener('click', () => this.irParaHojeCalendario());

    if (e.btnModoDiaPessoal) e.btnModoDiaPessoal.addEventListener('click', () => this.alternarModoRegistoDia('pessoal'));
    if (e.btnModoDiaEquipa) e.btnModoDiaEquipa.addEventListener('click', () => this.alternarModoRegistoDia('equipa'));

    if (e.fDiaEquipa) e.fDiaEquipa.addEventListener('change', () => {
      this.filtroEquipaDia = e.fDiaEquipa.value;
      this.diaRegistoPessoa = ''; // mudar de equipa limpa a pessoa, mesmo espírito de reagirMudancaFiltroOrg
      this.renderRegistoDia();
    });
    if (e.diaPessoa) e.diaPessoa.addEventListener('change', () => { this.diaRegistoPessoa = e.diaPessoa.value; this.renderRegistoDia(); });
    const btnDiaAnt = document.getElementById('btnDiaAnt');
    const btnDiaSeg = document.getElementById('btnDiaSeg');
    const btnDiaHoje = document.getElementById('btnDiaHoje');
    if (btnDiaAnt) btnDiaAnt.addEventListener('click', () => this.navegarMesRegistoDia(-1));
    if (btnDiaSeg) btnDiaSeg.addEventListener('click', () => this.navegarMesRegistoDia(1));
    if (btnDiaHoje) btnDiaHoje.addEventListener('click', () => this.irParaHojeDiaRegisto());
    const btnDiaOrcprev = document.getElementById('btnDiaOrcprev');
    if (btnDiaOrcprev) btnDiaOrcprev.addEventListener('click', () => this.abrirModalOrcprev());
    const btnAddTipoTrabalho = document.getElementById('btnAddTipoTrabalho');
    if (btnAddTipoTrabalho) btnAddTipoTrabalho.addEventListener('click', () => this.adicionarTipoTrabalho());
    [['orcFiltroTexto', 'input', 'texto', e => e.target.value.toLowerCase().trim()], ['orcSoPorDefinir', 'change', 'soPorDefinir', e => e.target.checked],
      ['orcMostrarSuspensos', 'change', 'suspensos', e => e.target.checked]].forEach(([id, evento, campo, valor]) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(evento, ev => { this.filtroOrcprev[campo] = valor(ev); this.renderQuadroOrcprev(); });
    });

    document.getElementById('btnAddFatura').addEventListener('click', () => this.adicionarFatura());
    [e.fFatProjeto, e.fFatDe, e.fFatAte].forEach(el => el.addEventListener('change', () => this.aplicarFiltrosFaturacao()));
    e.fFatNumRegisto.addEventListener('input', () => this.aplicarFiltrosFaturacao());
    document.getElementById('btnLimparFiltrosFaturacao').addEventListener('click', () => {
      e.fFatProjeto.value = ''; e.fFatDe.value = ''; e.fFatAte.value = ''; e.fFatNumRegisto.value = '';
      this.aplicarFiltrosFaturacao();
    });
    document.getElementById('btnExportFaturasCsv').addEventListener('click', () => this.exportarFaturasCsv());
    document.getElementById('btnRelatorioHoras').addEventListener('click', () => this.abrirRelatorioHoras());
    document.getElementById('linkRelatorioHorasProjeto').addEventListener('click', (ev) => { ev.preventDefault(); this.abrirModalRelatorioHorasProjeto(); });
    // Repõe a vista normal depois de imprimir (ou de cancelar a impressão) — "afterprint" dispara
    // em ambos os casos, ao contrário de só ouvir o clique num botão "Imprimir" que nem existe
    // (é o próprio diálogo do browser a fechar-se).
    window.addEventListener('afterprint', () => document.body.classList.remove('imprimindo-relatorio'));
    if (e.formReservaViatura) e.formReservaViatura.addEventListener('submit', (ev) => { ev.preventDefault(); this.submeterFormReservaViatura(); });
    const bCancelarAlteracao = document.getElementById('btnCancelarAlteracaoReserva');
    if (bCancelarAlteracao) bCancelarAlteracao.addEventListener('click', () => this.cancelarAlteracaoReserva());
    ReservaClientes.ligar();
    ReservaPessoas.ligar();
    Interesses.ligar();
    Calls.ligar();
    this.ligarHistoricoReservas();
    if (e.reservaProjeto) e.reservaProjeto.addEventListener('change', () => this.preencherAutomaticosReserva());
    if (e.reservaTipoAssociacao) e.reservaTipoAssociacao.addEventListener('change', () => { this.renderFormReservaViatura(); this.preencherAutomaticosReserva(); });
    if (e.btnGuardarDefinicoes) e.btnGuardarDefinicoes.addEventListener('click', () => this.guardarDefinicoes());
    if (e.btnGuardarOcupacao) e.btnGuardarOcupacao.addEventListener('click', () => this.guardarLimiaresOcupacao());
    if (e.btnAlocSemHoras) e.btnAlocSemHoras.addEventListener('click', () => this.abrirModalAlocacoesSemHoras());
    if (e.anKpis) {
      [e.anPeriodo, e.anDe, e.anAte, e.anAgrupar, e.anGran, e.anDept, e.anEquipa, e.anPessoa, e.anTipo, e.anCliente, e.anOportunidade, e.anProjeto]
        .forEach(el => el.addEventListener('change', () => this.aplicarFiltrosAnalise(el)));
      e.btnAnaliseLimpar.addEventListener('click', () => this.limparFiltrosAnalise());
      e.btnAnaliseExportar.addEventListener('click', () => this.abrirModalExportarRegistos());
      const aoEscolherBarra = (ev) => {
        const linha = ev.target.closest('[data-an-chave]');
        if (linha && (ev.type === 'click' || ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); this.filtrarPelaBarra(linha.dataset.anChave); }
      };
      if (e.btnAnaliseGraficos) {
        e.btnAnaliseGraficos.addEventListener('click', (ev) => { ev.stopPropagation(); this.alternarPainelGraficosAnalise(); });
        e.painelAnaliseGraficos.addEventListener('click', (ev) => ev.stopPropagation());
        document.addEventListener('click', () => e.painelAnaliseGraficos.classList.remove('aberto'));
      }
      [e.anTipoDonut, e.anPessoasPV, e.anClientes, e.anOportunidades].forEach(el => { el.addEventListener('click', ev => this.filtrarPainelExtra(ev)); el.addEventListener('keydown', ev => this.filtrarPainelExtra(ev)); });
      e.anRegistos.addEventListener('toggle', () => { if (e.anRegistos.open) delete e.anRegistos.dataset.fechadoPeloUtilizador; else e.anRegistos.dataset.fechadoPeloUtilizador = '1'; });
      e.anMigalhas.addEventListener('click', ev => { const b = ev.target.closest('[data-an-limpar]'); if (b) this.tirarFiltroAnalise(b.dataset.anLimpar); });
      e.anBarras.addEventListener('click', aoEscolherBarra);
      e.anBarras.addEventListener('keydown', aoEscolherBarra);
    }
    if (e.finKpis) {
      [e.finPeriodo, e.finDe, e.finAte, e.finAgrupar, e.finDept, e.finEquipa, e.finProjeto]
        .forEach(el => el.addEventListener('change', () => this.aplicarFiltrosFinanceiro(el)));
      const btnFinLimpar = document.getElementById('btnFinanceiroLimpar');
      if (btnFinLimpar) btnFinLimpar.addEventListener('click', () => this.limparFiltrosFinanceiro());
    }
    if (e.chkMoverDependentes) {
      e.chkMoverDependentes.checked = this.moverDependentes;
      e.chkMoverDependentes.addEventListener('change', () => {
        this.moverDependentes = e.chkMoverDependentes.checked;
        this.gravarPrefUI('moverDependentes', this.moverDependentes);
      });
    }
    if (e.btnExportarBackup) e.btnExportarBackup.addEventListener('click', () => this.exportarBackup());
    [e.fAlocDept, e.fAlocEquipa].forEach(el => { if (el) el.addEventListener('change', () => this.aplicarFiltrosAlocacoes()); });
    if (e.fAlocPessoa) e.fAlocPessoa.addEventListener('change', () => this.aplicarFiltrosAlocacoes());
    [e.fAusDept, e.fAusEquipa].forEach(el => { if (el) el.addEventListener('change', () => this.aplicarFiltrosAusencias()); });
    if (e.fAusPessoa) e.fAusPessoa.addEventListener('change', () => this.aplicarFiltrosAusencias());
    if (e.fAlocProjeto) e.fAlocProjeto.addEventListener('change', () => this.aplicarFiltrosAlocacoes());
    if (e.fAlocCliente) e.fAlocCliente.addEventListener('change', () => this.aplicarFiltrosAlocacoes());
    if (e.btnAlocMesAnt) e.btnAlocMesAnt.addEventListener('click', () => this.navegarMesAlocacoes(-1));
    if (e.btnAlocMesSeg) e.btnAlocMesSeg.addEventListener('click', () => this.navegarMesAlocacoes(1));
    if (e.btnAlocHoje) e.btnAlocHoje.addEventListener('click', () => this.irParaHojeAlocacoes());
    [e.fProjGestor, e.fProjCliente, e.fProjEstado, e.fProjEstadoOrc, e.fProjTipoRef].filter(Boolean).forEach(el => el.addEventListener('change', () => this.aplicarFiltrosProjetos()));
    document.getElementById('btnLimparFiltrosProjetos').addEventListener('click', () => {
      e.fProjGestor.value = ''; e.fProjCliente.value = ''; e.fProjEstado.value = ''; e.fProjEstadoOrc.value = '';
      if (e.fProjTipoRef) e.fProjTipoRef.value = '';
      this.aplicarFiltrosProjetos();
    });
    e.btnColunasProjetos.addEventListener('click', (ev) => { ev.stopPropagation(); this.alternarPainelColunasProjetos(); });
    e.painelColunasProjetos.addEventListener('click', (ev) => ev.stopPropagation()); // não fecha ao marcar várias colunas seguidas
    document.addEventListener('click', () => this.els.painelColunasProjetos.classList.remove('aberto'));
    this.ligarArrastarCartoesDashboard();
    const btnPersonalizarDashboard = document.getElementById('btnPersonalizarDashboard');
    if (btnPersonalizarDashboard) btnPersonalizarDashboard.addEventListener('click', (ev) => { ev.stopPropagation(); this.alternarPainelPersonalizarDashboard(); });
    if (e.painelPersonalizarDashboard) {
      e.painelPersonalizarDashboard.addEventListener('click', (ev) => ev.stopPropagation());
      document.addEventListener('click', () => e.painelPersonalizarDashboard.classList.remove('aberto'));
    }
    [e.nsFiltroSessao, e.nsFiltroResponsavel, e.nsFiltroCriadoDe, e.nsFiltroCriadoAte].forEach(el => el.addEventListener('change', () => this.aplicarFiltrosNextStepsSimples()));
    document.getElementById('btnLimparFiltrosNextSteps').addEventListener('click', () => this.limparFiltrosNextSteps());
    // Três dropdowns de checkboxes (Gestor/Projeto/Estado) lado a lado — abrir um fecha sempre os
    // outros dois, mesmo espírito do painel único de antes, só generalizado a três.
    const painelFiltrosNS = [e.painelFiltroGestoresNS, e.painelFiltroProjetosNS, e.painelFiltroEstadosNS];
    const ligarDropdownFiltroNS = (btn, painel) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const aberto = painel.classList.contains('aberto');
        painelFiltrosNS.forEach(p => p.classList.remove('aberto'));
        painel.classList.toggle('aberto', !aberto);
      });
      painel.addEventListener('click', (ev) => ev.stopPropagation());
    };
    ligarDropdownFiltroNS(e.btnFiltroGestoresNS, e.painelFiltroGestoresNS);
    ligarDropdownFiltroNS(e.btnFiltroProjetosNS, e.painelFiltroProjetosNS);
    ligarDropdownFiltroNS(e.btnFiltroEstadosNS, e.painelFiltroEstadosNS);
    document.addEventListener('click', () => painelFiltrosNS.forEach(p => p.classList.remove('aberto')));
    document.querySelector('#tabelaFaturas thead').addEventListener('click', (ev) => {
      const th = ev.target.closest('th[data-sort]');
      if (!th) return;
      const campo = th.dataset.sort;
      if (this.ordenacaoFaturas.campo === campo) {
        this.ordenacaoFaturas.dir = this.ordenacaoFaturas.dir === 'asc' ? 'desc' : 'asc';
      } else {
        this.ordenacaoFaturas = { campo, dir: 'asc' };
      }
      this.renderTabelaFaturas();
    });
    document.querySelector('#tabelaRegistos thead').addEventListener('click', (ev) => {
      const th = ev.target.closest('th[data-sort]');
      if (!th) return;
      const campo = th.dataset.sort;
      if (this.ordenacaoRegistos.campo === campo) {
        this.ordenacaoRegistos.dir = this.ordenacaoRegistos.dir === 'asc' ? 'desc' : 'asc';
      } else {
        this.ordenacaoRegistos = { campo, dir: campo === 'data' ? 'desc' : 'asc' };
      }
      this.paginaRegistos = 1;
      this.renderTabelaRegistos();
    });

    document.getElementById('modalFechar').addEventListener('click', () => this.pedirFecharModal());
    this.ligarArrastarModal();
    // isTrusted: só conta o que a pessoa escreve/escolhe, não o que o código preenche.
    ['input', 'change'].forEach(tipo => e.modalCorpo.addEventListener(tipo, (ev) => { if (ev.isTrusted) this._modalSujo = true; }));
    this.ligarBarrasDeGravacao();
    document.getElementById('btnMinhaConta').addEventListener('click', () => this.abrirModalMinhaConta());
    this.els.btnAlternarTema.addEventListener('click', () => this.alternarTema());
    if (this.els.btnNotificacoes) this.els.btnNotificacoes.addEventListener('click', (ev) => { ev.stopPropagation(); this.alternarPainelNotificacoes(); });
    if (e.notifDropdown) {
      e.notifDropdown.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const el = ev.target.closest('[data-notif-cartao]');
        if (!el) return;
        e.notifDropdown.classList.remove('aberto');
        this.irParaCartaoDashboard(el.dataset.notifCartao);
      });
      document.addEventListener('click', () => e.notifDropdown.classList.remove('aberto'));
    }
    document.getElementById('btnExportCsv').addEventListener('click', () => this.exportarCsv());
    document.getElementById('btnExportImagem').addEventListener('click', () => this.exportarImagem());
    document.getElementById('btnExportPdf').addEventListener('click', () => this.exportarPdf());
    const btnAtualizar = document.getElementById('btnAtualizarDados');
    if (btnAtualizar) btnAtualizar.addEventListener('click', () => this.atualizarDaNuvem());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.atualizarDaNuvem({ silencioso: true });
    });
    document.getElementById('btnAddPontoSituacao').addEventListener('click', () => this.criarPontoSituacao());
    document.getElementById('btnAddProximoPasso').addEventListener('click', () => this.abrirModalNovoProximoPasso());
    e.acompGestor.addEventListener('change', () => this.selecionarGestorAcompanhamento(e.acompGestor.value));
    e.acompProjeto.addEventListener('change', () => this.selecionarProjetoAcompanhamento(e.acompProjeto.value));
    e.acompReuniaoData.addEventListener('change', () => this.atualizarReuniaoAtiva('data', e.acompReuniaoData.value));
    e.acompReuniaoFeedback.addEventListener('change', () => this.atualizarReuniaoAtiva('feedback', e.acompReuniaoFeedback.value));

    let sincronizando = false;
    e.painelTabela.addEventListener('scroll', () => {
      if (sincronizando) return;
      sincronizando = true;
      e.painelGantt.scrollTop = e.painelTabela.scrollTop;
      sincronizando = false;
    });
    e.painelGantt.addEventListener('scroll', () => {
      if (sincronizando) return;
      sincronizando = true;
      e.painelTabela.scrollTop = e.painelGantt.scrollTop;
      sincronizando = false;
    });

    e.selZoomPortGantt.addEventListener('input', () => {
      this.els.zoomLabelPortGantt.textContent = this.rotuloZoom(parseInt(e.selZoomPortGantt.value, 10));
      this.renderPortfolioGantt();
      this.gravarPrefUI('zoomPortGantt', parseInt(e.selZoomPortGantt.value, 10));
    });
    let sincronizandoPort = false;
    e.painelTabelaPortGantt.addEventListener('scroll', () => {
      if (sincronizandoPort) return;
      sincronizandoPort = true;
      e.painelGanttPortfolio.scrollTop = e.painelTabelaPortGantt.scrollTop;
      sincronizandoPort = false;
    });
    e.painelGanttPortfolio.addEventListener('scroll', () => {
      if (sincronizandoPort) return;
      sincronizandoPort = true;
      e.painelTabelaPortGantt.scrollTop = e.painelGanttPortfolio.scrollTop;
      sincronizandoPort = false;
    });

    this.wireResizers();
  },

  // Rótulo amigável para o valor numérico (píxeis por dia) da barra de zoom — usa os mesmos
  // limiares da réguas de cabeçalho do Gantt (ver criarHeaderSVG em gantt.js), para o texto
  // corresponder sempre ao que a régua está de facto a mostrar.
  rotuloZoom(px) {
    if (px >= 26) return 'Dias';
    if (px >= 9) return 'Semanas';
    return 'Meses';
  },
  // Mostra/esconde o mapa de Gantt e arruma a lista de tarefas (largura toda quando o mapa está escondido).
  aplicarMapaVisivel() {
    const painel = document.getElementById('tab-gantt');
    if (painel) painel.classList.toggle('sem-mapa', !this.ganttVisivel);
    if (this.els.chkMostrarMapa) this.els.chkMostrarMapa.checked = this.ganttVisivel;
  },
  wireResizers() {
    const prefs = this.lerPrefsUI();
    this.ganttVisivel = prefs.ganttVisivel === true;
    this.aplicarMapaVisivel();
    if (prefs.sidebarW) this.els.sidebarGantt.style.width = prefs.sidebarW + 'px';
    if (prefs.tabelaW) this.els.painelTabela.style.width = prefs.tabelaW + 'px';
    if (prefs.portGanttW) this.els.painelTabelaPortGantt.style.width = prefs.portGanttW + 'px';
    if (prefs.zoomGantt) this.zoom = prefs.zoomGantt;
    this.els.selZoom.value = this.zoom;
    this.els.zoomLabel.textContent = this.rotuloZoom(this.zoom);
    this.els.selZoomPortGantt.value = prefs.zoomPortGantt || 14;
    this.els.zoomLabelPortGantt.textContent = this.rotuloZoom(parseInt(this.els.selZoomPortGantt.value, 10));

    this.tornarRedimensionavel(this.els.resizerSidebar, this.els.sidebarGantt, 220, 560, (w) => this.gravarPrefUI('sidebarW', w));
    this.tornarRedimensionavel(this.els.resizerTabela, this.els.painelTabela, 320, 900, (w) => this.gravarPrefUI('tabelaW', w));
    this.tornarRedimensionavel(this.els.resizerPortGantt, this.els.painelTabelaPortGantt, 220, 700, (w) => this.gravarPrefUI('portGanttW', w));
    this.aplicarOrdemColunasSalva('tabelaTarefas', 'ordemTarefas');
    this.tornarColunasRedimensionaveis('tabelaTarefas', 'colunasTarefas');
    this.tornarColunasReordenaveis('tabelaTarefas', 'ordemTarefas');
    this.tornarLinhasTarefasArrastaveis();
    if (prefs.sidebarColapsada) this.alternarSidebar(true);

    // Colunas ajustáveis + cabeçalhos ordenáveis nas restantes tabelas de dados da app.
    this.tornarColunasRedimensionaveis('tabelaProjetos', 'colunasProjetos');
    this.ligarOrdenacaoTabela('tabelaProjetos', { campo: 'cliente', dir: 'asc' }, () => this.renderTabelaProjetos());
    this.tornarColunasRedimensionaveis('tabelaPontosSituacao', 'colunasPontosSituacao');
    this.ligarOrdenacaoTabela('tabelaPontosSituacao', { campo: 'data', dir: 'desc' }, () => this.renderAcompanhamento());
    this.tornarColunasRedimensionaveis('tabelaNextStepsGlobal', 'colunasNextStepsGlobal');
    this.ligarOrdenacaoTabela('tabelaNextStepsGlobal', { campo: 'fechado', dir: 'asc' }, () => this.renderNextStepsGlobal());
    this.tornarColunasRedimensionaveis('tabelaRecursosCentral', 'colunasRecursos');
    this.ligarOrdenacaoTabela('tabelaRecursosCentral', { campo: 'nome', dir: 'asc' }, () => this.renderTabelaRecursosCentral());
    this.tornarColunasRedimensionaveis('tabelaEquipas', 'colunasEquipas');
    this.ligarOrdenacaoTabela('tabelaEquipas', { campo: 'nome', dir: 'asc' }, () => this.renderTabelaEquipas());
    this.tornarColunasRedimensionaveis('tabelaFeriados', 'colunasFeriados');
    this.ligarOrdenacaoTabela('tabelaReservasViatura', { campo: 'criado', dir: 'desc' }, () => this.renderTabelaReservasViatura());
    this.ligarOrdenacaoTabela('tabelaFeriados', { campo: 'data', dir: 'asc' }, () => this.renderTabelaFeriados());
    this.tornarColunasRedimensionaveis('tabelaAusencias', 'colunasAusencias');
    // Por omissão ordena por Estado (pendentes primeiro — são as que precisam de ação); clicar
    // noutro cabeçalho ordena por essa coluna normalmente, como em qualquer outra tabela.
    this.ligarOrdenacaoTabela('tabelaAusencias', { campo: 'estado', dir: 'asc' }, () => this.renderTabelaAusencias());
    // Faturação e Registo de Horas já tinham ordenação própria — só ganham colunas ajustáveis.
    this.tornarColunasRedimensionaveis('tabelaRegistos', 'colunasRegistos');
    this.tornarColunasRedimensionaveis('tabelaFaturas', 'colunasFaturas');
  },
  // Fecha/abre a barra lateral da aba Gantt para ganhar largura útil para a tabela/Gantt.
  alternarSidebar(forcarColapsar) {
    const colapsada = forcarColapsar !== undefined ? forcarColapsar : !this.els.sidebarGantt.classList.contains('colapsada');
    this.els.sidebarGantt.classList.toggle('colapsada', colapsada);
    if (this.els.layoutGantt) this.els.layoutGantt.classList.toggle('sidebar-colapsada', colapsada);
    this.els.btnToggleSidebar.textContent = colapsada ? '⟩' : '⟨';
    this.els.btnToggleSidebar.title = colapsada ? 'Abrir painel lateral' : 'Fechar painel lateral';
    if (!colapsada) {
      const prefs = this.lerPrefsUI();
      this.els.sidebarGantt.style.width = (prefs.sidebarW || 320) + 'px';
    }
    this.gravarPrefUI('sidebarColapsada', colapsada);
  },
  // Reordena os <th> guardados em gp_ui_prefs (se houver) antes da primeira renderização — as
  // colunas que a preferência não conhece (ex.: adicionadas numa atualização futura) ficam no
  // fim, pela ordem em que já estão no HTML.
  aplicarOrdemColunasSalva(tabelaId, prefChave) {
    const ordem = this.lerPrefsUI()[prefChave];
    if (!ordem || !ordem.length) return;
    const tabela = document.getElementById(tabelaId);
    if (!tabela) return;
    const linha = tabela.querySelector('thead tr');
    const porChave = {};
    linha.querySelectorAll('th[data-col]').forEach(th => { porChave[th.dataset.col] = th; });
    ordem.forEach(col => { if (porChave[col]) linha.appendChild(porChave[col]); });
  },
  // Arrastar um cabeçalho de coluna (fora do puxador de redimensionar) troca-o de posição em
  // tempo real com a coluna sobre a qual passa o rato; ao largar, guarda a nova ordem e volta a
  // desenhar as linhas — que já respeitam a ordem atual do cabeçalho (ver ordemColunasTarefas).
  tornarColunasReordenaveis(tabelaId, prefChave) {
    const tabela = document.getElementById(tabelaId);
    if (!tabela) return;
    const linha = tabela.querySelector('thead tr');
    let arrastando = null;
    linha.querySelectorAll('th[data-col]').forEach(th => {
      th.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.col-resizer')) return;
        arrastando = th;
        th.classList.add('coluna-a-arrastar');
        e.preventDefault();
      });
    });
    document.addEventListener('pointermove', (e) => {
      if (!arrastando) return;
      const alvo = document.elementFromPoint(e.clientX, e.clientY)?.closest('th[data-col]');
      if (!alvo || alvo === arrastando || alvo.parentElement !== linha) return;
      const rect = alvo.getBoundingClientRect();
      const antes = e.clientX < rect.left + rect.width / 2;
      linha.insertBefore(arrastando, antes ? alvo : alvo.nextSibling);
    });
    document.addEventListener('pointerup', () => {
      if (!arrastando) return;
      arrastando.classList.remove('coluna-a-arrastar');
      arrastando = null;
      const ordem = Array.from(linha.querySelectorAll('th[data-col]')).map(th => th.dataset.col);
      this.gravarPrefUI(prefChave, ordem);
      this.renderTabelaTarefas();
    });
  },
  // Torna cada coluna de uma tabela redimensionável a partir de um pequeno puxador na borda
  // direita do cabeçalho — a largura de cada coluna fica guardada em gp_ui_prefs (por nome de
  // coluna, via data-col em cada <th>) e é reaplicada da próxima vez que a app abre.
  tornarColunasRedimensionaveis(tabelaId, prefChave) {
    const tabela = document.getElementById(tabelaId);
    if (!tabela) return;
    const larguras = this.lerPrefsUI()[prefChave] || {};
    // "table-layout:fixed" só entra depois de existir pelo menos uma largura guardada — antes
    // disso a tabela mantém-se com o dimensionamento automático de sempre, por conteúdo (ver CSS).
    if (Object.keys(larguras).length) tabela.classList.add('colunas-ajustadas');
    // Em "table-layout:fixed" uma coluna sem largura fica só com o que sobrar — que pode ser nada, e desaparecia (ex.: "Tarefa" nos
    // Next Steps). Dá-se à tabela uma largura mínima que reserva espaço para todas; se não couber, desliza para o lado.
    const garantirEspaco = () => {
      if (!tabela.classList.contains('tabela-crud') || !tabela.classList.contains('colunas-ajustadas')) return;
      const soma = Array.from(tabela.querySelectorAll('thead th')).reduce((total, th) =>
        total + (/px$/.test(th.style.width) ? parseFloat(th.style.width) : Number(th.dataset.largura) || (th.dataset.col ? 160 : 110)), 0);
      tabela.style.minWidth = Math.round(soma) + 'px';
    };
    Array.from(tabela.querySelectorAll('thead th[data-col]')).forEach(th => {
      const col = th.dataset.col;
      if (larguras[col]) th.style.width = larguras[col] + 'px';
      const handle = th.querySelector('.col-resizer');
      if (!handle) return;
      let arrastando = false, startX = 0, startW = 0;
      handle.addEventListener('pointerdown', (e) => {
        arrastando = true; startX = e.clientX; startW = th.getBoundingClientRect().width;
        handle.classList.add('ativo');
        e.preventDefault(); e.stopPropagation();
      });
      document.addEventListener('pointermove', (e) => {
        if (!arrastando) return;
        th.style.width = Math.max(40, Math.min(600, startW + (e.clientX - startX))) + 'px';
      });
      document.addEventListener('pointerup', () => {
        if (!arrastando) return;
        arrastando = false;
        handle.classList.remove('ativo');
        tabela.classList.add('colunas-ajustadas');
        const atuais = this.lerPrefsUI()[prefChave] || {};
        atuais[col] = Math.round(th.getBoundingClientRect().width);
        this.gravarPrefUI(prefChave, atuais);
        garantirEspaco();
      });
    });
    garantirEspaco();
  },
  // ---------- Ordenação genérica por cabeçalho (clique num <th data-sort>) ----------
  // Um único mecanismo, reutilizado por várias tabelas — cada uma só precisa de: cabeçalhos com
  // "data-sort", chamar ligarOrdenacaoTabela() uma vez a montar os eventos, e chamar
  // aplicarOrdenacaoTabela() dentro do próprio render para ordenar as linhas antes de as desenhar.
  ordenacoesTabelas: {},
  ligarOrdenacaoTabela(tabelaId, padrao, renderFn) {
    this.ordenacoesTabelas[tabelaId] = padrao;
    const thead = document.querySelector(`#${tabelaId} thead`);
    if (!thead) return;
    thead.addEventListener('click', (ev) => {
      const th = ev.target.closest('th[data-sort]');
      if (!th) return;
      const campo = th.dataset.sort;
      const atual = this.ordenacoesTabelas[tabelaId];
      if (atual.campo === campo) atual.dir = atual.dir === 'asc' ? 'desc' : 'asc';
      else this.ordenacoesTabelas[tabelaId] = { campo, dir: 'asc' };
      renderFn();
    });
  },
  // Devolve "linhas" ordenadas segundo o estado guardado para "tabelaId" (valorFn extrai, de cada
  // linha, o valor comparável para a coluna atual) e atualiza as setas nos cabeçalhos.
  aplicarOrdenacaoTabela(tabelaId, linhas, valorFn) {
    const estado = this.ordenacoesTabelas[tabelaId];
    document.querySelectorAll(`#${tabelaId} thead th[data-sort]`).forEach(th => {
      const ativo = estado && th.dataset.sort === estado.campo;
      th.classList.toggle('ord-asc', !!ativo && estado.dir === 'asc');
      th.classList.toggle('ord-desc', !!ativo && estado.dir === 'desc');
    });
    if (!estado) return linhas;
    const mult = estado.dir === 'desc' ? -1 : 1;
    return linhas.slice().sort((a, b) => {
      const va = valorFn(a, estado.campo), vb = valorFn(b, estado.campo);
      if (va < vb) return -1 * mult;
      if (va > vb) return 1 * mult;
      return 0;
    });
  },
  tornarRedimensionavel(handle, alvo, min, max, aoSoltar) {
    let arrastando = false, startX = 0, startW = 0;
    handle.addEventListener('pointerdown', (e) => {
      arrastando = true; startX = e.clientX; startW = alvo.getBoundingClientRect().width;
      handle.classList.add('ativo');
      e.preventDefault();
    });
    document.addEventListener('pointermove', (e) => {
      if (!arrastando) return;
      const nova = Math.max(min, Math.min(max, startW + (e.clientX - startX)));
      alvo.style.width = nova + 'px';
    });
    document.addEventListener('pointerup', () => {
      if (!arrastando) return;
      arrastando = false;
      handle.classList.remove('ativo');
      aoSoltar(Math.round(alvo.getBoundingClientRect().width));
    });
  },
  // Formata uma lista de datas ISO (já ordenada cronologicamente) como "13/07, 22/07 +3 dia(s)",
  // limitando a `limite` datas visíveis para o texto não crescer sem controlo num período longo.
  formatarDatasConflito(datasISO, limite) {
    limite = limite || 6;
    const visiveis = datasISO.slice(0, limite).map(iso => DateUtil.formatShort(DateUtil.parseISO(iso)));
    const resto = datasISO.length - visiveis.length;
    return escapeHtml(visiveis.join(', ') + (resto > 0 ? ` +${resto} dia(s)` : ''));
  },
  // Mesma ideia, mas para os intervalos de sobre-alocação real (ver Capacidade.intervalosCriticos)
  // — cada um vira "5/09–20/09 (excesso de 12h)" em vez de uma data isolada, porque o problema é
  // sempre de um período inteiro, nunca de um único dia.
  formatarIntervalosConflito(intervalos, limite) {
    limite = limite || 6;
    const visiveis = intervalos.slice(0, limite).map(v => {
      const ini = DateUtil.formatShort(v.inicio), fim = DateUtil.formatShort(v.fim);
      const periodo = +v.inicio === +v.fim ? ini : `${ini}–${fim}`;
      return `${periodo} (excesso de ${v.excesso.toFixed(1)}h)`;
    });
    const resto = intervalos.length - visiveis.length;
    return escapeHtml(visiveis.join(', ') + (resto > 0 ? ` +${resto}` : ''));
  },
  // Bloqueia gestores de password/preenchimento automático (RoboForm, LastPass, etc.) num campo
  // de texto. Estas extensões escrevem o valor diretamente via JavaScript — autocomplete="off",
  // "new-password" e até readonly não as trava, porque só bloqueiam o próprio browser, não uma
  // extensão a mexer no DOM. A diferença fica no evento: uma tecla realmente premida por uma
  // pessoa gera um evento "input" com isTrusted=true; uma extensão a escrever o valor por fora
  // gera um (ou nenhum) evento com isTrusted=false. Guarda o valor a cada foco e repõe-no sempre
  // que aparecer uma alteração não fidedigna.
  // (Proteção por campo — ver instalarGuardaPreenchimentoAutomatico para a proteção global, que
  // cobre TODOS os campos da app, incluindo os criados mais tarde.)
  bloquearPreenchimentoAutomatico(input) {
    let valorAntesDoFoco = input.value;
    input.addEventListener('focus', () => { valorAntesDoFoco = input.value; });
    input.addEventListener('input', (ev) => {
      if (!ev.isTrusted && input.value !== valorAntesDoFoco) input.value = valorAntesDoFoco;
    });
  },
  // ---------- Guarda global contra preenchimento automático ----------
  // Extensões como o RoboForm escrevem nos campos da app por JavaScript e disparam eventos "input"/
  // "change" com isTrusted=false — e os handlers da app gravavam o valor (nome trocado pelo email, horas
  // e notas alteradas…). Aqui, em fase de CAPTURA no document (corre antes de qualquer handler da app),
  // qualquer "input"/"change" não fidedigno num campo da app é cortado (nunca chega a quem grava) e o
  // campo volta ao último valor escrito por uma pessoa. O formulário de login fica de fora de propósito
  // (aí quer-se mesmo o gestor de passwords). Além disso, cada campo recebe os atributos que os gestores
  // de passwords documentam para "ignorar este campo" — ajuda, mas não é a garantia: a garantia é o corte.
  // As ações da própria app nunca disparam eventos nos campos (só alteram .value), por isso nada legítimo
  // é cortado; testes automáticos que usem dispatchEvent têm de contar com isto.
  instalarGuardaPreenchimentoAutomatico() {
    if (this._guardaPreenchimento) return;
    this._guardaPreenchimento = true;
    const SEL = 'input, textarea, select';
    const IGNORADOS = 'input[type=file], input[type=button], input[type=submit], input[type=reset], input[type=hidden], input[type=image]';
    const valores = new WeakMap();
    const eCampoDaApp = (el) => el instanceof Element && el.matches(SEL) && !el.matches(IGNORADOS) && !el.closest('#authGate, [data-permitir-preenchimento]');
    const ler = (el) => (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value;
    const escrever = (el, v) => { if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!v; else el.value = v; };
    const guardar = (el) => { if (eCampoDaApp(el)) valores.set(el, ler(el)); };
    const marcar = (el) => {
      if (!eCampoDaApp(el)) return;
      if (!el.hasAttribute('autocomplete')) el.setAttribute('autocomplete', 'off');
      el.setAttribute('data-lpignore', 'true'); el.setAttribute('data-1p-ignore', 'true');
      el.setAttribute('data-bwignore', 'true'); el.setAttribute('data-form-type', 'other');
      if (!valores.has(el)) guardar(el);
    };
    let avisoEm = 0;
    const cortar = (ev) => {
      const el = ev.target;
      if (ev.isTrusted || !eCampoDaApp(el)) return;
      ev.stopImmediatePropagation();
      const antes = valores.has(el) ? valores.get(el) : ((el.type === 'checkbox' || el.type === 'radio') ? el.defaultChecked : (el.tagName === 'SELECT' ? undefined : el.defaultValue));
      if (antes !== undefined) escrever(el, antes);
      console.warn('Preenchimento automático bloqueado (um gestor de passwords/extensão tentou escrever num campo):', el);
      if (Date.now() - avisoEm > 5000) { avisoEm = Date.now(); this.toast('Um gestor de passwords tentou preencher um campo — foi bloqueado e nada foi alterado.'); }
    };
    // Registar o valor "bom" (escrito por uma pessoa) para poder repô-lo.
    const aprender = (ev) => { if (ev.isTrusted) guardar(ev.target); };
    document.addEventListener('input', cortar, true);
    document.addEventListener('change', cortar, true);
    document.addEventListener('input', aprender, true);
    document.addEventListener('change', aprender, true);
    document.addEventListener('focusin', (ev) => guardar(ev.target), true);
    document.addEventListener('pointerover', (ev) => { if (ev.target instanceof Element && !valores.has(ev.target)) guardar(ev.target); }, true);
    // Campos novos (a app redesenha tabelas e modais a toda a hora): marcá-los e fotografar o valor inicial
    // já com o .value definido pelo código da app (por isso logo a seguir).
    const novos = new Set();
    let agendado = false;
    new MutationObserver((muts) => {
      muts.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) novos.add(n); }));
      if (agendado || !novos.size) return;
      agendado = true;
      setTimeout(() => {
        agendado = false;
        novos.forEach(n => { if (n.isConnected) { if (n.matches && n.matches(SEL)) marcar(n); n.querySelectorAll && n.querySelectorAll(SEL).forEach(marcar); } });
        novos.clear();
      }, 30);
    }).observe(document.body, { childList: true, subtree: true });
    document.querySelectorAll(SEL).forEach(marcar);
  },
  lerPrefsUI() {
    try { return JSON.parse(localStorage.getItem('gp_ui_prefs')) || {}; } catch (e) { return {}; }
  },
  gravarPrefUI(chave, valor) {
    const prefs = this.lerPrefsUI();
    prefs[chave] = valor;
    localStorage.setItem('gp_ui_prefs', JSON.stringify(prefs));
  }
};

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

// Registado já na análise do script (não dentro de App.init(), que só corre no DOMContentLoaded) —
// js/auth.js pode disparar "auth-mudou" muito cedo (ao correr onAuthStateChange logo que é
// registado), antes do DOMContentLoaded chegar a acontecer; registar o listener aqui garante que
// nunca perde esse primeiro aviso por uma questão de ordem/tempo entre os dois ficheiros.
document.addEventListener('auth-mudou', (e) => App.aoMudarSessao(e.detail));
document.addEventListener('DOMContentLoaded', () => App.init());
