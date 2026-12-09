import { $, api, onSubmit } from './common.js';

// Cada tela de entrada vale para um só tipo de conta (definido na página).
const area = document.body.dataset.area === 'equipe' ? 'equipe' : 'indicador';

onSubmit($('#login'), async (values) => {
  const { redirect } = await api('/api/login', { ...values, area });
  location.href = redirect;
});
