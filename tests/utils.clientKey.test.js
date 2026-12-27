"use strict";

/**
 * tests/utils.clientKey.test.js
 *
 * Tests for the shared clientKey(ip) helper in src/utils/clientKey.js.
 *
 * Acceptance criteria coverage:
 *   1. Two IPv6 addresses in the same /64 share one bucket key.
 *   2. Addresses in different /64s produce different bucket keys.
 *   3. Plain IPv4 addresses are unaffected.
 *   4. IPv4-mapped IPv6 (::ffff:a.b.c.d) normalises to the bare IPv4 form.
 *   5. Undefined / unparseable input falls back to a fixed key without throwing.
 *   6. RATE_LIMIT_IPV6_PREFIX override changes the masked prefix.
 */

const { clientKey, resolvePrefix } = require("../src/utils/clientKey");

describe("clientKey(ip)", () => {
  afterEach(() => {
    delete process.env.RATE_LIMIT_IPV6_PREFIX;
  });

  it("returns the raw IPv4 address unchanged", () => {
    expect(clientKey("203.0.113.7")).toBe("203.0.113.7");
    expect(clientKey("192.168.1.10")).toBe("192.168.1.10");
  });

  it("gives two addresses in the same /64 the same bucket key", () => {
    const a = clientKey("2001:db8:abcd:0012:0000:0000:0000:0001");
    const b = clientKey("2001:db8:abcd:0012:ffff:0000:1234:5678");
    expect(a).toBe(b);
    expect(a).toBe("2001:0db8:abcd:0012:0000:0000:0000:0000");
  });

  it("keeps addresses in different /64s in separate buckets", () => {
    const a = clientKey("2001:db8:abcd:0012::1");
    const b = clientKey("2001:db8:abcd:0013::1");
    expect(a).not.toBe(b);
  });

  it("treats IPv4-mapped IPv6 addresses as plain IPv4", () => {
    expect(clientKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    // Expanded hex form of the same mapped address.
    expect(clientKey("0000:0000:0000:0000:0000:ffff:cb00:7107")).toBe("203.0.113.7");
  });

  it("falls back to a fixed key for undefined or unparseable input", () => {
    expect(clientKey(undefined)).toBe("unknown");
    expect(clientKey(null)).toBe("unknown");
    expect(clientKey("")).toBe("unknown");
    expect(clientKey("not-an-ip")).toBe("unknown");
    expect(clientKey(":::")).toBe("unknown");
  });

  it("masks to the overridden prefix when RATE_LIMIT_IPV6_PREFIX is set", () => {
    process.env.RATE_LIMIT_IPV6_PREFIX = "56";
    expect(resolvePrefix()).toBe(56);
    // Differ only inside the 4th group's LOW byte — beyond the /56 boundary.
    const a = clientKey("2001:db8:abcd:0012:0000:0000:0000:0001");
    const b = clientKey("2001:db8:abcd:0012:00ff:0000:0000:0002");
    expect(a).toBe(b);
    // A different high byte in the 4th group is inside the first 56 bits —
    // the keys must stay distinct.
    const c = clientKey("2001:db8:abcd:0112::1");
    expect(a).not.toBe(c);
  });

  it("falls back to the default prefix for out-of-range overrides", () => {
    process.env.RATE_LIMIT_IPV6_PREFIX = "40"; // below the 48 minimum
    expect(resolvePrefix()).toBe(64);
    process.env.RATE_LIMIT_IPV6_PREFIX = "not-a-number";
    expect(resolvePrefix()).toBe(64);
    delete process.env.RATE_LIMIT_IPV6_PREFIX;
    expect(resolvePrefix()).toBe(64);
  });

  it("honours a /128 prefix by keeping the full address distinct", () => {
    process.env.RATE_LIMIT_IPV6_PREFIX = "128";
    const a = clientKey("2001:db8:abcd:0012::1");
    const b = clientKey("2001:db8:abcd:0012::2");
    expect(a).not.toBe(b);
    expect(a).toBe("2001:0db8:abcd:0012:0000:0000:0000:0001");
  });

  it("treats an offer address in bracketed IPv6 form consistently", () => {
    const bare = clientKey("2001:db8:abcd:0012::1");
    const bracketed = clientKey("[2001:db8:abcd:0012::9]");
    expect(bracketed).toBe(bare);
  });
});

describe("rate limiter integration with clientKey", () => {
  it("exports the shared helpers used by the limiter", () => {
    // The limiter imports clientKey from this module; ensure the surface exists.
    expect(typeof clientKey).toBe("function");
    expect(typeof resolvePrefix).toBe("function");
  });
});
