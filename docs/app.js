import * as N from './nucleo.js';
import * as D from './dados.js';

const $ = (id) => document.getElementById(id);
const tela = $('tela'), barra = $('barra'), sinal = $('sinal');

// Cria elementos sem nunca interpretar HTML: textos entram sempre como texto.
function el(nome, props = {}, ...filhos) {
  const e = document.createElement(nome);
  for (const [k, v] of Object.entries(props)) {
    if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...filhos.filter((f) => f !== null && f !== undefined && f !== false));
  return e;
}

// Formatação permitida nas questões: só estas marcas, sem atributos. O resto aparece como texto.
function formatar(destino, texto) {
  const pilha = [destino];
  for (const p of texto.split(/(<\/?(?:b|i|u|sub|sup|code|pre)>)/)) {
    const m = p.match(/^<(\/?)(b|i|u|sub|sup|code|pre)>$/);
    const topo = pilha[pilha.length - 1];
    if (!m) topo.append(p);
    else if (!m[1]) { const e = el(m[2]); topo.append(e); pilha.push(e); }
    else if (pilha.length > 1 && topo.localName === m[2]) pilha.pop();
    else topo.append(p);
  }
  return destino;
}
const texto = (t, classe = 'texto') => formatar(el('div', { className: classe }), t);

// ---------- Estado ----------

let edital, u, questoes = new Map(), arquivoDe = new Map(), respostas = [], estado, problemas = [];
const nomes = new Map();
const filtros = JSON.parse(localStorage.getItem('filtros') ?? '{}');
let vistas = new Set();

const dia = (em) => new Date(em).toLocaleDateString('sv');
const hoje = () => respostas.filter((r) => r.u === u && dia(r.em) === dia(Date.now()));

function prazo(ms) {
  const d = Math.round((ms - Date.now()) / 864e5);
  return d <= 0 ? 'hoje' : d === 1 ? 'amanhã' : `em ${d} dias`;
}

async function abrir() {
  edital ??= await (await fetch('edital.json')).json();
  for (const d of edital.disciplinas) for (const x of [d, ...d.assuntos]) nomes.set(x.id, x.nome);
  u = await D.usuario();
  await recarregar();
}

async function recarregar() {
  const r = await D.carregar();
  problemas = r.problemas;
  questoes = new Map(); arquivoDe = new Map();
  for (const { q, caminho } of r.questoes) {
    const erros = N.validar(q, edital);
    if (!erros.length && questoes.has(q.id)) erros.push('id repetido');
    if (erros.length) problemas.push(`${caminho}: ${typeof q?.enunciado === 'string' ? q.enunciado.slice(0, 60) : 'item ilegível'} — ${erros.join('; ')}`);
    else { questoes.set(q.id, q); arquivoDe.set(q.id, caminho); }
  }
  const vistasR = new Set();
  respostas = [...r.respostas, ...D.pendentes(u)].filter((x) => {
    const k = [x.u, x.em, x.q].join('|');
    return !vistasR.has(k) && vistasR.add(k);
  });
  estado = N.calcular(questoes, respostas);
}

// ---------- Envio das respostas ----------

let relogio;
function agendarEnvio() {
  mostrarSinal();
  clearTimeout(relogio);
  relogio = setTimeout(enviarAgora, 30_000);
}
async function enviarAgora() {
  clearTimeout(relogio);
  if (!u) return;
  try { await D.enviar(u); mostrarSinal(); } catch (e) {
    if (e.status === 401) return entrar('O acesso expirou. Suas respostas estão guardadas neste aparelho.');
    mostrarSinal(true);
  }
}
function mostrarSinal(falhou) {
  const n = D.pendentes(u).length;
  sinal.hidden = false;
  sinal.textContent = n ? (falhou ? `${n} sem enviar` : `Enviar ${n}`) : 'Salvo';
}
sinal.onclick = async () => { await enviarAgora(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) enviarAgora(); });
addEventListener('online', enviarAgora);

// ---------- Estudar ----------

const MODOS = { recomendadas: 'Recomendadas', erradas: 'Que errei', todas: 'Todas, ao acaso' };

function seletor(rotulo, chave, opcoes) {
  const s = el('select', {}, ...opcoes.map(([v, t]) => el('option', { value: v }, t)));
  s.value = filtros[chave] ?? '';
  if (s.selectedIndex < 0) { s.selectedIndex = 0; filtros[chave] = s.value; }
  s.onchange = () => {
    filtros[chave] = s.value;
    if (chave === 'perfil') filtros.disciplina = filtros.assunto = '';
    if (chave === 'disciplina') filtros.assunto = '';
    localStorage.setItem('filtros', JSON.stringify(filtros));
    vistas = new Set();
    estudar(true);
  };
  return el('label', {}, rotulo, s);
}

