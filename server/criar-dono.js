/**
 * Cria a conta da dona (primeiro acesso da equipe) no banco do DATABASE_URL.
 * Uso: node server/criar-dono.js "Nome Completo" email@dominio.com ["(21) 99999-9999" ou ""] [senha]
 * Sem senha informada, uma é sorteada e mostrada uma vez; a dona troca em "Conta".
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ENV = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(ENV)) process.loadEnvFile(ENV);

const [name, emailRaw, phone, given] = process.argv.slice(2);
const { openDb } = await import('./db.js');
const { hashPassword, randomText } = await import('./security.js');
const { phoneDigits, validName, validEmail, validPhone } = await import('./rules.js');

const email = String(emailRaw || '').trim().toLowerCase();
if (!validName(name || '') || !validEmail(email) || (phone && !validPhone(phone))) {
  console.error('Uso: node server/criar-dono.js "Nome Completo" email@dominio.com "(21) 99999-9999" [senha]');
  process.exit(1);
}
if (given && given.length < 8) {
  console.error('A senha precisa ter pelo menos 8 caracteres.');
  process.exit(1);
}

const db = await openDb(`${fileURLToPath(new URL('../data', import.meta.url))}/banco`);
const exists = await db.query("select 1 from users where role = 'dono' limit 1");
if (exists.rows.length) {
  console.error('Já existe uma conta de dono neste banco. Nada foi alterado.');
  await db.close();
  process.exit(1);
}
const password = given || randomText(12);
await db.query(
  `insert into users (role, name, phone, phone_digits, email, pass_hash, status, approved_at)
   values ('dono',$1,$2,$3,$4,$5,'aprovado', now())`,
  [name.trim(), (phone || '').trim(), phoneDigits(phone || ''), email, hashPassword(password)],
);
console.log(`Conta criada para ${email}.${given ? '' : `\nSenha provisória (mostrada só agora): ${password}`}`);
await db.close();
