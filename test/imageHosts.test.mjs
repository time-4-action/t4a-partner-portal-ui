import { test } from "node:test";
import assert from "node:assert/strict";
import { IMAGE_SOURCES, isAllowedImage } from "../src/lib/imageHosts.js";
import nextConfig from "../next.config.mjs";

test("product pictures from the known folders are allowed, over https and without a query", () => {
  for (const { hostname, path } of IMAGE_SOURCES) {
    assert.equal(isAllowedImage(`https://${hostname}${path}2026/01/a b.jpg`), true);
    assert.equal(isAllowedImage(`http://${hostname}${path}a.jpg`), false);
    assert.equal(isAllowedImage(`https://${hostname}:8443${path}a.jpg`), false);
    assert.equal(isAllowedImage(`https://${hostname}${path}a.jpg?v=1`), false);
    assert.equal(isAllowedImage(`https://${hostname}${path}../a.jpg`), false);
    assert.equal(isAllowedImage(`https://${hostname}/a.jpg`), false);
  }
});

test("everything else is not", () => {
  for (const src of [
    "https://pictures.example.com/assets/a.jpg",
    "https://point-7.com.example.com/wp-content/uploads/a.jpg",
    "https://sub.point-7.com/wp-content/uploads/a.jpg",
    "https://point-7.com@example.com/wp-content/uploads/a.jpg",
    "//point-7.com/wp-content/uploads/a.jpg",
    "/a.jpg",
    "data:image/png;base64,AA==",
    "not a url",
    "",
    null,
    undefined,
    { url: "https://point-7.com/wp-content/uploads/a.jpg" },
  ]) {
    assert.equal(isAllowedImage(src), false, String(src));
  }
});

test("the picture service has the same list, no wildcard host, no redirects, no local paths", () => {
  const { remotePatterns, localPatterns, maximumRedirects } = nextConfig.images;
  assert.deepEqual(
    remotePatterns.map((p) => [p.protocol, p.hostname, p.port, p.pathname, p.search]),
    IMAGE_SOURCES.map((s) => ["https", s.hostname, "", `${s.path}**`, ""])
  );
  for (const p of remotePatterns) assert.doesNotMatch(p.hostname, /\*/);
  assert.equal(maximumRedirects, 0);
  assert.deepEqual(localPatterns, []);
});
