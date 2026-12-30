// Leitura e gravação do repositório privado de dados pela API do GitHub.
// Em localhost a mesma API é imitada por ferramentas/local.py sobre a pasta dados/.

import { TETO_FIGURA, caminhoDaFigura, idDe, instante, medirFigura } from './nucleo.js';

export const REPO = 'bora-estudar/concurso-dados';
export const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const API = LOCAL ? '/api' : 'https://api.github.com';

let arvore = new Map(); // caminho -> sha
let pesos = new Map(); // caminho -> bytes

// status 0: sem conexão. semAcesso: a chave é válida, mas não alcança o repositório.
export class ErroAPI extends Error {
  constructor(status, gravando) {
    const semAcesso = status === 403 || status === 404;
    super(status === 0 ? 'Sem conexão com o GitHub.'
      : status === 401 ? 'A chave não foi aceita.'
      : status === 429 ? 'O GitHub pediu para esperar um pouco.'
      : semAcesso ? (gravando ? 'Sua chave não tem permissão para gravar.' : 'Sua chave não abre as questões do grupo.')
      : `O GitHub respondeu com o erro ${status}.`);
    Object.assign(this, { status, semAcesso });
  }
}

// Só ficam os caracteres que uma chave pode ter: some o que vier junto ao colar (aspas, espaços, quebras de linha).
export const guardarToken = (t) => localStorage.setItem('token', t.replace(/\W/g, ''));

async function pedir(caminho, { metodo = 'GET', corpo, cru } = {}) {
  const token = localStorage.getItem('token');
  const r = await fetch(API + caminho, {
    method: metodo,
    cache: 'no-store',
    headers: {
      Accept: cru ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(corpo && { 'Content-Type': 'application/json' }),
    },
    body: corpo && JSON.stringify(corpo),
  }).catch(() => { throw new ErroAPI(0); });
  if (!r.ok) {
    const limite = r.headers.get('x-ratelimit-remaining') === '0' || r.headers.has('retry-after'); // o GitHub usa 403 também para isto
    throw new ErroAPI(limite ? 429 : r.status, metodo !== 'GET');
  }
  return cru ? r.blob() : r.json();
}

export const usuario = async () => (await pedir('/user')).login;

async function lerArvore() {
  const r = await pedir(`/repos/${REPO}/git/trees/main?recursive=1`);
  if (r.truncated) throw new Error('O repositório de dados ficou grande demais para uma leitura só.');
  const arquivos = r.tree.filter((x) => x.type === 'blob');
  arvore = new Map(arquivos.map((x) => [x.path, x.sha]));
  pesos = new Map(arquivos.map((x) => [x.path, x.size]));
}

// O sha identifica o conteúdo: o que já foi baixado nunca precisa ser baixado de novo.
const chaveDe = (sha) => new URL('/conteudo/' + sha, location.origin).href;

const conteudo = async (sha) => (sha ? (await baixar(sha)).text() : '');

async function baixar(sha) {
  const cofre = await caches.open('conteudo');
  const guardado = await cofre.match(chaveDe(sha));
  if (guardado) return guardado.blob();
  const corpo = await pedir(`/repos/${REPO}/git/blobs/${sha}`, { cru: true });
  await cofre.put(chaveDe(sha), new Response(corpo));
  return corpo;
}

// Por que a figura não pode ser mostrada, pelo que a última leitura já disse; '' se parece boa.
export function problemaDaFigura(nome) {
  const caminho = caminhoDaFigura(nome), peso = pesos.get(caminho);
  return !arvore.has(caminho) ? 'o arquivo não está no repositório'
    : peso > TETO_FIGURA ? `o arquivo tem ${Math.ceil(peso / 1000)} KB e o teto é ${TETO_FIGURA / 1000} KB` : '';
}

