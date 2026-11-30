-- ============================================================================
-- Horas do projeto = horas do orçamento
--
-- Sempre que um projeto (ligado a uma oportunidade do CRM) tem um orçamento com horas, são essas as horas do projeto. O
-- orçamento só é lido por quem tem acesso ao CRM, por isso as HORAS (descrição, pessoa e horas de cada linha — NUNCA
-- valores) são COPIADAS para o próprio projeto, onde o gestor de projeto as vê.
--
-- Acrescenta uma coluna a "projetos", funções e gatilhos. Não apaga nada.
--   projetos.orcamento_horas  { total, orcamentos: [{id, versao, estado}], linhas: [{descricao, recurso_id, horas, detalhe}] }
--                             vazio (null) = projeto sem orçamento com horas: as horas continuam a escrever-se à mão.
--
-- Que orçamento conta (por oportunidade ligada ao projeto; a mesma regra do valor no CRM): o validado; senão o da proposta
-- aceite ou, não havendo, da versão mais alta (propostas rejeitadas de fora); dentro dela, a versão mais alta não rejeitada.
-- Orçamentos sem horas não contam. Horas = consultoria + formação (preparação e sessão) + horas de deslocação.
--
-- ATENÇÃO: a última instrução ALTERA as horas dos projetos já existentes que têm orçamento. Seguro de correr mais do que
-- uma vez.
-- ============================================================================
alter table public.projetos add column if not exists orcamento_horas jsonb;

-- Número escrito num campo do orçamento ("12", "7,5"); o que não for número conta zero.
create or replace function public.orc_numero(p_texto text)
returns numeric
language sql immutable set search_path = public
as $$
  select case when replace(btrim(coalesce(p_texto, '')), ',', '.') ~ '^([0-9]+(\.[0-9]*)?|\.[0-9]+)$'
              then replace(btrim(p_texto), ',', '.')::numeric else 0 end
$$;

