import type { LedgerEntry } from './types';

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and safely escapes CSV cells.
 */
export function csvEscape(value: string | number): string {
  let str = String(value);
  if (FORMULA_TRIGGER.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildShiftCsv(entries: LedgerEntry[], shiftLabel: string): string {
  const header = [
    'Shift',
    'Timestamp',
    'Entry Type',
    'Farmer ID',
    'Farmer Name',
    'Liters',
    'Fat (%)',
    'Rate (INR/L)',
    'Payout (INR)',
    'Balance/Note (INR)',
    'Edited',
    'Raw Transcript',
  ];

  const rows = [...entries]
    .reverse()
    .map((e) => [
      shiftLabel,
      e.timestamp,
      e.entryKind === 'balance'
        ? e.noteLabel || 'Balance'
        : e.entryKind === 'milk_pending_fat'
          ? 'Milk (Fat Pending)'
          : 'Milk',
      e.farmerId,
      e.farmerName,
      e.liters.toFixed(2),
      e.fat === null ? 'Pending' : e.fat.toFixed(1),
      e.ratePerLiter.toFixed(2),
      e.payoutInr.toFixed(2),
      (e.balanceInr ?? 0).toFixed(2),
      e.edited ? 'Yes' : 'No',
      e.rawTranscript,
    ]);

  return [header, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadCsv(filename: string, csvContent: string): void {
  downloadTextFile(filename, csvContent, 'text/csv;charset=utf-8;');
}
