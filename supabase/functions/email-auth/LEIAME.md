# email-auth — recuperar a password por código

Hook **Send Email** do Supabase Auth: envia o código de recuperação de password pela caixa do Microsoft 365 que a app já
usa (os mesmos segredos `MS_*` dos lembretes). Só aceita pedidos assinados pelo Supabase. Não escreve códigos nos registos.

## Instalação
1. Publicar: `npx supabase functions deploy email-auth --no-verify-jwt`
2. Supabase → **Authentication → Hooks** → adicionar **Send Email** (HTTPS) com o endereço
   `https://<ref>.supabase.co/functions/v1/email-auth` e gerar o segredo.
3. Supabase → **Edge Functions → Secrets** → criar `SEND_EMAIL_HOOK_SECRET` com esse segredo (o valor inteiro, `v1,whsec_…`).
4. Experimentar no ecrã de entrada: **Esqueci-me da password**.

O registo público continua desligado. Desativar o hook volta ao envio de origem do Supabase (só para a equipa do projeto).

Testes: `deno test supabase/functions/email-auth/logica_test.ts`
