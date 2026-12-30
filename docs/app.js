import * as N from './nucleo.js';
import * as D from './dados.js';

const $ = (id) => document.getElementById(id);
const tela = $('tela'), barra = $('barra'), sinal = $('sinal'), falha = $('falha'), anuncio = $('anuncio');

// Cria elementos sem nunca interpretar HTML: textos entram sempre como texto.
function el(nome, props = {}, ...filhos) {
  const e = document.createElement(nome);
  for (const [k, v] of Object.entries(props)) {
    if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...filhos.filter((f) => f !== null && f !== undefined && f !== false));
  return e;
}

// N.partes decide o que é marca, fórmula, figura ou tabela; o resto aparece como texto.
function formatar(destino, texto) {
  const pilha = [destino];
  let codigo = 0; // posição, na pilha, do <pre> ou <code> cujas linhas estão sendo separadas
  for (const p of N.partes(texto)) {
    const topo = pilha[pilha.length - 1];
    if (p.tipo === 'abre') {
      const e = el(p.marca, { className: p.codigo ?? '' });
      topo.append(e);
      pilha.push(e);
      if (p.codigo === 'linhas') { codigo = pilha.length - 1; novaLinha(pilha, codigo); }
    } else if (p.tipo === 'fecha' && codigo && pilha.length === codigo + 2) { // no topo só está a linha: quem fecha é o código
      if (!topo.textContent) topo.remove();
      pilha.length = codigo;
      codigo = 0;
    } else if (p.tipo === 'fecha') pilha.pop();
    else if (codigo) linhasDeCodigo(pilha, codigo, p.texto);
    else topo.append(p.tipo === 'texto' ? p.texto : p.tipo === 'formula' ? formula(p) : p.tipo === 'figura' ? figura(p) : tabela(p));
  }
  return destino;
}

function texto(t, classe = 'texto') {
  const e = formatar(el('div', { className: classe }), t);
  if (e.querySelector('.formula, .tabela, .desenho')) larguras.observe(e);
  return e;
}

// Cada linha do código é um bloco: se não couber, continua mais à direita que o recuo dela, com uma marca que não é do código.
function linhasDeCodigo(pilha, codigo, texto) {
  texto.replaceAll('\t', '    ').split('\n').forEach((t, n) => {
    if (n) novaLinha(pilha, codigo);
    pilha.at(-1).append(t);
    const linha = pilha[codigo + 1];
    linha.style.setProperty('--recuo', Math.min(12, linha.textContent.match(/^\s*/)[0].length));
  });
}
function novaLinha(pilha, codigo) { // as marcas abertas continuam na linha nova
  const marcas = pilha.splice(codigo + 1).slice(1);
  for (const e of [el('span', { className: 'linha' }), ...marcas.map((m) => el(m.localName))]) { pilha.at(-1).append(e); pilha.push(e); }
}

function tabela({ linhas, cabecalho }) {
  const fileira = (l, celula, props) => el('tr', {}, ...l.map((c) => formatar(el(celula, props), c)));
  return el('div', { className: 'tabela' }, el('table', {},
    cabecalho && linhas.length > 0 && el('thead', {}, fileira(linhas[0], 'th', { scope: 'col' })),
    el('tbody', {}, ...linhas.slice(cabecalho ? 1 : 0).map((l) => fileira(l, 'td')))));
}

// Aviso no lugar do que não carregou. Nunca responde a questão, ainda que esteja dentro de uma alternativa.
function falta(mensagem, tentar) {
  return el('span', { className: 'falta', role: 'status' }, mensagem + ' ',
    el('button', { className: 'link', type: 'button', onclick: (e) => { e.stopPropagation(); tentar(); } }, 'Tentar de novo'));
}
const tentarFaltas = () => tela.querySelectorAll('.falta button').forEach((b) => b.click());

// O que carrega depois empurra as alternativas: não deixa o toque cair em outra.
const empurrou = () => { liberado = Math.max(liberado, performance.now() + 300); };

function figura({ nome, descricao }) {
  const lugar = el('span', { className: 'figura' });
  const mostrar = async (denovo) => {
    lugar.replaceChildren(el('span', { className: 'falta' }, 'Carregando a figura…'));
    const faltou = (motivo) => { empurrou(); lugar.replaceChildren(falta(`Falta uma figura aqui${descricao ? ` (${descricao})` : ''}: ${motivo}.`, () => mostrar(true))); };
    try {
      const { imagem, largura, altura } = await D.figura(nome, denovo);
      const criar = () => {
        const src = URL.createObjectURL(imagem), livre = () => URL.revokeObjectURL(src);
        return el('img', { alt: descricao || 'Figura sem descrição', width: largura, height: altura, onload: livre, onerror: () => { livre(); faltou('o arquivo está danificado'); }, src });
      };
      empurrou();
      const ver = (e) => { e.stopPropagation(); ampliar(criar(), largura); };
      // Na alternativa, tocar na figura responde, como no resto dela; ampliar é o botão no canto.
      if (lugar.closest('.alt')) lugar.replaceChildren(criar(), el('button', { className: 'ampliar', type: 'button', ariaLabel: 'Ampliar a figura', onclick: ver }));
      else lugar.replaceChildren(el('button', { type: 'button', ariaLabel: 'Ampliar a figura: ' + (descricao || 'sem descrição'), onclick: ver }, criar()));
    } catch (e) { faltou(e.message.replace(/\.$/, '')); }
  };
  mostrar();
  return lugar;
}

// Ocupa a tela inteira, maior que nela, e rola nos dois sentidos. Fecha com um toque, Esc ou o botão de voltar do Android.
function ampliar(img, largura) {
  img.style.width = `max(min(100%, ${largura * 2.5}px), min(${largura}px, 250vw))`;
  const janela = el('dialog', { id: 'ampliada', ariaLabel: 'Figura ampliada', onclick: () => janela.close(), onclose: () => janela.remove() },
    el('button', { className: 'botao', type: 'button' }, 'Fechar'), el('div', {}, img));
  document.body.append(janela);
  janela.showModal();
}

// ---------- Fórmulas ----------

