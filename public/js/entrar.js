import { $, $$, api, onSubmit } from './common.js';

let area = new URLSearchParams(location.search).get('area') === 'equipe' ? 'equipe' : 'indicador';

function select(next) {
  area = next;
  $$('[data-area]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.area === area)));
  $$('[data-foot]').forEach((p) => { p.hidden = p.dataset.foot !== area; });
  $('[data-sub]').textContent = area === 'equipe' ? 'Gestão das indicações da clínica.' : 'Acompanhe suas indicações.';
  $('.msg').textContent = '';
}
$$('[data-area]').forEach((b) => b.addEventListener('click', () => select(b.dataset.area)));
select(area);

onSubmit($('#login'), async (values) => {
  const { redirect } = await api('/api/login', { ...values, area });
  location.href = redirect;
});
