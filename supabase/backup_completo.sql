-- Backup COMPLETO: estrutura + contas de login + dados, gerados pela própria base de dados. Correr depois de
-- backup_automatico.sql. Só cria/substitui funções (não mexe em dados nem em tabelas) e é seguro correr mais do que uma vez.
--
--   public.gerar_backup_sql()        — dados de TODAS as tabelas de "public" (já existia; passa a "stable", para todas as
--                                      tabelas serem lidas no mesmo instante, mesmo que alguém grave a meio).
--   public.gerar_backup_estrutura()  — estrutura lida do catálogo (tabelas, funções, restrições, índices, vistas, gatilhos,
--                                      RLS, permissões, buckets e agendamentos), por isso nunca fica desatualizada.
--   public.gerar_backup_contas()     — contas de login (auth.users e auth.identities), sem tokens de uso único.
--   public.backup_completo_admin()   — o botão "Backup completo" das Definições (só Administrador; sem passwords).
--   public.backup_estado_admin()     — para as Definições mostrarem os últimos backups automáticos (só Administrador).
--
-- As três "gerar_…" só podem ser chamadas pela service role (a Edge Function backup-automatico).

-- ---------------------------------------------------------------------------------------------------------------- dados
create or replace function public.gerar_backup_sql()
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  restantes text[];
  ordem text[] := '{}';
  t text;
  pendente boolean;
  progresso boolean;
  n bigint;
  desloc bigint;
  js jsonb;
  colunas text;
  sobrepor text;
  total_linhas bigint := 0;
  cab text[] := '{}';
  corpo text[] := '{}';
  passo constant int := 250;
