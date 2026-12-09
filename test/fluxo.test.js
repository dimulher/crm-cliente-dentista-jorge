import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { hashPassword, randomText } from '../server/security.js';
import { reward, phoneDigits } from '../server/rules.js';

let db;
let server;
let base;
const ownerPassword = randomText(12);
const userPassword = randomText(12);

before(async () => {
  db = await openDb(undefined, { url: null });
  await db.query(
    "insert into users (role,name,email,pass_hash,status) values ('dono','Dona Teste','dona@teste.local',$1,'aprovado')",
    [hashPassword(ownerPassword)],
  );
  server = createServer(createApp(db));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  await db.close();
});

function client() {
  let cookie = '';
  return async (path, body, headers = {}) => {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie, ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: response.status, data: await response.json().catch(() => null) };
  };
}

test('regras de desconto acumulam e travam em 100', () => {
  const tiers = [{ closed: 1, percent: 20 }, { closed: 2, percent: 50 }, { closed: 3, percent: 100 }];
  assert.equal(reward(0, tiers).percent, 0);
  assert.equal(reward(2, tiers).percent, 50);
  assert.equal(reward(7, tiers).percent, 100);
  assert.equal(reward(2, tiers, [50]).available, 0);
  assert.equal(reward(0, tiers, [20]).inconsistent, true);
  assert.equal(phoneDigits('+55 (21) 97818-1881'), '21978181881');
  assert.equal(phoneDigits('21 7818-1881'), '21978181881', 'sem o nono dígito vira o mesmo número');
  assert.equal(phoneDigits('(21) 3546-5318'), '2135465318', 'fixo não muda');
});

test('fluxo completo: cadastro, aprovação, indicação, fechamento e permissões', async () => {
  const owner = client();
  const maria = client();
  const visitor = client();

  assert.equal((await maria('/api/signup', {
    name: 'Maria Teste', email: 'maria@teste.local', phone: '(21) 98888-0001', password: userPassword, consent: true,
  })).status, 200);
  assert.deepEqual((await maria('/api/painel')).data, { name: 'Maria Teste', status: 'pendente' });

  assert.equal((await owner('/api/login', { email: 'dona@teste.local', password: ownerPassword, area: 'equipe' })).status, 200);
  let crm = (await owner('/api/crm')).data;
  const indicator = crm.indicators[0];
  assert.equal((await visitor(`/api/ref/${indicator.code}`)).status, 404, 'link pendente não funciona');
  await owner(`/api/crm/indicators/${indicator.id}/status`, { status: 'aprovado' });

  const lead = { name: 'João Silva', phone: '(21) 97777-0001', consent: true };
  assert.equal((await visitor(`/api/ref/${indicator.code}`, lead)).status, 200);
  assert.equal((await visitor(`/api/ref/${indicator.code}`, lead)).status, 200);
  assert.equal(
    (await visitor(`/api/ref/${indicator.code}`, { ...lead, phone: '(21) 98888-0001' })).status, 400, 'autoindicação',
  );

  assert.equal(
    (await visitor(`/api/ref/${indicator.code}`, { ...lead, name: '(21)95555-0000', phone: '(21) 95555-0000' })).status,
    400, 'telefone no campo de nome',
  );

  crm = (await owner('/api/crm')).data;
  assert.equal(crm.referrals.length, 1, 'telefone repetido não duplica');
  const card = crm.referrals[0];
  const stage = (kind) => crm.stages.find((s) => s.kind === kind).id;

  await owner(`/api/crm/referrals/${card.id}/stage`, { stageId: stage('pagamento') });
  let panel = (await maria('/api/painel')).data;
  assert.equal(panel.reward.percent, 0, 'aguardando pagamento não conta');
  assert.equal(panel.referrals[0].name, 'João S.');
  assert.ok(!JSON.stringify(panel).includes('97777'), 'indicador não vê telefone');

  await owner(`/api/crm/referrals/${card.id}/stage`, { stageId: stage('fechado') });
  panel = (await maria('/api/painel')).data;
  assert.equal(panel.reward.percent, 20);

  assert.equal((await maria('/api/crm')).status, 403);
  assert.equal((await maria(`/api/crm/referrals/${card.id}/stage`, { stageId: stage('inicio') })).status, 403);
  assert.equal((await visitor('/api/crm')).status, 401);
  assert.equal(
    (await owner(`/api/crm/referrals/${card.id}/notes`, { notes: 'x' }, { origin: 'http://outro.site' })).status, 403,
  );

  assert.equal((await owner(`/api/crm/indicators/${indicator.id}/redeem`, {})).data.percent, 20);
  assert.equal((await owner(`/api/crm/indicators/${indicator.id}/redeem`, {})).status, 400);
});