-- Só calcula (não grava): a cópia das horas que o projeto deve ter, ou null.
create or replace function public.projeto_calcular_horas_orcamento(p_projeto uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  with linhas as (
    select a.orcamento_id, a.ordem as ordem_area, a.id as area_id, l.ordem, l.id, l.descricao, l.recurso_id,
      round(case l.seccao
              when 'consultoria' then public.orc_numero(l.dados->>'horas')
              when 'deslocacao' then public.orc_numero(l.dados->>'horas')
              when 'formacao' then public.orc_numero(l.dados->>'horas_prep') + public.orc_numero(l.dados->>'horas_sessao')
              else 0 end, 2) as horas,
      case when l.seccao = 'formacao'
           then public.orc_numero(l.dados->>'horas_prep') || ' h de preparação + ' || public.orc_numero(l.dados->>'horas_sessao') || ' h de sessão'
           else '' end as detalhe
    from public.crm_oportunidades o
    join public.crm_propostas pr on pr.oportunidade_id = o.id
    join public.crm_orcamentos c on c.proposta_id = pr.id
    join public.crm_orc_areas a on a.orcamento_id = c.id
    join public.crm_orc_linhas l on l.area_id = a.id
    where o.projeto_id = p_projeto
  ),
  escolhidos as (
    select distinct on (o.id) o.id as oportunidade_id, c.id, c.versao, c.estado
    from public.crm_oportunidades o
    join public.crm_propostas pr on pr.oportunidade_id = o.id
    join public.crm_orcamentos c on c.proposta_id = pr.id
    where o.projeto_id = p_projeto
      and c.estado <> 'rejeitado' and (c.estado = 'validado' or pr.estado <> 'rejeitada')
      and exists (select 1 from linhas x where x.orcamento_id = c.id and x.horas > 0)
    order by o.id, (c.estado = 'validado') desc, (pr.estado = 'aceite') desc, pr.versao desc, c.versao desc, c.atualizado_em desc
  )
  select case when count(*) = 0 then null else jsonb_build_object(
    'total', sum(l.horas),
    'orcamentos', (select jsonb_agg(jsonb_build_object('id', e2.id, 'versao', e2.versao, 'estado', e2.estado) order by e2.oportunidade_id) from escolhidos e2),
    'linhas', jsonb_agg(jsonb_build_object('descricao', l.descricao, 'recurso_id', l.recurso_id, 'horas', l.horas, 'detalhe', l.detalhe)
                        order by e.oportunidade_id, l.ordem_area, l.area_id, l.ordem, l.id)
  ) end
  from escolhidos e
  join linhas l on l.orcamento_id = e.id and l.horas > 0
$$;

-- Grava no projeto a cópia e as horas. Sem orçamento com horas, a cópia fica vazia e as horas ficam como estavam.
create or replace function public.projeto_sincronizar_horas(p_projeto uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v jsonb;
begin
  if p_projeto is null then return; end if;
  v := public.projeto_calcular_horas_orcamento(p_projeto);
  update public.projetos
  set orcamento_horas = v, horas_vendidas = coalesce((v->>'total')::numeric, horas_vendidas)
  where id = p_projeto
    and (orcamento_horas is distinct from v or (v is not null and horas_vendidas is distinct from (v->>'total')::numeric));
end;
$$;

-- Enquanto houver orçamento, mandam as horas dele: uma cópia antiga em memória (ou uma edição) não as substitui.
create or replace function public.projeto_horas_prevalecem()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if new.orcamento_horas is not null then new.horas_vendidas := (new.orcamento_horas->>'total')::numeric; end if;
  return new;
end;
$$;
drop trigger if exists projeto_horas_prevalecem on public.projetos;
create trigger projeto_horas_prevalecem
  before update on public.projetos
  for each row execute function public.projeto_horas_prevalecem();

-- Gatilhos no CRM. Adiados para o fim da transação: gravar um orçamento apaga e volta a inserir as linhas, e só o estado
-- final interessa.
create or replace function public.projeto_horas_apos_orcamento()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_propostas uuid[] := '{}';
begin
  if tg_op <> 'DELETE' then v_propostas := v_propostas || new.proposta_id; end if;
  if tg_op <> 'INSERT' then v_propostas := v_propostas || old.proposta_id; end if;
  perform public.projeto_sincronizar_horas(o.projeto_id)
  from public.crm_propostas pr join public.crm_oportunidades o on o.id = pr.oportunidade_id
  where pr.id = any (v_propostas) and o.projeto_id is not null;
  return null;
end;
$$;

create or replace function public.projeto_horas_apos_proposta()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_oportunidades uuid[] := array[old.oportunidade_id];
begin
  if tg_op = 'UPDATE' then v_oportunidades := v_oportunidades || new.oportunidade_id; end if;
  perform public.projeto_sincronizar_horas(o.projeto_id)
  from public.crm_oportunidades o
  where o.id = any (v_oportunidades) and o.projeto_id is not null;
  return null;
end;
$$;

create or replace function public.projeto_horas_apos_oportunidade()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op <> 'DELETE' then perform public.projeto_sincronizar_horas(new.projeto_id); end if;
  if tg_op <> 'INSERT' then perform public.projeto_sincronizar_horas(old.projeto_id); end if;
  return null;
end;
$$;

drop trigger if exists projeto_horas_apos_orcamento on public.crm_orcamentos;
create constraint trigger projeto_horas_apos_orcamento
  after insert or update or delete on public.crm_orcamentos
  deferrable initially deferred
  for each row execute function public.projeto_horas_apos_orcamento();

drop trigger if exists projeto_horas_apos_proposta on public.crm_propostas;
create constraint trigger projeto_horas_apos_proposta
  after update of estado, versao, oportunidade_id or delete on public.crm_propostas
  deferrable initially deferred
  for each row execute function public.projeto_horas_apos_proposta();

drop trigger if exists projeto_horas_apos_oportunidade on public.crm_oportunidades;
create constraint trigger projeto_horas_apos_oportunidade
  after insert or update of projeto_id or delete on public.crm_oportunidades
  deferrable initially deferred
  for each row execute function public.projeto_horas_apos_oportunidade();

-- Só usadas internamente pela base de dados: ninguém as chama de fora.
revoke execute on function public.orc_numero(text) from public, anon, authenticated;
revoke execute on function public.projeto_calcular_horas_orcamento(uuid) from public, anon, authenticated;
revoke execute on function public.projeto_sincronizar_horas(uuid) from public, anon, authenticated;
revoke execute on function public.projeto_horas_prevalecem() from public, anon, authenticated;
revoke execute on function public.projeto_horas_apos_orcamento() from public, anon, authenticated;
revoke execute on function public.projeto_horas_apos_proposta() from public, anon, authenticated;
revoke execute on function public.projeto_horas_apos_oportunidade() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- Preenchimento inicial: ALTERA as horas dos projetos existentes ligados a uma oportunidade com orçamento.
select public.projeto_sincronizar_horas(p.id)
from public.projetos p
where exists (select 1 from public.crm_oportunidades o where o.projeto_id = p.id);
