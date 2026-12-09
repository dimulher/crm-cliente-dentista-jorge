import { $, $$, api, esc } from './common.js';

const label = (n) => (n === 1 ? '1 indicação' : `${n} indicações`);

const data = await api('/api/public').catch(() => null);
if (data) {
  $$('[data-benefit]').forEach((el) => { el.textContent = data.benefit; });
  if (data.tiers.length) {
    $('[data-tiers-box]').hidden = false;
    $('[data-tiers-short]').innerHTML = data.tiers
      .map((t) => `<li><span>${label(t.closed)}</span><b>${t.percent}%</b></li>`).join('');
    $('[data-ladder]').innerHTML = data.tiers
      .map((t) => `<li><b>${t.percent}%</b><span>com ${esc(label(t.closed))} que ${t.closed === 1 ? 'fechou' : 'fecharam'}</span></li>`).join('');
  }
}

// Quem abriu um link de indicação e voltou depois continua marcado neste aparelho.
const code = localStorage.getItem('indicacao');
if (code) {
  const who = await api(`/api/ref/${encodeURIComponent(code)}`).catch(() => null);
  if (who) {
    const actions = $('.hero .actions');
    actions.insertAdjacentHTML('afterbegin', `<a class="btn red" href="/i/${esc(code)}">${esc(who.name)} indicou você</a>`);
  } else {
    localStorage.removeItem('indicacao');
  }
}
