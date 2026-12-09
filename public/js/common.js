import { icons } from './icons.js';

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const icon = (name) => icons[name] || '';

const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => MAP[c]);

export async function api(path, body) {
  const response = await fetch(path, body === undefined
    ? {}
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Não foi possível concluir. Tente de novo.');
    error.status = response.status;
    throw error;
  }
  return data;
}

let toastTimer;
export function toast(message) {
  let box = $('.toast');
  if (!box) {
    box = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'toast' }));
    box.setAttribute('role', 'status');
  }
  box.textContent = message;
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), 3200);
}

/** Envia o formulário como JSON e mostra o erro dentro dele. */
export function onSubmit(form, handler) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('button[type="submit"]', form);
    const message = $('.msg', form);
    if (message) message.textContent = '';
    button.disabled = true;
    const values = Object.fromEntries(new FormData(form));
    $$('input[type="checkbox"]', form).forEach((box) => { values[box.name] = box.checked; });
    try {
      await handler(values);
    } catch (error) {
      if (message) message.textContent = error.message;
      else toast(error.message);
    } finally {
      button.disabled = false;
    }
  });
}

/** Fuso da clínica: o dia de uma indicação é o mesmo em qualquer aparelho. */
export const CLINIC_ZONE = 'America/Sao_Paulo';
export const date = (value) => new Date(value).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', timeZone: CLINIC_ZONE });

export function whatsapp(phone, message) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits && !(digits.length >= 12 && digits.startsWith('55'))) digits = `55${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export const referralLink = (code) => `${location.origin}/i/${code}`;

export async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    toast('Copiado.');
  } catch {
    toast('Selecione o texto e copie manualmente.');
  }
}

export async function logout() {
  await api('/api/logout', {});
  location.href = location.pathname.startsWith('/equipe') ? '/equipe/entrar' : '/entrar';
}

export function paintIcons(root = document) {
  $$('[data-icon]', root).forEach((el) => {
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
    el.removeAttribute('data-icon');
  });
}

// Olhinho nos campos de senha: mostra ou esconde o que está sendo digitado.
function addEyes(root = document) {
  for (const input of root.querySelectorAll('input[type="password"]:not([data-eye]), input[data-eye="1"]:not([data-eye-ready])')) {
    if (input.dataset.eyeReady) continue;
    input.dataset.eye = '1';
    input.dataset.eyeReady = '1';
    const wrap = document.createElement('span');
    wrap.className = 'eye-wrap';
    input.replaceWith(wrap);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'eye';
    button.setAttribute('aria-label', 'Mostrar senha');
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = icon('eye');
    button.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.innerHTML = icon(show ? 'eye-off' : 'eye');
      button.setAttribute('aria-label', show ? 'Esconder senha' : 'Mostrar senha');
      button.setAttribute('aria-pressed', String(show));
    });
    wrap.append(input, button);
  }
}
if (typeof document !== 'undefined') {
  addEyes();
  new MutationObserver(() => addEyes()).observe(document.documentElement, { childList: true, subtree: true });
}
