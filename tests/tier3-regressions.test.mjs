/**
 * Уровень 3 — регрессии, пойманные на живом приложении.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { horizontalDecision } from '../src/hooks/useSwipeGesture.js';
import { initTelegramShell } from '../src/lib/telegram.js';
import { resolveUser, PROVIDER } from '../api/_lib/identity.js';

test('R1 · бросок обратно отменяет свайп, а не меняет решение на противоположное', () => {
  const threshold = 100;
  assert.equal(horizontalDecision({ x: -130, velocity: 0.9, threshold }), null);
  assert.equal(horizontalDecision({ x: 130, velocity: -0.9, threshold }), null);
  assert.equal(horizontalDecision({ x: -130, velocity: 0, threshold }), 'left');
  assert.equal(horizontalDecision({ x: 130, velocity: 0, threshold }), 'right');
  assert.equal(horizontalDecision({ x: 50, velocity: 0.9, threshold }), 'right');
  assert.equal(horizontalDecision({ x: -50, velocity: -0.9, threshold }), 'left');
  assert.equal(horizontalDecision({ x: 50, velocity: 0.1, threshold }), null);
});

/** Поддельный Supabase: создание упирается в уникальный индекс. */
async function withSupabase(findResults, run) {
  const saved = { fetch: globalThis.fetch, url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = 'https://supabase.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  globalThis.fetch = async (input, { method = 'GET' } = {}) => {
    const { pathname } = new URL(input);
    if (pathname === '/auth/v1/admin/users') {
      return method === 'POST'
        ? reply({ message: 'duplicate key value violates unique constraint "users_email_partial_key"' }, 500)
        : reply({ users: findResults.shift() ?? [] });
    }
    return reply([]);
  };
  try {
    return await run();
  } finally {
    globalThis.fetch = saved.fetch;
    for (const [name, value] of [['SUPABASE_URL', saved.url], ['SUPABASE_SERVICE_ROLE_KEY', saved.key]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
}

test('R2 · два одновременных первых входа приводят в один аккаунт', async () => {
  const email = 'tg-1@telegram.matchwatch.invalid';
  const result = await withSupabase([[], [{ id: 'winner', email }]],
    () => resolveUser(PROVIDER.TELEGRAM, '1', { email }));
  assert.equal(result.userId, 'winner');
});

test('R3 · настоящая ошибка создания не проглатывается', async () => {
  await assert.rejects(
    withSupabase([[], []], () => resolveUser(PROVIDER.TELEGRAM, '1', { email: 'a@b.invalid' })),
    /duplicate key/,
  );
});

test('R4 · отступы, приехавшие после старта, доходят до вёрстки', () => {
  const handlers = {};
  const vars = {};
  const app = {
    version: '8.0', platform: 'android',
    ready() {}, onEvent: (name, fn) => { handlers[name] = fn; },
  };
  globalThis.Telegram = { WebApp: app };
  globalThis.document = {
    documentElement: { dataset: {}, style: { setProperty: (k, v) => { vars[k] = v; } } },
  };
  try {
    initTelegramShell();
    assert.equal(vars['--tg-safe-top'], '0px');
    app.safeAreaInset = { top: 40, bottom: 20 };
    app.contentSafeAreaInset = { top: 46, bottom: 0 };
    handlers.safeAreaChanged();
    handlers.contentSafeAreaChanged();
    assert.equal(vars['--tg-safe-top'], '40px');
    assert.equal(vars['--tg-top'], '86px');
    assert.equal(vars['--tg-bottom'], '20px');
  } finally {
    delete globalThis.Telegram;
    delete globalThis.document;
  }
});
