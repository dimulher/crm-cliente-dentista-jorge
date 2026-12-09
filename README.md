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

## Falta antes de publicar
1. Confirmar com o CRO ou advogado se o desconto por indicação é permitido (art. 44 do Código de Ética Odontológica). Os percentuais podem ser escondidos ou trocados em Ajustes.
2. Autorização da clínica para o uso das fotos (equipe, paciente na foto do consultório) e do logo. Pedir fotos originais em alta.
3. Número do CRO e responsável técnico no rodapé.
4. Revisar Privacidade e Termos (rascunhos).
5. Banco Postgres em nuvem: hoje `server/db.js` usa PGlite (arquivo local). Trocar pelo Postgres do Supabase e hospedar o servidor.
6. Rodar com `DEMO=0` e criar a conta real da responsável (ainda não há tela para criar a primeira conta).
7. Atrás de proxy, ajustar o limite de tentativas para usar o IP real.
8. Recuperação de senha por e-mail precisa de serviço de envio.

Nada deste projeto usa a Plataforma NAB.
