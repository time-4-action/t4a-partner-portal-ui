/**
 * The end of a store connect: the texts for the ways it can fail, and how a claimed store gets into
 * the list the page shows.
 */

// Friendly text for the failure reasons the API sends back.
const REASON_TEXT = {
  STORE_IN_USE: "This store is already connected to another portal account. Disconnect it there first, then connect it again here.",
  state_shop_mismatch: "The store you entered didn't match the store you approved on Shopify. Enter your permanent .myshopify.com name (Shopify admin → Settings → Domains), then connect again.",
  state_expired: "That took too long, so the connection link expired. Please connect again.",
  state_bad_signature: "The connection link couldn't be verified. Connect again; if it keeps happening, the API may have restarted mid-connect.",
  state_missing: "Shopify didn't return the connection link. Please connect again.",
  state_not_custom: "The install came back on the wrong callback. Check your app's Redirect URL is exactly the one from the guide (…/shopify/callback-custom).",
};

/** Text for `?shopify=error&reason=…`, where the browser lands after a failed install. */
export function connectErrorText(reason) {
  return REASON_TEXT[reason] || `Connection failed (${reason || "unknown error"}).`;
}

/**
 * Text for a claim the API refused. A server error (5xx) gets the general text, its message is not
 * meant for people.
 */
export function claimErrorText(status, data) {
  if (REASON_TEXT[data?.code]) return REASON_TEXT[data.code];
  if (status < 500 && data?.error) return data.error;
  return "We couldn't finish connecting your store. Please connect it again.";
}

export const connKey = (c) => c._id || c.shopDomain;

/**
 * The stores with a claimed one added, or put in place of the record it had before. The mark makes
 * {@link panelKey} change, so an open panel of that store starts over with its new state.
 */
export function withClaimedStore(stores, claimed) {
  const old = stores.find((c) => connKey(c) === connKey(claimed));
  const store = { ...claimed, claims: (old?.claims || 0) + 1 };
  return old ? stores.map((c) => (c === old ? store : c)) : [...stores, store];
}

/** React key of a store's panel. */
export const panelKey = (c) => `${connKey(c)}:${c.claims || 0}`;
