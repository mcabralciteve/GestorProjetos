# Backup e restauro do FIO

## O que é guardado

| Parte | Onde | Conteúdo |
|---|---|---|
| Dados | Storage `backups-fio/diario/` | todas as tabelas do schema `public` |
| Estrutura | `backups-fio/estrutura/` | extensões, tabelas, funções, restrições, índices, gatilhos, regras de acesso (RLS), permissões, buckets e a lista dos agendamentos |
| Contas de login | `backups-fio/contas/` | `auth.users` e `auth.identities`, **com as passwords cifradas** (confidencial) |
| Código | `backups-fio/codigo/` | `.zip` do ramo `main` do GitHub (app, SQL, Edge Functions, testes e este guia) |

- **Quando:** todas as madrugadas (03:00 UTC), pela Edge Function `backup-automatico`.
- **Retenção:** os últimos 30 dias + o primeiro de cada mês durante 12 meses.
- **Cópia fora do Supabase:** na app, *Configurações → Definições → Descarregar backup completo (.zip)* (estrutura, contas
  **sem** passwords, dados em `.sql` e Excel) e *Descarregar o código*. Guardar num local de acesso restrito.
- **Vigilância:** o mesmo cartão das Definições mostra a última cópia de cada parte; se alguma tiver mais de 26 horas (ou faltar),
  o Administrador vê um aviso no sino.

## O que NÃO está em nenhum backup (tem de ser reposto à mão)

1. **Segredos das Edge Functions** (painel → Edge Functions → Secrets). Guardar os valores num gestor de passwords:
   `CRON_SECRET` (pode ser um novo), `MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_SENDER_EMAIL`, `APP_URL`,
   `ANTHROPIC_API_KEY` e `ANTHROPIC_MODEL` (rascunhos com IA), `SEND_EMAIL_HOOK_SECRET` (emails de recuperação de password).
   Os `SUPABASE_*` são automáticos.
2. **Definições do painel do Supabase** (Authentication): registo público **desligado**; Site URL e Redirect URLs com o endereço
   da app; o hook *Send Email*, se estiver ativo.
3. **Microsoft Entra / Azure:** a aplicação que envia email e escreve no SharePoint, e as permissões dela.
4. **Documentos fora da app:** propostas, atas e ficheiros ligados por endereço vivem no SharePoint/OneDrive (a app só guarda o link).

## Recuperar dados apagados ou estragados (no projeto atual)

1. Descarregar o ficheiro dos dados de um dia bom (`backups-fio/diario/`).
2. Para repor **linhas apagadas**: correr o ficheiro inteiro no SQL Editor. Só acrescenta o que falta (`on conflict do nothing`);
   não mexe no que existe.
3. Para repor **valores alterados**: não correr o ficheiro inteiro. Carregá-lo num projeto ou esquema à parte e copiar só as linhas
   em causa — pedir ajuda antes de alterar produção.

## Reconstruir num projeto Supabase novo

1. Criar o projeto.
2. SQL Editor, por esta ordem, com os ficheiros do mesmo dia:
   1. `fio_estrutura_AAAA-MM-DD.sql`
   2. `fio_contas_AAAA-MM-DD.sql` (o do Storage traz as passwords; o do `.zip` da app não — cada pessoa define uma nova)
   3. `fio_AAAA-MM-DD.sql` (dados)

   Se o SQL Editor recusar o tamanho: `supabase db query --remote=<ref> -f <ficheiro>` ou `psql`.
3. Publicar as Edge Functions a partir do código:
   - `--no-verify-jwt`: `lembrete-horas`, `lembrete-agenda`, `lembrete-orcprev`, `acesso-pessoa`, `backup-automatico`, `email-auth`
   - sem essa opção (só utilizadores com sessão): `proposta-enviar`, `followup-rascunho`
4. Repor os segredos e as definições do painel (secção acima).
5. Agendamentos: correr os ficheiros `supabase/functions/*/agendar_*.sql`, trocando `<ref>` e `<CRON_SECRET>` **só no SQL Editor**.
   O fim do ficheiro da estrutura lista os que existiam e as horas.
6. Em `js/supabase-config.js`, pôr o endereço e a chave pública (anon) do projeto novo; publicar no GitHub.
7. Conferir: as contagens no cabeçalho do ficheiro dos dados; entrar na app; correr o backup e ver o estado nas Definições.

## Ensaiar o restauro

`supabase/testar_restauro.sql` reconstrói tudo num esquema à parte dentro da própria base de dados, compara linha a linha e
definição a definição, e no fim desfaz tudo (o resultado aparece como mensagem de "erro"). Correr depois de mudanças na
estrutura, ou de tempos a tempos. Enquanto corre (poucos segundos), as entradas na app podem esperar um instante.

Último ensaio: **04/12/2026** — 35 tabelas e 3272 linhas, 8 contas e 8 identidades, 820 definições: nenhuma diferença.
(O ensaio não cobre o que é do projeto inteiro: extensões, buckets, agendamentos e o gatilho em `auth.users`.)
