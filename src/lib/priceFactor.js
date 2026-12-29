// The multiplier every pushed price is run through. Keeps up to 6 decimals so an exchange rate
// stays exact; `1` means "leave prices as they are".
export const PRICE_FACTOR_DECIMALS = 6;

/** Parses typed input into a stored factor — tolerates "11,4" / "11." and never persists ≤ 0. */
export const parsePriceFactor = (text) => {
  const n = Number(String(text ?? "").trim().replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return 1;
  const p = 10 ** PRICE_FACTOR_DECIMALS;
  return Math.round(Math.min(n, 1_000_000) * p) / p;
};