// O KaTeX só é baixado quando aparece a primeira fórmula. Sem ele, ou se ela for inválida, fica o LaTeX como texto.
const formula = ({ tex, bloco, fonte }) => Object.assign(el('span', { className: bloco ? 'formula bloco' : 'formula' }, fonte), { tex, bloco, fonte });
let katex, tentativas = 0;
function abrirKatex() {
  return katex ??= (async () => {
    const estilo = el('link', { rel: 'stylesheet', href: 'katex/katex.min.css' });
    try {
      await Promise.all([
        import('./katex/katex.min.js' + (tentativas++ ? '?' + tentativas : '')), // há navegador que guarda a falha do endereço
        new Promise((ok, erro) => { estilo.onload = ok; estilo.onerror = erro; document.head.append(estilo); })]);
      return self.katex;
    } catch (e) { katex = null; estilo.remove(); throw e; }
  })();
}
const OPCOES = { throwOnError: true, strict: 'ignore', trust: false, maxSize: 20, maxExpand: 1000 };

async function desenharFormulas(onde) {
  const lista = [...onde.querySelectorAll('.formula')];
  if (!lista.length) return;
  let k;
  try { k = await abrirKatex(); } catch {
    empurrou();
    const aviso = falta('As fórmulas não carregaram e aparecem em código.', () => { aviso.remove(); desenharFormulas(onde); });
    return onde.prepend(aviso);
  }
  empurrou();
  let soma = 0;
  for (const f of lista) {
    try {
      if (N.problemaDaFormula(f.tex, soma += f.tex.length)) throw 0;
      k.render(f.tex, f, { ...OPCOES, displayMode: f.bloco });
    } catch { f.textContent = f.fonte; f.classList.add('invalida'); }
  }
  medir(onde);
}

// Fórmula no meio da frase quebra entre os termos. Se um termo sozinho não couber, ela vai para uma linha própria, que rola.
// O que rola avisa que continua: em celular a barra de rolagem não aparece, e o corte passaria por fim do texto.
function medir(onde) {
  // Primeiro lê tudo, depois muda: alternar os dois refaz o cálculo da página a cada fórmula.
  const marcarTodos = (seletor, classe, teste) => [...onde.querySelectorAll(seletor)].map((e) => [e, teste(e)]).forEach(([e, sim]) => e.classList.toggle(classe, sim));
  marcarTodos('.formula:not(.bloco, .invalida)', 'larga', (f) => {
    const cabe = f.closest('div')?.clientWidth;
    return !f.closest('table') && [...f.querySelectorAll('.katex-base')].some((b) => b.offsetWidth > cabe);
  });
  marcarTodos('.tabela, .desenho, .formula.bloco, .formula.larga', 'rola', (c) => c.scrollWidth > c.clientWidth + 1);
  marcarTodos('.tabela', 'alta', (c) => c.scrollHeight > c.clientHeight + 1);
  // Primeira coluna que tomaria quase metade da largura não fica fixa: sobraria pouco para o resto.
  marcarTodos('.tabela', 'fixa', (c) => c.querySelector('tr > *')?.offsetWidth <= c.clientWidth * .45);
}
const larguras = new ResizeObserver((caixas) => requestAnimationFrame(() => caixas.forEach((c) => medir(c.target))));
document.fonts.addEventListener('loadingdone', () => medir(tela)); // as fontes das fórmulas chegam depois e mudam as larguras

// O que não impede de gravar, mas aparece errado ou incompleto para o grupo.
async function conferir(q) {
  const lista = N.avisos(q), partes = N.partesDe(q);
  for (const p of partes) if (p.tipo === 'figura' && D.problemaDaFigura(p.nome)) lista.push(`figura "${p.nome}": ${D.problemaDaFigura(p.nome)}`);
  const formulas = partes.filter((p) => p.tipo === 'formula');
  if (formulas.length) {
    try {
      const k = await abrirKatex();
      let soma = 0;
      for (const f of formulas) {
        const problema = N.problemaDaFormula(f.tex, soma += f.tex.length);
        try { if (!problema) k.renderToString(f.tex, { ...OPCOES, displayMode: f.bloco }); else throw 0; } catch { lista.push(`fórmula com erro${problema && ` (${problema})`}: ${f.fonte.slice(0, 80)}`); }
      }
    } catch { lista.push('as fórmulas não puderam ser conferidas agora'); }
  }
  return [...new Set(lista)];
}

// ---------- Estado ----------

let edital, u, questoes = new Map(), arquivoDe = new Map(), respostas = [], estado, problemas = [];
const nomes = new Map(); // de disciplinas e assuntos; nome que se repete no edital leva o perfil
const filtros = JSON.parse(localStorage.getItem('filtros') ?? '{}');

let carregadoEm = 0;
// Questões puladas ou respondidas há pouco não voltam à fila; depois de algumas horas, podem voltar.
let vistas = new Map();
const vista = (id) => Date.now() - vistas.get(id) < N.VALIDADE;

const hoje = () => respostas.filter((r) => r.u === u && N.diasAte(Date.parse(r.em)) === 0);

function prazo(ms) {
  const d = N.diasAte(ms);
  return d <= 0 ? 'hoje' : d === 1 ? 'amanhã' : `em ${d} dias`;
}

const dentro = () => !$('abas').hidden; // as telas só existem depois de tudo carregado

async function abrir() {
  edital ??= await (await fetch('edital.json')).json();
  for (const d of edital.disciplinas) {
    for (const x of [d, ...d.assuntos]) nomes.set(x.id, x.nome);
    if (edital.disciplinas.some((x) => x !== d && x.nome === d.nome)) nomes.set(d.id, `${d.nome} (perfil ${edital.perfis[d.perfis[0]]})`);
  }
  u = await D.usuario();
  await recarregar();
}

async function recarregar() {
  const r = await D.carregar(u);
  problemas = r.problemas;
  questoes = new Map(); arquivoDe = new Map();
  for (const { q, caminho } of r.questoes) {
    const erros = N.validar(q, edital);
    if (!erros.length && questoes.has(q.id)) erros.push('id repetido');
    if (erros.length) problemas.push(`${caminho}: ${typeof q?.enunciado === 'string' ? q.enunciado.slice(0, 60) : 'item ilegível'} — ${erros.join('; ')}`);
    else {
      questoes.set(q.id, q); arquivoDe.set(q.id, caminho);
      for (const p of N.partesDe(q)) if (p.tipo === 'figura' && D.problemaDaFigura(p.nome)) problemas.push(`${caminho}: ${q.enunciado.slice(0, 60)} — figura "${p.nome}": ${D.problemaDaFigura(p.nome)}`);
    }
  }
  // As que já estão na memória ficam: uma pode ter sido enviada enquanto a leitura acontecia. Saem as que alguém zerou.
  respostas = N.unir(r.respostas, D.pendentes(u), respostas).filter(D.vale);
  estado = N.calcular(questoes, respostas);
  carregadoEm = Date.now();
  if (dentro()) mostrarSinal(); // a leitura descarta pendentes que outro aparelho zerou
}

