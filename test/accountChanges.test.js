'use strict';

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

// ---------------------------------------------------------------------------
// Test harness: a tiny fake Horizon server + the real app router mounted on
// an ephemeral port. We avoid supertest so we can abort requests mid-flight
// (needed for the disconnect test) and so we can observe upstream call counts.
// ---------------------------------------------------------------------------

function createFakeHorizon() {
  const state = {
    effects: [],          // array of effect objects, ascending by id
    calls: 0,
    lastQuery: null,
    // Optional hook: (req, res) => boolean. Return true if handled.
    onRequest: null,
  };

  const server = http.createServer((req, res) => {
    state.calls += 1;
    const url = new URL(req.url, 'http://localhost');
    state.lastQuery = Object.fromEntries(url.searchParams.entries());

    if (state.onRequest && state.onRequest(req, res, url)) {
      return;
    }

    const cursor = url.searchParams.get('cursor');
    const order = url.searchParams.get('order') || 'asc';
    const limit = Number(url.searchParams.get('limit') || '200');

    let records = state.effects.slice();
    if (cursor) {
      const cursorNum = Number(cursor);
      if (Number.isFinite(cursorNum)) {
        records = records.filter((e) => Number(e.id) > cursorNum);
      }
    }
    if (order === 'desc') {
      records = records.slice().reverse();
    }
    records = records.slice(0, limit);

    const body = JSON.stringify({
      _embedded: { records },
      _links: {},
    });

    res.writeHead(200, { 'content-type': 'application/hal+json' });
    res.end(body);
  });

  return {
    state,
    server,
    listen() {
      return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const { port } = server.address();
          resolve(`http://127.0.0.1:${port}`);
        });
      });
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

// ---------------------------------------------------------------------------
// Minimal in-process app builder. The real route module is required lazily so
// that a missing implementation surfaces as a clear test failure rather than
// a crash at module load.
// ---------------------------------------------------------------------------

function buildApp({ horizonUrl, env = {} }) {
  const saved = {};
  for (const key of Object.keys(env)) {
    saved[key] = process.env[key];
    process.env[key] = env[key];
  }

  // Clear any cached modules so env vars are re-read per app instance.
  for (const key of Object.keys(require.cache)) {
    if (key.includes('accountChanges') || key.includes('longPoll')) {
      delete require.cache[key];
    }
  }

  const app = express();

  // A stand-in for the global request-timeout middleware. It must NOT cut a
  // long-poll short; the route is expected to opt out (e.g. via a marker on
  // res.locals or a route-level override). We emulate the middleware's
  // behaviour: it aborts any request that exceeds REQUEST_TIMEOUT_MS unless
  // the response has opted out.
  const REQUEST_TIMEOUT_MS = Number(env.REQUEST_TIMEOUT_MS || '150');
  app.use((req, res, next) => {
    const timer = setTimeout(() => {
      if (res.locals && res.locals.skipRequestTimeout) return;
      if (!res.headersSent) {
        res.status(503).json({ error: 'RequestTimeout' });
      }
    }, REQUEST_TIMEOUT_MS);
    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  });

  // eslint-disable-next-line global-require
  const router = require('../src/routes/accountChanges');
  app.use(router);

  const restore = () => {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  };

  return { app, restore };
}

