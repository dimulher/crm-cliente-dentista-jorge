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
      .map((t) => `<li class="reveal" style="--fill:${Math.min(100, t.percent)}%"><b data-count="${t.percent}" data-suffix="%">${t.percent}%</b><span>com ${esc(label(t.closed))} que ${t.closed === 1 ? 'fechou' : 'fecharam'}</span></li>`).join('');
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

// Animações de entrada. Sem JS ou com "reduzir movimento", tudo já aparece pronto.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const top = $('#top');
const onScroll = () => top.classList.toggle('scrolled', scrollY > 12);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

function countUp(el) {
  const end = Number(el.dataset.count);
  const suffix = el.dataset.suffix || '';
  if (calm || !Number.isFinite(end)) return;
  const start = performance.now();
  const run = (now) => {
    const t = Math.min(1, (now - start) / 1100);
    el.textContent = `${Math.round(end * (1 - (1 - t) ** 3))}${suffix}`;
    if (t < 1) requestAnimationFrame(run);
  };
  el.textContent = `0${suffix}`;
  requestAnimationFrame(run);
}

const seen = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const el = entry.target;
    el.classList.add('in');
    el.querySelectorAll('[data-count]').forEach(countUp);
    if (el.matches('[data-count]')) countUp(el);
    seen.unobserve(el);
  }
}, { threshold: 0.18, rootMargin: '0px 0px -6% 0px' });

$$('.reveal').forEach((el, i) => {
  el.style.setProperty('--delay', `${(i % 4) * 0.08}s`);
  seen.observe(el);
});
const ladder = $('[data-ladder]');
if (ladder) {
  new IntersectionObserver(([e], io) => { if (e.isIntersecting) { ladder.classList.add('in'); io.disconnect(); } }, { threshold: 0.3 }).observe(ladder);
}