// Traz o que mudou em outros aparelhos se a última leitura já venceu; enquanto isso, a tela continua em uso. A questão que está na tela não é trocada.
let renovando = false;
async function renovar() {
  if (!dentro() || renovando || !N.desatualizada(carregadoEm, telaAtual())) return;
  renovando = true;
  try { await recarregar(); if (dentro()) redesenhar(); } catch (e) {
    if (e.status === 401 && dentro()) entrar('O acesso expirou. Suas respostas estão guardadas neste aparelho.');
  } finally { renovando = false; } // sem conexão, tenta de novo na próxima volta, aba ou questão
}

function redesenhar() {
  const nome = telaAtual();
  if (nome === 'grupo') grupo();
  if (nome !== 'estudar' || (atual && !aberta)) return;
  const mudou = !atual || JSON.stringify(atual) !== JSON.stringify(questoes.get(atual.id));
  if (mudou) estudar(tela.querySelector('.filtros')?.open); else barraDeEstudo();
}

// ---------- Envio das respostas ----------

const ESPERA = 6e4;
let relogio, espera = ESPERA;
function agendarEnvio(ms = 30_000) {
  clearTimeout(relogio);
  relogio = setTimeout(enviarAgora, ms);
}
async function enviarAgora() {
  clearTimeout(relogio);
  if (!u) return;
  try {
    await D.enviar(u);
    if (!u) return;
    espera = ESPERA;
    falha.hidden = true;
    mostrarSinal();
  } catch (e) {
    if (!u) return;
    if (e.status === 401) return entrar('O acesso expirou. Suas respostas estão guardadas neste aparelho.');
    mostrarSinal();
    liberado = Math.max(liberado, performance.now() + 300); // o aviso empurra a questão: não deixa o toque cair em outra alternativa
    falha.hidden = false;
    falha.replaceChildren(`${e.message} As respostas estão guardadas neste aparelho; nova tentativa em ${espera / 6e4} min. `,
      e.semAcesso && !D.LOCAL ? el('button', { className: 'link', type: 'button', onclick: () => entrar() }, 'Usar outra chave') : '');
    agendarEnvio(espera);
    espera = Math.min(espera * 2, 16 * ESPERA);
  }
}
function mostrarSinal() {
  const n = D.pendentes(u).length;
  sinal.hidden = false;
  sinal.textContent = n ? `Enviar ${n}` : 'Salvo';
}
sinal.onclick = async () => { await enviarAgora(); };
document.addEventListener('visibilitychange', () => {
  if (document.hidden) enviarAgora();
  else if (dentro()) { redesenhar(); renovar(); }
});
addEventListener('online', () => { tentarFaltas(); enviarAgora(); renovar(); });

// ---------- Estudar ----------

const MODOS = { recomendadas: 'Recomendadas', erradas: 'Que errei', todas: 'Todas, ao acaso' };

const opcao = ([v, t]) => el('option', { value: v }, t);
const opcoesPorPerfil = (disciplinas, rotulo) => N.porPerfil(edital, disciplinas).map((g) => el('optgroup', { label: g.nome }, ...g.disciplinas.map((d) => opcao([d.id, rotulo(d)]))));

function seletor(rotulo, chave, opcoes) {
  const s = el('select', {}, ...opcoes.map((o) => (Array.isArray(o) ? opcao(o) : o)));
  s.value = filtros[chave] ?? '';
  if (s.selectedIndex < 0) { s.selectedIndex = 0; filtros[chave] = s.value; }
  s.onchange = () => {
    filtros[chave] = s.value;
    if (chave === 'perfil') filtros.disciplina = filtros.assunto = '';
    if (chave === 'disciplina') filtros.assunto = '';
    localStorage.setItem('filtros', JSON.stringify(filtros));
    vistas = new Map();
    atual = null;
    estudar(true);
  };
  return el('label', {}, rotulo, s);
}

function painelFiltros(aberto) {
  const discs = edital.disciplinas.filter((d) => !filtros.perfil || d.perfis.includes(+filtros.perfil));
  const contar = (f) => N.filtrar(questoes, edital, { ...filtros, ...f }).length;
  const d = discs.find((x) => x.id === filtros.disciplina);
  const resumo = [nomes.get(d?.id) ?? 'Todas as disciplinas', filtros.assunto && nomes.get(filtros.assunto), filtros.banca, MODOS[filtros.modo] ?? MODOS.recomendadas];
  return el('details', { className: 'filtros', open: aberto },
    el('summary', {}, resumo.filter(Boolean).join(' · ')),
    el('div', { className: 'campos' },
      seletor('Mostrar', 'modo', Object.entries(MODOS)),
      seletor('Perfil', 'perfil', [['', 'Todos os perfis'], ...Object.entries(edital.perfis)]),
      seletor('Disciplina', 'disciplina', [['', 'Todas'], ...opcoesPorPerfil(discs, (x) => `${x.nome} (${contar({ disciplina: x.id, assunto: '' })})`)]),
      d && seletor('Assunto', 'assunto', [['', 'Todos'], ...d.assuntos.map((a) => [a.id, `${a.nome} (${contar({ assunto: a.id })})`])]),
      seletor('Banca', 'banca', [['', 'Todas'], ...[...new Set([...questoes.values()].map((q) => q.banca).filter(Boolean))].sort().map((b) => [b, b])]),
    ));
}

// atual: a questão na tela. aberta: se ela ainda espera resposta; nesse caso continua a mesma ao trocar de aba e voltar.
let atual, aberta = false, corrigindo, liberado = 0;

const filaAgora = (lista) => N.fila(lista, estado, u, filtros.modo || 'recomendadas').filter((q) => !vista(q.id));

// O toque vale na alternativa inteira; o botão é a letra, porque figura e trecho que rola não funcionam dentro de um botão.
let cartoes = 0;
function cartao(q, aoTocar) {
  const id = `alt-${++cartoes}-`;
  const artigo = el('article', {},
    el('p', { className: 'meta' }, [nomes.get(N.disciplinaDe(q.assuntos[0])), [q.banca, q.ano].filter(Boolean).join(' '), !q.gabarito_oficial && 'gabarito não oficial'].filter(Boolean).join(' · ')),
    q.texto_apoio && el('div', { className: 'apoio' }, texto(q.texto_apoio)),
    texto(q.enunciado),
    el('ul', { className: 'alternativas' }, ...Object.entries(q.alternativas).map(([l, t]) =>
      el('li', { className: 'alt aberta', id: id + l, onclick: () => aoTocar(l) }, el('button', { type: 'button', value: l, 'aria-labelledby': id + l }, l), texto(t, '')))));
  desenharFormulas(artigo);
  return artigo;
}

