import { $, $$, api, esc, icon, copy, date, logout, referralLink, whatsapp, toast, onSubmit } from './common.js';
import { overview, sheet, attendance, plain, day, presetRange, approvedMessage } from './indicadores.js';

const view = $('#view');
const drawer = $('#drawer');
let data;
let last = '';
const [hashTab, hashId] = location.hash.slice(1).split('/');
let tab = hashTab || 'visao';
const people = { selected: Number(hashId) || 0, mode: 'pessoas', query: '', filter: '', att: '', period: { preset: 'tudo', from: '', to: '' } };
let dragging = null;
let notice = '';

const TABS = [
  ['visao', 'Visão geral', 'layout-dashboard'],
  ['kanban', 'Kanban', 'square-kanban'],
  ['pendentes', 'Pendentes', 'user-check'],
  ['indicadores', 'Indicadores', 'users'],
  ['atendimento', 'Atendimento', 'badge-check', true],
  ['ajustes', 'Ajustes', 'settings-2'],
];

const pending = () => data.indicators.filter((i) => i.status === 'pendente');
const stageOf = (id) => data.stages.find((s) => s.id === id);
const countKind = (kind) => data.referrals.filter((r) => stageOf(r.stageId)?.kind === kind).length;
const head = (title, sub, extra = '', cls = '') => `<div class="head ${cls}"><h1>${title}</h1>${extra}<p>${sub}</p></div>`;

