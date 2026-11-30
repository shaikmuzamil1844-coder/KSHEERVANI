/**
 * Deterministic fat-only pricing card (by design for small/informal village collectors
 * who use manual fat meters/lactometers without SNF analyzers).
 *
 * Formula: Rate (INR/L) = 15 + fat * 5
 * Examples:
 *  - 5.0% fat -> INR 40.00 / L
 *  - 5.4% fat -> INR 42.00 / L
 *  - 6.0% fat -> INR 45.00 / L
 *  - 6.2% fat -> INR 46.00 / L  (14 L = INR 644, 12 L = INR 552)
 */

export const MIN_VALID_FAT = 2.5;
export const MAX_VALID_FAT = 11.0;
export const MIN_VALID_LITERS = 0.25;
export const MAX_VALID_LITERS = 250;

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function getRatePerLiter(fat: number): number {
  return round2(15 + fat * 5);
}

export function computePayout(liters: number, fat: number): { ratePerLiter: number; payoutInr: number } {
  const ratePerLiter = getRatePerLiter(fat);
  const payoutInr = Math.round(liters * ratePerLiter * 100) / 100;
  return { ratePerLiter, payoutInr };
}

export function isFatInValidRange(fat: number): boolean {
  return Number.isFinite(fat) && fat >= MIN_VALID_FAT && fat <= MAX_VALID_FAT;
}

/**
 * If ASR drops the decimal point (e.g. 62 instead of 6.2, or 58 instead of 5.8),
 * suggest the likely decimal reading without auto-saving it.
 */
export function suggestDecimalFat(badFat: number): number | undefined {
  if (badFat >= 25 && badFat <= 110 && Number.isInteger(badFat)) {
    const candidate = round2(badFat / 10);
    if (isFatInValidRange(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export const SAMPLE_RATE_TABLE = [
  3.5, 4.0, 4.5, 5.0, 5.4, 5.8, 6.0, 6.2, 6.5, 7.0, 7.5, 8.0,
].map((fat) => ({
  fat,
  ratePerLiter: getRatePerLiter(fat),
}));

export interface FatAnomalyInfo {
  baselineAvgFat: number;
  delta: number;
  direction: 'drop' | 'spike';
}

/**
 * Compares a newly logged fat reading against the farmer's prior valid milk pours.
 * Flags sudden shifts (>= 1.5% fat difference) so the collector can double-check before payout.
 */
export function detectFatAnomaly(
  currentFat: number | null,
  priorFats: number[],
): FatAnomalyInfo | null {
  if (currentFat === null || priorFats.length === 0) return null;
  const valid = priorFats.filter((f) => Number.isFinite(f));
  if (valid.length === 0) return null;
  const avg = round2(valid.reduce((s, f) => s + f, 0) / valid.length);
  const delta = round2(currentFat - avg);
  if (Math.abs(delta) < 1.5) return null;
  return {
    baselineAvgFat: avg,
    delta,
    direction: delta < 0 ? 'drop' : 'spike',
  };
}