// Trava as alternativas e mostra a certa (e a escolhida, se foi outra).
function marcar(onde, q, letra) {
  for (const a of onde.querySelectorAll('.alt')) {
    const b = a.querySelector('button');
    b.disabled = true;
    a.classList.remove('aberta');
    const marca = b.value === q.gabarito ? 'certa' : b.value === letra ? 'errada' : '';
    if (marca) { a.classList.add(marca); a.append(el('span', { className: 'marca', ariaLabel: marca, role: 'img' }, marca === 'certa' ? '✓' : '✗')); }
  }
}

function estudar(filtrosAbertos = false) {
  const lista = N.filtrar(questoes, edital, filtros);
  atual = (aberta && atual && lista.find((q) => q.id === atual.id)) || filaAgora(lista)[0];
  aberta = !!atual;
  barra.className = anuncio.textContent = '';
  if (!atual) {
    const voltas = lista.map((q) => N.revisaoDe(estado, u, q.id)?.vence).filter((v) => v && N.diasAte(v) > 0);
    tela.replaceChildren(painelFiltros(filtrosAbertos), el('div', { className: 'vazio' },
      el('p', {}, lista.length ? 'Nada mais por aqui agora.' : 'Nenhuma questão com esses filtros.'),
      voltas.length > 0 && el('p', {}, `Próxima revisão ${prazo(Math.min(...voltas))}.`),
      vistas.size > 0 && el('button', { className: 'botao leve', type: 'button', onclick: () => { vistas = new Map(); estudar(); } }, 'Ver as puladas')));
    barra.hidden = true;
    return;
  }
  const q = atual;
  liberado = performance.now() + 300; // evita que um toque duplo em "Próxima" responda a questão seguinte
  const artigo = cartao(q, responder);
  artigo.append(el('div', { id: 'depois' }));
  tela.replaceChildren(painelFiltros(filtrosAbertos), artigo);
  barraDeEstudo();
}

function barraDeEstudo() {
  const h = hoje(), vencidas = filaAgora(N.filtrar(questoes, edital, filtros)).filter((x) => N.venceu(N.revisaoDe(estado, u, x.id))).length;
  mostrarBarra(el('p', {}, `Hoje: ${h.length} · ${h.filter((r) => r.r === questoes.get(r.q)?.gabarito).length} certas`, el('br'), `${vencidas} para revisar`),
    el('button', { className: 'botao leve', type: 'button', onclick: () => { if (performance.now() > liberado) { vistas.set(atual.id, Date.now()); proxima(); } } }, 'Pular'));
}

function mostrarBarra(...itens) {
  barra.hidden = false;
  barra.replaceChildren(el('div', {}, ...itens));
}

function proxima() {
  aberta = false;
  estudar();
  scrollTo(0, 0);
  tela.focus({ preventScroll: true });
  renovar();
}

function responder(letra) {
  const q = atual;
  // #depois só existe com a questão na tela: fora dela, as teclas não respondem nada.
  if (!aberta || !$('depois') || performance.now() < liberado || !Object.hasOwn(q.alternativas, letra)) return;
  const resposta = { u, q: q.id, r: letra, em: N.carimbo(Math.max(Date.now(), D.zeradoEm(u) + 1)) }; // relógio atrasado: a resposta nova não pode parecer anterior ao zerar
  try { D.registrar(resposta); } catch { alert('Não foi possível guardar a resposta neste aparelho.'); return; }
  aberta = false;
  vistas.set(q.id, Date.now());
  respostas.push(resposta);
  const m = N.aplicar(estado, questoes, resposta);
  marcar(tela, q, letra);
  const dElo = Math.round(m.depois) - Math.round(m.antes);
  $('depois').replaceChildren(
    el('p', { className: 'elo' }, [
      `Sua pontuação em ${nomes.get(N.disciplinaDe(q.assuntos[0]))}: ${Math.round(m.depois)}${dElo ? ` (${dElo > 0 ? '+' : '−'}${Math.abs(dElo)})` : ''}`,
      `questão ${Math.round(N.eloQuestao(estado, q.id))}`].join(' · ')),
    q.comentario ? el('details', { className: 'explicacao' }, el('summary', {}, 'Explicação'), texto(q.comentario)) : '',
    el('p', { className: 'meta' }, [q.assuntos.map((a) => nomes.get(a)).join('; '), q.prova, q.fonte, q.incluida_por && 'incluída por ' + q.incluida_por].filter(Boolean).join(' · ')),
    el('button', { className: 'link', type: 'button', onclick: () => { corrigindo = q; location.hash = 'contribuir'; } }, 'Corrigir esta questão'));
  desenharFormulas($('depois'));
  barra.className = m.certa ? 'acertou' : 'errou';
  const botao = el('button', { className: 'botao', type: 'button', onclick: proxima }, 'Próxima');
  const resultado = m.certa ? 'Certa' : `Errada. É a ${q.gabarito}`;
  mostrarBarra(el('p', {}, el('strong', {}, resultado)), botao);
  anuncio.textContent = resultado;
  botao.focus({ preventScroll: true });
  mostrarSinal();
  agendarEnvio();
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.('select, input, textarea') || $('ampliada')) return;
  const l = e.key.toUpperCase();
  if (/^[A-E]$/.test(l)) responder(l);
});

// ---------- Grupo ----------

const chamar = (p) => (p === u ? 'você' : p);
const materiasAbertas = new Set(); // continuam abertas quando a tela é refeita
let periodo = 'semana';

function grupo() {
  barra.hidden = true;
  // Você e quem já respondeu alguma questão: quem nunca respondeu nada não aparece para os outros.
  const pessoas = [...new Set([u, ...respostas.map((r) => r.u)])].sort((a, b) => a.localeCompare(b));
  const minhas = [...estado.revisoes].filter(([k]) => k.startsWith(u + '|')).map(([, r]) => N.diasAte(r.vence));
  const materias = edital.disciplinas.filter((d) => pessoas.some((p) => estado.pessoas.has(p + '|' + d.id)));
  tela.replaceChildren(
    el('h2', {}, 'Suas revisões'),
    el('p', {}, `${minhas.filter((d) => d <= 0).length} para hoje · ${minhas.filter((d) => d > 0 && d <= 7).length} nos próximos 7 dias`),
    ...(materias.length ? [
      el('h2', {}, 'Ranking geral'), rankingGeral(pessoas),
      el('h2', {}, 'Questões respondidas'), ...volume(pessoas),
      el('h2', {}, 'Por matéria'),
      el('p', { className: 'meta' }, 'Toque na matéria para ver os acertos por assunto.'),
      ...N.porPerfil(edital, materias).flatMap((g) => [el('h3', {}, g.nome), ...g.disciplinas.map((d) => materia(d, pessoas))]),
      el('p', { className: 'meta' }, `Todos começam em ${N.ELO.inicial}. Acertar uma questão difícil vale mais que uma fácil. Só a primeira resposta a cada questão muda a pontuação.`),
    ] : [el('p', { className: 'vazio' }, 'Responda algumas questões e os rankings aparecem aqui.')]));
}