test('colunas: cria antes do pagamento e protege as fixas', async () => {
  const owner = client();
  await owner('/api/login', { email: 'dona@teste.local', password: ownerPassword, area: 'equipe' });
  await owner('/api/crm/stages', { name: 'Agendou avaliação' });
  const { stages } = (await owner('/api/crm')).data;
  const index = stages.findIndex((s) => s.name === 'Agendou avaliação');
  assert.equal(stages[index + 1].kind, 'pagamento');
  const closed = stages.find((s) => s.kind === 'fechado');
  assert.equal((await owner(`/api/crm/stages/${closed.id}`, { remove: true })).status, 400);
  assert.equal((await owner(`/api/crm/stages/${stages[index].id}`, { remove: true })).status, 200);
});

test('resumo por indicador: colunas novas contam como em andamento', async () => {
  const { summarize } = await import('../public/js/indicadores.js');
  const stages = ['inicio', 'andamento', 'pagamento', 'fechado', 'perdido'].map((kind, i) => ({ id: i + 1, kind }));
  const referrals = [1, 2, 2, 3, 4, 5].map((stageId) => ({ stageId }));
  assert.deepEqual(summarize(referrals, stages), { total: 6, andamento: 3, pagamento: 1, fechado: 1, perdido: 1 });
});

test('filtro por período: limites inclusivos e mês passado', async () => {
  const { inPeriod, presetRange } = await import('../public/js/indicadores.js');
  // Horários do Rio: o resultado não depende do fuso do aparelho.
  const list = ['2026-11-30T23:50:00-03:00', '2026-12-01T00:10:00-03:00', '2026-12-08T12:00:00-03:00']
    .map((createdAt) => ({ createdAt }));
  const today = new Date('2026-12-08T09:00:00-03:00');
  assert.deepEqual(presetRange('30dias', today), { from: '2026-11-09', to: '2026-12-08' });
  assert.equal(inPeriod(list, presetRange('mes', today)).length, 2);
  assert.equal(inPeriod(list, presetRange('passado', today)).length, 1);
  assert.equal(inPeriod(list, presetRange('tudo', today)).length, 3);
  assert.equal(inPeriod(list, { from: '2026-12-08', to: '2026-12-01' }).length, 2, 'datas invertidas');
});

test('equipe comum não mexe em ajustes nem em contas da equipe', async () => {
  const owner = client();
  const staff = client();
  await owner('/api/login', { email: 'dona@teste.local', password: ownerPassword, area: 'equipe' });
  const { password } = (await owner('/api/crm/team', {
    name: 'Atendente Teste', email: 'atende@teste.local', phone: '(21) 96666-0001',
  })).data;
  assert.equal((await staff('/api/login', { email: 'atende@teste.local', password, area: 'indicador' })).status, 401, 'equipe na tela do indicador');
  await staff('/api/login', { email: 'atende@teste.local', password, area: 'equipe' });
  assert.equal((await staff('/api/crm/settings', { benefit: 'abc', tiers: [{ closed: 1, percent: 10 }] })).status, 403);
  assert.equal((await staff('/api/crm/team', {})).status, 403);
  assert.deepEqual((await staff('/api/crm')).data.team, []);
});