begin
  -- Ordem das tabelas: as referenciadas (chaves estrangeiras) antes das que as referenciam. Ciclos e auto-referências
  -- ficam no fim por ordem alfabética — o script de restauro desliga a verificação das chaves (session_replication_role).
  select coalesce(array_agg(c.relname::text order by c.relname), '{}') into restantes
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r';
  loop
    exit when coalesce(array_length(restantes, 1), 0) = 0;
    progresso := false;
    foreach t in array restantes loop
      select exists (
        select 1 from pg_constraint k
          join pg_class tc on tc.oid = k.conrelid
          join pg_class rc on rc.oid = k.confrelid
         where k.contype = 'f' and tc.relnamespace = 'public'::regnamespace and tc.relname = t
           and rc.relnamespace = 'public'::regnamespace and rc.relname <> t and rc.relname = any (restantes)
      ) into pendente;
      if not pendente then
        ordem := ordem || t;
        restantes := array_remove(restantes, t);
        progresso := true;
      end if;
    end loop;
    if not progresso then
      ordem := ordem || restantes;
      restantes := '{}';
    end if;
  end loop;

  -- Contagens (vão para o cabeçalho) e corpo.
  foreach t in array ordem loop
    execute format('select count(*) from public.%I', t) into n;
    total_linhas := total_linhas + n;
    cab := cab || format('-- tabela %s: %s', t, n);
    if n = 0 then continue; end if;
    -- Colunas calculadas ("generated") não se inserem; colunas de identidade exigem "overriding system value".
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
           case when bool_or(a.attidentity = 'a') then ' overriding system value' else '' end
      into colunas, sobrepor
      from pg_attribute a
     where a.attrelid = format('public.%I', t)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
    corpo := corpo || format(E'\n-- ---------- %s (%s linha(s)) ----------', t, n);
    desloc := 0;
    while desloc < n loop
      execute format('select jsonb_agg(to_jsonb(x)) from (select * from public.%I order by ctid limit %s offset %s) x', t, passo, desloc) into js;
      exit when js is null;
      if position('$fio$' in js::text) > 0 then
        raise exception 'dados da tabela % contêm a marca $fio$ — mudar a marca no gerar_backup_sql', t;
      end if;
      corpo := corpo || format('insert into public.%I (%s)%s select %s from jsonb_populate_recordset(null::public.%I, $fio$%s$fio$::jsonb) on conflict do nothing;',
                               t, colunas, sobrepor, colunas, t, js::text);
      desloc := desloc + passo;
    end loop;
  end loop;

  return array_to_string(array[
    '-- ============================================================================',
    format('-- Backup de DADOS do FIO — gerado em %s (UTC)', to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')),
    '-- ============================================================================',
    '-- Como restaurar (guia completo: supabase/RESTAURAR.md no repositório):',
    '--   - Recuperar linhas apagadas no projeto atual: basta correr este ficheiro (só acrescenta o que falta).',
    '--   - Projeto Supabase NOVO: 1) ficheiro da estrutura; 2) ficheiro das contas; 3) este ficheiro.',
    '-- Seguro correr duas vezes ("on conflict do nothing").',
    '-- Contagem de linhas por tabela (para conferir o restauro):',
    array_to_string(cab, E'\n'),
    format('-- TOTAL: %s tabela(s), %s linha(s)', coalesce(array_length(ordem, 1), 0), total_linhas),
    '-- ============================================================================',
    '',
    '-- As chaves estrangeiras e os gatilhos não correm durante a carga:',
    'set session_replication_role = replica;',
    'begin;',
    array_to_string(corpo, E'\n'),
    '',
    'commit;',
    'set session_replication_role = default;',
    format('-- FIM do backup — %s tabela(s), %s linha(s)', coalesce(array_length(ordem, 1), 0), total_linhas)
  ], E'\n');
end $$;

-- ------------------------------------------------------------------------------------------------------------ estrutura
-- search_path = pg_catalog: assim o Postgres escreve todos os nomes com o esquema (public.x, auth.uid()).
create or replace function public.gerar_backup_estrutura()
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog
as $gerar$
declare
  s text[] := '{}';
  r record;
  g record;
  txt text;
  n_tabelas int := 0;
  n_funcoes int := 0;
  n_politicas int := 0;
begin
  s := s || array[
    '-- ============================================================================',
    format('-- Backup da ESTRUTURA do FIO — gerado em %s (UTC) a partir da base de dados', to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')),
    '-- ============================================================================',
    '-- Só para um projeto Supabase NOVO (SQL Editor), por esta ordem: 1) este ficheiro; 2) contas; 3) dados.',
    '-- Segredos, Edge Functions e definições do painel não vão aqui: ver supabase/RESTAURAR.md no repositório.',
    '-- ============================================================================',
    'set check_function_bodies = off;'
  ]::text[];

  s := array_append(s, E'\n-- [extensoes]');
  for r in select e.extname, n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace
            where e.extname <> 'plpgsql' order by e.extname loop
    s := array_append(s, format('create extension if not exists %I with schema %I;', r.extname, r.nspname));
  end loop;

  s := array_append(s, E'\n-- [tipos e sequencias]');
  for r in select t.oid, t.typname from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype = 'e' order by t.typname loop
    select string_agg(quote_literal(e.enumlabel), ', ' order by e.enumsortorder) into txt from pg_enum e where e.enumtypid = r.oid;
    s := array_append(s, format('create type public.%I as enum (%s);', r.typname, txt));
  end loop;
  for r in select c.oid, c.relname, q.seqtypid, q.seqincrement, q.seqstart from pg_sequence q join pg_class c on c.oid = q.seqrelid
            where c.relnamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'i')
            order by c.relname loop
    s := array_append(s, format('create sequence if not exists public.%I as %s increment by %s start with %s;',
                                r.relname, format_type(r.seqtypid, null), r.seqincrement, r.seqstart));
    if pg_sequence_last_value(r.oid) is not null then
      s := array_append(s, format('select pg_catalog.setval(%L, %s);', 'public.' || quote_ident(r.relname), pg_sequence_last_value(r.oid)));
    end if;
  end loop;

  s := array_append(s, E'\n-- [tabelas]');
  for r in select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by c.relname loop
    select string_agg('  ' || quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod)
             || case when a.attidentity = 'a' then ' generated always as identity'
                     when a.attidentity = 'd' then ' generated by default as identity'
                     when a.attgenerated = 's' then ' generated always as (' || pg_get_expr(d.adbin, d.adrelid) || ') stored'
                     else '' end
             || case when a.attnotnull then ' not null' else '' end, E',\n' order by a.attnum)
      into txt
      from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped;
    s := array_append(s, format(E'create table public.%I (\n%s\n);', r.relname, txt));
    n_tabelas := n_tabelas + 1;
  end loop;

  s := array_append(s, E'\n-- [funcoes]');
  for r in select p.oid from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
              and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
            order by p.proname, p.oid loop
    s := array_append(s, pg_get_functiondef(r.oid) || ';');
    n_funcoes := n_funcoes + 1;
  end loop;

  s := array_append(s, E'\n-- [valores por omissao]');
  for r in select c.relname, a.attname, pg_get_expr(d.adbin, d.adrelid) as expr
             from pg_attrdef d join pg_class c on c.oid = d.adrelid
             join pg_attribute a on a.attrelid = c.oid and a.attnum = d.adnum
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attgenerated = '' and not a.attisdropped
            order by c.relname, a.attnum loop
    s := array_append(s, format('alter table public.%I alter column %I set default %s;', r.relname, r.attname, r.expr));
  end loop;

  s := array_append(s, E'\n-- [chaves primarias, unicas e verificacoes]');
  for r in select c.relname, k.conname, pg_get_constraintdef(k.oid) as def
             from pg_constraint k join pg_class c on c.oid = k.conrelid
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and k.contype in ('p', 'u', 'c', 'x')
            order by case k.contype when 'p' then 1 when 'u' then 2 else 3 end, c.relname, k.conname loop
    s := array_append(s, format('alter table public.%I add constraint %I %s;', r.relname, r.conname, r.def));
  end loop;

  s := array_append(s, E'\n-- [indices]');
  for r in select pg_get_indexdef(i.indexrelid) as def
             from pg_index i join pg_class c on c.oid = i.indrelid join pg_class ic on ic.oid = i.indexrelid
            where c.relnamespace = 'public'::regnamespace
              and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid and k.conrelid = c.oid)
            order by ic.relname loop
    s := array_append(s, r.def || ';');
  end loop;

  s := array_append(s, E'\n-- [chaves estrangeiras]');
  for r in select c.relname, k.conname, pg_get_constraintdef(k.oid) as def
             from pg_constraint k join pg_class c on c.oid = k.conrelid
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and k.contype = 'f'
            order by c.relname, k.conname loop
    s := array_append(s, format('alter table public.%I add constraint %I %s;', r.relname, r.conname, r.def));
  end loop;

  s := array_append(s, E'\n-- [vistas]');
  for r in select c.oid, c.relname, c.relkind from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') order by c.oid loop
    s := array_append(s, format(E'create %s public.%I as\n%s', case when r.relkind = 'm' then 'materialized view' else 'or replace view' end, r.relname, pg_get_viewdef(r.oid, true)));
  end loop;

  s := array_append(s, E'\n-- [gatilhos]');
  for r in select t.oid, t.tgname, t.tgenabled, c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid
            where not t.tgisinternal and c.relnamespace = 'public'::regnamespace order by c.relname, t.tgname loop
    s := array_append(s, pg_get_triggerdef(r.oid) || ';');
    if r.tgenabled = 'D' then s := array_append(s, format('alter table public.%I disable trigger %I;', r.relname, r.tgname)); end if;
  end loop;
  s := array_append(s, E'\n-- [gatilhos das contas]');
  for r in select t.oid from pg_trigger t join pg_proc p on p.oid = t.tgfoid
            where not t.tgisinternal and t.tgrelid = 'auth.users'::regclass and p.pronamespace = 'public'::regnamespace order by t.tgname loop
    s := array_append(s, pg_get_triggerdef(r.oid) || ';');
  end loop;
  s := array_append(s, '-- [fim dos gatilhos das contas]');

  s := array_append(s, E'\n-- [seguranca por linha]');
  for r in select c.relname, c.relforcerowsecurity from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity order by c.relname loop
    s := array_append(s, format('alter table public.%I enable row level security;', r.relname));
    if r.relforcerowsecurity then s := array_append(s, format('alter table public.%I force row level security;', r.relname)); end if;
  end loop;
  for r in select * from pg_policies where schemaname in ('public', 'storage') order by schemaname, tablename, policyname loop
    s := array_append(s, format('create policy %I on %I.%I as %s for %s to %s%s%s;',
      r.policyname, r.schemaname, r.tablename, lower(r.permissive), lower(r.cmd),
      (select string_agg(quote_ident(x), ', ') from unnest(r.roles) x),
      case when r.qual is not null then ' using (' || r.qual || ')' else '' end,
      case when r.with_check is not null then ' with check (' || r.with_check || ')' else '' end));
    n_politicas := n_politicas + 1;
  end loop;

  -- Um projeto novo dá permissões por omissão: retiram-se primeiro e dão-se exatamente as atuais.
  s := array_append(s, E'\n-- [permissoes]');
  for r in select c.oid, c.relname, c.relacl, c.relowner from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm') order by c.relname loop
    if r.relacl is null then continue; end if;
    s := array_append(s, format('revoke all on table public.%I from public, anon, authenticated, service_role;', r.relname));
    for g in select case when x.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(x.grantee)) end as quem,
                    string_agg(lower(x.privilege_type), ', ' order by x.privilege_type) as privs
               from aclexplode(r.relacl) x where x.grantee <> r.relowner group by x.grantee order by 1 loop
      s := array_append(s, format('grant %s on table public.%I to %s;', g.privs, r.relname, g.quem));
    end loop;
  end loop;
  for r in select c.relname, x.privilege_type, case when x.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(x.grantee)) end as quem,
                  string_agg(quote_ident(a.attname), ', ' order by a.attnum) as cols
             from pg_attribute a join pg_class c on c.oid = a.attrelid cross join lateral aclexplode(a.attacl) x
            where c.relnamespace = 'public'::regnamespace and a.attacl is not null and not a.attisdropped
            group by c.relname, x.privilege_type, x.grantee order by 1, 2, 3 loop
    s := array_append(s, format('grant %s (%s) on table public.%I to %s;', lower(r.privilege_type), r.cols, r.relname, r.quem));
  end loop;
  for r in select p.oid, p.proname, p.proacl, p.proowner, pg_get_function_identity_arguments(p.oid) as args from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and p.proacl is not null
              and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
            order by p.proname, p.oid loop
    s := array_append(s, format('revoke all on function public.%I(%s) from public, anon, authenticated, service_role;', r.proname, r.args));
    for g in select case when x.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(x.grantee)) end as quem
               from aclexplode(r.proacl) x where x.grantee <> r.proowner order by 1 loop
      s := array_append(s, format('grant execute on function public.%I(%s) to %s;', r.proname, r.args, g.quem));
    end loop;
  end loop;

  s := array_append(s, E'\n-- [tempo real]');
  for r in select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by tablename loop
    s := array_append(s, format('alter publication supabase_realtime add table public.%I;', r.tablename));
  end loop;

  s := array_append(s, E'\n-- [armazenamento]');
  for r in select id, name, public, file_size_limit, allowed_mime_types from storage.buckets order by id loop
    s := array_append(s, format('insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values (%L, %L, %L, %L, %L) on conflict (id) do nothing;',
                                r.id, r.name, r.public, r.file_size_limit, r.allowed_mime_types));
  end loop;

  -- Agendamentos: NUNCA se escreve o comando (leva o CRON_SECRET) — só o nome, a hora e a função chamada.
  s := array_append(s, E'\n-- [agendamentos] recriar com os ficheiros supabase/functions/*/agendar_*.sql (pedem o <ref> e o CRON_SECRET)');
  if to_regclass('cron.job') is not null then
    for r in execute $cron$select jobname, schedule, active, (regexp_match(command, '/functions/v1/([a-z0-9-]+)'))[1] as funcao from cron.job order by jobname$cron$ loop
      s := array_append(s, format('--   %s | %s (UTC) | %s | função %s', r.jobname, r.schedule, case when r.active then 'ativo' else 'desligado' end, coalesce(r.funcao, '?')));
    end loop;
  end if;

  s := s || array[
    '',
    'reset check_function_bodies;',
    'notify pgrst, ''reload schema'';',
    format('-- FIM da estrutura — %s tabela(s), %s função(ões), %s política(s)', n_tabelas, n_funcoes, n_politicas)
  ]::text[];
  return array_to_string(s, E'\n');