function rankingGeral(pessoas) {
  return el('div', {}, el('table', {},
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Pessoa'), el('th', { scope: 'col' }, 'Pontuação'), el('th', { scope: 'col' }, 'Respondidas'))),
    el('tbody', {}, ...N.rankingGeral(estado, edital, pessoas).map((i) => el('tr', { className: i.u === u ? 'eu' : '' },
      el('th', { scope: 'row' }, `${i.posicao ? i.posicao + 'º' : '–'} ${chamar(i.u)}`), el('td', {}, String(i.pontos ?? '–')), el('td', {}, String(i.respostas)))))),
  el('p', { className: 'meta nota' }, `A pontuação é a média das matérias que caem para todos os perfis (${N.comuns(edital).map((d) => d.nome).join(', ')}), com o peso de cada uma na prova. Matéria não estudada conta ${N.ELO.inicial}; quem não respondeu nenhuma delas fica no fim, sem posição. As respondidas somam todas as matérias, com as revisões.`));
}

function materia(d, pessoas) {
  const acertos = (mapa, id) => el('tr', {}, ...pessoas.map((p) => {
    const c = mapa.get(p + '|' + id);
    return el('td', {}, ...(c ? [`${Math.round(100 * c.certas / c.respostas)}%`, el('small', {}, `de ${c.respostas}`)] : ['–']));
  }));
  const linha = (nome, mapa, id) => el('tbody', {}, el('tr', {}, el('th', { scope: 'rowgroup', colSpan: pessoas.length }, nome)), acertos(mapa, id));
  const tem = (id) => pessoas.some((p) => estado.assuntos.has(p + '|' + id));
  const vistos = d.assuntos.filter((a) => tem(a.id)), faltam = d.assuntos.length - vistos.length;
  return el('details', { className: 'materia', open: materiasAbertas.has(d.id), ontoggle: (e) => { materiasAbertas[e.target.open ? 'add' : 'delete'](d.id); } },
    el('summary', {}, d.nome, el('div', { className: 'ordem' }, ...N.rankingDisciplina(estado, d.id, pessoas).filter((i) => i.posicao).map((i) =>
      el('span', { className: i.u === u ? 'eu' : '' }, `${i.posicao}º ${chamar(i.u)} `, el('b', {}, String(i.pontos)))))),
    el('table', { className: 'colunas' },
      el('thead', {}, el('tr', {}, ...pessoas.map((p) => el('th', { scope: 'col' }, chamar(p))))),
      linha('Toda a matéria', estado.pessoas, d.id),
      ...vistos.map((a) => linha(a.nome, estado.assuntos, a.id)),
      tem(d.id) && linha('Questões sem assunto definido', estado.assuntos, d.id)),
    faltam > 0 && el('p', { className: 'meta nota' }, `Assuntos do edital ainda sem respostas: ${faltam} de ${d.assuntos.length}.`));
}

// Um gráfico pequeno por pessoa, todos na mesma escala e com o número em cada barra: a cor não precisa dizer nada.
const PERIODOS = { semana: ['Por semana', 8, { day: '2-digit', month: '2-digit' }], mes: ['Por mês', 6, { month: 'short' }] };
function volume(pessoas) {
  const lugarDoGrafico = el('div');
  const botoes = Object.entries(PERIODOS).map(([tipo, [nome]]) => el('button', { type: 'button', value: tipo, onclick: () => mostrar(tipo) }, nome));
  const mostrar = (tipo) => {
    periodo = tipo;
    for (const b of botoes) b.setAttribute('aria-pressed', b.value === tipo);
    const [, quantos, formato] = PERIODOS[tipo];
    const { inicios, totais } = N.volume(estado, pessoas, tipo, quantos);
    const maior = Math.max(1, ...[...totais.values()].flat());
    const data = (ms) => new Date(ms).toLocaleDateString('pt-BR', { ...formato, timeZone: 'UTC' }).replace('.', '');
    lugarDoGrafico.replaceChildren(el('table', { className: 'colunas barras' },
      el('thead', {}, el('tr', {}, ...inicios.map((ms, i) => el('th', { scope: 'col' }, i === quantos - 1 ? 'atual' : data(ms))))),
      ...pessoas.map((p) => el('tbody', {}, el('tr', {}, el('th', { scope: 'rowgroup', colSpan: quantos }, chamar(p))),
        el('tr', {}, ...totais.get(p).map((n) => el('td', {}, el('div', {}, String(n), el('i', { style: `height: ${n && Math.max(2, Math.round(48 * n / maior))}px` })))))))),
    el('p', { className: 'meta nota' }, (tipo === 'semana' ? 'Semanas de segunda a domingo; a data é a da segunda-feira. ' : '') + 'Revisões também contam. O volume não entra na pontuação.'));
  };
  mostrar(periodo);
  return [el('div', { className: 'escolha', role: 'group', ariaLabel: 'Período' }, ...botoes), lugarDoGrafico];
}

// ---------- Contribuir ----------

const LETRAS = ['A', 'B', 'C', 'D', 'E'];
const emJSON = (lista) => JSON.stringify(lista, null, 1) + '\n';
// Repetir a mesma gravação não duplica: o que já está no arquivo com o mesmo id é trocado pela versão nova.
const juntar = (novas) => (t) => {
  const lista = t ? JSON.parse(t) : [];
  for (const n of novas) {
    const i = lista.findIndex((x) => x?.id === n.id);
    if (i < 0) lista.push(n); else lista[i] = n;
  }
  return emJSON(lista);
};

// Depois de gravar: relê tudo. Se a leitura falhar, a gravação continua valendo e as questões entram na memória.
async function reler(novas, caminhoDe) {
  try { await recarregar(); return ''; } catch {
    for (const q of novas) { questoes.set(q.id, q); arquivoDe.set(q.id, caminhoDe(q)); }
    estado = N.calcular(questoes, respostas);
    carregadoEm = 0;
    return ' Está salvo, mas não foi possível atualizar a lista agora; ela se atualiza quando a conexão voltar.';
  }
}
const naoGravou = (e) => (e instanceof D.ErroAPI ? `Não foi possível confirmar a gravação. ${e.message} Tente de novo: nada será repetido.` : 'Não foi salva. ' + e.message);

