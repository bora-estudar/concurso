import test from 'node:test';
import assert from 'node:assert/strict';

// O mínimo do navegador que dados.js usa, com um repositório em memória.
const arquivos = new Map(), cofre = new Map(), guardado = new Map();
globalThis.location = { hostname: 'localhost', origin: 'http://localhost' };
globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null };
globalThis.caches = { open: async () => ({
  match: async (k) => cofre.get(k)?.clone(), put: async (k, r) => { cofre.set(k, r); },
  keys: async () => [...cofre.keys()].map((url) => ({ url })), delete: async (p) => cofre.delete(p.url),
}) };
globalThis.fetch = async (url) => {
  if (url.includes('/git/trees/')) return Response.json({ tree: [...arquivos.keys()].map((path, i) => ({ path, type: 'blob', sha: String(i) })) });
  return new Response([...arquivos.values()][+url.split('/').pop()]);
};
const D = await import('../docs/dados.js');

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
