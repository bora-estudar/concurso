// Regras do estudo, sem tela, rede ou armazenamento.
// Nada aqui é guardado: Elo e revisões são recalculados a partir do histórico de respostas.

export const ELO = { inicial: 1000, k: 32 };
export const REVISAO = { intervalo: 2, facilidade: 2.5, acerto: 0.05, erro: -0.1, min: 1.3, max: 3 };
const DIA = 864e5;

export const disciplinaDe = (assunto) => assunto.split('.')[0];
const chave = (a, b) => a + '|' + b;

// ---------- Datas ----------

// A hora da resposta é gravada com o fuso do aparelho (…-03:00). Assim o dia dela é o mesmo em qualquer aparelho.
export const fusoDe = (ms) => -new Date(ms).getTimezoneOffset();
export function carimbo(ms = Date.now(), fuso = fusoDe(ms)) {
  const dois = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  return new Date(ms + fuso * 6e4).toISOString().slice(0, -1) + (fuso < 0 ? '-' : '+') + dois(fuso / 60) + ':' + dois(fuso % 60);
}
// Devolve {t, fuso}, ou null se não for data completa com fuso.
export function instante(em) {
  const m = typeof em === 'string' && em.match(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|([+-])(\d\d):(\d\d))$/);
  const t = m && Date.parse(em);
  return t ? { t, fuso: m[1] ? (m[1] + '1') * (m[2] * 60 + +m[3]) : 0 } : null;
}
// Número do dia no calendário do fuso, contado desde 01/01/1970.
export const diaDe = (ms, fuso) => Math.floor((ms + fuso * 6e4) / DIA);
// Dias corridos entre dois momentos. A revisão vence no dia, não na hora.
export const diasAte = (ms, agora = Date.now(), fuso = fusoDe(agora)) => diaDe(ms, fuso) - diaDe(agora, fuso);
export const venceu = (rev, agora, fuso) => !!rev && diasAte(rev.vence, agora, fuso) <= 0;

// ---------- Elo e repetição espaçada ----------

export const esperado = (a, b) => 1 / (1 + 10 ** ((b - a) / 400));

// pessoas: pontuação e acertos por disciplina; assuntos: acertos por assunto; dias: respostas por dia.
export const novoEstado = () => ({ pessoas: new Map(), questoes: new Map(), revisoes: new Map(), assuntos: new Map(), dias: new Map() });

export const eloPessoa = (e, u, d) => e.pessoas.get(chave(u, d))?.elo ?? ELO.inicial;
export const eloQuestao = (e, id) => e.questoes.get(id) ?? ELO.inicial;
export const revisaoDe = (e, u, id) => e.revisoes.get(chave(u, id));

// Aplica uma resposta {u, q, r, em} ao estado. Devolve o que mudou, ou null se ela não conta.
export function aplicar(estado, questoes, { u, q: id, r, em }) {
  const q = questoes.get(id);
  const quando = instante(em);
  if (!q?.gabarito || !quando) return null;
  const { t, fuso } = quando;
  const certa = r === q.gabarito;
  const d = disciplinaDe(q.assuntos[0]);
  const antes = eloPessoa(estado, u, d);
  const rev = revisaoDe(estado, u, id);

  // Só a primeira resposta de cada pessoa mexe no Elo: rever o que já se viu não prova força nova.
  const p = estado.pessoas.get(chave(u, d)) ?? { elo: ELO.inicial, respostas: 0, certas: 0 };
  if (!rev) {
    const eq = eloQuestao(estado, id);
    const delta = ELO.k * ((certa ? 1 : 0) - esperado(p.elo, eq));
    p.elo += delta;
    estado.questoes.set(id, eq - delta);
  }
  p.respostas++;
  if (certa) p.certas++;
  estado.pessoas.set(chave(u, d), p);

  // O assunto é o principal da questão, para a soma dos assuntos dar o total da disciplina.
  const a = estado.assuntos.get(chave(u, q.assuntos[0])) ?? { respostas: 0, certas: 0 };
  a.respostas++;
  if (certa) a.certas++;
  estado.assuntos.set(chave(u, q.assuntos[0]), a);
  const dia = chave(u, diaDe(t, fuso));
  estado.dias.set(dia, (estado.dias.get(dia) ?? 0) + 1);

  let { intervalo, facilidade, vence } = rev ?? { ...REVISAO, vence: 0 };
  if (!certa) {
    intervalo = REVISAO.intervalo;
    facilidade = Math.max(REVISAO.min, facilidade + REVISAO.erro);
    vence = t + intervalo * DIA;
  } else if (venceu({ vence }, t, fuso)) {
    // Acertar antes do dia do vencimento não estica o prazo.
    intervalo *= facilidade;
    facilidade = Math.min(REVISAO.max, facilidade + REVISAO.acerto);
    vence = t + intervalo * DIA;
  }
  estado.revisoes.set(chave(u, id), { intervalo, facilidade, vence, certa });
  return { certa, antes, depois: p.elo, vence };
}

