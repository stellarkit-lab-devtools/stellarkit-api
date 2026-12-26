const express = require("express");
const request = require("supertest");
const {
  responseCompression,
  RESPONSE_COMPRESSION_THRESHOLD_BYTES,
} = require("../../src/middleware/responseCompression");

function createApp() {
  const app = express();
  app.use(responseCompression);
  app.get("/large", (req, res) => {
    res.json({ payload: "a".repeat(RESPONSE_COMPRESSION_THRESHOLD_BYTES * 2) });
  });
  app.get("/small", (req, res) => {
    res.json({ ok: true });
  });
  app.get("/stream", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.end("data: " + "b".repeat(RESPONSE_COMPRESSION_THRESHOLD_BYTES * 2) + "\n\n");
  });
  return app;
}

describe("Response compression middleware", () => {
  it("compresses large JSON responses for gzip clients", async () => {
    const res = await request(createApp())
      .get("/large")
      .set("Accept-Encoding", "gzip");

    expect(res.headers["content-encoding"]).toBe("gzip");
    expect(res.headers.vary).toContain("Accept-Encoding");
  });

  it("does not compress small JSON responses", async () => {
    const res = await request(createApp())
      .get("/small")
      .set("Accept-Encoding", "gzip");

    expect(res.headers["content-encoding"]).toBeUndefined();
  });

  it("does not compress event streams", async () => {
    const res = await request(createApp())
      .get("/stream")
      .set("Accept-Encoding", "gzip");

    expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
    expect(res.headers["content-encoding"]).toBeUndefined();
  });

  it("does not compress responses when the client does not accept gzip", async () => {
    const res = await request(createApp())
      .get("/large")
      .set("Accept-Encoding", "identity");

    expect(res.headers["content-encoding"]).toBeUndefined();
  });
});
