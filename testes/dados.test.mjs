import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { carimbo, idDe } from '../docs/nucleo.js';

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
  if (url.includes('/git/trees/')) return Response.json({ tree: [...arquivos].map(([path, t]) => ({ path, type: 'blob', sha: shaDe(t), size: t.length })) });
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
// O que a tela faz: fixa o instante e conta ao perguntar; confirmar, tentar de novo e terminar repetem os dois. Devolve se a limpeza acabou.
async function perguntar(d, agora = Date.now()) {
  const contadas = new Set((await d.carregar('ana')).respostas.filter((r) => r.u === 'ana' && d.vale(r)).map(idDe));
  return { contadas, confirmar: async () => !(await d.zerar('ana', carimbo(agora), contadas)) };
}
const zerar = async (d) => (await perguntar(d)).confirmar();
const textoDaAna = () => [...arquivos].filter(([c]) => c.startsWith('progresso/ana/')).map(([, t]) => t).join('');

test('zerar apaga todos os meses e as pendentes só de quem pediu', async () => {
  const { bia } = repositorio(), d = await aparelho();
  d.registrar(resposta('ana', 'a4', -1000));
  d.registrar(resposta('bia', 'b2', -1000));
  assert.equal((await deQuem(d, 'ana')).length, 3);
  assert.equal(await zerar(d), true);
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
  await zerar(d);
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
  const { confirmar } = await perguntar(d);
  for (const r of ana) arquivos.set(caminho(r), arquivos.get(caminho(r)) + linha({ ...r, q: 'x' + r.q }));
  assert.equal(await confirmar(), true);
  assert.doesNotMatch(textoDaAna(), /"q"/);
});

test('zerar sem rede não apaga nada; a falha no meio já zera, e repetir termina', async () => {
  repositorio();
  const d = await aparelho(), antes = textoDaAna();
  d.registrar(resposta('ana', 'a4', -1000));
  const { confirmar } = await perguntar(d);
  falhar = () => true;
  await assert.rejects(confirmar(), { status: 0 });
  assert.deepEqual([textoDaAna(), d.pendentes('ana').length], [antes, 1]);
  let gravacoes = 0;
  falhar = () => ++gravacoes > 1;
  assert.equal(await confirmar(), false);
  assert.match(textoDaAna(), /"q"/);
  assert.deepEqual(await deQuem(await aparelho(), 'ana'), []);
  falhar = () => false;
  assert.equal(await confirmar(), true);
  assert.doesNotMatch(textoDaAna(), /"q"/);
});

// Só o começo de um WebP sem perdas: basta para a conferência, e não é uma imagem.
function webp(largura, altura, bytes = 40) {
  const b = new Uint8Array(bytes), bits = (largura - 1) | (altura - 1) << 14;
  b.set(new TextEncoder().encode('RIFF\x20\0\0\0WEBPVP8L'));
  b.set([0x2f, bits & 255, bits >> 8 & 255, bits >> 16 & 255, bits >>> 24], 20);
  b[bytes - 1] = 1;
  return b;
}

test('figura: só baixa quando pedida, uma vez, e continua disponível sem rede', async () => {
  repositorio();
  arquivos.set('figuras/grafico.webp', webp(300, 200));
  arquivos.set('figuras/outra.webp', webp(30, 20));
  const d = await aparelho(), rede = globalThis.fetch, pedidos = [];
  globalThis.fetch = (url, o) => { pedidos.push(url); return rede(url, o); };
  try {
    await d.carregar('ana');
    const shas = ['grafico', 'outra'].map((n) => shaDe(arquivos.get(`figuras/${n}.webp`)));
    assert.ok(!pedidos.some((p) => shas.some((s) => p.endsWith(s))));
    const { imagem, largura, altura } = await d.figura('grafico');
    assert.deepEqual([imagem.type, imagem.size, largura, altura], ['image/webp', 40, 300, 200]);
    globalThis.fetch = async () => { throw new TypeError('sem rede'); };
    assert.equal((await d.figura('grafico')).largura, 300);
    await assert.rejects(d.figura('outra'), { status: 0 });
  } finally { globalThis.fetch = rede; }
  assert.equal((await d.figura('outra')).largura, 30); // a rede voltou
});