export function calcular(questoes, respostas) {
  const estado = novoEstado();
  const ordem = respostas.map((r) => ({ r, t: instante(r.em)?.t ?? 0 })).sort((a, b) => a.t - b.t || (a.r.u < b.r.u ? -1 : 1));
  for (const { r } of ordem) aplicar(estado, questoes, r);
  return estado;
}

// ---------- Leitura do repositório ----------

// Quanto tempo a última leitura vale: pouco no Grupo, que compara o que os outros fizeram; algumas horas no resto.
const MINUTO = 6e4;
export const VALIDADE = 180 * MINUTO, VALIDADE_GRUPO = 3 * MINUTO;
export const desatualizada = (lidaEm, tela, agora = Date.now()) => agora - lidaEm >= (tela === 'grupo' ? VALIDADE_GRUPO : VALIDADE);

// Junta listas de respostas sem repetir: a mesma pode estar no repositório, no aparelho e na memória.
export const idDe = ({ u, q, em }) => `${u}|${em}|${q}`;
export function unir(...listas) {
  const vistas = new Set();
  return listas.flat().filter((r) => {
    const k = idDe(r);
    return !vistas.has(k) && vistas.add(k);
  });
}

// ---------- Grupo ----------

// Da maior pontuação para a menor. Vale o número inteiro que aparece na tela: iguais dividem a posição (1, 1, 3) e ficam em
// ordem alfabética. Quem não tem pontuação (null) vai para o fim, sem posição.
function classificar(itens) {
  const lista = itens.map((i) => ({ ...i, pontos: i.pontos === null ? null : Math.round(i.pontos) }))
    .sort((a, b) => (b.pontos ?? -Infinity) - (a.pontos ?? -Infinity) || a.u.localeCompare(b.u));
  for (const i of lista) i.posicao = i.pontos === null ? null : lista.findIndex((x) => x.pontos === i.pontos) + 1;
  return lista;
}

export function rankingDisciplina(estado, d, pessoas) {
  return classificar(pessoas.map((u) => ({ u, pontos: estado.pessoas.get(chave(u, d))?.elo ?? null })));
}

// Só as disciplinas de todos os perfis: a mesma régua para todo mundo.
export const comuns = (edital) => edital.disciplinas.filter((d) => d.perfis.length === Object.keys(edital.perfis).length);

// Agrupa as disciplinas como o edital: primeiro as de todos os perfis, depois as de cada um. Duas podem ter o mesmo nome.
export function porPerfil(edital, disciplinas) {
  const gerais = comuns(edital);
  return [['Todos os perfis', (d) => gerais.includes(d)], ...Object.entries(edital.perfis).map(([p, nome]) => [nome, (d) => !gerais.includes(d) && d.perfis[0] === +p])]
    .map(([nome, f]) => ({ nome, disciplinas: disciplinas.filter(f) })).filter((g) => g.disciplinas.length);
}

