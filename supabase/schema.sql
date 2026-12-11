-- ============================================================================
-- GestorProjetos — esquema da base de dados (Supabase / Postgres)
-- ============================================================================
-- Como aplicar: Supabase Dashboard -> SQL Editor -> New query -> cola este
-- ficheiro inteiro -> Run. Pode ser corrido de novo em segurança (usa
-- "if not exists" / "or replace" em todo o lado), incluindo a migração
-- pontual de "profiles" para "recursos" mais abaixo (só corre uma vez).
--
-- Modelo: todas as tabelas ficam acessíveis a qualquer utilizador autenticado
-- (ler + escrever tudo) — é a opção "por agora todos veem/editam tudo".
-- Mais tarde dá para apertar isto por projeto/equipa sem mudar a estrutura,
-- só as políticas de RLS abaixo.
-- ============================================================================

-- ---------- Equipas ----------
-- "unidade" (Área/Unidade) é sinónimo do nome da equipa — não é uma coluna à parte, usa-se
-- sempre equipas.nome (DCS, ROB, DPC, etc. já SÃO as unidades/áreas). "departamento" é um nível
-- acima da Área — várias equipas/áreas podem pertencer ao mesmo departamento — e é esse o valor
-- que sai impresso no Mapa de Despesas da Reserva de Viatura (campo "Área/Unidade" do formulário
-- em papel refere-se, na prática, ao Departamento, não à Área/equipa). "diretor" é sempre o
-- diretor DESSA área — usado como "Chefia" (obrigatória) no mesmo formulário. "diretor" e
-- "departamento" já vêm com o valor de hoje por omissão só para poupar trabalho ao Administrador
-- ao criar equipas novas (continuam editáveis); "team_leader" fica sem omissão — é mesmo por
-- equipa, sem valor razoável para adivinhar à partida. Sem valor conhecido para "departamento" da
-- equipa DCS já existente — fica em branco, o Administrador preenche em Configurações → Pessoas.
create table if not exists public.equipas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  departamento text not null default '',
  team_leader text not null default '',
  diretor text not null default 'João Oliveira'
);
alter table public.equipas drop column if exists unidade;
alter table public.equipas add column if not exists departamento text not null default '';
alter table public.equipas add column if not exists team_leader text not null default '';
alter table public.equipas add column if not exists diretor text not null default 'João Oliveira';
-- A equipa DCS já existia antes destas colunas — a omissão da coluna já lhe deu o Diretor certo ao
-- adicionar a coluna, só falta o Team Leader (sem omissão nenhuma a dar).
update public.equipas set team_leader = 'Milton Cabral' where nome = 'DCS' and team_leader = '';

-- ---------- Recursos (pessoas) ----------
-- Tabela única para todas as pessoas: consultores/gestores puramente de custo/capacidade (sem
-- conta) e utilizadores da plataforma (com conta) são a MESMA linha — não há uma tabela de
-- "utilizadores" à parte. "auth_user_id" fica vazio enquanto a pessoa não cria conta; assim que
-- cria (ver handle_new_user), liga-se sozinho por email. "acesso" só é relevante para quem já tem
-- conta (admin/user); "papel" é o cargo/função da pessoa (texto livre, ex.: "Dev", "PM").
create table if not exists public.recursos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  email text not null default '',
  papel text not null default '',
  equipa_id uuid references public.equipas(id) on delete set null,
  preco_custo numeric not null default 0,
  preco_venda numeric not null default 0,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  acesso text not null default 'user' check (acesso in ('admin', 'user'))
);

alter table public.recursos add column if not exists email text not null default '';
alter table public.recursos add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;
alter table public.recursos add column if not exists acesso text not null default 'user';
alter table public.recursos drop constraint if exists recursos_acesso_check;
alter table public.recursos add constraint recursos_acesso_check check (acesso in ('admin', 'user'));

-- "equipas.lider_id" substitui "team_leader" (texto livre, acima) por uma referência real a
-- recursos — só texto não dava para usar em permissões (o mesmo problema de "casar por nome" já
-- resolvido para tarefas/registos nesta app: um team_leader que mude de nome perdia a associação).
-- "team_leader" fica na tabela, sem ser lido pela app a partir de agora, só para não perder o
-- histórico do que lá estava. Backfill automático: só resolve os casos em que o nome já bate certo
-- com um recurso existente; os que não baterem ficam por preencher — o Administrador atribui à mão
-- em Configurações → Pessoas → Equipas.
alter table public.equipas add column if not exists lider_id uuid references public.recursos(id) on delete set null;
update public.equipas eq set lider_id = r.id
  from public.recursos r
  where eq.lider_id is null and eq.team_leader <> '' and r.nome = eq.team_leader;

-- ---------- Histórico de equipa de cada recurso ----------
-- "recursos.equipa_id" só guarda a equipa ATUAL — sem isto, um projeto que atravesse a mudança de
-- equipa de um consultor via essa mudança "reescrever" retroativamente as horas antigas dele para a
-- equipa nova (grave para o Acompanhamento Financeiro por equipa/departamento, que reparte proveito
-- reconhecido/faturado pelas horas de cada equipa: as contas passavam a bater mal a partir do dia
-- da mudança). Uma linha por período: data_fim NULL = ainda em vigor. data_inicio NULL = "desde
-- sempre" (só a primeira linha de cada pessoa, criada automaticamente na primeira mudança de
-- equipa registada depois desta tabela existir — ver App.registarMudancaEquipa/
-- equipaIdDoRecursoEm). Pessoas que nunca mudaram de equipa não têm nenhuma linha aqui: assume-se
-- que sempre estiveram na equipa atual (não há como saber melhor sem este histórico).
create table if not exists public.historico_equipas (
  id uuid primary key default gen_random_uuid(),
  recurso_id uuid not null references public.recursos(id) on delete cascade,
  equipa_id uuid references public.equipas(id) on delete set null,
  data_inicio date,
  data_fim date
);
create index if not exists historico_equipas_recurso_id_idx on public.historico_equipas(recurso_id);

-- ---------- Departamentos ----------
-- Um departamento agrupa várias equipas ("unidades") — uma unidade só pode pertencer a UM
-- departamento (equipas.departamento_id). Cada departamento tem um Diretor (recursos.id), com
-- acesso equivalente a admin mas só dentro do seu departamento (ver App.souDiretorDe/
-- recursosDaMinhaLideranca — um Diretor é tratado como "líder" de todas as equipas do seu
-- departamento ao mesmo tempo). Antes disto, "departamento" e "diretor" eram só texto livre POR
-- EQUIPA (podiam divergir entre equipas do "mesmo" departamento, sem ligação nenhuma a um login) —
-- a partir de agora são uma entidade própria, com referência real.
create table if not exists public.departamentos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  diretor_id uuid references public.recursos(id) on delete set null
);
-- Backfill automático a partir do texto livre já existente: um departamento novo por cada nome
-- distinto (não vazio) em equipas.departamento; o diretor só fica preenchido quando o texto já
-- bate certo com um recurso existente — os restantes casos, o Administrador atribui à mão no novo
-- ecrã "Departamentos" (Configurações → Pessoas).
insert into public.departamentos (nome)
select distinct eq.departamento from public.equipas eq
where eq.departamento <> '' and not exists (
  select 1 from public.departamentos d where d.nome = eq.departamento
);
update public.departamentos d set diretor_id = r.id
from public.equipas eq
join public.recursos r on r.nome = eq.diretor
where d.diretor_id is null and eq.departamento = d.nome and eq.diretor <> '';

alter table public.equipas add column if not exists departamento_id uuid references public.departamentos(id) on delete set null;
update public.equipas eq set departamento_id = d.id
  from public.departamentos d
  where eq.departamento_id is null and eq.departamento = d.nome;

-- ---------- Feriados ----------
create table if not exists public.feriados (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  descricao text not null default ''
);

-- ---------- Ausências ----------
create table if not exists public.ausencias (
  id uuid primary key default gen_random_uuid(),
  recurso_id uuid not null references public.recursos(id) on delete cascade,
  data_inicio date not null,
  data_fim date not null,
  tipo text not null default 'Férias',
  notas text not null default ''
);
-- Aprovação: uma ausência criada pela própria pessoa nasce "pendente" (só o Team Leader/Diretor/
-- Administrador aprova); criada por quem já a pode aprovar nasce "aprovada" — ver App.adicionarAusencia.
-- Registos anteriores a esta coluna ficam "aprovada" (já contavam como indisponibilidade, sem passar
-- por nenhum pedido — não faz sentido pedirem-se a si próprios agora).
alter table public.ausencias add column if not exists estado text not null default 'aprovada';
alter table public.ausencias drop constraint if exists ausencias_estado_check;
alter table public.ausencias add constraint ausencias_estado_check check (estado in ('pendente','aprovada','rejeitada'));
alter table public.ausencias add column if not exists criado_por uuid references public.recursos(id) on delete set null;
alter table public.ausencias add column if not exists decidido_por uuid references public.recursos(id) on delete set null;
alter table public.ausencias add column if not exists decidido_em timestamptz;
alter table public.ausencias add column if not exists motivo_rejeicao text not null default '';

-- ---------- Projetos ----------
create table if not exists public.projetos (
  id uuid primary key default gen_random_uuid(),
  id_interno text not null default '',
  nome text not null,
  cliente text not null default '',
  descricao text not null default '',
  data_inicio date,
  data_fim date,
  horas_vendidas numeric not null default 0,
  valor_vendido numeric not null default 0,
  estado text not null default 'Por iniciar',
  gestor_id uuid references public.recursos(id) on delete set null, -- gestor de projeto, atribuído pelo administrador
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table public.projetos add column if not exists gestor_id uuid references public.recursos(id) on delete set null;
-- Vários gestores por projeto (ver supabase/projeto_gestores.sql): lista de ids de "recursos", o primeiro
-- é o principal e fica também em gestor_id.
alter table public.projetos add column if not exists gestor_ids jsonb not null default '[]'::jsonb;
-- Suspender/fechar um projeto (só o Administrador — ver App.possoEditarProjeto/atualizarProjetoAtivo):
-- congela-o para toda a gente (ninguém edita tarefas/faturas/next steps nem regista horas nele, e
-- as suas tarefas deixam de contar para a Capacidade/Alocações de quem lá está), sem o eliminar nem
-- mexer no campo "estado" (que continua a descrever a fase do projeto, coisas diferentes).
alter table public.projetos add column if not exists ativo boolean not null default true;
-- Equipa "dona" do projeto (editável, só Administrador — ver App.renderGestorConsultores) — usada
-- só para pré-selecionar Departamento/Equipa no modal "Associar consultores" (ver
-- App.abrirModalRecursos), para não ter de se escolher isso à mão sempre que se associa alguém.
-- Todos os projetos já existentes arrancam associados à equipa "DCS" (pedido explícito do
-- utilizador); ajusta manualmente os que não forem mesmo dessa equipa, no cartão "Dados do
-- Projeto" do Gantt. Se a equipa "DCS" não existir com este nome exato, a atualização abaixo não
-- faz nada (fica null em todos, tal como ficaria sem esta migração).
alter table public.projetos add column if not exists equipa_id uuid references public.equipas(id) on delete set null;
update public.projetos set equipa_id = (select id from public.equipas where nome = 'DCS' limit 1)
where equipa_id is null;

-- Tipo da referência (id_interno): 'giaf' = referência do sistema de faturação (escrita à mão);
-- 'interno' = projeto sem GIAF, com código gerado pela app (INT-AAAA-NNN). Os 6 internos que já
-- existiam (2026/001 a 2026/006) são marcados 'interno' UMA ÚNICA VEZ — só na execução que cria a
-- coluna — para correr este ficheiro outra vez nunca repor o tipo de um projeto entretanto mudado.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'projetos' and column_name = 'tipo_referencia') then
    alter table public.projetos add column tipo_referencia text not null default 'giaf' check (tipo_referencia in ('giaf', 'interno'));
    update public.projetos set tipo_referencia = 'interno'
    where id_interno in ('2026/001', '2026/002', '2026/003', '2026/004', '2026/005', '2026/006');
  end if;
end $$;

-- Consultor de um projeto não é uma lista à parte: é quem já tem o recurso ligado ao seu login
-- atribuído a alguma tarefa desse projeto (tabela "tarefa_recursos" já cobre isso).
drop table if exists public.projeto_consultores;

