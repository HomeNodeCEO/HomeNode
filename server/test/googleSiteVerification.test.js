import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  GOOGLE_SITE_VERIFICATION_CONTENT,
  GOOGLE_SITE_VERIFICATION_PATH,
  mountGoogleSiteVerification,
} from "../src/security/googleSiteVerification.js";

test("Google verification mounts only the exact issued file, not a static directory", () => {
  const routes = [];
  mountGoogleSiteVerification({ get: (...args) => routes.push(args) });
  assert.equal(routes.length, 1);
  assert.equal(routes[0][0], "/googled159952aa6b19707.html");
  assert.equal(routes[0][0], GOOGLE_SITE_VERIFICATION_PATH);
  assert.equal(typeof routes[0][1], "function");
});

test("Google verification returns only the issued literal and never reads caller data", () => {
  let handler;
  mountGoogleSiteVerification({ get: (_path, route) => { handler = route; } });
  const values = {};
  const response = {
    set: (name, value) => { values[name] = value; return response; },
    type: (value) => { values.type = value; return response; },
    send: (value) => { values.body = value; return response; },
  };
  const forbiddenRequest = new Proxy({}, {
    get() { throw new Error("verification must not read request credentials or input"); },
  });
  assert.equal(handler(forbiddenRequest, response), response);
  assert.deepEqual(values, {
    "cache-control": "no-store",
    type: "text/plain",
    body: "google-site-verification: googled159952aa6b19707.html",
  });
  assert.equal(values.body, GOOGLE_SITE_VERIFICATION_CONTENT);
});

test("Google verification rejects an invalid app binding", () => {
  for (const app of [undefined, null, {}, { get: true }]) {
    assert.throws(() => mountGoogleSiteVerification(app), /site_verification_app_required/);
  }
});

test("Google verification keeps security headers and the API authentication boundary intact", () => {
  const source = readFileSync(new URL("../src/oldServer.js", import.meta.url), "utf8");
  const security = source.indexOf("app.use(securityHeaders);");
  const verification = source.indexOf("mountGoogleSiteVerification(app);");
  const boundary = source.indexOf("mountApplicationRouteBoundary(app, {");
  assert.ok(security >= 0 && verification > security && boundary > verification);
  assert.equal(source.match(/mountGoogleSiteVerification\(app\);/g)?.length, 1);
  const helper = readFileSync(new URL("../src/security/googleSiteVerification.js", import.meta.url), "utf8");
  assert.doesNotMatch(helper, /express\.static|sendFile|readFile|process\.env|\.redirect\(|\.query\b|\.cookie\b/);
});
