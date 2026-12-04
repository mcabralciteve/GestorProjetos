-- ENSAIO DE RESTAURO: prova que o backup chega para reconstruir a base de dados. Gera estrutura + contas + dados,
-- reconstrói tudo num esquema à parte (_ensaio_restauro), compara linha a linha e definição a definição com o original e,
-- no fim, lança de propósito um erro com o resultado — o que DESFAZ tudo. Nada fica gravado. Correr no SQL Editor.
-- O "ERRO" que aparece é o relatório; está tudo bem se disser "diferencas_dados=0 … so_no_original=0 so_no_restauro=0".
do $ensaio$
declare
  estrutura text; dados text; contas text; q text;
  r record; n bigint; dif bigint;
  tabelas int := 0; linhas bigint := 0; dif_dados bigint := 0; dif_contas bigint := 0; n_contas bigint := 0;
  quais text := '';
  original text[]; restauro text[]; so_o text[]; so_r text[];
begin
  set local search_path = pg_catalog;
  set local lock_timeout = '3s';
  estrutura := public.gerar_backup_estrutura();
  dados := public.gerar_backup_sql();
  contas := public.gerar_backup_contas(true);

  -- Fora do ensaio o que é do projeto inteiro (extensões, gatilho em auth.users, armazenamento, tempo real).
  estrutura := split_part(estrutura, E'\n-- [extensoes]', 1) || E'\n-- [tipos e sequencias]' || split_part(estrutura, E'\n-- [tipos e sequencias]', 2);
  estrutura := split_part(estrutura, E'\n-- [gatilhos das contas]', 1) || E'\n-- [fim dos gatilhos das contas]' || split_part(estrutura, E'\n-- [fim dos gatilhos das contas]', 2);
  estrutura := split_part(estrutura, E'\n-- [tempo real]', 1) || E'\nreset check_function_bodies;';
  estrutura := regexp_replace(estrutura, '\mpublic\.', '_ensaio_restauro.', 'g');

  create schema _ensaio_restauro;
  execute estrutura;

  dados := regexp_replace(dados, '(insert into |null::)public\.', '\1_ensaio_restauro.', 'g');
  dados := regexp_replace(dados, E'\n(begin|commit);(?=\n)', '', 'g');
  execute dados;

  create table _ensaio_restauro.users (like auth.users including defaults including generated including indexes);
  create table _ensaio_restauro.identities (like auth.identities including defaults including generated including indexes);
  contas := regexp_replace(contas, '(insert into |null::)auth\.', '\1_ensaio_restauro.', 'g');
  execute contas;

  -- Dados: cada linha de um lado tem de existir igual no outro.
  for r in select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname loop
    execute format('select (select count(*) from public.%1$I), (select count(*) from (
        (select to_jsonb(a)::text from public.%1$I a except all select to_jsonb(b)::text from _ensaio_restauro.%1$I b)
        union all
        (select to_jsonb(b)::text from _ensaio_restauro.%1$I b except all select to_jsonb(a)::text from public.%1$I a)) d)', r.relname)
      into n, dif;
    tabelas := tabelas + 1; linhas := linhas + n; dif_dados := dif_dados + dif;
    if dif > 0 then quais := quais || r.relname || '(' || dif || ') '; end if;
  end loop;
  for r in select unnest(array['users', 'identities']) as relname loop
    execute format($c$select (select count(*) from _ensaio_restauro.%1$I), (select count(*) from (
        (select (to_jsonb(a) - array['confirmation_token','recovery_token','email_change_token_new','email_change_token_current','phone_change_token','reauthentication_token'])::text from auth.%1$I a
         except all select (to_jsonb(b) - array['confirmation_token','recovery_token','email_change_token_new','email_change_token_current','phone_change_token','reauthentication_token'])::text from _ensaio_restauro.%1$I b)) d)$c$, r.relname)
      into n, dif;
    n_contas := n_contas + n; dif_contas := dif_contas + dif;
  end loop;

  -- Estrutura: colunas, restrições, índices, gatilhos, funções, políticas e permissões.
  q := $q$
    select 'coluna ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') as s
      from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where c.relnamespace = $1 and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
    union all select 'restricao ' || c.relname || ' ' || k.conname || ' ' || pg_get_constraintdef(k.oid) from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = $1
    union all select 'indice ' || pg_get_indexdef(i.indexrelid) from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = $1 and c.relname not in ('users', 'identities')
    union all select 'gatilho ' || pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = $1 and not t.tgisinternal
    union all select 'funcao ' || pg_get_functiondef(p.oid) from pg_proc p where p.pronamespace = $1 and p.prokind in ('f', 'p')
    union all select 'politica ' || p.tablename || ' ' || p.policyname || ' ' || p.permissive || ' ' || p.cmd || ' ' || p.roles::text || ' ' || coalesce(p.qual, '') || ' | ' || coalesce(p.with_check, '')
      from pg_policies p join pg_namespace ns on ns.nspname = p.schemaname where ns.oid = $1
    union all select 'rls ' || c.relname || ' ' || c.relrowsecurity::text || ' ' || c.relforcerowsecurity::text from pg_class c where c.relnamespace = $1 and c.relkind = 'r' and c.relname not in ('users', 'identities')
    union all select 'permissao ' || c.relname || ' ' || coalesce((select string_agg(x.grantee::text || ':' || x.privilege_type, ',' order by x.grantee, x.privilege_type) from aclexplode(c.relacl) x where x.grantee <> c.relowner), '')
      from pg_class c where c.relnamespace = $1 and c.relkind = 'r' and c.relname not in ('users', 'identities')
    union all select 'permissao_coluna ' || c.relname || '.' || a.attname || ' ' || (select string_agg(x.grantee::text || ':' || x.privilege_type, ',' order by x.grantee, x.privilege_type) from aclexplode(a.attacl) x)
      from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = $1 and a.attacl is not null and c.relname not in ('users', 'identities')
    union all select 'permissao_funcao ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') ' || coalesce((select string_agg(x.grantee::text, ',' order by x.grantee) from aclexplode(p.proacl) x where x.grantee <> p.proowner), '-')
      from pg_proc p where p.pronamespace = $1 and p.prokind in ('f', 'p')
  $q$;
  execute 'select array_agg(replace(s, ''_ensaio_restauro.'', ''public.'')) from (' || q || ') z where s !~ ''^coluna (users|identities)\.'' and s !~ ''^restricao (users|identities) '''
    into original using 'public'::regnamespace;
  execute 'select array_agg(replace(s, ''_ensaio_restauro.'', ''public.'')) from (' || q || ') z where s !~ ''^coluna (users|identities)\.'' and s !~ ''^restricao (users|identities) '''
    into restauro using '_ensaio_restauro'::regnamespace;
  select array_agg(x) into so_o from (select unnest(original) x except all select unnest(restauro)) d;
  select array_agg(x) into so_r from (select unnest(restauro) x except all select unnest(original)) d;

  raise exception 'ENSAIO DE RESTAURO (nada ficou gravado): tabelas=% linhas=% diferencas_dados=% % | contas+identidades=% diferencas_contas=% | definicoes=% so_no_original=% so_no_restauro=% | %',
    tabelas, linhas, dif_dados, quais, n_contas, dif_contas, cardinality(original),
    coalesce(cardinality(so_o), 0), coalesce(cardinality(so_r), 0),
    left(coalesce(array_to_string(so_o[1:6], E'\n'), '') || E'\n--- restauro:\n' || coalesce(array_to_string(so_r[1:6], E'\n'), ''), 3000);
end $ensaio$;
