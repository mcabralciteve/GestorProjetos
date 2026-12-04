-- Precisa de supabase/seguranca_contas.sql, crm_fase1.sql e registo_comercial.sql.
-- Clientes do CRM para quem não tem acesso ao módulo "Comercial": reserva de viaturas e registo de horas comerciais.
--
-- O CRM continua legível só por quem tem acesso (as regras das tabelas não mudam). Estas funções devolvem, a qualquer
-- conta ativa, APENAS o mínimo para escolher um cliente:
--   viaturas_clientes()           todos os clientes: nome e localidade (nunca NIF, rua, contactos ou valores)
--   registo_comercial_opcoes()    só os da área (equipa) de quem pede: nome dos clientes e título e etapa das
--                                 oportunidades em curso (nunca valores nem contactos)
-- SÓ ACRESCENTA funções (não altera tabelas nem dados). Seguro de correr mais do que uma vez.

-- A localidade tirada da morada (texto livre): o que vem depois do código postal; se a morada for só o nome da terra,
-- é ela própria; se não der para saber, fica vazia (escreve-se à mão).
create or replace function public.viaturas_localidade(morada text)
returns text
language sql immutable set search_path = pg_catalog
as $$
  select coalesce(
    -- código postal português: "4750-757 Tamel"
    nullif(btrim(regexp_replace(substring(m from '\d{4}\s*[-–]\s*\d{3}[ ,]+(.*)$'), '\s*[,|]\s*Portugal[ .]*$', '', 'i'), ' ,|.-'), ''),
    -- outros códigos postais: "52070 Aachen"
    nullif(btrim(substring(m from '(?:^|[,|])\s*(?:[A-Z]{1,2}-)?\d{4,6}\s+([^,|0-9][^,|]*)'), ' .'), ''),
    -- só o nome da terra
    case when m !~ '[0-9,|]' and length(m) <= 40 then nullif(m, '') end,
    '')
  from (select btrim(coalesce(morada, '')) as m) as x;
$$;

create or replace function public.viaturas_clientes()
returns table (id uuid, nome text, localidade text)
language sql stable security definer set search_path = public
as $$
  select c.id, c.nome, public.viaturas_localidade(c.morada)
  from public.crm_contas c
  where public.app_conta_ativa() and c.estado <> 'inativo'
  order by lower(c.nome), c.id;
$$;

-- "A área está envolvida" = oportunidade em curso dessa área (ou com essa área num orçamento) ou projeto ativo da área.
create or replace function public.registo_comercial_opcoes()
returns jsonb
language sql stable security definer set search_path = public
as $$
  with eu as (
    select r.equipa_id from public.recursos r
    where r.auth_user_id = auth.uid() and r.equipa_id is not null and public.app_conta_ativa()
    limit 1
  ),
  ops as (
    select o.id, o.conta_id, o.titulo, e.nome as etapa
    from public.crm_oportunidades o
    join public.crm_etapas e on e.id = o.etapa_id and e.categoria = 'aberta'
    cross join eu
    where o.equipa_id = eu.equipa_id
      or exists (
        select 1 from public.crm_propostas p
        join public.crm_orcamentos oc on oc.proposta_id = p.id
        join public.crm_orc_areas a on a.orcamento_id = oc.id
        where p.oportunidade_id = o.id and a.equipa_id = eu.equipa_id)
  ),
  envolvidas as (
    select conta_id from ops
    union
    select p.conta_id from public.projetos p cross join eu
    where p.equipa_id = eu.equipa_id and p.ativo is not false and p.conta_id is not null
  )
  select jsonb_build_object(
    'contas', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome) order by lower(c.nome))
      from public.crm_contas c where c.id in (select conta_id from envolvidas)), '[]'::jsonb),
    'oportunidades', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'conta_id', o.conta_id, 'titulo', o.titulo, 'etapa', o.etapa) order by lower(o.titulo))
      from ops o), '[]'::jsonb));
$$;

revoke all on function public.viaturas_localidade(text) from public, anon;
revoke all on function public.viaturas_clientes() from public, anon;
revoke all on function public.registo_comercial_opcoes() from public, anon;
grant execute on function public.viaturas_localidade(text) to authenticated, service_role;
grant execute on function public.viaturas_clientes() to authenticated, service_role;
grant execute on function public.registo_comercial_opcoes() to authenticated, service_role;

notify pgrst, 'reload schema';
