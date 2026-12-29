/**
 * The sources of a Shopify store as the portal reads and saves them.
 *
 * A save replaces the whole list. The store's live locations and channels are only an aid: when
 * Shopify can't be reached, or the store waits for a reconnect, the API answers with empty lists.
 * That says nothing about the stored values, so they stay as they are. The same goes for the
 * catalogue's pricelists.
 */

import { DEFAULT_PRICE_ROUNDING, normalizePriceRounding } from "./priceRounding.js";
import {
  DEFAULT_EXISTING_SALE_POLICY, DEFAULT_PRICE_FIELDS,
  normalizeCompareAtPricelist, normalizePriceFields, normalizeExistingSalePolicy,
} from "./comparePrice.js";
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

/** Whether a source sends prices. A stock-only source never does, whatever its switch says. */
export const sendsPrices = (scope) => !!scope?.syncPrices && scope.ownership !== "stock_only";

/**
 * True when a source can't start sending prices: there are no pricelists to choose from and it has
 * no stored choice. A stored source that already sends prices stays as it is.
 * @param {Object|null} stored - the source as it is stored, null for a new one
 * @param {Array} available - the catalogue's pricelists
 */
export const pricesLocked = (stored, available) =>
  !available?.length && !stored?.pricelistPriority?.length && !sendsPrices(stored);

const OWNERSHIPS = ["create_then_handoff", "stock_only", "portal_authoritative"];

export const DEFAULT_SCOPE_CONFIG = {
  ownership: "stock_only",
  syncStock: true, syncNewProducts: false, syncPrices: false, syncDescriptions: false, syncImages: false, syncTags: true,
  priceVatMode: "inclusive", priceFactor: 1, priceRounding: { ...DEFAULT_PRICE_ROUNDING }, futureDatedGuard: true,
  compareAtPricelist: null, priceFields: DEFAULT_PRICE_FIELDS, existingSalePolicy: DEFAULT_EXISTING_SALE_POLICY,
  variantOptionName: "", titlePrefix: "", publicationIds: [], reviewNewProducts: false,
};

/**
 * Merges the catalogue's real pricelists with a source's stored priority/enabled state: stored
 * names still in the catalogue keep their order + flag; new pricelists are appended; names gone
 * from the catalogue are dropped. Without a catalogue list (it failed to load, or is empty) the
 * stored choice stays as it is, whatever it holds.
 */
export function buildPricelistPriority(available, stored) {
  if (!available?.length) {
    return [...(stored || [])]
      .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
      .map((p, i) => ({ _id: p.name, name: p.name, vat: p.vat, valid_from: p.valid_from, enabled: p.enabled !== false, priority: i }));
  }
  const byName = new Map(available.map((p) => [p.name, p]));
  const storedByName = new Map((stored || []).map((p) => [p.name, p]));
  const orderedNames = (stored || [])
    .filter((s) => byName.has(s.name))
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
    .map((s) => s.name);
  const newNames = available.filter((p) => !storedByName.has(p.name)).map((p) => p.name);
  return [...orderedNames, ...newNames].map((name, idx) => {
    const a = byName.get(name);
    const s = storedByName.get(name);
    return { _id: name, name, vat: a?.vat ?? 0, valid_from: a?.valid_from ?? null, enabled: s ? s.enabled !== false : true, priority: idx };
  });
}

