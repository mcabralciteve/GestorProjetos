// deno test supabase/functions/email-auth/logica_test.ts
import { assert, assertEquals } from 'jsr:@std/assert';
import { mensagensAEnviar } from './logica.ts';

Deno.test('recuperar password: um email para a própria pessoa, com o código', () => {
  const m = mensagensAEnviar({ email: 'ana@exemplo.test', user_metadata: { nome: 'Ana <b>' } }, { email_action_type: 'recovery', token: '123456' });
  assertEquals(m.length, 1);
  assertEquals(m[0].para, 'ana@exemplo.test');
  assert(m[0].assunto.includes('password'));
  assert(m[0].texto.includes('123456'));
  assert(m[0].html.includes('123456'));
  assert(m[0].html.includes('Ana &lt;b&gt;'), 'o nome vai escapado');
  assert(!m[0].html.includes('href='), 'sem ligações: os filtros de correio gastam-nas');
});

Deno.test('avisos e pedidos sem código não enviam nada', () => {
  assertEquals(mensagensAEnviar({ email: 'a@exemplo.test' }, { email_action_type: 'password_changed_notification' }), []);
  assertEquals(mensagensAEnviar({ email: 'a@exemplo.test' }, { email_action_type: 'recovery', token: '' }), []);
  assertEquals(mensagensAEnviar({}, { email_action_type: 'recovery', token: '1' }), []);
});

Deno.test('mudança de email: com dois códigos vão dois emails, cada um ao seu endereço', () => {
  const u = { email: 'velho@exemplo.test', new_email: 'novo@exemplo.test' };
  const dois = mensagensAEnviar(u, { email_action_type: 'email_change', token: '111111', token_new: '222222' });
  assertEquals(dois.map((m) => m.para), ['velho@exemplo.test', 'novo@exemplo.test']);
  assert(dois[0].texto.includes('111111') && dois[1].texto.includes('222222'));
  const um = mensagensAEnviar(u, { email_action_type: 'email_change', token: '333333' });
  assertEquals(um.map((m) => m.para), ['novo@exemplo.test']);
});