end $gerar$;

-- --------------------------------------------------------------------------------------------------------------- contas
-- p_com_passwords = false (descarregamento pela app): as passwords (cifradas) ficam em branco e cada pessoa define uma nova.
-- Os tokens de uso único (confirmação, recuperação…) nunca vão.
create or replace function public.gerar_backup_contas(p_com_passwords boolean default true)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog
as $contas$
declare
  t text;
  colunas text;
  n bigint;
  js jsonb;
  corpo text[] := '{}';
  contagens text[] := '{}';
begin
  foreach t in array array['users', 'identities'] loop
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into colunas
      from pg_attribute a where a.attrelid = format('auth.%I', t)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
    execute format('select count(*), jsonb_agg(to_jsonb(x)) from auth.%I x', t) into n, js;
    contagens := array_append(contagens, format('-- contas %s: %s', t, n));
    if n = 0 then continue; end if;
    if t = 'users' then
      select jsonb_agg(e
               || (select coalesce(jsonb_object_agg(k, ''::text), '{}'::jsonb) from jsonb_object_keys(e) k
                    where k in ('confirmation_token', 'recovery_token', 'email_change_token_new', 'email_change_token_current', 'phone_change_token', 'reauthentication_token'))
               || case when p_com_passwords then '{}'::jsonb else jsonb_build_object('encrypted_password', '') end)
        into js from jsonb_array_elements(js) e;
    end if;
    if position('$fio$' in js::text) > 0 then raise exception 'as contas contêm a marca $fio$'; end if;
    corpo := array_append(corpo, format('insert into auth.%I (%s) select %s from jsonb_populate_recordset(null::auth.%I, $fio$%s$fio$::jsonb) on conflict do nothing;',
                                        t, colunas, colunas, t, js::text));
  end loop;
  return array_to_string(array[
    '-- ============================================================================',
    format('-- Backup das CONTAS DE LOGIN do FIO — gerado em %s (UTC)', to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')),
    '-- ============================================================================',
    case when p_com_passwords then '-- Inclui as passwords cifradas: ficheiro confidencial.'
         else '-- Sem passwords: depois do restauro cada pessoa define uma password nova.' end,
    '-- Projeto novo: correr depois do ficheiro da estrutura e antes do ficheiro dos dados.',
    array_to_string(contagens, E'\n'),
    '',
    'set session_replication_role = replica;',
    array_to_string(corpo, E'\n'),
    'set session_replication_role = default;',
    '-- FIM das contas'
  ], E'\n');
end $contas$;

-- ----------------------------------------------------------------------------------------------- para a app (só Admin)
create or replace function public.backup_completo_admin()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not coalesce(public.app_e_admin(), false) then
    raise exception 'Só o Administrador pode fazer o backup completo.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'gerado_em', now(),
    'estrutura', public.gerar_backup_estrutura(),
    'contas', public.gerar_backup_contas(false),
    'dados', public.gerar_backup_sql());
