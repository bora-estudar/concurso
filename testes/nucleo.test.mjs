import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('o modelo de planilha é importável', () => {
  const t = readFileSync(new URL('../docs/modelo.csv', import.meta.url), 'utf8');
  const { boas, recusadas } = N.importarCSV(t, edital, [], 'ana');
  assert.deepEqual([boas.length, recusadas.length, boas[0].assuntos[0]], [1, 0, 'rlm.4']);
});

test('edital: 90 questões por perfil e assuntos sem id repetido', () => {
  for (const p of [1, 2, 3, 4]) assert.equal(edital.disciplinas.filter((d) => d.perfis.includes(p)).reduce((s, d) => s + d.questoes, 0), 90);
  const ids = edital.disciplinas.flatMap((d) => d.assuntos.map((a) => a.id));
  assert.equal(new Set(ids).size, ids.length);
});