-- ---------- Tarefas ----------
-- "ordem" guarda a posição da tarefa na lista (a app usa-a para saber a ordem das tarefas-irmãs no
-- Gantt) — sem isto, o Postgres pode devolver as linhas por qualquer ordem física, que não reflete
-- reordenações feitas na app (Subir/Descer/Indentar/Promover não mudam nenhuma outra coluna).
create table if not exists public.tarefas (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references public.projetos(id) on delete cascade,
  parent_id uuid references public.tarefas(id) on delete cascade,
  nome text not null,
  inicio date not null,
  fim date not null,
  progresso int not null default 0,
  ordem int not null default 0,
  -- predecessoras guardadas como jsonb: [{"id": "<uuid da tarefa predecessora>", "tipo": "FS", "atraso": 0}, ...]
  predecessores jsonb not null default '[]'::jsonb
);
create index if not exists tarefas_projeto_id_idx on public.tarefas(projeto_id);
create index if not exists tarefas_parent_id_idx on public.tarefas(parent_id);

alter table public.tarefas add column if not exists ordem int not null default 0;
-- Formatação do rótulo no Gantt/tabela — só o nome inteiro (negrito/itálico/cor), não texto rico
-- dentro do nome.
alter table public.tarefas add column if not exists negrito boolean not null default false;
alter table public.tarefas add column if not exists italico boolean not null default false;
alter table public.tarefas add column if not exists cor text;

-- ---------- Alocação de recursos a tarefas (substitui "recursoIds" + "alocacoesHoras") ----------
create table if not exists public.tarefa_recursos (
  tarefa_id uuid not null references public.tarefas(id) on delete cascade,
  recurso_id uuid not null references public.recursos(id) on delete cascade,
  horas numeric, -- null = tempo inteiro (calculado a partir da duração da tarefa), como hoje na app
  primary key (tarefa_id, recurso_id)
);

-- ---------- Faturas ----------
create table if not exists public.faturas (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references public.projetos(id) on delete cascade,
  data_prevista date,
  tipo text not null default 'percentagem',
  percentagem numeric not null default 0,
  valor numeric not null default 0,
  emitida boolean not null default false,
  data_emissao date,
  emitido_por text not null default '',
  numero_registo text not null default ''
);
create index if not exists faturas_projeto_id_idx on public.faturas(projeto_id);

-- ---------- Registos de horas ----------
-- "user_id" substitui todo o fluxo de email/Power Automate: o registo já fica associado a quem
-- tem sessão iniciada no momento em que o submete.
create table if not exists public.registos (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  pessoa text not null,
  projeto_id uuid references public.projetos(id) on delete set null,
  projeto_id_interno text not null default '',
  projeto_nome text not null default '',
  tarefa_nome text not null default '',
  horas numeric not null,
  notas text not null default '',
  origem text not null default 'app',
  user_id uuid references auth.users(id) on delete set null,
  submetido_em timestamptz not null default now()
);
create index if not exists registos_projeto_id_idx on public.registos(projeto_id);
-- Cliente do projeto associado, copiado tal como projeto_nome/projeto_id_interno (denormalizado,
-- não é uma referência viva) — segue sempre o Projeto escolhido, nunca se edita à parte.
alter table public.registos add column if not exists cliente text not null default '';
-- Referência direta à tarefa (além de "tarefa_nome", que fica para pessoas/mostra) — usada para
-- somar com confiança "quantas horas já foram registadas nesta tarefa" (ver
-- Capacidade.horasRestantesTarefa/App.horasJaRegistadasTarefa), sem depender de o nome nunca mudar.
-- Nula em registos anteriores a este campo — para esses, o cálculo cai para trás no nome + projeto.
alter table public.registos add column if not exists tarefa_id uuid references public.tarefas(id) on delete set null;

-- ---------- Tipos de Trabalho (Registo do Dia) ----------
-- Categorias de como uma pessoa gasta o seu tempo, além de "Projeto" — que NÃO é uma linha desta
-- tabela: é um tipo especial tratado só no lado do cliente (App.TIPO_TRABALHO_PROJETO), sempre
-- disponível, correspondendo a tipo_trabalho_id = null em "registos" (o mesmo que já significava
-- "registo num projeto" antes desta tabela existir — por isso nenhum registo antigo precisa de
-- migração). Esta tabela só guarda os OUTROS tipos (Ausência justificada, Formação interna, etc.),
-- geridos pelo Administrador no separador "Tipos de Trabalho".
create table if not exists public.tipos_trabalho (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  cor text not null default '#64748b',
  ativo boolean not null default true,
  ordem int not null default 0
);
-- Semente inicial (só insere se a tabela ainda estiver vazia — não repõe tipos entretanto apagados
-- ou renomeados pelo Administrador).
insert into public.tipos_trabalho (nome, cor, ordem)
select * from (values
  ('Ausência justificada', '#f59e0b', 0),
  ('Formação interna', '#10b981', 1),
  ('Atividade comercial', '#8b5cf6', 2),
  ('Administrativo/Interno', '#64748b', 3)
) as seed(nome, cor, ordem)
where not exists (select 1 from public.tipos_trabalho);
-- Um tipo com cria_ausencia=true não gera uma linha em "registos" (nunca pede horas/projeto): o
-- Registo do Dia cria/atualiza, por baixo, uma linha em "ausencias" (a mesma tabela que a
-- Capacidade já lê) com um período de dias em vez de uma duração — ver App.abrirModalBlocoDia
-- (campo tipo.criaAusencia) e App.abrirModalAusenciaDia. Nenhum tipo vem com isto ligado por
-- omissão — o Administrador ativa-o nos que fizerem sentido (ex.: "Ausência justificada", ou um
-- tipo novo "Férias"/"Baixa").
alter table public.tipos_trabalho add column if not exists cria_ausencia boolean not null default false;

-- Nulo = "Projeto" (ver nota acima). Preenchido = uma das linhas de tipos_trabalho.
alter table public.registos add column if not exists tipo_trabalho_id uuid references public.tipos_trabalho(id) on delete set null;

-- ---------- Acompanhamento: pontos de situação e next steps por projeto ----------
-- Pontos de situação: só o Administrador cria/edita/apaga (registados numa reunião com o Gestor).
-- Next steps: Administrador e Gestor do projeto podem criar (sempre associados a uma sessão de
-- ponto de situação, com um consultor do projeto como responsável); cada um só edita/apaga os que
-- criou, exceto o Administrador que pode editar/apagar qualquer um. Visível só para Administrador
-- + Gestor desse projeto — a app trata a visibilidade e a autoria, não há RLS reforçado (mesma
-- decisão do resto do esquema).
create table if not exists public.pontos_situacao (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references public.projetos(id) on delete cascade,
  data date not null default current_date,
  feedback text not null default '',
  criado_por uuid references public.recursos(id) on delete set null,
  criado_em timestamptz not null default now()
);
create index if not exists pontos_situacao_projeto_id_idx on public.pontos_situacao(projeto_id);

create table if not exists public.proximos_passos (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references public.projetos(id) on delete cascade,
  tarefa_id uuid references public.tarefas(id) on delete set null,
  ponto_situacao_id uuid references public.pontos_situacao(id) on delete set null,
  descricao text not null,
  estado text not null default 'aberto' check (estado in ('aberto', 'em_curso', 'concluido')),
  notas text not null default '',
  fechado boolean not null default false,
  fechado_em timestamptz,
  criado_por uuid references public.recursos(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists proximos_passos_projeto_id_idx on public.proximos_passos(projeto_id);
-- Responsável pelo next step: um consultor do projeto (recurso já atribuído a alguma tarefa), não
-- necessariamente quem o criou (Administrador ou Gestor).
alter table public.proximos_passos add column if not exists responsavel_id uuid references public.recursos(id) on delete set null;
-- Data prevista de execução e data em que foi de facto executado, além do "estado" (fase) e do
-- "fechado" (revisto e arrumado pelo Administrador numa reunião seguinte) — são conceitos
-- independentes: um next step pode estar "concluído" sem ainda ter sido formalmente fechado.
alter table public.proximos_passos add column if not exists data_prevista date;
alter table public.proximos_passos add column if not exists data_real date;
alter table public.proximos_passos drop constraint if exists proximos_passos_estado_check;
alter table public.proximos_passos add constraint proximos_passos_estado_check check (estado in ('aberto', 'em_curso', 'concluido', 'abandonado'));

-- ============================================================================
-- Gravar de um projeto (tarefas/tarefa_recursos/faturas/pontos_situacao/
-- proximos_passos) numa ÚNICA transação — ver App/js/sync.js, Sync.sincronizarUmProjeto.
--
-- Antes disto, a app apagava e voltava a inserir cada tabela com pedidos SEPARADOS
-- (delete tarefas -> insert tarefas -> insert tarefa_recursos -> ...), sem nada a
-- juntá-los: se a ligação caísse ou a pessoa saísse a meio (ex.: com o Supabase
-- lento), o apagar já tinha sido gravado mas o reescrever não, perdendo dados de
-- forma permanente e silenciosa. Foi exatamente isto que aconteceu ao projeto
-- 2026/765 em 2026-09-28 — perdeu-se toda a "tarefa_recursos" desse projeto.
--
-- Uma função do Postgres corre sempre dentro de UMA transação implícita: ou tudo
-- o que está lá dentro fica gravado, ou (se cair a ligação, ou a função levantar
-- um erro) nada fica — nunca um resultado a meio. Chamada via supabaseClient.rpc(...).
-- ============================================================================
-- Modo de data das tarefas (supabase/tarefas_modo_data.sql): a coluna tem de existir antes da função.
alter table public.tarefas add column if not exists modo_data text;
alter table public.tarefas drop constraint if exists tarefas_modo_data_check;
alter table public.tarefas add constraint tarefas_modo_data_check check (modo_data is null or modo_data in ('auto', 'fixa'));
-- % de conclusão calculada pelas horas (supabase/tarefas_progresso_auto.sql).
alter table public.tarefas add column if not exists prog_auto boolean not null default false;

create or replace function public.gravar_filhos_projeto(
  p_projeto_id uuid,
  p_tarefas jsonb,           -- [{id,parent_id,nome,ordem,inicio,fim,progresso,predecessores,negrito,italico,cor,modo_data,prog_auto}]
  p_tarefa_recursos jsonb,   -- [{tarefa_id,recurso_id,horas}]
  p_faturas jsonb,           -- [{id,data_prevista,tipo,percentagem,valor,emitida,data_emissao,emitido_por,numero_registo}]
  p_pontos_situacao jsonb,   -- [{id,data,feedback,criado_por,criado_em}]
  p_proximos_passos jsonb    -- [{id,tarefa_id,ponto_situacao_id,responsavel_id,data_prevista,data_real,descricao,estado,notas,fechado,fechado_em,criado_por,criado_em,atualizado_em}]
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ligacoes jsonb;
begin
  -- Os registos de horas apontam para a tarefa por id (registos.tarefa_id, "on delete set null").
  -- Como as tarefas do projeto são apagadas e recriadas (com os MESMOS ids) a cada gravação, sem
  -- isto cada gravação de um projeto desligava TODOS os seus registos das tarefas — e bastava
  -- depois renomear uma tarefa para as horas deixarem de aparecer nela. Guarda-se a ligação antes
  -- de apagar e repõe-se no fim, para as tarefas que continuam a existir.
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'tarefa_id', r.tarefa_id)), '[]'::jsonb)
    into v_ligacoes
  from registos r join tarefas t on t.id = r.tarefa_id
  where t.projeto_id = p_projeto_id;

  -- Ordem de apagar: "proximos_passos" antes de "pontos_situacao" (referencia-o), e antes de
  -- "tarefas" (também o referencia) — nunca deixa uma FK pendurada, mesmo por um instante.
  delete from proximos_passos where projeto_id = p_projeto_id;
  delete from pontos_situacao where projeto_id = p_projeto_id;
  delete from faturas where projeto_id = p_projeto_id;
  delete from tarefas where projeto_id = p_projeto_id; -- cascata: apaga também tarefa_recursos

  -- Tarefas em duas fases (como já era do lado da app): parent_id fica de fora na primeira
  -- inserção porque pode referenciar outra tarefa do mesmo lote, ainda por criar.
  insert into tarefas (id, projeto_id, parent_id, nome, ordem, inicio, fim, progresso, predecessores, negrito, italico, cor, modo_data, prog_auto)
  select
    (x->>'id')::uuid, p_projeto_id, null, x->>'nome', coalesce((x->>'ordem')::int, 0),
    (x->>'inicio')::date, (x->>'fim')::date, coalesce((x->>'progresso')::int, 0),
    coalesce(x->'predecessores', '[]'::jsonb),
    coalesce((x->>'negrito')::boolean, false), coalesce((x->>'italico')::boolean, false), x->>'cor',
    case when x->>'modo_data' in ('auto', 'fixa') then x->>'modo_data' else null end,
    coalesce((x->>'prog_auto')::boolean, false)
  from jsonb_array_elements(coalesce(p_tarefas, '[]'::jsonb)) as x;

  update tarefas t set parent_id = (x->>'parent_id')::uuid
  from jsonb_array_elements(coalesce(p_tarefas, '[]'::jsonb)) as x
  where t.id = (x->>'id')::uuid and x->>'parent_id' is not null;

  insert into tarefa_recursos (tarefa_id, recurso_id, horas)
  select (x->>'tarefa_id')::uuid, (x->>'recurso_id')::uuid, nullif(x->>'horas', '')::numeric
  from jsonb_array_elements(coalesce(p_tarefa_recursos, '[]'::jsonb)) as x;

  insert into faturas (id, projeto_id, data_prevista, tipo, percentagem, valor, emitida, data_emissao, emitido_por, numero_registo, rubricas)
  select
    (x->>'id')::uuid, p_projeto_id, nullif(x->>'data_prevista', '')::date, x->>'tipo',
    coalesce((x->>'percentagem')::numeric, 0), coalesce((x->>'valor')::numeric, 0), coalesce((x->>'emitida')::boolean, false),
    nullif(x->>'data_emissao', '')::date, coalesce(x->>'emitido_por', ''), coalesce(x->>'numero_registo', ''),
    case when jsonb_typeof(x->'rubricas') = 'array' then x->'rubricas' else null end
  from jsonb_array_elements(coalesce(p_faturas, '[]'::jsonb)) as x;

  insert into pontos_situacao (id, projeto_id, data, feedback, criado_por, criado_em)
  select
    (x->>'id')::uuid, p_projeto_id, (x->>'data')::date, coalesce(x->>'feedback', ''),
    nullif(x->>'criado_por', '')::uuid, coalesce((x->>'criado_em')::timestamptz, now())
  from jsonb_array_elements(coalesce(p_pontos_situacao, '[]'::jsonb)) as x;

  insert into proximos_passos (id, projeto_id, tarefa_id, ponto_situacao_id, responsavel_id, data_prevista, data_real,
    descricao, estado, notas, fechado, fechado_em, criado_por, criado_em, atualizado_em)
  select
    (x->>'id')::uuid, p_projeto_id, nullif(x->>'tarefa_id', '')::uuid, nullif(x->>'ponto_situacao_id', '')::uuid,
    nullif(x->>'responsavel_id', '')::uuid, nullif(x->>'data_prevista', '')::date, nullif(x->>'data_real', '')::date,
    x->>'descricao', coalesce(x->>'estado', 'aberto'), coalesce(x->>'notas', ''), coalesce((x->>'fechado')::boolean, false),
    nullif(x->>'fechado_em', '')::timestamptz, nullif(x->>'criado_por', '')::uuid,
    coalesce((x->>'criado_em')::timestamptz, now()), coalesce((x->>'atualizado_em')::timestamptz, now())
  from jsonb_array_elements(coalesce(p_proximos_passos, '[]'::jsonb)) as x;

  -- Repõe a ligação registo -> tarefa (só se a tarefa ainda existir; uma tarefa apagada de propósito
  -- deixa os registos sem tarefa, como sempre, mas as horas continuam no total do projeto).
  update registos r set tarefa_id = (l->>'tarefa_id')::uuid
  from jsonb_array_elements(v_ligacoes) as l
  where r.id = (l->>'id')::uuid and r.tarefa_id is null
    and exists (select 1 from tarefas t where t.id = (l->>'tarefa_id')::uuid);
