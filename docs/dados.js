// Leitura e gravação do repositório privado de dados pela API do GitHub.
// Em localhost a mesma API é imitada por ferramentas/local.py sobre a pasta dados/.

export const REPO = 'DEFINIR-ORGANIZACAO/concurso-dados';
export const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const API = LOCAL ? '/api' : 'https://api.github.com';

let arvore = new Map(); // caminho -> sha

export class ErroAPI extends Error {
  constructor(status, texto) { super(texto); this.status = status; }
}

export const guardarToken = (t) => (t ? localStorage.setItem('token', t) : localStorage.removeItem('token'));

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
  });
  if (!r.ok) throw new ErroAPI(r.status, `O servidor respondeu ${r.status}.`);
  return cru ? r.text() : r.json();
}

export const usuario = async () => (await pedir('/user')).login;

async function lerArvore() {
  const r = await pedir(`/repos/${REPO}/git/trees/main?recursive=1`);
  if (r.truncated) throw new Error('O repositório de dados ficou grande demais para uma leitura só.');
  arvore = new Map(r.tree.filter((x) => x.type === 'blob').map((x) => [x.path, x.sha]));
}

// O sha identifica o conteúdo: o que já foi baixado nunca precisa ser baixado de novo.
const chaveDe = (sha) => new URL('/conteudo/' + sha, location.origin).href;

async function conteudo(caminho) {
  const sha = arvore.get(caminho);
  if (!sha) return '';
  const cofre = await caches.open('conteudo');
  const guardado = await cofre.match(chaveDe(sha));
  if (guardado) return guardado.text();
  const texto = await pedir(`/repos/${REPO}/git/blobs/${sha}`, { cru: true });
  await cofre.put(chaveDe(sha), new Response(texto));
  return texto;
}

const RESPOSTAS = /^progresso\/([A-Za-z0-9-]+)\/\d{4}-\d\d\.jsonl$/;
const QUESTOES = /^questoes\/[\w.-]+\.json$/;

// Tudo o que vem do repositório é tratado como dado não confiável; quem chama valida cada item.
export async function carregar() {
  await lerArvore();
  const problemas = [], questoes = [], respostas = [];
  await Promise.all([...arvore.keys()].map(async (caminho) => {
    const m = caminho.match(RESPOSTAS);
    if (!m && !QUESTOES.test(caminho)) return;
    const texto = await conteudo(caminho);
    if (m) respostas.push(...lerRespostas(texto, m[1]));
    else {
      try {
        const lista = JSON.parse(texto);
        if (!Array.isArray(lista)) throw 0;
        questoes.push(...lista.map((q) => ({ q, caminho })));
      } catch { problemas.push(`${caminho}: não é uma lista JSON válida`); }
    }
  }));
  const cofre = await caches.open('conteudo');
  const uso = new Set([...arvore.values()].map(chaveDe));
  for (const p of await cofre.keys()) if (!uso.has(p.url)) await cofre.delete(p);
  return { questoes, respostas, problemas };
}

// O autor vem da pasta, nunca de dentro do arquivo.
function lerRespostas(texto, u) {
  return texto.split('\n').flatMap((l) => {
    try {
      const { q, r, em } = JSON.parse(l);
      return typeof q === 'string' && typeof r === 'string' && Date.parse(em) ? [{ u, q, r, em }] : [];
    } catch { return []; }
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
    const antes = await conteudo(caminho);
    const depois = mudar(antes);
    if (depois === antes) return;
    try {
      const sha = arvore.get(caminho);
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

export const pendentes = (u) => chavesPendentes(u).map((k) => ({ u, ...JSON.parse(localStorage.getItem(k)) }));

export function registrar({ u, q, r, em }) {
  localStorage.setItem(prefixo(u) + em + ':' + q, JSON.stringify({ q, r, em }));
}

let envio = Promise.resolve();
export const enviar = (u) => (envio = envio.catch(() => {}).then(async () => {
  const todas = chavesPendentes(u).sort();
  const mesDe = (k) => JSON.parse(localStorage.getItem(k)).em.slice(0, 7);
  for (const mes of new Set(todas.map(mesDe))) {
    const chaves = todas.filter((k) => mesDe(k) === mes);
    const linhas = chaves.map((k) => localStorage.getItem(k));
    await atualizar(`progresso/${u}/${mes}.jsonl`, (texto) => {
      const ja = new Set(texto.split('\n'));
      return texto + linhas.filter((l) => !ja.has(l)).map((l) => l + '\n').join('');
    }, `respostas de ${u}`);
    chaves.forEach((k) => localStorage.removeItem(k));
  }
}));

export async function sair() {
  localStorage.clear();
  await caches.delete('conteudo');
}
