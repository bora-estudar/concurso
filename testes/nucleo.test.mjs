import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as N from '../docs/nucleo.js';

const edital = JSON.parse(readFileSync(new URL('../docs/edital.json', import.meta.url)));
const DIA = 864e5, T0 = Date.parse('2027-01-01T12:00:00Z');
const em = (dias) => new Date(T0 + dias * DIA).toISOString();
const questao = (n, extra = {}) => ({ id: String(n).padStart(10, '0'), assuntos: ['etica.2'], enunciado: 'Pergunta ' + n, alternativas: { A: 'sim', B: 'não' }, gabarito: 'A', ...extra });
const mapa = (...qs) => new Map(qs.map((q) => [q.id, q]));
const q1 = questao(1), q2 = questao(2);
const r = (q, letra, dias, u = 'ana') => ({ u, q: q.id, r: letra, em: em(dias) });
const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test('Elo: fórmula do sistema anterior, base 1000 e K 32', () => {
  const e = N.calcular(mapa(q1, q2), [r(q1, 'A', 0), r(q2, 'B', 0, 'bia'), r(q1, 'B', 1, 'bia')]);
  perto(N.eloPessoa(e, 'ana', 'etica'), 1016);
  const bia1 = 984, q1antes = 984; // bia errou q2; q1 caiu quando ana acertou
  perto(N.eloPessoa(e, 'bia', 'etica'), bia1 - 32 * N.esperado(bia1, q1antes));
  perto(N.eloQuestao(e, q1.id), q1antes + 16);
});

test('Elo: só a primeira resposta conta, e a ordem de chegada não importa', () => {
  const rs = [r(q1, 'B', 0), r(q1, 'A', 5), r(q2, 'A', 1), r(q2, 'A', 2, 'bia')];
  const a = N.calcular(mapa(q1, q2), rs), b = N.calcular(mapa(q1, q2), [...rs].reverse());
  assert.deepEqual(a, b);
  perto(N.eloQuestao(a, q1.id), 1016);
  assert.equal(a.pessoas.get('ana|etica').respostas, 3);
});

test('revisão: prazos do sistema anterior', () => {
  const e = N.novoEstado(), qs = mapa(q1);
  let m = N.aplicar(e, qs, r(q1, 'A', 0));
  perto((m.vence - T0) / DIA, 5); // 2 × 2,5
  m = N.aplicar(e, qs, r(q1, 'A', 5));
  perto((m.vence - T0) / DIA, 5 + 5 * 2.55);
  m = N.aplicar(e, qs, r(q1, 'B', 20));
  perto((m.vence - T0) / DIA, 22);
  perto(N.revisaoDe(e, 'ana', q1.id).facilidade, 2.5);
});

test('revisão: acertar antes do prazo não o estica', () => {
  const e = N.novoEstado(), qs = mapa(q1);
  const a = N.aplicar(e, qs, r(q1, 'A', 0)), b = N.aplicar(e, qs, r(q1, 'A', 1));
  assert.equal(a.vence, b.vence);
});

test('revisão: vence no dia, não na hora, pelo fuso gravado na resposta', () => {
  const qs = mapa(q1), resp = (em) => ({ u: 'ana', q: q1.id, r: 'A', em });
  const depois = (em) => { const e = N.novoEstado(); N.aplicar(e, qs, resp('2027-01-01T20:00:00.000-03:00')); return N.aplicar(e, qs, resp(em)).vence; };
  const prazo = Date.parse('2027-01-06T20:00:00-03:00');
  assert.equal(depois('2027-01-05T23:59:00.000-03:00'), prazo); // véspera: não estica
  assert.ok(depois('2027-01-06T00:01:00.000-03:00') > prazo); // começo do dia: já conta
  // O mesmo instante, gravado num aparelho em outro fuso, ainda é véspera.
  assert.equal(depois('2027-01-05T22:01:00.000-05:00'), prazo);
  const rev = { vence: prazo };
  assert.equal(N.venceu(rev, Date.parse('2027-01-05T23:59:00-03:00'), -180), false);
  assert.equal(N.venceu(rev, Date.parse('2027-01-06T00:00:00-03:00'), -180), true);
  assert.equal(N.diasAte(prazo, Date.parse('2027-01-05T23:59:00-03:00'), -180), 1);
});

