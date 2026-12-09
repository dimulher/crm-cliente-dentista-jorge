/** Dados fictícios para teste local. As senhas são sorteadas e gravadas em data/acessos-de-teste.txt. */
import { writeFile } from 'node:fs/promises';
import { hashPassword, randomText, referralCode } from './security.js';
import { phoneDigits } from './rules.js';

export async function seedDemo(db, outFile) {
  const { rows } = await db.query('select count(*)::int as n from users');
  if (rows[0].n > 0) return false;

  const lines = ['ACESSOS DE TESTE (dados fictícios, só neste computador)', ''];
  async function user(role, name, email, phone, status) {
    const password = randomText(10);
    const result = await db.query(
      `insert into users (role, name, phone, phone_digits, email, pass_hash, status, code)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
      [role, name, phone, phoneDigits(phone), email, hashPassword(password), status,
        role === 'indicador' ? referralCode(name) : null],
    );
    const area = role === 'indicador' ? 'Indicador' : 'Equipe da clínica';
    lines.push(`${area} (${role}, ${status})\n  e-mail: ${email}\n  senha:  ${password}\n`);
    return result.rows[0].id;
  }

  await user('dono', 'Michelly Velasco', 'dona@teste.local', '(21) 90000-0001', 'aprovado');
  await user('equipe', 'Atendimento Teste', 'equipe@teste.local', '(21) 90000-0002', 'aprovado');
  const ana = await user('indicador', 'Ana Beatriz Teste', 'ana@teste.local', '(21) 90000-0003', 'aprovado');
  const caio = await user('indicador', 'Caio Teste', 'caio@teste.local', '(21) 90000-0004', 'aprovado');
  await user('indicador', 'Joana Pendente Teste', 'joana@teste.local', '(21) 90000-0005', 'pendente');

  const stages = (await db.query('select id, name from stages order by position')).rows;
  const id = (name) => stages.find((s) => s.name === name).id;
  const people = [
    [ana, 'Marina Costa', 'Fechou'],
    [ana, 'Rafael Lima', 'Fechou'],
    [ana, 'Patrícia Nunes', 'Aguardando pagamento'],
    [ana, 'Bruno Alves', 'Em conversa'],
    [ana, 'Carla Dias', 'Novo'],
    [caio, 'Diego Rocha', 'Em análise'],
    [caio, 'Elisa Prado', 'Não fechou'],
    [caio, 'Fábio Moura', 'Novo'],
  ];
  for (const [i, [owner, name, stage]] of people.entries()) {
    const phone = `(21) 91111-00${String(i).padStart(2, '0')}`;
    await db.query(
      'insert into referrals (indicator_id, name, phone, phone_digits, stage_id) values ($1,$2,$3,$4,$5)',
      [owner, name, phone, phoneDigits(phone), id(stage)],
    );
  }
  if (outFile) await writeFile(outFile, lines.join('\n'), 'utf8');
  return true;
}
