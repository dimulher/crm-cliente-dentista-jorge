/** Cria/atualiza as tabelas no banco do DATABASE_URL (Supabase). Pode rodar quantas vezes quiser. */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ENV = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(ENV)) process.loadEnvFile(ENV);
if (!process.env.DATABASE_URL) {
  console.error('Falta o DATABASE_URL no arquivo .env (veja .env.example).');
  process.exit(1);
}

const { openDb, sqlFiles } = await import('./db.js');
const db = await openDb(undefined, { migrate: true });
const { rows } = await db.query('select count(*)::int as n from stages');
console.log(`Banco atualizado (${(await sqlFiles()).join(', ')}). Colunas do quadro: ${rows[0].n}.`);
await db.close();