test('recálculo dá o mesmo resultado em qualquer fuso', () => {
  const rs = [['A', '2027-01-01T20:00:00.000-03:00'], ['A', '2027-01-06T00:30:00.000-03:00'], ['B', '2027-01-20T01:00:00.000Z'], ['A', '2027-01-21T23:30:00.000-05:00']]
    .map(([l, em]) => ({ u: 'ana', q: q1.id, r: l, em }));
  const antes = process.env.TZ;
  const res = ['America/Sao_Paulo', 'Asia/Tokyo', 'UTC'].map((tz) => { process.env.TZ = tz; return N.calcular(mapa(q1), [...rs].reverse()); });
  if (antes === undefined) delete process.env.TZ; else process.env.TZ = antes;
  assert.deepEqual(res[0], res[1]);
  assert.deepEqual(res[0], res[2]);
});

test('carimbo guarda o fuso e o mesmo instante; data sem fuso não vale', () => {
  for (const f of [-180, 0, 330, -210]) assert.deepEqual(N.instante(N.carimbo(T0, f)), { t: T0, fuso: f });
  assert.equal(N.carimbo(T0, -180), '2027-01-01T09:00:00.000-03:00');
  for (const ruim of ['ontem', '2027-01-01', '2027-01-01T10:00:00', '2027-99-01T10:00:00Z', 5, null]) assert.equal(N.instante(ruim), null);
});

test('leitura: o Grupo vence em minutos, as outras abas em horas', () => {
  const min = 6e4;
  assert.deepEqual([2, 4, 179, 181].map((m) => N.desatualizada(T0, 'grupo', T0 + m * min)), [false, true, true, true]);
  for (const aba of ['estudar', 'contribuir']) assert.deepEqual([4, 179, 181].map((m) => N.desatualizada(T0, aba, T0 + m * min)), [false, false, true]);
});

test('reler não perde a resposta que ainda está no aparelho nem conta duas vezes a já enviada', () => {
  const enviada = r(q1, 'A', 0), pendente = r(q2, 'B', 1), deOutro = r(q1, 'A', 0, 'bia'), naMemoria = r(q1, 'A', 2);
  assert.deepEqual(N.unir([{ ...enviada }, deOutro], [pendente], [enviada, { ...pendente }, naMemoria]), [enviada, deOutro, pendente, naMemoria]);
});

test('ranking por matéria: do maior ao menor, empate divide a posição, quem não respondeu fica no fim', () => {
  const e = N.novoEstado();
  for (const [u, elo] of [['duda', 990], ['caio', 1010.4], ['bia', 1009.6]]) e.pessoas.set(u + '|etica', { elo, respostas: 1, certas: 1 });
  assert.deepEqual(N.rankingDisciplina(e, 'etica', ['ana', 'bia', 'caio', 'duda']),
    [{ u: 'bia', pontos: 1010, posicao: 1 }, { u: 'caio', pontos: 1010, posicao: 1 }, { u: 'duda', pontos: 990, posicao: 3 }, { u: 'ana', pontos: null, posicao: null }]);
});