function contribuir(q) {
  barra.hidden = true;
  tela.replaceChildren(
    formulario(q),
    ...(q ? [] : [
      importacao(),
      problemas.length ? el('div', {}, el('h2', {}, 'Questões com problema'), el('ul', { className: 'lista' }, ...problemas.map((p) => el('li', {}, p)))) : '',
      semGabarito(),
      zerarRespostas(),
      D.LOCAL ? '' : el('p', {}, el('button', { className: 'link', type: 'button', onclick: sair }, 'Sair deste aparelho')),
    ]));
}

// Dois toques em lugares diferentes, com uma leitura no meio: ela confere a conexão e dá o número certo de respostas.
function zerarRespostas() {
  const caixa = el('div', { className: 'zerar', ariaLive: 'polite' });
  const botao = (nome, onclick, classe = 'botao leve') => el('button', { className: classe, type: 'button', onclick }, nome);
  // A caixa fica no fim da página e cresce para baixo: o foco e a rolagem vão junto, a não ser que a pessoa já esteja em outro campo.
  const trocar = (novo) => {
    const seguir = [document.body, ...caixa.querySelectorAll('*')].includes(document.activeElement);
    caixa.replaceChildren(novo);
    if (!seguir) return;
    novo.focus({ preventScroll: true });
    novo.scrollIntoView({ block: 'end' }); // os botões ficam à vista mesmo se o aviso for mais alto que a tela
  };
  const mostrar = (paragrafos, ...botoes) => trocar(el('div', { className: 'aviso', tabIndex: -1 }, ...paragrafos.map((t) => el('p', {}, t)), el('div', { className: 'botoes' }, ...botoes)));
  const fechar = () => trocar(botao('Zerar minhas respostas', perguntar, 'link'));
  const quantas = (n) => (n === 1 ? '1 resposta' : `${n} respostas`);

  async function perguntar() {
    const em = N.carimbo(); // o que for respondido daqui em diante, em qualquer aparelho, não é apagado
    mostrar(['Contando suas respostas…']);
    try { await recarregar(); } catch (e) {
      if (e.status === 401) return entrar('O acesso expirou. Nada foi apagado.');
      return mostrar([`${e.message} ${e.status === 0 ? 'Para zerar é preciso estar conectado. ' : ''}Nada foi apagado.`], botao('Fechar', fechar), botao('Tentar de novo', perguntar));
    }
    const contadas = new Set(respostas.filter((r) => r.u === u).map(N.idDe)), n = contadas.size;
    if (!n) return mostrar(['Você não tem respostas para apagar.'], botao('Fechar', fechar));
    const desde = performance.now();
    mostrar([
      `Apagar ${n === 1 ? 'sua única resposta' : `suas ${n} respostas`}? Sua pontuação, suas revisões e sua contagem voltam ao início, em todos os seus aparelhos. Não dá para desfazer por aqui.`,
      'As questões e as respostas dos outros ficam como estão. A pontuação deles pode mudar um pouco, porque a das questões é recalculada sem as suas respostas.',
      ...(D.LOCAL ? [] : ['O histórico do repositório privado do grupo continua guardando as respostas antigas.']),
    ], botao('Cancelar', fechar), botao(`Apagar ${quantas(n)}`, () => { if (performance.now() - desde > 600) apagar(em, contadas); }, 'botao'));
  }

  async function apagar(em, contadas) {
    const n = contadas.size, repetir = () => apagar(em, contadas);
    mostrar(['Apagando…']);
    let sobrou;
    try { sobrou = await D.zerar(u, em, contadas); } catch (e) {
      if (e.status === 401) return entrar('O acesso expirou. Suas respostas não foram apagadas.');
      return mostrar([`Não foi possível confirmar se as respostas foram apagadas. ${e.message} Tente de novo.`], botao('Fechar', fechar), botao('Tentar de novo', repetir));
    }
    respostas = respostas.filter((r) => D.vale(r) && !contadas.has(N.idDe(r)));
    estado = N.calcular(questoes, respostas);
    vistas = new Map();
    carregadoEm = 0; // outro aparelho pode ter respondido no meio: a próxima tela relê
    enviarAgora(); // o que foi respondido durante a espera, e o aviso de falha, se havia
    redesenhar();
    if (!sobrou) mostrar([`Pronto: ${quantas(n)} ${n === 1 ? 'apagada' : 'apagadas'}. Você recomeça do zero.`], botao('Fechar', fechar));
    else mostrar([`Suas respostas já não contam, mas parte delas continua nos arquivos: a limpeza não terminou. ${sobrou.message}`], botao('Fechar', fechar), botao('Terminar de apagar', repetir));
  }

  fechar();
  return caixa;
}

async function sair() {
  if (D.pendentes(u).length && !confirm('Há respostas que ainda não foram enviadas e serão perdidas. Sair mesmo assim?')) return;
  clearTimeout(relogio);
  await D.sair();
  location.reload();
}

function semGabarito() {
  const faltam = [...questoes.values()].filter((q) => !q.gabarito);
  if (!faltam.length) return '';
  return el('div', {}, el('h2', {}, `Sem gabarito (${faltam.length})`),
    el('ul', { className: 'lista' }, ...faltam.slice(0, 30).map((q) =>
      el('li', {}, el('button', { className: 'link', type: 'button', onclick: () => contribuir(q) }, q.enunciado.slice(0, 80))))));
}

