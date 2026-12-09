import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Lê o arquivo .env (se existir) antes de tudo. É onde ficam a conexão do banco e outras chaves.
const ENV = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(ENV)) process.loadEnvFile(ENV);
// BANCO_LOCAL=1 força o banco de teste do computador, mesmo com o .env apontando para o Supabase.
if (process.env.BANCO_LOCAL === '1') delete process.env.DATABASE_URL;

const { openDb } = await import('./db.js');
const { createApp } = await import('./app.js');
const { seedDemo } = await import('./seed.js');

const DATA = fileURLToPath(new URL('../data', import.meta.url));
const PORT = Number(process.env.PORT) || 4310;
const HOST = process.env.HOST || '127.0.0.1';
const remote = Boolean(process.env.DATABASE_URL);

const db = await openDb(`${DATA}/banco`);
// Dados de teste só no banco local, nunca no Supabase.
if (!remote && process.env.DEMO !== '0' && process.env.NODE_ENV !== 'production') {
  await seedDemo(db, `${DATA}/acessos-de-teste.txt`);
}

createServer(createApp(db, { secureCookie: process.env.NODE_ENV === 'production' })).listen(PORT, HOST, () => {
  console.log(`CoMVida indicação em http://localhost:${PORT} (${remote ? 'banco Supabase' : 'banco local de teste'})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await db.close();
    process.exit(0);
  });
}