function request(port, path, { method = 'GET', headers = {}, abortAfterMs } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path, method, headers },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(data); } catch (_) { /* leave null */ }
          resolve({ status: res.statusCode, headers: res.headers, body: data, json });
        });
      },
    );
    req.on('error', (err) => {
      if (abortAfterMs !== undefined && err.code === 'ECONNRESET') {
        resolve({ aborted: true, error: err });
        return;
      }
      reject(err);
    });
    if (abortAfterMs !== undefined) {
      setTimeout(() => {
        req.destroy();
      }, abortAfterMs);
    }
    req.end();
  });
}

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('GET /account/:id/changes', () => {
  let horizon;
  let horizonUrl;
  let app;
  let server;
  let port;
  let restoreEnv;

  const ACCOUNT_ID = 'GACCOUNT1234567890';

  function makeEffect(id, extra = {}) {
    return {
      id: String(id),
      account: ACCOUNT_ID,
      type: 'account_credited',
      amount: '10.0000000',
      asset_type: 'native',
      created_at: '2024-01-01T00:00:00Z',
      ...extra,
    };
  }

  before(async () => {
    horizon = createFakeHorizon();
    horizonUrl = await horizon.listen();
  });

  after(async () => {
    await horizon.close();
  });

  beforeEach(async () => {
    horizon.state.effects = [];
    horizon.state.calls = 0;
    horizon.state.lastQuery = null;
    horizon.state.onRequest = null;

    const built = buildApp({
      horizonUrl,
      env: {
        HORIZON_URL: horizonUrl,
        LONGPOLL_MAX_WAIT_SECONDS: '25',
        LONGPOLL_MAX_PER_IP: '5',
        LONGPOLL_MAX_TOTAL: '200',
        LONGPOLL_POLL_INTERVAL_MS: '200',
        REQUEST_TIMEOUT_MS: '150',
      },
    });
    app = built.app;
    restoreEnv = built.restore;
    const started = await listen(app);
    server = started.server;
    port = started.port;
  });

  afterEach(async () => {
    if (server) await close(server);
    if (restoreEnv) restoreEnv();
    server = null;
    app = null;
  });

  it('returns immediate changes after the cursor in ascending order, normalised', async () => {
    horizon.state.effects = [
      makeEffect(1),
      makeEffect(2, { type: 'account_debited', amount: '5.0000000' }),
      makeEffect(3),
    ];

    const res = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=0`);

    assert.equal(res.status, 200);
    assert.ok(res.json, 'response should be JSON');
    assert.ok(Array.isArray(res.json.changes), 'changes should be an array');
    assert.equal(res.json.changes.length, 2);
    assert.deepEqual(
      res.json.changes.map((c) => c.id),
      ['2', '3'],
      'changes must be ascending and strictly after the cursor',
    );
    assert.equal(res.json.nextCursor, '3');
    assert.equal(res.json.waited, 0);

    // Normalised like the effects endpoint: numeric fields coerced, no raw
    // HAL envelope leaking through.
    const first = res.json.changes[0];
    assert.equal(first.type, 'account_debited');
    assert.equal(first.account, ACCOUNT_ID);
    assert.equal(first.asset, 'native');
    assert.equal(typeof first.amount, 'string');
    assert.equal(first.amount, '5.0000000');
    assert.equal(first._embedded, undefined);
  });

  it('returns an empty change list and the latest cursor when nothing is new', async () => {
    horizon.state.effects = [makeEffect(1), makeEffect(2)];

    const res = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=2&wait=0`);

    assert.equal(res.status, 200);
    assert.deepEqual(res.json.changes, []);
    assert.equal(res.json.nextCursor, '2');
    assert.equal(res.json.waited, 0);
  });

  it('holds the request and returns a change that arrives mid-wait', async () => {
    horizon.state.effects = [makeEffect(1)];

    // Schedule a new effect to appear ~400ms into the wait.
    setTimeout(() => {
      horizon.state.effects.push(makeEffect(2, { type: 'account_credited' }));
    }, 400);

    const startedAt = Date.now();
    const res = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=5`);
    const elapsed = Date.now() - startedAt;

    assert.equal(res.status, 200);
    assert.equal(res.json.changes.length, 1);
    assert.equal(res.json.changes[0].id, '2');
    assert.equal(res.json.nextCursor, '2');
    assert.ok(res.json.waited >= 1, `expected waited >= 1, got ${res.json.waited}`);
    assert.ok(elapsed >= 300, `expected the request to be held, elapsed=${elapsed}ms`);
    assert.ok(elapsed < 5000, `expected the wait to end early, elapsed=${elapsed}ms`);
    assert.ok(horizon.state.calls >= 2, 'expected repeated upstream polling');
  });

  it('returns an unchanged cursor when the wait elapses with no new changes', async () => {
    horizon.state.effects = [makeEffect(1)];

    const startedAt = Date.now();
    const res = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=1`);
    const elapsed = Date.now() - startedAt;

    assert.equal(res.status, 200);
    assert.deepEqual(res.json.changes, []);
    assert.equal(res.json.nextCursor, '1');
    assert.ok(res.json.waited >= 1, `expected waited >= 1, got ${res.json.waited}`);
    assert.ok(elapsed >= 800, `expected the request to be held ~1s, elapsed=${elapsed}ms`);
    assert.ok(elapsed < 4000, `expected the wait to be capped, elapsed=${elapsed}ms`);
    assert.ok(horizon.state.calls >= 2, 'expected repeated upstream polling');
  });

  it('supports cursor=now, returning no changes and the latest cursor', async () => {
    horizon.state.effects = [makeEffect(10), makeEffect(11), makeEffect(12)];

    const res = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=now&wait=0`);

    assert.equal(res.status, 200);
    assert.deepEqual(res.json.changes, []);
    assert.equal(res.json.nextCursor, '12');
    assert.equal(res.json.waited, 0);
  });

  it('stops polling upstream immediately when the client disconnects', async () => {
    horizon.state.effects = [makeEffect(1)];

    // Abort the client request after ~350ms while the server is long-polling.
    const res = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=20`, {
      abortAfterMs: 350,
    });
    assert.ok(res.aborted, 'client request should have been aborted');

    // Give the server a moment to notice the disconnect and stop polling.
    await sleep(300);
    const callsAfterDisconnect = horizon.state.calls;

    // Wait well beyond several poll intervals; no further upstream calls
    // should be made for the abandoned request.
    await sleep(1200);
    assert.equal(
      horizon.state.calls,
      callsAfterDisconnect,
      'upstream polling must stop once the client disconnects',
    );
  });

  it('enforces LONGPOLL_MAX_PER_IP and returns 429 TooManyLongPolls', async () => {
    horizon.state.effects = [makeEffect(1)];

    // Fire LONGPOLL_MAX_PER_IP (5) concurrent long-polls from the same IP.
    const pending = [];
    for (let i = 0; i < 5; i += 1) {
      pending.push(request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=5`));
    }

    // Give the server a tick to register the in-flight requests.
    await sleep(100);

    const overflow = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=5`);
    assert.equal(overflow.status, 429);
    assert.equal(overflow.json && overflow.json.error, 'TooManyLongPolls');

    // Let the in-flight requests finish so the test does not leak handles.
    await Promise.all(pending);
  });

  it('enforces LONGPOLL_MAX_TOTAL and returns 429 TooManyLongPolls', async () => {
    // Rebuild the app with a tiny total cap so the test is fast and isolated.
    if (server) await close(server);
    if (restoreEnv) restoreEnv();

    const built = buildApp({
      horizonUrl,
      env: {
        HORIZON_URL: horizonUrl,
        LONGPOLL_MAX_WAIT_SECONDS: '25',
        LONGPOLL_MAX_PER_IP: '100',
        LONGPOLL_MAX_TOTAL: '2',
        LONGPOLL_POLL_INTERVAL_MS: '200',
        REQUEST_TIMEOUT_MS: '150',
      },
    });
    app = built.app;
    restoreEnv = built.restore;
    const started = await listen(app);
    server = started.server;
    port = started.port;

    horizon.state.effects = [makeEffect(1)];

    const pending = [
      request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=5`),
      request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=5`),
    ];

    await sleep(100);

    const overflow = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=5`);
    assert.equal(overflow.status, 429);
    assert.equal(overflow.json && overflow.json.error, 'TooManyLongPolls');

    await Promise.all(pending);
  });

  it('rejects invalid parameters with 400', async () => {
    const cases = [
      `/account/${ACCOUNT_ID}/changes?cursor=not-a-cursor`,
      `/account/${ACCOUNT_ID}/changes?cursor=-5`,
      `/account/${ACCOUNT_ID}/changes?cursor=1&wait=abc`,
      `/account/${ACCOUNT_ID}/changes?cursor=1&wait=-1`,
    ];

    for (const path of cases) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(port, path);
      assert.equal(res.status, 400, `expected 400 for ${path}, got ${res.status}`);
      assert.ok(res.json && res.json.error, `expected an error body for ${path}`);
    }
  });

  it('caps ?wait= at LONGPOLL_MAX_WAIT_SECONDS', async () => {
    if (server) await close(server);
    if (restoreEnv) restoreEnv();

    const built = buildApp({
      horizonUrl,
      env: {
        HORIZON_URL: horizonUrl,
        LONGPOLL_MAX_WAIT_SECONDS: '1',
        LONGPOLL_MAX_PER_IP: '5',
        LONGPOLL_MAX_TOTAL: '200',
        LONGPOLL_POLL_INTERVAL_MS: '200',
        REQUEST_TIMEOUT_MS: '150',
      },
    });
    app = built.app;
    restoreEnv = built.restore;
    const started = await listen(app);
    server = started.server;
    port = started.port;

    horizon.state.effects = [makeEffect(1)];

    const startedAt = Date.now();
    const res = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=30`);
    const elapsed = Date.now() - startedAt;

    assert.equal(res.status, 200);
    assert.deepEqual(res.json.changes, []);
    assert.equal(res.json.nextCursor, '1');
    assert.ok(res.json.waited <= 1, `waited should be capped at 1s, got ${res.json.waited}`);
    assert.ok(elapsed < 4000, `wait should have been capped, elapsed=${elapsed}ms`);
  });

  it('is never cached', async () => {
    horizon.state.effects = [makeEffect(1)];

    const res = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=0`);

    assert.equal(res.status, 200);
    const cacheControl = String(res.headers['cache-control'] || '').toLowerCase();
    assert.ok(
      cacheControl.includes('no-store') || cacheControl.includes('no-cache'),
      `expected a no-store/no-cache Cache-Control header, got "${cacheControl}"`,
    );
  });

  it('is not cut short by the global request-timeout middleware', async () => {
    horizon.state.effects = [makeEffect(1)];

    // REQUEST_TIMEOUT_MS is 150ms in this harness; a 1s long-poll must survive.
    setTimeout(() => {
      horizon.state.effects.push(makeEffect(2));
    }, 600);

    const res = await request(port, `/account/${ACCOUNT_ID}/changes?cursor=1&wait=2`);

    assert.equal(res.status, 200, 'long-poll must not be aborted by the request timeout');
    assert.equal(res.json.changes.length, 1);
    assert.equal(res.json.changes[0].id, '2');
  });
});