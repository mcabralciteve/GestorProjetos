// Reserva de viaturas: filtros do histórico de pedidos (cliente, projeto, datas da viagem e requisitante, este por
// departamento → área → pessoa). Só regras, sem ecrã — testadas em tests/reserva-historico.test.js.
const ReservaHistorico = {
  vazios() { return { cliente: '', projeto: '', de: '', ate: '', departamento: '', equipa: '', requisitante: '' }; },
  temFiltros(f) { return Object.values(f).some(v => v !== ''); },
  norm(t) { return String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); },

  // O que os filtros e a tabela precisam de cada pedido. "ctx": { projetos (por id), recursos, equipas, decompor
  // (ReservaViatura.decomporJustificacao), rotuloProjeto }.
  // Cliente: a Empresa/Evento do pedido e o cliente do projeto — qualquer um dos dois serve para filtrar. Departamento e
  // área são os de hoje do requisitante.
  linha(r, ctx) {
    const projeto = r.projetoId ? ctx.projetos[r.projetoId] : null;
    const destino = ctx.decompor(r.justificacao);
    const empresa = destino.empresa || (projeto && projeto.cliente) || '';
    const clientes = [destino.empresa, projeto && projeto.cliente].map(c => String(c || '').trim()).filter(Boolean);
    const pessoa = ctx.recursos.find(x => x.id === r.requisitanteId);
    const equipa = pessoa ? ctx.equipas.find(e => e.id === pessoa.equipaId) : null;
    return {
      r, empresa, localidade: destino.localidade, clientes,
      projetoChave: projeto ? projeto.id : 'nome:' + (r.projetoNome || ''),
      projetoRotulo: projeto ? ctx.rotuloProjeto(projeto) : (r.projetoNome || '—'),
      requisitanteChave: r.requisitanteId || 'nome:' + (r.requisitanteNome || ''),
      equipaId: (equipa && equipa.id) || '',
      departamentoId: (equipa && equipa.departamentoId) || ''
    };
  },
  // Datas: entra o pedido cuja viagem toca o intervalo escolhido.
  passa(linha, f) {
    return (!f.cliente || linha.clientes.some(c => this.norm(c) === f.cliente)) &&
      (!f.projeto || linha.projetoChave === f.projeto) &&
      (!f.de || linha.r.dataFim >= f.de) &&
      (!f.ate || linha.r.dataInicio <= f.ate) &&
      (!f.departamento || linha.departamentoId === f.departamento) &&
      (!f.equipa || linha.equipaId === f.equipa) &&
      (!f.requisitante || linha.requisitanteChave === f.requisitante);
  },
  filtrar(linhas, f) { return linhas.filter(l => this.passa(l, f)); },

  // As escolhas de cada filtro, tiradas dos pedidos que a pessoa vê. Devolve também "filtros" já corrigidos: uma escolha
  // que deixou de existir (ou que não pertence ao departamento/área escolhidos) volta a "todos".
  // "nomes": { departamentos: [{id,nome}], equipas: [{id,nome}] }.
  opcoes(linhas, filtros, nomes) {
    const f = Object.assign({}, filtros);
    const unicas = pares => {
      const m = new Map();
      pares.forEach(([valor, rotulo]) => { if (valor && !m.has(valor)) m.set(valor, rotulo); });
      return [...m].map(([valor, rotulo]) => ({ valor, rotulo })).sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt'));
    };
    const manter = (campo, lista) => { if (f[campo] && !lista.some(o => o.valor === f[campo])) f[campo] = ''; };
    const nomeDe = (lista, id) => (lista.find(x => x.id === id) || {}).nome || '';

    const cliente = unicas(linhas.flatMap(l => l.clientes.map(c => [this.norm(c), c])));
    const projeto = unicas(linhas.map(l => [l.projetoChave, l.projetoRotulo]));
    const departamento = unicas(linhas.map(l => [l.departamentoId, nomeDe(nomes.departamentos, l.departamentoId)]));
    manter('cliente', cliente); manter('projeto', projeto); manter('departamento', departamento);
    const noDepartamento = linhas.filter(l => !f.departamento || l.departamentoId === f.departamento);
    const equipa = unicas(noDepartamento.map(l => [l.equipaId, nomeDe(nomes.equipas, l.equipaId)]));
    manter('equipa', equipa);
    const requisitante = unicas(noDepartamento.filter(l => !f.equipa || l.equipaId === f.equipa)
      .map(l => [l.requisitanteChave, l.r.requisitanteNome || '—']));
    manter('requisitante', requisitante);
    return { filtros: f, cliente, projeto, departamento, equipa, requisitante };
  }
};
if (typeof module !== 'undefined') module.exports = ReservaHistorico;