test('banco: baixa simultânea não duplica, cadastro repetido vira 409 e consentimento é gravado', async () => {
  const owner = client();
  await owner('/api/login', { email: 'dona@teste.local', password: ownerPassword, area: 'equipe' });

  // Dois cadastros iguais ao mesmo tempo (e-mail em maiúscula): um entra, o outro recebe 409, nunca 500.
  const body = { name: 'Paula Teste', email: 'Paula@Teste.local', phone: '(21) 95555-0001', password: randomText(12), consent: true };
  const results = await Promise.all([client(), client()].map((c) => c('/api/signup', body)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const paula = (await db.query("select id, code, consented_at, consent_version from users where email = 'paula@teste.local'")).rows[0];
  assert.ok(paula.consented_at && paula.consent_version, 'consentimento do cadastro gravado');

  await owner(`/api/crm/indicators/${paula.id}/status`, { status: 'aprovado' });
  const stages = (await owner('/api/crm')).data.stages;
  const fechou = stages.find((s) => s.kind === 'fechado').id;
  await client()(`/api/ref/${paula.code}`, { name: 'Lead Um', phone: '(21) 94444-0001', consent: true });
  const lead = (await db.query("select id, consented_at, consent_version from referrals where phone_digits = '21944440001'")).rows[0];
  assert.ok(lead.consented_at && lead.consent_version, 'consentimento da indicação gravado');
  await owner(`/api/crm/referrals/${lead.id}/stage`, { stageId: fechou });

  // Duas baixas ao mesmo tempo: só uma é aceita.
  const redeems = await Promise.all([1, 2].map(() => owner(`/api/crm/indicators/${paula.id}/redeem`, {})));
  assert.deepEqual(redeems.map((r) => r.status).sort(), [200, 400]);
  assert.equal((await db.query('select count(*)::int as n from redemptions where indicator_id = $1', [paula.id])).rows[0].n, 1);

  // Movimento de cartão grava a mudança e o histórico juntos.
  const history = (await owner(`/api/crm/referrals/${lead.id}/history`)).data.history;
  assert.equal(history.length, 1);
});

test('atendimento: cada pessoa da equipe e atendente; dona define a senha; todos veem quem atende', async () => {
  const owner = client();
  await owner('/api/login', { email: 'dona@teste.local', password: ownerPassword, area: 'equipe' });

  // Dona cria a pessoa da equipe COM a senha escolhida; a senha não volta na resposta.
  const gabrielPassword = randomText(10);
  const created = await owner('/api/crm/team', { name: 'Gabriel Atendente', email: 'gabriel@teste.local', phone: '(21) 93333-0001', password: gabrielPassword });
  assert.equal(created.status, 200);
  assert.equal(created.data.password, undefined);
  assert.equal((await owner('/api/crm/team', { name: 'Curta Senha', email: 'curta@teste.local', phone: '(21) 93333-0002', password: '123' })).status, 400);

  const gabriel = client();
  assert.equal((await gabriel('/api/login', { email: 'gabriel@teste.local', password: gabrielPassword, area: 'equipe' })).status, 200);

  let crm = (await gabriel('/api/crm')).data;
  assert.ok(crm.attendants.some((a) => a.name === 'Gabriel Atendente' && a.active), 'a equipe já é atendente');
  const card = crm.referrals.find((r) => r.name === 'Lead Um');

  // Ele assume o atendimento; a dona também enxerga.
  assert.equal((await gabriel(`/api/crm/referrals/${card.id}/attend`, { attendantId: crm.me.id })).status, 200);
  crm = (await owner('/api/crm')).data;
  assert.equal(crm.referrals.find((r) => r.id === card.id).attendedByName, 'Gabriel Atendente');

  // Mudança de etapa registra quem estava atendendo.
  const stage = crm.stages.find((s) => s.kind === 'pagamento').id;
  await gabriel(`/api/crm/referrals/${card.id}/stage`, { stageId: stage });
  const history = (await owner(`/api/crm/referrals/${card.id}/history`)).data.history;
  assert.ok(history.some((h) => h.kind === 'atendimento' && h.to === 'Gabriel Atendente'));
  assert.ok(history.some((h) => h.kind === 'etapa' && h.byAttendant === 'Gabriel Atendente'));

  // Dona redefine a senha: a antiga para de valer e a sessão dele cai.
  const newPassword = randomText(10);
  const member = crm.attendants.find((a) => a.name === 'Gabriel Atendente');
  assert.equal((await owner(`/api/crm/team/${member.id}/password`, { password: newPassword })).status, 200);
  assert.equal((await gabriel('/api/crm')).status, 401, 'sessão antiga caiu');
  assert.equal((await client()('/api/login', { email: 'gabriel@teste.local', password: gabrielPassword, area: 'equipe' })).status, 401);
  assert.equal((await client()('/api/login', { email: 'gabriel@teste.local', password: newPassword, area: 'equipe' })).status, 200);

  // Desativado não pode ser escolhido como atendente; indicador não é atendente.
  await owner(`/api/crm/team/${member.id}/status`, { status: 'inativo' });
  assert.equal((await owner(`/api/crm/referrals/${card.id}/attend`, { attendantId: member.id })).status, 404);
  const indicatorId = crm.indicators[0].id;
  assert.equal((await owner(`/api/crm/referrals/${card.id}/attend`, { attendantId: indicatorId })).status, 404);
  assert.equal((await owner(`/api/crm/referrals/${card.id}/attend`, { attendantId: null })).status, 200);
});

test('limite de tentativas de login vale no banco e bloqueia depois de 8 erros', async () => {
  const c = client();
  const codes = [];
  for (let i = 0; i < 10; i++) codes.push((await c('/api/login', { email: 'limite@teste.local', password: 'errada-123', area: 'equipe' })).status);
  assert.deepEqual(codes.slice(0, 8), Array(8).fill(401));
  assert.deepEqual(codes.slice(8), [429, 429]);
  await db.query("delete from rate_limits where key like 'login%'");
});

test('painel de atendimento: conta por pessoa, filtra pelo dia em que assumiu e mostra quem ninguém pegou', async () => {
  const { attendance } = await import('../public/js/indicadores.js');
  const stages = [
    { id: 1, name: 'Novo', kind: 'inicio' }, { id: 2, name: 'Em conversa', kind: 'andamento' },
    { id: 3, name: 'Aguardando pagamento', kind: 'pagamento' }, { id: 4, name: 'Fechou', kind: 'fechado' }, { id: 5, name: 'Não fechou', kind: 'perdido' },
  ];
  const at = (id, stageId, attendedBy, attendedAt) => ({ id, stageId, attendedBy, attendedAt, createdAt: '2026-12-01T12:00:00-03:00', name: `Lead ${id}`, phone: '', indicatorName: 'X' });
  const all = {
    stages,
    attendants: [{ id: 10, name: 'Ana', active: true }, { id: 11, name: 'Bia', active: true }, { id: 12, name: 'Saiu', active: false }],
    referrals: [
      at(1, 4, 10, '2026-12-02T12:00:00-03:00'), at(2, 4, 10, '2026-12-03T12:00:00-03:00'), at(3, 2, 10, '2026-12-04T12:00:00-03:00'),
      at(4, 5, 11, '2026-12-05T12:00:00-03:00'), at(5, 3, 11, '2026-11-20T12:00:00-03:00'), at(6, 1, null, null),
    ],
  };
  const html = attendance(all, { attendant: '', period: { preset: 'tudo', from: '', to: '' }, notice: '' });
  const row = (name) => html.slice(html.indexOf(`<b>${name}</b>`), html.indexOf('data-action="board-att"', html.indexOf(`<b>${name}</b>`)));
  assert.match(row('Ana'), /<b>3<\/b><span>atendeu[\s\S]*<b>2<\/b><span>fecharam[\s\S]*67%/);
  assert.match(row('Bia'), /<b>2<\/b><span>atendeu/);
  assert.ok(!html.includes('<b>Saiu</b>'), 'desativado sem atendimento não aparece');
  assert.match(html, /<b>1<\/b><span>Sem ninguém atendendo/);
  // Só dezembro a partir do dia 3: a Ana fica com 2 (ids 2 e 3) e a Bia com 1 (id 4); o lead de novembro sai.
  const cut = attendance(all, { attendant: '', period: { preset: 'datas', from: '2026-12-03', to: '2026-12-31' }, notice: '' });
  assert.match(cut.slice(cut.indexOf('<b>Ana</b>')), /<b>2<\/b><span>atendeu/);
  assert.match(cut.slice(cut.indexOf('<b>Bia</b>')), /<b>1<\/b><span>atendeu/);
});

test('pontuação: escada 20/50/100 por indicador, volta ao reabrir, baixa e totais batem entre telas', async () => {
  const owner = client();
  await owner('/api/login', { email: 'dona@teste.local', password: ownerPassword, area: 'equipe' });
  const visitor = client();
  const mk = async (name, email, phone) => {
    const c = client();
    const pw = randomText(10);
    assert.equal((await c('/api/signup', { name, email, phone, password: pw, consent: true })).status, 200);
    const crm0 = (await owner('/api/crm')).data;
    const id = crm0.indicators.find((i) => i.email === email).id;
    await owner(`/api/crm/indicators/${id}/status`, { status: 'aprovado' });
    const code = (await owner('/api/crm')).data.indicators.find((i) => i.id === id).code;
    return { c, id, code };
  };
  const ana = await mk('Ana Pontuacao', 'ana.pts@teste.local', '(21) 96000-0001');
  const bia = await mk('Bia Pontuacao', 'bia.pts@teste.local', '(21) 96000-0002');

  const send = async (who, n) => {
    assert.equal((await visitor(`/api/ref/${who.code}`, { name: `Lead ${'ABCDEFGHIJ'[who.id % 10]} Numero ${'abcdef'[n]}`, phone: `(21) 9${String(who.id).padStart(2, '0')}00-00${n}0`, consent: true })).status, 200);
  };
  for (let n = 0; n < 4; n++) await send(ana, n);
  await send(bia, 0);

  let crm = (await owner('/api/crm')).data;
  const stage = (kind) => crm.stages.find((s) => s.kind === kind).id;
  const mine = (who) => crm.referrals.filter((r) => r.indicatorId === who.id);
  const percentOf = async (who) => (await who.c('/api/painel')).data.reward;
  const move = async (r, kind) => assert.equal((await owner(`/api/crm/referrals/${r.id}/stage`, { stageId: stage(kind) })).status, 200);

  assert.equal(mine(ana).length, 4);
  assert.equal((await percentOf(ana)).percent, 0);

  const a = mine(ana);
  await move(a[0], 'pagamento');
  assert.equal((await percentOf(ana)).percent, 0, 'só aguardando pagamento: nada');
  await move(a[0], 'fechado');
  assert.equal((await percentOf(ana)).percent, 20);
  await move(a[1], 'fechado');
  assert.equal((await percentOf(ana)).percent, 50);
  await move(a[2], 'perdido');
  assert.equal((await percentOf(ana)).percent, 50, 'não fechou não conta');
  await move(a[2], 'fechado');
  assert.equal((await percentOf(ana)).percent, 100);
  await move(a[3], 'fechado');
  assert.equal((await percentOf(ana)).percent, 100, 'passa de 3 e continua em 100');
  assert.equal((await percentOf(ana)).closed, 4);

  // Bia é outra pessoa: nada vaza da Ana.
  assert.equal((await percentOf(bia)).percent, 0);
  await move(mine(bia)[0] || (crm = (await owner('/api/crm')).data, mine(bia)[0]), 'fechado');
  assert.equal((await percentOf(bia)).percent, 20);

  // Equipe e indicador enxergam o mesmo número.
  crm = (await owner('/api/crm')).data;
  const view = crm.indicators.find((i) => i.id === ana.id);
  assert.equal(view.reward.percent, 100);
  assert.equal(view.reward.closed, 4);
  assert.equal(view.total, 4);

  // Dar baixa de 100% e depois reabrir uma indicação: o total cai e o sistema avisa a inconsistência.
  assert.equal((await owner(`/api/crm/indicators/${ana.id}/redeem`, {})).data.percent, 100);
  assert.equal((await owner(`/api/crm/indicators/${ana.id}/redeem`, {})).status, 400, 'não dá baixa duas vezes');
  await move(mine(ana)[3], 'andamento');
  await move(mine(ana)[2], 'andamento');
  const after = (await percentOf(ana));
  assert.equal(after.closed, 2);
  assert.equal(after.percent, 50);
  assert.equal(after.available, 0);
  assert.equal(after.inconsistent, true);
});

test('faixas de prêmio precisam crescer e troca entre atendentes de mesmo nome é registrada', async () => {
  const owner = client();
  await owner('/api/login', { email: 'dona@teste.local', password: ownerPassword, area: 'equipe' });
  const bad = await owner('/api/crm/settings', { benefit: 'limpeza', tiers: [{ closed: 1, percent: 50 }, { closed: 2, percent: 20 }] });
  assert.equal(bad.status, 400);
  const good = await owner('/api/crm/settings', { benefit: 'limpeza com Airflow', tiers: [{ closed: 1, percent: 20 }, { closed: 2, percent: 50 }, { closed: 3, percent: 100 }] });
  assert.equal(good.status, 200);

  for (const [email, phone] of [['igual1@teste.local', '(21) 93000-0011'], ['igual2@teste.local', '(21) 93000-0012']]) {
    assert.equal((await owner('/api/crm/team', { name: 'Pessoa Igual', email, phone, password: 'senha-igual-1' })).status, 200);
  }
  const crm = (await owner('/api/crm')).data;
  const [one, two] = crm.attendants.filter((a) => a.name === 'Pessoa Igual');
  const card = crm.referrals[0];
  await owner(`/api/crm/referrals/${card.id}/attend`, { attendantId: one.id });
  await owner(`/api/crm/referrals/${card.id}/attend`, { attendantId: two.id });
  const after = (await owner('/api/crm')).data.referrals.find((r) => r.id === card.id);
  assert.equal(after.attendedBy, two.id);
});

test('apagar conta: só o responsável apaga equipe e indicador, nunca responsável nem a si mesmo', async () => {
  const owner = client();
  await owner('/api/login', { email: 'dona@teste.local', password: ownerPassword, area: 'equipe' });
  await owner('/api/crm/team', { name: 'Pessoa Apagar', email: 'apagar@teste.local', phone: '(21) 93000-0021', password: 'senha-apagar-1' });
  let crm = (await owner('/api/crm')).data;
  const member = crm.team.find((m) => m.email === 'apagar@teste.local');
  const indicator = crm.indicators.find((i) => i.total > 0 && i.status === 'aprovado');
  const boss = crm.team.find((m) => m.role === 'dono');

  // equipe comum não apaga
  const staff = client();
  await staff('/api/login', { email: 'apagar@teste.local', password: 'senha-apagar-1', area: 'equipe' });
  assert.equal((await staff(`/api/crm/users/${indicator.id}/delete`, {})).status, 403);

  // responsável não se apaga nem apaga outro responsável
  assert.equal((await owner(`/api/crm/users/${boss.id}/delete`, {})).status, 404);

  // apaga o membro da equipe: cartões dele ficam sem atendente
  const card = crm.referrals[0];
  await owner(`/api/crm/referrals/${card.id}/attend`, { attendantId: member.id });
  assert.equal((await owner(`/api/crm/users/${member.id}/delete`, {})).status, 200);
  crm = (await owner('/api/crm')).data;
  assert.ok(!crm.team.find((m) => m.id === member.id));
  assert.equal(crm.referrals.find((r) => r.id === card.id).attendedBy ?? null, null);
  assert.equal((await staff('/api/crm')).status, 401, 'sessão da pessoa apagada acaba');

  // apaga o indicador com indicações e baixa
  const before = crm.referrals.length;
  assert.equal((await owner(`/api/crm/users/${indicator.id}/delete`, {})).status, 200);
  crm = (await owner('/api/crm')).data;
  assert.ok(!crm.indicators.find((i) => i.id === indicator.id));
  assert.ok(crm.referrals.length < before);
});
