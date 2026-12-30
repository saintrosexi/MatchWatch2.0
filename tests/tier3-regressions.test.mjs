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

test('R5 · фильтры действуют и на стартовый набор, и на похожих', async () => {
  const { fitsFilters, CatalogPool } = await import('../src/engine/catalog.js');
  const drama = { id: 'tmdb:movie:1', genreIds: [18], year: 1994, rating: 8, runtime: 140, language: 'en' };
  assert.equal(fitsFilters(drama, {}), true);
  assert.equal(fitsFilters(drama, { genres: [18] }), true);
  assert.equal(fitsFilters(drama, { genres: [35] }), false);
  assert.equal(fitsFilters(drama, { yearFrom: 2000 }), false);
  assert.equal(fitsFilters(drama, { minRating: 8.5 }), false);
  assert.equal(fitsFilters(drama, { maxRuntime: 120 }), false);
  assert.equal(fitsFilters(drama, { originalLanguage: 'ru' }), false);
  assert.equal(fitsFilters({ id: 'x' }, { genres: [35], yearFrom: 2000 }), true, 'неизвестное не отсекаем');

  const saved = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    ok: true, titles: [drama, { ...drama, id: 'tmdb:movie:2', genreIds: [35] }],
  }), { headers: { 'content-type': 'application/json' } });
  try {
    const pool = new CatalogPool({ filters: { genres: [35] }, seeds: ['tmdb:movie:900'] });
    await pool.loadSimilar();
    assert.deepEqual(pool.all.map((x) => x.id), ['tmdb:movie:2']);
  } finally { globalThis.fetch = saved; }
});

test('R6 · следующий свайп считается от уже обновлённого вкуса', async () => {
  const { recordReaction } = await import('../src/engine/userData.js');
  const { createEmptyProfile, ACTION } = await import('../src/engine/tasteProfile.js');
  let taste = createEmptyProfile();
  const swipe = (n) => recordReaction({
    uid: null, action: ACTION.FAVORITE, taste, onTaste: (next) => { taste = next; },
    title: { id: `tmdb:movie:${n}`, title: String(n), tags: { drama: 80 } },
  });
  // Ответа записи не ждём — ровно так и листают быстро.
  const writes = [swipe(1), swipe(2), swipe(3)];
  assert.equal(taste.counts.favorite, 3);
  await Promise.all(writes);
});

test('R7 · опоры вкуса обновляются на месте, без перечитывания базы', async () => {
  const { applyLocalDecision, removeLocalDecision } = await import('../src/engine/userData.js');
  const film = { id: 'tmdb:movie:5', title: 'Пять' };
  const empty = { history: {}, wishlist: {}, watched: {}, favorites: {}, ratings: {}, anchors: { loved: [], refused: [] } };
  const ids = (s, k) => s.anchors[k].map((a) => a.id);

  const liked = applyLocalDecision(empty, film, 'favorite');
  assert.deepEqual(ids(liked, 'loved'), [film.id]);
  const refused = applyLocalDecision(liked, film, 'dislike');
  assert.deepEqual([ids(refused, 'loved'), ids(refused, 'refused')], [[], [film.id]]);
  assert.deepEqual(ids(removeLocalDecision(refused, film.id), 'refused'), []);
  assert.deepEqual(ids(applyLocalDecision(empty, film, 'watched', { rating: 9 }), 'loved'), [film.id]);
  assert.equal(applyLocalDecision(empty, film, 'later').anchors, empty.anchors, 'без изменений — та же ссылка');
});

test('R8 · отметка, сделанная во время досылки очереди, не теряется', async () => {
  const { registerHandler, durableWrite, flushOutbox, pendingCount, __resetOutbox } = await import('../src/lib/outbox.js');
  __resetOutbox();
  let down = true;
  const sent = [];
  registerHandler('r8', async ({ v }) => {
    if (down) throw new Error('нет сети');
    // Пока едет первая запись, человек отмечает ещё один фильм, и та не проходит.
    if (v === 1) { down = true; await durableWrite('r8', { v: 2 }, { key: 'b' }); down = false; }
    sent.push(v);
  });
  await durableWrite('r8', { v: 1 }, { key: 'a' });
  down = false;
  await flushOutbox();
  assert.equal(pendingCount(), 1);
  await flushOutbox();
  assert.deepEqual(sent, [1, 2]);

  // Свежее решение, доехавшее напрямую, снимает устаревшее из очереди.
  down = true;
  await durableWrite('r8', { v: 3 }, { key: 'c' });
  down = false;
  await durableWrite('r8', { v: 4 }, { key: 'c' });
  assert.equal(pendingCount(), 0);
  __resetOutbox();
});
