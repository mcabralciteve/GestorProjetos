-- ============================================================================
-- CRM: uma oportunidade só passa a "Ganha" com comprovativo (adjudicação, contrato ou fatura emitida)
-- — ou, em exceção, com um motivo e a confirmação de quem a passou, que fica registado.
--
-- SÓ ACRESCENTA: colunas novas em crm_oportunidades, uma tabela de histórico e um trigger. NÃO altera nenhum dado
-- existente: o trigger avalia apenas a PASSAGEM a Ganha (e alterações ao comprovativo), por isso as oportunidades que
-- já estão ganhas ficam como estão ("anterior à regra") e podem receber o comprovativo quando se quiser.
-- Precisa de crm_fase1.sql, previsao_oportunidades.sql e seguranca_contas.sql. Seguro de correr mais do que uma vez.
--
-- Quem e quando são escritos AQUI, no servidor (a partir da sessão), e nunca vêm do ecrã: não se podem falsificar.
-- Sem sessão de pessoa (SQL de manutenção, restauro de cópia de segurança) o trigger não intervém.
-- ============================================================================

alter table public.crm_oportunidades add column if not exists ganho_prova_tipo text;
alter table public.crm_oportunidades add column if not exists ganho_prova_ref text not null default '';
alter table public.crm_oportunidades add column if not exists ganho_prova_data date;
alter table public.crm_oportunidades add column if not exists ganho_excecao_motivo text not null default '';
alter table public.crm_oportunidades add column if not exists ganho_por_id uuid;
alter table public.crm_oportunidades add column if not exists ganho_por_nome text not null default '';
alter table public.crm_oportunidades add column if not exists ganho_em timestamptz;
alter table public.crm_oportunidades add column if not exists ganho_prova_por_nome text not null default '';
alter table public.crm_oportunidades add column if not exists ganho_prova_em timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'crm_oportunidades_ganho_prova_tipo_chk') then
    alter table public.crm_oportunidades add constraint crm_oportunidades_ganho_prova_tipo_chk
      check (ganho_prova_tipo is null or ganho_prova_tipo in ('adjudicacao', 'contrato', 'fatura', 'excecao'));
  end if;
end $$;

comment on column public.crm_oportunidades.ganho_prova_tipo is 'Comprovativo do ganho: adjudicacao | contrato | fatura | excecao (sem documento, com motivo). Nulo = ganha antes desta regra.';
comment on column public.crm_oportunidades.ganho_prova_ref is 'Ligação ao documento (adjudicação/contrato) ou nº da fatura.';
comment on column public.crm_oportunidades.ganho_por_nome is 'Quem passou a oportunidade a Ganha (escrito pelo servidor).';

-- Histórico: só acrescenta. Fica mesmo que a oportunidade seja eliminada (por isso sem chave estrangeira).
create table if not exists public.crm_ganho_log (
  id uuid primary key default gen_random_uuid(),
  oportunidade_id uuid not null,
  titulo text not null default '',
  evento text not null check (evento in ('ganha', 'prova_juntada', 'prova_alterada', 'reaberta')),
  prova_tipo text,
  prova_ref text not null default '',
  motivo text not null default '',
  por_nome text not null default '',
  por_recurso_id uuid,
  por_user_id uuid,
  em timestamptz not null default now()
);
create index if not exists crm_ganho_log_op_idx on public.crm_ganho_log(oportunidade_id, em);

alter table public.crm_ganho_log enable row level security;
drop policy if exists "crm_ler" on public.crm_ganho_log;
create policy "crm_ler" on public.crm_ganho_log for select using ((select public.crm_tem_acesso()));
-- Sem políticas de escrita: ninguém grava aqui a partir da aplicação. Só o trigger (security definer) acrescenta linhas.
revoke all on public.crm_ganho_log from anon, authenticated;
grant select on public.crm_ganho_log to authenticated;
grant all on public.crm_ganho_log to service_role;

create or replace function public.crm_oportunidade_ganho() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cat_nova text;
  cat_antiga text;
  v_recurso uuid;
  v_nome text;
  prova_valida boolean;
  evento text;
