// Server-configured fallback key (CC_API_KEY / config "apiKey"):
// clients that send no key — or only a dummy placeholder — are served with
// the server key, so the deployment link alone is sufficient. A valid
// per-request user_... key still takes precedence over the server key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';

const SERVER_KEY = 'user_serverfallback';
const CHAT = { model: 'deepseek/deepseek-v4-flash', messages: [{ role: 'user', content: 'hi' }] };

test('无 Authorization 时用服务端 key 调上游（chat）', async () => {
  const s = await setup({ env: { CC_API_KEY: SERVER_KEY } });
  try {
    const r = await s.proxy.post('/v1/chat/completions', CHAT);
    assert.equal(r.status, 200);
    await r.text();
    assert.equal(s.mock.lastGenerate().headers.authorization, 'Bearer ' + SERVER_KEY);
  } finally { await s.close(); }
});

test('占位 dummy key 不匹配 user_ 时也回退服务端 key', async () => {
  const s = await setup({ env: { CC_API_KEY: SERVER_KEY } });
  try {
    const r = await s.proxy.post('/v1/chat/completions', CHAT,
      { Authorization: 'Bearer sk-dummy-not-needed' });
    assert.equal(r.status, 200);
    await r.text();
    assert.equal(s.mock.lastGenerate().headers.authorization, 'Bearer ' + SERVER_KEY);
  } finally { await s.close(); }
});

test('合法的 per-request user_ key 优先于服务端 key', async () => {
  const s = await setup({ env: { CC_API_KEY: SERVER_KEY } });
  try {
    const r = await s.proxy.post('/v1/chat/completions', CHAT,
      { Authorization: 'Bearer user_clientkey' });
    assert.equal(r.status, 200);
    await r.text();
    assert.equal(s.mock.lastGenerate().headers.authorization, 'Bearer user_clientkey');
  } finally { await s.close(); }
});

test('无 x-api-key 时用服务端 key 调上游（messages）', async () => {
  const s = await setup({ env: { CC_API_KEY: SERVER_KEY } });
  try {
    const r = await s.proxy.post('/v1/messages',
      { model: 'deepseek/deepseek-v4-flash', max_tokens: 100, messages: [{ role: 'user', content: 'hi' }] });
    assert.equal(r.status, 200);
    await r.text();
    assert.equal(s.mock.lastGenerate().headers.authorization, 'Bearer ' + SERVER_KEY);
  } finally { await s.close(); }
});

test('无 Authorization 时用服务端 key 调上游（responses）', async () => {
  const s = await setup({ env: { CC_API_KEY: SERVER_KEY } });
  try {
    const r = await s.proxy.post('/v1/responses', { model: 'deepseek/deepseek-v4-flash', input: 'hi' });
    assert.equal(r.status, 200);
    await r.text();
    assert.equal(s.mock.lastGenerate().headers.authorization, 'Bearer ' + SERVER_KEY);
  } finally { await s.close(); }
});

test('无 key 时 /v1/models 走匿名目录拉取（不依赖任何 key）', async () => {
  // 同步上游后的模型目录拉取是匿名的（GET /provider/v1/models?view=client，不带
  // Authorization），所以无 key 客户端拿模型列表天然可用，与服务端 key 无关；
  // 服务端 key 只在 generate/web-search 类需要鉴权的上游请求里兜底注入。
  const s = await setup({
    env: { CC_API_KEY: SERVER_KEY, CC_USE_PROVIDER_MODELS: 'true' },
    onRequest: (req, res) => {
      const u = new URL(req.url, 'http://mock');
      if (u.pathname === '/provider/v1/models' && u.searchParams.get('view') === 'client') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          schemaVersion: 1,
          catalogVersion: 'catalog-test.1',
          data: [{ id: 'test/model-1', name: 'Test Model One', object: 'model' }],
        }));
        return true;
      }
      return false;
    },
  });
  try {
    const r = await s.proxy.get('/v1/models');
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.data[0].id, 'test/model-1');
    const modelsReq = s.mock.seen.find(x => x.url.startsWith('/provider/v1/models'));
    assert.ok(modelsReq, '应向上游拉取模型列表');
    assert.equal(modelsReq.headers.authorization, undefined, '目录拉取匿名，不带 Authorization');
  } finally { await s.close(); }
});

test('服务端 key 不是 user_ 形态时不回退，仍返回 401', async () => {
  const s = await setup({ env: { CC_API_KEY: 'sk-not-a-commandcode-key' } });
  try {
    const r = await s.proxy.post('/v1/chat/completions', CHAT);
    assert.equal(r.status, 401);
    await r.text();
  } finally { await s.close(); }
});