test('figura ausente, grande demais ou de outro tipo diz o motivo; tentar de novo acha a que chegou depois', async () => {
  repositorio();
  arquivos.set('figuras/pesada.webp', webp(300, 200, 100_001));
  arquivos.set('figuras/ativa.webp', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const d = await aparelho();
  await d.carregar('ana');
  await assert.rejects(d.figura('nova'), /não está no repositório/);
  await assert.rejects(d.figura('pesada'), /101 KB e o teto é 100 KB/);
  await assert.rejects(d.figura('ativa'), /não é uma imagem WebP/);
  assert.deepEqual([d.problemaDaFigura('nova') !== '', d.problemaDaFigura('pesada') !== '', d.problemaDaFigura('ativa')], [true, true, '']);
  arquivos.set('figuras/nova.webp', webp(10, 10));
  assert.equal((await d.figura('nova', true)).largura, 10);
});

// O celular responde às questões `qs` agora e envia.
async function responder(celular, ...qs) {
  await new Promise((ok) => setTimeout(ok, 5)); // depois do instante de zerar
  for (const q of qs) celular.registrar(resposta('ana', q, 0));
  await celular.enviar('ana');
}

test('terminar de apagar não leva o que foi respondido depois em outro aparelho', async () => {
  repositorio();
  const [d, celular] = [await aparelho(), await aparelho()];
  await celular.carregar('ana');
  const { confirmar } = await perguntar(d);
  let gravacoes = 0;
  falhar = () => ++gravacoes > 1;
  assert.equal(await confirmar(), false);
  falhar = () => false;
  await responder(celular, 'n1', 'n2', 'n3', 'n4', 'n5');
  assert.equal(await confirmar(), true);
  assert.deepEqual(await deQuem(await aparelho(), 'ana'), ['n1', 'n2', 'n3', 'n4', 'n5']);
  assert.doesNotMatch(textoDaAna(), /"a\d"/);
  const antes = textoDaAna();
  assert.equal(await confirmar(), true); // repetir sem necessidade não muda nada
  assert.equal(textoDaAna(), antes);
});

test('o que foi respondido com a pergunta aberta fica, neste e em outro aparelho', async () => {
  repositorio();
  const [d, celular] = [await aparelho(), await aparelho()];
  await celular.carregar('ana');
  const { contadas, confirmar } = await perguntar(d);
  await responder(celular, 'n1');
  d.registrar(resposta('ana', 'n2', 0));
  await d.carregar('ana'); // uma releitura no meio não muda o que foi perguntado
  assert.equal(contadas.size, 3);
  assert.equal(await confirmar(), true);
  assert.deepEqual(d.pendentes('ana').map((r) => r.q), ['n2']);
  assert.deepEqual(await deQuem(await aparelho(), 'ana'), ['n1']);
});

test('conflito ao zerar: a resposta que chegou entre o toque e a gravação fica', async () => {
  repositorio();
  const [d, celular] = [await aparelho(), await aparelho()];
  await celular.carregar('ana');
  const { confirmar } = await perguntar(d);
  await new Promise((ok) => setTimeout(ok, 5));
  const nova = resposta('ana', 'n1', 0);
  let tentativas = 0;
  falhar = (c) => { // o celular grava no momento exato em que o computador ia gravar
    if (!tentativas++) arquivos.set(caminho(nova), (arquivos.get(caminho(nova)) ?? '') + linha(nova));
    return false;
  };
  assert.equal(await confirmar(), true);
  assert.ok(tentativas > 1);
  assert.deepEqual(await deQuem(await aparelho(), 'ana'), ['n1']);
});

test('zerar tira também o que foi contado com data adiantada, e só isso', async () => {
  repositorio();
  const longe = [resposta('ana', 'f1', 36e5), resposta('ana', 'f2', 400 * DIA)], [d, celular] = [await aparelho(), await aparelho()];
  for (const r of longe) arquivos.set(caminho(r), (arquivos.get(caminho(r)) ?? '') + linha(r));
  await celular.carregar('ana');
  const { contadas, confirmar } = await perguntar(d);
  assert.equal(contadas.size, 5);
  await responder(celular, 'n1'); // com a hora certa, anterior à de f1
  assert.equal(await confirmar(), true);
  assert.deepEqual(await deQuem(await aparelho(), 'ana'), ['n1']);
});

test('um {zerado} mais de 1 dia à frente é ignorado, e zerar de novo o retira', async () => {
  const { ana } = repositorio(), d = await aparelho();
  for (const [i, z] of ['9999-12-31T23:59:59.999-03:00', em(2 * DIA)].entries()) arquivos.set(caminho(ana[i]), arquivos.get(caminho(ana[i])) + JSON.stringify({ zerado: z }) + '\n');
  assert.deepEqual(await deQuem(d, 'ana'), ['a1', 'a2', 'a3']);
  assert.equal(d.zeradoEm('ana'), 0);
  d.registrar(resposta('ana', 'n1', 0));
  await d.enviar('ana');
  assert.equal((await deQuem(d, 'ana')).length, 4);
  assert.equal(await zerar(d), true);
  for (const l of textoDaAna().trim().split('\n')) assert.ok(Date.parse(JSON.parse(l).zerado) <= Date.now());
  const proximo = await aparelho(), z = em(DIA / 2); // relógio pouco adiantado: vale
  arquivos.set(caminho(ana[2]), linha(ana[2]) + JSON.stringify({ zerado: z }) + '\n');
  assert.deepEqual(await deQuem(proximo, 'ana'), []);
  assert.equal(proximo.zeradoEm('ana'), Date.parse(z));
});

test('uma releitura durante a gravação não devolve as respostas apagadas', async () => {
  repositorio();
  const d = await aparelho(), { contadas, confirmar } = await perguntar(d);
  let relidas;
  falhar = () => { relidas ??= d.carregar('ana'); return false; };
  assert.equal(await confirmar(), true);
  const { respostas } = await relidas; // lidas antes da gravação: objetos novos, com as mesmas respostas
  assert.deepEqual(respostas.filter((r) => d.vale(r) && !contadas.has(idDe(r))).map((r) => r.q), ['b1']);
});
