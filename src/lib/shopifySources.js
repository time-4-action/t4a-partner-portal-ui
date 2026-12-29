/**
 * The sources of a Shopify store as the portal reads and saves them.
 *
 * A save replaces the whole list. The store's live locations and channels are only an aid: when
 * Shopify can't be reached, or the store waits for a reconnect, the API answers with empty lists.
 * That says nothing about the stored values, so they stay as they are.
 */

import { normalizePriceRounding } from "./priceRounding.js";
import { normalizeCompareAtPricelist, normalizePriceFields, normalizeExistingSalePolicy } from "./comparePrice.js";
import { parsePriceFactor } from "./priceFactor.js";

/** The stored location, or the store's first one when the stored one is gone from the live list. */
export function knownLocation(id, live) {
  if (!live.length) return id;
  return live.some((l) => l.id === id) ? id : live[0].id;
}

/** The stored channels without the ones that are gone from the live list. */
export function knownChannels(ids, live) {
  if (!live.length) return ids || [];
  return (ids || []).filter((id) => live.some((p) => p.id === id));
}

/** The first source that has no location, which can't be saved: the API would pick one for it. */
export const sourceWithoutLocation = (scopes) => scopes.find((s) => !s.locationId) || null;

/**
 * The PUT body for a set of sources: the cleaned sources + the first one mirrored to the top level.
 * It replaces the stored list, so every source given has to be in it: check
 * {@link sourceWithoutLocation} first.
 */
export function buildConfigPayload(scopes, previous) {
  const cleanOne = (s) => ({
    type: s.type,
    ...(s.type === "own_source" ? { feedId: s.feedId } : { exportConfigId: s.exportConfigId }),
    // Identity keys the Sources API set — sending them keeps a source's id stable across saves.
    ...(s.id ? { id: s.id } : {}),
    ...(s.name ? { name: s.name } : {}),
    ...(typeof s.enabled === "boolean" ? { enabled: s.enabled } : {}),
    locationId: s.locationId,
    ownership: s.ownership ?? "stock_only",
    syncStock: s.syncStock ?? true,
    syncNewProducts: !!s.syncNewProducts,
    syncPrices: !!s.syncPrices,
    syncDescriptions: !!s.syncDescriptions,
    syncImages: !!s.syncImages,
    syncTags: s.syncTags ?? true,
    priceVatMode: s.priceVatMode ?? "inclusive",
    // Every pricing / creation field is always present so a source can never inherit another
    // source's value through the connection-level fallback.
    priceFactor: parsePriceFactor(s.priceFactor),
    priceRounding: normalizePriceRounding(s.priceRounding),
    futureDatedGuard: s.futureDatedGuard ?? true,
    compareAtPricelist: normalizeCompareAtPricelist(s.compareAtPricelist),
    priceFields: normalizePriceFields(s.priceFields),
    existingSalePolicy: normalizeExistingSalePolicy(s.existingSalePolicy),
    variantOptionName: (s.variantOptionName || "").trim(),
    titlePrefix: (s.titlePrefix || "").trim(),
    // Review before publish: new products are created as drafts for a person to approve.
    reviewNewProducts: !!s.reviewNewProducts,
    // Only the resolution-relevant fields; vat/valid_from are re-derived from the catalogue.
    pricelistPriority: (s.pricelistPriority || []).map((p, i) => ({ name: p.name, enabled: p.enabled !== false, priority: p.priority ?? i })),
    publicationIds: s.publicationIds || [],
    ...(s.aiExportId ? { aiExportId: s.aiExportId } : {}),
  });
  const cleanScopes = scopes
    .filter((s) => (s.type === "own_source" ? s.feedId : s.exportConfigId))
    .map(cleanOne);
  const first = cleanScopes[0] || (previous ? cleanOne(previous) : null);
  const { type, exportConfigId, feedId, id, name, enabled, locationId, aiExportId, ...top } = first || {};
  return {
    shopifyLocationId: cleanScopes[0]?.locationId ?? null,
    config: { ...top, scopes: cleanScopes },
  };
}