end;
$$;
grant execute on function public.gravar_filhos_projeto(uuid, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;

-- ============================================================================
-- Reserva de Viatura: qualquer utilizador envolvido num projeto pode pedir a
-- reserva de uma viatura para esse projeto. A app gera o Excel oficial
-- (DFRH-008/12) e abre o cliente de email; esta tabela é só o histórico do
-- que já foi pedido (auditoria/consulta), não faz parte do fluxo de geração.
-- ============================================================================
create table if not exists public.reservas_viatura (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid references public.projetos(id) on delete set null,
  projeto_nome text not null default '',
  requisitante_id uuid references public.recursos(id) on delete set null,
  requisitante_nome text not null default '',
  area text not null default '',
  chefia text not null default '',
  gestor text not null default '',
  justificacao text not null default '',
  data_pedido date not null default current_date,
  data_inicio date not null,
  hora_inicio text not null default '',
  data_fim date not null,
  hora_fim text not null default '',
  nome_ficheiro text not null default '',
  criado_em timestamptz not null default now()
);
create index if not exists reservas_viatura_projeto_id_idx on public.reservas_viatura(projeto_id);

-- Configurações gerais da app (linha única, id fixo = 1), geridas pelo Administrador em
-- "Configurações → Definições": os dois emails da equipa de viaturas, e os 3 limiares (%) que
-- classificam a ocupação/alocação de cada pessoa em Capacidade e Alocações (ver
-- Capacidade.classeResumo em js/capacidade.js — é a única função que decide a cor; estes valores
-- só parametrizam os limites que ela usa). Abaixo de "baixo" = subutilizado (amarelo); entre
-- "baixo" e "alto" = confortável (verde); entre "alto" e "critico" = aviso (laranja); a partir de
-- "critico" = crítico (vermelho) — os mesmos limiares também classificam duplo agendamento e
-- conflitos de disponibilidade, que continuam a ter prioridade sobre a % pura (ver a função).
create table if not exists public.configuracoes (
  id int primary key default 1 check (id = 1),
  email_viaturas_1 text not null default '',
  email_viaturas_2 text not null default '',
  ocupacao_limite_baixo numeric not null default 60,
  ocupacao_limite_alto numeric not null default 80,
  ocupacao_limite_critico numeric not null default 100
);
alter table public.configuracoes add column if not exists ocupacao_limite_baixo numeric not null default 60;
alter table public.configuracoes add column if not exists ocupacao_limite_alto numeric not null default 80;
alter table public.configuracoes add column if not exists ocupacao_limite_critico numeric not null default 100;
-- Email de RH notificado (mailto, ver App.enviarEmailAusencia) sempre que uma ausência é criada,
-- alterada, aprovada, rejeitada ou eliminada — a par do Team Leader/Diretor da pessoa.
alter table public.configuracoes add column if not exists email_rh text not null default '';
-- Interruptor geral dos lembretes automáticos de horas em falta (função do servidor
-- supabase/functions/lembrete-horas) — desligado por omissão: nada é enviado até o Administrador o ligar.
alter table public.configuracoes add column if not exists lembrete_horas_ativo boolean not null default false;
-- Idem para a agenda do dia por email (função supabase/functions/lembrete-agenda).
alter table public.configuracoes add column if not exists lembrete_agenda_ativo boolean not null default false;
-- Cada pessoa pode desligar os lembretes automáticos que lhe são enviados ("A minha conta").
alter table public.recursos add column if not exists lembretes_email boolean not null default true;
-- Cada pessoa escolhe que secções do resumo diário por email quer receber ("A minha conta"). Guarda só o que
-- DESLIGOU: {"proximas": false, "followups": false}; uma secção em falta continua ligada (por omissão recebe tudo).
-- Chaves: hoje, atrasadas, passos, proximas, aprovacoes, followups, oportunidades.
alter table public.recursos add column if not exists resumo_secoes jsonb not null default '{}'::jsonb;
-- "Modo piloto": enquanto a app ainda não está disseminada a toda a gente, os lembretes automáticos
-- (horas em falta + agenda do dia) só saem para quem o Administrador marcou explicitamente em
-- Pessoas (piloto_lembretes) — desligado por omissão, o que mantém o comportamento de sempre
-- (envia a toda a gente elegível). Ver App.elegiveis em supabase/functions/_shared/comum.ts.
alter table public.configuracoes add column if not exists lembretes_piloto_ativo boolean not null default false;
alter table public.recursos add column if not exists piloto_lembretes boolean not null default false;
-- Hora de envio configurável pelo Administrador ("HH:MM", fuso de Lisboa) e último dia em que cada
-- lembrete correu de facto (não um teste/forçado) — o pg_cron passa a chamar as funções de 10 em 10
-- minutos (ver agendar_lembrete_*.sql), e são ESTAS colunas que decidem, a cada chamada, se já é a
-- hora certa e se ainda não correu hoje. Muda-se a hora só aqui (Configurações → Definições), nunca
-- mais é preciso voltar a mexer no agendamento em si.
alter table public.configuracoes add column if not exists lembrete_horas_hora text not null default '08:00';
alter table public.configuracoes add column if not exists lembrete_agenda_hora text not null default '07:30';
alter table public.configuracoes add column if not exists lembrete_horas_ultimo_envio date;
alter table public.configuracoes add column if not exists lembrete_agenda_ultimo_envio date;
insert into public.configuracoes (id) values (1) on conflict (id) do nothing;

-- Depois de alterar colunas por SQL direto, força a API (PostgREST) a esquecer a "schema cache"
-- antiga imediatamente, em vez de esperar pelo próximo refresh automático — evita o erro "Could
-- not find the 'x' column... in the schema cache" logo a seguir a correr este ficheiro.
notify pgrst, 'reload schema';

-- ============================================================================
-- Migração pontual: versões anteriores tinham uma tabela "profiles" separada
-- (utilizador da plataforma) ligada a "recursos" por "recurso_id". Passa tudo
-- para "recursos" (colunas "auth_user_id"/"acesso" acima) e apaga "profiles" —
-- só corre se "profiles" ainda existir, por isso é seguro repetir este
-- ficheiro depois de a migração já ter acontecido.
-- ============================================================================
do $$
begin
  if to_regclass('public.profiles') is not null then
    update public.recursos r
    set auth_user_id = p.id,
        acesso = p.papel,
        email = case when r.email = '' then p.email else r.email end
    from public.profiles p
    where p.recurso_id = r.id;

    -- Solta já a fk antiga (projetos.gestor_id -> profiles) — o remap a seguir escreve ids de
    -- "recursos", que nunca vão bater certo contra "profiles" enquanto essa fk estiver ativa.
    alter table public.projetos drop constraint if exists projetos_gestor_id_fkey;

    -- Remapeia projetos.gestor_id de "profiles.id" (= auth.users.id) para o "recursos.id" ligado.
    update public.projetos pr
    set gestor_id = r.id
    from public.recursos r
    where r.auth_user_id = pr.gestor_id;

    -- Qualquer gestor_id que fique sem correspondência (ex.: apontava para uma conta entretanto
    -- apagada e recriada) passa a "sem gestor", em vez de deixar um id órfão que a fk nova abaixo
    -- rejeitaria.
    update public.projetos pr
    set gestor_id = null
    where gestor_id is not null
      and not exists (select 1 from public.recursos r where r.id = pr.gestor_id);

    drop table public.profiles cascade;

    alter table public.projetos
      add constraint projetos_gestor_id_fkey foreign key (gestor_id) references public.recursos(id) on delete set null;
  end if;
end $$;

-- ============================================================================
-- Novo utilizador -> liga-se automaticamente ao recurso com o mesmo email (se
-- o administrador já o tiver pré-criado, ex.: para reservar um lugar num
-- projeto antes da pessoa se registar) ou cria um recurso novo já ligado.
-- ============================================================================
create or replace function public.handle_new_user()
returns trigger as $$
declare
  novo_nome text := coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1));
  rid uuid;
