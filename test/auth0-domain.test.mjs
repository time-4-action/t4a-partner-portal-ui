import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// src/lib/auth0.js with the real login library: which address does it ask for the login page?
registerHooks({
  resolve: (specifier, context, next) => next(/^next\/(server|headers|navigation)$/.test(specifier) ? `${specifier}.js` : specifier, context),
});
const { NextRequest } = (await import("next/server.js")).default;
Object.assign(process.env, { AUTH0_CLIENT_ID: "t4a-partner-portal", AUTH0_CLIENT_SECRET: "client-secret", AUTH0_SECRET: "0".repeat(64), APP_BASE_URL: "http://localhost" });

const spellings = ["login.example.com", "login.example.com/", "https://login.example.com", "https://Login.example.com/", " login.example.com/ "];
for (const [i, domain] of spellings.entries()) {
  test(`the login library works with ${JSON.stringify(domain)} as the domain`, async () => {
    process.env.AUTH0_DOMAIN = domain;
    const asked = [];
    globalThis.fetch = async (url) => {
      asked.push(String(url?.url ?? url));
      return Response.json({ issuer: "https://login.example.com", authorization_endpoint: "https://login.example.com/authorize" });
    };
    const { auth0 } = await import(`../src/lib/auth0.js?${i}`);
    const res = await auth0.middleware(new NextRequest("http://localhost/auth/login"));
    assert.deepEqual(asked, ["https://login.example.com/.well-known/openid-configuration"]);
    assert.match(res.headers.get("location"), /^https:\/\/login\.example\.com\/authorize\?/);
  });
}
