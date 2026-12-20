/**
 * WebSocket CORS Origin Check Tests
 *
 * Tests that the upgrade handler in src/websocket.js checks the Origin header
 * against the ALLOWED_ORIGINS list before completing any WebSocket handshake.
 *
 * The two helper functions exported from websocket.js are tested in isolation
 * (pure-unit style) so the tests are fast and do not require a running HTTP
 * server.  A small integration section uses an actual HTTP server to verify
 * the full upgrade-rejection path.
 */

const http = require("http");
const WebSocket = require("ws");

jest.mock("../src/config/stellar", () => {
  const actual = jest.requireActual("../src/config/stellar");
  return {
    ...actual,
    NETWORK: "testnet",
    streamingServer: {
      ledgers: jest.fn().mockReturnValue({
        cursor: jest.fn().mockReturnThis(),
        stream: jest.fn().mockReturnValue(jest.fn()),
      }),
    },
  };
});

jest.mock("../src/services/multiplexStream", () => ({
  createMultiplexer: () => () => {},
}));

const { parseAllowedOrigins, isOriginAllowed, setupWebSocket } = require("../src/websocket");

// ── parseAllowedOrigins ───────────────────────────────────────────────────────

describe("parseAllowedOrigins", () => {
  const original = process.env.ALLOWED_ORIGINS;
  afterEach(() => {
    if (original === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = original;
  });

  it("returns null when ALLOWED_ORIGINS is unset", () => {
    delete process.env.ALLOWED_ORIGINS;
    expect(parseAllowedOrigins()).toBeNull();
  });

  it("returns null when ALLOWED_ORIGINS is an empty string", () => {
    process.env.ALLOWED_ORIGINS = "";
    expect(parseAllowedOrigins()).toBeNull();
  });

  it("returns a Set of lowercased, slash-stripped origins", () => {
    process.env.ALLOWED_ORIGINS = "https://Example.com/, https://APP.example.com";
    const set = parseAllowedOrigins();
    expect(set).toBeInstanceOf(Set);
    expect(set.has("https://example.com")).toBe(true);
    expect(set.has("https://app.example.com")).toBe(true);
  });

  it("strips trailing slashes from each origin", () => {
    process.env.ALLOWED_ORIGINS = "https://example.com///";
    const set = parseAllowedOrigins();
    expect(set.has("https://example.com")).toBe(true);
  });

  it("filters blank entries", () => {
    process.env.ALLOWED_ORIGINS = " , ,";
    expect(parseAllowedOrigins()).toBeNull();
  });
});

// ── isOriginAllowed ───────────────────────────────────────────────────────────

function fakeRequest(originHeader) {
  return { headers: { origin: originHeader } };
}

describe("isOriginAllowed — no list configured (open mode)", () => {
  it("allows requests when allowedOrigins is null", () => {
    expect(isOriginAllowed(fakeRequest("https://anywhere.com"), null)).toBe(true);
  });

  it("allows requests with no Origin header when list is null", () => {
    expect(isOriginAllowed({ headers: {} }, null)).toBe(true);
  });
});

describe("isOriginAllowed — list configured", () => {
  const allowedOrigins = new Set(["https://example.com", "https://app.example.com"]);

  it("allows an origin that is on the list", () => {
    expect(isOriginAllowed(fakeRequest("https://example.com"), allowedOrigins)).toBe(true);
  });

  it("allows a request with no Origin header (non-browser client)", () => {
    expect(isOriginAllowed({ headers: {} }, allowedOrigins)).toBe(true);
  });

  it("rejects an origin not on the list", () => {
    expect(isOriginAllowed(fakeRequest("https://evil.com"), allowedOrigins)).toBe(false);
  });

  it("comparison ignores case in the incoming Origin header", () => {
    // The list stores lowercase; incoming header may be mixed-case.
    expect(isOriginAllowed(fakeRequest("HTTPS://EXAMPLE.COM"), allowedOrigins)).toBe(true);
  });

  it("comparison strips a trailing slash on the incoming Origin header", () => {
    expect(isOriginAllowed(fakeRequest("https://example.com/"), allowedOrigins)).toBe(true);
  });

  it("rejects an origin that differs only by subdomain", () => {
    expect(isOriginAllowed(fakeRequest("https://sub.example.com"), allowedOrigins)).toBe(false);
  });

  it("rejects an origin that differs by port", () => {
    expect(isOriginAllowed(fakeRequest("https://example.com:8080"), allowedOrigins)).toBe(false);
  });
});

// ── Integration: actual HTTP server + WebSocket client ────────────────────────

describe("WebSocket upgrade handler — CORS integration", () => {
  let server;
  let port;

  const startServer = () =>
    new Promise((resolve) => {
      const app = require("../src/index");
      server = http.createServer(app);
      setupWebSocket(server);
      server.listen(0, () => {
        port = server.address().port;
        resolve();
      });
    });

  const stopServer = () =>
    new Promise((resolve) => {
      if (server) server.close(resolve);
      else resolve();
    });

  describe("when ALLOWED_ORIGINS is configured", () => {
    const ALLOWED = "https://allowed.example.com";

    beforeAll(async () => {
      process.env.ALLOWED_ORIGINS = ALLOWED;
      jest.resetModules();
      await startServer();
    });

    afterAll(async () => {
      delete process.env.ALLOWED_ORIGINS;
      await stopServer();
    });

    it("allows a connection from an allowed origin", (done) => {
      const ws = new WebSocket(`ws://localhost:${port}/stream/ledgers`, {
        headers: { Origin: ALLOWED },
      });
      ws.on("open", () => {
        ws.close();
        done();
      });
      ws.on("error", done);
    });

    it("rejects a connection from a disallowed origin with a close or error event", (done) => {
      const ws = new WebSocket(`ws://localhost:${port}/stream/ledgers`, {
        headers: { Origin: "https://evil.com" },
      });
      // A 403 response before the handshake completes causes ws to emit "error" or "unexpected-response".
      let rejected = false;
      ws.on("unexpected-response", (req, res) => {
        expect(res.statusCode).toBe(403);
        rejected = true;
        ws.terminate();
        done();
      });
      ws.on("error", () => {
        if (!rejected) done(); // also acceptable — socket was destroyed
      });
    });

    it("allows a connection with no Origin header (non-browser client)", (done) => {
      // No Origin header — simulates curl, server-to-server, etc.
      const ws = new WebSocket(`ws://localhost:${port}/stream/ledgers`);
      ws.on("open", () => {
        ws.close();
        done();
      });
      ws.on("error", done);
    });
  });

  describe("when ALLOWED_ORIGINS is not configured", () => {
    beforeAll(async () => {
      delete process.env.ALLOWED_ORIGINS;
      jest.resetModules();
      await startServer();
    });

    afterAll(async () => {
      await stopServer();
    });

    it("allows connections from any origin", (done) => {
      const ws = new WebSocket(`ws://localhost:${port}/stream/ledgers`, {
        headers: { Origin: "https://any-site.example.com" },
      });
      ws.on("open", () => {
        ws.close();
        done();
      });
      ws.on("error", done);
    });
  });
});
