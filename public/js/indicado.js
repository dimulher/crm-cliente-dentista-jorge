import { $, api, onSubmit } from './common.js';

const code = location.pathname.split('/').pop();
const title = $('[data-title]');
const sub = $('[data-sub]');

try {
  const { name } = await api(`/api/ref/${code}`);
  localStorage.setItem('indicacao', code);
  title.textContent = `${name} indicou você`;
  sub.textContent = 'Deixe seu contato que a equipe da CoMVida fala com você.';
  $('#lead').hidden = false;
} catch (error) {
  title.textContent = 'Link indisponível';
  sub.textContent = error.message;
}

onSubmit($('#lead'), async (values) => {
  await api(`/api/ref/${code}`, values);
  localStorage.removeItem('indicacao');
  $('#lead').hidden = true;
  title.textContent = 'Recebemos seu contato';
  sub.textContent = 'A equipe da CoMVida vai falar com você pelo telefone informado.';
});