function painelFiltros(aberto) {
  const discs = edital.disciplinas.filter((d) => !filtros.perfil || d.perfis.includes(+filtros.perfil));
  const contar = (f) => N.filtrar(questoes, edital, { ...filtros, ...f }).length;
  const d = discs.find((x) => x.id === filtros.disciplina);
  const resumo = [d?.nome ?? 'Todas as disciplinas', filtros.assunto && nomes.get(filtros.assunto), filtros.banca, MODOS[filtros.modo] ?? MODOS.recomendadas];
  return el('details', { className: 'filtros', open: aberto },
    el('summary', {}, resumo.filter(Boolean).join(' · ')),
    el('div', { className: 'campos' },
      seletor('Mostrar', 'modo', Object.entries(MODOS)),
      seletor('Perfil', 'perfil', [['', 'Todos os perfis'], ...Object.entries(edital.perfis)]),
      seletor('Disciplina', 'disciplina', [['', 'Todas'], ...discs.map((x) => [x.id, `${x.nome} (${contar({ disciplina: x.id, assunto: '' })})`])]),
      d && seletor('Assunto', 'assunto', [['', 'Todos'], ...d.assuntos.map((a) => [a.id, `${a.nome} (${contar({ assunto: a.id })})`])]),
      seletor('Banca', 'banca', [['', 'Todas'], ...[...new Set([...questoes.values()].map((q) => q.banca).filter(Boolean))].sort().map((b) => [b, b])]),
    ));
}

let atual, corrigindo, liberado = 0;

function estudar(filtrosAbertos = false) {
  const lista = N.filtrar(questoes, edital, filtros);
  const f = N.fila(lista, estado, u, filtros.modo || 'recomendadas').filter((q) => !vistas.has(q.id));
  atual = f[0];
  barra.className = '';
  if (!atual) {
    const voltas = lista.map((q) => N.revisaoDe(estado, u, q.id)?.vence).filter((v) => v > Date.now());
    tela.replaceChildren(painelFiltros(filtrosAbertos), el('div', { className: 'vazio' },
      el('p', {}, lista.length ? 'Nada mais por aqui agora.' : 'Nenhuma questão com esses filtros.'),
      voltas.length > 0 && el('p', {}, `Próxima revisão ${prazo(Math.min(...voltas))}.`),
      vistas.size > 0 && el('button', { className: 'botao leve', type: 'button', onclick: () => { vistas = new Set(); estudar(); } }, 'Ver as puladas')));
    barra.hidden = true;
    return;
  }
  const q = atual;
  liberado = performance.now() + 300; // evita que um toque duplo em "Próxima" responda a questão seguinte
  tela.replaceChildren(painelFiltros(filtrosAbertos), el('article', {},
    el('p', { className: 'meta' }, [nomes.get(N.disciplinaDe(q.assuntos[0])), [q.banca, q.ano].filter(Boolean).join(' '), !q.gabarito_oficial && 'gabarito não oficial'].filter(Boolean).join(' · ')),
    q.texto_apoio && el('div', { className: 'apoio' }, texto(q.texto_apoio)),
    texto(q.enunciado),
    el('ul', { className: 'alternativas' }, ...Object.entries(q.alternativas).map(([l, t]) =>
      el('li', {}, el('button', { className: 'alt', type: 'button', value: l, onclick: () => responder(l) }, el('b', {}, l), texto(t, ''))))),
    el('div', { id: 'depois' })));
  const h = hoje(), vencidas = f.filter((x) => N.revisaoDe(estado, u, x.id)?.vence <= Date.now()).length;
  mostrarBarra(el('p', {}, `Hoje: ${h.length} · ${h.filter((r) => r.r === questoes.get(r.q)?.gabarito).length} certas`, el('br'), `${vencidas} para revisar`),
    el('button', { className: 'botao leve', type: 'button', onclick: () => { if (performance.now() > liberado) { vistas.add(q.id); proxima(); } } }, 'Pular'));
}

function mostrarBarra(...itens) {
  barra.hidden = false;
  barra.replaceChildren(el('div', {}, ...itens));
}

function proxima() {
  estudar();
  scrollTo(0, 0);
  tela.focus({ preventScroll: true });
}