function formulario(q) {
  const campo = (rotulo, nome, props = {}) => el('label', {}, rotulo, el(props.rows ? 'textarea' : 'input', { name: nome, ...props, value: String(q?.[nome] ?? '') }));
  const escolha = (rotulo, nome, opcoes, valor) => {
    const s = el('select', { name: nome }, ...opcoes.map((o) => (Array.isArray(o) ? opcao(o) : o)));
    s.value = valor;
    return el('label', {}, rotulo, s);
  };
  const principal = q?.assuntos[0] ?? '';
  const assuntos = (d) => [['', 'Não sei ainda'], ...(edital.disciplinas.find((x) => x.id === d)?.assuntos ?? []).map((a) => [a.id, a.nome])];
  const disc = escolha('Disciplina', 'disciplina', opcoesPorPerfil(edital.disciplinas, (d) => d.nome), N.disciplinaDe(principal) || edital.disciplinas[0].id);
  const ass = escolha('Assunto do edital', 'assunto', assuntos(disc.lastChild.value), principal.includes('.') ? principal : '');
  disc.lastChild.onchange = () => ass.lastChild.replaceChildren(...assuntos(disc.lastChild.value).map(opcao));
  const aviso = el('p', { className: 'aviso', role: 'alert', hidden: true });
  const dizer = (t) => { aviso.hidden = false; aviso.textContent = t; };
  const oficial = el('input', { type: 'checkbox', name: 'gabarito_oficial', checked: q?.gabarito_oficial ?? false });
  const botao = el('button', { className: 'botao' }, q ? 'Salvar correção' : 'Incluir questão');
  // Definidos uma vez por formulário, para que tentar de novo grave a mesma questão no mesmo lugar.
  const id = q?.id ?? N.novoId();
  const caminho = q ? arquivoDe.get(id) : `questoes/${u}-${new Date().toISOString().slice(0, 7)}.json`;
  const conhecidas = new Set([JSON.stringify(q)]); // versões que esta correção pode substituir: a original e as já tentadas

  const previa = el('div', { ariaLive: 'polite' });
  let avisado = '';

  const montar = (form) => {
    const v = Object.fromEntries([...new FormData(form)].map(([k, x]) => [k, x.replace(/\r\n/g, '\n').trim()]));
    return {
      ...q,
      id,
      assuntos: [v.assunto || v.disciplina, ...(q?.assuntos.slice(1) ?? [])],
      banca: v.banca, ano: v.ano ? Number(v.ano) : null, prova: v.prova, fonte: v.fonte,
      texto_apoio: v.texto_apoio, enunciado: v.enunciado,
      alternativas: Object.fromEntries(LETRAS.filter((l) => v[l]).map((l) => [l, v[l]])),
      gabarito: v.gabarito || null, gabarito_oficial: oficial.checked,
      comentario: v.comentario, incluida_por: q?.incluida_por ?? u,
    };
  };
  const ver = async (form) => {
    const nova = montar(form), notas = await conferir(nova);
    const comentario = texto(nova.comentario);
    previa.replaceChildren(notas.length ? el('p', { className: 'aviso' }, `Confira: ${notas.join('; ')}.`) : '', cartao(nova, () => {}), comentario);
    desenharFormulas(comentario);
  };

  return el('form', { onsubmit: async (e) => {
    e.preventDefault();
    const nova = montar(e.target);
    const erros = N.validar(nova, edital);
    if (erros.length) return dizer('Falta corrigir: ' + erros.join('; ') + '.');
    if (!q && [...questoes.values()].some((x) => x.id !== id && N.impressao(x) === N.impressao(nova))) return dizer('Essa questão já está na base.');
    botao.disabled = true;
    const notas = (await conferir(nova)).join('; ');
    if (notas !== avisado) { avisado = notas; botao.disabled = false; if (notas) return dizer(`Confira: ${notas}. Para salvar assim mesmo, toque de novo.`); }
    botao.disabled = true;
    try {
      await D.atualizar(caminho, q ? (t) => {
        const lista = JSON.parse(t), i = lista.findIndex((x) => x.id === id);
        if (i < 0) throw new Error('Essa questão foi removida por outra pessoa.');
        if (!conhecidas.has(JSON.stringify(lista[i]))) throw new Error('Outra pessoa mudou esta questão agora há pouco. Recarregue a página e refaça a correção.');
        conhecidas.add(JSON.stringify(nova));
        lista[i] = nova;
        return emJSON(lista);
      } : juntar([nova]), `${q ? 'corrige' : 'inclui'} questão ${id}`);
      const nota = await reler([nova], () => caminho);
      contribuir();
      tela.prepend(el('p', { className: 'aviso', role: 'status' }, (q ? 'Correção salva.' : 'Questão incluída.') + nota));
      scrollTo(0, 0);
    } catch (erro) { dizer(naoGravou(erro)); botao.disabled = false; }
  } },
  el('h2', {}, q ? 'Corrigir questão' : 'Nova questão'),
  el('div', { className: 'campos' }, disc, ass, campo('Banca', 'banca'), campo('Ano', 'ano', { inputMode: 'numeric', maxLength: 4 }), campo('Prova', 'prova'), campo('Fonte (site ou PDF)', 'fonte')),
  campo('Texto de apoio, se houver', 'texto_apoio', { rows: 3 }),
  campo('Enunciado', 'enunciado', { rows: 5, required: true }),
  ...LETRAS.map((l) => el('label', {}, 'Alternativa ' + l, el('textarea', { name: l, rows: 2, value: q?.alternativas[l] ?? '' }))),
  escolha('Gabarito', 'gabarito', [['', 'Sem gabarito ou anulada'], ...LETRAS.map((l) => [l, l])], q?.gabarito ?? ''),
  el('label', { className: 'marcar' }, oficial, 'Gabarito oficial da banca'),
  campo('Explicação, se quiser', 'comentario', { rows: 3 }),
  el('p', { className: 'meta' }, 'Fórmula em LaTeX: \\(\\frac{a}{b}\\). Tabela: colunas separadas por | entre <tabela> e </tabela>. Figuras são incluídas por quem cuida do grupo.'),
  aviso, el('div', { className: 'botoes' }, el('button', { className: 'botao leve', type: 'button', onclick: (e) => ver(e.target.form) }, 'Ver como fica'), botao), previa);
}

