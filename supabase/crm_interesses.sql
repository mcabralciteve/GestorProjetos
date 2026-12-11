-- Interesses de I&D (Fase 1): manifestações de vontade de clientes para projetos de I&D / candidaturas.
-- Um interesse é um registo leve, ANTES do funil (sem etapa nem valor): "esta empresa quer fazer I&D",
-- "tem esta necessidade, mas só investe com apoio", "quer entrar nesta call". Classifica-se por temas para,
-- mais tarde (Fase 2), cruzar com as calls de financiamento.
--
-- Quem pode o quê (regras na base de dados):
--   * QUALQUER conta ativa regista interesses (quem visita empresas nem sempre tem CRM) e vê/edita os que registou
--     ou de que é responsável. Sem CRM não liga contactos nem oportunidades (não os pode ver).
--   * Quem tem CRM (crm_tem_acesso) vê todos; quem pode editar o CRM (crm_pode_editar) altera todos.
--   * Temas: todos leem (para classificar), só o Administrador altera.
-- SÓ ACRESCENTA (2 tabelas, 1 função, regras, temas iniciais). Não altera tabelas nem dados existentes.
-- Pode correr-se de novo. Correr depois de crm_fase1.sql, crm_so_ver.sql e seguranca_contas.sql.

-- ---------- A pessoa (recurso) da sessão ----------
create or replace function public.crm_meu_recurso_id() returns uuid
language sql stable security definer set search_path = public as $$
  select r.id from public.recursos r where r.auth_user_id = auth.uid() limit 1;
$$;
revoke execute on function public.crm_meu_recurso_id() from public, anon;
grant execute on function public.crm_meu_recurso_id() to authenticated, service_role;

-- ---------- Temas de I&D (lista parametrizável) ----------
create table if not exists public.crm_temas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  ordem int not null default 0,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- ---------- Interesses ----------
create table if not exists public.crm_interesses (
  id uuid primary key default gen_random_uuid(),
  -- A empresa: uma conta do CRM, ou só o nome (empresa que ainda não está no CRM).
  conta_id uuid references public.crm_contas(id) on delete restrict,
  empresa_nome text not null default '',
  contacto_id uuid references public.crm_contactos(id) on delete set null,
  contacto_nome text not null default '',
  titulo text not null,
  descricao text not null default '',
  natureza text not null default 'quer_id'
    check (natureza in ('quer_id', 'necessidade_condicionada', 'call_concreta')),
  condicao_investimento text not null default 'a_avaliar'
    check (condicao_investimento in ('proprio', 'so_com_apoio', 'a_avaliar')),
  -- Temas: lista de crm_temas.id (um tema não se apaga quando está em uso: desativa-se).
  tema_ids uuid[] not null default '{}',
  maturidade text not null default 'ideia'
    check (maturidade in ('ideia', 'necessidade_definida', 'projeto_desenhado')),
  trl int check (trl between 1 and 9),
  ambito text not null default 'indiferente' check (ambito in ('nacional', 'europeu', 'indiferente')),
  investimento_faixa text not null default ''
    check (investimento_faixa in ('', 'ate_100k', '100k_500k', '500k_1m', 'mais_1m')),
  horizonte text not null default '' check (horizonte in ('', 'ate_6m', '6_12m', 'mais_12m')),
  call_referencia text not null default '',
  origem text not null default 'visita' check (origem in ('visita', 'reuniao', 'evento', 'email', 'chamada', 'outro')),
  data_registo date not null default current_date,
  equipa_id uuid references public.equipas(id) on delete set null,
  responsavel_id uuid references public.recursos(id) on delete set null,
  rever_em date,
  estado text not null default 'aberto' check (estado in ('aberto', 'convertido', 'arquivado')),
  oportunidade_id uuid references public.crm_oportunidades(id) on delete set null,
  notas text not null default '',
  criado_por uuid references public.recursos(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint crm_interesses_empresa check (conta_id is not null or btrim(empresa_nome) <> '')
);
create index if not exists crm_interesses_conta_idx on public.crm_interesses(conta_id);
create index if not exists crm_interesses_resp_idx on public.crm_interesses(responsavel_id, estado);
create index if not exists crm_interesses_temas_idx on public.crm_interesses using gin (tema_ids);

-- ---------- Regras de acesso ----------
alter table public.crm_temas enable row level security;
alter table public.crm_interesses enable row level security;

drop policy if exists crm_temas_ler on public.crm_temas;
drop policy if exists crm_temas_admin on public.crm_temas;
create policy crm_temas_ler on public.crm_temas for select using ((select public.app_conta_ativa()));
create policy crm_temas_admin on public.crm_temas for all using ((select public.crm_e_admin())) with check ((select public.crm_e_admin()));

drop policy if exists crm_interesses_ler on public.crm_interesses;
drop policy if exists crm_interesses_inserir on public.crm_interesses;
drop policy if exists crm_interesses_alterar on public.crm_interesses;
drop policy if exists crm_interesses_apagar on public.crm_interesses;
create policy crm_interesses_ler on public.crm_interesses for select using (
  (select public.crm_tem_acesso())
  or ((select public.app_conta_ativa()) and (criado_por = (select public.crm_meu_recurso_id())
                                             or responsavel_id = (select public.crm_meu_recurso_id()))));
-- Sem poder editar o CRM: só em nome próprio (contactos/oportunidades: ver o gatilho abaixo).
create policy crm_interesses_inserir on public.crm_interesses for insert with check (
  (select public.crm_pode_editar())
  or ((select public.app_conta_ativa()) and criado_por = (select public.crm_meu_recurso_id())));
create policy crm_interesses_alterar on public.crm_interesses for update using (
  (select public.crm_pode_editar())
  or ((select public.app_conta_ativa()) and (criado_por = (select public.crm_meu_recurso_id())
                                             or responsavel_id = (select public.crm_meu_recurso_id()))))
with check (
  (select public.crm_pode_editar())
  or ((select public.app_conta_ativa()) and (criado_por = (select public.crm_meu_recurso_id())
                                             or responsavel_id = (select public.crm_meu_recurso_id())))));
