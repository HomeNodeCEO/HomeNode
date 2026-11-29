import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";

import {
  GOOGLE_SITE_VERIFICATION_CONTENT,
  GOOGLE_SITE_VERIFICATION_PATH,
  mountGoogleSiteVerification,
} from "../src/security/googleSiteVerification.js";

test("actual Express serves only the public Google proof, never a protected API", async (t) => {
  const app = express();
  app.disable("x-powered-by");
  mountGoogleSiteVerification(app);
  app.use("/api", (_req, res) => res.status(401).json({ error: "authentication_required" }));
  app.use((_req, res) => res.status(404).end());
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${base}${GOOGLE_SITE_VERIFICATION_PATH}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/plain\b/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(response.headers.get("location"), null);
  assert.equal(await response.text(), GOOGLE_SITE_VERIFICATION_CONTENT);
  const head = await fetch(`${base}${GOOGLE_SITE_VERIFICATION_PATH}`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const query = await fetch(`${base}${GOOGLE_SITE_VERIFICATION_PATH}?code=never-reflect&state=never-reflect`);
  assert.equal(await query.text(), GOOGLE_SITE_VERIFICATION_CONTENT);
  for (const path of ["/google-other.html", `/api${GOOGLE_SITE_VERIFICATION_PATH}`, "/api/accounts"]) {
    const result = await fetch(`${base}${path}`);
    assert.equal(result.status, path.startsWith("/api") ? 401 : 404);
  }
  const post = await fetch(`${base}${GOOGLE_SITE_VERIFICATION_PATH}`, { method: "POST" });
  assert.equal(post.status, 404);
});
