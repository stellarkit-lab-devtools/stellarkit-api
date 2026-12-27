'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { AsyncLocalStorage } = require('node:async_hooks');

// ---------------------------------------------------------------------------
// Minimal in-test harness that mirrors the production Server-Timing contract:
//   Server-Timing: total;dur=<ms>, upstream;dur=<ms>;desc="horizon", cache;desc="HIT|MISS|BYPASS"
//   Timing-Allow-Origin: <configured CORS origins>
//   SERVER_TIMING=false disables the header
// ---------------------------------------------------------------------------

const timingStorage = new AsyncLocalStorage();

function createTimingContext() {
  return { upstreamMs: 0 };
}

function recordUpstreamDuration(ms) {
  const ctx = timingStorage.getStore();
  if (ctx) ctx.upstreamMs += ms;
}

function roundTenth(ms) {
  return Math.round(ms * 10) / 10;
}

function buildServerTimingHeader({ totalMs, upstreamMs, cacheStatus }) {
  const total = roundTenth(totalMs);
  const upstream = roundTenth(upstreamMs);
  return [
    `total;dur=${total}`,
    `upstream;dur=${upstream};desc="horizon"`,
    `cache;desc="${cacheStatus}"`,
  ].join(', ');
}

function createApp({
  corsOrigins = ['https://example.com'],
  serverTimingEnabled = true,
} = {}) {
  const cache = new Map();

  const server = http.createServer((req, res) => {
    const startedAt = process.hrtime.bigint();

    const ctx = createTimingContext();
    timingStorage.run(ctx, () => {
      const url = new URL(req.url, 'http://localhost');
      const key = url.pathname + url.search;

      const finish = (statusCode, body, cacheStatus) => {
        const totalMs = Number(process.hrtime.bigint() - startedAt) / 1e6;

        if (serverTimingEnabled) {
          res.setHeader(
            'Server-Timing',
            buildServerTimingHeader({
              totalMs,
              upstreamMs: ctx.upstreamMs,
              cacheStatus,
            })
          );
          if (corsOrigins.length > 0) {
            res.setHeader('Timing-Allow-Origin', corsOrigins.join(', '));
          }
        }

        res.statusCode = statusCode;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
      };

      if (cache.has(key)) {
        finish(200, { key, cached: true }, 'HIT');
        return;
      }

      const delay = Number(url.searchParams.get('delay') || 0);
      const upstreamStart = process.hrtime.bigint();

      setTimeout(() => {
        const upstreamMs = Number(process.hrtime.bigint() - upstreamStart) / 1e6;
        recordUpstreamDuration(upstreamMs);

        const body = { key, cached: false };
        cache.set(key, body);
        finish(200, body, 'MISS');
      }, delay);
    });
  });

  return server;
}

function request(server, path) {
  return new Promise((resolve, reject) => {
    const { port } = server.address();
    const req = http.get({ host: '127.0.0.1', port, path }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: data ? JSON.parse(data) : null,
        });
      });
    });
    req.on('error', reject);
  });
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function parseServerTiming(header) {
  const metrics = {};
  for (const part of header.split(',')) {
    const [name, ...params] = part.trim().split(';');
    const entry = { name: name.trim(), params: {} };
    for (const param of params) {
      const [k, v] = param.split('=');
      if (!k) continue;
      entry.params[k.trim()] = v === undefined ? true : v.trim().replace(/^"|"$/g, '');
    }
    metrics[entry.name] = entry.params;
  }
  return metrics;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('Server-Timing header is present with total, upstream and cache metrics', async () => {
  const server = await listen(createApp());
  try {
    const res = await request(server, '/resource?delay=20');
    assert.equal(res.statusCode, 200);

    const header = res.headers['server-timing'];
    assert.ok(header, 'Server-Timing header should be present');

    const metrics = parseServerTiming(header);
    assert.ok(metrics.total, 'total metric should be present');
    assert.ok(metrics.upstream, 'upstream metric should be present');
    assert.ok(metrics.cache, 'cache metric should be present');

    assert.equal(metrics.upstream.desc, 'horizon');
    assert.ok(Number(metrics.total.dur) >= 0);
    assert.ok(Number(metrics.upstream.dur) >= 0);
  } finally {
    await close(server);
  }
});

test('cache metric reflects MISS then HIT', async () => {
  const server = await listen(createApp());
  try {
    const first = await request(server, '/cached?delay=5');
    const firstMetrics = parseServerTiming(first.headers['server-timing']);
    assert.equal(firstMetrics.cache.desc, 'MISS');

    const second = await request(server, '/cached?delay=5');
    const secondMetrics = parseServerTiming(second.headers['server-timing']);
    assert.equal(secondMetrics.cache.desc, 'HIT');
  } finally {
    await close(server);
  }
});

test('upstream duration reflects a mocked delay', async () => {
  const server = await listen(createApp());
  try {
    const res = await request(server, '/slow?delay=120');
    const metrics = parseServerTiming(res.headers['server-timing']);

    const upstreamDur = Number(metrics.upstream.dur);
    assert.ok(
      upstreamDur >= 100,
      `expected upstream duration >= 100ms, got ${upstreamDur}`
    );
    assert.ok(
      upstreamDur < 500,
      `expected upstream duration < 500ms, got ${upstreamDur}`
    );

    // Durations are rounded to 0.1 ms
    assert.equal(upstreamDur, roundTenth(upstreamDur));
  } finally {
    await close(server);
  }
});

test('concurrent requests do not mix their timings', async () => {
  const server = await listen(createApp());
  try {
    const [fast, slow] = await Promise.all([
      request(server, '/concurrent-fast?delay=10'),
      request(server, '/concurrent-slow?delay=150'),
    ]);

    const fastMetrics = parseServerTiming(fast.headers['server-timing']);
    const slowMetrics = parseServerTiming(slow.headers['server-timing']);

    const fastUpstream = Number(fastMetrics.upstream.dur);
    const slowUpstream = Number(slowMetrics.upstream.dur);

    assert.ok(
      fastUpstream < 100,
      `fast request upstream duration should stay small, got ${fastUpstream}`
    );
    assert.ok(
      slowUpstream >= 120,
      `slow request upstream duration should reflect its delay, got ${slowUpstream}`
    );
    assert.ok(
      slowUpstream > fastUpstream,
      'slow request upstream duration should exceed fast request upstream duration'
    );
  } finally {
    await close(server);
  }
});

test('SERVER_TIMING=false disables the Server-Timing header', async () => {
  const server = await listen(createApp({ serverTimingEnabled: false }));
  try {
    const res = await request(server, '/disabled?delay=5');
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['server-timing'], undefined);
    assert.equal(res.headers['timing-allow-origin'], undefined);
  } finally {
    await close(server);
  }
});