begin
  select id into rid from public.recursos where email = new.email and auth_user_id is null limit 1;
  if rid is not null then
    update public.recursos set auth_user_id = new.id where id = rid;
  else
    insert into public.recursos (nome, email, auth_user_id) values (novo_nome, new.email, new.id);
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- RLS: qualquer utilizador autenticado lê e escreve tudo (opção escolhida por agora)
-- ============================================================================
do $$
declare
  t text;
begin
  for t in select unnest(array[
    'departamentos','equipas','recursos','feriados','ausencias',
    'projetos','tarefas','tarefa_recursos','faturas','registos',
    'pontos_situacao','proximos_passos','reservas_viatura','configuracoes','tipos_trabalho','historico_equipas'
  ])
  loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('drop policy if exists "autenticados_acesso_total" on public.%I;', t);
    execute format(
      'create policy "autenticados_acesso_total" on public.%I for all using (auth.role() = ''authenticated'') with check (auth.role() = ''authenticated'');',
      t
    );
  end loop;
end $$;

-- ============================================================================
-- Grants da Data API — a partir de 30/10/2026 a Supabase deixa de os atribuir
-- automaticamente a tabelas novas (aviso por email); sem isto, um projeto criado
-- de raiz a partir deste schema.sql (recuperação de desastre, ambiente novo) ficava
-- com todas as tabelas a devolver "permission denied" via supabase-js/PostgREST,
-- mesmo com a RLS acima já a autorizar o acesso. As tabelas já existentes em
-- produção não são afetadas (mantêm os grants automáticos de quando foram
-- criadas) — isto é só para o dia em que este ficheiro tiver de recriar tudo.
-- "authenticated" cobre tudo o que a app usa (login sempre exigido, nunca há
-- acesso anónimo); "service_role" fica também coberto, por segurança, para uso
-- futuro (Edge Functions, scripts). GRANT é idempotente — repetir não faz mal.
-- ============================================================================
do $$
declare
  t text;
begin
  for t in select unnest(array[
    'departamentos','equipas','recursos','feriados','ausencias',
    'projetos','tarefas','tarefa_recursos','faturas','registos',
    'pontos_situacao','proximos_passos','reservas_viatura','configuracoes','tipos_trabalho','historico_equipas'
  ])
  loop
    execute format('grant select, insert, update, delete on public.%I to authenticated;', t);
    execute format('grant select, insert, update, delete on public.%I to service_role;', t);
  end loop;
end $$;

-- ============================================================================
-- CRM (módulo "Comercial") — Fase 1: contas, contactos, oportunidades, propostas, interações e
-- tarefas de follow-up, com o funil parametrizável por tipo de oportunidade.
-- Ao contrário do resto da app, estas tabelas NÃO têm "acesso total a qualquer autenticado": contêm
-- valores de propostas e dados pessoais de contactos, por isso o acesso é decidido AQUI, na base de
-- dados (e não só escondido no browser): Administradores, Diretores de departamento e Team Leaders.
-- Só o Administrador altera os parâmetros do funil (tipos, etapas, motivos de perda).
-- O módulo fala diretamente com estas tabelas (js/crm.js), fora do estado/Ctrl+Z do resto da app.
-- Tudo idempotente — pode voltar a correr-se este ficheiro sem repor nada do que já lá estiver.
-- ============================================================================
-- Marca "Acesso ao CRM" por pessoa (supabase/crm_acesso_pessoas.sql): a coluna tem de existir antes da função.
alter table public.recursos add column if not exists crm_acesso boolean not null default false;

create or replace function public.crm_tem_acesso()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.recursos r
    where r.auth_user_id = auth.uid()
      and (
        r.acesso = 'admin'
        or r.crm_acesso
        or exists (select 1 from public.departamentos d where d.diretor_id = r.id)
        or exists (select 1 from public.equipas e where e.lider_id = r.id)
      )
  );
$$;

create or replace function public.crm_e_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.recursos r where r.auth_user_id = auth.uid() and r.acesso = 'admin');
$$;

-- ---------- Parâmetros do funil (editáveis só pelo Administrador) ----------
create table if not exists public.crm_tipos_oportunidade (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  ordem int not null default 0,
  ativo boolean not null default true
);
-- Semente inicial: só insere se a tabela estiver vazia (não repõe tipos entretanto renomeados/apagados).
insert into public.crm_tipos_oportunidade (nome, ordem)
select * from (values ('Projetos de I&D', 0), ('Serviços', 1)) as seed(nome, ordem)
where not exists (select 1 from public.crm_tipos_oportunidade);

-- Uma etapa pertence a um tipo. "categoria" é o que a app usa para a lógica (nunca o nome): 'aberta'
-- (em curso), 'ganha' (fecha com sucesso e permite criar o projeto) ou 'perdida' (exige motivo).
-- "probabilidade" (0-100) serve para o valor ponderado do funil.
create table if not exists public.crm_etapas (
  id uuid primary key default gen_random_uuid(),
  tipo_id uuid not null references public.crm_tipos_oportunidade(id) on delete restrict,
  nome text not null,
  probabilidade numeric not null default 0 check (probabilidade >= 0 and probabilidade <= 100),
  categoria text not null default 'aberta' check (categoria in ('aberta', 'ganha', 'perdida')),
  ordem int not null default 0,
  ativo boolean not null default true
);
create index if not exists crm_etapas_tipo_id_idx on public.crm_etapas(tipo_id);
insert into public.crm_etapas (tipo_id, nome, probabilidade, categoria, ordem)
select t.id, e.nome, e.prob, e.cat, e.ordem
from public.crm_tipos_oportunidade t
join (values
  ('Projetos de I&D', 'Ideia / Lead', 10, 'aberta', 0),
  ('Projetos de I&D', 'Qualificada', 25, 'aberta', 1),
  ('Projetos de I&D', 'Candidatura em preparação', 40, 'aberta', 2),
  ('Projetos de I&D', 'Candidatura submetida', 60, 'aberta', 3),
  ('Projetos de I&D', 'Ganha', 100, 'ganha', 4),
  ('Projetos de I&D', 'Perdida', 0, 'perdida', 5),
  ('Serviços', 'Lead', 10, 'aberta', 0),
  ('Serviços', 'Qualificada', 25, 'aberta', 1),
  ('Serviços', 'Proposta enviada', 50, 'aberta', 2),
  ('Serviços', 'Negociação', 75, 'aberta', 3),
  ('Serviços', 'Ganha', 100, 'ganha', 4),
  ('Serviços', 'Perdida', 0, 'perdida', 5)
) as e(tipo, nome, prob, cat, ordem) on e.tipo = t.nome
where not exists (select 1 from public.crm_etapas);

create table if not exists public.crm_motivos_perda (
  id uuid primary key default gen_random_uuid(),
  tipo_id uuid not null references public.crm_tipos_oportunidade(id) on delete restrict,
  nome text not null,
  ordem int not null default 0,
  ativo boolean not null default true
);
create index if not exists crm_motivos_perda_tipo_id_idx on public.crm_motivos_perda(tipo_id);
insert into public.crm_motivos_perda (tipo_id, nome, ordem)
select t.id, m.nome, m.ordem
from public.crm_tipos_oportunidade t
join (values
  ('Projetos de I&D', 'Candidatura não aprovada', 0),
  ('Projetos de I&D', 'Sem aviso/financiamento adequado', 1),
  ('Projetos de I&D', 'Consórcio não avançou', 2),
  ('Projetos de I&D', 'Cliente desistiu', 3),
  ('Projetos de I&D', 'Outro', 4),
  ('Serviços', 'Preço', 0),
  ('Serviços', 'Prazo', 1),
  ('Serviços', 'Concorrência', 2),
  ('Serviços', 'Sem orçamento do cliente', 3),
  ('Serviços', 'Sem resposta', 4),
  ('Serviços', 'Outro', 5)
) as m(tipo, nome, ordem) on m.tipo = t.nome
where not exists (select 1 from public.crm_motivos_perda);

-- ---------- Contas (clientes) ----------
create table if not exists public.crm_contas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  nif text not null default '',
  setor text not null default '',
  dimensao text not null default '',
  morada text not null default '',
  website text not null default '',
  estado text not null default 'prospeto' check (estado in ('prospeto', 'ativo', 'inativo')),
  responsavel_id uuid references public.recursos(id) on delete set null,
  notas text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists crm_contas_nif_idx on public.crm_contas(nif);

-- ---------- Contactos ----------
create table if not exists public.crm_contactos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.crm_contas(id) on delete cascade,
  nome text not null,
  cargo text not null default '',
  email text not null default '',
  telefone text not null default '',
  papel_decisao text not null default '' check (papel_decisao in ('', 'decisor', 'influenciador', 'tecnico')),
  consentimento_rgpd boolean not null default false,
  consentimento_data date,
  notas text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists crm_contactos_conta_id_idx on public.crm_contactos(conta_id);