create policy crm_interesses_apagar on public.crm_interesses for delete using (
  (select public.crm_pode_editar())
  or ((select public.app_conta_ativa()) and criado_por = (select public.crm_meu_recurso_id())));

-- Quem não pode editar o CRM não liga (nem desliga) contactos e oportunidades, que não consegue ver: ao criar ficam
-- vazios; ao alterar mantêm-se os que lá estavam (posto por quem tem CRM). Também não muda o autor.
create or replace function public.crm_interesses_proteger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Sem sessão (SQL Editor, restauro de cópias): não é uma pessoa a usar a app.
  if auth.uid() is null or public.crm_pode_editar() then return new; end if;
  if tg_op = 'INSERT' then
    new.contacto_id := null;
    new.oportunidade_id := null;
  else
    new.contacto_id := old.contacto_id;
    new.oportunidade_id := old.oportunidade_id;
    new.criado_por := old.criado_por;
  end if;
  return new;
end $$;
revoke execute on function public.crm_interesses_proteger() from public, anon;
drop trigger if exists crm_interesses_proteger on public.crm_interesses;
create trigger crm_interesses_proteger before insert or update on public.crm_interesses
  for each row execute function public.crm_interesses_proteger();

grant select, insert, update, delete on public.crm_temas to authenticated, service_role;
grant select, insert, update, delete on public.crm_interesses to authenticated, service_role;

-- ---------- Temas iniciais (só se a lista estiver vazia; o Administrador ajusta em Configurações → Funil CRM) ----------
insert into public.crm_temas (nome, ordem)
select t.nome, t.ordem from (values
  ('Economia circular e reciclagem', 1),
  ('Sustentabilidade e ecodesign', 2),
  ('Descarbonização e eficiência energética', 3),
  ('Água e efluentes', 4),
  ('Química verde e substâncias perigosas', 5),
  ('Bioeconomia e materiais de base biológica', 6),
  ('Materiais avançados e novas fibras', 7),
  ('Têxteis técnicos e funcionais', 8),
  ('Têxteis inteligentes e wearables', 9),
  ('Saúde, bem-estar e têxteis médicos', 10),
  ('Proteção pessoal (EPI)', 11),
  ('Processos produtivos e acabamentos', 12),
  ('Digitalização, IA e Indústria 4.0', 13),
  ('Rastreabilidade e passaporte digital do produto', 14),
  ('Design e moda', 15)
) as t(nome, ordem)
where not exists (select 1 from public.crm_temas);

notify pgrst, 'reload schema';