test('ranking geral: só matérias de todos os perfis, com o peso do edital', () => {
  assert.deepEqual(N.comuns(edital).map((d) => [d.id, d.questoes]), [['portugues', 10], ['ingles', 8], ['rlm', 6], ['etica', 6]]);
  const pt = questao(3, { assuntos: ['portugues.1'] }), mac = questao(4, { assuntos: ['macro.1'] });
  // ana acerta português; bia acerta ética, que pesa menos; caio só estuda a matéria específica; duda não responde.
  const e = N.calcular(mapa(q1, pt, mac), [r(pt, 'A', 0), r(pt, 'A', 6), r(q1, 'A', 0, 'bia'), r(mac, 'A', 0, 'bia'), r(mac, 'A', 0, 'caio')]);
  const res = N.rankingGeral(e, edital, ['ana', 'bia', 'caio', 'duda']);
  assert.deepEqual(res.map((i) => [i.u, i.pontos, i.posicao, i.respostas]),
    [['ana', Math.round((10 * 1016 + 20 * 1000) / 30), 1, 2], ['bia', Math.round((6 * 1016 + 24 * 1000) / 30), 2, 2], ['caio', null, null, 1], ['duda', null, null, 0]]);
});

test('acertos por assunto: vale o assunto principal, e a soma dá o total da matéria', () => {
  const dois = questao(3, { assuntos: ['etica.3', 'etica.2'] }), sem = questao(4, { assuntos: ['etica'] });
  const e = N.calcular(mapa(q1, dois, sem), [r(q1, 'A', 0), r(q1, 'B', 1), r(dois, 'A', 0), r(sem, 'B', 0), r(q1, 'A', 0, 'bia')]);
  assert.deepEqual([...e.assuntos].filter(([k]) => k.startsWith('ana|')).sort(),
    [['ana|etica', { respostas: 1, certas: 0 }], ['ana|etica.2', { respostas: 2, certas: 1 }], ['ana|etica.3', { respostas: 1, certas: 1 }]]);
  const { respostas, certas } = e.pessoas.get('ana|etica');
  assert.deepEqual([respostas, certas], [4, 2]);
});

test('volume: semana de segunda a domingo e mês, pelo fuso gravado na resposta', () => {
  const resp = (em, u = 'ana') => ({ u, q: q1.id, r: 'A', em });
  const e = N.calcular(mapa(q1), [
    resp('2027-01-03T23:59:00.000-03:00'), // domingo no aparelho, segunda em UTC
    resp('2027-01-04T00:00:00.000-03:00'), // segunda
    resp('2027-01-10T23:59:00.000-03:00'), resp('2027-01-10T12:00:00.000-03:00', 'bia'), // domingo da mesma semana
    resp('2026-12-31T22:30:00.000-03:00'), // ainda dezembro
    resp('2020-01-01T12:00:00.000-03:00'), resp('2027-02-15T12:00:00.000-03:00'), // fora da janela
  ]);
  const agora = Date.parse('2027-01-10T23:59:30-03:00'), pessoas = ['ana', 'bia', 'caio'];
  const ver = (v) => [v.inicios.map((x) => new Date(x).toISOString().slice(0, 10)), Object.fromEntries(v.totais)];
  assert.deepEqual(ver(N.volume(e, pessoas, 'semana', 3, agora, -180)),
    [['2026-12-21', '2026-12-28', '2027-01-04'], { ana: [0, 2, 2], bia: [0, 0, 1], caio: [0, 0, 0] }]);
  assert.deepEqual(ver(N.volume(e, pessoas, 'mes', 2, agora, -180)),
    [['2026-12-01', '2027-01-01'], { ana: [1, 3], bia: [0, 1], caio: [0, 0] }]);
  assert.equal(new Date(N.volume(e, pessoas, 'semana', 1, agora + 6e4, -180).inicios[0]).toISOString().slice(0, 10), '2027-01-11'); // vira à meia-noite
});

test('fila: vencidas primeiro, depois Elo mais próximo', () => {
  const q3 = questao(3), q4 = questao(4);
  const qs = mapa(q1, q2, q3, q4);
  const e = N.calcular(qs, [r(q1, 'B', 0), r(q2, 'A', 0), r(q3, 'B', 0, 'bia')]);
  const ids = (dias, modo) => N.fila([...qs.values()], e, 'ana', modo, T0 + dias * DIA).map((q) => +q.id);
  assert.deepEqual(ids(3), [1, 4, 3]); // ana ≈ 1000: q4 (1000) antes de q3 (1016)
  assert.deepEqual(ids(6).slice(0, 2), [1, 2]);
  assert.deepEqual(ids(1, 'erradas'), [1]);
  assert.equal(ids(1, 'todas').length, 4);
});