// Média das pontuações nas disciplinas comuns, com o peso das questões no edital; null para quem não respondeu nenhuma delas,
// ainda que tenha respondido outras. `respostas` soma todas as disciplinas.
export function rankingGeral(estado, edital, pessoas) {
  const base = comuns(edital), peso = base.reduce((s, d) => s + d.questoes, 0);
  return classificar(pessoas.map((u) => ({
    u,
    pontos: base.some((d) => estado.pessoas.has(chave(u, d.id))) ? base.reduce((s, d) => s + d.questoes * eloPessoa(estado, u, d.id), 0) / peso : null,
    respostas: edital.disciplinas.reduce((s, d) => s + (estado.pessoas.get(chave(u, d.id))?.respostas ?? 0), 0),
  })));
}

// Semanas (de segunda a domingo) e meses em números seguidos: o anterior é sempre n - 1. O dia 0 foi uma quinta-feira.
const PERIODOS = {
  semana: { de: (dia) => Math.floor((dia + 3) / 7), inicio: (n) => (n * 7 - 3) * DIA },
  mes: { de: (dia) => { const x = new Date(dia * DIA); return x.getUTCFullYear() * 12 + x.getUTCMonth(); }, inicio: (n) => Date.UTC(Math.floor(n / 12), n % 12) },
};

// Respostas de cada pessoa nos últimos `quantos` períodos; o último é o atual. `inicios` são datas à meia-noite UTC.
export function volume(estado, pessoas, tipo, quantos, agora = Date.now(), fuso = fusoDe(agora)) {
  const { de, inicio } = PERIODOS[tipo];
  const primeiro = de(diaDe(agora, fuso)) - quantos + 1;
  const totais = new Map(pessoas.map((u) => [u, Array(quantos).fill(0)]));
  for (const [k, n] of estado.dias) {
    const [u, dia] = k.split('|'), i = de(+dia) - primeiro;
    if (i >= 0 && i < quantos && totais.has(u)) totais.get(u)[i] += n;
  }
  return { inicios: Array.from({ length: quantos }, (_, i) => inicio(primeiro + i)), totais };
}

// ---------- Escolha da próxima questão ----------

export function filtrar(questoes, edital, { perfil, disciplina, assunto, banca } = {}) {
  const doPerfil = new Set(edital.disciplinas.filter((d) => !perfil || d.perfis.includes(+perfil)).map((d) => d.id));
  return [...questoes.values()].filter((q) =>
    q.gabarito
    && (!banca || q.banca === banca)
    && q.assuntos.some((a) => {
      const d = disciplinaDe(a);
      return doPerfil.has(d) && (!disciplina || d === disciplina) && (!assunto || a === assunto);
    }));
}

// 'recomendadas': revisões vencidas (a mais atrasada antes) e depois as novas de Elo mais próximo do seu.
// 'erradas': última resposta errada. 'todas': ao acaso.
export function fila(lista, estado, u, modo = 'recomendadas', agora = Date.now(), sorteio = Math.random) {
  const itens = lista.map((q) => ({ q, rev: revisaoDe(estado, u, q.id), s: sorteio() }));
  if (modo === 'todas') return itens.sort((a, b) => a.s - b.s).map((i) => i.q);
  if (modo === 'erradas') return itens.filter((i) => i.rev && !i.rev.certa).sort((a, b) => a.rev.vence - b.rev.vence).map((i) => i.q);
  const vencidas = itens.filter((i) => venceu(i.rev, agora)).sort((a, b) => a.rev.vence - b.rev.vence);
  const novas = itens.filter((i) => !i.rev);
  for (const i of novas) i.dist = Math.abs(eloQuestao(estado, i.q.id) - eloPessoa(estado, u, disciplinaDe(i.q.assuntos[0])));
  novas.sort((a, b) => a.dist - b.dist || a.s - b.s);
  return [...vencidas, ...novas].map((i) => i.q);
}

// ---------- Questões: formato ----------

const TEXTOS = ['banca', 'prova', 'fonte', 'texto_apoio', 'enunciado', 'comentario', 'incluida_por', 'assunto_original'];

