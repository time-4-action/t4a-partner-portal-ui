/**
 * Auth0 Middleware Proxy Configuration
 *
 * This file configures Next.js middleware to handle Auth0 authentication across the application.
 * It acts as a proxy for the Auth0 middleware, allowing centralized authentication handling.
 *
 * NOTE: This proxy exists due to an API inconsistency in the @auth0/nextjs-auth0 package.
 * The standard middleware.js approach may not work correctly in all scenarios, so this
 * proxy pattern is used as a workaround.
 *
 * The matcher pattern ensures the middleware runs on all routes except static assets,
 * API routes starting with _next, and common static files.
 *
 * @module proxy
 * @see {@link https://nextjs.org/docs/app/building-your-application/routing/middleware Next.js Middleware}
 */

import { auth0 } from "./lib/auth0";
import { loginStop } from "./lib/login-check";
import { NextResponse } from "next/server";

const ROLES_CLAIM = "https://time-4-action.com/roles";
const REQUIRED_ROLE = "export";

// Routes under the (protected) route group. An unauthenticated hit here is redirected to login
// with an explicit returnTo so the FULL original URL — including the query string — survives the
// round-trip. (withPageAuthRequired in the layout can't see the query in the App Router, which
// dropped params like ?connect=1&shop=… and broke the Shopify auto-connect after login.)
const PROTECTED_PREFIXES = ["/product", "/export", "/categories", "/integrations"];

function isProtectedPath(pathname) {
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

// Seconds before its end at which the token for the backend is renewed.
const RENEW_BEFORE = 60;
// After a renewal without an answer the next one waits 10 seconds, so an outage doesn't slow
// every request down.
const RETRY_MS = 10_000;
let quietUntil = 0;

/**
 * Renews the token for the backend when it is about to end, and saves it in the session cookie of
 * this response. The pages ask for the token too (getAccessToken()), but a Server Component can't
 * write cookies: a token renewed there is lost, and the refresh token it used up works only once.
 *
 * @returns {Promise<boolean>} false when the login behind this session has ended
 */
async function renewToken(request, response, { refreshToken, expiresAt }) {
  if (!refreshToken || expiresAt - Date.now() / 1000 > RENEW_BEFORE || Date.now() < quietUntil) return true;
  try {
    await auth0.getAccessToken(request, response, { refresh: true });
  } catch (error) {
    if (error.cause?.code === "invalid_grant") return false;
    // The login doesn't answer: the page opens without data from the backend, as before.
    quietUntil = Date.now() + RETRY_MS;
    console.error("[proxy] could not renew the token:", error.cause?.message ?? error.message);
  }
  return true;
}

/**
 * Middleware proxy function that delegates to Auth0's middleware handler
 * and enforces the `export` role gate on all protected routes.
 *
 * @param {Request} request - The incoming HTTP request object
 * @returns {Promise<Response>} The response from Auth0 middleware or a redirect
 */
export async function proxy(request) {
  const authResponse = await auth0.middleware(request);

  // Let Auth0 routes and the unauthorized page pass through
  if (
    request.nextUrl.pathname.startsWith("/auth") ||
    request.nextUrl.pathname === "/unauthorized"
  ) {
    return authResponse;
  }

  // Use auth0.getSession() so the encrypted session cookie is properly decrypted
  const session = await auth0.getSession(request);
  if (!session) {
    // Not logged in. For a protected route, send them to login ourselves with returnTo set to
    // the full path + query, so e.g. /integrations/shopify?connect=1&shop=… is restored after
    // login and the Shopify auto-connect resumes. Public routes (home, /contact) pass through.
    const { pathname, search } = request.nextUrl;
    if (isProtectedPath(pathname)) {
      const loginUrl = new URL("/auth/login", request.url);
      loginUrl.searchParams.set("returnTo", pathname + search);
      return NextResponse.redirect(loginUrl);
    }
    return authResponse;
  }

  const stop = await loginStop(request, session.tokenSet?.idToken);
  if (stop) return stop;

  const roles = session.user[ROLES_CLAIM] ?? [];

  if (!roles.includes(REQUIRED_ROLE)) {
    // Carry a pending Shopify-connect intent (a partner who opened the app from Shopify but
    // isn't enabled yet) so /unauthorized can show a tailored "request access" screen naming
    // the store, instead of the generic wall.
    const dest = new URL("/unauthorized", request.url);
    const shop = request.nextUrl.searchParams.get("shop");
    if (shop) {
      dest.searchParams.set("shop", shop);
      dest.searchParams.set("reason", "shopify");
    }
    return NextResponse.redirect(dest);
  }

  if (!(await renewToken(request, authResponse, session.tokenSet))) {
    const { pathname, search } = request.nextUrl;
    if (pathname.startsWith("/nextapi/")) return NextResponse.json({ error: "Log in again." }, { status: 401 });
    const loginUrl = new URL("/auth/login", request.url);
    loginUrl.searchParams.set("returnTo", pathname + search);
    return NextResponse.redirect(loginUrl);
  }

  return authResponse;
}

/**
 * Middleware configuration that defines which routes should be processed.
 *
 * The matcher uses a negative lookahead regex to exclude:
 * - _next/static: Next.js static assets
 * - _next/image: Next.js Image Optimization API
 * - favicon.ico: Site favicon
 * - sitemap.xml: Sitemap file
 * - robots.txt: Robots exclusion file
 * - healthz: liveness probe for the CI deploy (no session needed)
 *
 * All other routes will be processed by the Auth0 middleware.
 *
 * @type {Object}
 * @property {string[]} matcher - Array of path patterns to match
 */
export const config = {
  matcher: [
    // Each by its exact path, so nothing that only starts like one of these skips the checks.
    "/((?!_next/static/|_next/image$|favicon\\.ico$|sitemap\\.xml$|robots\\.txt$|healthz$).*)",
  ],
};