test('filtros por perfil, disciplina, assunto e banca; sem gabarito fica fora', () => {
  const m = questao(5, { assuntos: ['macro.1'], banca: 'FGV' }), s = questao(6, { gabarito: null });
  const n = (f) => N.filtrar(mapa(q1, m, s), edital, f).length;
  assert.equal(n({}), 2);
  assert.equal(n({ perfil: '1' }), 1);
  assert.equal(n({ perfil: '2' }), 2);
  assert.equal(n({ disciplina: 'macro', assunto: 'macro.1', banca: 'FGV' }), 1);
  assert.equal(n({ assunto: 'macro.2' }), 0);
});

test('validação recusa formatos errados', () => {
  assert.deepEqual(N.validar(q1, edital), []);
  for (const ruim of [null, [], {}, { ...q1, id: '../x' }, { ...q1, assuntos: ['nada.1'] }, { ...q1, gabarito: 'E' },
    { ...q1, enunciado: { a: 1 } }, { ...q1, alternativas: { A: 'só' } }, { ...q1, alternativas: { A: 'x', __proto__x: 'y' } }]) {
    assert.ok(N.validar(ruim, edital).length, JSON.stringify(ruim));
  }
});

test('resposta malformada ou de questão desconhecida é ignorada', () => {
  const e = N.calcular(mapa(q1), [{ u: 'x', q: 'nada', r: 'A', em: em(0) }, { u: 'x', q: q1.id, r: 'A', em: 'ontem' }]);
  assert.equal(e.pessoas.size, 0);
});

test('importação: ponto e vírgula, aspas, quebras de linha, repetidas e recusadas', () => {
  const csv = '\uFEFFDisciplina;Assunto;Enunciado;A;B;C;Gabarito;Gabarito oficial;Ano\r\n'
    + 'Língua Portuguesa;3;"Linha 1\r\nlinha ""2""; fim";um;dois;três;b;sim;2024\r\n'
    + 'portugues;Crase;Outra;um;dois;;A;;\r\n'
    + 'PORTUGUÊS;3;linha 1 linha 2 fim;três;um;dois;A;;\r\n'
    + 'Culinária;;Bolo?;a;b;;A;;\r\n'
    + 'etica;3;Certo ou errado?;;;;Certo;;\r\n'
    + 'etica;3;Sem resposta;a;b;;anulada;;\r\n'
    + 'etica;3;Gabarito fora;a;b;;D;;\r\n';
  const { boas, recusadas } = N.importarCSV(csv, edital, [], 'ana');
  assert.equal(boas.length, 4);
  assert.equal(boas[0].enunciado, 'Linha 1\nlinha "2"; fim');
  assert.deepEqual([boas[0].assuntos, boas[0].gabarito, boas[0].gabarito_oficial, boas[0].ano], [['portugues.3'], 'B', true, 2024]);
  assert.deepEqual([boas[1].assuntos, boas[1].assunto_original], [['portugues'], 'Crase']);
  assert.deepEqual([boas[2].alternativas, boas[2].gabarito], [{ C: 'Certo', E: 'Errado' }, 'C']);
  assert.equal(boas[3].gabarito, null);
  assert.deepEqual(recusadas.map((x) => x.linha), [5, 6, 9]);
  assert.match(recusadas[0].motivo, /repetida/);
  assert.equal(N.importarCSV(csv, edital, boas.map(N.impressao), 'ana').boas.length, 0);
});

