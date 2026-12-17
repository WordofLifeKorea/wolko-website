import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost as translate } from '../functions/api/sourcebook/translate.js';
import { createHubSessionToken } from '../functions/lib/hubAccounts.js';

const SECRET = 'test-secret';
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); } };
}

test('번역은 생각+답이 잘리지 않게 max_tokens 를 넉넉히(32000) 보낸다', async (t) => {
  const email = 'staff@wolko.org';
  const env = { ADMIN_PASSWORD: SECRET, ANTHROPIC_API_KEY: 'sk-test', CAMP_KV: kv({ [`hub:account:${email}`]: { email, status: 'approved', role: 'counselor' } }) };
  const token = await createHubSessionToken(SECRET, email, 'counselor');
  let sent;
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    sent = JSON.parse(init.body);
    return Response.json({ model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ segments: [{ id: 'a', text: '안녕' }], translator_notes: [] }) }] });
  });
  const r = await translate({ env, request: new Request('https://x/api/sourcebook/translate', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ segments: [{ id: 'a', type: 'paragraph', text: 'Hello' }] }) }) });
  assert.equal(r.status, 200);
  assert.equal(sent.max_tokens, 32000);
  assert.equal(sent.model, 'claude-opus-5-5');
  assert.equal(sent.output_config.effort, 'high');
});
