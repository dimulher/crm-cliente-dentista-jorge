import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, checkPassword, newToken, sha256, referralCode, randomText } from './security.js';
import { phoneDigits, validPhone, validEmail, validName, shortName, reward } from './rules.js';

const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url));
const SESSION_DAYS = 7;
const CONSENT_VERSION = '2026-12-09';
const TRUST_PROXY = process.env.TRUST_PROXY === '1' || Boolean(process.env.VERCEL);
const DUMMY_HASH = hashPassword(randomText(16));
const PAGES = {
  '/': 'index.html',
  '/entrar': 'entrar.html',
  '/equipe/entrar': 'equipe/entrar.html',
  '/cadastro': 'cadastro.html',
  '/painel': 'painel.html',
  '/equipe': 'equipe.html',
  '/privacidade': 'privacidade.html',
  '/termos': 'termos.html',
};
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

class Fail extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const need = (condition, message, status = 400) => {
  if (!condition) throw new Fail(status, message);
};
const text = (value, max = 120) => String(value ?? '').trim().slice(0, max);

export function createApp(db, { secureCookie = false } = {}) {
  const headers = secureCookie
    ? { ...SECURITY_HEADERS, 'strict-transport-security': 'max-age=31536000' }
    : SECURITY_HEADERS;
  // Leitores ligados a um executor: o próprio banco ou uma transação aberta (t).
  const readers = (q) => {
    const all = async (sql, params) => (await q.query(sql, params)).rows;
    return { all, one: async (sql, params) => (await all(sql, params))[0] };
  };
  const { all, one } = readers(db);
  // Apaga sessões e limites vencidos (ao ligar, a cada hora e, de vez em quando, num login).
  const cleanup = async () => {
    await db.query('delete from sessions where expires_at < now()');
    await db.query('delete from rate_limits where reset_at < now()');
  };
  const cleanSoon = () => cleanup().catch((e) => console.error(e.message));
  cleanSoon();
  setInterval(cleanSoon, 3600e3).unref();

  /** Limite de tentativas guardado no banco: devolve false quando passa de `max` dentro da janela. */
  async function allow(key, max, windowMs) {
    const { rows } = await db.query(
      `insert into rate_limits (key, hits, reset_at) values ($1, 1, now() + make_interval(secs => $2::double precision))
       on conflict (key) do update set
         hits = case when rate_limits.reset_at <= now() then 1 else rate_limits.hits + 1 end,
         reset_at = case when rate_limits.reset_at <= now() then now() + make_interval(secs => $2::double precision)
                         else rate_limits.reset_at end
       returning hits`,
      [key, windowMs / 1000],
    );
    return rows[0].hits <= max;
  }

  const settings = async () =>
    Object.fromEntries((await all('select key, value from settings')).map((r) => [r.key, r.value]));
  const tiers = () => all('select closed, percent from tiers order by closed');
  const stages = () => all('select id, name, kind, position from stages order by position, id');

  async function currentUser(req) {
    const token = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    if (!token) return null;
    return (
      (await one(
        `select u.id, u.role, u.name, u.email, u.status, u.code from sessions s
         join users u on u.id = s.user_id
         where s.token_hash = $1 and s.expires_at > now() and u.status <> 'inativo'`,
        [sha256(token)],
      )) || null
    );
  }

  const cookie = (value, maxAge) =>
    `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;

  async function startSession(res, userId) {
    const token = newToken();
    await db.query(
      `insert into sessions (token_hash, user_id, expires_at) values ($1,$2, now() + interval '${SESSION_DAYS} days')`,
      [sha256(token), userId],
    );
    res.setHeader('set-cookie', cookie(token, SESSION_DAYS * 86400));
  }

  const endSessions = (userId, q = db) => q.query('delete from sessions where user_id = $1', [userId]);

  function readNewAccount(body) {
    const name = text(body.name);
    const email = text(body.email).toLowerCase();
    const phone = text(body.phone, 30);
    need(validName(name), 'Informe o nome completo, só com letras.');
    need(validEmail(email), 'Informe um e-mail válido.');
    need(validPhone(phone), 'Informe o telefone com DDD.');
    return { name, email, phone };
  }

  async function rewardFor(indicatorId, tierList, q = db) {
    const { all, one } = readers(q);
    const { n } = await one(
      `select count(*)::int as n from referrals r join stages s on s.id = r.stage_id
       where r.indicator_id = $1 and s.kind = 'fechado'`,
      [indicatorId],
    );
    const used = await all('select percent from redemptions where indicator_id = $1', [indicatorId]);
    return reward(n, tierList, used.map((r) => r.percent));
  }

  async function indicatorById(id) {
    const row = await one("select * from users where id = $1 and role = 'indicador'", [id]);
    need(row, 'Indicador não encontrado.', 404);
    return row;
  }

  /* Rotas: [método, caminho, papéis permitidos (null = público), função] */
  const STAFF = ['dono', 'equipe'];
  const OWNER = ['dono'];
  const routes = [
    ['GET', '/api/public', null, async () => {
      const s = await settings();
      return { benefit: s.benefit, tiers: s.show_prizes === '1' ? await tiers() : [] };
    }],

    ['GET', '/api/ref/:code', null, async ({ params }) => {
      const row = await one(
        "select name from users where code = $1 and role = 'indicador' and status = 'aprovado'",
        [params.code],
      );
      need(row, 'Este link de indicação não está ativo.', 404);
      return { name: row.name.split(/\s+/)[0] };
    }],

    ['POST', '/api/ref/:code', null, async ({ params, body, ip }) => {
      need(await allow(`ref:${ip}`, 20, 3600e3), 'Muitas tentativas. Aguarde um pouco.', 429);
      const indicator = await one(
        "select id, email, phone_digits from users where code = $1 and role = 'indicador' and status = 'aprovado'",
        [params.code],
      );
      need(indicator, 'Este link de indicação não está ativo.', 404);
      const name = text(body.name);
      const phone = text(body.phone, 30);
      const email = text(body.email).toLowerCase();
      need(validName(name), 'Informe seu nome, só com letras.');
      need(validPhone(phone), 'Informe o telefone com DDD.');
      need(!email || validEmail(email), 'Confira o e-mail.');
      need(body.consent === true, 'Marque a autorização para entrarmos em contato.');
      const digits = phoneDigits(phone);
      need(
        digits !== indicator.phone_digits && (!email || email !== indicator.email),
        'Este contato não pode ser registrado por este link.',
      );
      // Telefone repetido: vale a primeira indicação. A resposta é a mesma para não revelar quem já está na base.
      const start = await one("select id from stages where kind = 'inicio' order by position limit 1");
      await db.query(
        `insert into referrals (indicator_id, name, phone, phone_digits, email, stage_id, consented_at, consent_version)
         values ($1,$2,$3,$4,$5,$6, now(), $7) on conflict (phone_digits) do nothing`,
        [indicator.id, name, phone, digits, email, start.id, CONSENT_VERSION],
      );
      return { ok: true };
    }],

    ['POST', '/api/signup', null, async ({ body, ip, res }) => {
      need(await allow(`signup:${ip}`, 10, 3600e3), 'Muitas tentativas. Aguarde um pouco.', 429);
      const account = readNewAccount(body);
      const password = String(body.password || '');
      need(password.length >= 8 && password.length <= 100, 'A senha precisa ter pelo menos 8 caracteres.');
      need(body.consent === true, 'É preciso aceitar os termos para participar.');
      const digits = phoneDigits(account.phone);
      const taken = await one(
        "select 1 from users where email = $1 or (role = 'indicador' and phone_digits = $2)",
        [account.email, digits],
      );
      need(!taken, 'Já existe um cadastro com este e-mail ou telefone. Use a tela Entrar.', 409);
      const { id } = await one(
        `insert into users (role, name, phone, phone_digits, email, pass_hash, code, consented_at, consent_version)
         values ('indicador',$1,$2,$3,$4,$5,$6, now(), $7) returning id`,
        [account.name, account.phone, digits, account.email, hashPassword(password), referralCode(account.name), CONSENT_VERSION],
      );
      await startSession(res, id);
      return { ok: true };
    }],

    ['POST', '/api/login', null, async ({ body, ip, res }) => {
      const email = text(body.email).toLowerCase();
      const area = body.area === 'equipe' ? 'equipe' : 'indicador';
      need(
        (await allow(`login-ip:${area}:${ip}`, 40, 900e3)) && (await allow(`login:${area}:${ip}:${email}`, 8, 900e3)),
        'Muitas tentativas. Aguarde 15 minutos.',
        429,
      );
      const user = await one('select id, role, pass_hash, status from users where email = $1', [email]);
      // Confere um hash mesmo sem usuário, para o tempo de resposta não revelar quem tem conta.
      const matches = checkPassword(String(body.password || ''), user?.pass_hash || DUMMY_HASH);
      need(user && matches, 'E-mail ou senha incorretos.', 401);
      need(user.status !== 'inativo', 'Este acesso está desativado. Fale com a clínica.', 403);
      const isStaff = user.role !== 'indicador';
      // Conta de um tipo tentando a tela do outro: mesma resposta de senha errada, sem revelar que a conta existe.
      need((area === 'equipe') === isStaff, 'E-mail ou senha incorretos.', 401);
      await startSession(res, user.id);
      return { redirect: isStaff ? '/equipe' : '/painel' };
    }],

    ['POST', '/api/logout', null, async ({ req, res }) => {
      const token = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '')?.[1];
      if (token) await db.query('delete from sessions where token_hash = $1', [sha256(token)]);
      res.setHeader('set-cookie', cookie('', 0));
      return { ok: true };
    }],

    ['POST', '/api/account/password', ['dono', 'equipe', 'indicador'], async ({ user, body, res }) => {
      const row = await one('select pass_hash from users where id = $1', [user.id]);
      need(checkPassword(String(body.current || ''), row.pass_hash), 'A senha atual não confere.');
      const next = String(body.next || '');
      need(next.length >= 8 && next.length <= 100, 'A nova senha precisa ter pelo menos 8 caracteres.');
      await db.tx(async (t) => {
        await t.query('update users set pass_hash = $1 where id = $2', [hashPassword(next), user.id]);
        await endSessions(user.id, t);
      });
      await startSession(res, user.id);
      return { ok: true };
    }],

    /* Indicador: somente leitura */
    ['GET', '/api/painel', ['indicador'], async ({ user }) => {
      const base = { name: user.name, status: user.status };
      if (user.status !== 'aprovado') return base;
      const tierList = await tiers();
      const rows = await all(
        `select name, stage_id, created_at, updated_at from referrals where indicator_id = $1
         order by updated_at desc, id desc`,
        [user.id],
      );
      return {
        ...base,
        code: user.code,
        benefit: (await settings()).benefit,
        tiers: tierList,
        stages: await stages(),
        referrals: rows.map((r) => ({
          name: shortName(r.name),
          stageId: r.stage_id,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        })),
        reward: await rewardFor(user.id, tierList),
      };
    }],

    /* Equipe */
    ['GET', '/api/crm', STAFF, async ({ user }) => {
      const tierList = await tiers();
      const people = await all(
        `select id, name, phone, email, status, code, created_at from users
         where role = 'indicador' order by created_at desc, id desc`,
      );
      const referrals = await all(
        `select r.id, r.name, r.phone, r.email, r.notes, r.stage_id as "stageId", r.indicator_id as "indicatorId",
                u.name as "indicatorName", r.created_at as "createdAt", r.updated_at as "updatedAt",
                r.attended_user as "attendedBy", a.name as "attendedByName", r.attended_at as "attendedAt"
         from referrals r join users u on u.id = r.indicator_id
         left join users a on a.id = r.attended_user order by r.updated_at desc, r.id desc`,
      );
      // Duas consultas para todos (o banco fica longe; uma consulta por pessoa deixaria o CRM lento).
      const closedKinds = new Set((await stages()).filter((st) => st.kind === 'fechado').map((st) => st.id));
      const used = await all('select indicator_id, percent from redemptions');
      const indicators = people.map((p) => {
        const mine = referrals.filter((r) => r.indicatorId === p.id);
        return {
          ...p,
          total: mine.length,
          reward: reward(
            mine.filter((r) => closedKinds.has(r.stageId)).length,
            tierList,
            used.filter((u) => u.indicator_id === p.id).map((u) => u.percent),
          ),
        };
      });
      const s = await settings();
      return {
        me: { id: user.id, name: user.name, role: user.role },
        stages: await stages(),
        referrals,
        indicators,
        tiers: tierList,
        // Quem atende = a equipe (e a dona). `active` é falso para quem foi desativado.
        attendants: await all(
          "select id, name, (status = 'aprovado') as active from users where role in ('dono','equipe') order by lower(name)",
        ),
        settings: { benefit: s.benefit, showPrizes: s.show_prizes === '1' },
        team:
          user.role === 'dono'
            ? await all("select id, name, email, role, status from users where role in ('dono','equipe') order by id")
            : [],
      };
    }],

    ['POST', '/api/crm/referrals/:id/stage', STAFF, async ({ user, params, body }) => {
      await db.tx(async (t) => {
        const { one } = readers(t);
        // Trava o cartão: dois toques ao mesmo tempo não embaralham o histórico.
        const current = await one(
          `select r.id, r.stage_id, s.name, (select name from users where id = r.attended_user) as attendant
           from referrals r join stages s on s.id = r.stage_id where r.id = $1 for update of r`,
          [Number(params.id) || 0],
        );
        need(current, 'Indicação não encontrada.', 404);
        const target = await one('select id, name from stages where id = $1', [Number(body.stageId) || 0]);
        need(target, 'Coluna não encontrada.', 404);
        if (target.id !== current.stage_id) {
          await t.query('update referrals set stage_id = $1, updated_at = now() where id = $2', [target.id, current.id]);
          await t.query(
            'insert into referral_history (referral_id, from_stage, to_stage, by_user, by_attendant) values ($1,$2,$3,$4,$5)',
            [current.id, current.name, target.name, user.id, current.attendant],
          );
        }
      });
      return { ok: true };
    }],

    ['POST', '/api/crm/referrals/:id/notes', STAFF, async ({ params, body }) => {
      const row = await one('update referrals set notes = $1 where id = $2 returning id', [
        text(body.notes, 2000),
        Number(params.id) || 0,
      ]);
      need(row, 'Indicação não encontrada.', 404);
      return { ok: true };
    }],

    ['GET', '/api/crm/referrals/:id/history', STAFF, async ({ params }) => ({
      history: await all(
        `select h.from_stage as "from", h.to_stage as "to", h.at, h.kind, h.by_attendant as "byAttendant", u.name as by from referral_history h
         left join users u on u.id = h.by_user where h.referral_id = $1 order by h.id desc`,
        [Number(params.id) || 0],
      ),
    })],

    ['POST', '/api/crm/indicators/:id/status', STAFF, async ({ user, params, body }) => {
      const target = await indicatorById(Number(params.id) || 0);
      need(['aprovado', 'recusado', 'inativo'].includes(body.status), 'Situação inválida.');
      await db.tx(async (t) => {
        await t.query(
          `update users set status = $1,
             approved_at = case when $1 = 'aprovado' then now() else approved_at end,
             approved_by = case when $1 = 'aprovado' then $2::int else approved_by end
           where id = $3`,
          [body.status, user.id, target.id],
        );
        if (body.status === 'inativo') await endSessions(target.id, t);
      });
      return { ok: true };
    }],

    ['POST', '/api/crm/indicators/:id/password', STAFF, async ({ params }) => {
      const target = await indicatorById(Number(params.id) || 0);
      const password = randomText(10);
      await db.tx(async (t) => {
        await t.query('update users set pass_hash = $1 where id = $2', [hashPassword(password), target.id]);
        await endSessions(target.id, t);
      });
      return { password };
    }],

    ['POST', '/api/crm/indicators/:id/redeem', STAFF, async ({ user, params }) => {
      const target = await indicatorById(Number(params.id) || 0);
      // Trava o indicador: duas baixas ao mesmo tempo não dão o mesmo desconto duas vezes.
      return db.tx(async (t) => {
        await t.query('select id from users where id = $1 for update', [target.id]);
        const current = await rewardFor(target.id, await readers(t).all('select closed, percent from tiers order by closed'), t);
        need(current.available > 0, 'Não há desconto liberado para dar baixa.');
        await t.query('insert into redemptions (indicator_id, percent, by_user) values ($1,$2,$3)', [
          target.id,
          current.available,
          user.id,
        ]);
        return { percent: current.available };
      });
    }],

    ['POST', '/api/crm/stages', STAFF, async ({ body }) => {
      const name = text(body.name, 40);
      need(name.length >= 2, 'Dê um nome para a coluna.');
      await db.tx(async (t) => {
        await t.query('select pg_advisory_xact_lock(4310)'); // uma mudança de colunas por vez
        const list = await readers(t).all('select id, name, kind, position from stages order by position, id');
        need(list.length < 12, 'O quadro já tem 12 colunas.');
        // A coluna nova entra antes de "Aguardando pagamento".
        const before = list.find((s) => s.kind === 'pagamento');
        await t.query('update stages set position = position + 1 where position >= $1', [before.position]);
        await t.query("insert into stages (name, kind, position) values ($1,'andamento',$2)", [name, before.position]);
      });
      return { ok: true };
    }],

    ['POST', '/api/crm/stages/:id', STAFF, async ({ params, body }) => {
      return db.tx(async (t) => {
        await t.query('select pg_advisory_xact_lock(4310)');
        const list = await readers(t).all('select id, name, kind, position from stages order by position, id');
        const index = list.findIndex((s) => s.id === Number(params.id));
        need(index >= 0, 'Coluna não encontrada.', 404);
        const stage = list[index];
        need(stage.kind === 'andamento', 'Esta coluna é fixa.');
        if (body.remove) {
          const { n } = (await t.query('select count(*)::int as n from referrals where stage_id = $1', [stage.id])).rows[0];
          need(n === 0, 'Mova os cartões antes de apagar a coluna.');
          await t.query('delete from stages where id = $1', [stage.id]);
          return { ok: true };
        }
        if (body.move) {
          const other = list[index + (body.move > 0 ? 1 : -1)];
          need(other && other.kind === 'andamento', 'A coluna não pode passar de uma coluna fixa.');
          await t.query('update stages set position = $1 where id = $2', [other.position, stage.id]);
          await t.query('update stages set position = $1 where id = $2', [stage.position, other.id]);
          return { ok: true };
        }
        const name = text(body.name, 40);
        need(name.length >= 2, 'Dê um nome para a coluna.');
        await t.query('update stages set name = $1 where id = $2', [name, stage.id]);
        return { ok: true };
      });
    }],

    ['POST', '/api/crm/referrals/:id/attend', STAFF, async ({ user, params, body }) => {
      const attendantId = body.attendantId ? Number(body.attendantId) : null;
      await db.tx(async (t) => {
        const { one } = readers(t);
        const current = await one(
          `select r.id, r.attended_user as "attendantId", (select name from users where id = r.attended_user) as attendant
           from referrals r where r.id = $1 for update of r`,
          [Number(params.id) || 0],
        );
        need(current, 'Indicação não encontrada.', 404);
        const next = attendantId
          ? await one("select id, name from users where id = $1 and role in ('dono','equipe') and status = 'aprovado'", [attendantId])
          : null;
        need(!attendantId || next, 'Essa pessoa não está disponível para atendimento.', 404);
        if ((next?.id ?? null) === (current.attendantId ?? null)) return;
        await t.query('update referrals set attended_user = $1, attended_at = $2 where id = $3', [
          next?.id ?? null,
          next ? new Date() : null,
          current.id,
        ]);
        await t.query(
          `insert into referral_history (referral_id, from_stage, to_stage, by_user, kind, by_attendant)
           values ($1,$2,$3,$4,'atendimento',$5)`,
          [current.id, current.attendant || 'Sem atendente', next?.name || 'Sem atendente', user.id, next?.name ?? null],
        );
      });
      return { ok: true };
    }],

    ['POST', '/api/crm/settings', OWNER, async ({ body }) => {
      const benefit = text(body.benefit, 60);
      need(benefit.length >= 3, 'Descreva o benefício.');
      const list = (Array.isArray(body.tiers) ? body.tiers : []).map((t) => ({
        closed: Number(t.closed),
        percent: Number(t.percent),
      }));
      need(
        list.length >= 1 &&
          list.length <= 6 &&
          list.every(
            (t) => Number.isInteger(t.closed) && t.closed > 0 && t.closed <= 100 &&
              Number.isInteger(t.percent) && t.percent > 0 && t.percent <= 100,
          ) &&
          new Set(list.map((t) => t.closed)).size === list.length &&
          // Mais fechamentos precisam dar mais desconto, senão a escada promete menos do que já foi ganho.
          [...list].sort((a, b) => a.closed - b.closed).every((t, i, all) => i === 0 || t.percent > all[i - 1].percent),
        'Confira as faixas de desconto: mais indicações precisam dar mais desconto.',
      );
      await db.tx(async (t) => {
        await t.query('delete from tiers');
        for (const tier of list) await t.query('insert into tiers (closed, percent) values ($1,$2)', [tier.closed, tier.percent]);
        await t.query("update settings set value = $1 where key = 'benefit'", [benefit]);
        await t.query("update settings set value = $1 where key = 'show_prizes'", [body.showPrizes ? '1' : '0']);
      });
      return { ok: true };
    }],

    ['POST', '/api/crm/team', OWNER, async ({ body }) => {
      const account = readNewAccount(body);
      need(!(await one('select 1 from users where email = $1', [account.email])), 'Este e-mail já está em uso.', 409);
      const given = String(body.password || '');
      need(!given || (given.length >= 8 && given.length <= 100), 'A senha precisa ter pelo menos 8 caracteres.');
      const password = given || randomText(10);
      await db.query(
        `insert into users (role, name, phone, phone_digits, email, pass_hash, status)
         values ('equipe',$1,$2,$3,$4,$5,'aprovado')`,
        [account.name, account.phone, phoneDigits(account.phone), account.email, hashPassword(password)],
      );
      return given ? { ok: true } : { password }; // a senha só volta quando foi sorteada
    }],

    ['POST', '/api/crm/team/:id/password', OWNER, async ({ params, body }) => {
      const member = await one("select id from users where id = $1 and role = 'equipe'", [Number(params.id) || 0]);
      need(member, 'Pessoa da equipe não encontrada.', 404);
      const given = String(body.password || '');
      need(!given || (given.length >= 8 && given.length <= 100), 'A senha precisa ter pelo menos 8 caracteres.');
      const password = given || randomText(10);
      await db.tx(async (t) => {
        await t.query('update users set pass_hash = $1 where id = $2', [hashPassword(password), member.id]);
        await endSessions(member.id, t);
      });
      return given ? { ok: true } : { password };
    }],

    // Só o responsável apaga. Contas de responsável nunca são apagadas por aqui.
    ['POST', '/api/crm/users/:id/delete', OWNER, async ({ user, params }) => {
      const target = await one("select id, role from users where id = $1 and role in ('equipe','indicador')", [Number(params.id) || 0]);
      need(target, 'Pessoa não encontrada.', 404);
      need(target.id !== user.id, 'Você não pode apagar a própria conta.');
      await db.tx(async (t) => {
        await t.query('delete from referrals where indicator_id = $1', [target.id]); // histórico vai junto (cascade)
        await t.query('delete from redemptions where indicator_id = $1', [target.id]);
        await t.query('update referrals set attended_user = null where attended_user = $1', [target.id]);
        await t.query('update referral_history set by_user = null where by_user = $1', [target.id]);
        await t.query('update redemptions set by_user = null where by_user = $1', [target.id]);
        await t.query('update users set approved_by = null where approved_by = $1', [target.id]);
        await t.query('delete from users where id = $1', [target.id]); // sessões vão junto (cascade)
      });
      return { ok: true };
    }],

    ['POST', '/api/crm/team/:id/status', OWNER, async ({ params, body }) => {
      const member = await one("select id from users where id = $1 and role = 'equipe'", [Number(params.id) || 0]);
      need(member, 'Pessoa da equipe não encontrada.', 404);
      need(['aprovado', 'inativo'].includes(body.status), 'Situação inválida.');
      await db.tx(async (t) => {
        await t.query('update users set status = $1 where id = $2', [body.status, member.id]);
        if (body.status === 'inativo') await endSessions(member.id, t);
      });
      return { ok: true };
    }],
  ];

  const compiled = routes.map(([method, path, roles, run]) => ({
    method,
    roles,
    run,
    pattern: new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`),
  }));

  async function readBody(req) {
    // Na Vercel o corpo pode já vir lido em req.body.
    const pre = req.body;
    if (pre !== undefined && pre !== null) {
      if (Buffer.isBuffer(pre) || typeof pre === 'string') {
        need(Buffer.byteLength(pre) <= 20_000, 'Conteúdo grande demais.', 413);
        try {
          const parsed = JSON.parse(String(pre));
          return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
          throw new Fail(400, 'Pedido inválido.');
        }
      }
      need(JSON.stringify(pre).length <= 20_000, 'Conteúdo grande demais.', 413);
      return typeof pre === 'object' ? pre : {};
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      need(size <= 20_000, 'Conteúdo grande demais.', 413);
      chunks.push(chunk);
    }
    if (!chunks.length) return {};
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      throw new Fail(400, 'Pedido inválido.');
    }
  }

  // Na Vercel (ou outro proxy de confiança, com TRUST_PROXY=1) o IP real vem em cabeçalhos que a própria plataforma escreve.
  const clientIp = (req) => {
    if (TRUST_PROXY) {
      const h = req.headers;
      const ip = h['x-vercel-forwarded-for'] || h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0];
      if (ip?.trim()) return ip.trim();
    }
    return req.socket.remoteAddress;
  };

  async function api(req, res, path) {
    for (const route of compiled) {
      const match = route.method === req.method && route.pattern.exec(path);
      if (!match) continue;
      if (req.method === 'POST') {
        // Barra envios vindos de outros sites.
        need(String(req.headers['content-type'] || '').startsWith('application/json'), 'Pedido inválido.', 415);
        const origin = req.headers.origin;
        need(!origin || new URL(origin).host === req.headers.host, 'Origem não permitida.', 403);
      }
      let user = null;
      if (route.roles) {
        user = await currentUser(req);
        need(user, 'Entre na sua conta.', 401);
        need(route.roles.includes(user.role), 'Seu acesso não permite esta ação.', 403);
      }
      const body = req.method === 'POST' ? await readBody(req) : {};
      const data = await route.run({ req, res, user, body, params: match.groups || {}, ip: clientIp(req) });
      return send(res, 200, data);
    }
    throw new Fail(404, 'Não encontrado.');
  }

  function send(res, status, data) {
    res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(data));
  }

  async function staticFile(res, path) {
    const name = PAGES[path] || (/^\/i\/[a-z0-9-]+$/.test(path) ? 'indicado.html' : path.slice(1));
    const file = normalize(join(PUBLIC_DIR, name));
    try {
      if (!file.startsWith(PUBLIC_DIR + sep) || !TYPES[extname(file)]) throw new Error('fora');
      const content = await readFile(file);
      res.writeHead(200, { ...headers, 'content-type': TYPES[extname(file)], 'cache-control': 'no-cache' });
      res.end(content);
    } catch {
      res.writeHead(404, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
      res.end('Página não encontrada.');
    }
  }

  return async function handle(req, res) {
    let path = '/';
    try {
      path = new URL(req.url, 'http://local').pathname;
      if (path.startsWith('/api/')) await api(req, res, path);
      else await staticFile(res, path);
    } catch (error) {
      // Duas pessoas cadastrando o mesmo e-mail/telefone ao mesmo tempo: o banco barra, aqui vira aviso.
      if (error?.code === '23505') error = new Fail(409, 'Já existe um cadastro com estes dados.');
      if (!(error instanceof Fail)) console.error(error);
      send(res, error.status || 500, { error: error instanceof Fail ? error.message : 'Algo deu errado. Tente de novo.' });
    }
  };
}