test('importação: colunas desconhecidas, repetidas ou texto fora delas', () => {
  const ler = (csv) => N.importarCSV(csv, edital, [], 'ana');
  assert.throws(() => ler('disciplina;enunciado;alternativa_a;alternativa_b;gabarito\netica;Oi?;x;y;C\n'), /alternativa_a, alternativa_b/);
  assert.throws(() => ler('disciplina;enunciado;A;B;gabarito;Gabarito\netica;Oi?;x;y;A;B\n'), /repetidas: gabarito/);
  assert.equal(ler('disciplina;enunciado;A;B;gabarito;;\netica;Oi?;x;y;A;;\n').boas.length, 1);
  assert.match(ler('disciplina;enunciado;A;B;gabarito\netica;Oi; tudo?;x;y;A\n').recusadas[0].motivo, /fora das colunas/);
});

test('importação: nomes do edital e nomes que existem em mais de um perfil', () => {
  const ler = (d) => N.importarCSV(`disciplina;enunciado;A;B;gabarito\n${d};Oi?;x;y;A\n`, edital, [], 'ana');
  for (const [nome, id] of [['Supervisão do Sistema Financeiro Nacional e do Sistema de Pagamentos Brasileiro', 'supervisao'], ['Direito Administrativo', 'direito'], ['Direito Penal', 'direito'], ['Matemática', 'rlm']]) {
    assert.equal(ler(nome).boas[0]?.assuntos[0], id, nome);
  }
  for (const [nome, ...opcoes] of [['Finanças', 'financas-sup', 'financas-eco'], ['Estatística', 'econometria', 'dados-estatistica']]) {
    const { boas, recusadas } = ler(nome);
    assert.equal(boas.length, 0);
    for (const o of opcoes) {
      assert.ok(recusadas[0].motivo.includes(`${o} (`), recusadas[0].motivo);
      assert.equal(ler(o).boas[0]?.assuntos[0], o); // o que a mensagem manda escrever é aceito
    }
  }
  const comAssunto = (a) => N.importarCSV(`disciplina;assunto;enunciado;A;B;gabarito\nFinanças;${a};Oi?;x;y;A\n`, edital, [], 'ana');
  assert.equal(comAssunto('Instrumentos financeiros').boas[0].assuntos[0], 'financas-sup.1'); // só um perfil tem esse assunto
  for (const a of ['', '1', '15']) assert.match(comAssunto(a).recusadas[0].motivo, /mais de um perfil/); // 15 só existe em um, mas o número não basta
  assert.match(ler('constructor').recusadas[0].motivo, /não está no edital/);
});

test('impressão: ignora formatação e pontuação, mas não sinais matemáticos', () => {
  const igual = (a, b) => N.impressao(questao(1, { enunciado: a })) === N.impressao(questao(1, { enunciado: b }));
  for (const [a, b] of [['<b>Olá</b>, mundo!?', 'ola mundo!'], ['5 − 3x', '5 - 3x'], ['a “b” c.', 'a b c']]) assert.ok(igual(a, b), `${a} = ${b}`);
  for (const [a, b] of [['5 - 3x', '5 + 3x'], ['x < 3 e y > 2', 'x 2'], ['x < 3 e y >', 'x'], ['x = 3', 'x ≠ 3'], ['1,5', '15'], ['2(x+1)', '2x+1'], ['p → q', 'p ↔ q']]) assert.ok(!igual(a, b), `${a} ≠ ${b}`);
});

// Resumo das partes: texto como está, o resto entre chaves.
const ver = (t) => N.partes(t).map((p) => ({ texto: p.texto, abre: `{${p.marca}}`, fecha: '{/}', formula: `{${p.bloco ? 'bloco' : 'linha'}:${p.tex}}`,
  figura: `{figura:${p.nome}:${p.descricao}}`, tabela: `{tabela${p.cabecalho ? '+' : ''}:${JSON.stringify(p.linhas)}}` })[p.tipo]).join('');

