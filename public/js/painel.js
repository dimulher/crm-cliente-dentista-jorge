import { $, api, esc, icon, copy, date, logout, referralLink, whatsapp, toast } from './common.js';

const app = $('#app');
let last = '';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function waiting(data) {
  const refused = data.status === 'recusado';
  app.innerHTML = `
    <main class="auth"><div class="card glass">
      <img class="logo" width="556" height="384" src="/img/logo.png" alt="CoMVida Odontologia">
      <h1>${refused ? 'Cadastro não aprovado' : 'Cadastro em análise'}</h1>
      <p class="sub">${refused
        ? 'Fale com a equipe da clínica para entender o motivo.'
        : `${esc(data.name.split(' ')[0])}, a equipe vai conferir seus dados. Quando aprovar, seu link aparece aqui.`}</p>
      <button class="btn ghost block" data-logout>Sair</button>
    </div></main>`;
}

function rewardPanel({ reward, tiers, benefit }) {
  const top = Math.max(...tiers.map((t) => t.closed));
  const width = Math.min(100, (reward.closed / top) * 100);
  let line = reward.next
    ? `Falta${reward.next.missing > 1 ? 'm' : ''} ${plural(reward.next.missing, 'fechamento', 'fechamentos')} para chegar a ${reward.next.percent}%.`
    : 'Você chegou ao maior desconto.';
  if (reward.used && !reward.available) line = `Desconto de ${reward.used}% já utilizado. ${reward.next ? line : ''}`;
  return `
    <section class="panel glass">
      <h2>Seu desconto</h2>
      <div class="reward-big">${reward.percent}%</div>
      <p class="empty">na ${esc(benefit)}, com ${plural(reward.closed, 'indicação fechada', 'indicações fechadas')}</p>
      <div class="progress"><s style="width:${width}%"></s>
        ${tiers.map((t) => `<span style="left:${(t.closed / top) * 100}%">${t.closed} = ${t.percent}%</span>`).join('')}
      </div>
      <p>${esc(line)}</p>
    </section>`;
}

function render(data) {
  const link = referralLink(data.code);
  const message = `Oi! Eu faço meu atendimento na CoMVida e lembrei de você. Se quiser conhecer, deixe seu contato aqui: ${link}`;
  const byStage = (id) => data.referrals.filter((r) => r.stageId === id);
  const kind = (k) => data.referrals.filter((r) => data.stages.find((s) => s.id === r.stageId)?.kind === k).length;
  const lastClosed = data.referrals.find((r) => data.stages.find((s) => s.id === r.stageId)?.kind === 'fechado');

  app.innerHTML = `
    <div class="shell" style="grid-template-columns:minmax(0,1fr);max-width:1240px;padding-bottom:32px">
      <main class="main">
        <div class="head">
          <h1>Olá, ${esc(data.name.split(' ')[0])}</h1>
          <button class="btn ghost small" data-logout>${icon('log-out')} Sair</button>
          <p>${lastClosed && data.reward.available
            ? `${esc(lastClosed.name)} fechou. Você tem ${data.reward.available}% de desconto na ${esc(data.benefit)}.`
            : 'Aqui você acompanha cada indicação. A movimentação é feita pela equipe da clínica.'}</p>
        </div>
        <div class="two">
          <section class="panel glass">
            <h2>Seu link de indicação</h2>
            <div class="linkbox">
              <input readonly value="${esc(link)}" aria-label="Seu link de indicação">
              <button class="btn" data-copy="${esc(link)}">${icon('copy')} Copiar</button>
              <a class="btn ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(message)}">${icon('send')} Enviar no WhatsApp</a>
            </div>
          </section>
          ${rewardPanel(data)}
        </div>
        <div class="stats">
          <div class="stat glass"><b>${data.referrals.length}</b><span>Indicados</span></div>
          <div class="stat glass"><b>${kind('inicio') + kind('andamento')}</b><span>Em atendimento</span></div>
          <div class="stat glass"><b>${kind('pagamento')}</b><span>Aguardando pagamento</span></div>
          <div class="stat glass win"><b>${kind('fechado')}</b><span>Fecharam</span></div>
          <div class="stat glass alert"><b>${kind('perdido')}</b><span>Não fecharam</span></div>
        </div>
        <div class="head"><p>${icon('eye')} Quadro somente para visualização</p></div>
        <div class="board stacked">
          ${data.stages.map((stage) => `
            <section class="col glass" data-kind="${stage.kind}">
              <header><span class="dot"></span>${esc(stage.name)}<span class="n">${byStage(stage.id).length}</span></header>
              ${byStage(stage.id).map((r) => `
                <article class="ticket"><h3>${esc(r.name)}</h3><p>Atualizado em ${date(r.updatedAt)}</p></article>`).join('')}
            </section>`).join('')}
        </div>
      </main>
    </div>`;
}

async function load() {
  try {
    const data = await api('/api/painel');
    const snapshot = JSON.stringify(data);
    if (snapshot === last) return;
    const first = !last;
    last = snapshot;
    const scroll = $('.board')?.scrollLeft;
    if (data.status === 'aprovado') render(data);
    else waiting(data);
    if (scroll) $('.board').scrollLeft = scroll;
    if (!first) toast('Seu painel foi atualizado.');
  } catch (error) {
    if (error.status === 401) location.href = '/entrar';
    else if (error.status === 403) location.href = '/equipe';
    else toast(error.message);
  }
}

app.addEventListener('click', (event) => {
  const copyButton = event.target.closest('[data-copy]');
  if (copyButton) copy(copyButton.dataset.copy);
  if (event.target.closest('[data-logout]')) logout();
});

await load();
setInterval(() => { if (!document.hidden) load(); }, 10000);