begin
  -- Sem sessão de pessoa (SQL de manutenção, restauro): não intervém.
  if auth.uid() is null then return new; end if;

  select categoria into cat_nova from public.crm_etapas where id = new.etapa_id;
  if tg_op = 'UPDATE' then select categoria into cat_antiga from public.crm_etapas where id = old.etapa_id; end if;
  cat_nova := coalesce(cat_nova, 'aberta');
  cat_antiga := coalesce(cat_antiga, 'aberta');

  select r.id, r.nome into v_recurso, v_nome from public.recursos r where r.auth_user_id = auth.uid() limit 1;
  v_nome := coalesce(nullif(btrim(v_nome), ''), 'Utilizador sem ficha');

  prova_valida := new.ganho_prova_tipo in ('adjudicacao', 'contrato', 'fatura') and length(btrim(coalesce(new.ganho_prova_ref, ''))) >= 3;

  if cat_nova = 'ganha' and (tg_op = 'INSERT' or cat_antiga <> 'ganha') then
    -- Passagem a Ganha: exige comprovativo, ou exceção com motivo.
    if prova_valida then
      new.ganho_prova_ref := btrim(new.ganho_prova_ref);
      new.ganho_prova_data := coalesce(new.ganho_prova_data, current_date);
      new.ganho_prova_por_nome := v_nome;
      new.ganho_prova_em := now();
    elsif new.ganho_prova_tipo = 'excecao' and length(btrim(coalesce(new.ganho_excecao_motivo, ''))) >= 15 then
      new.ganho_excecao_motivo := btrim(new.ganho_excecao_motivo);
      new.ganho_prova_ref := '';
      new.ganho_prova_data := null;
      new.ganho_prova_por_nome := '';
      new.ganho_prova_em := null;
    else
      raise exception 'Para marcar como Ganha é preciso juntar a adjudicação, o contrato ou uma fatura emitida — ou registar a exceção, com o motivo.'
        using errcode = 'check_violation';
    end if;
    new.ganho_por_id := v_recurso;
    new.ganho_por_nome := v_nome;
    new.ganho_em := now();
    insert into public.crm_ganho_log (oportunidade_id, titulo, evento, prova_tipo, prova_ref, motivo, por_nome, por_recurso_id, por_user_id)
      values (new.id, new.titulo, 'ganha', new.ganho_prova_tipo, new.ganho_prova_ref, new.ganho_excecao_motivo, v_nome, v_recurso, auth.uid());

  elsif cat_nova = 'ganha' then
    -- Já era Ganha. Quem e quando não se mexem; o comprovativo só se junta ou corrige com um comprovativo válido.
    new.ganho_por_id := old.ganho_por_id;
    new.ganho_por_nome := old.ganho_por_nome;
    new.ganho_em := old.ganho_em;
    if prova_valida and (new.ganho_prova_tipo is distinct from old.ganho_prova_tipo
                         or btrim(new.ganho_prova_ref) is distinct from old.ganho_prova_ref
                         or new.ganho_prova_data is distinct from old.ganho_prova_data) then
      evento := case when old.ganho_prova_tipo is null or old.ganho_prova_tipo = 'excecao' then 'prova_juntada' else 'prova_alterada' end;
      new.ganho_prova_ref := btrim(new.ganho_prova_ref);
      new.ganho_prova_data := coalesce(new.ganho_prova_data, current_date);
      new.ganho_prova_por_nome := v_nome;
      new.ganho_prova_em := now();
      new.ganho_excecao_motivo := old.ganho_excecao_motivo;   -- a exceção anterior fica no registo
      insert into public.crm_ganho_log (oportunidade_id, titulo, evento, prova_tipo, prova_ref, motivo, por_nome, por_recurso_id, por_user_id)
        values (new.id, new.titulo, evento, new.ganho_prova_tipo, new.ganho_prova_ref, '', v_nome, v_recurso, auth.uid());
    else
      new.ganho_prova_tipo := old.ganho_prova_tipo;
      new.ganho_prova_ref := old.ganho_prova_ref;
      new.ganho_prova_data := old.ganho_prova_data;
      new.ganho_excecao_motivo := old.ganho_excecao_motivo;
      new.ganho_prova_por_nome := old.ganho_prova_por_nome;
      new.ganho_prova_em := old.ganho_prova_em;
    end if;

  else
    -- Não está Ganha. Se acabou de ser reaberta, regista-se e limpa-se o estado atual (o histórico fica).
    if tg_op = 'UPDATE' and cat_antiga = 'ganha' then
      insert into public.crm_ganho_log (oportunidade_id, titulo, evento, prova_tipo, prova_ref, motivo, por_nome, por_recurso_id, por_user_id)
        values (new.id, new.titulo, 'reaberta', old.ganho_prova_tipo, old.ganho_prova_ref, old.ganho_excecao_motivo, v_nome, v_recurso, auth.uid());
    end if;
    new.ganho_prova_tipo := null;
    new.ganho_prova_ref := '';
    new.ganho_prova_data := null;
    new.ganho_excecao_motivo := '';
    new.ganho_por_id := null;
    new.ganho_por_nome := '';
    new.ganho_em := null;
    new.ganho_prova_por_nome := '';
    new.ganho_prova_em := null;
  end if;
  return new;
end $$;

drop trigger if exists crm_oportunidade_ganho_trg on public.crm_oportunidades;
create trigger crm_oportunidade_ganho_trg before insert or update on public.crm_oportunidades
  for each row execute function public.crm_oportunidade_ganho();

notify pgrst, 'reload schema';