test('texto: marcas, fórmulas e figuras; o resto continua texto', () => {
  for (const [t, esperado] of [
    ['a <b>b</b> <script>x</script> <b onclick=1>', 'a {b}b{/} <script>x</script> <b onclick=1>'],
    ['</b>a<b>b</i>', '</b>a{b}b</i>'],
    [String.raw`média \(\bar{x}\) e \(a<b>c\)`, String.raw`média {linha:\bar{x}} e {linha:a<b>c}`],
    [String.raw`veja` + '\n\n' + String.raw`\[\begin{matrix}1\\[2pt]\\(2)\end{matrix}\]` + '\n\nfim', String.raw`veja{bloco:\begin{matrix}1\\[2pt]\\(2)\end{matrix}}fim`],
    [String.raw`\(sem fim e \(x\)`, String.raw`\(sem fim e {linha:x}`],
    [String.raw`<code>re.split("\(")</code> \(x\) <pre>a[[1]] [[figura:x]] \(y\)</pre>`, String.raw`{code}re.split("\("){/} {linha:x} {pre}a[[1]] [[figura:x]] \(y\){/}`],
    ['antes\n\n[[figura:box-plot-1|Três caixas; a do meio é maior.]]\n\ndepois', 'antes{figura:box-plot-1:Três caixas; a do meio é maior.}depois'],
    ['histograma\n[[figura:h1]]', 'histograma{figura:h1:}'],
    ['a [[figura:x]] b', 'a {figura:x:} b'],
  ]) assert.equal(ver(t), esperado);
  for (const nome of ['../x', 'a/b', 'A', 'x.webp', '', '-x', 'x y', '%2e', 'https://mau.example/x']) assert.equal(ver(`[[figura:${nome}]]`), `[[figura:${nome}]]`);
  assert.equal(N.partes('<b>'.repeat(20)).filter((p) => p.tipo === 'abre').length, 8);
});

test('texto: código de várias linhas é separado em linhas, e tabela desenhada não', () => {
  const codigo = (t) => N.partes(t).filter((p) => p.tipo === 'abre').map((p) => p.codigo);
  assert.deepEqual(codigo('<pre>x</pre> <code>y</code> <code>a\n  b</code> <pre>a│b</pre> <pre>a <b>b</b></pre>'), ['linhas', undefined, 'linhas', 'desenho', 'linhas', undefined]);
  assert.deepEqual(codigo('<code>a</code>\n<code>b</code>'), [undefined, undefined]);
});

test('texto: tabela com e sem cabeçalho, com | em fórmula, código e escape', () => {
  assert.equal(ver('Veja:\n<tabela>\nX | \\(P(A|B)\\)\n--- | ---\n1 | <sub>a</sub>\n2\n</tabela>\nfim'), 'Veja:{tabela+:[["X","\\\\(P(A|B)\\\\)"],["1","<sub>a</sub>"],["2",""]]}fim');
  assert.equal(ver('<tabela>| a | b |\n| | c |</tabela>'), '{tabela:[["a","b"],["","c"]]}');
  assert.equal(ver('<tabela><code>a||b</code> | c \\| d\n- | -</tabela>'), '{tabela:[["<code>a||b</code>","c | d"],["-","-"]]}');
  assert.equal(ver('<tabela></tabela>'), '{tabela:[]}');
});

test('fórmula: macros, comandos com conteúdo externo e exageros não chegam ao KaTeX', () => {
  for (const c of ['\\def', '\\edef', '\\gdef', '\\xdef', '\\let', '\\futurelet', '\\global', '\\globallet', '\\globallong', '\\globalfuture', '\\long', '\\newcommand', '\\renewcommand', '\\providecommand',
    '\\href', '\\url', '\\includegraphics', '\\htmlClass', '\\htmlId', '\\htmlStyle', '\\htmlData', '\\html@mathml', '\\@firstoftwo']) assert.match(N.problemaDaFormula(`x${c}{a}{b}`), /não é aceito/, c);
  for (const boa of [String.raw`\left( \frac{1}{2} \right)`, String.raw`a \\def b`, String.raw`\leq \longrightarrow \delta \text{url}`, '{'.repeat(20) + '}'.repeat(20), '{x}'.repeat(300)]) assert.equal(N.problemaDaFormula(boa), '', boa);
  assert.match(N.problemaDaFormula('{'.repeat(21)), /níveis/);
  assert.match(N.problemaDaFormula(String.raw`\left(`.repeat(21)), /níveis/);
  assert.match(N.problemaDaFormula('x'.repeat(1001)), /1000 caracteres/);
  assert.match(N.problemaDaFormula('x', 6001), /6000 caracteres/);
});