function responder(letra) {
  const q = atual;
  if (!q || performance.now() < liberado || vistas.has(q.id) || !Object.hasOwn(q.alternativas, letra)) return;
  const resposta = { u, q: q.id, r: letra, em: new Date().toISOString() };
  try { D.registrar(resposta); } catch { alert('Não foi possível guardar a resposta neste aparelho.'); return; }
  vistas.add(q.id);
  respostas.push(resposta);
  const m = N.aplicar(estado, questoes, resposta);
  for (const b of tela.querySelectorAll('.alt')) {
    b.disabled = true;
    const marca = b.value === q.gabarito ? 'certa' : b.value === letra ? 'errada' : '';
    if (marca) { b.classList.add(marca); b.append(el('span', { className: 'marca', ariaLabel: marca, role: 'img' }, marca === 'certa' ? '✓' : '✗')); }
  }
  const dElo = Math.round(m.depois) - Math.round(m.antes);
  $('depois').replaceChildren(
    el('p', { className: 'elo' }, [
      `Seu Elo em ${nomes.get(N.disciplinaDe(q.assuntos[0]))}: ${Math.round(m.depois)}${dElo ? ` (${dElo > 0 ? '+' : '−'}${Math.abs(dElo)})` : ''}`,
      `questão ${Math.round(N.eloQuestao(estado, q.id))}`].join(' · ')),
    q.comentario ? el('details', { className: 'explicacao' }, el('summary', {}, 'Explicação'), texto(q.comentario)) : '',
    el('p', { className: 'meta' }, [q.assuntos.map((a) => nomes.get(a)).join('; '), q.prova, q.fonte, q.incluida_por && 'incluída por ' + q.incluida_por].filter(Boolean).join(' · ')),
    el('button', { className: 'link', type: 'button', onclick: () => { corrigindo = q; location.hash = 'contribuir'; } }, 'Corrigir esta questão'));
  barra.className = m.certa ? 'acertou' : 'errou';
  const botao = el('button', { className: 'botao', type: 'button', onclick: proxima }, 'Próxima');
  mostrarBarra(el('p', { role: 'status' }, el('strong', {}, m.certa ? 'Certa' : `Errada. É a ${q.gabarito}`), `volta ${prazo(m.vence)}`), botao);
  botao.focus({ preventScroll: true });
  agendarEnvio();
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || location.hash.slice(1) === 'contribuir' || e.target.matches?.('select, input, textarea')) return;
  const l = e.key.toUpperCase();
  if (/^[A-E]$/.test(l)) responder(l);
});

// ---------- Desempenho ----------

function desempenho() {
  barra.hidden = true;
  const pessoas = [...new Set([u, ...respostas.map((r) => r.u).sort()])];
  const discs = edital.disciplinas.filter((d) => !filtros.perfil || d.perfis.includes(+filtros.perfil));
  const agora = Date.now();
  const minhas = [...estado.revisoes].filter(([k]) => k.startsWith(u + '|')).map(([, r]) => r.vence);
  const linhas = discs.map((d) => [d, pessoas.map((p) => estado.pessoas.get(p + '|' + d.id))]).filter(([, c]) => c.some(Boolean));
  tela.replaceChildren(
    el('h2', {}, 'Revisões'),
    el('p', {}, `${minhas.filter((v) => v <= agora).length} para hoje · ${minhas.filter((v) => v > agora && v <= agora + 7 * 864e5).length} nos próximos 7 dias`),
    el('h2', {}, 'Elo por disciplina'),
    linhas.length ? el('div', { className: 'rolagem' }, el('table', {},
      el('thead', {}, el('tr', {}, el('th', {}, ''), ...pessoas.map((p) => el('th', { scope: 'col' }, p === u ? 'você' : p)))),
      el('tbody', {}, ...linhas.map(([d, cs]) => el('tr', {}, el('th', { scope: 'row' }, d.nome),
        ...cs.map((c) => el('td', {}, ...(c ? [String(Math.round(c.elo)), el('small', {}, `${Math.round(100 * c.certas / c.respostas)}% de ${c.respostas}`)] : ['–']))))))))
      : el('p', { className: 'vazio' }, 'Responda algumas questões e o quadro aparece aqui.'),
    el('p', { className: 'meta' }, `Todos começam em ${N.ELO.inicial}. Acertar uma questão difícil vale mais que uma fácil. Só a primeira resposta a cada questão muda o Elo.`));
}

// ---------- Contribuir ----------

const LETRAS = ['A', 'B', 'C', 'D', 'E'];
const emJSON = (lista) => JSON.stringify(lista, null, 1) + '\n';
const juntar = (novas) => (t) => emJSON([...(t ? JSON.parse(t) : []), ...novas]);

