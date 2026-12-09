/** Regras puras do programa de indicação. */

export function phoneDigits(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.length >= 12 && digits.startsWith('55')) digits = digits.slice(2);
  // Celular escrito sem o nono dígito (DDD + 6 a 9 + 7 dígitos) vira a forma atual, para não contar a mesma pessoa duas vezes.
  if (digits.length === 10 && /^[6-9]/.test(digits.slice(2))) digits = `${digits.slice(0, 2)}9${digits.slice(2)}`;
  return digits;
}

export const validPhone = (value) => /^\d{10,11}$/.test(phoneDigits(value));
export const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || ''));

/** Nome de pessoa: sem e-mail nem telefone digitados no campo errado (o indicador vê o nome). */
export const validName = (value) => String(value || '').length >= 3 && !/[@\d]/.test(value);

export function shortName(name) {
  const parts = String(name).trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts.at(-1)[0].toUpperCase()}.` : parts[0];
}

/**
 * Desconto acumulado: só contam indicações em etapa "fechado".
 * `used` é o maior desconto que a equipe já deu baixa.
 */
export function reward(closed, tiers, redeemed = []) {
  const ordered = [...tiers].sort((a, b) => a.closed - b.closed);
  const percent = ordered.reduce((best, t) => (closed >= t.closed ? Math.max(best, t.percent) : best), 0);
  const next = ordered.find((t) => closed < t.closed) || null;
  const used = redeemed.reduce((max, r) => Math.max(max, r), 0);
  return {
    closed,
    percent,
    used,
    available: percent > used ? percent : 0,
    // Já deu baixa em um desconto que o total de fechamentos não sustenta mais.
    inconsistent: used > percent,
    next: next ? { closed: next.closed, percent: next.percent, missing: next.closed - closed } : null,
  };
}