-- ---------- Oportunidades ----------
-- Uma conta com oportunidades não se apaga (restrict) — evita perder o histórico comercial sem querer.
-- "projeto_id" liga à criação do projeto a partir de uma oportunidade ganha (a tabela "projetos" não
-- foi alterada de propósito: a ligação vive só aqui).
create table if not exists public.crm_oportunidades (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.crm_contas(id) on delete restrict,
  contacto_id uuid references public.crm_contactos(id) on delete set null,
  tipo_id uuid not null references public.crm_tipos_oportunidade(id) on delete restrict,
  etapa_id uuid not null references public.crm_etapas(id) on delete restrict,
  titulo text not null,
  descricao text not null default '',
  valor_estimado numeric not null default 0,
  data_prevista_fecho date,
  responsavel_id uuid references public.recursos(id) on delete set null,
  origem text not null default '',
  motivo_perda_id uuid references public.crm_motivos_perda(id) on delete set null,
  motivo_perda_notas text not null default '',
  data_fecho date,
  projeto_id uuid references public.projetos(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists crm_oportunidades_conta_id_idx on public.crm_oportunidades(conta_id);
create index if not exists crm_oportunidades_etapa_id_idx on public.crm_oportunidades(etapa_id);

-- ---------- Propostas (registo; o valor/referência vêm do GIAF) ----------
-- "caminho_documento" é só o caminho/ligação para o ficheiro no OneDrive/SharePoint — a app não gera
-- nem guarda documentos.
create table if not exists public.crm_propostas (
  id uuid primary key default gen_random_uuid(),
  oportunidade_id uuid not null references public.crm_oportunidades(id) on delete cascade,
  referencia_giaf text not null default '',
  versao int not null default 1,
  valor numeric not null default 0,
  horas_estimadas numeric,
  data_envio date,
  data_validade date,
  estado text not null default 'rascunho' check (estado in ('rascunho', 'enviada', 'aceite', 'rejeitada', 'expirada')),
  caminho_documento text not null default '',
  notas text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists crm_propostas_oportunidade_id_idx on public.crm_propostas(oportunidade_id);

-- ---------- Interações (chamadas, reuniões, emails, visitas) ----------
create table if not exists public.crm_interacoes (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid references public.crm_contas(id) on delete cascade,
  contacto_id uuid references public.crm_contactos(id) on delete set null,
  oportunidade_id uuid references public.crm_oportunidades(id) on delete cascade,
  tipo text not null default 'reuniao' check (tipo in ('chamada', 'reuniao', 'email', 'visita', 'outro')),
  data date not null default current_date,
  resumo text not null default '',
  criado_por uuid references public.recursos(id) on delete set null,
  criado_em timestamptz not null default now()
);
create index if not exists crm_interacoes_conta_id_idx on public.crm_interacoes(conta_id);
create index if not exists crm_interacoes_oportunidade_id_idx on public.crm_interacoes(oportunidade_id);

-- ---------- Tarefas de follow-up ----------
create table if not exists public.crm_tarefas (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid references public.crm_contas(id) on delete cascade,
  oportunidade_id uuid references public.crm_oportunidades(id) on delete cascade,
  descricao text not null,
  responsavel_id uuid references public.recursos(id) on delete set null,
  data_limite date,
  concluida boolean not null default false,
  concluida_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists crm_tarefas_responsavel_idx on public.crm_tarefas(responsavel_id, concluida);

-- ---------- RLS + grants das tabelas do CRM ----------
do $$
declare
  t text;
begin
  -- Dados do CRM: leitura e escrita só para quem tem acesso ao módulo.
  for t in select unnest(array['crm_contas','crm_contactos','crm_oportunidades','crm_propostas','crm_interacoes','crm_tarefas'])
  loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('drop policy if exists "crm_acesso" on public.%I;', t);
    execute format('create policy "crm_acesso" on public.%I for all using (public.crm_tem_acesso()) with check (public.crm_tem_acesso());', t);
  end loop;
  -- Parâmetros do funil: lê quem tem acesso ao módulo, altera só o Administrador.
  for t in select unnest(array['crm_tipos_oportunidade','crm_etapas','crm_motivos_perda'])
  loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('drop policy if exists "crm_ler" on public.%I;', t);
    execute format('drop policy if exists "crm_admin_escrever" on public.%I;', t);
    execute format('create policy "crm_ler" on public.%I for select using (public.crm_tem_acesso());', t);
    execute format('create policy "crm_admin_escrever" on public.%I for all using (public.crm_e_admin()) with check (public.crm_e_admin());', t);
  end loop;
  for t in select unnest(array[
    'crm_tipos_oportunidade','crm_etapas','crm_motivos_perda','crm_contas','crm_contactos',
    'crm_oportunidades','crm_propostas','crm_interacoes','crm_tarefas'
  ])
  loop
    execute format('grant select, insert, update, delete on public.%I to authenticated;', t);
    execute format('grant select, insert, update, delete on public.%I to service_role;', t);
  end loop;
end $$;
grant execute on function public.crm_tem_acesso() to authenticated;
grant execute on function public.crm_e_admin() to authenticated;
notify pgrst, 'reload schema';

-- ============================================================================
-- Passo manual único: tornar-te Administrador (não há ninguém para o fazer a
-- partir da app na primeira vez). Substitui o email e corre uma única vez.
-- ============================================================================
-- update public.recursos set acesso = 'admin' where auth_user_id = (select id from auth.users where email = 'o-teu-email@...');

-- ============================================================================
-- (mesmo bloco de supabase/orcamentos_fase1.sql)
-- ============================================================================
-- ============================================================================
-- Propostas e Orçamentação — Fase 1: orçamentos ligados às propostas do CRM
--
-- Modelo:  Conta -> Oportunidade -> Proposta (crm_propostas) -> Orçamentos (versões/alternativas)
--          Um orçamento tem Áreas (equipas: DCS, ROB, DAT, DPC, Outros...) e cada área tem Linhas nas
--          5 secções da folha de orçamentação (consultoria, formação, deslocação, consumíveis, produtos).
--          Só UM orçamento por proposta pode estar "validado" (o adjudicado) — garantido pela base de dados.
--
-- Correr no SQL Editor do Supabase. Tudo idempotente (pode voltar a correr). Requer o CRM (crm_fase1.sql).
-- Acesso: quem tem acesso ao CRM (Administrador, Diretores e Team Leaders) lê e escreve; os parâmetros
-- só o Administrador altera.
-- ============================================================================

-- ---------- Parâmetros gerais (linha única, id = 1) ----------
-- Só o que a folha de Excel tem de comum a todos os orçamentos e que não está já nas Pessoas
-- (o valor/hora de cada consultor vem de recursos.preco_venda / preco_custo).
create table if not exists public.crm_orc_parametros (
  id int primary key default 1 check (id = 1),
  aluguer_saida numeric not null default 45 check (aluguer_saida >= 0),   -- € por saída/dia de aluguer de viatura
  custo_km numeric not null default 0.16 check (custo_km >= 0),           -- € por km percorrido
  validade_dias int not null default 30 check (validade_dias > 0),        -- validade por omissão da proposta
  atualizado_em timestamptz not null default now()
);
insert into public.crm_orc_parametros (id) values (1) on conflict (id) do nothing;

-- ---------- Orçamentos ----------
-- Os valores de deslocação ficam COPIADOS para o orçamento (aluguer_saida, custo_km): mudar os parâmetros
-- depois nunca altera orçamentos já feitos. "total" e "margem" são calculados pela app em cada gravação
-- (só para listar sem recalcular tudo).
create table if not exists public.crm_orcamentos (
  id uuid primary key default gen_random_uuid(),
  proposta_id uuid not null references public.crm_propostas(id) on delete cascade,
  versao int not null default 1,
  titulo text not null default '',
  estado text not null default 'rascunho' check (estado in ('rascunho', 'enviado', 'validado', 'rejeitado')),
  validade_dias int not null default 30 check (validade_dias > 0),
  aluguer_saida numeric not null default 45,
  custo_km numeric not null default 0.16,
  total numeric not null default 0,
  margem numeric not null default 0,
  notas text not null default '',
  criado_por uuid references public.recursos(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  validado_em timestamptz
);
create index if not exists crm_orcamentos_proposta_idx on public.crm_orcamentos(proposta_id);
-- No máximo um orçamento validado (adjudicado) por proposta.
create unique index if not exists crm_orcamentos_um_validado on public.crm_orcamentos(proposta_id) where estado = 'validado';

-- ---------- Áreas (um separador da folha por departamento/equipa) ----------
create table if not exists public.crm_orc_areas (
  id uuid primary key default gen_random_uuid(),
  orcamento_id uuid not null references public.crm_orcamentos(id) on delete cascade,
  equipa_id uuid references public.equipas(id) on delete set null,
  nome text not null default '',                       -- nome da equipa no momento do orçamento
  ordem int not null default 0,
  custos_especificos numeric not null default 0        -- "Custos Específicos do Departamento" (€)
);
create index if not exists crm_orc_areas_orcamento_idx on public.crm_orc_areas(orcamento_id);

-- ---------- Linhas ----------
-- "dados" guarda os números da linha conforme a secção (horas, valor/hora, km, quantidade...); os
-- cálculos fazem-se na app (js/orcamento-logica.js, testado) e o valor/hora de cada consultor fica
-- congelado na linha.
create table if not exists public.crm_orc_linhas (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references public.crm_orc_areas(id) on delete cascade,
  seccao text not null check (seccao in ('consultoria', 'formacao', 'deslocacao', 'consumivel', 'produto')),
  ordem int not null default 0,
  descricao text not null default '',
  recurso_id uuid references public.recursos(id) on delete set null,   -- consultor de referência (valor/hora)
  dados jsonb not null default '{}'::jsonb
);
create index if not exists crm_orc_linhas_area_idx on public.crm_orc_linhas(area_id);

-- ---------- Gravar um orçamento inteiro de uma vez (tudo ou nada) ----------
-- p = { id, proposta_id, versao, titulo, estado, validade_dias, aluguer_saida, custo_km, total, margem, notas,
--       criado_por, areas: [ { id, equipa_id, nome, ordem, custos_especificos,
--                              linhas: [ { id, seccao, ordem, descricao, recurso_id, dados } ] } ] }
-- Corre com os direitos de quem chama (RLS aplica-se). Só um orçamento em "rascunho" pode ter o conteúdo
-- alterado — enviado/validado/rejeitado são registos fechados (para alterar, cria-se uma nova versão).
create or replace function public.crm_gravar_orcamento(p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid := (p->>'id')::uuid;
  v_estado text;
  a jsonb;
  l jsonb;
begin
  select estado into v_estado from crm_orcamentos where id = v_id;
  if v_estado is not null and v_estado <> 'rascunho' then
    raise exception 'Orçamento %: só um rascunho pode ser alterado (cria uma nova versão).', v_estado using errcode = 'P0001';
  end if;

  insert into crm_orcamentos (id, proposta_id, versao, titulo, estado, validade_dias, aluguer_saida, custo_km, total, margem, notas, criado_por, atualizado_em)
  values (v_id, (p->>'proposta_id')::uuid, coalesce((p->>'versao')::int, 1), coalesce(p->>'titulo', ''), 'rascunho',
          coalesce((p->>'validade_dias')::int, 30), coalesce((p->>'aluguer_saida')::numeric, 45), coalesce((p->>'custo_km')::numeric, 0.16),
          coalesce((p->>'total')::numeric, 0), coalesce((p->>'margem')::numeric, 0), coalesce(p->>'notas', ''),
          nullif(p->>'criado_por', '')::uuid, now())
  on conflict (id) do update set
    titulo = excluded.titulo, validade_dias = excluded.validade_dias, aluguer_saida = excluded.aluguer_saida, custo_km = excluded.custo_km,
    total = excluded.total, margem = excluded.margem, notas = excluded.notas, atualizado_em = now();

  -- Áreas e linhas: apaga e volta a inserir (os ids mantêm-se; nada mais as referencia nesta fase).
  delete from crm_orc_areas where orcamento_id = v_id;
  for a in select * from jsonb_array_elements(coalesce(p->'areas', '[]'::jsonb)) loop
    insert into crm_orc_areas (id, orcamento_id, equipa_id, nome, ordem, custos_especificos)
    values ((a->>'id')::uuid, v_id, nullif(a->>'equipa_id', '')::uuid, coalesce(a->>'nome', ''), coalesce((a->>'ordem')::int, 0),
            coalesce((a->>'custos_especificos')::numeric, 0));
    for l in select * from jsonb_array_elements(coalesce(a->'linhas', '[]'::jsonb)) loop
      insert into crm_orc_linhas (id, area_id, seccao, ordem, descricao, recurso_id, dados)
      values ((l->>'id')::uuid, (a->>'id')::uuid, l->>'seccao', coalesce((l->>'ordem')::int, 0), coalesce(l->>'descricao', ''),
              nullif(l->>'recurso_id', '')::uuid, coalesce(l->'dados', '{}'::jsonb));
    end loop;
  end loop;
  return v_id;
end;
$$;
grant execute on function public.crm_gravar_orcamento(jsonb) to authenticated;

-- ---------- RLS + grants ----------
do $$
declare
  t text;
begin
  for t in select unnest(array['crm_orcamentos', 'crm_orc_areas', 'crm_orc_linhas'])
  loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('drop policy if exists "crm_acesso" on public.%I;', t);
    execute format('create policy "crm_acesso" on public.%I for all using (public.crm_tem_acesso()) with check (public.crm_tem_acesso());', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated;', t);
    execute format('grant select, insert, update, delete on public.%I to service_role;', t);
  end loop;
  -- Parâmetros: lê quem tem acesso ao CRM, altera só o Administrador.
  alter table public.crm_orc_parametros enable row level security;
  drop policy if exists "crm_ler" on public.crm_orc_parametros;
  drop policy if exists "crm_admin_escrever" on public.crm_orc_parametros;
  create policy "crm_ler" on public.crm_orc_parametros for select using (public.crm_tem_acesso());
  create policy "crm_admin_escrever" on public.crm_orc_parametros for all using (public.crm_e_admin()) with check (public.crm_e_admin());
  grant select, insert, update, delete on public.crm_orc_parametros to authenticated;
  grant select, insert, update, delete on public.crm_orc_parametros to service_role;
end $$;

notify pgrst, 'reload schema';

-- ============================================================================
-- CRM: referência GIAF (Ano/Obra) na oportunidade — a proposta herda-a e acrescenta um nº sequencial
--   proposta 2026/829-01, 2026/829-02 … (referência da oportunidade + "-" + versão da proposta, 2 dígitos)
-- Idempotente. Correr no SQL Editor do Supabase ANTES de publicar a nova versão da app.
-- ============================================================================
alter table public.crm_oportunidades add column if not exists referencia_giaf text not null default '';

-- Oportunidades já ligadas a um projeto com referência GIAF: herdam o ID do projeto.
update public.crm_oportunidades o set referencia_giaf = p.id_interno
from public.projetos p
where o.projeto_id = p.id and o.referencia_giaf = '' and coalesce(p.id_interno, '') <> ''
  and coalesce(p.tipo_referencia, 'giaf') <> 'interno';

-- Importadas do SuiteCRM sem projeto: a referência ficou numa nota da descrição ("Ref. GIAF (CRM anterior): 2026/829").
update public.crm_oportunidades
set referencia_giaf = (regexp_match(descricao, 'Ref\. GIAF \(CRM anterior\): (\d{4}/\d+)'))[1]
where referencia_giaf = '' and descricao ~ 'Ref\. GIAF \(CRM anterior\): \d{4}/\d+';

notify pgrst, 'reload schema';

-- ============================================================================
-- (Fase 2 da Orçamentação: ver supabase/orcamentos_fase2.sql — colunas orcamento_id/orcamento_base em projetos e rubricas em faturas)
-- ============================================================================
alter table public.projetos add column if not exists orcamento_id uuid references public.crm_orcamentos(id) on delete set null;
alter table public.projetos add column if not exists orcamento_base jsonb;
alter table public.faturas add column if not exists rubricas jsonb;

-- (Envio de propostas: ver supabase/orcamentos_envio.sql)
alter table public.crm_orc_parametros add column if not exists sharepoint_url text not null default '';

-- ============================================================================
-- (mesmo bloco de supabase/pessoas_inativas.sql)
-- ============================================================================
-- Pessoas inativas (saídas) — Fase 1
--
-- SÓ ACRESCENTA duas colunas à tabela "recursos". Não apaga, não altera nem
-- reescreve nenhum dado existente: todas as pessoas ficam "ativas" (ativo = true,
-- data_saida vazia). Seguro de correr mais do que uma vez.
--
--   ativo       false = pessoa inativa (já saiu / saída registada)
--   data_saida  último dia de trabalho; a pessoa passa a inativa no dia seguinte
-- ============================================================================
alter table public.recursos add column if not exists ativo boolean not null default true;
alter table public.recursos add column if not exists data_saida date;

notify pgrst, 'reload schema';

-- ============================================================================
-- (mesmo bloco de supabase/pessoas_substituicoes.sql)
-- ============================================================================
-- Pessoas inativas — Fase 2: registo das substituições (histórico)
--
-- SÓ CRIA uma tabela nova ("pessoas_substituicoes"); não toca em nenhuma tabela existente.
-- É um registo só de acrescentar: a app só pode ler e inserir (sem update nem delete), para o histórico
-- de "quem passou o quê a quem, quando" não poder ser alterado. Os nomes ficam guardados em texto para o
-- registo continuar legível mesmo que a pessoa, o projeto ou a tarefa sejam alterados mais tarde.
-- Seguro de correr mais do que uma vez.
-- ============================================================================
create table if not exists public.pessoas_substituicoes (
  id uuid primary key default gen_random_uuid(),
  feito_em timestamptz not null default now(),
  feito_por uuid references public.recursos(id) on delete set null,
  tipo text not null default 'tarefa' check (tipo in ('tarefa', 'next_step', 'gestor', 'lider', 'diretor')),
  projeto_id uuid references public.projetos(id) on delete set null,
  projeto_nome text not null default '',
  tarefa_id uuid,
  tarefa_nome text not null default '',
  de_recurso_id uuid references public.recursos(id) on delete set null,
  de_nome text not null default '',
  para_recurso_id uuid references public.recursos(id) on delete set null,
  para_nome text not null default '',
  horas numeric not null default 0,
  observacoes text not null default ''
);
create index if not exists pessoas_substituicoes_de_idx on public.pessoas_substituicoes(de_recurso_id);
create index if not exists pessoas_substituicoes_projeto_idx on public.pessoas_substituicoes(projeto_id);

alter table public.pessoas_substituicoes enable row level security;
drop policy if exists "substituicoes_ler" on public.pessoas_substituicoes;
create policy "substituicoes_ler" on public.pessoas_substituicoes for select using (auth.role() = 'authenticated');
drop policy if exists "substituicoes_inserir" on public.pessoas_substituicoes;
create policy "substituicoes_inserir" on public.pessoas_substituicoes for insert with check (auth.role() = 'authenticated');

grant select, insert on public.pessoas_substituicoes to authenticated;
grant select, insert, update, delete on public.pessoas_substituicoes to service_role;

notify pgrst, 'reload schema';

-- ============================================================================
-- (mesmo bloco de supabase/registo_comercial.sql)
-- ============================================================================
-- Registo de horas em atividades comerciais: associação a cliente e oportunidade do CRM
--
-- SÓ ACRESCENTA colunas (e dois índices). Não apaga nem reescreve nenhum registo de horas.
--   tipos_trabalho.comercial        marca os tipos "comerciais" (os que mostram a associação no registo de horas)
--   registos.crm_conta_id           cliente do CRM (opcional)
--   registos.crm_oportunidade_id    oportunidade do CRM (opcional)
--   registos.oportunidade_texto     título da oportunidade (copiado, ou escrito à mão se não existir no CRM)
-- Se uma conta ou oportunidade do CRM for apagada, os registos ficam como estavam (só perdem a ligação; o nome do
-- cliente e o título da oportunidade continuam guardados em texto).
--
-- O UPDATE do "comercial" só marca (uma vez) os tipos que já têm "comercial" no nome — depois podes marcar/desmarcar
-- à vontade em Configurações → Tipos de Trabalho. Seguro de correr mais do que uma vez, mas se desmarcares um tipo
-- cujo nome tenha "comercial", voltar a correr este ficheiro volta a marcá-lo.
-- ============================================================================
alter table public.tipos_trabalho add column if not exists comercial boolean not null default false;
update public.tipos_trabalho set comercial = true where comercial = false and nome ilike '%comercial%';

alter table public.registos add column if not exists crm_conta_id uuid references public.crm_contas(id) on delete set null;
alter table public.registos add column if not exists crm_oportunidade_id uuid references public.crm_oportunidades(id) on delete set null;
alter table public.registos add column if not exists oportunidade_texto text not null default '';

create index if not exists registos_crm_oportunidade_idx on public.registos(crm_oportunidade_id) where crm_oportunidade_id is not null;
create index if not exists registos_crm_conta_idx on public.registos(crm_conta_id) where crm_conta_id is not null;

notify pgrst, 'reload schema';

-- ============================================================================
-- (mesmo bloco de supabase/projeto_tipo.sql)
-- ============================================================================
-- Tipo de projeto (Serviços / I&D) e "sem faturação ao cliente"
--
-- SÓ ACRESCENTA duas colunas a "projetos". Não apaga nem reescreve nenhum dado existente.
--   tipo_projeto     '' (por classificar) | 'servicos' | 'id'   — usado pela Previsão (reconhecimento e faturação)
--   sem_faturacao    true = projeto sem faturação ao cliente (ex.: I&D financiado): conta para o reconhecimento
--                    (com o "Valor vendido" = valor do financiamento/orçamento aprovado) mas não entra na faturação prevista
--
-- O UPDATE final só preenche, uma vez, o tipo dos projetos que AINDA o têm vazio e que já estão ligados a uma oportunidade
-- do CRM (pelo nome do tipo da oportunidade: "I&D" ou "Serviços"). Nunca mexe num tipo já definido. Seguro de correr
-- mais do que uma vez.
-- ============================================================================
alter table public.projetos add column if not exists tipo_projeto text not null default '';
alter table public.projetos add column if not exists sem_faturacao boolean not null default false;
alter table public.projetos drop constraint if exists projetos_tipo_projeto_check;
alter table public.projetos add constraint projetos_tipo_projeto_check check (tipo_projeto in ('', 'servicos', 'id'));

update public.projetos p
set tipo_projeto = case when t.nome ~* 'i\s*&\s*d|investiga' then 'id' when t.nome ~* 'servi' then 'servicos' else '' end
from public.crm_oportunidades o
join public.crm_tipos_oportunidade t on t.id = o.tipo_id
where o.projeto_id = p.id and p.tipo_projeto = '';

notify pgrst, 'reload schema';

-- ============================================================================
-- (mesmo bloco de supabase/previsao_oportunidades.sql)
-- ============================================================================
-- Previsão (Fase B): campos de previsão na oportunidade, plano de faturas e valores por defeito por tipo
--
-- SÓ ACRESCENTA colunas e uma tabela nova. Não apaga nem reescreve nenhuma oportunidade existente.
--   crm_oportunidades.inicio_previsto     mês (dia 1) em que o trabalho deve começar (opcional)
--   crm_oportunidades.duracao_meses       duração do trabalho em meses (opcional)
--   crm_oportunidades.equipa_id           "Área responsável" (opcional; sem ela, "Por atribuir")
--   crm_oportunidade_faturas              plano de faturas da oportunidade: mês (dia 1) e % do valor
--   crm_tipos_oportunidade.prev_inicio_apos_fecho_meses / prev_duracao_meses
--                                         defeitos usados quando a oportunidade não tem início/duração:
--                                         início = N meses depois da data prevista de fecho; duração em meses
-- O UPDATE final só acerta, uma vez, o defeito dos tipos cujo nome tem "I&D" (12 meses); os restantes ficam a 4.
-- Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.crm_oportunidades add column if not exists inicio_previsto date;
alter table public.crm_oportunidades add column if not exists duracao_meses integer check (duracao_meses is null or (duracao_meses between 1 and 120));
alter table public.crm_oportunidades add column if not exists equipa_id uuid references public.equipas(id) on delete set null;

alter table public.crm_tipos_oportunidade add column if not exists prev_inicio_apos_fecho_meses integer not null default 1;
alter table public.crm_tipos_oportunidade add column if not exists prev_duracao_meses integer not null default 4;
update public.crm_tipos_oportunidade set prev_duracao_meses = 12 where prev_duracao_meses = 4 and nome ~* 'i\s*&\s*d|investiga';

create table if not exists public.crm_oportunidade_faturas (
  id uuid primary key default gen_random_uuid(),
  oportunidade_id uuid not null references public.crm_oportunidades(id) on delete cascade,
  mes date not null,
  percentagem numeric not null check (percentagem >= 0 and percentagem <= 100)
);
create index if not exists crm_oportunidade_faturas_op_idx on public.crm_oportunidade_faturas(oportunidade_id);
-- Plano de faturação por marcos (ver plano_faturacao_marcos.sql): marco 'adjudicacao' | 'execucao' (+ execucao_pct) | 'final'; NULL = mês fixo.
alter table public.crm_oportunidade_faturas add column if not exists marco text;
alter table public.crm_oportunidade_faturas add column if not exists execucao_pct numeric;
alter table public.crm_oportunidade_faturas add column if not exists data_faturacao date;   -- data escrita à mão (ver plano_faturacao_data.sql); NULL = calculada pelo marco
do $$ begin
  alter table public.crm_oportunidade_faturas add constraint crm_oportunidade_faturas_marco_chk check (
    (marco is null and execucao_pct is null)
    or (marco in ('adjudicacao', 'final') and execucao_pct is null)
    or (marco = 'execucao' and execucao_pct is not null and execucao_pct >= 0 and execucao_pct <= 100)
  );
exception when duplicate_object then null; end $$;

alter table public.crm_oportunidade_faturas enable row level security;
drop policy if exists "crm_acesso" on public.crm_oportunidade_faturas;
create policy "crm_acesso" on public.crm_oportunidade_faturas for all using (public.crm_tem_acesso()) with check (public.crm_tem_acesso());
grant select, insert, update, delete on public.crm_oportunidade_faturas to authenticated;
grant select, insert, update, delete on public.crm_oportunidade_faturas to service_role;

notify pgrst, 'reload schema';

-- ============================================================================
-- (mesmo bloco de supabase/previsao_fase_c.sql)
-- ============================================================================
-- Previsão (Fase C): atraso da faturação, por tipo de oportunidade
--
-- SÓ ACRESCENTA uma coluna a "crm_tipos_oportunidade". Não altera nenhuma linha existente (todos os tipos ficam com 1 mês).
--   prev_fat_atraso_meses   quando uma oportunidade não tem plano de faturas, a faturação acompanha o trabalho com este
--                           atraso (em meses). Editável em Configurações → Funil CRM.
-- Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.crm_tipos_oportunidade add column if not exists prev_fat_atraso_meses integer not null default 1;

notify pgrst, 'reload schema';

-- ============================================================================
-- (mesmo bloco de supabase/tarefa_comentarios.sql)
-- ============================================================================
-- Comentários nas tarefas dos projetos
--
-- SÓ CRIA uma tabela nova. Não altera nem apaga nenhum dado existente. Seguro de correr mais do que uma vez.
--
-- Porque é que "tarefa_id" NÃO tem chave estrangeira para "tarefas": a função gravar_filhos_projeto apaga e volta a
-- criar TODAS as tarefas de um projeto (com os mesmos ids) a cada gravação. Com uma FK "on delete cascade" cada gravação
-- levava consigo todos os comentários. Assim, os comentários sobrevivem às gravações; se uma tarefa for mesmo eliminada,
-- os seus comentários ficam sem tarefa (invisíveis, inofensivos) e voltam a aparecer se a eliminação for desfeita.
-- O projeto, esse sim, tem FK: eliminar um projeto apaga os seus comentários.
--
--   autor_user_id  id da conta de quem escreveu (para só essa pessoa poder editar/apagar o seu comentário)
--   autor_nome     nome de quem escreveu, guardado no momento (o histórico não muda se a pessoa for renomeada/sair)
--   editado_em     preenchido quando o autor altera o texto (a app mostra "editado")
-- ============================================================================
create table if not exists public.tarefa_comentarios (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null references public.projetos(id) on delete cascade,
  tarefa_id uuid not null,
  autor_user_id uuid,
  autor_nome text not null default '',
  texto text not null check (length(btrim(texto)) > 0),
  criado_em timestamptz not null default now(),
  editado_em timestamptz
);
create index if not exists tarefa_comentarios_tarefa_idx on public.tarefa_comentarios(tarefa_id, criado_em);
create index if not exists tarefa_comentarios_projeto_idx on public.tarefa_comentarios(projeto_id);

-- Mesmo critério das restantes tabelas: o acesso real é decidido pela app (quem vê o projeto, autor/gestor/admin).
alter table public.tarefa_comentarios enable row level security;
drop policy if exists "autenticados_acesso_total" on public.tarefa_comentarios;
create policy "autenticados_acesso_total" on public.tarefa_comentarios for all
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
grant select, insert, update, delete on public.tarefa_comentarios to authenticated;
grant select, insert, update, delete on public.tarefa_comentarios to service_role;

notify pgrst, 'reload schema';

-- ============================================================================
-- (mesmo bloco de supabase/reunioes.sql)
-- ============================================================================
-- Reuniões (módulo "Reuniões"): identificação, participantes, notas, ficheiros (ligações), decisões/ações e ata
--
-- SÓ CRIA uma tabela nova. Não altera nem apaga nenhum dado existente. Seguro de correr mais do que uma vez.
--
-- Uma reunião é um documento que se edita de uma vez, por isso os participantes, as ligações a ficheiros e as
-- decisões/ações são listas (JSON) na própria linha — uma gravação, uma transação, sem tabelas filhas.
--   participantes  [{id, tipo: 'recurso'|'contacto'|'externo', ref_id, nome, organizacao, cargo, email, presente}]
--   ficheiros      [{id, nome, ligacao}]          só a ligação (OneDrive/SharePoint); a app não guarda ficheiros
--   pontos         [{id, tipo: 'decisao'|'acao', texto, responsavel, responsavel_recurso_id, prazo, concluida}]
--   versao         sobe a cada gravação; a app só grava se a versão ainda for a que a pessoa abriu (duas pessoas a editar
--                  a mesma reunião: a segunda é avisada em vez de apagar o trabalho da primeira)
--   ata_versao     quantas vezes a ata foi emitida (0 = ainda nenhuma)
--
-- "projeto_id" tem FK (eliminar um projeto deixa a reunião, sem projeto). "conta_id" e "oportunidade_id" são só ids do CRM,
-- sem FK de propósito: o CRM não entra no backup manual, e uma FK impediria restaurar as reuniões numa base nova. O nome do
-- cliente, do projeto e da oportunidade ficam também guardados em texto (quem não tem acesso ao CRM continua a vê-los).
--
-- Quem pode ver/editar é decidido pela app (como nos projetos): a RLS aqui é a mesma das outras tabelas.
-- ============================================================================
create table if not exists public.reunioes (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(btrim(titulo)) > 0),
  data_hora timestamptz not null,
  duracao_min integer,
  local text not null default '',
  estado text not null default 'agendada' check (estado in ('agendada', 'realizada', 'cancelada')),
  projeto_id uuid references public.projetos(id) on delete set null,
  conta_id uuid,
  oportunidade_id uuid,
  cliente text not null default '',
  projeto_nome text not null default '',
  oportunidade_titulo text not null default '',
  ordem_trabalhos text not null default '',
  notas text not null default '',
  participantes jsonb not null default '[]'::jsonb,
  ficheiros jsonb not null default '[]'::jsonb,
  pontos jsonb not null default '[]'::jsonb,
  ata_versao integer not null default 0,
  ata_emitida_em timestamptz,
  ata_emitida_por text not null default '',
  versao integer not null default 1,
  criado_por_user uuid,
  criado_por_nome text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_por_nome text not null default '',
  atualizado_em timestamptz not null default now()
);
create index if not exists reunioes_data_hora_idx on public.reunioes(data_hora desc);
create index if not exists reunioes_projeto_idx on public.reunioes(projeto_id);

alter table public.reunioes enable row level security;
drop policy if exists "autenticados_acesso_total" on public.reunioes;
create policy "autenticados_acesso_total" on public.reunioes for all
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
grant select, insert, update, delete on public.reunioes to authenticated;
grant select, insert, update, delete on public.reunioes to service_role;

notify pgrst, 'reload schema';

-- ============================================================================
-- (mesmo bloco de supabase/projeto_proposta.sql)
-- ============================================================================
-- ============================================================================
-- Proposta adjudicada no projeto
--
-- O gestor de projeto vê, nos "Dados do Projeto", o link da proposta adjudicada. Os dados comerciais (CRM) só são lidos por
-- quem tem acesso ao CRM, por isso o link é COPIADO para o próprio projeto (coluna nova, lida por quem vê o projeto).
--
-- SÓ ACRESCENTA uma coluna a "projetos" e duas funções/gatilhos. Não apaga nem reescreve nada do que já existe.
--   projetos.proposta_link   ligação (https://…) ou caminho da proposta adjudicada; '' = sem proposta registada
--
-- Como se preenche:
--   1) já agora, para os projetos que estão ligados a uma oportunidade do CRM (só os que ainda não têm link): a proposta aceite da
--      oportunidade, ou, se nenhuma estiver aceite, a de versão mais alta (a mesma regra do CRM) — só se tiver documento registado;
--   2) daqui em diante, sempre que no CRM se grava uma proposta (documento/estado) ou se liga uma oportunidade a um projeto;
--   3) à mão, no próprio projeto (Administrador ou gestor do projeto) — para projetos que não vieram do CRM.
-- O gatilho nunca apaga um link: só escreve quando a proposta tem documento registado.
-- Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.projetos add column if not exists proposta_link text not null default '';

-- Copia o documento da proposta vigente de uma oportunidade para o projeto a que ela está ligada.
create or replace function public.projeto_sincronizar_proposta(p_oportunidade uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_projeto uuid;
  v_link text;
begin
  select o.projeto_id into v_projeto from public.crm_oportunidades o where o.id = p_oportunidade;
  if v_projeto is null then return; end if;
  select pr.caminho_documento into v_link
  from public.crm_propostas pr
  where pr.oportunidade_id = p_oportunidade and btrim(pr.caminho_documento) <> ''
  order by (pr.estado = 'aceite') desc, pr.versao desc, pr.atualizado_em desc
  limit 1;
  if v_link is null then return; end if;
  update public.projetos set proposta_link = btrim(v_link) where id = v_projeto and proposta_link is distinct from btrim(v_link);
end;
$$;

create or replace function public.projeto_proposta_apos_proposta()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform public.projeto_sincronizar_proposta(new.oportunidade_id);
  return new;
end;
$$;

create or replace function public.projeto_proposta_apos_oportunidade()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.projeto_id is not null then perform public.projeto_sincronizar_proposta(new.id); end if;
  return new;
end;
$$;

drop trigger if exists projeto_proposta_apos_proposta on public.crm_propostas;
create trigger projeto_proposta_apos_proposta
  after insert or update of caminho_documento, estado, versao on public.crm_propostas
  for each row execute function public.projeto_proposta_apos_proposta();

drop trigger if exists projeto_proposta_apos_oportunidade on public.crm_oportunidades;
create trigger projeto_proposta_apos_oportunidade
  after insert or update of projeto_id on public.crm_oportunidades
  for each row execute function public.projeto_proposta_apos_oportunidade();

-- Preenchimento inicial dos projetos que já estão ligados a uma oportunidade (só onde ainda não há link).
update public.projetos p
set proposta_link = x.link
from (
  select distinct on (o.projeto_id) o.projeto_id, btrim(pr.caminho_documento) as link
  from public.crm_oportunidades o
  join public.crm_propostas pr on pr.oportunidade_id = o.id
  where o.projeto_id is not null and btrim(pr.caminho_documento) <> ''
  order by o.projeto_id, (pr.estado = 'aceite') desc, pr.versao desc, pr.atualizado_em desc
) x
where x.projeto_id = p.id and p.proposta_link = '';

notify pgrst, 'reload schema';

-- ============================================================================
-- (mesmo bloco de supabase/licencas.sql)
-- ============================================================================
-- Licenças de software (módulo "Ativos → Licenças"): valor, responsável, departamento, renovação, projeto e financiamento
--
-- SÓ CRIA uma tabela nova e duas funções. Não altera nem apaga nenhum dado existente. Seguro de correr mais do que uma vez.
--
-- Uma linha por licença (ou por subscrição):
--   tipo                 'subscricao' (paga a cada período) | 'perpetua' (aquisição única)
--   periodicidade        'mensal' | 'anual' (subscrição) | 'unica' (perpétua). Subscrição ⇔ não 'unica'.
--   valor                valor TOTAL de cada período (subscrição) ou de aquisição (perpétua), em € sem IVA.
--                        O valor anual equivalente é calculado pela app (mensal × 12).
--   n_licencas           n.º de lugares/licenças (informativo; o valor é sempre o total)
--   responsavel_id       a quem pertence (recursos.id)
--   departamento_id      departamento a que pertence (departamentos.id) — decide quem vê (ver a RLS abaixo)
--   data_renovacao       próxima renovação; renovacao_automatica = a app avança a data sozinha (mensal/anual) para a próxima ocorrência
--   projeto_id           projeto da app que a suporta (opcional); projeto_nome guarda o rótulo (ou texto livre, se o projeto não estiver na app)
--   taxa_financiamento   % do valor que é financiada pelo projeto (0 a 100); o resto fica a cargo do departamento
--   estado               ciclo de uma licença nova: 'por_aprovar' (pedida, a aguardar o Diretor do departamento)
--                        → 'em_aquisicao' (aprovada, a ser comprada) → 'ativa' (adquirida). Também: 'recusada' (o Diretor não aprovou),
--                        'cancelada', 'expirada'. "A renovar" não é um estado: deriva da data de renovação.
--                        Só as 'ativa' contam para os custos; 'por_aprovar' e 'em_aquisicao' aparecem à parte, como previsão.
--   decisao_*            quem aprovou/recusou, quando, e o motivo (se recusada) — preenchidos pela app ao decidir
--
-- Quem vê/edita (decidido NA BASE DE DADOS, porque são valores de custo): o Administrador vê todas; o Diretor de um departamento
-- vê e edita só as licenças do seu departamento. Mais ninguém. (Uma licença sem departamento só o Administrador a vê.)
-- ============================================================================
create table if not exists public.licencas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) > 0),
  fornecedor text not null default '',
  tipo text not null default 'subscricao' check (tipo in ('subscricao', 'perpetua')),
  periodicidade text not null default 'anual' check (periodicidade in ('mensal', 'anual', 'unica')),
  n_licencas integer check (n_licencas is null or n_licencas >= 0),
  valor numeric not null default 0 check (valor >= 0),
  responsavel_id uuid references public.recursos(id) on delete set null,
  departamento_id uuid references public.departamentos(id) on delete set null,
  data_inicio date,
  data_renovacao date,
  renovacao_automatica boolean not null default true,
  projeto_id uuid references public.projetos(id) on delete set null,
  projeto_nome text not null default '',
  taxa_financiamento numeric not null default 0 check (taxa_financiamento >= 0 and taxa_financiamento <= 100),
  estado text not null default 'ativa' check (estado in ('por_aprovar', 'em_aquisicao', 'ativa', 'cancelada', 'expirada', 'recusada')),
  ligacao text not null default '',
  notas text not null default '',
  criado_por_user uuid,
  criado_por_nome text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_por_nome text not null default '',
  atualizado_em timestamptz not null default now(),
  check ((tipo = 'perpetua') = (periodicidade = 'unica'))
);
create index if not exists licencas_departamento_idx on public.licencas(departamento_id);
create index if not exists licencas_renovacao_idx on public.licencas(data_renovacao);
create index if not exists licencas_projeto_idx on public.licencas(projeto_id);

-- Pode esta pessoa ver/editar licenças DESTE departamento? Administrador: sempre. Diretor: só do seu departamento.
create or replace function public.licencas_pode(p_departamento uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.recursos r
    where r.auth_user_id = auth.uid()
      and (
        r.acesso = 'admin'
        or (p_departamento is not null and exists (
              select 1 from public.departamentos d where d.id = p_departamento and d.diretor_id = r.id))
      )
  );
$$;
grant execute on function public.licencas_pode(uuid) to authenticated;

-- Tem esta pessoa acesso ao módulo (Administrador, ou Diretor de algum departamento)? Só serve para a app mostrar/esconder o menu.
create or replace function public.licencas_tem_acesso()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.recursos r
    where r.auth_user_id = auth.uid()
      and (r.acesso = 'admin' or exists (select 1 from public.departamentos d where d.diretor_id = r.id))
  );
$$;
grant execute on function public.licencas_tem_acesso() to authenticated;

alter table public.licencas enable row level security;
drop policy if exists "licencas_por_departamento" on public.licencas;
create policy "licencas_por_departamento" on public.licencas for all
  using (public.licencas_pode(departamento_id)) with check (public.licencas_pode(departamento_id));
grant select, insert, update, delete on public.licencas to authenticated;
grant select, insert, update, delete on public.licencas to service_role;

-- ---------------------------------------------------------------------------
-- Estados "por aprovar" → "em processo de aquisição" → "ativa" (e "recusada") + registo da decisão.
-- Em bases onde a tabela já existia (versões anteriores), isto alarga o estado permitido e acrescenta as colunas; é seguro repetir.
-- ---------------------------------------------------------------------------
alter table public.licencas add column if not exists decisao_por_nome text not null default '';
alter table public.licencas add column if not exists decisao_em timestamptz;
alter table public.licencas add column if not exists motivo_decisao text not null default '';
do $$
begin
  -- Só na primeira vez (enquanto o estado "por_aprovar" ainda não é permitido). Antes, "em_aquisicao" queria dizer "pedida, a aguardar
  -- aprovação do Diretor": as que ainda não tiveram decisão passam a "por_aprovar". Nas vezes seguintes não toca em nada.
  if not exists (select 1 from pg_constraint where conrelid = 'public.licencas'::regclass and conname = 'licencas_estado_check'
                   and pg_get_constraintdef(oid) like '%por_aprovar%') then
    alter table public.licencas drop constraint if exists licencas_estado_check;
    alter table public.licencas add constraint licencas_estado_check
      check (estado in ('por_aprovar', 'em_aquisicao', 'ativa', 'cancelada', 'expirada', 'recusada'));
    update public.licencas set estado = 'por_aprovar' where estado = 'em_aquisicao' and decisao_em is null;
  end if;
end $$;

notify pgrst, 'reload schema';

-- Cliente do projeto ligado à conta do CRM (supabase/projeto_conta.sql). Sem chave estrangeira (o CRM não entra no backup).
alter table public.projetos add column if not exists conta_id uuid;

-- ============================================================================
-- Segurança das contas (2026-11-27, ver seguranca_contas.sql). Tem de ficar NO FIM deste ficheiro.
-- Tabelas novas: usar  using ((select public.app_conta_ativa()))  e nunca só a sessão iniciada.
-- No Supabase, o registo público de contas tem de estar desligado (Authentication > Sign In / Providers).
-- ============================================================================
-- ---------- 1. Quem tem acesso ----------
create or replace function public.app_conta_ativa() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.recursos r
    where r.auth_user_id = auth.uid()
      and coalesce(r.ativo, true)
      and (r.data_saida is null or r.data_saida >= current_date)
  );