/** Coerces a scope into a complete, key-ordered object so two drafts compare by JSON. */
export function normalizeScope(s, pricelists) {
  return {
    type: s.type === "own_source" ? "own_source" : "export_config",
    exportConfigId: s.type === "own_source" ? undefined : (s.exportConfigId || undefined),
    feedId: s.type === "own_source" ? (s.feedId || undefined) : undefined,
    id: s.id || undefined,
    name: s.name || undefined,
    enabled: typeof s.enabled === "boolean" ? s.enabled : undefined,
    locationId: s.locationId || null,
    ownership: OWNERSHIPS.includes(s.ownership) ? s.ownership : "stock_only",
    syncStock: s.syncStock !== false,
    syncNewProducts: !!s.syncNewProducts,
    syncPrices: !!s.syncPrices,
    syncDescriptions: !!s.syncDescriptions,
    syncImages: !!s.syncImages,
    syncTags: s.syncTags !== false,
    priceVatMode: s.priceVatMode === "exclusive" ? "exclusive" : "inclusive",
    priceFactor: parsePriceFactor(s.priceFactor),
    priceRounding: normalizePriceRounding(s.priceRounding),
    futureDatedGuard: s.futureDatedGuard !== false,
    compareAtPricelist: normalizeCompareAtPricelist(s.compareAtPricelist),
    priceFields: normalizePriceFields(s.priceFields),
    existingSalePolicy: normalizeExistingSalePolicy(s.existingSalePolicy),
    variantOptionName: (s.variantOptionName || "").trim(),
    titlePrefix: (s.titlePrefix || "").trim(),
    reviewNewProducts: !!s.reviewNewProducts,
    pricelistPriority: buildPricelistPriority(pricelists, s.pricelistPriority).map((p, i) => ({ _id: p._id, name: p.name, vat: p.vat, valid_from: p.valid_from, enabled: p.enabled !== false, priority: i })),
    publicationIds: Array.isArray(s.publicationIds) ? [...s.publicationIds] : [],
    aiExportId: s.aiExportId || undefined,
  };
}

/**
 * Builds the panel's saved config from a connection record: `scopes[]` with every per-source
 * setting filled in (a source that doesn't set a value inherits the connection-level one, which
 * is how a legacy single-scope connection migrates), locations and channels checked against the
 * live lists where those are known.
 */
export function makeConfig(conn, locs, pubs, pricelists) {
  const cfg = conn.config || {};
  const storedLoc = conn.shopifyLocationId ?? cfg.shopifyLocationId ?? null;
  const validLoc = (id) => knownLocation(id ?? storedLoc, locs);
  const base = { ...DEFAULT_SCOPE_CONFIG, ...Object.fromEntries(Object.entries(cfg).filter(([k]) => k in DEFAULT_SCOPE_CONFIG)) };
  const withCfg = (s) => {
    const pick = (k) => (s[k] !== undefined ? s[k] : base[k]);
    return normalizeScope({
      ...s,
      locationId: validLoc(s.locationId),
      ownership: pick("ownership"), syncStock: pick("syncStock"), syncNewProducts: pick("syncNewProducts"), syncPrices: pick("syncPrices"),
      syncDescriptions: pick("syncDescriptions"), syncImages: pick("syncImages"), syncTags: pick("syncTags"),
      priceVatMode: pick("priceVatMode"), futureDatedGuard: pick("futureDatedGuard"), priceFactor: pick("priceFactor"), priceRounding: pick("priceRounding"),
      compareAtPricelist: pick("compareAtPricelist"), priceFields: pick("priceFields"), existingSalePolicy: pick("existingSalePolicy"),
      variantOptionName: pick("variantOptionName"), titlePrefix: pick("titlePrefix"), reviewNewProducts: pick("reviewNewProducts"),
      pricelistPriority: s.pricelistPriority ?? cfg.pricelistPriority,
      publicationIds: knownChannels(s.publicationIds ?? cfg.publicationIds, pubs),
    }, pricelists);
  };
  const withSource = (s) => s && (s.exportConfigId || s.feedId);
  let scopes = [];
  if (Array.isArray(cfg.scopes) && cfg.scopes.length) scopes = cfg.scopes.filter(withSource).map(withCfg);
  else if (cfg.scope && withSource(cfg.scope)) scopes = [withCfg({ ...cfg.scope, locationId: storedLoc })];
  else if (cfg.exportConfigId) scopes = [withCfg({ type: "export_config", exportConfigId: cfg.exportConfigId, locationId: storedLoc })];
  return { scopes, shopifyLocationId: scopes[0]?.locationId ?? validLoc(storedLoc) };
}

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
