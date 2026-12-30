import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// O mínimo do navegador que dados.js usa, com um repositório em memória. `aparelho()` abre outra cópia de dados.js com
// armazenamento próprio; `falhar(caminho)` decide se uma gravação cai.
const arquivos = new Map();
let guardado, cofre, falhar = () => false;
const shaDe = (t) => createHash('sha1').update(t).digest('hex');
globalThis.location = { hostname: 'localhost', origin: 'http://localhost' };
Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => guardado });
globalThis.caches = { open: async () => {
  const c = cofre;
  return {
    match: async (k) => c.get(k)?.clone(), put: async (k, r) => { c.set(k, r); },
    keys: async () => [...c.keys()].map((url) => ({ url })), delete: async (p) => c.delete(p.url),
  };
} };
globalThis.fetch = async (url, { method, body }) => {
  if (url.includes('/git/trees/')) return Response.json({ tree: [...arquivos].map(([path, t]) => ({ path, type: 'blob', sha: shaDe(t) })) });
  if (method !== 'PUT') return new Response([...arquivos.values()].find((t) => shaDe(t) === url.split('/').pop()));
  const caminho = url.split('/contents/')[1], { content, sha } = JSON.parse(body);
  if (falhar(caminho)) throw new TypeError('sem rede');
  const atual = arquivos.has(caminho) ? shaDe(arquivos.get(caminho)) : undefined;
  if (atual !== sha) return new Response('', { status: sha ? 409 : 422 });
  arquivos.set(caminho, Buffer.from(content, 'base64').toString());
  return Response.json({ content: { sha: shaDe(arquivos.get(caminho)) } });
};

const METODOS = {
  getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; }, setItem(k, v) { this[k] = v; }, removeItem(k) { delete this[k]; },
};
let n = 0;
async function aparelho() {
  const meu = Object.create(METODOS), meuCofre = new Map(), D = await import('../docs/dados.js?' + n++);
  const usar = (f) => (...a) => { guardado = meu; cofre = meuCofre; return f(...a); }; // um aparelho por vez
  return Object.fromEntries(Object.entries(D).map(([k, f]) => [k, typeof f === 'function' && k !== 'ErroAPI' ? usar(f) : f]));
}
const D = await aparelho();

test('um arquivo muito grande não impede a leitura dos outros', async () => {
  const n = 300_000, linha = '{"q":"0000000001","r":"A","em":"2027-01-01T10:00:00.000-03:00"}\n';
  arquivos.set('progresso/ana/2027-01.jsonl', linha.repeat(n));
  arquivos.set('progresso/bia/2027-01.jsonl', linha);
  arquivos.set('questoes/grande.json', JSON.stringify(Array(n).fill(1)));
  arquivos.set('questoes/ruim.json', '{');
  const { questoes, respostas, problemas } = await D.carregar();
  assert.equal(respostas.length, n + 1);
  assert.equal(respostas.filter((r) => r.u === 'bia').length, 1);
  assert.equal(questoes.length, n);
  assert.deepEqual(problemas, ['questoes/ruim.json: não é uma lista JSON válida']);
});

const em = (ms) => new Date(Date.now() + ms).toISOString(), DIA = 864e5;
const resposta = (u, q, ms) => ({ u, q, r: 'A', em: em(ms) });
const linha = ({ q, r, em }) => JSON.stringify({ q, r, em }) + '\n';
const caminho = (r) => `progresso/${r.u}/${r.em.slice(0, 7)}.jsonl`;
const deQuem = async (d, u) => (await d.carregar(u)).respostas.filter((r) => r.u === u && d.vale(r)).map((r) => r.q);
// Ana respondeu há 70 e 35 dias e há uma hora; Bia, há uma hora.
function repositorio() {
  arquivos.clear();
  falhar = () => false;
  const ana = [resposta('ana', 'a1', -70 * DIA), resposta('ana', 'a2', -35 * DIA), resposta('ana', 'a3', -36e5)], bia = resposta('bia', 'b1', -36e5);
  for (const r of [...ana, bia]) arquivos.set(caminho(r), (arquivos.get(caminho(r)) ?? '') + linha(r));
  return { ana, bia };
}
const textoDaAna = () => [...arquivos].filter(([c]) => c.startsWith('progresso/ana/')).map(([, t]) => t).join('');

test('zerar apaga todos os meses e as pendentes só de quem pediu', async () => {
  const { bia } = repositorio(), d = await aparelho();
  d.registrar(resposta('ana', 'a4', -1000));
  d.registrar(resposta('bia', 'b2', -1000));
  assert.equal((await deQuem(d, 'ana')).length, 3);
  assert.equal(await d.zerar('ana'), true);
  assert.doesNotMatch(textoDaAna(), /"q"/);
  assert.deepEqual([d.pendentes('ana').length, d.pendentes('bia').length], [0, 1]);
  assert.equal(arquivos.get(caminho(bia)), linha(bia));
  const nova = { ...resposta('ana', 'a5', 0), em: new Date(d.zeradoEm('ana') + 1).toISOString() };
  d.registrar(nova);
  await d.enviar('ana');
  assert.deepEqual(await deQuem(await aparelho(), 'ana'), ['a5']); // o que vem depois conta
});

test('zerar não deixa voltar o que estava em outro aparelho', async () => {
  repositorio();
  const [d, velho] = [await aparelho(), await aparelho()];
  await velho.carregar('ana');
  for (const [q, ms] of [['v1', -1000], ['v2', -100 * DIA]]) velho.registrar(resposta('ana', q, ms)); // v2: um mês sem arquivo
  await d.carregar('ana');
  await d.zerar('ana');
  await velho.enviar('ana'); // com a árvore antiga: há conflito, e o arquivo relido diz que foi zerado
  assert.doesNotMatch(textoDaAna(), /v1/);
  assert.equal(velho.pendentes('ana').length, 0);
  assert.deepEqual(await deQuem(await aparelho(), 'ana'), []);
  velho.registrar(resposta('ana', 'v3', -2000));
  assert.deepEqual(await deQuem(velho, 'ana'), []);
  assert.equal(velho.pendentes('ana').length, 0); // a leitura já descarta, sem enviar
});

test('zerar refaz a gravação quando outro aparelho grava no meio', async () => {
  const { ana } = repositorio(), d = await aparelho();
  await d.carregar('ana');
  for (const r of ana) arquivos.set(caminho(r), arquivos.get(caminho(r)) + linha({ ...r, q: 'x' + r.q }));
  assert.equal(await d.zerar('ana'), true);
  assert.doesNotMatch(textoDaAna(), /"q"/);
});

test('zerar sem rede não apaga nada; a falha no meio já zera, e repetir termina', async () => {
  repositorio();
  const d = await aparelho(), antes = textoDaAna();
  await d.carregar('ana');
  d.registrar(resposta('ana', 'a4', -1000));
  falhar = () => true;
  await assert.rejects(d.zerar('ana'), { status: 0 });
  assert.deepEqual([textoDaAna(), d.pendentes('ana').length], [antes, 1]);
  let gravacoes = 0;
  falhar = () => ++gravacoes > 1;
  assert.equal(await d.zerar('ana'), false);
  assert.match(textoDaAna(), /"q"/);
  assert.deepEqual(await deQuem(await aparelho(), 'ana'), []);
  falhar = () => false;
  assert.equal(await d.zerar('ana'), true);
  assert.doesNotMatch(textoDaAna(), /"q"/);
});
