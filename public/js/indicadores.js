// Aba Indicadores da equipe: resumo geral, ficha de cada pessoa e lista de todas as indicações.
import { esc, icon, date, referralLink, whatsapp, CLINIC_ZONE } from './common.js';

const STATUS = { aprovado: ['ok', 'Ativo'], recusado: ['bad', 'Recusado'], inativo: ['bad', 'Desativado'] };
const KIND_TAG = { pagamento: 'warn', fechado: 'ok', perdido: 'bad' };
const GROUPS = [
  ['andamento', 'Em andamento'],
  ['pagamento', 'Aguardando pagamento'],
  ['fechado', 'Fecharam'],
  ['perdido', 'Não fecharam'],
];

/** Soma as indicações por situação. Colunas novas contam como "Em andamento". */
export function summarize(referrals, stages) {
  const kinds = new Map(stages.map((s) => [s.id, s.kind]));
  const sum = { total: referrals.length, andamento: 0, pagamento: 0, fechado: 0, perdido: 0 };
  for (const r of referrals) {
    const kind = kinds.get(r.stageId);
    sum[kind in sum && kind !== 'total' ? kind : 'andamento'] += 1;
  }
  return sum;
}

export const plain = (value) => String(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
/** Dia (AAAA-MM-DD) no calendário da clínica. */
export const day = (value) => dayFormat.format(new Date(value));

const PRESETS = [
  ['tudo', 'Todo o período'],
  ['mes', 'Este mês'],
  ['passado', 'Mês passado'],
  ['30dias', 'Últimos 30 dias'],
  ['ano', 'Este ano'],
  ['datas', 'Escolher datas'],
];

export function presetRange(preset, now = new Date()) {
  const [y, m, d] = day(now).split('-').map(Number);
  const iso = (year, month, date) => new Date(Date.UTC(year, month, date)).toISOString().slice(0, 10);
  const today = iso(y, m - 1, d);
  const range = {
    mes: [iso(y, m - 1, 1), today],
    passado: [iso(y, m - 2, 1), iso(y, m - 1, 0)],
    '30dias': [iso(y, m - 1, d - 29), today],
    ano: [iso(y, 0, 1), today],
  }[preset];
  return range ? { from: range[0], to: range[1] } : { from: '', to: '' };
}

/** Indicações feitas entre as duas datas (inclusive). Data em branco não limita. */
export function inPeriod(referrals, { from, to }, key = 'createdAt') {
  const [start, end] = from && to && from > to ? [to, from] : [from, to];
  return referrals.filter((r) => r[key] && (!start || day(r[key]) >= start) && (!end || day(r[key]) <= end));
}

const periodBar = ({ preset, from, to }, label = 'Período da indicação') => `
  <div class="period glass">
    <label class="field">${label}
      <select id="preset">${PRESETS.map(([id, label]) => `<option value="${id}" ${id === preset ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label class="field">De<input type="date" id="from" value="${esc(from)}"></label>
    <label class="field">Até<input type="date" id="to" value="${esc(to)}"></label>
    <button class="btn small" data-action="apply-period">Filtrar</button>
  </div>`;

export function approvedMessage(person) {
  return `Olá, ${person.name.split(' ')[0]}! Seu cadastro no programa de indicação da CoMVida foi aprovado. Entre em ${location.origin}/entrar para ver. Seu link para indicar: ${referralLink(person.code)}`;
}

const stats = (sum, firstLabel) => `
  <div class="stats">
    <div class="stat glass"><b>${sum.total}</b><span>${firstLabel}</span></div>
    ${GROUPS.map(([key, label]) => `<div class="stat glass ${key === 'fechado' ? 'win' : ''}"><b>${sum[key]}</b><span>${label}</span></div>`).join('')}
  </div>`;

function referralRow(data, r, showIndicator) {
  const stage = data.stages.find((s) => s.id === r.stageId);
  return `
    <div class="item lead" data-search="${esc(plain(`${r.name} ${r.indicatorName} ${r.phone}`))}">
      <div class="who"><b>${esc(r.name)}</b>
        <span>${showIndicator ? `Indicado por ${esc(r.indicatorName)} | ` : ''}${esc(r.phone)} | ${date(r.createdAt)}</span></div>
      <span class="tag ${KIND_TAG[stage?.kind] || ''}">${esc(stage?.name)}</span>
      <select class="move" data-move="${r.id}" aria-label="Mover ${esc(r.name)}">${data.stages.map((s) =>
        `<option value="${s.id}" ${s.id === r.stageId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
      <button class="btn ghost small" data-action="open" data-id="${r.id}">Abrir</button>
    </div>`;
}

const switcher = (mode) => `
  <div class="switch glass" role="tablist">
    ${[['pessoas', 'Resumo por indicador'], ['todas', 'Todas as indicações']].map(([id, label]) =>
      `<button role="tab" aria-selected="${id === mode}" data-action="mode" data-value="${id}">${label}</button>`).join('')}
  </div>`;

function peopleList(data, list) {
  const ordered = list
    .map((i) => ({ ...i, sum: summarize(data.referrals.filter((r) => r.indicatorId === i.id), data.stages) }))
    .sort((a, b) => b.sum.total - a.sum.total || b.sum.fechado - a.sum.fechado);
  return ordered.map((i) => `
    <div class="item" data-search="${esc(plain(`${i.name} ${i.phone} ${i.email}`))}">
      <div class="who"><b>${esc(i.name)}</b>
        <span>${esc(i.phone)}${i.status === 'aprovado' ? '' : ` | ${STATUS[i.status][1]}`}</span></div>
      <div class="nums">
      <div class="num"><b>${i.sum.total}</b><span>indicou</span></div>
      <div class="num"><b>${i.sum.andamento}</b><span>em andamento</span></div>
      <div class="num"><b>${i.sum.pagamento}</b><span>a pagar</span></div>
      <div class="num win"><b>${i.sum.fechado}</b><span>fecharam</span></div>
      <div class="num"><b>${i.sum.perdido}</b><span>não fecharam</span></div>
      <div class="num"><b>${i.reward.percent}%</b><span>desconto total</span></div>
      </div>
      <button class="btn small" data-action="sheet" data-id="${i.id}">Ver ficha</button>
    </div>`).join('');
}

export function overview(all, { mode, query, notice, period }) {
  const data = { ...all, referrals: inPeriod(all.referrals, period) };
  const list = data.indicators.filter((i) => i.status !== 'pendente');
  const rows = mode === 'todas'
    ? data.referrals.map((r) => referralRow(data, r, true)).join('')
    : peopleList(data, list);
  return `
    <div class="head"><h1>Indicadores</h1><p>Quantos cada pessoa indicou, quem são e em que situação cada um está.</p></div>
    ${notice}
    ${periodBar(period)}
    ${stats(summarize(data.referrals, data.stages), 'Indicados no total')}
    ${switcher(mode)}
    <section class="panel glass">
      <input id="search" type="search" placeholder="Buscar por nome ou telefone" aria-label="Buscar" value="${esc(query)}">
      <div class="list">${rows}</div>
      <p class="empty" id="none" hidden>Nada encontrado.</p>
      ${rows ? '' : `<p class="empty">${mode === 'todas' ? 'Nenhuma indicação neste período.' : 'Ainda não há indicadores aprovados.'}</p>`}
    </section>`;
}

export function sheet(data, person, { filter, notice, period }) {
  const own = inPeriod(data.referrals.filter((r) => r.indicatorId === person.id), period);
  const kinds = new Map(data.stages.map((s) => [s.id, s.kind]));
  const group = (r) => (['pagamento', 'fechado', 'perdido'].includes(kinds.get(r.stageId)) ? kinds.get(r.stageId) : 'andamento');
  const sum = summarize(own, data.stages);
  const shown = filter ? own.filter((r) => group(r) === filter) : own;
  const { reward } = person;
  return `
    <div class="head sheet-head">
      <h1>${esc(person.name)}</h1>
      <button class="btn ghost small" data-action="back">${icon('chevron-left')} Voltar</button>
      <button class="btn ghost small" data-action="board" data-id="${person.id}">${icon('square-kanban')} Kanban desta pessoa</button>
      <p>${esc(person.phone)} | ${esc(person.email)}</p>
    </div>
    ${notice}
    ${periodBar(period)}
    ${stats(sum, 'Pessoas indicadas')}
    <section class="panel glass">
      <div class="item">
        <div class="who"><b>Desconto atual: ${reward.percent}% (conta todo o período)</b>
          <span>${reward.available ? `${reward.available}% liberado para usar` : 'Nada liberado para usar agora'}${reward.used ? ` | já usou ${reward.used}%` : ''}${
            reward.next ? ` | faltam ${reward.next.closed - reward.closed} fechamento(s) para ${reward.next.percent}%` : ''}</span></div>
        <span class="tag ${STATUS[person.status]?.[0] || ''}">${STATUS[person.status]?.[1] || 'Pendente'}</span>
        ${reward.inconsistent ? '<span class="tag warn">Desconto usado maior que o atual</span>' : ''}
        <div class="acts">${person.status === 'aprovado' ? `
          ${reward.available ? `<button class="btn small" data-action="redeem" data-id="${person.id}">Dar baixa ${reward.available}%</button>` : ''}
          <button class="btn ghost small" data-action="copy-link" data-id="${person.id}">${icon('link-2')} Copiar link</button>
          <a class="btn ghost small" target="_blank" rel="noopener" href="${esc(whatsapp(person.phone, approvedMessage(person)))}">${icon('message-circle')} WhatsApp</a>
          <button class="btn ghost small" data-action="password" data-id="${person.id}">${icon('key-round')} Nova senha</button>
          <button class="btn ghost small" data-action="disable" data-id="${person.id}">Desativar</button>`
          : `<button class="btn small" data-action="approve" data-id="${person.id}">Ativar</button>`}
          ${data.me?.role === 'dono' ? `<button class="btn ghost small" data-action="delete-user" data-id="${person.id}">Apagar</button>` : ''}</div>
      </div>
    </section>
    <section class="panel glass">
      <h2>Quem ${esc(person.name.split(' ')[0])} indicou</h2>
      <div class="filters">
        ${[['', 'Todos', sum.total], ...GROUPS.map(([key, label]) => [key, label, sum[key]])].map(([key, label, n]) =>
          `<button aria-pressed="${key === filter}" data-action="filter-group" data-value="${key}">${label} (${n})</button>`).join('')}
      </div>
      ${shown.length ? `<div class="list">${shown.map((r) => referralRow(data, r, false)).join('')}</div>`
        : '<p class="empty">Ninguém nesta situação e período.</p>'}
    </section>`;
}

const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : '0%');

/** Painel do responsável: quanto cada pessoa da equipe atendeu e fechou. O período vale pela data em que assumiu o atendimento. */
export function attendance(all, { attendant, period, notice }) {
  const attended = all.referrals.filter((r) => r.attendedBy);
  const inRange = inPeriod(attended, period, 'attendedAt');
  const waiting = inPeriod(all.referrals.filter((r) => !r.attendedBy), period);
  const rows = all.attendants
    .map((a) => ({ ...a, sum: summarize(inRange.filter((r) => r.attendedBy === a.id), all.stages) }))
    .filter((a) => a.sum.total || a.active)
    .sort((x, y) => y.sum.fechado - x.sum.fechado || y.sum.total - x.sum.total || x.name.localeCompare(y.name));
  const chosen = rows.find((a) => String(a.id) === String(attendant));
  const total = summarize(inRange, all.stages);
  const leads = chosen ? inRange.filter((r) => r.attendedBy === chosen.id) : [];
  return `
    <div class="head"><h1>Atendimento da equipe</h1>
      <p>Quantos leads cada pessoa assumiu, em que situação estão e quantos fecharam. O período vale pela data em que a pessoa assumiu o lead.</p></div>
    ${notice}
    ${periodBar(period, 'Período do atendimento')}
    <div class="period glass">
      <label class="field">Pessoa
        <select id="attsel"><option value="">Toda a equipe</option>${rows.map((a) =>
          `<option value="${a.id}" ${String(a.id) === String(attendant) ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
    </div>
    <div class="stats">
      <div class="stat glass"><b>${total.total}</b><span>Atendidos</span></div>
      <div class="stat glass"><b>${total.andamento}</b><span>Em andamento</span></div>
      <div class="stat glass"><b>${total.pagamento}</b><span>Aguardando pagamento</span></div>
      <div class="stat glass win"><b>${total.fechado}</b><span>Fecharam (${pct(total.fechado, total.total)})</span></div>
      <div class="stat glass alert"><b>${waiting.length}</b><span>Sem ninguém atendendo</span></div>
    </div>
    <section class="panel glass">
      <h2>Por pessoa</h2>
      <div class="list">${(chosen ? [chosen] : rows).map((a) => `
        <div class="item">
          <div class="who"><b>${esc(a.name)}</b><span>${a.active ? 'Equipe' : 'Desativado'}</span></div>
          <div class="nums">
            <div class="num"><b>${a.sum.total}</b><span>atendeu</span></div>
            <div class="num"><b>${a.sum.andamento}</b><span>em andamento</span></div>
            <div class="num"><b>${a.sum.pagamento}</b><span>a pagar</span></div>
            <div class="num win"><b>${a.sum.fechado}</b><span>fecharam</span></div>
            <div class="num"><b>${a.sum.perdido}</b><span>não fecharam</span></div>
            <div class="num"><b>${pct(a.sum.fechado, a.sum.total)}</b><span>taxa de fechamento</span></div>
          </div>
          <button class="btn ghost small" data-action="board-att" data-id="${a.id}">${icon('square-kanban')} Ver no Kanban</button>
        </div>`).join('') || '<p class="empty">Ainda não há equipe cadastrada.</p>'}</div>
    </section>
    ${chosen ? `
    <section class="panel glass">
      <h2>Leads de ${esc(chosen.name.split(' ')[0])} neste período</h2>
      ${leads.length ? `<div class="list">${leads.map((r) => referralRow(all, r, true)).join('')}</div>` : '<p class="empty">Nenhum lead neste período.</p>'}
    </section>` : ''}`;
}