test('fórmula: a que passa na conferência é desenhada depressa, mesmo a pior', () => {
  const k = createRequire(import.meta.url)('../docs/katex/katex.min.js');
  assert.match(k.renderToString('x'), /katex/);
  const def = String.raw`\def\a{${'x'.repeat(600)}}` + String.raw`\a`.repeat(100);
  const uma = (tex) => { if (!N.problemaDaFormula(tex)) try { k.renderToString(tex, { strict: 'ignore', maxSize: 20, maxExpand: 1000 }); } catch { /* inválida: vira texto */ } };
  const t0 = performance.now();
  for (const tex of [def, String.raw`\LaTeX`.repeat(166), String.raw`\vec x`.repeat(166), String.raw`\rm`.repeat(333), '{'.repeat(1000), String.raw`\hat{`.repeat(20) + 'x' + '}^2'.repeat(20), 'x+'.repeat(500)]) uma(tex);
  assert.ok(performance.now() - t0 < 3000);
});

test('texto malicioso e enorme não trava a leitura', () => {
  const t0 = performance.now();
  for (const p of ['\\(', '\\[', '<tabela>', '[[figura:', '[[figura:a|', '<b>', '</pre>', '\n', '\\', '<tabela>|', '[[figura:x]]\n']) N.partes(p.repeat(100_000));
  assert.ok(performance.now() - t0 < 5000);
});

test('validação: figura mal escrita recusa a questão; o resto vira aviso', () => {
  const com = (enunciado) => questao(1, { enunciado });
  for (const ruim of ['[[figura:../x]]', '[[figura:X.PNG]]', '<tabela>a | [[figura:a b]]</tabela>']) assert.match(N.validar(com(ruim), edital).join(), /figura mal escrita/);
  assert.match(N.validar(questao(1, { alternativas: { A: '[[figura:/etc]]', B: 'x' } }), edital).join(), /figura mal escrita/);
  for (const boa of ['[[figura:x]]', '<code>[[figura:../x]]</code>', 'lista [[1, 2]]']) assert.deepEqual(N.validar(com(boa), edital), []);
  assert.deepEqual(N.avisos(com('\\(x\\) [[figura:x|um gráfico]] <code>\\(</code>')), []);
  assert.deepEqual(N.avisos(com('\\(x <tabela> [[figura:x]]')), ['há uma fórmula sem começo ou sem fim', 'há uma tabela sem começo ou sem fim', 'a figura "x" está sem descrição']);
});

test('impressão: fórmulas, figuras e tabelas', () => {
  const igual = (a, b) => N.impressao(questao(1, { enunciado: a })) === N.impressao(questao(1, { enunciado: b }));
  for (const [a, b] of [
    [String.raw`\(\bar x\)`, String.raw`\( \bar{x} \)`], [String.raw`\(\dfrac{1}{n}\,x_{1}\)`, String.raw`\[\frac1n x_1\]`], [String.raw`\left( a^{2} \right)`, String.raw`\left( a^2 \right)`],
    [String.raw`seja \(X\) normal`, 'seja X normal'], ['[[figura:g1|um gráfico]]', '[[figura:g1]]'], ['<tabela>a | b\n--- | ---\n1 | 2</tabela>', '<tabela>| a | b |\n| 1 | 2 |</tabela>'],
  ]) assert.ok(igual(a, b), `${a} = ${b}`);
  for (const [a, b] of [
    [String.raw`\(\frac{1}{23}\)`, String.raw`\(\frac{12}{3}\)`], [String.raw`\(\bar{x}\)`, String.raw`\(\hat{x}\)`], [String.raw`\(\sigma_x\)`, String.raw`\(\Sigma_x\)`],
    [String.raw`\(x_1\)`, String.raw`\(x^1\)`], ['[[figura:g1]]', '[[figura:g2]]'], ['veja [[figura:g1]]', 'veja'], ['<tabela>a | b</tabela>', '<tabela>ab</tabela>'],
  ]) assert.ok(!igual(a, b), `${a} ≠ ${b}`);
});