end $$;

create or replace function public.backup_estado_admin()
returns table (pasta text, ficheiro text, bytes bigint, gravado_em timestamptz, total bigint)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not coalesce(public.app_e_admin(), false) then
    raise exception 'Só o Administrador pode ver o estado dos backups.' using errcode = '42501';
  end if;
  return query
    select distinct on (split_part(o.name, '/', 1))
           split_part(o.name, '/', 1), split_part(o.name, '/', 2), (o.metadata->>'size')::bigint, o.updated_at,
           count(*) over (partition by split_part(o.name, '/', 1))
      from storage.objects o
     where o.bucket_id = 'backups-fio'
     order by split_part(o.name, '/', 1), split_part(o.name, '/', 2) desc;
end $$;

-- Quem pode chamar o quê. As "gerar_…" devolvem tudo: só a service role.
revoke all on function public.gerar_backup_sql() from public, anon, authenticated;
revoke all on function public.gerar_backup_estrutura() from public, anon, authenticated;
revoke all on function public.gerar_backup_contas(boolean) from public, anon, authenticated;
revoke all on function public.backup_completo_admin() from public, anon;
revoke all on function public.backup_estado_admin() from public, anon;
grant execute on function public.gerar_backup_sql() to service_role;
grant execute on function public.gerar_backup_estrutura() to service_role;
grant execute on function public.gerar_backup_contas(boolean) to service_role;
grant execute on function public.backup_completo_admin() to authenticated, service_role;
grant execute on function public.backup_estado_admin() to authenticated, service_role;

notify pgrst, 'reload schema';
