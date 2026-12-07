-- CRM: nível "Só ver" por pessoa. Quem o tem lê o CRM como antes, mas não cria, altera nem apaga.
-- Só ACRESCENTA: uma coluna em "recursos" (false por omissão, ou seja, "Editar" como até aqui), uma função e
-- regras RESTRITIVAS que se somam às regras "crm_acesso" já existentes (não as substituem). Pode correr-se de novo.
-- Quem muda a coluna é só o Administrador (ver recursos_proteger, em seguranca_contas.sql). O Administrador edita sempre.
-- Correr depois de crm_fase1.sql, orcamentos_fase1.sql, previsao_oportunidades.sql e seguranca_contas.sql.

alter table public.recursos add column if not exists crm_so_ver boolean not null default false;
comment on column public.recursos.crm_so_ver is 'CRM em "Só ver": vê mas não altera. Não se aplica ao Administrador.';

create or replace function public.crm_pode_editar() returns boolean
language sql stable security definer set search_path = public as $$
  select public.crm_tem_acesso() and exists (
    select 1 from public.recursos r
    where r.auth_user_id = auth.uid() and (r.acesso = 'admin' or not r.crm_so_ver));
$$;
revoke execute on function public.crm_pode_editar() from public, anon;
grant execute on function public.crm_pode_editar() to authenticated, service_role;

do $$
declare
  t text;
begin
  foreach t in array array['crm_contas', 'crm_contactos', 'crm_oportunidades', 'crm_oportunidade_faturas', 'crm_propostas',
                           'crm_interacoes', 'crm_tarefas', 'crm_orcamentos', 'crm_orc_areas', 'crm_orc_linhas'] loop
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'crm_editar_inserir') then
      execute format('create policy crm_editar_inserir on public.%I as restrictive for insert with check ((select public.crm_pode_editar()))', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'crm_editar_alterar') then
      execute format('create policy crm_editar_alterar on public.%I as restrictive for update using ((select public.crm_pode_editar())) with check ((select public.crm_pode_editar()))', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'crm_editar_apagar') then
      execute format('create policy crm_editar_apagar on public.%I as restrictive for delete using ((select public.crm_pode_editar()))', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