function importacao() {
  const saida = el('div', { ariaLive: 'polite' });
  const arquivo = el('input', { type: 'file', accept: '.csv,text/csv', onchange: async () => {
    const f = arquivo.files[0];
    if (!f) return;
    try {
      const bytes = await f.arrayBuffer();
      let t;
      try { t = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { t = new TextDecoder('windows-1252').decode(bytes); }
      const { boas, recusadas } = N.importarCSV(t, edital, [...questoes.values()].map(N.impressao), u);
      const cont = (f2) => boas.filter(f2).length;
      const lote = new Date().toISOString().slice(0, 19).replace(/\D/g, '');
      const caminhoDe = (q) => `questoes/importacao-${lote}-${u}-${Math.floor(boas.indexOf(q) / 100) + 1}.json`; // 100 por arquivo: a API lê até 1 MB com folga
      const aviso = el('p', { className: 'aviso', hidden: true });
      const botao = el('button', { className: 'botao', type: 'button', disabled: !boas.length, onclick: async () => {
        botao.disabled = true;
        try {
          for (let i = 0; i < boas.length; i += 100) {
            const parte = boas.slice(i, i + 100);
            await D.atualizar(caminhoDe(parte[0]), juntar(parte), `importa ${parte.length} questões`);
          }
          const nota = await reler(boas, caminhoDe);
          saida.replaceChildren(el('p', { className: 'aviso' }, `${boas.length} questões incluídas.${nota}`));
        } catch (e) { aviso.hidden = false; aviso.textContent = naoGravou(e); botao.disabled = false; }
      } }, `Incluir ${boas.length}`);
      const exemplo = boas[0] && cartao(boas[0], () => {});
      if (exemplo) marcar(exemplo, boas[0]);
      const notas = (await Promise.all(boas.map(async (q) => (await conferir(q)).map((n) => `${q.enunciado.slice(0, 60)}: ${n}`)))).flat();
      const certoErrado = cont((q) => q.alternativas.C === 'Certo' && !q.alternativas.A);
      saida.replaceChildren(
        el('p', {}, `${boas.length} prontas, ${recusadas.length} recusadas. ${cont((q) => !q.gabarito)} sem gabarito, ${cont((q) => !q.assuntos[0].includes('.'))} sem assunto do edital${certoErrado ? `, ${certoErrado} de Certo ou Errado` : ''}.`),
        recusadas.length ? el('ul', { className: 'lista' }, ...recusadas.slice(0, 50).map((r) => el('li', {}, `Linha ${r.linha}: ${r.motivo}. ${r.trecho}`))) : '',
        notas.length ? el('p', {}, `${notas.length} avisos nas prontas:`) : '',
        notas.length ? el('ul', { className: 'lista' }, ...notas.slice(0, 50).map((n) => el('li', {}, n))) : '',
        exemplo ? el('h2', {}, 'Confira a primeira') : '', exemplo ?? '',
        aviso, botao);
    } catch (e) { saida.replaceChildren(el('p', { className: 'aviso' }, e.message)); }
  } });
  return el('div', {}, el('h2', {}, 'Importar planilha'),
    el('p', { className: 'meta' }, 'Arquivo CSV no formato do ', el('a', { href: 'modelo.csv', download: 'modelo.csv' }, 'modelo'), '. Você confere antes de incluir.'),
    arquivo, saida);
}

// ---------- Entrada e navegação ----------

function entrar(aviso) {
  u = undefined; // nada é enviado nem relido até a pessoa entrar
  clearTimeout(relogio);
  $('abas').hidden = sinal.hidden = barra.hidden = falha.hidden = true;
  if (location.hash === '#chave') return comoConseguir();
  const campo = el('input', { type: 'password', autocomplete: 'off', required: true });
  tela.replaceChildren(el('h2', {}, 'Entrar'), aviso ? el('p', { className: 'aviso', role: 'alert' }, aviso) : '',
    el('form', { onsubmit: async (e) => { e.preventDefault(); D.guardarToken(campo.value); await iniciar(); } },
      el('label', {}, 'Sua chave de acesso ao grupo', campo),
      el('p', { className: 'meta' }, 'É um código só seu, que abre as questões e guarda suas respostas. Você cola uma vez em cada aparelho.'),
      el('button', { className: 'botao' }, 'Entrar'),
      el('a', { className: 'link', href: '#chave' }, 'Como conseguir a minha chave'),
      !aviso && localStorage.getItem('token') && el('button', { className: 'link', type: 'button', onclick: iniciar }, 'Voltar')));
}

function comoConseguir() {
  const [dono, repo] = D.REPO.split('/');
  const criar = `https://github.com/settings/personal-access-tokens/new?name=concurso&target_name=${dono}&contents=write&expires_in=130`;
  tela.replaceChildren(el('h2', {}, 'Como conseguir a chave'),
    el('ol', { className: 'passos' },
      el('li', {}, 'As questões ficam no GitHub, um site gratuito. Crie uma conta nele e avise quem cuida do grupo, para receber o convite.'),
      el('li', {}, 'Aceite o convite, que chega por e-mail e vale 7 dias. Se o prazo passou, peça outro a quem cuida do grupo.'),
      el('li', {}, 'Abra a ', el('a', { href: criar, target: '_blank', rel: 'noopener' }, 'página de criação da chave'), ', que já vem quase toda preenchida.'),
      el('li', {}, `Em "Repository access", escolha "Only select repositories" e marque só ${repo}.`),
      el('li', {}, 'Toque em "Generate token" e copie o código que aparece.'),
      el('li', {}, 'Volte aqui e cole. Se não abrir, espere quem cuida do grupo aprovar a chave e tente de novo.')),
    el('p', {}, 'A chave é como uma senha: não envie a ninguém.'),
    el('p', { className: 'meta' }, 'Opcional: a ', el('a', { href: 'https://github.com/settings/security', target: '_blank', rel: 'noopener' }, 'verificação em duas etapas'), ' protege melhor a sua conta no GitHub.'),
    el('a', { className: 'link', href: '#estudar' }, 'Voltar'));
}

const TELAS = { estudar: () => estudar(), grupo, contribuir: () => { contribuir(corrigindo); corrigindo = null; } };
const telaAtual = () => (Object.hasOwn(TELAS, location.hash.slice(1)) ? location.hash.slice(1) : 'estudar');
function navegar() {
  const nome = telaAtual();
  for (const a of $('abas').children) a.hash === '#' + nome ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  scrollTo(0, 0);
  TELAS[nome]();
  renovar();
}
addEventListener('hashchange', () => { dentro() ? navegar() : entrar(); });

async function iniciar() {
  try {
    await abrir();
    $('abas').hidden = false;
    mostrarSinal();
    navegar();
    if (D.pendentes(u).length) enviarAgora();
  } catch (e) {
    u = undefined;
    if (e.status === 401) return entrar(localStorage.getItem('token') && 'Essa chave não foi aceita. Confira se copiou o código inteiro.');
    tela.replaceChildren(el('div', { className: 'vazio' }, el('p', {}, 'Não foi possível abrir as questões. ' + (e.message ?? '')),
      e.semAcesso ? el('p', {}, `Primeiro, confira se você aceitou o convite do grupo: ele chega por e-mail e vale 7 dias. Se já aceitou, o mais provável é que quem cuida do grupo ainda não tenha aprovado a chave: espere e tente de novo. Se já aprovou, pode ter faltado marcar ${D.REPO.split('/')[1]} ao criar a chave: crie outra.`) : '',
      el('button', { className: 'botao leve', type: 'button', onclick: iniciar }, 'Tentar de novo'),
      e.semAcesso ? el('p', {}, el('button', { className: 'link', type: 'button', onclick: () => entrar() }, 'Usar outra chave')) : ''));
  }
}
iniciar();