// Devolve a lista de problemas (vazia se a questão está boa).
export function validar(q, edital) {
  if (!q || typeof q !== 'object' || Array.isArray(q)) return ['não é uma questão'];
  const erros = [];
  const ids = new Set(edital.disciplinas.flatMap((d) => [d.id, ...d.assuntos.map((a) => a.id)]));
  if (typeof q.id !== 'string' || !/^[0-9a-f]{10}$/.test(q.id)) erros.push('id inválido');
  if (!Array.isArray(q.assuntos) || !q.assuntos.length || !q.assuntos.every((a) => ids.has(a))) erros.push('assunto fora do edital');
  for (const c of TEXTOS) if (q[c] !== undefined && typeof q[c] !== 'string') erros.push(c + ' deveria ser texto');
  if (typeof q.enunciado !== 'string' || !q.enunciado.trim()) erros.push('sem enunciado');
  if (q.ano != null && !Number.isInteger(q.ano)) erros.push('ano inválido');
  const alts = q.alternativas && typeof q.alternativas === 'object' ? Object.entries(q.alternativas) : [];
  if (alts.length < 2 || alts.length > 5 || !alts.every(([k, v]) => /^[A-E]$/.test(k) && typeof v === 'string' && v.trim())) {
    erros.push('precisa de 2 a 5 alternativas preenchidas');
  }
  if (q.gabarito !== null && !alts.some(([k]) => k === q.gabarito)) erros.push('gabarito não é uma das alternativas');
  if (textosDe(q).some((t) => soltos(t).some((s) => s.includes('[[figura:')))) erros.push('figura mal escrita; o formato é [[figura:nome|descrição]], com letras minúsculas, algarismos e hífens no nome');
  return erros;
}

export const normalizar = (s) => String(s ?? '').normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

// ---------- Texto das questões: marcas, fórmulas, figuras e tabelas ----------

// Fora destas formas, tudo é texto. Dentro de <pre> e <code> só valem as marcas: ali, \( pode ser parte do código.
// Cada busca para no começo da seguinte ou num limite: um texto malicioso não trava a página.
const MARCA = String.raw`<(?<fim>/?)(?<marca>b|i|u|sub|sup|code|pre)>`;
const EM_CODIGO = new RegExp(MARCA, 'g');
const EM_TEXTO = new RegExp([MARCA,
  String.raw`\\\((?<linha>(?:[^\\]|\\[^()]){1,4000})\\\)`,
  String.raw`\\\[(?<bloco>(?:[^\\]|\\[^\[\]]){1,4000})\\\]`,
  String.raw`\[\[figura:(?<nome>[a-z0-9][a-z0-9-]{0,79})(?:\|(?<descricao>[^[\]\n]{0,1000}))?\]\]`,
  String.raw`<tabela>(?<tabela>(?:(?!<tabela>)[^]){0,20000}?)</tabela>`].join('|'), 'g');

// Devolve a sequência de partes: {tipo: 'texto' | 'abre' | 'fecha' | 'formula' | 'figura' | 'tabela', …}. Cada 'abre' de
// marca tem no máximo um 'fecha', na ordem certa, e há até 8 marcas uma dentro da outra. `codigo`: 'linhas' em <pre> e em <code>
// de várias linhas; 'desenho' se há traços de tabela desenhada, que não podem quebrar.
export function partes(texto) {
  const lista = [], abertas = [];
  let i = 0;
  const solto = (t) => { if (t) lista.push({ tipo: 'texto', texto: t }); };
  while (i < texto.length) {
    const busca = abertas.some((m) => m === 'pre' || m === 'code') ? EM_CODIGO : EM_TEXTO;
    busca.lastIndex = i;
    const m = busca.exec(texto);
    if (!m) break;
    solto(texto.slice(i, m.index));
    i = busca.lastIndex;
    const g = m.groups;
    if (g.marca && !g.fim && abertas.length < 8) {
      let codigo;
      if (busca === EM_TEXTO && /^(pre|code)$/.test(g.marca)) {
        const fim = texto.indexOf(`</${g.marca}>`, i), dentro = texto.slice(i, fim < 0 ? undefined : fim);
        if (g.marca === 'pre' || dentro.includes('\n')) codigo = /[\u2500-\u257f]/.test(dentro) ? 'desenho' : 'linhas';
      }
      abertas.push(g.marca);
      lista.push({ tipo: 'abre', marca: g.marca, ...(codigo && { codigo }) });
    }
    else if (g.marca && g.fim && abertas.at(-1) === g.marca) { abertas.pop(); lista.push({ tipo: 'fecha' }); }
    else if (g.marca) solto(m[0]);
    else if (g.nome) lista.push({ tipo: 'figura', bloco: true, nome: g.nome, descricao: (g.descricao ?? '').trim() });
    else if (g.tabela !== undefined) lista.push({ tipo: 'tabela', bloco: true, ...lerTabela(g.tabela) });
    else lista.push({ tipo: 'formula', bloco: g.bloco !== undefined, tex: g.bloco ?? g.linha, fonte: m[0] });
  }
  solto(texto.slice(i));
  // O que ocupa a própria linha já tem margem: as quebras de linha em volta sobrariam.
  lista.forEach((p, n) => {
    if (p.tipo !== 'texto') return;
    const depois = p.texto.trimStart(), antes = p.texto.trimEnd();
    if (lista[n - 1]?.bloco && p.texto.slice(0, p.texto.length - depois.length).includes('\n')) p.texto = depois;
    if (lista[n + 1]?.bloco && p.texto.slice(antes.length).includes('\n')) p.texto = p.texto.trimEnd();
  });
  return lista;
}

