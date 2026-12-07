// Hook "Send Email" do Supabase Auth: envia os emails de autenticação (o código para recuperar a password) pela mesma caixa do
// Microsoft 365 que os lembretes. Só o Supabase Auth a pode chamar: o pedido vem assinado com o segredo do hook
// (SEND_EMAIL_HOOK_SECRET). Implantar com --no-verify-jwt (a assinatura é verificada no código). Nunca escreve códigos nos registos.
import { Webhook } from 'npm:standardwebhooks@1.0.0';
import { enviar } from '../_shared/comum.ts';
import { type DadosEmail, mensagensAEnviar, type Utilizador } from './logica.ts';

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
const falha = (status: number, message: string) => resposta({ error: { http_code: status, message } }, status);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return falha(405, 'Método não suportado.');
  const segredo = (Deno.env.get('SEND_EMAIL_HOOK_SECRET') ?? '').replace('v1,whsec_', '');
  if (!segredo) return falha(500, 'Falta o segredo SEND_EMAIL_HOOK_SECRET.');
  const corpo = await req.text();
  let pedido: { user: Utilizador; email_data: DadosEmail };
  try {
    pedido = new Webhook(segredo).verify(corpo, Object.fromEntries(req.headers)) as typeof pedido;
  } catch {
    return falha(401, 'Assinatura inválida.');
  }
  try {
    for (const m of mensagensAEnviar(pedido.user, pedido.email_data)) {
      await enviar(m.para, { assunto: m.assunto, texto: m.texto, html: m.html });
    }
    return resposta({});
  } catch (e) {
    console.error('email-auth: envio falhou:', e instanceof Error ? e.message : String(e));
    return falha(500, 'Error sending email.');
  }
});
