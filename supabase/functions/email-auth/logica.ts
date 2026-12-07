// Emails de autenticação (código para recuperar a password) — regras puras, testadas em logica_test.ts.
// O Supabase Auth chama a função "email-auth" (hook "Send Email") em vez de enviar ele o email.

export interface Utilizador { email?: string; new_email?: string; user_metadata?: { nome?: string } }
export interface DadosEmail { email_action_type?: string; token?: string; token_new?: string; token_hash?: string; token_hash_new?: string }
export interface Mensagem { para: string; assunto: string; texto: string; html: string }

const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const TEXTOS: Record<string, { assunto: string; intro: string }> = {
  recovery: { assunto: 'FIO — código para uma password nova', intro: 'Foi pedido um código para definires uma password nova no FIO.' },
  email_change: { assunto: 'FIO — confirmar o email', intro: 'Foi pedida a alteração do email da tua conta no FIO.' },
  outro: { assunto: 'FIO — código de confirmação', intro: 'Foi pedido um código de confirmação para a tua conta no FIO.' },
};

function mensagem(para: string, tipo: string, codigo: string, nome: string): Mensagem {
  const t = TEXTOS[tipo] ?? TEXTOS.outro;
  const ola = nome ? `Olá ${nome},` : 'Olá,';
  const onde = tipo === 'recovery' ? 'Escreve-o no ecrã de entrada do FIO, em "Esqueci-me da password", junto com a password nova.' : 'Escreve-o no FIO.';
  const fim = 'O código só serve uma vez e expira ao fim de pouco tempo. Se não foste tu a pedi-lo, ignora este email: a tua password não muda.';
  return {
    para, assunto: t.assunto,
    texto: `${ola}\n\n${t.intro}\n\nCódigo: ${codigo}\n\n${onde}\n\n${fim}`,
    html: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1f2a37;">
<p>${escapar(ola)}</p><p>${escapar(t.intro)}</p>
<p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:18px 0;">${escapar(codigo)}</p>
<p>${escapar(onde)}</p><p style="color:#6b7280;font-size:12px;">${escapar(fim)}</p></div>`,
  };
}

// Que emails enviar para um pedido do Supabase Auth. Os avisos ("…_notification") não se enviam. Na mudança de email o Supabase
// pode pedir dois: o código "token" para o endereço atual e o "token_new" para o novo (os nomes dos hashes vêm trocados, por
// compatibilidade, e não se usam aqui).
export function mensagensAEnviar(utilizador: Utilizador, dados: DadosEmail): Mensagem[] {
  const tipo = dados.email_action_type ?? '';
  if (tipo.endsWith('_notification')) return [];
  const nome = (utilizador.user_metadata?.nome ?? '').trim();
  const atual = (utilizador.email ?? '').trim(), novo = (utilizador.new_email ?? '').trim();
  if (tipo === 'email_change' && novo) {
    if (dados.token && dados.token_new && atual) return [mensagem(atual, tipo, dados.token, nome), mensagem(novo, tipo, dados.token_new, nome)];
    const codigo = dados.token || dados.token_new;
    return codigo ? [mensagem(novo, tipo, codigo, nome)] : [];
  }
  return atual && dados.token ? [mensagem(atual, tipo, dados.token, nome)] : [];
}
