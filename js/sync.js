// Sincronização entre o estado local (App.state) e o Supabase. Só esta camada fala com o
// Supabase — o resto da app (app.js) chama só Sync.carregarDeSupabase() / Sync.sincronizarComSupabase(...)
// sem saber nada sobre nomes de tabelas, colunas snake_case, ou a forma normalizada dos dados.
const Sync = {
  // ---------- Escrita: comparação antes/depois ----------
  // Recebe os dois snapshots que o próprio App já mantém (o estado anterior e o atual, como
  // strings JSON) e escreve só o que mudou. Chamado sempre em "fire-and-forget" — nunca bloqueia
  // a interface à espera da rede.
  async sincronizarComSupabase(anteriorStr, atualStr) {
    const antes = anteriorStr ? JSON.parse(anteriorStr) : App.estadoVazio();
    const depois = JSON.parse(atualStr);

    // Equipas antes de recursos, recursos antes do resto — "recursos.equipa_id" e
    // "ausencias.recurso_id"/"tarefa_recursos.recurso_id" dependem de já existirem. "tipos_trabalho"
    // antes de "registos" pela mesma razão (registos.tipo_trabalho_id).
    // "team_leader"/"departamento"/"diretor" (texto livre) já não são lidos/escritos pela app —
    // substituídos por "lider_id" e "departamento_id" (ver abaixo); ficam de fora deste payload
    // para nunca apagar o histórico que lá esteja.
    await this.sincronizarListaSimples('equipas', antes.equipas, depois.equipas,
      eq => ({ id: eq.id, nome: eq.nome }));
    await this.sincronizarListaSimples('recursos', antes.recursos, depois.recursos,
      r => ({
        id: r.id, nome: r.nome, email: r.email || '', papel: r.papel, equipa_id: r.equipaId || null,
        preco_custo: r.precoCusto, preco_venda: r.precoVenda, piloto_lembretes: !!r.pilotoLembretes
      }));
    // "departamentos.diretor_id" referencia recursos.id — só pode ser gravado DEPOIS de "recursos"
    // existir, por isso "departamentos" vai só a seguir a "recursos" (nunca antes de "equipas", já
    // que "equipas.departamento_id" depende de "departamentos" existir — ver o segundo passo abaixo).
    await this.sincronizarListaSimples('departamentos', antes.departamentos, depois.departamentos,
      d => ({ id: d.id, nome: d.nome, diretor_id: d.diretorId || null }));
    // "equipas.lider_id"/"departamento_id" referenciam recursos.id/departamentos.id — só podem ser
    // gravados DEPOIS de ambos existirem, mas "equipas" tem de ser sincronizada ANTES de "recursos"
    // (por causa de recursos.equipa_id, acima). Por isso vão sempre num segundo passo — que inclui
    // sempre "nome" também (não só lider_id/departamento_id): sem isto, uma equipa recém-criada,
    // com edições rápidas a seguir (ex.: mudar logo o Team Leader), podia ver este segundo pedido
    // chegar ao Supabase ANTES do primeiro (dois "persist()" concorrentes, sem garantia de ordem na
    // rede) — nesse caso o Postgres tenta um INSERT (a linha ainda não existe) sem "nome" nenhum, e
    // rejeita por violar "not null". Repetir "nome" aqui torna este passo autossuficiente: mesmo que
    // chegue primeiro, já tem tudo para criar a linha sozinho.
    await this.sincronizarListaSimples('equipas', antes.equipas, depois.equipas,
      eq => ({ id: eq.id, nome: eq.nome, lider_id: eq.liderId || null, departamento_id: eq.departamentoId || null }));
    await this.sincronizarListaSimples('tipos_trabalho', antes.tiposTrabalho, depois.tiposTrabalho,
      tt => Object.assign({ id: tt.id, nome: tt.nome, cor: tt.cor || '#64748b', ativo: !!tt.ativo, ordem: tt.ordem || 0, cria_ausencia: !!tt.criaAusencia },
        // "comercial" só existe depois de supabase/registo_comercial.sql — sem a coluna, não se envia.
        this.temComercial ? { comercial: !!tt.comercial } : {},
        // "notas_obrigatorias" só existe depois de supabase/tipos_notas_obrigatorias.sql — sem a coluna, não se envia.
        this.temNotasObrig ? { notas_obrigatorias: !!tt.notasObrigatorias } : {},
        // "orcprev_atividade" só existe depois de supabase/orcprev_integracao.sql — sem a coluna, não se envia.
        this.temOrcprevTipos ? { orcprev_atividade: tt.orcprevAtividade || '' } : {}));

    await Promise.all([
      this.sincronizarListaSimples('feriados', antes.feriados, depois.feriados,
        f => ({ id: f.id, data: f.data, descricao: f.descricao })),
      this.sincronizarListaSimples('ausencias', antes.ausencias, depois.ausencias,
        a => ({
          id: a.id, recurso_id: a.recursoId, data_inicio: a.dataInicio, data_fim: a.dataFim, tipo: a.tipo, notas: a.notas,
          estado: a.estado || 'aprovada', criado_por: a.criadoPor || null,
          decidido_por: a.decididoPor || null, decidido_em: a.decididoEm || null, motivo_rejeicao: a.motivoRejeicao || ''
        })),
      this.sincronizarRegistos(antes.registos, depois.registos),
      this.sincronizarReservasViatura(antes.reservasViatura, depois.reservasViatura),
      // Mesma tabela nova de sempre (ver carregarDeSupabase) — apanhado à parte, não deixa esta
      // mudança de equipa "falhar" (e assustar com um erro) só porque ninguém correu o SQL ainda;
      // o resto do persist() (o próprio recurso, entre outros) grava na mesma.
      this.sincronizarListaSimples('historico_equipas', antes.historicoEquipas, depois.historicoEquipas,
        h => ({ id: h.id, recurso_id: h.recursoId, equipa_id: h.equipaId || null, data_inicio: h.dataInicio || null, data_fim: h.dataFim || null })
      ).catch(err => console.warn('historico_equipas ainda não existe no Supabase — corre supabase/schema.sql.', err)),
      this.sincronizarProjetos(antes.projetos || {}, depois.projetos || {})
    ]);
  },

  // Tabelas pequenas (equipas/recursos/feriados/ausências): se a lista mudou, apaga os IDs que
  // desapareceram e volta a enviar a lista inteira — simples e barato a este tamanho (dezenas de
  // linhas), sem precisar de calcular exatamente qual o campo que mudou em cada uma.
  async sincronizarListaSimples(tabela, listaAntes, listaDepois, paraLinha) {
    listaAntes = listaAntes || [];
    listaDepois = listaDepois || [];
    const idsAntes = new Set(listaAntes.map(x => x.id));
    const idsDepois = new Set(listaDepois.map(x => x.id));
    const removidos = [...idsAntes].filter(id => !idsDepois.has(id));
    if (removidos.length) {
      const { error } = await supabaseClient.from(tabela).delete().in('id', removidos);
      if (error) throw error;
    }
    if (listaDepois.length && JSON.stringify(listaAntes) !== JSON.stringify(listaDepois)) {
      const { error } = await supabaseClient.from(tabela).upsert(listaDepois.map(paraLinha));
      if (error) throw error;
    }
  },

  // Registos podem crescer para centenas/milhares — ao contrário das tabelas acima, nunca reenvia
  // os que já existiam (raramente são editados depois de criados), só insere os novos e apaga os
  // removidos.
  async sincronizarRegistos(listaAntes, listaDepois) {
    listaAntes = listaAntes || [];
    listaDepois = listaDepois || [];
    const idsAntes = new Set(listaAntes.map(x => x.id));
    const idsDepois = new Set(listaDepois.map(x => x.id));
    const removidos = [...idsAntes].filter(id => !idsDepois.has(id));
    if (removidos.length) {
      const { error } = await supabaseClient.from('registos').delete().in('id', removidos);
      if (error) throw error;
    }
    const novos = listaDepois.filter(r => !idsAntes.has(r.id));
    if (novos.length) {
      const linhas = novos.map(r => ({
        id: r.id, data: r.data, pessoa: r.pessoa, projeto_id: r.projetoId || null,
        projeto_id_interno: r.projetoIdInterno, projeto_nome: r.projetoNome, cliente: r.cliente || '', tarefa_nome: r.tarefaNome,
        tarefa_id: r.tarefaId || null, tipo_trabalho_id: r.tipoTrabalhoId || null,
        horas: r.horas, notas: r.notas, origem: r.origem, user_id: r.userId || null, submetido_em: r.submetidoEm,
        ...(this.temComercial ? { crm_conta_id: r.crmContaId || null, crm_oportunidade_id: r.crmOportunidadeId || null, oportunidade_texto: r.oportunidadeTexto || '' } : {}),
        // Intervalo de horas das ausências (supabase/registo_intervalo.sql): sem as colunas, não se envia.
        ...(this.temIntervalo ? { hora_inicio: r.horaInicio || null, hora_fim: r.horaFim || null } : {})
      }));
      const { error } = await supabaseClient.from('registos').insert(linhas);
      if (error) throw error;
    }
  },

  // Insere os novos, apaga os removidos e atualiza SÓ os pedidos alterados (um a um): nunca reenvia os restantes, para
  // não passar por cima do que outra pessoa tenha mudado entretanto.
  async sincronizarReservasViatura(listaAntes, listaDepois) {
    listaAntes = listaAntes || [];
    listaDepois = listaDepois || [];
    const idsAntes = new Set(listaAntes.map(x => x.id));
    const idsDepois = new Set(listaDepois.map(x => x.id));
    const removidos = [...idsAntes].filter(id => !idsDepois.has(id));
    if (removidos.length) {
      const { error } = await supabaseClient.from('reservas_viatura').delete().in('id', removidos);
      if (error) throw error;
    }
    const paraLinha = r => ({
      id: r.id, projeto_id: r.projetoId || null, projeto_nome: r.projetoNome,
      requisitante_id: r.requisitanteId || null, requisitante_nome: r.requisitanteNome,
      area: r.area, chefia: r.chefia || '', gestor: r.gestor || '', justificacao: r.justificacao,
      data_pedido: r.dataPedido, data_inicio: r.dataInicio, hora_inicio: r.horaInicio,
      data_fim: r.dataFim, hora_fim: r.horaFim, nome_ficheiro: r.nomeFicheiro, criado_em: r.criadoEm,
      participantes: r.participantes || []
    });
    const novos = listaDepois.filter(r => !idsAntes.has(r.id));
    if (novos.length) {
      const { error } = await supabaseClient.from('reservas_viatura').insert(novos.map(paraLinha));
      if (error) throw error;
    }
    const antesPorId = new Map(listaAntes.map(r => [r.id, JSON.stringify(paraLinha(r))]));
    const alterados = listaDepois.map(paraLinha).filter(l => antesPorId.has(l.id) && antesPorId.get(l.id) !== JSON.stringify(l));
    for (const { id, ...campos } of alterados) {
      const { data, error } = await supabaseClient.from('reservas_viatura').update(campos).eq('id', id).select('id');
      if (error) throw error;
      if (!data || !data.length) throw new Error('o pedido de viatura que alteraste já não existe na base de dados.');
    }
  },

  // Um projeto de cada vez, e só os que realmente mudaram (normalmente é só o projeto ativo) —
  // compara o bloco inteiro (projeto + tarefas + faturas, tudo o que já vem embutido no objeto
  // local) antes/depois; se for byte a byte igual, nem toca na rede.
  async sincronizarProjetos(antesMap, depoisMap) {
    const idsAntes = new Set(Object.keys(antesMap));
    const idsDepois = new Set(Object.keys(depoisMap));
    const removidos = [...idsAntes].filter(id => !idsDepois.has(id));
    if (removidos.length) {
      const { error } = await supabaseClient.from('projetos').delete().in('id', removidos);
      if (error) throw error; // a cascata trata de tarefas/faturas/tarefa_recursos desse projeto
    }
    const alterados = Object.keys(depoisMap).filter(id => JSON.stringify(antesMap[id]) !== JSON.stringify(depoisMap[id]));
    // Uma fatura movida de um projeto para outro (Faturação) mexe nos dois, e cada projeto grava-se à parte: grava-se primeiro o que
    // ganhou faturas e só depois o que as perdeu. Se a rede falhar entre os dois, a fatura fica repetida (fácil de ver e apagar)
    // em vez de desaparecer. A ordem entre os outros projetos mantém-se (a ordenação é estável).
    const ganhouFaturas = id => {
      const antes = new Set(((antesMap[id] && antesMap[id].faturas) || []).map(f => f.id));
      return ((depoisMap[id] && depoisMap[id].faturas) || []).some(f => !antes.has(f.id));
    };
    alterados.sort((a, b) => Number(ganhouFaturas(b)) - Number(ganhouFaturas(a)));
    for (const id of alterados) {
      await this.sincronizarUmProjeto(depoisMap[id]);
    }
  },

  // Grava um projeto inteiro: a linha do próprio projeto aqui (upsert simples, uma linha, já
  // atómico sozinho); tarefas/associações/faturas/pontos de situação/next steps dentro da função
  // gravar_filhos_projeto (ver supabase/schema.sql), numa única transação — ver o comentário
  // grande aí para o histórico de porque isto deixou de ser feito com pedidos separados.
  async sincronizarUmProjeto(projeto) {
    const linhaProjeto = {
      id: projeto.id, id_interno: projeto.idInterno, nome: projeto.nome, cliente: projeto.cliente,
      descricao: projeto.descricao, data_inicio: projeto.dataInicio || null, data_fim: projeto.dataFim || null,
      horas_vendidas: projeto.horasVendidas, valor_vendido: projeto.valorVendido, estado: projeto.estado,
      gestor_id: projeto.gestorId || null, equipa_id: projeto.equipaId || null, ativo: projeto.ativo !== false, atualizado_em: new Date().toISOString()
    };
    // Só se envia se a coluna já existir na base de dados (detetado ao carregar — ver
    // carregarDeSupabase); sem isto, publicar esta versão antes de correr o SQL impedia gravar
    // QUALQUER projeto ("could not find the column").
    // Referência do projeto no orcprev (supabase/orcprev_integracao.sql) — só se a coluna já existir.
    if (this.temOrcprevProjetos) linhaProjeto.orcprev_ref = projeto.orcprevRef || '';
    if (this.temTipoReferencia !== false) linhaProjeto.tipo_referencia = projeto.tipoReferencia === 'interno' ? 'interno' : 'giaf';
    // Tipo de projeto e "sem faturação" (supabase/projeto_tipo.sql) — só se as colunas já existirem.
    // Lista completa de gestores (supabase/projeto_gestores.sql) — só se a coluna já existir; o
    // principal (o primeiro) continua também em gestor_id, que é o que o resto da base lê.
    if (this.temGestorIds) {
      const gestores = PessoasLogica.gestoresDoProjeto(projeto);
      linhaProjeto.gestor_ids = gestores;
      linhaProjeto.gestor_id = gestores[0] || null;
    }
    if (this.temTipoProjeto) { linhaProjeto.tipo_projeto = projeto.tipoProjeto || ''; linhaProjeto.sem_faturacao = !!projeto.semFaturacao; }
    // Data real de conclusão (supabase/projeto_conclusao.sql): anda com o estado; só se a coluna já existir.
    if (this.temDataConclusao) linhaProjeto.data_conclusao = projeto.dataConclusao || null;
    // Link da proposta adjudicada (supabase/projeto_proposta.sql): só se a coluna existir E só quando alguém o editou aqui. No resto das
    // gravações não se envia — o CRM também o preenche na base de dados, e uma cópia antiga em memória não pode passar-lhe por cima.
    if (this.temPropostaLink && projeto._propostaLinkAlterada) linhaProjeto.proposta_link = projeto.propostaLink || '';
    // Ligação à conta do CRM (supabase/projeto_conta.sql): só se a coluna existir; uma cópia sem ligação não apaga a que está na base
    // de dados, a não ser que alguém a tenha mudado aqui.
    if (this.temContaId && (projeto.contaId || projeto._contaAlterada)) linhaProjeto.conta_id = projeto.contaId || null;
    // Cópia do orçamento validado (Orçamentação, Fase 2) — só se as colunas já existirem (supabase/orcamentos_fase2.sql).
    if (this.temOrcamentoBase !== false) {
      linhaProjeto.orcamento_id = projeto.orcamentoBase ? projeto.orcamentoBase.orcamentoId : null;
      linhaProjeto.orcamento_base = projeto.orcamentoBase || null;
    }
    let r = await supabaseClient.from('projetos').upsert(linhaProjeto);
    if (r.error) throw r.error;
    if (linhaProjeto.proposta_link !== undefined) delete projeto._propostaLinkAlterada;
    if (linhaProjeto.conta_id !== undefined) delete projeto._contaAlterada;

    // Tarefas, associações a consultores, faturas, pontos de situação e next steps são todos
    // substituídos por completo (apaga tudo o que lá estava, escreve a lista atual) — mas isso
    // acontece TODO DE UMA VEZ, dentro da função gravar_filhos_projeto (ver supabase/schema.sql),
    // que corre inteira numa única transação do Postgres. Antes disto, cada tabela era um pedido
    // separado ao Supabase, sem nada a juntá-los: sair a meio (rede lenta, aba fechada) podia
    // deixar o apagar gravado sem o reescrever, perdendo dados em definitivo — foi o que aconteceu
    // ao projeto 2026/765 em 2026-09-28 (perdeu-se toda a "tarefa_recursos" desse projeto). Com uma
    // função da base de dados, ou fica tudo gravado, ou (rede caiu a meio) fica tudo como estava.
    const tarefas = projeto.tarefas || [];
    const linhasTarefas = tarefas.map((t, idx) => ({
      id: t.id, parent_id: t.parentId || null, nome: t.nome, ordem: idx,
      inicio: t.inicio, fim: t.fim, progresso: t.progresso, predecessores: t.predecessores || [],
      negrito: !!t.negrito, italico: !!t.italico, cor: t.cor || null,
      // supabase/tarefas_modo_data.sql: 'auto' | 'fixa' | vazio. Antes de correr o SQL a base de dados ignora este campo.
      modo_data: t.modoData === 'auto' || t.modoData === 'fixa' ? t.modoData : null,
      // supabase/tarefas_progresso_auto.sql: % de conclusão calculada pelas horas. Antes de correr o SQL é ignorado.
      prog_auto: !!t.progAuto
    }));
    const linhasTarefaRecursos = [];
    tarefas.forEach(t => {
      (t.recursoIds || []).forEach(rid => {
        const horas = (t.alocacoesHoras && t.alocacoesHoras[rid] !== undefined) ? t.alocacoesHoras[rid] : null;
        linhasTarefaRecursos.push({ tarefa_id: t.id, recurso_id: rid, horas });
      });
    });
    const linhasFaturas = (projeto.faturas || []).map(f => ({
      id: f.id, data_prevista: f.dataPrevista || null, tipo: f.tipo,
      percentagem: f.percentagem, valor: f.valor, emitida: !!f.emitida,
      data_emissao: f.dataEmissao || null, emitido_por: f.emitidoPor, numero_registo: f.numeroRegisto,
      rubricas: f.tipo === 'rubricas' ? (f.rubricas || []) : null
    }));
    const linhasPontosSituacao = (projeto.pontosSituacao || []).map(ps => ({
      id: ps.id, data: ps.data, feedback: ps.feedback, criado_por: ps.criadoPor || null, criado_em: ps.criadoEm
    }));
    const linhasProximosPassos = (projeto.proximosPassos || []).map(pp => ({
      id: pp.id, tarefa_id: pp.tarefaId || null, ponto_situacao_id: pp.pontoSituacaoId || null,
      responsavel_id: pp.responsavelId || null, data_prevista: pp.dataPrevista || null, data_real: pp.dataReal || null,
      descricao: pp.descricao, estado: pp.estado, notas: pp.notas, fechado: !!pp.fechado, fechado_em: pp.fechadoEm || null,
      criado_por: pp.criadoPor || null, criado_em: pp.criadoEm, atualizado_em: pp.atualizadoEm
    }));
    r = await supabaseClient.rpc('gravar_filhos_projeto', {
      p_projeto_id: projeto.id,
      p_tarefas: linhasTarefas, p_tarefa_recursos: linhasTarefaRecursos, p_faturas: linhasFaturas,
      p_pontos_situacao: linhasPontosSituacao, p_proximos_passos: linhasProximosPassos
    });
    if (r.error) {
      // Mensagem mais clara enquanto a função ainda não tiver sido criada (falta correr o SQL de
      // supabase/schema.sql) — recusa-se a gravar em vez de cair para o caminho antigo (o próprio
      // que perdeu dados), para nunca voltar a arriscar o mesmo problema silenciosamente.
      if (/gravar_filhos_projeto/i.test(r.error.message || '')) {
        throw new Error('Falta instalar a função "gravar_filhos_projeto" no Supabase (ver supabase/schema.sql) — sem ela, tarefas/associações deste projeto não são gravadas, de propósito, para não arriscar perder dados.');
      }
      throw r.error;
    }
  },

  // ---------- Leitura: reconstrói App.state a partir das 10 tabelas ----------
  // O Supabase devolve NO MÁXIMO 1000 linhas por pedido, sem avisar — com mais, as restantes ficam simplesmente de fora
  // (foi o que aconteceu aos registos de horas ao passarem das 1000: faltavam na app e no backup). Por isso toda a
  // tabela que pode crescer lê-se por páginas, com uma ordem estável (ordens + a chave) para nenhuma linha se repetir
  // nem escapar entre páginas. Devolve { data, error } como um pedido normal, para encaixar no resto do código.
  PAGINA_LEITURA: 1000,
  async lerTudo(tabela, ordens, chave) {
    const colunasOrdem = (ordens || []).map(o => (typeof o === 'string' ? { col: o, asc: true } : o));
    const desempate = chave === undefined ? ['id'] : [].concat(chave);
    let todas = [];
    for (let de = 0; ; de += this.PAGINA_LEITURA) {
      let q = supabaseClient.from(tabela).select('*');
      colunasOrdem.forEach(o => { q = q.order(o.col, { ascending: o.asc !== false }); });
      desempate.forEach(c => { q = q.order(c); });
      const { data, error } = await q.range(de, de + this.PAGINA_LEITURA - 1);
      if (error) return { data: null, error };
      todas = todas.concat(data || []);
      if (!data || data.length < this.PAGINA_LEITURA) break;
    }
    return { data: todas, error: null };
  },
  async carregarDeSupabase() {
    const [eq, dep, rec, fer, aus, reg, proj, tar, tr, fat, ps, pp, rv, cfg, tt, he, co] = await Promise.all([
      supabaseClient.from('equipas').select('*'),
      supabaseClient.from('departamentos').select('*'),
      supabaseClient.from('recursos').select('*'),
      supabaseClient.from('feriados').select('*'),
      this.lerTudo('ausencias'),
      this.lerTudo('registos'),
      // Ordenado por criação (mais antigo primeiro) — sem isto, a ordem que a Supabase devolve não
      // é garantida nem previsível, e "o meu primeiro projeto" (usado como omissão ao entrar — ver
      // App.aoMudarSessao/meusProjetosDiretamente — e a ordem natural do seletor do Gantt) acabava
      // a mostrar um projeto qualquer, não necessariamente o mais antigo do utilizador.
      supabaseClient.from('projetos').select('*').order('criado_em', { ascending: true }),
      this.lerTudo('tarefas', ['ordem']),
      this.lerTudo('tarefa_recursos', [], ['tarefa_id', 'recurso_id']),
      this.lerTudo('faturas'),
      this.lerTudo('pontos_situacao'),
      this.lerTudo('proximos_passos'),
      this.lerTudo('reservas_viatura'),
      supabaseClient.from('configuracoes').select('*').eq('id', 1).maybeSingle(),
      supabaseClient.from('tipos_trabalho').select('*'),
      // "historico_equipas" é a tabela mais recente (ver schema.sql) — só existe depois de alguém
      // correr essa migração no Supabase. Fica de fora do Promise.all acima e é tratada à parte
      // (não entra no .forEach que rebenta em qualquer erro): sem isto, publicar este JS ANTES de
      // alguém correr o SQL deitava a app INTEIRA abaixo para toda a gente (falha "relation does
      // not exist" logo no arranque) — exatamente o tipo de incidente que já tivemos antes (ver
      // gravar_filhos_projeto). Em vez disso, sem a tabela, o histórico de equipas fica vazio e o
      // resto da app continua a funcionar normalmente (só o Acompanhamento Financeiro fica sem
      // conseguir repartir horas antigas de quem já mudou de equipa antes de a tabela existir).
      supabaseClient.from('historico_equipas').select('*').then(r => r, () => ({ data: [], error: null })),
      // Comentários das tarefas (supabase/tarefa_comentarios.sql): mesma regra — sem a tabela, a app continua sem comentários.
      this.lerTudo('tarefa_comentarios', ['criado_em']).then(r => r, () => ({ data: [], error: { message: 'sem tabela' } }))
    ]);
    [eq, dep, rec, fer, aus, reg, proj, tar, tr, fat, ps, pp, rv, cfg, tt].forEach(r => { if (r.error) throw r.error; });
    if (he.error) { console.warn('historico_equipas ainda não existe no Supabase — corre supabase/schema.sql. A app continua, mas sem histórico de mudanças de equipa.', he.error); he.data = []; }

    // Fora de App.state de propósito: nunca entra no diff/gravação do projeto, e escreve-se à parte (adicionarComentario...).
    this.temComentarios = !co.error;
    if (co.error) console.warn('tarefa_comentarios ainda não existe no Supabase — corre supabase/tarefa_comentarios.sql. A app continua, sem comentários nas tarefas.', co.error);
    App.comentarios = ComentariosLogica.agruparPorTarefa(co.error ? [] : (co.data || []).map(l => ComentariosLogica.deLinha(l)));

    const departamentos = dep.data.map(r => ({ id: r.id, nome: r.nome, diretorId: r.diretor_id || null }));
    const equipas = eq.data.map(r => ({ id: r.id, nome: r.nome, liderId: r.lider_id || null, departamentoId: r.departamento_id || null }));
    const tiposTrabalho = tt.data.map(r => ({ id: r.id, nome: r.nome, cor: r.cor || '#64748b', ativo: !!r.ativo, ordem: r.ordem || 0, criaAusencia: !!r.cria_ausencia, comercial: !!r.comercial, notasObrigatorias: !!r.notas_obrigatorias, orcprevAtividade: r.orcprev_atividade || '' }));
    // Associação de horas comerciais ao CRM (supabase/registo_comercial.sql): sem as colunas, não se envia nada disso.
    this.temComercial = tt.data.length === 0 || 'comercial' in tt.data[0];
    this.temNotasObrig = tt.data.length === 0 || 'notas_obrigatorias' in tt.data[0];
    // Integração de horas com o orcprev (supabase/orcprev_integracao.sql): sem as colunas, não se envia nada disso.
    this.temOrcprevTipos = tt.data.length === 0 || 'orcprev_atividade' in tt.data[0];
    const recursos = rec.data.map(r => ({
      id: r.id, nome: r.nome, email: r.email || '', papel: r.papel, equipaId: r.equipa_id,
      precoCusto: Number(r.preco_custo) || 0, precoVenda: Number(r.preco_venda) || 0,
      authUserId: r.auth_user_id, acesso: r.acesso, lembretesEmail: r.lembretes_email !== false, resumoSecoes: r.resumo_secoes || {},
      pilotoLembretes: !!r.piloto_lembretes,
      // Pessoas inativas (supabase/pessoas_inativas.sql): sem as colunas, toda a gente é "ativa".
      ativo: r.ativo !== false, dataSaida: r.data_saida || null,
      // Acesso ao CRM atribuído a esta pessoa (supabase/crm_acesso_pessoas.sql); sem a coluna, ninguém tem a marca.
      crmAcesso: !!r.crm_acesso,
      // CRM em "Só ver" (supabase/crm_so_ver.sql).
      crmSoVer: !!r.crm_so_ver
    }));
    this.temInativos = rec.data.length === 0 || 'ativo' in rec.data[0];
    this.temCrmAcesso = rec.data.length === 0 || 'crm_acesso' in rec.data[0];
    this.temCrmSoVer = rec.data.length === 0 || 'crm_so_ver' in rec.data[0];
    // "Utilizadores" não é uma tabela à parte — é só os recursos que já têm conta na plataforma
    // (auth_user_id preenchido), vistos com a forma que o resto da app já espera (perfilAtual,
    // seletor de Gestor, etc.).
    const utilizadores = recursos.filter(r => r.authUserId).map(r => ({
      id: r.authUserId, nome: r.nome, email: r.email, papel: r.acesso, recursoId: r.id
    }));
    const feriados = fer.data.map(r => ({ id: r.id, data: r.data, descricao: r.descricao }));
    const ausencias = aus.data.map(r => ({
      id: r.id, recursoId: r.recurso_id, dataInicio: r.data_inicio, dataFim: r.data_fim, tipo: r.tipo, notas: r.notas,
      estado: r.estado || 'aprovada', criadoPor: r.criado_por || null,
      decididoPor: r.decidido_por || null, decididoEm: r.decidido_em || null, motivoRejeicao: r.motivo_rejeicao || ''
    }));
    const registos = reg.data.map(r => ({
      id: r.id, data: r.data, pessoa: r.pessoa, projetoIdInterno: r.projeto_id_interno, projetoId: r.projeto_id,
      projetoNome: r.projeto_nome, cliente: r.cliente || '', tarefaNome: r.tarefa_nome, tarefaId: r.tarefa_id || null,
      tipoTrabalhoId: r.tipo_trabalho_id || null,
      horas: Number(r.horas) || 0, notas: r.notas, origem: r.origem, userId: r.user_id, submetidoEm: r.submetido_em,
      crmContaId: r.crm_conta_id || null, crmOportunidadeId: r.crm_oportunidade_id || null, oportunidadeTexto: r.oportunidade_texto || '',
      horaInicio: r.hora_inicio || '', horaFim: r.hora_fim || ''
    }));
    this.temIntervalo = reg.data.length === 0 || 'hora_inicio' in reg.data[0];

    this.temTipoReferencia = proj.data.length === 0 || 'tipo_referencia' in proj.data[0];
    this.temTipoProjeto = proj.data.length === 0 || 'tipo_projeto' in proj.data[0];
    this.temDataConclusao = proj.data.length === 0 || 'data_conclusao' in proj.data[0];
    this.temPropostaLink = proj.data.length === 0 || 'proposta_link' in proj.data[0];
    this.temContaId = proj.data.length === 0 || 'conta_id' in proj.data[0];
    this.temOrcamentoBase = proj.data.length === 0 || 'orcamento_base' in proj.data[0];
    // Horas copiadas do orçamento (supabase/projeto_horas_orcamento.sql): só a base de dados as escreve, a app nunca as envia.
    this.temOrcamentoHoras = proj.data.length === 0 || 'orcamento_horas' in proj.data[0];
    this.temOrcprevProjetos = proj.data.length === 0 || 'orcprev_ref' in proj.data[0];
    this.temGestorIds = proj.data.length === 0 || 'gestor_ids' in proj.data[0];
    const projetos = {};
    proj.data.forEach(p => {
      projetos[p.id] = {
        tipoReferencia: p.tipo_referencia === 'interno' ? 'interno' : 'giaf',
        id: p.id, idInterno: p.id_interno, nome: p.nome, cliente: p.cliente, descricao: p.descricao,
        dataInicio: p.data_inicio, dataFim: p.data_fim, horasVendidas: Number(p.horas_vendidas) || 0,
        valorVendido: Number(p.valor_vendido) || 0, estado: p.estado, gestorId: p.gestor_id, equipaId: p.equipa_id || null, ativo: p.ativo !== false,
        dataConclusao: p.data_conclusao || '',
        gestorIds: PessoasLogica.gestoresDoProjeto({ gestorId: p.gestor_id, gestorIds: Array.isArray(p.gestor_ids) ? p.gestor_ids : [] }),
        orcamentoBase: p.orcamento_base || null, orcamentoHoras: p.orcamento_horas || null, orcprevRef: p.orcprev_ref || '',
        tipoProjeto: p.tipo_projeto || '', semFaturacao: !!p.sem_faturacao, propostaLink: p.proposta_link || '', contaId: p.conta_id || null,
        versao: p.atualizado_em || new Date().toISOString(), tarefas: [], faturas: [],
        pontosSituacao: [], proximosPassos: []
      };
    });
    const tarefaPorId = {};
    tar.data.forEach(t => {
      const tarefa = {
        id: t.id, parentId: t.parent_id, nome: t.nome, inicio: t.inicio, fim: t.fim,
        progresso: t.progresso, recursoIds: [], alocacoesHoras: {}, predecessores: t.predecessores || [],
        negrito: !!t.negrito, italico: !!t.italico, cor: t.cor || null,
        modoData: t.modo_data === 'auto' || t.modo_data === 'fixa' ? t.modo_data : null,
        progAuto: !!t.prog_auto
      };
      tarefaPorId[t.id] = tarefa;
      if (projetos[t.projeto_id]) projetos[t.projeto_id].tarefas.push(tarefa);
    });
    tr.data.forEach(row => {
      const tarefa = tarefaPorId[row.tarefa_id];
      if (!tarefa) return;
      tarefa.recursoIds.push(row.recurso_id);
      if (row.horas !== null && row.horas !== undefined) tarefa.alocacoesHoras[row.recurso_id] = Number(row.horas);
    });
    fat.data.forEach(f => {
      if (!projetos[f.projeto_id]) return;
      projetos[f.projeto_id].faturas.push({
        id: f.id, dataPrevista: f.data_prevista, tipo: f.tipo, percentagem: Number(f.percentagem) || 0,
        valor: Number(f.valor) || 0, emitida: !!f.emitida, dataEmissao: f.data_emissao || '',
        emitidoPor: f.emitido_por, numeroRegisto: f.numero_registo, rubricas: Array.isArray(f.rubricas) ? f.rubricas : null
      });
    });
    ps.data.forEach(p => {
      if (!projetos[p.projeto_id]) return;
      projetos[p.projeto_id].pontosSituacao.push({
        id: p.id, data: p.data, feedback: p.feedback, criadoPor: p.criado_por, criadoEm: p.criado_em
      });
    });
    pp.data.forEach(p => {
      if (!projetos[p.projeto_id]) return;
      projetos[p.projeto_id].proximosPassos.push({
        id: p.id, tarefaId: p.tarefa_id, pontoSituacaoId: p.ponto_situacao_id, responsavelId: p.responsavel_id,
        dataPrevista: p.data_prevista, dataReal: p.data_real,
        descricao: p.descricao, estado: p.estado, notas: p.notas, fechado: !!p.fechado, fechadoEm: p.fechado_em,
        criadoPor: p.criado_por, criadoEm: p.criado_em, atualizadoEm: p.atualizado_em
      });
    });

    // Uma linha por período em que a pessoa esteve numa equipa — ver App.equipaIdDoRecursoEm/
    // orgDoRecursoEm (usado no Acompanhamento Financeiro para repartir horas antigas pela equipa
    // certa, mesmo que a pessoa já tenha mudado de equipa entretanto).
    const historicoEquipas = he.data.map(h => ({
      id: h.id, recursoId: h.recurso_id, equipaId: h.equipa_id || null, dataInicio: h.data_inicio, dataFim: h.data_fim
    }));
    const reservasViatura = rv.data.map(r => ({
      id: r.id, projetoId: r.projeto_id, projetoNome: r.projeto_nome,
      requisitanteId: r.requisitante_id, requisitanteNome: r.requisitante_nome,
      area: r.area, chefia: r.chefia || '', gestor: r.gestor || '', justificacao: r.justificacao,
      dataPedido: r.data_pedido, dataInicio: r.data_inicio, horaInicio: r.hora_inicio,
      dataFim: r.data_fim, horaFim: r.hora_fim, nomeFicheiro: r.nome_ficheiro, criadoEm: r.criado_em,
      participantes: r.participantes || []
    }));
    const configuracoes = {
      emailViaturas1: cfg.data ? (cfg.data.email_viaturas_1 || '') : '',
      emailViaturas2: cfg.data ? (cfg.data.email_viaturas_2 || '') : '',
      emailRH: cfg.data ? (cfg.data.email_rh || '') : '',
      lembreteHorasAtivo: cfg.data ? !!cfg.data.lembrete_horas_ativo : false,
      lembreteHorasHora: cfg.data ? (cfg.data.lembrete_horas_hora || '08:00') : '08:00',
      lembreteAgendaAtivo: cfg.data ? !!cfg.data.lembrete_agenda_ativo : false,
      lembreteAgendaHora: cfg.data ? (cfg.data.lembrete_agenda_hora || '07:30') : '07:30',
      lembretesPilotoAtivo: cfg.data ? !!cfg.data.lembretes_piloto_ativo : false,
      ocupacaoLimiteBaixo: cfg.data && cfg.data.ocupacao_limite_baixo != null ? Number(cfg.data.ocupacao_limite_baixo) : 60,
      ocupacaoLimiteAlto: cfg.data && cfg.data.ocupacao_limite_alto != null ? Number(cfg.data.ocupacao_limite_alto) : 80,
      ocupacaoLimiteCritico: cfg.data && cfg.data.ocupacao_limite_critico != null ? Number(cfg.data.ocupacao_limite_critico) : 100
    };

    App.state = {
      departamentos, equipas, recursos, feriados, ausencias, registos, projetos, utilizadores, tiposTrabalho,
      reservasViatura, historicoEquipas, configuracoes, projetoAtivoId: Object.keys(projetos)[0] || null
    };
  },

  // ---------- Comentários das tarefas ----------
  // Escrevem-se logo, um de cada vez, fora do fluxo de diff/undo e da gravação do projeto (por isso dois comentários
  // simultâneos de pessoas diferentes nunca se atropelam, nem uma gravação do projeto os apaga). Devolvem a linha gravada.
  async adicionarComentario({ projetoId, tarefaId, autorUserId, autorNome, texto }) {
    const { data, error } = await supabaseClient.from('tarefa_comentarios')
      .insert({ projeto_id: projetoId, tarefa_id: tarefaId, autor_user_id: autorUserId || null, autor_nome: autorNome || '', texto })
      .select('*').single();
    if (error) throw error;
    return ComentariosLogica.deLinha(data);
  },
  async editarComentario(id, texto) {
    const { data, error } = await supabaseClient.from('tarefa_comentarios')
      .update({ texto, editado_em: new Date().toISOString() }).eq('id', id).select('*');
    if (error) throw error;
    if (!data || data.length !== 1) throw new Error('Não foi possível gravar (o comentário já não existe).');
    return ComentariosLogica.deLinha(data[0]);
  },
  async apagarComentario(id) {
    const { error } = await supabaseClient.from('tarefa_comentarios').delete().eq('id', id);
    if (error) throw error;
  },

  // ---------- Edição direta de acesso (fora do fluxo de diff/undo do resto da app) ----------
  // Usado no separador Pessoas para promover/despromover alguém a Administrador. "id" é o
  // auth_user_id (o id que o resto da app trata como "id do utilizador"), não o id do recurso.
  // Não faz sentido ter "desfazer" para isto, por isso escreve logo no Supabase em vez de passar
  // por persist()/sincronizarComSupabase().
  async atualizarUtilizador(id, campos) {
    if (!('papel' in campos)) return;
    const { error } = await supabaseClient.from('recursos').update({ acesso: campos.papel }).eq('auth_user_id', id);
    if (error) throw error;
  },

  // ---------- Saída / inativação de uma pessoa ----------
  // "ativo" e "data_saida" NÃO fazem parte do envio em bloco de "recursos" (sincronizarListaSimples
  // reenvia a lista inteira, e um browser com dados desatualizados reativaria alguém em silêncio) —
  // escrevem-se só aqui, uma pessoa de cada vez, por um Administrador. Nunca apaga nada.
  async definirSaida(recursoId, { ativo, dataSaida }) {
    if (!this.temInativos) throw new Error('A base de dados ainda não tem as colunas de pessoas inativas — corre primeiro supabase/pessoas_inativas.sql no Supabase.');
    const { data, error } = await supabaseClient.from('recursos')
      .update({ ativo: ativo !== false, data_saida: dataSaida || null }).eq('id', recursoId).select('id');
    if (error) throw error;
    if (!data || data.length !== 1) throw new Error('Não foi possível gravar (sem permissão ou pessoa já não existe).');
  },

  // ---------- Acesso ao CRM por pessoa ----------
  // Como "ativo"/"data_saida": NÃO faz parte do envio em bloco de "recursos" (um browser desatualizado não pode repor a
  // marca de ninguém) — escreve-se aqui, uma pessoa de cada vez, por um Administrador. A base de dados é que decide
  // realmente quem entra no CRM (crm_tem_acesso); isto só diz a quem acrescentar acesso, para além do cargo.
  async definirAcessoCrm(recursoId, acesso, soVer) {
    if (!this.temCrmAcesso) throw new Error('A base de dados ainda não tem a coluna de acesso ao CRM — corre primeiro supabase/crm_acesso_pessoas.sql no Supabase.');
    if (soVer && !this.temCrmSoVer) throw new Error('A base de dados ainda não tem o nível "Só ver" — corre primeiro supabase/crm_so_ver.sql no Supabase.');
    const linha = this.temCrmSoVer ? { crm_acesso: !!acesso, crm_so_ver: !!soVer } : { crm_acesso: !!acesso };
    const { data, error } = await supabaseClient.from('recursos').update(linha).eq('id', recursoId).select('id');
    if (error) throw error;
    if (!data || data.length !== 1) throw new Error('Não foi possível gravar (sem permissão ou pessoa já não existe).');
  },

  // ---------- Registo de substituições (só acrescenta; ver supabase/pessoas_substituicoes.sql) ----------
  // "linhas" vêm de PessoasLogica.aplicarSubstituicao. Falha com um erro legível se a tabela ainda não existir.
  async registarSubstituicoes(linhas) {
    if (!linhas || !linhas.length) return;
    const { error } = await supabaseClient.from('pessoas_substituicoes').insert(linhas.map(l => ({
      feito_por: l.feitoPor || null, tipo: l.tipo, projeto_id: l.projetoId || null, projeto_nome: l.projetoNome || '',
      tarefa_id: l.tarefaId || null, tarefa_nome: l.tarefaNome || '',
      de_recurso_id: l.deId || null, de_nome: l.deNome || '', para_recurso_id: l.paraId || null, para_nome: l.paraNome || '',
      horas: l.horas || 0, observacoes: l.observacoes || ''
    })));
    if (error) throw error;
  },
  async lerSubstituicoes(deRecursoId, limite) {
    const { data, error } = await supabaseClient.from('pessoas_substituicoes').select('*')
      .eq('de_recurso_id', deRecursoId).order('feito_em', { ascending: false }).limit(limite || 20);
    if (error) throw error;
    return data || [];
  },

  // ---------- "A minha conta" (nome/password próprios) ----------
  // "nome" vive em dois sítios: user_metadata (é o que a topbar mostra, via Auth.atualizarUI) e
  // recursos.nome (é o que o resto da app usa — tabelas, seletor de gestor, etc.). Escrevem-se os
  // dois; a password só se mexe se vier preenchida.
  async atualizarConta({ nome, password, recursoId, lembretesEmail, resumoSecoes }) {
    const payloadAuth = {};
    if (password) payloadAuth.password = password;
    if (nome) payloadAuth.data = { nome };
    if (Object.keys(payloadAuth).length) {
      const { error } = await supabaseClient.auth.updateUser(payloadAuth);
      if (error) throw error;
    }
    if (nome && recursoId) {
      const { error } = await supabaseClient.from('recursos').update({ nome }).eq('id', recursoId);
      if (error) throw error;
    }
    // Escreve-se aqui, e só aqui, logo na Supabase (não passa pelo sincronizarComSupabase normal) —
    // assim uma edição de Pessoas feita por um Administrador nunca repõe a escolha de outra pessoa.
    if (lembretesEmail !== undefined && recursoId) {
      const { error } = await supabaseClient.from('recursos').update({ lembretes_email: !!lembretesEmail }).eq('id', recursoId);
      if (error) throw error;
    }
    // Secções do resumo diário que a pessoa desligou ({chave: false}) — também escrito logo, só aqui.
    if (resumoSecoes !== undefined && recursoId) {
      const { error } = await supabaseClient.from('recursos').update({ resumo_secoes: resumoSecoes }).eq('id', recursoId);
      if (error) throw error;
    }
  },

  // ---------- Configurações gerais (linha única, id=1) ----------
  // Só o Administrador mexe nisto (emails da equipa de viaturas, para já) — escreve-se logo no
  // Supabase, sem passar por persist()/undo, mesma razão de atualizarUtilizador/atualizarConta.
  async atualizarConfiguracoes(campos) {
    const { error } = await supabaseClient.from('configuracoes').update(campos).eq('id', 1);
    if (error) throw error;
  },

  // ---------- Edição direta de um registo já existente (só Administrador) ----------
  // Registos, por design, só entram/saem da sincronização normal como "novo" ou "apagado"
  // (ver sincronizarListaSimples/sincronizarRegistos) — editar um campo de um já existente nunca
  // passou por aí, por isso escreve logo na Supabase, como atualizarUtilizador/atualizarConta.
  async atualizarRegisto(id, campos) {
    const { error } = await supabaseClient.from('registos').update(campos).eq('id', id);
    if (error) throw error;
  }
};