test('figura: mede o WebP e recusa outro tipo, animação, peso e lado grandes', () => {
  const b = (tipo, ...resto) => { const x = new Uint8Array(40); x.set(new TextEncoder().encode('RIFF\x20\0\0\0WEBP' + tipo)); x.set(resto, 20); x[39] = 1; return x; };
  assert.deepEqual(N.medirFigura(b('VP8L', 0x2f, 0x2b, 0xc1, 0x31, 0)), { largura: 300, altura: 200 });
  assert.deepEqual(N.medirFigura(b('VP8X', 0, 0, 0, 0, 0x2b, 1, 0, 0xc7, 0, 0)), { largura: 300, altura: 200 });
  assert.deepEqual(N.medirFigura(b('VP8 ', 0, 0, 0, 0x9d, 1, 0x2a, 0x2c, 1, 0xc8, 0)), { largura: 300, altura: 200 });
  assert.throws(() => N.medirFigura(b('VP8X', 2, 0, 0, 0, 9, 0, 0, 9, 0, 0)), /animada/);
  assert.throws(() => N.medirFigura(b('VP8L', 0x2f, 255, 255, 255, 15)), /16384 × 16384/);
  assert.throws(() => N.medirFigura(b('VP8L', 0x2f, 0x2b, 0xc1, 0x31, 0).subarray(0, 39)), /incompleto/);
  const vazia = b('VP8L', 0x2f, 0x2b, 0xc1, 0x31, 0);
  vazia[39] = 0;
  assert.throws(() => N.medirFigura(vazia), /danificado/);
  assert.throws(() => N.medirFigura(new Uint8Array(100_001)), /teto/);
  for (const ruim of [new Uint8Array(0), new Uint8Array(40), new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')]) assert.throws(() => N.medirFigura(ruim), /não é uma imagem WebP/);
});

test('o modelo de planilha é importável', () => {
  const t = readFileSync(new URL('../docs/modelo.csv', import.meta.url), 'utf8');
  const { boas, recusadas } = N.importarCSV(t, edital, [], 'ana');
  assert.deepEqual([boas.length, recusadas.length, boas[0].assuntos[0]], [1, 0, 'rlm.4']);
});

test('edital: nomes do quadro, e as disciplinas de mesmo nome ficam em perfis diferentes', () => {
  const grupos = N.porPerfil(edital, edital.disciplinas);
  assert.deepEqual(grupos.map((g) => g.nome), ['Todos os perfis', 'Supervisão do Sistema Financeiro Nacional', 'Política Econômica', 'Inteligência de Dados', 'Segurança Cibernética']);
  assert.equal(grupos.flatMap((g) => g.disciplinas).length, edital.disciplinas.length);
  for (const g of grupos) assert.equal(new Set(g.disciplinas.map((d) => d.nome)).size, g.disciplinas.length);
  assert.deepEqual(edital.disciplinas.filter((d) => d.nome === 'Finanças').map((d) => d.id), ['financas-sup', 'financas-eco']);
});

test('edital: 90 questões por perfil e assuntos sem id repetido', () => {
  for (const p of [1, 2, 3, 4]) assert.equal(edital.disciplinas.filter((d) => d.perfis.includes(p)).reduce((s, d) => s + d.questoes, 0), 90);
  const ids = edital.disciplinas.flatMap((d) => d.assuntos.map((a) => a.id));
  assert.equal(new Set(ids).size, ids.length);
});
