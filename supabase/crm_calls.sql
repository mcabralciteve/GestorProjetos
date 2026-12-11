-- Calls de financiamento + Radar (Interesses de I&D, Fase 2).
-- Uma call é um aviso/concurso (nacional ou europeu) registado à mão. A app cruza-a com os interesses de I&D em aberto
-- (temas, âmbito, TRL, região, dimensão) e mostra as empresas compatíveis; aqui guarda-se só o que as PESSOAS decidem
-- sobre cada par call × interesse (a contactar, contactada, interessada, confirmada, descartada). Confirmar pode criar
-- uma oportunidade de I&D, que fica ligada à call (crm_oportunidades.call_id).
--
-- Acesso: como o resto do CRM — lê quem tem acesso (crm_tem_acesso), altera quem pode editar (crm_pode_editar).
-- SÓ ACRESCENTA: 2 tabelas e 1 coluna vazia (crm_oportunidades.call_id). Não altera nem apaga dados existentes.
-- Pode correr-se de novo. Correr depois de crm_interesses.sql.

create table if not exists public.crm_calls (
  id uuid primary key default gen_random_uuid(),
  programa text not null default '',
  referencia text not null default '',
  titulo text not null,
  entidade text not null default '',
  ambito text not null default 'nacional' check (ambito in ('nacional', 'europeu')),
  -- Região NUTS II a que o aviso se limita ('' = todo o país / sem restrição).
  regiao text not null default '',
  data_abertura date,
  data_fecho date,
  dotacao numeric,
  taxa_apoio numeric check (taxa_apoio is null or (taxa_apoio >= 0 and taxa_apoio <= 100)),
  tema_ids uuid[] not null default '{}',
  trl_min int check (trl_min between 1 and 9),
  trl_max int check (trl_max between 1 and 9),
  tipo_acao text not null default '',
  exige_consorcio boolean not null default false,
  so_pme boolean not null default false,
  ligacao text not null default '',
  resumo text not null default '',
  notas text not null default '',
  arquivada boolean not null default false,
  fonte text not null default 'manual',
  responsavel_id uuid references public.recursos(id) on delete set null,
  criado_por uuid references public.recursos(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists crm_calls_fecho_idx on public.crm_calls(data_fecho);
create index if not exists crm_calls_temas_idx on public.crm_calls using gin (tema_ids);

create table if not exists public.crm_call_correspondencias (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.crm_calls(id) on delete cascade,
  interesse_id uuid not null references public.crm_interesses(id) on delete cascade,
  estado text not null check (estado in ('a_contactar', 'contactada', 'interessada', 'confirmada', 'descartada')),
  notas text not null default '',
  oportunidade_id uuid references public.crm_oportunidades(id) on delete set null,
  atualizado_por uuid references public.recursos(id) on delete set null,
  atualizado_em timestamptz not null default now(),
  unique (call_id, interesse_id)
);
create index if not exists crm_call_corr_interesse_idx on public.crm_call_correspondencias(interesse_id);

-- A oportunidade nascida de uma call fica ligada a ela.
alter table public.crm_oportunidades add column if not exists call_id uuid references public.crm_calls(id) on delete set null;

alter table public.crm_calls enable row level security;
alter table public.crm_call_correspondencias enable row level security;
do $$
declare t text;
begin
  foreach t in array array['crm_calls', 'crm_call_correspondencias'] loop
    execute format('drop policy if exists crm_ler on public.%I', t);
    execute format('drop policy if exists crm_inserir on public.%I', t);
    execute format('drop policy if exists crm_alterar on public.%I', t);
    execute format('drop policy if exists crm_apagar on public.%I', t);
    execute format('create policy crm_ler on public.%I for select using ((select public.crm_tem_acesso()))', t);
    execute format('create policy crm_inserir on public.%I for insert with check ((select public.crm_pode_editar()))', t);
    execute format('create policy crm_alterar on public.%I for update using ((select public.crm_pode_editar())) with check ((select public.crm_pode_editar()))', t);
    execute format('create policy crm_apagar on public.%I for delete using ((select public.crm_pode_editar()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
