import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { registerHooks } from "node:module";

// src/proxy.js as Next.js runs it, with a made-up session instead of the Auth0 client.
globalThis.proxyTest = {};
const AUTH0 = `export const auth0 = {
  middleware: async () => globalThis.proxyTest.next(),
  getSession: async () => globalThis.proxyTest.session,
  getAccessToken: async (request, response, options) => globalThis.proxyTest.renew(request, response, options),
};`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./lib/auth0") return { url: `data:text/javascript,${encodeURIComponent(AUTH0)}`, shortCircuit: true };
    if (specifier === "./lib/login-check") return next("./lib/login-check.js", context);
    if (specifier === "next/server") return next("next/server.js", context);
    return next(specifier, context);
  },
});
const { NextRequest, NextResponse } = (await import("next/server.js")).default;
const { unstable_doesMiddlewareMatch: matches } = (await import("next/experimental/testing/server.js")).default;
const { proxy, config } = await import("../src/proxy.js");

const fakes = globalThis.proxyTest;
fakes.next = () => NextResponse.next();
const realFetch = globalThis.fetch;
const realError = console.error;
let logins = 0;
let asked;
let renewed;
let logged;

function loginWith(...roles) {
  fakes.session = {
    user: { sub: "auth0|ana", "https://time-4-action.com/roles": roles },
    tokenSet: { idToken: `token-${++logins}`, refreshToken: "refresh", expiresAt: Date.now() / 1000 + 600 },
  };
}
async function open(path) {
  const res = await proxy(new NextRequest(`http://localhost${path}`));
  return { status: res.status, to: res.headers.get("location")?.replace("http://localhost", ""), next: res.headers.get("x-middleware-next") === "1", res };
}
function answer(make) {
  globalThis.fetch = async (url, init) => {
    asked.push({ url: String(url), body: JSON.parse(init.body) });
    return make();
  };
}

beforeEach(() => {
  asked = [];
  renewed = [];
  logged = [];
  console.error = (...line) => logged.push(line.join(" "));
  fakes.renew = async (request, response, options) => void renewed.push(options);
  Object.assign(process.env, { AUTH0_DOMAIN: "tenant.eu.auth0.com", AUTH0_CLIENT_ID: "t4a-partner-portal", AUTH0_CLIENT_SECRET: "client-secret" });
  answer(() => assert.fail("asked the login service"));
});
afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
});

const paths = readdirSync("src/app", { recursive: true })
  .filter((f) => /(^|\/)(page|route)\.js$/.test(f))
  .map((f) => "/" + f.split("/").slice(0, -1).filter((part) => !part.startsWith("(")).join("/").replace(/\[\w+\]/g, "a.png"))
  .filter((p) => p !== "/healthz" && p !== "/unauthorized");

test("someone with a login needs the export role on every page and route", async () => {
  assert.ok(paths.length > 50);
  for (const path of paths) {
    assert.equal(matches({ config, url: path }), true, path);
    loginWith("ai");
    const refused = await open(path);
    assert.deepEqual([refused.status, refused.to], [307, "/unauthorized"], path);
    loginWith("export");
    assert.equal((await open(path)).next, true, path);
  }
});

test("the role is asked for whatever a path starts or ends with", async () => {
  for (const path of ["/export/x.png", "/categories/favicon.ico", "/nextapi/exports/x.svg", "/nextapi/x.ico", "/x.png", "/healthzx", "/healthz/x", "/favicon.icox", "/_next/image/x"]) {
    assert.equal(matches({ config, url: path }), true, path);
    loginWith("ai");
    assert.equal((await open(path)).to, "/unauthorized", path);
  }
});

test("images, icons and the health check open without a login", async () => {
  for (const path of ["/healthz", "/favicon.ico", "/_next/static/chunks/a.js", "/_next/image?url=%2Fnext.svg&w=64&q=75"]) assert.equal(matches({ config, url: path }), false, path);
  fakes.session = null;
  for (const file of readdirSync("public")) assert.equal((await open(`/${file}`)).next, true, file);
});