// Uma linha por fileira, colunas separadas por |. Se a segunda linha for só ---, a primeira é o cabeçalho.
function lerTabela(t) {
  const linhas = t.split('\n').map((l) => l.trim()).filter(Boolean);
  const cabecalho = linhas.length > 1 && /^[|:\s-]*$/.test(linhas[1]) && linhas[1].includes('---');
  if (cabecalho) linhas.splice(1, 1);
  const celulas = linhas.map((l) => {
    const c = [''];
    // O | dentro de fórmula ou código não separa colunas; fora deles, \| é um | comum.
    for (const [p] of l.matchAll(/\\\((?:[^\\]|\\[^()])*\\\)|<code>[^<]*<\/code>|\\\||[^]/g)) {
      if (p === '|') c.push(''); else c[c.length - 1] += p === '\\|' ? '|' : p;
    }
    if (c.length > 2 && !c[0] && !c.at(-1)) { c.pop(); c.shift(); } // | a | b |
    return c.map((x) => x.trim());
  });
  const colunas = Math.max(0, ...celulas.map((c) => c.length));
  return { cabecalho, linhas: celulas.map((c) => [...c, ...Array(colunas - c.length).fill('')]) };
}

const textosDe = (q) => [q.texto_apoio, q.enunciado, ...Object.values(q.alternativas ?? {}), q.comentario].filter((t) => typeof t === 'string');
const todas = (t) => partes(t).flatMap((p) => (p.tipo === 'tabela' ? p.linhas.flat().flatMap(todas) : [p]));
export const partesDe = (q) => textosDe(q).flatMap(todas);
// Os trechos que ficaram como texto, sem os que estão em <pre> ou <code>.
function soltos(t) {
  const abertas = [], fora = [];
  for (const p of todas(t)) {
    if (p.tipo === 'abre') abertas.push(p.marca);
    else if (p.tipo === 'fecha') abertas.pop();
    else if (p.tipo === 'texto' && !abertas.some((m) => m === 'pre' || m === 'code')) fora.push(p.texto);
  }
  return fora;
}

// O KaTeX limita quantas vezes uma macro é usada, não o tamanho do que ela gera: com macros, 800 caracteres travam a página. E os
// comandos que carregam ou marcam coisas ele descarta junto com o conteúdo. Nos dois casos a fórmula aparece em LaTeX.
const RECUSADOS = /^\\(?:.*@.*|[egx]?def|(?:re|provide)?(?:new)?command|let|futurelet|global(?:let|long|future)?|long|message|errmessage|show|href|url|includegraphics|html(?:Class|Id|Style|Data))$/;
export const TAMANHO_FORMULA = 1000, TAMANHO_FORMULAS = 6000; // caracteres, em cada uma e em todas as da questão
const NIVEIS = 20;