const views = {
  visao() {
    const due = data.indicators.filter((i) => i.reward.available > 0);
    const ranking = [...data.indicators].filter((i) => i.total).sort((a, b) => b.reward.closed - a.reward.closed || b.total - a.total).slice(0, 6);
    const max = Math.max(1, ...data.stages.map((s) => data.referrals.filter((r) => r.stageId === s.id).length));
    return `
      ${head('Visão geral', `Olá, ${esc(data.me.name.split(' ')[0])}. Este é o programa de indicação hoje.`)}
      <div class="stats">
        <div class="stat glass"><b>${data.referrals.length}</b><span>Indicados</span></div>
        <div class="stat glass"><b>${countKind('inicio')}</b><span>Novos sem atendimento</span></div>
        <div class="stat glass"><b>${countKind('pagamento')}</b><span>Aguardando pagamento</span></div>
        <div class="stat glass win"><b>${countKind('fechado')}</b><span>Fecharam</span></div>
        <div class="stat glass alert"><b>${pending().length}</b><span>Cadastros pendentes</span></div>
      </div>
      <div class="two">
        <section class="panel glass">
          <h2>Funil</h2>
          <div class="funnel">${data.stages.map((s) => {
            const n = data.referrals.filter((r) => r.stageId === s.id).length;
            return `<div><span>${esc(s.name)}</span><i><s style="width:${(n / max) * 100}%"></s></i><em>${n}</em></div>`;
          }).join('')}</div>
        </section>
        <section class="panel glass">
          <h2>Descontos a entregar</h2>
          ${due.length ? `<div class="list">${due.map((i) => `
            <div class="item">
              <div class="who"><b>${esc(i.name)}</b><span>${i.reward.closed} fechamento(s)</span></div>
              <span class="tag ok">${i.reward.available}% liberado</span>
              <button class="btn small" data-action="redeem" data-id="${i.id}">Dar baixa</button>
            </div>`).join('')}</div>` : '<p class="empty">Nenhum desconto pendente.</p>'}
          <h2 style="margin-top:26px">Quem mais indicou</h2>
          ${ranking.length ? `<div class="list">${ranking.map((i) => `
            <div class="item">
              <div class="who"><b>${esc(i.name)}</b></div>
              <div class="nums"><div class="num"><b>${i.total}</b><span>indicados</span></div>
              <div class="num"><b>${i.reward.closed}</b><span>fecharam</span></div></div>
              <button class="btn ghost small" data-action="sheet" data-id="${i.id}">Ver ficha</button>
            </div>`).join('')}</div>` : '<p class="empty">Ainda não há indicações.</p>'}
        </section>
      </div>`;
  },

  kanban() {
    const filter = views.filter || '';
    const who = views.attendant || '';
    const cards = data.referrals.filter((r) => (!filter || String(r.indicatorId) === filter)
      && (!who || (who === '0' ? !r.attendedBy : String(r.attendedBy) === who)));
    const attOptions = data.attendants.filter((a) => a.active || String(a.id) === who)
      .map((a) => `<option value="${a.id}" ${String(a.id) === who ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
    const options = data.indicators.filter((i) => i.total)
      .map((i) => `<option value="${i.id}" ${String(i.id) === filter ? 'selected' : ''}>${esc(i.name)}</option>`).join('');
    return `
      ${head('Kanban', '<span class="mouse-only">Arraste o cartão ou use</span><span class="touch-only">Use</span> a lista dentro dele para mudar a etapa. Quem indicou vê a mudança no painel.',
        `<select id="filter" style="width:auto;min-width:210px" aria-label="Filtrar por indicador"><option value="">Todos os indicadores</option>${options}</select>
         <select id="attfilter" style="width:auto;min-width:190px" aria-label="Filtrar por atendente"><option value="">Todos os atendentes</option><option value="0" ${who === '0' ? 'selected' : ''}>Sem atendente</option>${attOptions}</select>
         <button class="btn ghost small" data-action="add-stage">${icon('plus')} Nova coluna</button>`, 'sheet-head')}
      <div class="board">
        ${data.stages.map((stage) => {
          const own = cards.filter((r) => r.stageId === stage.id);
          const custom = stage.kind === 'andamento';
          return `
          <section class="col glass" data-kind="${stage.kind}" data-stage="${stage.id}">
            <header><span class="dot"></span>${esc(stage.name)}<span class="n">${own.length}</span>
              ${custom ? `<button class="btn ghost small" data-action="edit-stage" data-id="${stage.id}" aria-label="Editar coluna ${esc(stage.name)}">${icon('pencil')}</button>` : ''}
            </header>
            ${own.map((r) => `
              <article class="ticket" draggable="true" data-card="${r.id}">
                <h3>${esc(r.name)}</h3>
                <p>Indicado por ${esc(r.indicatorName)}</p>
                <p>${date(r.createdAt)}</p>
                <div class="att-row">
                  <p class="att ${r.attendedBy ? 'on' : ''}">${icon('user-check')} ${r.attendedBy === data.me.id ? 'Você atende' : r.attendedBy ? `Atendida por ${esc(r.attendedByName)}` : 'Sem atendente'}</p>
                  ${r.attendedBy ? '' : `<button class="btn small" data-action="attend-me" data-id="${r.id}" data-att="${data.me.id}">Assumir</button>`}
                </div>
                <div class="row">
                  <select data-move="${r.id}" aria-label="Mover ${esc(r.name)}">${data.stages.map((s) =>
                    `<option value="${s.id}" ${s.id === r.stageId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
                  <button class="btn ghost small" data-action="open" data-id="${r.id}">Abrir</button>
                </div>
              </article>`).join('')}
          </section>`;
        }).join('')}
      </div>`;
  },

  pendentes() {
    const list = pending();
    return `
      ${head('Cadastros pendentes', 'Antes de aprovar, confirme pelo telefone que o cadastro é mesmo da pessoa. Só depois o link passa a funcionar.')}
      ${notice}
      <section class="panel glass">
        ${list.length ? `<div class="list">${list.map((i) => `
          <div class="item">
            <div class="who"><b>${esc(i.name)}</b><span>${esc(i.phone)} | ${esc(i.email)} | ${date(i.created_at)}</span></div>
            <a class="btn ghost small" target="_blank" rel="noopener" href="${esc(whatsapp(i.phone, `Olá, ${i.name.split(' ')[0]}! Aqui é da CoMVida. Foi você que se cadastrou no programa de indicação?`))}">${icon('message-circle')} Confirmar</a>
            <button class="btn small" data-action="approve" data-id="${i.id}">${icon('check')} Aprovar</button>
            <button class="btn ghost small" data-action="refuse" data-id="${i.id}">Recusar</button>
          </div>`).join('')}</div>` : '<p class="empty">Nenhum cadastro esperando análise.</p>'}
      </section>`;
  },

  atendimento() {
    return attendance(data, { attendant: people.att, period: people.period, notice });
  },

  indicadores() {
    const chosen = person(people.selected);
    return chosen ? sheet(data, chosen, { filter: people.filter, period: people.period, notice }) : overview(data, { ...people, notice });
  },

  ajustes() {
    const owner = data.me.role === 'dono';
    return `
      ${head('Ajustes', owner ? 'Prêmios, equipe e sua senha.' : 'Sua senha de acesso.')}
      ${notice}
      <div class="two">
        ${owner ? `
        <section class="panel glass">
          <h2>Prêmio do programa</h2>
          <form id="settings">
            <label class="field">Benefício<input name="benefit" value="${esc(data.settings.benefit)}" required></label>
            ${[0, 1, 2].concat(data.tiers.slice(3).map((_, i) => i + 3)).map((i) => `
              <div class="inline">
                <label class="field">Fechamentos<input type="number" name="closed${i}" min="1" max="100" value="${data.tiers[i]?.closed ?? ''}"></label>
                <label class="field">Desconto (%)<input type="number" name="percent${i}" min="1" max="100" value="${data.tiers[i]?.percent ?? ''}"></label>
              </div>`).join('')}
            <label class="check"><input type="checkbox" name="showPrizes" ${data.settings.showPrizes ? 'checked' : ''}><span>Mostrar os percentuais na página pública</span></label>
            <p class="msg" role="alert"></p>
            <button class="btn" type="submit">Salvar prêmio</button>
          </form>
        </section>
        <section class="panel glass">
          <h2>Equipe</h2>
          <div class="list">${data.team.map((m) => `
            <div class="item">
              <div class="who"><b>${esc(m.name)}</b><span>${esc(m.email)}</span></div>
              <span class="tag ${m.status === 'aprovado' ? 'ok' : 'bad'}">${m.role === 'dono' ? 'Responsável' : m.status === 'aprovado' ? 'Equipe' : 'Desativado'}</span>
              ${m.role === 'equipe' ? `<button class="btn ghost small" data-action="team-password" data-id="${m.id}">Definir senha</button>
              <button class="btn ghost small" data-action="team-status" data-id="${m.id}" data-status="${m.status === 'aprovado' ? 'inativo' : 'aprovado'}">${m.status === 'aprovado' ? 'Desativar' : 'Reativar'}</button>
              <button class="btn ghost small" data-action="delete-user" data-id="${m.id}">Apagar</button>` : ''}
            </div>`).join('')}</div>
          <form id="team" style="margin-top:20px">
            <label class="field">Nome<input name="name" required></label>
            <label class="field">E-mail<input type="email" name="email" required></label>
            <label class="field">Telefone com DDD<input type="tel" name="phone" required></label>
            <label class="field">Senha de acesso<input type="password" name="password" autocomplete="new-password" minlength="8" placeholder="Mínimo 8 caracteres. Em branco, o sistema sorteia uma."></label>
            <p class="empty">Quem entra pode trocar a própria senha em Ajustes, "Minha senha". Cada pessoa da equipe já aparece como atendente nos cartões.</p>
            <p class="msg" role="alert"></p>
            <button class="btn" type="submit">${icon('plus')} Criar acesso</button>
          </form>
        </section>` : ''}
        <section class="panel glass">
          <h2>Minha senha</h2>
          <form id="password">
            <label class="field">Senha atual<input type="password" name="current" autocomplete="current-password" required></label>
            <label class="field">Nova senha<input type="password" name="next" autocomplete="new-password" minlength="8" required></label>
            <p class="msg" role="alert"></p>
            <button class="btn" type="submit">Trocar senha</button>
          </form>
        </section>
      </div>`;
  },
};

function showSecret(title, secret, phone, message) {
  notice = `
    <section class="panel glass">
      <h2>${esc(title)}</h2>
      <div class="linkbox">
        <input readonly value="${esc(secret)}">
        <button class="btn" data-action="copy" data-value="${esc(secret)}">${icon('copy')} Copiar</button>
        ${phone ? `<a class="btn ghost" target="_blank" rel="noopener" href="${esc(whatsapp(phone, message))}">${icon('message-circle')} Avisar no WhatsApp</a>` : ''}
        <button class="btn ghost" data-action="dismiss">Fechar</button>
      </div>
    </section>`;
}

function render() {
  // Períodos prontos são recalculados a cada desenho, para virar o dia com a tela aberta.
  const { preset } = people.period;
  if (preset !== 'datas') people.period = { preset, ...presetRange(preset) };
  if (!views[tab] || tab === 'filter') tab = 'visao';
  if (tab === 'atendimento' && data.me.role !== 'dono') tab = 'visao';
  $('#nav').innerHTML = TABS.filter(([,,, ownerOnly]) => !ownerOnly || data.me.role === 'dono').map(([id, label, name]) => `
    <button class="navbtn" data-tab="${id}" ${id === tab ? 'aria-current="page"' : ''}>${icon(name)}<span>${label}</span>
      ${id === 'pendentes' && pending().length ? `<span class="count">${pending().length}</span>` : ''}</button>`).join('');
  $('[data-me]').textContent = data.me.name;
  $('[data-role]').textContent = data.me.role === 'dono' ? 'Responsável' : 'Equipe';
  const scroll = $('.board')?.scrollLeft;
  view.innerHTML = views[tab]();
  if (scroll && $('.board')) $('.board').scrollLeft = scroll;
  if (tab === 'ajustes') bindForms();
  if (tab === 'indicadores') applySearch();
}

function applySearch() {
  const query = plain(people.query.trim());
  const rows = $$('[data-search]', view);
  rows.forEach((row) => { row.hidden = Boolean(query) && !row.dataset.search.includes(query); });
  const none = $('#none', view);
  if (none) none.hidden = !rows.length || rows.some((row) => !row.hidden);
}

function go(next, id = 0) {
  tab = next;
  people.selected = id;
  people.filter = '';
  notice = '';
  history.replaceState(null, '', id ? `#${next}/${id}` : `#${next}`);
  render();
  window.scrollTo(0, 0);
}

async function load(force = false) {
  try {
    const next = await api('/api/crm');
    const snapshot = JSON.stringify([next, day(new Date())]);
    if (!force && snapshot === last) return;
    // Não redesenha por cima de quem está digitando, arrastando ou com um cartão aberto.
    if (!force && (dragging || drawer.innerHTML || view.contains(document.activeElement) && document.activeElement.matches('input,select,textarea'))) return;
    if (data && next.referrals.length > data.referrals.length) toast('Chegou uma indicação nova.');
    if (data && next.indicators.length > data.indicators.length) toast('Chegou um cadastro para aprovar.');
    data = next;
    last = snapshot;
    render();
  } catch (error) {
    if (error.status === 401) location.href = '/equipe/entrar';
    else if (error.status === 403) location.href = '/painel';
    else toast(error.message);
  }
}

async function act(fn, done) {
  try {
    await fn();
    if (done) toast(done);
  } catch (error) {
    toast(error.message);
  }
  await load(true);
}

async function attend(cardId, attendantId) {
  await act(() => api(`/api/crm/referrals/${cardId}/attend`, { attendantId: attendantId || null }), 'Atendimento registrado.');
  if (drawer.innerHTML) await openCard(cardId);
}

const move = (cardId, stageId) =>
  act(() => api(`/api/crm/referrals/${cardId}/stage`, { stageId: Number(stageId) }), `Movido para ${stageOf(Number(stageId))?.name}.`);

async function openCard(id) {
  const card = data.referrals.find((r) => r.id === id);
  const { history } = await api(`/api/crm/referrals/${id}/history`);
  const message = `Olá, ${card.name.split(' ')[0]}! Aqui é da CoMVida Odontologia. Você foi indicado por ${card.indicatorName.split(' ')[0]} e queremos falar sobre o seu atendimento.`;
  drawer.innerHTML = `
    <div class="scrim" data-action="close"></div>
    <aside class="drawer glass" role="dialog" aria-modal="true" aria-label="Detalhes de ${esc(card.name)}">
      <button class="btn ghost small close" data-action="close" aria-label="Fechar">${icon('x')}</button>
      <h2>${esc(card.name)}</h2>
      <dl>
        <div><dt>Telefone</dt><dd>${esc(card.phone)}</dd></div>
        <div><dt>E-mail</dt><dd>${esc(card.email || 'não informado')}</dd></div>
        <div><dt>Indicado por</dt><dd>${esc(card.indicatorName)}</dd></div>
        <div><dt>Etapa</dt><dd>${esc(stageOf(card.stageId)?.name)}</dd></div>
        <div><dt>Atendimento</dt><dd>${card.attendedBy ? `${esc(card.attendedByName)}, desde ${date(card.attendedAt)}` : 'Ninguém atendendo ainda'}</dd></div>
      </dl>
      <div class="attend-box">
        ${data.me.id !== card.attendedBy
          ? `<button class="btn block" data-action="attend-me" data-id="${card.id}" data-att="${data.me.id}">${icon('user-check')} Assumir atendimento (${esc(data.me.name.split(' ')[0])})</button>`
          : `<p class="att on">${icon('user-check')} Você está atendendo esta pessoa</p>`}
        <label class="field">Atendimento de
          <select id="attend" data-card="${card.id}">
            <option value="">Ninguém</option>
            ${data.attendants.filter((a) => a.active || a.id === card.attendedBy).map((a) =>
              `<option value="${a.id}" ${a.id === card.attendedBy ? 'selected' : ''}>${esc(a.name)}${a.active ? '' : ' (desativado)'}</option>`).join('')}
          </select>
        </label>
      </div>
      <a class="btn block" target="_blank" rel="noopener" href="${esc(whatsapp(card.phone, message))}">${icon('message-circle')} Chamar no WhatsApp</a>
      <label class="field" style="margin-top:18px">Anotações (só a equipe vê)<textarea id="notes">${esc(card.notes)}</textarea></label>
      <button class="btn ghost small" style="margin-top:10px" data-action="save-notes" data-id="${card.id}">Salvar anotação</button>
      <div class="hist">
        <p>${icon('history')} Histórico</p>
        ${history.length ? history.map((h) => h.kind === 'atendimento'
          ? `<p>${date(h.at)}: atendimento de ${esc(h.from)} para ${esc(h.to)}</p>`
          : `<p>${date(h.at)}: ${esc(h.from)} para ${esc(h.to)}${h.byAttendant ? `, atendendo: ${esc(h.byAttendant)}` : ''}</p>`).join('') : '<p>Sem movimentações.</p>'}
      </div>
    </aside>`;
  $('.close', drawer).focus();
}

// Com a gaveta aberta, a página de trás não recebe toque nem teclado.
let opener = '';
new MutationObserver(() => {
  const open = Boolean(drawer.firstElementChild);
  $('.shell').inert = open;
  if (!open && opener) {
    $(opener, view)?.focus({ preventScroll: true });
    opener = '';
  }
}).observe(drawer, { childList: true });

const closeDrawer = async () => {
  const back = opener;
  opener = '';
  drawer.innerHTML = '';
  await load(true);
  if (back) $(back, view)?.focus({ preventScroll: true });
};
const person = (id) => data.indicators.find((i) => i.id === id);

const actions = {
  'apply-period': () => render(),
  sheet: (id) => go('indicadores', id),
  back: () => go('indicadores'),
  board: (id) => { views.filter = String(id); go('kanban'); },
  'board-att': (id) => { views.attendant = String(id); views.filter = ''; go('kanban'); },
  mode: (_, el) => { people.mode = el.dataset.value; render(); },
  'filter-group': (_, el) => { people.filter = el.dataset.value; render(); },
  open: (id) => openCard(id),
  'attend-me': (id, el) => attend(id, Number(el.dataset.att)),
  'delete-user': (id) => deleteForm(data.team.find((m) => m.id === id) || person(id)),
  'team-password': (id) => passwordForm(data.team.find((m) => m.id === id)),
  close: () => closeDrawer(),
  dismiss: () => { notice = ''; render(); },
  copy: (_, el) => copy(el.dataset.value),
  'copy-link': (id) => copy(referralLink(person(id).code)),
  approve: (id) => {
    const p = person(id);
    return act(async () => {
      await api(`/api/crm/indicators/${id}/status`, { status: 'aprovado' });
      showSecret(`Cadastro de ${p.name} aprovado. Link de indicação:`, referralLink(p.code), p.phone, approvedMessage(p));
    });
  },
  refuse: (id) => act(() => api(`/api/crm/indicators/${id}/status`, { status: 'recusado' }), 'Cadastro recusado.'),
  disable: (id) => act(() => api(`/api/crm/indicators/${id}/status`, { status: 'inativo' }), 'Acesso desativado.'),
  redeem: (id) => act(() => api(`/api/crm/indicators/${id}/redeem`, {}), 'Baixa registrada.'),
  password: (id) => {
    const p = person(id);
    return act(async () => {
      const { password } = await api(`/api/crm/indicators/${id}/password`, {});
      showSecret(`Senha provisória de ${p.name}`, password, p.phone, `Sua nova senha provisória do programa de indicação CoMVida: ${password}`);
    });
  },
  'confirm-delete': async (id) => {
    try {
      await api(`/api/crm/users/${id}/delete`, {});
      drawer.innerHTML = '';
      if (people.selected === id) go('indicadores');
      toast('Conta apagada.');
    } catch (error) {
      toast(error.message);
    }
    await load(true);
  },
  'team-status': (id, el) => act(() => api(`/api/crm/team/${id}/status`, { status: el.dataset.status })),
  'save-notes': (id) => act(() => api(`/api/crm/referrals/${id}/notes`, { notes: $('#notes').value }), 'Anotação salva.'),
  'add-stage': () => stageForm(),
  'edit-stage': (id) => stageForm(stageOf(id)),
  'stage-left': (id) => act(() => api(`/api/crm/stages/${id}`, { move: -1 })).then(() => { drawer.innerHTML = ''; }),
  'stage-right': (id) => act(() => api(`/api/crm/stages/${id}`, { move: 1 })).then(() => { drawer.innerHTML = ''; }),
  'stage-remove': (id) => act(() => api(`/api/crm/stages/${id}`, { remove: true })).then(() => { drawer.innerHTML = ''; }),
};

function stageForm(stage) {
  drawer.innerHTML = `
    <div class="scrim" data-action="close"></div>
    <aside class="drawer glass" role="dialog" aria-modal="true" aria-label="Coluna do Kanban">
      <button class="btn ghost small close" data-action="close" aria-label="Fechar">${icon('x')}</button>
      <h2>${stage ? 'Editar coluna' : 'Nova coluna'}</h2>
      <form id="stage" style="margin-top:18px">
        <label class="field">Nome da coluna<input name="name" maxlength="40" required value="${esc(stage?.name || '')}"></label>
        <p class="msg" role="alert"></p>
        <button class="btn" type="submit">${stage ? 'Salvar nome' : 'Criar coluna'}</button>
      </form>
      ${stage ? `
        <div class="inline" style="margin-top:18px">
          <button class="btn ghost small" data-action="stage-left" data-id="${stage.id}">${icon('chevron-left')} Mover</button>
          <button class="btn ghost small" data-action="stage-right" data-id="${stage.id}">Mover ${icon('chevron-right')}</button>
          <button class="btn ghost small" data-action="stage-remove" data-id="${stage.id}">${icon('trash-2')} Apagar</button>
        </div>` : '<p class="empty" style="margin-top:16px">A coluna entra antes de "Aguardando pagamento".</p>'}
    </aside>`;
  onSubmit($('#stage'), async (values) => {
    await api(stage ? `/api/crm/stages/${stage.id}` : '/api/crm/stages', values);
    closeDrawer();
  });
  $('#stage input').focus();
}

function passwordForm(member) {
  drawer.innerHTML = `
    <div class="scrim" data-action="close"></div>
    <aside class="drawer glass" role="dialog" aria-modal="true" aria-label="Senha de ${esc(member.name)}">
      <button class="btn ghost small close" data-action="close" aria-label="Fechar">${icon('x')}</button>
      <h2>Senha de ${esc(member.name)}</h2>
      <form id="member-password" style="margin-top:18px">
        <label class="field">Nova senha<input type="password" name="password" autocomplete="new-password" minlength="8" placeholder="Mínimo 8 caracteres. Em branco, o sistema sorteia uma."></label>
        <p class="empty">A pessoa será desconectada e entra com a nova senha. Depois ela pode trocar em Ajustes.</p>
        <p class="msg" role="alert"></p>
        <button class="btn" type="submit">Salvar senha</button>
      </form>
    </aside>`;
  onSubmit($('#member-password'), async (values) => {
    const { password } = await api(`/api/crm/team/${member.id}/password`, values);
    const secret = password || values.password;
    await closeDrawer();
    showSecret(`Nova senha de ${member.name}`, secret, '', '');
    render();
  });
  $('#member-password input').focus();
}

function deleteForm(who) {
  const isTeam = who.role === 'equipe';
  drawer.innerHTML = `
    <div class="scrim" data-action="close"></div>
    <aside class="drawer glass" role="dialog" aria-modal="true" aria-label="Apagar ${esc(who.name)}">
      <button class="btn ghost small close" data-action="close" aria-label="Fechar">${icon('x')}</button>
      <h2>Apagar ${esc(who.name)}?</h2>
      <p class="empty" style="margin-top:14px">${isTeam
        ? 'A conta some e a pessoa perde o acesso. Os cartões que ela atendia ficam sem atendente.'
        : 'A conta, as indicações feitas por ela, o histórico e as baixas de desconto são apagados.'} Não dá para desfazer.</p>
      <p class="msg" role="alert"></p>
      <button class="btn block" data-action="confirm-delete" data-id="${who.id}">Apagar de vez</button>
      <button class="btn ghost block" style="margin-top:10px" data-action="close">Cancelar</button>
    </aside>`;
}

function bindForms() {
  const settings = $('#settings');
  if (settings) {
    onSubmit(settings, async (values) => {
      const tiers = Object.keys(values)
        .filter((k) => k.startsWith('closed'))
        .map((k) => ({ closed: values[k], percent: values[k.replace('closed', 'percent')] }))
        .filter((t) => t.closed || t.percent);
      await api('/api/crm/settings', { benefit: values.benefit, showPrizes: values.showPrizes, tiers });
      toast('Prêmio salvo.');
      await load(true);
    });
    onSubmit($('#team'), async (values) => {
      const { password } = await api('/api/crm/team', values);
      const secret = password || values.password;
      showSecret(`Acesso criado para ${values.name}`, secret, values.phone,
        `Seu acesso à equipe CoMVida: ${location.origin}/equipe/entrar, e-mail ${values.email}, senha ${secret}`);
      await load(true);
    });
  }
  onSubmit($('#password'), async (values) => {
    await api('/api/account/password', values);
    $('#password').reset();
    toast('Senha trocada.');
  });
}

document.addEventListener('click', (event) => {
  const nav = event.target.closest('[data-tab]');
  if (nav) return go(nav.dataset.tab);
  const el = event.target.closest('[data-action]');
  if (!el) return;
  if (['open', 'add-stage', 'edit-stage'].includes(el.dataset.action)) {
    opener = `[data-action="${el.dataset.action}"]${el.dataset.id ? `[data-id="${Number(el.dataset.id)}"]` : ''}`;
  }
  actions[el.dataset.action]?.(Number(el.dataset.id), el);
});
document.addEventListener('change', (event) => {
  if (event.target.id === 'preset') {
    const preset = event.target.value;
    people.period = preset === 'datas' ? { ...people.period, preset } : { preset, ...presetRange(preset) };
    event.target.blur();
    render();
  }
  if (event.target.id === 'attsel') { people.att = event.target.value; event.target.blur(); render(); }
  if (event.target.id === 'attfilter') { views.attendant = event.target.value; event.target.blur(); render(); }
  if (event.target.id === 'attend') attend(Number(event.target.dataset.card), Number(event.target.value));
  if (event.target.id === 'filter') { views.filter = event.target.value; event.target.blur(); render(); }
  if (event.target.dataset.move) { event.target.blur(); move(Number(event.target.dataset.move), event.target.value); }
});
document.addEventListener('input', (event) => {
  if (event.target.id === 'search') { people.query = event.target.value; applySearch(); }
  // Datas digitadas só entram na tela ao clicar em Filtrar, para não redesenhar no meio da digitação.
  if (['from', 'to'].includes(event.target.id)) {
    people.period = { ...people.period, preset: 'datas', [event.target.id]: event.target.value };
    $('#preset').value = 'datas';
  }
});
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && drawer.innerHTML) closeDrawer(); });

view.addEventListener('dragstart', (event) => {
  const card = event.target.closest('[data-card]');
  if (!card) return;
  dragging = Number(card.dataset.card);
  card.classList.add('drag');
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', card.dataset.card);
});
view.addEventListener('dragover', (event) => {
  const col = event.target.closest('[data-stage]');
  if (!col || !dragging) return;
  event.preventDefault();
  $$('.col.over').forEach((c) => c !== col && c.classList.remove('over'));
  col.classList.add('over');
});
view.addEventListener('drop', (event) => {
  const col = event.target.closest('[data-stage]');
  if (!col || !dragging) return;
  event.preventDefault();
  const id = dragging;
  dragging = null;
  const card = data.referrals.find((r) => r.id === id);
  if (card.stageId === Number(col.dataset.stage)) render();
  else move(id, col.dataset.stage);
});
view.addEventListener('dragend', () => {
  dragging = null;
  $$('.col.over, .ticket.drag').forEach((el) => el.classList.remove('over', 'drag'));
});

$('#logout').addEventListener('click', logout);
// No celular a barra lateral vira abas, então o botão Sair fica em Ajustes.
if (matchMedia('(max-width: 860px)').matches) {
  view.addEventListener('click', (event) => { if (event.target.closest('[data-logout]')) logout(); });
  new MutationObserver(() => {
    if (tab === 'ajustes' && !$('[data-logout]', view)) {
      $('.head', view)?.insertAdjacentHTML('beforeend', '<button class="btn ghost small" data-logout>Sair</button>');
    }
  }).observe(view, { childList: true });
}

await load(true);
setInterval(() => { if (!document.hidden) load(); }, 10000);
