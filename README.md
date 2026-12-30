# Concurso BCB

Questões para o concurso de Auditor do Banco Central (FGV, prova em 11/04/2027), feito para o celular. Você toca na alternativa, vê na hora se acertou e segue para a próxima.

## Como usar

1. Abra o endereço do site no celular ou no computador (Linux ou Windows). Não precisa instalar nada.
2. Na primeira vez, cole sua chave de acesso. O passo a passo está em [SEGURANCA.md](SEGURANCA.md#entrada-de-cada-pessoa).
3. No celular, use "Adicionar à tela inicial" e abra sempre pelo ícone.

**Recomendadas** mostra primeiro as revisões que venceram e depois as questões novas mais próximas do seu nível. **Que errei** repete as que você errou por último.

- **Repetição espaçada:** acertou, a questão volta em 5 dias, depois 13, 33…; errou, volta em 2.
- **Elo:** cada pessoa tem uma nota por disciplina e cada questão tem a sua. Todos começam em 1000. Só a primeira resposta a cada questão muda a nota.
- O grupo vê as respostas e o Elo uns dos outros.

Sem internet, as respostas ficam no aparelho e são enviadas quando a conexão volta.

## Como contribuir

Na aba **Contribuir** você inclui uma questão, corrige uma existente ou importa uma planilha CSV ([modelo](docs/modelo.csv)). Só são obrigatórios a disciplina, o enunciado, as alternativas e o gabarito.

- Marque "gabarito oficial" só se conferiu no gabarito definitivo da banca.
- Formatação aceita no texto: `<b>`, `<i>`, `<u>`, `<sub>`, `<sup>`, `<code>` e `<pre>`.
- Imagens ainda não são aceitas.
- Não copie comentários de professores nem questões inéditas de sites pagos.

## Abrir no próprio computador

Só para manutenção. Precisa de Python 3.9 ou mais novo:

    python3 ferramentas/local.py      (Linux)
    py ferramentas\local.py           (Windows)

Abra http://localhost:8700. Só este computador tem acesso.