// Devolve {imagem, largura, altura} ou lança o motivo. `denovo`: relê a lista de arquivos, porque a figura pode ter chegado depois.
export async function figura(nome, denovo) {
  if (denovo && problemaDaFigura(nome)) await lerArvore();
  const problema = problemaDaFigura(nome);
  if (problema) throw new Error(problema);
  const bytes = new Uint8Array(await (await baixar(arvore.get(caminhoDaFigura(nome)))).arrayBuffer());
  return { ...medirFigura(bytes), imagem: new Blob([bytes], { type: 'image/webp' }) };
}

const RESPOSTAS = /^progresso\/([A-Za-z0-9-]+)\/\d{4}-\d\d\.jsonl$/;
const QUESTOES = /^questoes\/[\w.-]+\.json$/;

// Tudo o que vem do repositório é tratado como dado não confiável; quem chama valida cada item.
export async function carregar(u) {
  await lerArvore();
  const problemas = [], questoes = [], respostas = [];
  await Promise.all([...arvore.keys()].map(async (caminho) => {
    const m = caminho.match(RESPOSTAS);
    if (!m && !QUESTOES.test(caminho)) return;
    const texto = await conteudo(arvore.get(caminho));
    // Um a um: push(...lista) estoura a pilha com um arquivo muito grande.
    if (m) for (const r of lerRespostas(texto, m[1])) respostas.push(r);
    else {
      try {
        const lista = JSON.parse(texto);
        if (!Array.isArray(lista)) throw 0;
        for (const q of lista) questoes.push({ q, caminho });
      } catch { problemas.push(`${caminho}: não é uma lista JSON válida`); }
    }
  }));
  for (const k of chavesPendentes(u)) if (!vale({ u, em: emDe(u, k) })) localStorage.removeItem(k);
  const cofre = await caches.open('conteudo');
  const uso = new Set([...arvore.values()].map(chaveDe));
  for (const p of await cofre.keys()) if (!uso.has(p.url)) await cofre.delete(p);
  return { questoes, respostas, problemas };
}

// Zerar grava a linha {"zerado": instante}: as respostas da pessoa até esse instante deixam de contar, venham de que arquivo,
// aparelho ou leitura vierem. Aqui fica o último de cada pessoa, que nunca volta atrás.
const zerados = new Map();
export const zeradoEm = (u) => zerados.get(u) ?? 0;
export const vale = ({ u, em }) => (instante(em)?.t ?? 0) > zeradoEm(u);

const lerLinha = (l) => { try { return JSON.parse(l) ?? {}; } catch { return {}; } };
// Um {zerado} mais de 1 dia à frente vem de relógio errado ou de linha estragada: ignorado, para não anular o que ainda será respondido.
const quandoZerou = ({ zerado }) => { const t = instante(zerado)?.t ?? 0; return t > Date.now() + 864e5 ? 0 : t; };

// O autor vem da pasta, nunca de dentro do arquivo.
function lerRespostas(texto, u) {
  return texto.split('\n').flatMap((l) => {
    const lida = lerLinha(l), { q, r, em } = lida;
    zerados.set(u, Math.max(zeradoEm(u), quandoZerou(lida)));
    return typeof q === 'string' && typeof r === 'string' && instante(em) ? [{ u, q, r, em }] : [];
  });
}

const base64 = (texto) => {
  let s = '';
  for (const b of new TextEncoder().encode(texto)) s += String.fromCharCode(b);
  return btoa(s);
};

// Lê, muda e grava um arquivo. Se alguém gravou no meio, relê e refaz: nada é sobrescrito às cegas.
export async function atualizar(caminho, mudar, mensagem) {
  for (let tentativa = 1; ; tentativa++) {
    const sha = arvore.get(caminho); // o mesmo sha na leitura e na gravação, ainda que a árvore seja relida no meio
    const antes = await conteudo(sha);
    const depois = mudar(antes);
    if (depois === antes) return;
    try {
      const r = await pedir(`/repos/${REPO}/contents/${caminho}`, {
        metodo: 'PUT',
        corpo: { message: mensagem, content: base64(depois), branch: 'main', ...(sha && { sha }) },
      });
      arvore.set(caminho, r.content.sha);
      await (await caches.open('conteudo')).put(chaveDe(r.content.sha), new Response(depois));
      return;
    } catch (e) {
      if (![409, 422].includes(e.status) || tentativa === 4) throw e;
      await new Promise((ok) => setTimeout(ok, 200 * tentativa * (1 + Math.random())));
      await lerArvore();
    }
  }
}

