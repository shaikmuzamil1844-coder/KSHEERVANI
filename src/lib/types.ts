export type ShiftLanguage = 'te-IN' | 'en-IN' | 'hi-IN';

export interface Farmer {
  id: string;
  name: string;
  teluguName: string;
  hindiName: string;
  village: string;
  aliases: string[];
}

export interface LedgerEntry {
  id: string;
  timestamp: string;
  farmerId: string;
  farmerName: string;
  liters: number;
  fat: number;
  ratePerLiter: number;
  payoutInr: number;
  rawTranscript: string;
  edited?: boolean;
  editHistory?: string[];
}

export interface ShiftRecord {
  id: string;
  startedAt: string;
  closedAt: string;
  language: ShiftLanguage;
  totalEntries: number;
  totalLiters: number;
  totalCashInr: number;
  entries: LedgerEntry[];
}

export type PendingReason = 'missing_fat' | 'fat_out_of_range' | 'ambiguous_farmer' | 'missing_farmer';

export interface PendingEntry {
  reason: PendingReason;
  farmer?: Farmer;
  candidateFarmers?: Farmer[];
  liters?: number;
  badFat?: number;
  suggestedFat?: number;
  rawTranscript: string;
}

export interface ParserContext {
  shiftOpen: boolean;
  language: ShiftLanguage;
  roster: Farmer[];
  entries: LedgerEntry[];
  pendingEntry: PendingEntry | null;
}

export type ParseOutcome =
  | {
      kind: 'logged';
      farmer: Farmer;
      liters: number;
      fat: number;
      ratePerLiter: number;
      payoutInr: number;
      spokenReply: string;
      normalizedText: string;
    }
  | {
      kind: 'updated';
      targetEntryId: string;
      farmer: Farmer;
      liters: number;
      fat: number;
      ratePerLiter: number;
      payoutInr: number;
      spokenReply: string;
      normalizedText: string;
    }
  | {
      kind: 'cancelled';
      targetEntryId: string;
      farmerName: string;
      spokenReply: string;
      normalizedText: string;
    }
  | {
      kind: 'reprompt';
      pending: PendingEntry;
      spokenReply: string;
      screenHint: string;
      normalizedText: string;
    }
  | {
      kind: 'close_shift';
      spokenReply: string;
      normalizedText: string;
    }
  | {
      kind: 'ignored_noise';
      reason: string;
      normalizedText: string;
    };