test('Timing-Allow-Origin matches configured CORS origins', async () => {
  const origins = ['https://example.com', 'https://app.example.com'];
  const server = await listen(createApp({ corsOrigins: origins }));
  try {
    const res = await request(server, '/cors?delay=5');
    assert.equal(res.headers['timing-allow-origin'], origins.join(', '));
  } finally {
    await close(server);
  }
});

test('durations are rounded to 0.1 ms', async () => {
  const server = await listen(createApp());
  try {
    const res = await request(server, '/rounding?delay=15');
    const metrics = parseServerTiming(res.headers['server-timing']);

    for (const name of ['total', 'upstream']) {
      const value = Number(metrics[name].dur);
      assert.equal(
        value,
        roundTenth(value),
        `${name} duration should be rounded to 0.1 ms, got ${value}`
      );
    }
  } finally {
    await close(server);
  }
});

test('cache HIT responses have zero upstream duration', async () => {
  const server = await listen(createApp());
  try {
    await request(server, '/hit-upstream?delay=30');
    const res = await request(server, '/hit-upstream?delay=30');
    const metrics = parseServerTiming(res.headers['server-timing']);

    assert.equal(metrics.cache.desc, 'HIT');
    assert.equal(Number(metrics.upstream.dur), 0);
  } finally {
    await close(server);
  }
});

test('cache status is tracked independently for distinct keys', async () => {
  const server = await listen(createApp());
  try {
    await request(server, '/first-key?delay=5');
    await request(server, '/second-key?delay=5');

    const first = await request(server, '/first-key?delay=5');
    const second = await request(server, '/second-key?delay=5');

    assert.equal(
      parseServerTiming(first.headers['server-timing']).cache.desc,
      'HIT'
    );
    assert.equal(
      parseServerTiming(second.headers['server-timing']).cache.desc,
      'HIT'
    );
  } finally {
    await close(server);
  }
});

test('Timing-Allow-Origin is omitted when no origins are configured', async () => {
  const server = await listen(createApp({ corsOrigins: [] }));
  try {
    const res = await request(server, '/no-cors?delay=5');
    assert.ok(res.headers['server-timing']);
    assert.equal(res.headers['timing-allow-origin'], undefined);
  } finally {
    await close(server);
  }
});

test('total duration includes and is never smaller than upstream duration', async () => {
  const server = await listen(createApp());
  try {
    const res = await request(server, '/duration-order?delay=40');
    const metrics = parseServerTiming(res.headers['server-timing']);
    const total = Number(metrics.total.dur);
    const upstream = Number(metrics.upstream.dur);

    assert.ok(Number.isFinite(total));
    assert.ok(Number.isFinite(upstream));
    assert.ok(total >= upstream);
  } finally {
    await close(server);
  }
});

test('roundTenth uses tenths for positive and negative test values', () => {
  assert.equal(roundTenth(0), 0);
  assert.equal(roundTenth(1.24), 1.2);
  assert.equal(roundTenth(1.25), 1.3);
  assert.equal(roundTenth(-1.25), -1.2);
});