$$;

create or replace function public.app_e_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_conta_ativa()
     and exists (select 1 from public.recursos r where r.auth_user_id = auth.uid() and r.acesso = 'admin');
$$;

-- As regras do CRM e das Licenças passam a exigir também que a pessoa esteja ativa.
create or replace function public.crm_e_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_e_admin();
$$;

create or replace function public.crm_tem_acesso() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_conta_ativa() and exists (
    select 1 from public.recursos r
    where r.auth_user_id = auth.uid()
      and (
        r.acesso = 'admin'
        or r.crm_acesso
        or exists (select 1 from public.departamentos d where d.diretor_id = r.id)
        or exists (select 1 from public.equipas e where e.lider_id = r.id)
      )
  );
$$;

create or replace function public.licencas_pode(p_departamento uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_conta_ativa() and exists (
    select 1 from public.recursos r
    where r.auth_user_id = auth.uid()
      and (
        r.acesso = 'admin'
        or (p_departamento is not null and exists (
              select 1 from public.departamentos d where d.id = p_departamento and d.diretor_id = r.id))
      )
  );
$$;

create or replace function public.licencas_tem_acesso() returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_conta_ativa() and exists (
    select 1 from public.recursos r
    where r.auth_user_id = auth.uid()
      and (r.acesso = 'admin' or exists (select 1 from public.departamentos d where d.diretor_id = r.id))
  );
$$;

-- Todas as regras que hoje só pedem "sessão iniciada" passam a pedir "pessoa ativa".
do $$
declare
  antiga constant text := '(auth.role() = ''authenticated''::text)';
  p record;
begin
  for p in
    select tablename, policyname, qual, with_check from pg_policies
    where schemaname = 'public' and (qual = antiga or with_check = antiga)
  loop
    execute format('alter policy %I on public.%I %s %s', p.policyname, p.tablename,
      case when p.qual is not null then 'using ((select public.app_conta_ativa()))' else '' end,
      case when p.with_check is not null then 'with check ((select public.app_conta_ativa()))' else '' end);
  end loop;
end $$;

-- ---------- 2. Contas novas ----------
-- Antes: qualquer conta nova criava uma pessoa. Agora só se liga a uma pessoa já registada com o mesmo email.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.recursos set auth_user_id = new.id
  where id = (select r.id from public.recursos r where lower(r.email) = lower(new.email) and r.auth_user_id is null limit 1);
  return new;
end;
$$;

-- Se a conta for criada antes da pessoa, a ligação faz-se quando o Administrador gravar a pessoa com esse email.
create or replace function public.recursos_ligar_conta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.auth_user_id is null and coalesce(new.email, '') <> '' then
    new.auth_user_id := (
      select u.id from auth.users u
      where lower(u.email) = lower(new.email)
        and not exists (select 1 from public.recursos r where r.auth_user_id = u.id)
      limit 1);
  end if;
  return new;
end;
$$;

-- ---------- 3. Pessoas, equipas e departamentos: só o Administrador ----------
-- Só se aplica a pedidos da app (com ou sem sessão). Funções do servidor, SQL Editor e criação de contas não são afetados.
create or replace function public.recursos_proteger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r public.recursos;
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') or public.app_e_admin() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception 'Só o Administrador pode eliminar pessoas.'; end if;
  if tg_op = 'INSERT' then
    -- a app grava com "inserir ou atualizar": se a pessoa já existe, é a regra de atualização que decide
    if exists (select 1 from public.recursos x where x.id = new.id) then return new; end if;
    raise exception 'Só o Administrador pode criar pessoas.';
  end if;
  r := old;  -- tudo fica como estava (incluindo colunas que venham a ser criadas)
  if old.auth_user_id = auth.uid() then
    r.nome := new.nome;
    r.lembretes_email := new.lembretes_email;
    r.resumo_secoes := new.resumo_secoes;
  end if;
  return r;
end;
$$;

create or replace function public.organica_proteger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  existe boolean;
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') or public.app_e_admin() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception 'Só o Administrador pode eliminar equipas ou departamentos.'; end if;
  if tg_op = 'INSERT' then
    execute format('select exists (select 1 from public.%I where id = $1)', tg_table_name) into existe using new.id;
    if existe then return new; end if;
    raise exception 'Só o Administrador pode criar equipas ou departamentos.';
  end if;
  return old;
end;
$$;

drop trigger if exists a_proteger on public.recursos;
create trigger a_proteger before insert or update or delete on public.recursos
  for each row execute function public.recursos_proteger();

drop trigger if exists b_ligar_conta on public.recursos;
create trigger b_ligar_conta before insert or update on public.recursos
  for each row execute function public.recursos_ligar_conta();

drop trigger if exists a_proteger on public.equipas;
create trigger a_proteger before insert or update or delete on public.equipas
  for each row execute function public.organica_proteger();

drop trigger if exists a_proteger on public.departamentos;
create trigger a_proteger before insert or update or delete on public.departamentos
  for each row execute function public.organica_proteger();

-- ---------- 4. Funções ----------
-- Gravar um projeto passa a correr com as permissões de quem grava (as regras acima), e exige sessão.
alter function public.gravar_filhos_projeto(uuid, jsonb, jsonb, jsonb, jsonb, jsonb) security invoker;
revoke execute on function public.gravar_filhos_projeto(uuid, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.gravar_filhos_projeto(uuid, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated, service_role;

-- Só usadas internamente pela base de dados: ninguém as chama de fora.
revoke execute on function public.projeto_sincronizar_proposta(uuid) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.projeto_proposta_apos_oportunidade() from public, anon, authenticated;
revoke execute on function public.projeto_proposta_apos_proposta() from public, anon, authenticated;
revoke execute on function public.recursos_ligar_conta() from public, anon, authenticated;
revoke execute on function public.recursos_proteger() from public, anon, authenticated;
revoke execute on function public.organica_proteger() from public, anon, authenticated;

notify pgrst, 'reload schema';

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

-- ============================================================================
-- Data real de conclusão do projeto
--
-- Quem dá um projeto por concluído indica a data em que ele terminou de facto (não o fim previsto). A partir desse mês, o valor
-- vendido que as horas registadas não cobriram passa a contar como reconhecido (ver js/analise-financeira.js).
--
-- SÓ ACRESCENTA uma coluna a "projetos". Não apaga nem reescreve nada do que já existe: os projetos já concluídos ficam sem data
-- (a app assinala-os) até alguém a indicar.
--   projetos.data_conclusao   data real de conclusão; vazio = não concluído, ou concluído sem a data indicada
-- Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.projetos add column if not exists data_conclusao date;

notify pgrst, 'reload schema';

-- ============================================================================
-- Nº GIAF da conta (cliente)
--
-- Número da entidade no sistema interno do CITEVE (GIAF). Não confundir com a referência GIAF das oportunidades e dos
-- projetos (ano/obra). Texto, para guardar tal como vem (zeros à esquerda incluídos).
--
-- SÓ ACRESCENTA uma coluna (vazia) a "crm_contas" e um índice. Não apaga nem reescreve nada do que já existe.
-- Seguro de correr mais do que uma vez.
-- ============================================================================
alter table public.crm_contas add column if not exists numero_giaf text;
create index if not exists crm_contas_numero_giaf_idx on public.crm_contas(numero_giaf);

notify pgrst, 'reload schema';

-- ============================================================================
-- (mesmo bloco de supabase/clientes_sem_crm.sql)
-- ============================================================================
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

-- Reserva de viaturas: outras pessoas (registadas na app) que vão na viatura.
-- Acrescenta uma coluna; os pedidos existentes ficam com a lista vazia. Pode correr-se mais do que uma vez.
alter table public.reservas_viatura
  add column if not exists participantes jsonb not null default '[]'::jsonb;
comment on column public.reservas_viatura.participantes is
  'Outras pessoas que vão na viatura: [{id, nome}]. Vão em conhecimento no email do pedido.';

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

-- ============================================================================
-- (mesmo bloco de supabase/crm_interesses.sql)
-- ============================================================================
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

-- ============================================================================
-- (mesmo bloco de supabase/crm_calls.sql)
-- ============================================================================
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

-- ============================================================================
-- (mesmo bloco de supabase/tipos_notas_obrigatorias.sql)
-- Tipos de trabalho com "Notas obrigatórias": só acrescenta uma coluna, desmarcada por omissão.
-- ============================================================================
alter table public.tipos_trabalho add column if not exists notas_obrigatorias boolean not null default false;

notify pgrst, 'reload schema';