// Devolve por que a fórmula não deve chegar ao KaTeX, ou ''. `soma`: caracteres das fórmulas da questão até esta, inclusive.
export function problemaDaFormula(tex, soma = tex.length) {
  if (tex.length > TAMANHO_FORMULA) return `tem mais de ${TAMANHO_FORMULA} caracteres`;
  if (soma > TAMANHO_FORMULAS) return `as fórmulas da questão passam de ${TAMANHO_FORMULAS} caracteres`;
  let nivel = 0;
  for (const [p] of tex.matchAll(/\\(?:[a-zA-Z@]+|[^])|[{}]/g)) {
    if (RECUSADOS.test(p)) return `o comando ${p} não é aceito`;
    if (p === '{' || p === '\\left' || p === '\\begin') { if (++nivel > NIVEIS) return `tem mais de ${NIVEIS} níveis, um dentro do outro`; }
    else if (p === '}' || p === '\\right' || p === '\\end') nivel--;
  }
  return '';
}

// O que não impede a questão de entrar, mas quem a escreve deve conferir.
export function avisos(q) {
  const lista = [], resto = textosDe(q).flatMap(soltos);
  if (resto.some((t) => /\\[()[\]]/.test(t))) lista.push('há uma fórmula sem começo ou sem fim');
  if (resto.some((t) => /<\/?tabela>/.test(t))) lista.push('há uma tabela sem começo ou sem fim');
  for (const p of partesDe(q)) if (p.tipo === 'figura' && !p.descricao) lista.push(`a figura "${p.nome}" está sem descrição`);
  return lista;
}

// ---------- Figuras ----------

export const TETO_FIGURA = 100_000; // bytes
const LADO = 4000; // poucos bytes podem esconder uma imagem que esgota a memória do celular
export const caminhoDaFigura = (nome) => `figuras/${nome}.webp`;

// Lê o tamanho em pixels do começo do arquivo WebP. Lança o motivo se não for uma imagem parada e de tamanho razoável.
export function medirFigura(b) {
  const letras = (i) => String.fromCharCode(...b.subarray(i, i + 4)), dois = (i) => b[i] | b[i + 1] << 8;
  if (b.length > TETO_FIGURA) throw new Error(`o arquivo tem ${Math.ceil(b.length / 1000)} KB e o teto é ${TETO_FIGURA / 1000} KB`);
  if (b.length < 30 || letras(0) !== 'RIFF' || letras(8) !== 'WEBP') throw new Error('o arquivo não é uma imagem WebP');
  // O navegador mostraria um arquivo cortado pela metade sem acusar erro.
  if ((dois(4) | b[6] << 16) + 8 > b.length) throw new Error('o arquivo está incompleto');
  if (b.subarray(30).every((x) => !x)) throw new Error('o arquivo está danificado'); // só o começo foi gravado: o navegador mostraria um vazio
  const tipo = letras(12);
  const [largura, altura] = tipo === 'VP8 ' ? [dois(26) & 0x3fff, dois(28) & 0x3fff]
    : tipo === 'VP8L' ? [(dois(21) & 0x3fff) + 1, ((dois(22) >> 6 | b[24] << 10) & 0x3fff) + 1]
    : tipo === 'VP8X' ? [(dois(24) | b[26] << 16) + 1, (dois(27) | b[29] << 16) + 1] : [0, 0];
  if (!largura || !altura) throw new Error('o arquivo não é uma imagem WebP');
  if (tipo === 'VP8X' && b[20] & 2) throw new Error('figura animada não é aceita');
  if (largura > LADO || altura > LADO) throw new Error(`a figura tem ${largura} × ${altura} pixels e o máximo é ${LADO} de cada lado`);
  return { largura, altura };
}

// ---------- Duplicatas e importação ----------

// Duas questões com o mesmo conteúdo têm a mesma impressão, ainda que mudem acentos, espaços, pontuação ou formatação.
// Ficam os sinais matemáticos (\u0338 é o corte de ≠) e o ponto ou a vírgula entre algarismos.
const essenciaTexto = (s) => s.normalize('NFKD')
  .replace(/\p{Pd}|\u2212/gu, '-')
  .replace(/(\d[.,](?=\d))|[^\p{L}\p{N}\p{Sm}\u0338\-*/^%!()]/gu, '$1').toLowerCase();
