/**
 * Where product pictures come from. next.config.mjs lets the picture service load from
 * here only, and ProductImage shows a placeholder for any other address. A new source of
 * product pictures has to be added here.
 */
export const IMAGE_SOURCES = [
  { hostname: "b2b.equipe-trading.com", path: "/uploads/image/" },
  { hostname: "point-7.com", path: "/wp-content/uploads/" },
  { hostname: "www.patrikinternational.com", path: "/assets/" },
];

/** The same rule as `remotePatterns` in next.config.mjs: https, these folders, no query. */
export function isAllowedImage(src) {
  if (typeof src !== "string") return false;
  try {
    const url = new URL(src);
    return (
      url.protocol === "https:" &&
      url.port === "" &&
      url.search === "" &&
      IMAGE_SOURCES.some((s) => url.hostname === s.hostname && url.pathname.startsWith(s.path))
    );
  } catch {
    return false;
  }
}