async function gravar(caminho, mudar, mensagem) {
  await D.atualizar(caminho, mudar, mensagem);
  await recarregar();
}

function contribuir(q) {
  barra.hidden = true;
  tela.replaceChildren(
    formulario(q),
    ...(q ? [] : [
      importacao(),
      problemas.length ? el('div', {}, el('h2', {}, 'Questões com problema'), el('ul', { className: 'lista' }, ...problemas.map((p) => el('li', {}, p)))) : '',
      semGabarito(),
      D.LOCAL ? '' : el('p', {}, el('button', { className: 'link', type: 'button', onclick: sair }, 'Sair deste aparelho')),
    ]));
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
    const s = el('select', { name: nome }, ...opcoes.map(([v, t]) => el('option', { value: v }, t)));
    s.value = valor;
    return el('label', {}, rotulo, s);
  };
  const principal = q?.assuntos[0] ?? '';
  const assuntos = (d) => [['', 'Não sei ainda'], ...(edital.disciplinas.find((x) => x.id === d)?.assuntos ?? []).map((a) => [a.id, a.nome])];
  const disc = escolha('Disciplina', 'disciplina', edital.disciplinas.map((d) => [d.id, d.nome]), N.disciplinaDe(principal) || edital.disciplinas[0].id);
  const ass = escolha('Assunto do edital', 'assunto', assuntos(disc.lastChild.value), principal.includes('.') ? principal : '');
  disc.lastChild.onchange = () => ass.lastChild.replaceChildren(...assuntos(disc.lastChild.value).map(([v, t]) => el('option', { value: v }, t)));
  const aviso = el('p', { className: 'aviso', role: 'alert', hidden: true });
  const dizer = (t) => { aviso.hidden = false; aviso.textContent = t; };
  const oficial = el('input', { type: 'checkbox', name: 'gabarito_oficial', checked: q?.gabarito_oficial ?? false });
  const botao = el('button', { className: 'botao' }, q ? 'Salvar correção' : 'Incluir questão');

  return el('form', { onsubmit: async (e) => {
    e.preventDefault();
    const v = Object.fromEntries([...new FormData(e.target)].map(([k, x]) => [k, x.replace(/\r\n/g, '\n').trim()]));
    const nova = {
      ...q,
      id: q?.id ?? N.novoId(),
      assuntos: [v.assunto || v.disciplina, ...(q?.assuntos.slice(1) ?? [])],
      banca: v.banca, ano: v.ano ? Number(v.ano) : null, prova: v.prova, fonte: v.fonte,
      texto_apoio: v.texto_apoio, enunciado: v.enunciado,
      alternativas: Object.fromEntries(LETRAS.filter((l) => v[l]).map((l) => [l, v[l]])),
      gabarito: v.gabarito || null, gabarito_oficial: oficial.checked,
      comentario: v.comentario, incluida_por: q?.incluida_por ?? u,
    };
    const erros = N.validar(nova, edital);
    if (erros.length) return dizer('Falta corrigir: ' + erros.join('; ') + '.');
    if (!q && [...questoes.values()].some((x) => N.impressao(x) === N.impressao(nova))) return dizer('Essa questão já está na base.');
    botao.disabled = true;
    try {
      if (q) {
        await gravar(arquivoDe.get(q.id), (t) => {
          const lista = JSON.parse(t), i = lista.findIndex((x) => x.id === q.id);
          if (i < 0) throw new Error('Essa questão foi removida por outra pessoa.');
          if (JSON.stringify(lista[i]) !== JSON.stringify(q)) throw new Error('Outra pessoa mudou esta questão agora há pouco. Recarregue a página e refaça a correção.');
          lista[i] = nova;
          return emJSON(lista);
        }, `corrige questão ${q.id}`);
      } else await gravar(`questoes/${u}-${new Date().toISOString().slice(0, 7)}.json`, juntar([nova]), `inclui questão ${nova.id}`);
      contribuir();
      tela.prepend(el('p', { className: 'aviso', role: 'status' }, q ? 'Correção salva.' : 'Questão incluída.'));
      scrollTo(0, 0);
    } catch (erro) { dizer('Não foi salva. ' + erro.message); botao.disabled = false; }
  } },
  el('h2', {}, q ? 'Corrigir questão' : 'Nova questão'),
  el('div', { className: 'campos' }, disc, ass, campo('Banca', 'banca'), campo('Ano', 'ano', { inputMode: 'numeric', maxLength: 4 }), campo('Prova', 'prova'), campo('Fonte (site ou PDF)', 'fonte')),
  campo('Texto de apoio, se houver', 'texto_apoio', { rows: 3 }),
  campo('Enunciado', 'enunciado', { rows: 5, required: true }),
  ...LETRAS.map((l) => el('label', {}, 'Alternativa ' + l, el('textarea', { name: l, rows: 2, value: q?.alternativas[l] ?? '' }))),
  escolha('Gabarito', 'gabarito', [['', 'Sem gabarito ou anulada'], ...LETRAS.map((l) => [l, l])], q?.gabarito ?? ''),
  el('label', { className: 'marcar' }, oficial, 'Gabarito oficial da banca'),
  campo('Explicação, se quiser', 'comentario', { rows: 3 }),
  aviso, botao);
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
      const botao = el('button', { className: 'botao', type: 'button', disabled: !boas.length, onclick: async () => {
        botao.disabled = true;
        const lote = new Date().toISOString().slice(0, 16).replace(/\D/g, '');
        let feitas = 0;
        try {
          for (let i = 0; i < boas.length; i += 100) { // arquivos pequenos: a API lê até 1 MB com folga
            const parte = boas.slice(i, i + 100);
            await D.atualizar(`questoes/importacao-${lote}-${u}-${i / 100 + 1}.json`, juntar(parte), `importa ${parte.length} questões`);
            feitas += parte.length;
          }
          await recarregar();
          saida.replaceChildren(el('p', { className: 'aviso' }, `${feitas} questões incluídas.`));
        } catch (e) { saida.append(el('p', { className: 'aviso' }, `Parou depois de ${feitas} questões: ${e.message} Recarregue a página e importe o mesmo arquivo; as já incluídas serão reconhecidas como repetidas.`)); }
      } }, `Incluir ${boas.length}`);
      saida.replaceChildren(
        el('p', {}, `${boas.length} prontas, ${recusadas.length} recusadas. ${cont((q) => !q.gabarito)} sem gabarito, ${cont((q) => !q.assuntos[0].includes('.'))} sem assunto do edital.`),
        recusadas.length ? el('ul', { className: 'lista' }, ...recusadas.slice(0, 50).map((r) => el('li', {}, `Linha ${r.linha}: ${r.motivo}. ${r.trecho}`))) : '',
        botao);
    } catch (e) { saida.replaceChildren(el('p', { className: 'aviso' }, e.message)); }
  } });
  return el('div', {}, el('h2', {}, 'Importar planilha'),
    el('p', { className: 'meta' }, 'Arquivo CSV no formato do ', el('a', { href: 'modelo.csv', download: 'modelo.csv' }, 'modelo'), '. Você confere antes de incluir.'),
    arquivo, saida);
}