// Nas fórmulas, contam comandos, maiúsculas e agrupamento, mas não espaços, tamanho nem chaves dispensáveis. Figura vale pelo nome.
const essenciaFormula = (tex) => (/[\\{}^_]/.test(tex) ? tex
  .replace(/\\(?:(?:left|right|limits|displaystyle|quad)(?![a-zA-Z])|[,;:! ])|~/g, ' ').replace(/\\[dt]frac(?![a-zA-Z])/g, '\\frac')
  .replace(/\{\s*(\\[a-zA-Z]+|[^\\{}\s])\s*\}/g, ' $1 ')
  .match(/\\[a-zA-Z]+|\\.|\S/g)?.join(' ') ?? '' : essenciaTexto(tex));
function essencia(s) {
  let saida = '', corrido = '';
  const fecha = () => { saida += essenciaTexto(corrido); corrido = ''; };
  for (const p of partes(String(s ?? ''))) {
    if (p.tipo === 'texto') corrido += p.texto;
    else if (p.tipo === 'formula') { fecha(); saida += essenciaFormula(p.tex); }
    else if (p.tipo === 'figura') { fecha(); saida += `[${p.nome}]`; }
    else if (p.tipo === 'tabela') { fecha(); saida += p.linhas.map((l) => l.map(essencia).join('|')).join('|'); }
  }
  fecha();
  return saida;
}
export const impressao = (q) =>
  [essencia(q.texto_apoio), essencia(q.enunciado), ...Object.values(q.alternativas ?? {}).map(essencia).sort()].join('\n');

export const novoId = () => [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join('');

// CSV com aspas e quebras de linha dentro das células; separador ; , ou tabulação.
export function lerCSV(texto) {
  texto = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cab = texto.slice(0, (texto + '\n').indexOf('\n'));
  const sep = [';', '\t', ','].sort((a, b) => cab.split(b).length - cab.split(a).length)[0];
  const linhas = [];
  let linha = [], cel = '', aspas = false, n = 1, inicio = 1;
  const fecha = () => { linha.push(cel); if (linha.some((c) => c.trim())) linhas.push({ n: inicio, linha }); linha = []; cel = ''; };
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (c === '\n') n++;
    if (aspas) {
      if (c !== '"') cel += c;
      else if (texto[i + 1] === '"') { cel += '"'; i++; } else aspas = false;
    } else if (c === '"' && !cel.trim()) { aspas = true; cel = ''; }
    else if (c === sep) { linha.push(cel); cel = ''; }
    else if (c === '\n') { fecha(); inicio = n; }
    else cel += c;
  }
  fecha();
  if (aspas) throw new Error('Há aspas abertas e não fechadas no arquivo.');
  return linhas;
}

// Outros nomes aceitos para as disciplinas. Com mais de uma opção, a pessoa precisa escolher.
const APELIDOS = {
  linguaportuguesa: ['portugues'], linguainglesa: ['ingles'],
  raciociniologico: ['rlm'], raciociniologicomatematico: ['rlm'], matematica: ['rlm'],
  direitoadministrativo: ['direito'], direitocomercial: ['direito'], direitoempresarial: ['direito'], direitopenal: ['direito'],
  macroeconomia: ['macro'], microeconomia: ['micro'],
  estatistica: ['econometria', 'dados-estatistica'],
};

