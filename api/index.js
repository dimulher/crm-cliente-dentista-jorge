// Entrada da Vercel: todas as rotas /api/* (qualquer profundidade, via rewrite no vercel.json) passam por aqui e usam o mesmo programa do computador.
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';

let ready;
export default async function handler(req, res) {
  ready ||= openDb().then((db) => createApp(db, { secureCookie: true }));
  try {
    return await (await ready)(req, res);
  } catch (error) {
    ready = undefined; // tenta reabrir a conexão no próximo pedido
    console.error(error);
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Algo deu errado. Tente de novo.' }));
  }
}
