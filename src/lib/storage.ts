import { SAMPLE_ROSTER } from './roster';
import type { Farmer, LedgerEntry, ShiftLanguage, ShiftRecord } from './types';

export const SHIFT_STORAGE_KEY = 'ksheervani_shift_v1';
export const HISTORY_STORAGE_KEY = 'ksheervani_shift_history_v1';
export const ROSTER_STORAGE_KEY = 'ksheervani_roster_v1';

interface StoredShiftState {
  entries: LedgerEntry[];
  shiftLocked: boolean;
  startedAt: string | null;
}

function isValidLedgerEntry(val: unknown): val is LedgerEntry {
  if (!val || typeof val !== 'object') return false;
  const e = val as Record<string, unknown>;
  const fatOk = e.fat === null || (typeof e.fat === 'number' && Number.isFinite(e.fat));
  return (
    typeof e.id === 'string' &&
    typeof e.timestamp === 'string' &&
    typeof e.farmerId === 'string' &&
    typeof e.farmerName === 'string' &&
    typeof e.liters === 'number' &&
    Number.isFinite(e.liters) &&
    fatOk &&
    typeof e.ratePerLiter === 'number' &&
    Number.isFinite(e.ratePerLiter) &&
    typeof e.payoutInr === 'number' &&
    Number.isFinite(e.payoutInr) &&
    typeof e.rawTranscript === 'string'
  );
}

function isValidFarmer(val: unknown): val is Farmer {
  if (!val || typeof val !== 'object') return false;
  const f = val as Record<string, unknown>;
  return (
    typeof f.id === 'string' &&
    typeof f.name === 'string' &&
    typeof f.teluguName === 'string' &&
    typeof f.hindiName === 'string' &&
    typeof f.village === 'string' &&
    Array.isArray(f.aliases)
  );
}

function isValidShiftRecord(val: unknown): val is ShiftRecord {
  if (!val || typeof val !== 'object') return false;
  const s = val as Record<string, unknown>;
  return (
    typeof s.id === 'string' &&
    typeof s.startedAt === 'string' &&
    typeof s.closedAt === 'string' &&
    typeof s.language === 'string' &&
    typeof s.totalLiters === 'number' &&
    typeof s.totalCashInr === 'number' &&
    Array.isArray(s.entries)
  );
}

export function loadCurrentShift(): StoredShiftState {
  try {
    const raw = localStorage.getItem(SHIFT_STORAGE_KEY);
    if (!raw) return { entries: [], shiftLocked: false, startedAt: null };
    const parsed = JSON.parse(raw) as Partial<StoredShiftState>;
    const entries = Array.isArray(parsed.entries) ? parsed.entries.filter(isValidLedgerEntry) : [];
    return {
      entries,
      shiftLocked: Boolean(parsed.shiftLocked),
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : null,
    };
  } catch {
    return { entries: [], shiftLocked: false, startedAt: null };
  }
}

export function saveCurrentShift(state: StoredShiftState): void {
  try {
    localStorage.setItem(SHIFT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadShiftHistory(): ShiftRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidShiftRecord) : [];
  } catch {
    return [];
  }
}

export function saveShiftHistory(history: ShiftRecord[]): void {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadRoster(): Farmer[] {
  try {
    const raw = localStorage.getItem(ROSTER_STORAGE_KEY);
    if (!raw) return SAMPLE_ROSTER;
    const parsed = JSON.parse(raw);
    const valid = Array.isArray(parsed) ? parsed.filter(isValidFarmer) : [];
    return valid.length > 0 ? valid : SAMPLE_ROSTER;
  } catch {
    return SAMPLE_ROSTER;
  }
}

export function saveRoster(roster: Farmer[]): void {
  try {
    localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify(roster));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildJsonBackup(
  currentShift: StoredShiftState & { language: ShiftLanguage },
  history: ShiftRecord[],
  roster: Farmer[],
): string {
  return JSON.stringify(
    {
      app: 'KsheerVani',
      exportedAt: new Date().toISOString(),
      storageModel: 'browser-localStorage-single-source-of-truth',
      currentShift,
      closedShiftHistory: history,
      roster,
    },
    null,
    2,
  );
}