test("without a login the protected pages lead to it and the public ones open", async () => {
  fakes.session = null;
  assert.equal((await open("/integrations/shopify?connect=1&shop=test.myshopify.com")).to, "/auth/login?returnTo=%2Fintegrations%2Fshopify%3Fconnect%3D1%26shop%3Dtest.myshopify.com");
  for (const path of ["/", "/contact"]) assert.equal((await open(path)).next, true, path);
});

test("the login check asks nobody while Auth0 is the login", async () => {
  for (const domain of ["tenant.eu.auth0.com", "tenant.eu.auth0.com/", "https://Tenant.EU.Auth0.com/", ""]) {
    process.env.AUTH0_DOMAIN = domain;
    loginWith("export");
    assert.equal((await open("/export")).next, true, domain);
  }
  assert.deepEqual(asked, []);
});

test("the login check asks once for a login that counts", async () => {
  process.env.AUTH0_DOMAIN = "https://Login.example.com/";
  answer(() => Response.json({ active: true }));
  loginWith("export");
  assert.equal((await open("/export")).next, true);
  assert.equal((await open("/nextapi/exports")).next, true);
  assert.deepEqual(asked, [
    { url: "https://login.example.com/api/auth/session-check", body: { client_id: "t4a-partner-portal", client_secret: "client-secret", id_token: `token-${logins}` } },
  ]);
});

test("someone whose login ended goes to the login, scripts get 401", async () => {
  process.env.AUTH0_DOMAIN = "login.example.com";
  answer(() => Response.json({ active: false }));
  loginWith("export");
  const page = await open("/export?x=1");
  assert.deepEqual([page.status, page.to], [303, "/auth/login?returnTo=%2Fexport%3Fx%3D1"]);
  assert.equal((await open("/nextapi/exports")).status, 401);
});

test("the token for the backend is renewed in the last minute, not before", async () => {
  loginWith("export");
  assert.equal((await open("/export")).next, true);
  assert.deepEqual(renewed, []);
  fakes.session.tokenSet.expiresAt = Date.now() / 1000 + 50;
  fakes.renew = async (request, response, options) => {
    renewed.push(options);
    response.cookies.set("__session", "new");
  };
  const { next, res } = await open("/export");
  assert.equal(next, true);
  assert.equal(res.cookies.get("__session").value, "new");
  assert.deepEqual(renewed, [{ refresh: true }]);
  delete fakes.session.tokenSet.refreshToken;
  await open("/export");
  assert.equal(renewed.length, 1);
});

test("a refused renewal leads to the login, a login service that is away does not", async () => {
  loginWith("export");
  fakes.session.tokenSet.expiresAt = Date.now() / 1000 - 5;
  fakes.renew = async () => {
    throw Object.assign(new Error("expired"), { cause: Object.assign(new Error("invalid refresh token"), { code: "invalid_grant" }) });
  };
  assert.equal((await open("/export?x=1")).to, "/auth/login?returnTo=%2Fexport%3Fx%3D1");
  assert.equal((await open("/nextapi/exports")).status, 401);
  assert.deepEqual(logged, []);
  fakes.renew = async () => {
    throw new Error("no answer");
  };
  assert.equal((await open("/export")).next, true);
  assert.equal((await open("/nextapi/exports")).next, true); // tried again after 10 seconds, not for every request
  assert.deepEqual(logged, ["[proxy] could not renew the token: no answer"]);
});

for (const [what, first] of [["lost", () => { throw new Error("no answer"); }], ["a 502", () => new Response("", { status: 502 })]]) {
  test(`the login check asks a second time when the first answer is ${what}`, async () => {
    process.env.AUTH0_DOMAIN = "login.example.com";
    answer(() => (asked.length === 1 ? first() : Response.json({ active: true })));
    loginWith("export");
    assert.equal((await open("/export")).next, true);
    assert.equal(asked.length, 2);
    assert.deepEqual(logged, []);
  });
}

// Last: after a failed question the check waits 10 seconds before it asks again.
test("without an answer from the login service there is an error page", async () => {
  process.env.AUTH0_DOMAIN = "login.example.com";
  answer(() => new Response("", { status: 502 }));
  loginWith("export");
  assert.equal((await open("/export")).status, 503);
  assert.equal((await open("/nextapi/exports")).status, 503);
  assert.equal(asked.length, 2); // both for the first page, none for the second
  assert.deepEqual(logged, ["[login-check] the login service answered 502"]);
});
