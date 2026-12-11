// Calls de financiamento e Radar (Interesses de I&D, Fase 2): regras puras, sem DOM nem rede — testadas em
// tests/calls-logica.test.js.
//
// Uma call (linha de "crm_calls", ver supabase/crm_calls.sql) é um aviso/concurso. O radar cruza-a com os interesses de I&D
// em aberto e dá a cada par uma pontuação EXPLICÁVEL (cada ponto tem uma razão escrita), nunca uma caixa preta:
//   temas em comum (obrigatório, salvo quando o interesse nomeia esta call), âmbito, TRL, maturidade, "só investe com apoio";
//   e avisos que podem tornar a empresa NÃO elegível: aviso só para PME e empresa grande, aviso regional e empresa noutra região.
// O que as pessoas decidem sobre cada par (a contactar, contactada, …) vive em "crm_call_correspondencias".
const CallsLogica = {
  AMBITOS: { nacional: 'Nacional', europeu: 'Europeu' },
  // NUTS II (2024). '' = sem restrição regional.
  REGIOES: ['Norte', 'Centro', 'Oeste e Vale do Tejo', 'Grande Lisboa', 'Península de Setúbal', 'Alentejo', 'Algarve', 'Região Autónoma dos Açores', 'Região Autónoma da Madeira'],
  ESTADOS: { prevista: 'Prevista', aberta: 'Aberta', fechada: 'Fechada', arquivada: 'Arquivada' },
  DECISOES: { a_contactar: 'A contactar', contactada: 'Contactada', interessada: 'Interessada', confirmada: 'Confirmada', descartada: 'Descartada' },
  NIVEIS: { forte: 'Forte', media: 'Média', fraca: 'Fraca' },
  PROGRAMAS: ['Horizonte Europa', 'Portugal 2030 / COMPETE 2030', 'Norte 2030', 'Centro 2030', 'PRR', 'Eureka / Eurostars', 'LIFE', 'Interreg', 'Europa Digital', 'EIC', 'CBE JU', 'FCT', 'ANI'],
  // Dias até ao fecho a partir dos quais se avisa que está a fechar.
  DIAS_URGENTE: 21,

  norm(t) { return String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); },
  diasEntre(de, ate) { return Math.round((Date.parse(ate + 'T12:00:00Z') - Date.parse(de + 'T12:00:00Z')) / 86400000); },

  nova(inicial) {
    return Object.assign({
      id: null, programa: '', referencia: '', titulo: '', entidade: '', ambito: 'nacional', regiao: '', data_abertura: null, data_fecho: null,
      dotacao: null, taxa_apoio: null, tema_ids: [], trl_min: null, trl_max: null, tipo_acao: '', exige_consorcio: false, so_pme: false,
      ligacao: '', resumo: '', notas: '', arquivada: false, fonte: 'manual', responsavel_id: null, criado_por: null
    }, inicial || {});
  },
  // Estado pelas datas: fechada depois do fecho, prevista antes da abertura (ou sem datas), aberta no meio.
  estado(c, hoje) {
    if (c.arquivada) return 'arquivada';
    if (c.data_fecho && c.data_fecho < hoje) return 'fechada';
    if (c.data_abertura && c.data_abertura > hoje) return 'prevista';
    if (!c.data_abertura && !c.data_fecho) return 'prevista';
    return 'aberta';
  },
  diasParaFecho(c, hoje) { return c.data_fecho ? this.diasEntre(hoje, c.data_fecho) : null; },
  ativa(c, hoje) { const e = this.estado(c, hoje); return e === 'aberta' || e === 'prevista'; },

  validar(c) {
    if (!String(c.titulo || '').trim()) return 'Dá um título à call.';
    const trl = v => v == null || v === '' || (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 9);
    if (!trl(c.trl_min) || !trl(c.trl_max)) return 'O TRL vai de 1 a 9.';
    if (c.trl_min && c.trl_max && Number(c.trl_min) > Number(c.trl_max)) return 'O TRL mínimo não pode ser maior que o máximo.';
    if (c.data_abertura && c.data_fecho && c.data_abertura > c.data_fecho) return 'A abertura não pode ser depois do fecho.';
    if (c.taxa_apoio != null && c.taxa_apoio !== '' && !(Number(c.taxa_apoio) >= 0 && Number(c.taxa_apoio) <= 100)) return 'A taxa de apoio vai de 0 a 100%.';
    if (c.regiao && !this.REGIOES.includes(c.regiao)) return 'Região desconhecida.';
    return null;
  },
  paraGravar(c) {
    const txt = v => String(v == null ? '' : v).trim();
    const num = v => v == null || v === '' ? null : Number(v);
    return Object.assign({}, c, {
      programa: txt(c.programa), referencia: txt(c.referencia), titulo: txt(c.titulo), entidade: txt(c.entidade), tipo_acao: txt(c.tipo_acao),
      ligacao: txt(c.ligacao), resumo: txt(c.resumo), notas: txt(c.notas), regiao: txt(c.regiao),
      tema_ids: [...new Set((c.tema_ids || []).filter(Boolean))], trl_min: num(c.trl_min), trl_max: num(c.trl_max),
      dotacao: num(c.dotacao), taxa_apoio: num(c.taxa_apoio), data_abertura: c.data_abertura || null, data_fecho: c.data_fecho || null,
      exige_consorcio: !!c.exige_consorcio, so_pme: !!c.so_pme, arquivada: !!c.arquivada, responsavel_id: c.responsavel_id || null
    });
  },

  // Região NUTS II estimada pelo código postal da morada (CP4). null = não se sabe (sem CP, ou zona partida entre regiões).
  // Aproximação: 1xxx Grande Lisboa; 2xxx fica por saber (Oeste/Vale do Tejo/Lisboa/Setúbal misturados); 3xxx Centro, exceto
  // 37xx (Entre Douro e Vouga: Feira, Oliveira de Azeméis, S. João da Madeira…), que é Norte; 4xxx e 5xxx Norte; 6xxx Centro;
  // 7xxx Alentejo; 8xxx Algarve; 90xx–93xx Madeira; 95xx–99xx Açores.
  regiaoPorMorada(morada) {
    const m = String(morada || '').match(/(?:^|\D)(\d{4})\s*[-–]\s*\d{3}(?:\D|$)/);
    if (!m) return null;
    const cp = Number(m[1]), d1 = Math.floor(cp / 1000), d2 = Math.floor(cp / 100);
    if (d1 === 1) return 'Grande Lisboa';
    if (d1 === 2) return null;
    if (d1 === 3) return d2 === 37 ? 'Norte' : 'Centro';
    if (d1 === 4 || d1 === 5) return 'Norte';
    if (d1 === 6) return 'Centro';
    if (d1 === 7) return 'Alentejo';
    if (d1 === 8) return 'Algarve';
    if (d1 === 9) return d2 <= 93 ? 'Região Autónoma da Madeira' : (d2 >= 95 ? 'Região Autónoma dos Açores' : null);
    return null;
  },

  // Compatibilidade de UM interesse com UMA call. ctx: { conta (com dimensao/morada, se houver), nomeTema(id) }.
  // Devolve null quando não há nada em comum; senão { pontos 0–100, nivel, elegivel, razoes: [{ s: '+'|'-'|'!'|'i', texto }] }.
  avaliar(call, int, ctx) {
    ctx = ctx || {};
    if (!call || !int || int.estado !== 'aberto') return null;
    const nomeTema = ctx.nomeTema || (id => id);
    const razoes = [];
    let pontos = 0, elegivel = true;
    const comuns = (int.tema_ids || []).filter(t => (call.tema_ids || []).includes(t));
    const ref = this.norm(int.call_referencia);
    const nomeada = int.natureza === 'call_concreta' && ref.length >= 3 &&
      [call.referencia, call.titulo, call.programa].some(x => { const n = this.norm(x); return n && (n.includes(ref) || ref.includes(n)); });
    if (!comuns.length && !nomeada) return null;
    if (nomeada) { pontos += 50; razoes.push({ s: '+', texto: `A empresa referiu esta call ("${int.call_referencia}")` }); }
    if (comuns.length) {
      pontos += Math.min(60, 30 * comuns.length);
      razoes.push({ s: '+', texto: `Tema${comuns.length > 1 ? 's' : ''} em comum: ${comuns.map(nomeTema).join(', ')}` });
    }
    if (int.ambito === 'indiferente') pontos += 5;
    else if (int.ambito === call.ambito) { pontos += 15; razoes.push({ s: '+', texto: `Prefere âmbito ${this.AMBITOS[call.ambito].toLowerCase()}` }); }
    else { pontos -= 20; razoes.push({ s: '-', texto: `Prefere âmbito ${int.ambito === 'europeu' ? 'europeu' : 'nacional'}` }); }
    if (int.trl != null && (call.trl_min != null || call.trl_max != null)) {
      const min = call.trl_min != null ? call.trl_min : 1, max = call.trl_max != null ? call.trl_max : 9, t = Number(int.trl);
      if (t >= min && t <= max) { pontos += 15; razoes.push({ s: '+', texto: `TRL ${t} dentro do pedido (${min}–${max})` }); }
      else if (t === min - 1 || t === max + 1) { pontos += 5; razoes.push({ s: 'i', texto: `TRL ${t} perto do pedido (${min}–${max})` }); }
      else { pontos -= 15; razoes.push({ s: '-', texto: `TRL ${t} fora do pedido (${min}–${max})` }); }
    }
    if (int.condicao_investimento === 'so_com_apoio' || int.natureza === 'necessidade_condicionada') {
      pontos += 10; razoes.push({ s: '+', texto: 'Só avança com financiamento: esta call pode desbloquear o projeto' });
    }
    if (int.maturidade === 'projeto_desenhado') { pontos += 10; razoes.push({ s: '+', texto: 'Projeto já desenhado' }); }
    else if (int.maturidade === 'necessidade_definida') pontos += 5;
    const conta = ctx.conta || null;
    if (call.so_pme) {
      if (conta && conta.dimensao === 'Grande') { elegivel = false; razoes.push({ s: '!', texto: 'Aviso só para PME e a empresa está registada como Grande' }); }
      else if (!conta || !conta.dimensao) razoes.push({ s: 'i', texto: 'Aviso só para PME: confirmar a dimensão da empresa' });
    }
    if (call.regiao) {
      const reg = conta ? this.regiaoPorMorada(conta.morada) : null;
      if (reg && reg !== call.regiao) { elegivel = false; razoes.push({ s: '!', texto: `Aviso só para ${call.regiao}; pela morada, a empresa está em ${reg}` }); }
      else if (reg) razoes.push({ s: '+', texto: `Na região do aviso (${reg}, pela morada)` });
      else razoes.push({ s: 'i', texto: `Aviso só para ${call.regiao}: confirmar a localização da empresa` });
    }
    if (call.exige_consorcio) razoes.push({ s: 'i', texto: 'Exige consórcio' });
    pontos = Math.max(0, Math.min(100, pontos));
    if (!elegivel) pontos = Math.min(pontos, 20);
    return { pontos, nivel: pontos >= 60 ? 'forte' : pontos >= 35 ? 'media' : 'fraca', elegivel, razoes };
  },

  chaveDecisao(callId, interesseId) { return callId + '|' + interesseId; },
  indexarDecisoes(decisoes) { const m = new Map(); (decisoes || []).forEach(d => m.set(this.chaveDecisao(d.call_id, d.interesse_id), d)); return m; },

  // Empresas compatíveis com uma call: [{ interesse, avaliacao, decisao }], as decididas (exceto descartadas) primeiro e
  // depois pela pontuação. Um par com decisão continua na lista mesmo que o interesse tenha mudado (não se perde o que se fez).
  radarDaCall(call, interesses, ctx) {
    ctx = ctx || {};
    const dec = ctx.decisoes instanceof Map ? ctx.decisoes : this.indexarDecisoes(ctx.decisoes);
    const lista = [];
    (interesses || []).forEach(i => {
      const conta = ctx.contaDe ? ctx.contaDe(i) : null;
      const decisao = dec.get(this.chaveDecisao(call.id, i.id)) || null;
      let av = this.avaliar(call, i, { conta, nomeTema: ctx.nomeTema });
      if (!av && !decisao) return;
      // Com decisão, um interesse já convertido/arquivado continua a mostrar porque encaixava, com o estado dito.
      if (!av && i.estado !== 'aberto') {
        av = this.avaliar(call, Object.assign({}, i, { estado: 'aberto' }), { conta, nomeTema: ctx.nomeTema });
        if (av) av.razoes.unshift({ s: 'i', texto: i.estado === 'convertido' ? 'Interesse já convertido em oportunidade' : 'Interesse arquivado' });
      }
      if (!av) av = { pontos: 0, nivel: 'fraca', elegivel: true, razoes: [{ s: 'i', texto: 'Já não encaixa (o interesse mudou)' }] };
      lista.push({ interesse: i, avaliacao: av, decisao });
    });
    const peso = x => !x.decisao ? 1 : (x.decisao.estado === 'descartada' ? 2 : 0);
    return lista.sort((a, b) => peso(a) - peso(b) || Number(b.avaliacao.elegivel) - Number(a.avaliacao.elegivel) ||
      b.avaliacao.pontos - a.avaliacao.pontos || String(a.interesse.titulo).localeCompare(String(b.interesse.titulo), 'pt'));
  },
  // Calls ativas (abertas ou previstas) compatíveis com um interesse: [{ call, avaliacao, decisao }], a que fecha primeiro à frente
  // entre as de igual força.
  callsDoInteresse(int, calls, ctx) {
    ctx = ctx || {};
    const dec = ctx.decisoes instanceof Map ? ctx.decisoes : this.indexarDecisoes(ctx.decisoes);
    const hoje = ctx.hoje;
    return (calls || []).filter(c => this.ativa(c, hoje))
      .map(c => ({ call: c, avaliacao: this.avaliar(c, int, { conta: ctx.conta, nomeTema: ctx.nomeTema }), decisao: dec.get(this.chaveDecisao(c.id, int.id)) || null }))
      .filter(x => x.avaliacao)
      .sort((a, b) => Number(b.avaliacao.elegivel) - Number(a.avaliacao.elegivel) || b.avaliacao.pontos - a.avaliacao.pontos ||
        String(a.call.data_fecho || '9999').localeCompare(String(b.call.data_fecho || '9999')));
  },
  // Resumo para a lista de calls: quantas empresas compatíveis (elegíveis, não descartadas) e quantas já em acompanhamento.
  resumoRadar(radar) {
    const r = { compativeis: 0, fortes: 0, emCurso: 0, confirmadas: 0 };
    radar.forEach(x => {
      if (x.decisao && x.decisao.estado === 'descartada') return;
      if (x.avaliacao.elegivel && x.avaliacao.pontos > 0) { r.compativeis++; if (x.avaliacao.nivel === 'forte') r.fortes++; }
      if (x.decisao && ['a_contactar', 'contactada', 'interessada'].includes(x.decisao.estado)) r.emCurso++;
      if (x.decisao && x.decisao.estado === 'confirmada') r.confirmadas++;
    });
    return r;
  },
  filtrar(calls, f, ctx) {
    f = f || {}; ctx = ctx || {};
    const palavras = this.norm(f.texto).split(' ').filter(Boolean);
    return (calls || []).filter(c => {
      const e = this.estado(c, ctx.hoje);
      if (f.estado === 'ativas' && !(e === 'aberta' || e === 'prevista')) return false;
      if (f.estado && f.estado !== 'ativas' && e !== f.estado) return false;
      if (f.ambito && c.ambito !== f.ambito) return false;
      if (f.tema && !(c.tema_ids || []).includes(f.tema)) return false;
      if (palavras.length) {
        const alvo = this.norm([c.titulo, c.referencia, c.programa, c.entidade, c.resumo, ctx.nomesTemas ? ctx.nomesTemas(c) : ''].join(' '));
        if (!palavras.every(p => alvo.includes(p))) return false;
      }
      return true;
    });
  }
};
if (typeof module !== 'undefined') module.exports = CallsLogica;
