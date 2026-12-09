import { readFile, readdir, mkdir } from 'node:fs/promises';

const DEFAULT_STAGES = [
  ['Novo', 'inicio'],
  ['Em análise', 'andamento'],
  ['Em conversa', 'andamento'],
  ['Aguardando pagamento', 'pagamento'],
  ['Fechou', 'fechado'],
  ['Não fechou', 'perdido'],
];
const DEFAULT_TIERS = [[1, 20], [2, 50], [3, 100]];
const DEFAULT_SETTINGS = { benefit: 'limpeza com Airflow', show_prizes: '1' };
const SQL_DIR = new URL('./', import.meta.url);

/** Arquivos SQL em ordem: schema.sql e depois cada migração numerada. Todos podem rodar mais de uma vez. */
export async function sqlFiles() {
  const names = (await readdir(new URL('./migracoes/', SQL_DIR))).filter((n) => /^\d+.*\.sql$/.test(n)).sort();
  return ['schema.sql', ...names.map((n) => `migracoes/${n}`)];
}
const readSql = (file) => readFile(new URL(file, SQL_DIR), 'utf8');

async function seedDefaults(db) {
  const { rows } = await db.query('select count(*)::int as n from stages');
  if (rows[0].n > 0) return;
  for (const [i, [name, kind]] of DEFAULT_STAGES.entries()) {
    await db.query('insert into stages (name, kind, position) values ($1,$2,$3)', [name, kind, i + 1]);
  }
  for (const [closed, percent] of DEFAULT_TIERS) {
    await db.query('insert into tiers (closed, percent) values ($1,$2)', [closed, percent]);
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await db.query('insert into settings (key, value) values ($1,$2)', [key, value]);
  }
}

/** Banco local (PGlite). Sem `dir`, fica só em memória (usado nos testes). */
async function openLocal(dir) {
  if (dir) await mkdir(dir, { recursive: true });
  const { PGlite } = await import('@electric-sql/pglite'); // só no computador; na hospedagem não é carregado
  const pg = new PGlite(dir || undefined);
  for (const file of await sqlFiles()) await pg.exec(await readSql(file));
  return {
    query: (sql, params) => pg.query(sql, params),
    // Tudo dentro de tx() grava junto ou não grava nada.
    tx: (fn) => pg.transaction((t) => fn({ query: (sql, params) => t.query(sql, params) })),
    close: () => pg.close(),
  };
}

/** Postgres de verdade (Supabase). A conexão vem de DATABASE_URL. */
async function openRemote(url, { migrate = false } = {}) {
  const { default: pg } = await import('pg');
  // A conexão sempre confere o certificado do servidor. Usa o certificado do Supabase embutido (ou DATABASE_CA, se outro banco).
  const ca = process.env.DATABASE_CA
    ? await readFile(process.env.DATABASE_CA, 'utf8')
    : (await import('./certs/supabase-ca.js')).default;
  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.DATABASE_POOL) || (process.env.VERCEL ? 2 : 5),
    ssl: { ca, rejectUnauthorized: true },
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', (error) => console.error('Banco:', error.message));
  const db = {
    query: (sql, params) => pool.query(sql, params),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const result = await fn({ query: (sql, params) => client.query(sql, params) });
        await client.query('commit');
        return result;
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
  if (migrate) {
    for (const file of await sqlFiles()) await db.query(await readSql(file));
    await seedDefaults(db);
  }
  return db;
}

/**
 * Abre o banco. Com DATABASE_URL usa o Postgres da Supabase (o esquema não é mexido no arranque;
 * para criar/atualizar use `npm run migrar`). Sem ela, usa o banco local em `dir`.
 */
export async function openDb(dir, { url = process.env.DATABASE_URL, migrate = false } = {}) {
  if (url) return openRemote(url, { migrate });
  const db = await openLocal(dir);
  await seedDefaults(db);
  return db;
}
