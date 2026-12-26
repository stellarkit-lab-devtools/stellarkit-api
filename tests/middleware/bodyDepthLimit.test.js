const request = require("supertest");
const express = require("express");
const bodyDepthLimit = require("../../src/middleware/bodyDepthLimit");

describe("bodyDepthLimit middleware", () => {
  let app;

  beforeEach(() => {
    app = express();
    app.use(express.json());
    app.use(bodyDepthLimit());
    app.post("/test", (req, res) => {
      res.json({ success: true });
    });
  });

  describe("Depth limits", () => {
    it("should pass for a flat object", async () => {
      const response = await request(app)
        .post("/test")
        .send({ a: 1, b: 2, c: 3 });

      expect(response.status).toBe(200);
    });

    it("should pass for nested objects at default depth limit (20)", async () => {
      // Create a nested object with 15 levels
      let obj = { value: "leaf" };
      for (let i = 0; i < 15; i++) {
        obj = { nested: obj };
      }

      const response = await request(app).post("/test").send(obj);
      expect(response.status).toBe(200);
    });

    it("should return 400 when depth exceeds limit", async () => {
      // Create a deeply nested object (25 levels > 20 default)
      let obj = { value: "leaf" };
      for (let i = 0; i < 25; i++) {
        obj = { nested: obj };
      }

      const response = await request(app).post("/test").send(obj);
      expect(response.status).toBe(400);
      expect(response.body.error).toContain("depth limit");
    });

    it("should allow custom depth limit", async () => {
      const customMiddleware = bodyDepthLimit({ maxDepth: 5 });

      const testApp = express();
      testApp.use(express.json());
      testApp.use(customMiddleware);
      testApp.post("/test", (req, res) => res.json({ success: true }));

      // Create object with 6 levels (should fail with maxDepth: 5)
      let obj = { value: "leaf" };
      for (let i = 0; i < 6; i++) {
        obj = { nested: obj };
      }

      const response = await request(testApp).post("/test").send(obj);
      expect(response.status).toBe(400);
    });
  });

  describe("Key count limits", () => {
    it("should pass for object with few keys", async () => {
      const response = await request(app)
        .post("/test")
        .send({ a: 1, b: 2, c: 3, d: 4, e: 5 });

      expect(response.status).toBe(200);
    });

    it("should return 400 when key count exceeds limit (1000 default)", async () => {
      // Create object with 1100 keys
      const obj = {};
      for (let i = 0; i < 1100; i++) {
        obj[`key${i}`] = i;
      }

      const response = await request(app).post("/test").send(obj);
      expect(response.status).toBe(400);
      expect(response.body.error).toContain("key limit");
    });

    it("should allow custom key limit", async () => {
      const customMiddleware = bodyDepthLimit({ maxKeys: 10 });

      const testApp = express();
      testApp.use(express.json());
      testApp.use(customMiddleware);
      testApp.post("/test", (req, res) => res.json({ success: true }));

      // Create object with 15 keys (should fail with maxKeys: 10)
      const obj = {};
      for (let i = 0; i < 15; i++) {
        obj[`key${i}`] = i;
      }

      const response = await request(testApp).post("/test").send(obj);
      expect(response.status).toBe(400);
    });
  });

  describe("Edge cases", () => {
    it("should handle arrays at depth limit", async () => {
      const deepArray = { items: [1, 2, 3, { a: { b: { c: { d: {} } } } } };
      const response = await request(app).post("/test").send(deepArray);
      expect(response.status).toBe(200);
    });

    it("should handle null and undefined values", async () => {
      const response = await request(app)
        .post("/test")
        .send({ a: null, b: undefined, c: "value" });

      expect(response.status).toBe(200);
    });

    it("should handle empty objects", async () => {
      const response = await request(app)
        .post("/test")
        .send({});

      expect(response.status).toBe(200);
    });

    it("should handle empty arrays", async () => {
      const response = await request(app)
        .post("/test")
        .send({ arr: [] });

      expect(response.status).toBe(200);
    });

    it("should skip non-object bodies", async () => {
      const testApp = express();
      testApp.use(express.json());
      testApp.use(bodyDepthLimit());
      testApp.post("/test", (req, res) => res.json({ success: true }));

      // Send a string instead of an object
      const response = await request(testApp)
        .post("/test")
        .set("Content-Type", "text/plain")
        .send("not a json object");

      // Should pass through (the middleware skips validation for non-objects)
      expect(response.status).toBe(200);
    });
  });

  describe("at limit values", () => {
    it("should pass when depth is exactly at limit", async () => {
      const customMiddleware = bodyDepthLimit({ maxDepth: 10 });

      const testApp = express();
      testApp.use(express.json());
      testApp.use(customMiddleware);
      testApp.post("/test", (req, res) => res.json({ success: true }));

      // Create object with exactly 10 levels
      let obj = { value: "leaf" };
      for (let i = 0; i < 9; i++) {
        obj = { nested: obj };
      }

      const response = await request(testApp).post("/test").send(obj);
      expect(response.status).toBe(200);
    });

    it("should pass when key count is exactly at limit", async () => {
      const customMiddleware = bodyDepthLimit({ maxKeys: 100 });

      const testApp = express();
      testApp.use(express.json());
      testApp.use(customMiddleware);
      testApp.post("/test", (req, res) => res.json({ success: true }));

      // Create object with exactly 100 keys
      const obj = {};
      for (let i = 0; i < 100; i++) {
        obj[`key${i}`] = i;
      }

      const response = await request(testApp).post("/test").send(obj);
      expect(response.status).toBe(200);
    });

    it("should fail when depth is one over limit", async () => {
      const customMiddleware = bodyDepthLimit({ maxDepth: 10 });

      const testApp = express();
      testApp.use(express.json());
      testApp.use(customMiddleware);
      testApp.post("/test", (req, res) => res.json({ success: true }));

      // Create object with 11 levels (one over)
      let obj = { value: "leaf" };
      for (let i = 0; i < 10; i++) {
        obj = { nested: obj };
      }

      const response = await request(testApp).post("/test").send(obj);
      expect(response.status).toBe(400);
    });

    it("should fail when key count is one over limit", async () => {
      const customMiddleware = bodyDepthLimit({ maxKeys: 100 });

      const testApp = express();
      testApp.use(express.json());
      testApp.use(customMiddleware);
      testApp.post("/test", (req, res) => res.json({ success: true }));

      // Create object with 101 keys (one over)
      const obj = {};
      for (let i = 0; i < 101; i++) {
        obj[`key${i}`] = i;
      }

      const response = await request(testApp).post("/test").send(obj);
      expect(response.status).toBe(400);
    });
  });

  describe("stack overflow protection", () => {
    it("should not overflow the stack with deeply nested structures", async () => {
      // Create maximum allowed depth to verify iterative approach works
      let obj = { value: "leaf" };
      for (let i = 0; i < 1000; i++) {
        obj = { nested: obj };
      }

      // This should complete without stack overflow (maxDepth is 20 so it will fail with 400)
      const response = await request(app).post("/test").send(obj);
      expect(response.status).toBe(400);
      expect(response.body.error).toContain("depth limit");
    });
  });
});