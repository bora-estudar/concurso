# Concurso BCB

Questões para o concurso de Auditor do Banco Central (FGV, prova em 11/04/2027), feito para o celular. Você toca na alternativa, vê na hora se acertou e segue para a próxima.

## Como usar

1. Abra https://bora-estudar.github.io/concurso/ no celular ou no computador (Linux ou Windows). Não precisa instalar nada.
2. No celular, use "Adicionar à tela inicial" e, daí em diante, abra sempre pelo ícone. Faça isso antes de colar a chave: no iPhone, o ícone não aproveita o que foi colado no Safari.
3. Na primeira vez, cole sua chave de acesso. O link "Como conseguir a minha chave", na própria tela, mostra o passo a passo.

**Recomendadas** mostra primeiro as revisões que venceram e depois as questões novas mais próximas do seu nível. **Que errei** repete as que você errou por último.

- **Repetição espaçada:** acertou, a questão volta em 5 dias, depois 13, 33…; errou, volta em 2. A revisão aparece desde o começo do dia em que vence.
- **Pontuação (Elo):** cada pessoa tem uma por matéria e cada questão tem a sua. Todos começam em 1000. Só a primeira resposta a cada questão muda a pontuação.

**Zerar minhas respostas**, no fim da aba Contribuir, apaga só as suas e faz você recomeçar do zero em todos os seus aparelhos. O que você responder depois de tocar nele fica. O histórico do repositório privado continua guardando as antigas. A pontuação dos outros pode mudar um pouco, porque a das questões é recalculada.

A aba **Grupo** compara os participantes. **Todos veem os números de todos.**

- **Ranking geral:** média das pontuações nas matérias que caem para todos os perfis, com o peso das questões de cada uma no edital; matéria não estudada conta 1000. As matérias específicas ficam fora porque cada perfil tem as suas.
- **Por matéria**, agrupadas por perfil: a pontuação de cada um na matéria e, ao tocar nela, os acertos por assunto (o principal de cada questão), com as revisões.
- **Empates e ausentes:** pontuações iguais, arredondadas, dividem a posição. Quem nunca respondeu nada não aparece para os outros. Quem só respondeu matérias específicas fica no fim do ranking geral, sem posição. No ranking de uma matéria entra só quem já respondeu questões dela.
- **Questões respondidas:** respostas por semana (de segunda a domingo) e por mês, com as revisões. Não entram na pontuação.

Para abrir a página é preciso internet. Se a conexão cair com ela já aberta, dá para continuar: as respostas ficam no aparelho e são enviadas quando a conexão volta.

## Como contribuir

Na aba **Contribuir** você inclui uma questão, corrige uma existente ou importa uma planilha CSV ([modelo](docs/modelo.csv)). Só são obrigatórios a disciplina, o enunciado, as alternativas e o gabarito. As disciplinas têm os nomes dos quadros do edital. Como "Finanças" existe em dois perfis, na planilha escreva `financas-sup` (Supervisão do Sistema Financeiro Nacional) ou `financas-eco` (Política Econômica).

- Marque "gabarito oficial" só se conferiu no gabarito definitivo da banca.
- Formatação aceita no texto: `<b>`, `<i>`, `<u>`, `<sub>`, `<sup>`, `<code>` e `<pre>`.
- O botão **Ver como fica** mostra a questão pronta e avisa se uma fórmula tem erro ou se falta uma figura.
- Não copie comentários de professores nem questões inéditas de sites pagos.

### Fórmula, tabela e figura

Valem no texto de apoio, no enunciado, nas alternativas e na explicação. Dentro de `<pre>` e `<code>`, tudo é código: a linha que não cabe na tela continua na de baixo, com a marca ↪. Fora deles, `\(` e `\[` começam fórmula: expressão regular e caminho de arquivo com esses sinais vão em `<code>`.

**Fórmula**, em LaTeX: `\(\bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i\)` no meio da frase; `\[ … \]` numa linha só dela. O cifrão não marca fórmula, por causa de R$. Não valem comandos que definem macros (`\def`, `\newcommand`…), links nem imagens; cada fórmula vai até 1000 caracteres, e as da questão somam até 6000.

**Tabela**, uma fileira por linha e colunas separadas por `|`. A linha `---` diz que a primeira é o cabeçalho. Para escrever um `|` comum, use `\|`.

    <tabela>
    Modelo | \(R^2\)
    ---
    Linear | 0,82
    Árvore | 0,79
    </tabela>

**Figura**, no ponto em que ela aparece, com a descrição para quem não a vê (sem dar a resposta):

    [[figura:exemplo-2026-12|Histograma com sete barras; a do meio é a mais alta.]]

O arquivo fica em `figuras/exemplo-2026-12.webp`, no repositório privado, e nunca neste. Por enquanto, só entra pelo Git: envie primeiro a figura e depois a questão. O nome só tem letras minúsculas sem acento, algarismos e hífens. O teto é de 100 KB e 4000 pixels de lado; mire em 30 KB. O que é só texto, tabela, código ou fórmula não vira figura. Para comprimir (pacote `webp`):

    cwebp -lossless -z 9 figura.png -o exemplo-2026-12.webp

Se passar de 30 KB, acrescente `-resize 1000 0` (largura) ou, em fotos, troque `-lossless -z 9` por `-q 75`, e confira se continua legível. Tocar na figura a amplia; dentro de uma alternativa, o toque responde e quem amplia é o botão no canto.

## Abrir no próprio computador

Só para manutenção. Precisa de Python 3.9 ou mais novo:

    python3 ferramentas/local.py      (Linux)
    py ferramentas\local.py           (Windows)

Abra http://localhost:8700. Só este computador tem acesso.
