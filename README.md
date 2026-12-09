# Indicação CoMVida

Site, login, painel do indicador e CRM com Kanban para o programa de indicação. Sem automação externa.

## Rodar no computador
Dê dois cliques em `iniciar.bat` (ou `npm install` e `npm start`) e abra http://localhost:4310

Acessos fictícios para teste: `data/acessos-de-teste.txt` (criado na primeira execução).
Para zerar os dados de teste, feche o servidor e apague a pasta `data`.

Testes: `node --test test/fluxo.test.js`

## Telas
| Endereço | Quem |
|---|---|
| `/` | Site público |
| `/cadastro` | Quem quer indicar |
| `/entrar` | Login (Indicador ou Equipe da clínica) |
| `/painel` | Indicador, somente leitura |
| `/equipe` | Responsável e equipe |
| `/i/codigo` | Pessoa indicada |

## Banco e hospedagem
- Local: sem `.env`, usa um banco de teste no computador (`data/`). Com `DATABASE_URL` no `.env`, usa o Supabase. `BANCO_LOCAL=1` força o banco de teste.
- Supabase: `npm run migrar` cria/atualiza as tabelas (arquivos em `server/migracoes`, podem rodar de novo).
- Conta da responsável: `npm run criar-dono -- "Nome" email "(21) 99999-9999"`.
- Vercel: as páginas saem de `public/` e a API de `api/[...slug].js`. Variáveis na Vercel: `DATABASE_URL` (secreta). O limite de tentativas de login fica no banco.

## Falta antes de publicar
1. Confirmar com o CRO ou advogado se o desconto por indicação é permitido (art. 44 do Código de Ética Odontológica). Os percentuais podem ser escondidos ou trocados em Ajustes.
2. Autorização da clínica para o uso das fotos (equipe, paciente na foto do consultório) e do logo. Pedir fotos originais em alta.
3. Número do CRO e responsável técnico no rodapé.
4. Revisar Privacidade e Termos (rascunhos).
5. Criar a conta real da responsável (`npm run criar-dono`) e os nomes de quem atende em Ajustes.
6. Recuperação de senha por e-mail precisa de serviço de envio.
7. Backup do banco (plano pago do Supabase ou exportação semanal) e regra para apagar dados de quem pedir.

Nada deste projeto usa a Plataforma NAB.