// ---------- Entrada e navegação ----------

function entrar(aviso) {
  $('abas').hidden = sinal.hidden = barra.hidden = true;
  const campo = el('input', { type: 'password', autocomplete: 'off', required: true });
  tela.replaceChildren(el('h2', {}, 'Entrar'), aviso && el('p', { className: 'aviso', role: 'alert' }, aviso),
    el('form', { onsubmit: async (e) => { e.preventDefault(); D.guardarToken(campo.value.trim()); await iniciar(); } },
      el('label', {}, 'Chave de acesso do GitHub, só para o repositório de questões', campo),
      el('button', { className: 'botao' }, 'Entrar')));
}

const TELAS = { estudar: () => estudar(), desempenho, contribuir: () => { contribuir(corrigindo); corrigindo = null; } };
function navegar() {
  const nome = Object.hasOwn(TELAS, location.hash.slice(1)) ? location.hash.slice(1) : 'estudar';
  for (const a of $('abas').children) a.hash === '#' + nome ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  scrollTo(0, 0);
  TELAS[nome]();
}
addEventListener('hashchange', () => { if (estado) navegar(); });

async function iniciar() {
  try {
    await abrir();
    $('abas').hidden = false;
    mostrarSinal();
    navegar();
    if (D.pendentes(u).length) enviarAgora();
  } catch (e) {
    if (e.status === 401) return entrar(localStorage.getItem('token') && 'Essa chave não foi aceita.');
    tela.replaceChildren(el('div', { className: 'vazio' }, el('p', {}, 'Não foi possível abrir as questões. ' + (e.message ?? '')),
      el('button', { className: 'botao leve', type: 'button', onclick: iniciar }, 'Tentar de novo')));
  }
}
iniciar();