// Devolve {id, original} ou {erro}.
function acharAssunto(edital, disciplina, assunto) {
  const nd = normalizar(disciplina), na = normalizar(assunto);
  const porId = edital.disciplinas.flatMap((d) => [d, ...d.assuntos]).find((x) => x.id === assunto.trim().toLowerCase());
  if (porId) return { id: porId.id };
  const exata = edital.disciplinas.filter((x) => normalizar(x.id) === nd || normalizar(x.nome) === nd);
  const possiveis = exata.length ? exata : edital.disciplinas.filter((x) => Object.hasOwn(APELIDOS, nd) && APELIDOS[nd].includes(x.id));
  const doAssunto = (d) => na && d.assuntos.find((x) => x.id === `${d.id}.${assunto.trim()}` || normalizar(x.nome) === na || normalizar(x.nome.split(': ').pop()) === na);
  // Com mais de uma, o nome do assunto decide, se só uma delas o tiver; o número, não, porque cada uma tem a sua contagem.
  const comAssunto = /^\s*\d+\s*$/.test(assunto) ? [] : possiveis.filter(doAssunto);
  const [d, ...outras] = comAssunto.length === 1 ? comAssunto : possiveis;
  if (!d) return { erro: `disciplina "${disciplina}" não está no edital` };
  if (outras.length) return { erro: `"${disciplina}" existe em mais de um perfil; na coluna disciplina, escreva ${[d, ...outras].map((x) => `${x.id} (${x.nome}, perfil ${edital.perfis[x.perfis[0]]})`).join(' ou ')}` };
  const a = doAssunto(d);
  return a ? { id: a.id } : { id: d.id, original: assunto.trim() };
}

const COLUNAS = ['disciplina', 'assunto', 'banca', 'ano', 'prova', 'fonte', 'texto_apoio', 'enunciado', 'A', 'B', 'C', 'D', 'E', 'gabarito', 'gabarito_oficial', 'comentario'];

// Converte o CSV em questões. `conhecidas` são as impressões das que já existem.
export function importarCSV(texto, edital, conhecidas, autor) {
  const [cab, ...linhas] = lerCSV(texto);
  if (!cab) throw new Error('Arquivo vazio.');
  const col = new Map(cab.linha.map((c, i) => [normalizar(c), i]));
  const faltam = ['disciplina', 'enunciado', 'gabarito'].filter((c) => !col.has(c));
  if (faltam.length) throw new Error(`Faltam as colunas: ${faltam.join(', ')}.`);
  const aceitas = new Set(COLUNAS.map(normalizar));
  const estranhas = cab.linha.filter((c, i) => c.trim() && (!aceitas.has(normalizar(c)) || col.get(normalizar(c)) !== i));
  if (estranhas.length) throw new Error(`Colunas desconhecidas ou repetidas: ${estranhas.join(', ')}. Nada foi importado. Os nomes aceitos são: ${COLUNAS.join(', ')}.`);
  const vistas = new Set(conhecidas);
  const boas = [], recusadas = [];
  for (const { n, linha } of linhas) {
    const v = (c) => (linha[col.get(normalizar(c))] ?? '').trim();
    const recusar = (motivo) => recusadas.push({ linha: n, motivo, trecho: v('enunciado').slice(0, 80) });
    const achado = acharAssunto(edital, v('disciplina'), v('assunto'));
    if (achado.erro) { recusar(achado.erro); continue; }
    if (linha.some((c, i) => c.trim() && !cab.linha[i]?.trim())) { recusar('há texto fora das colunas; confira as aspas e os separadores'); continue; }
    let alternativas = Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map((l) => [l, v(l)]).filter(([, t]) => t));
    let g = normalizar(v('gabarito')).toUpperCase();
    if (!Object.keys(alternativas).length && /^(C|E|CERTO|ERRADO)$/.test(g)) { alternativas = { C: 'Certo', E: 'Errado' }; g = g[0]; }
    if (v('ano') && !/^\d{4}$/.test(v('ano'))) { recusar(`ano "${v('ano')}" inválido`); continue; }
    const q = {
      id: novoId(), assuntos: [achado.id],
      ...(achado.original && { assunto_original: achado.original }),
      banca: v('banca'), ano: v('ano') ? +v('ano') : null, prova: v('prova'), fonte: v('fonte'),
      texto_apoio: v('texto_apoio'), enunciado: v('enunciado'), alternativas,
      gabarito: /^(|ANULADA|X)$/.test(g) ? null : g,
      gabarito_oficial: /^(s|sim|1|true|x)$/i.test(v('gabarito_oficial')),
      comentario: v('comentario'), incluida_por: autor,
    };
    const erros = validar(q, edital);
    if (erros.length) { recusar(erros.join('; ')); continue; }
    const imp = impressao(q);
    if (vistas.has(imp)) { recusar('repetida'); continue; }
    vistas.add(imp);
    boas.push(q);
  }
  return { boas, recusadas };
}
