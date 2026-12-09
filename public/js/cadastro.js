import { $, api, onSubmit } from './common.js';

onSubmit($('#signup'), async (values) => {
  await api('/api/signup', values);
  location.href = '/painel';
});