// ---------- Respostas: primeiro no aparelho, depois no repositório ----------

const prefixo = (u) => `resposta:${u}:`;
const chavesPendentes = (u) => Object.keys(localStorage).filter((k) => k.startsWith(prefixo(u)));
const emDe = (u, k) => k.slice(prefixo(u).length, k.lastIndexOf(':'));

export const pendentes = (u) => chavesPendentes(u).map((k) => ({ u, ...JSON.parse(localStorage.getItem(k)) }));

const chaveDaPendente = ({ u, q, em }) => prefixo(u) + em + ':' + q;
export function registrar({ u, q, r, em }) {
  localStorage.setItem(chaveDaPendente({ u, q, em }), JSON.stringify({ q, r, em }));
}

let envio = Promise.resolve();
export const enviar = (u) => (envio = envio.catch(() => {}).then(async () => {
  // Lidas de uma vez: outra aba ou uma releitura pode tirar pendentes daqui durante o envio.
  const todas = chavesPendentes(u).sort().map((k) => ({ k, linha: localStorage.getItem(k), em: emDe(u, k) }));
  for (const mes of new Set(todas.map((p) => p.em.slice(0, 7)))) {
    const doMes = todas.filter((p) => p.em.startsWith(mes));
    await atualizar(`progresso/${u}/${mes}.jsonl`, (texto) => {
      lerRespostas(texto, u); // se outro aparelho zerou, o arquivo diz
      const ja = new Set(texto.split('\n'));
      return texto + doMes.filter((p) => !ja.has(p.linha) && vale({ u, em: p.em })).map((p) => p.linha + '\n').join('');
    }, `respostas de ${u}`);
    doMes.forEach((p) => localStorage.removeItem(p.k));
  }
}));

// Apaga as respostas de u dadas até `em` e as `contadas` (ids), que podem ter data posterior se o relógio de um aparelho estiver
// adiantado. O que veio depois fica: por isso quem tenta de novo repete o mesmo `em`. A primeira gravação já anula tudo de uma
// vez; as outras só limpam os arquivos dos outros meses. Devolve o erro que interrompeu essa limpeza, se houve: o que sobrou não
// conta, e repetir termina o serviço.
export function zerar(u, em, contadas) {
  const linha = JSON.stringify({ zerado: em }) + '\n', corte = instante(em).t;
  const doMes = `progresso/${u}/${em.slice(0, 7)}.jsonl`, mensagem = `${u} zerou as próprias respostas`;
  const fica = (l) => {
    const r = lerLinha(l);
    return quandoZerou(r) > corte || ((instante(r.em)?.t ?? 0) > corte && !contadas.has(idDe({ ...r, u })));
  };
  const limpar = (texto) => linha + texto.split('\n').filter(fica).map((l) => l + '\n').join('');
  const temOQueTirar = (texto) => texto.split('\n').some((l) => l && !fica(l) && !quandoZerou(lerLinha(l)));
  const vez = envio.catch(() => {}).then(async () => { // na fila do envio: um envio em curso termina antes
    await atualizar(doMes, limpar, mensagem);
    lerRespostas(linha, u);
    for (const r of pendentes(u)) if (!vale(r) || contadas.has(idDe(r))) localStorage.removeItem(chaveDaPendente(r));
    try {
      for (const caminho of [...arvore.keys()]) {
        if (caminho !== doMes && caminho.match(RESPOSTAS)?.[1] === u) await atualizar(caminho, (t) => (temOQueTirar(t) ? limpar(t) : t), mensagem);
      }
    } catch (e) { return e; }
  });
  envio = vez;
  return vez;
}

export async function sair() {
  localStorage.clear();
  await caches.delete('conteudo');
}
