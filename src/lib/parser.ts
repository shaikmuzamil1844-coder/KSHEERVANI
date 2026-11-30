import { matchFarmerFromRoster } from './fuzzyMatch';
import { normalizeTranscript } from './numberNormalizer';
import {
  computePayout,
  isFatInValidRange,
  MAX_VALID_LITERS,
  MIN_VALID_LITERS,
  suggestDecimalFat,
} from './rateCard';
import type { Farmer, ParseOutcome, ParserContext } from './types';

const CLOSE_SHIFT_PATTERNS = [
  /\bclose\s*shift\b/i,
  /\bend\s*shift\b/i,
  /\block\s*ledger\b/i,
  /షిఫ్ట్\s*(క్లోజ్|ముగించు|బంద్)/i,
  /शिफ्ट\s*(बंद|खत्म|क्लोज)/i,
];

const CANCEL_LAST_PATTERNS = [
  /\bcancel\s*(last|entry)?\b/i,
  /\bundo\s*(last|entry)?\b/i,
  /\bdelete\s*last\b/i,
  /రద్దు\s*చేయ/i,
  /క్యాన్సిల్/i,
  /रद्द\s*करो|पिछली\s*एंट्री\s*हटाओ/i,
];

const EDIT_LAST_PATTERNS = [
  /\bwrong\s*entry\b/i,
  /\bmake\s+(it|liters|fat)\b/i,
  /\bchange\s+(to|it|liters|fat)\b/i,
  /\bupdate\s+(last|entry|to)\b/i,
  /\bcorrect\s+(to|it)\b/i,
  /తప్పు\s*ఎంట్రీ|మార్చు/i,
  /गलत\s*एंट्री|बदल|सही\s*करो/i,
];

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((p) => p.test(text));
}

function formatInrForSpeech(amount: number): string {
  return Number.isInteger(amount) ? `${amount} rupees` : `${amount.toFixed(2)} rupees`;
}

function formatEntrySpeech(farmerName: string, liters: number, payoutInr: number): string {
  return `${farmerName}, ${liters} liters, ${formatInrForSpeech(payoutInr)}`;
}

interface ExtractedQuantities {
  liters?: number;
  fat?: number;
  allNumbers: number[];
}

function extractQuantities(normalizedText: string): ExtractedQuantities {
  const litersMatch = normalizedText.match(/(\d+(?:\.\d+)?)\s*liters\b/i);
  const fatMatch =
    normalizedText.match(/(\d+(?:\.\d+)?)\s*fat\b/i) ??
    normalizedText.match(/\bfat\s*(\d+(?:\.\d+)?)/i);

  const numberMatches = Array.from(normalizedText.matchAll(/\d+(?:\.\d+)?/g)).map((m) => ({
    value: Number(m[0]),
    index: m.index ?? -1,
  }));
  const allNumbers = numberMatches.map((m) => m.value);

  let liters = litersMatch ? Number(litersMatch[1]) : undefined;
  let fat = fatMatch ? Number(fatMatch[1]) : undefined;

  const findUnusedNumber = (excludeStart: number | undefined): number | undefined =>
    numberMatches.find((m) => excludeStart === undefined || m.index < excludeStart || m.index >= excludeStart + 12)?.value;

  // Positional fallback if user spoke two numbers cleanly without repeating units:
  // e.g. "Subba Rao 14 6.2" or "Venkatesh 6 liters 6" (same numeric value twice!)
  if (liters === undefined && fat === undefined && allNumbers.length >= 2) {
    liters = allNumbers[0];
    fat = allNumbers[1];
  } else if (liters === undefined && fat !== undefined && allNumbers.length >= 2) {
    const fatIdx = fatMatch?.index;
    const other = numberMatches.find(
      (m) => fatIdx === undefined || m.index < fatIdx || m.index >= fatIdx + fatMatch![0].length,
    )?.value;
    if (other !== undefined) liters = other;
  } else if (liters !== undefined && fat === undefined && allNumbers.length >= 2) {
    const litIdx = litersMatch?.index;
    const other =
      litIdx === undefined
        ? findUnusedNumber(undefined)
        : numberMatches.find((m) => m.index < litIdx || m.index >= litIdx + litersMatch![0].length)?.value;
    if (other !== undefined) fat = other;
  } else if (liters === undefined && fat === undefined && allNumbers.length === 1) {
    // Single number without unit keyword: infer liters if no fat keyword, handled by caller/pending state
    liters = allNumbers[0];
  }

  return { liters, fat, allNumbers };
}

function resolveEditLast(
  normalizedText: string,
  context: ParserContext,
): ParseOutcome {
  const lastEntry = context.entries[0];
  if (!lastEntry) {
    return {
      kind: 'ignored_noise',
      reason: 'No previous entry to edit.',
      normalizedText,
    };
  }

  const { liters, fat, allNumbers } = extractQuantities(normalizedText);
  const mentionsFat = /\bfat\b/i.test(normalizedText);
  const mentionsLiters = /\bliters\b/i.test(normalizedText);

  let nextLiters = lastEntry.liters;
  let nextFat = lastEntry.fat;

  if (mentionsFat && fat !== undefined) {
    nextFat = fat;
  } else if (mentionsLiters && liters !== undefined) {
    nextLiters = liters;
  } else if (allNumbers.length === 1) {
    // Default single-number edit like "wrong entry, make it 12" updates liters
    nextLiters = allNumbers[0];
  } else if (liters !== undefined && fat !== undefined) {
    nextLiters = liters;
    nextFat = fat;
  } else {
    return {
      kind: 'ignored_noise',
      reason: 'Edit command did not include a new number.',
      normalizedText,
    };
  }

  if (!isFatInValidRange(nextFat)) {
    const farmer = context.roster.find((f) => f.id === lastEntry.farmerId);
    const suggestedFat = suggestDecimalFat(nextFat);
    return {
      kind: 'reprompt',
      pending: {
        reason: 'fat_out_of_range',
        farmer,
        liters: nextLiters,
        badFat: nextFat,
        suggestedFat,
        rawTranscript: normalizedText,
      },
      spokenReply: `Say fat again for ${lastEntry.farmerName}`,
      screenHint: suggestedFat
        ? `Fat ${nextFat}% is out of range (2.5–11.0). Did you mean ${suggestedFat}%?`
        : `Fat ${nextFat}% is out of range (2.5–11.0). Please say fat again.`,
      normalizedText,
    };
  }

  if (nextLiters < MIN_VALID_LITERS || nextLiters > MAX_VALID_LITERS) {
    return {
      kind: 'ignored_noise',
      reason: `Liters ${nextLiters} outside valid range.`,
      normalizedText,
    };
  }

  const { ratePerLiter, payoutInr } = computePayout(nextLiters, nextFat);
  const farmer: Farmer = context.roster.find((f) => f.id === lastEntry.farmerId) ?? {
    id: lastEntry.farmerId,
    name: lastEntry.farmerName,
    teluguName: lastEntry.farmerName,
    hindiName: lastEntry.farmerName,
    village: '',
    aliases: [],
  };

  return {
    kind: 'updated',
    targetEntryId: lastEntry.id,
    farmer,
    liters: nextLiters,
    fat: nextFat,
    ratePerLiter,
    payoutInr,
    spokenReply: `Updated to ${nextLiters} liters, ${formatInrForSpeech(payoutInr)}`,
    normalizedText,
  };
}

function resolvePendingUtterance(
  normalizedText: string,
  context: ParserContext,
): ParseOutcome {
  const pending = context.pendingEntry!;
  const { fat: extractedFat, allNumbers } = extractQuantities(normalizedText);
  const maybeNewFarmer = matchFarmerFromRoster(normalizedText, context.roster);

  // If waiting on fat (missing_fat or fat_out_of_range)
  if ((pending.reason === 'missing_fat' || pending.reason === 'fat_out_of_range') && pending.farmer && pending.liters !== undefined) {
    // If user starts speaking a new entry with a farmer name, switch to fresh entry instead of forcing stale pending
    if (maybeNewFarmer.status !== 'unmatched') {
      return evaluateNewEntry(normalizedText, context);
    }

    const candidateFat = extractedFat ?? (allNumbers.length === 1 ? allNumbers[0] : undefined);

    if (candidateFat === undefined) {
      return {
        kind: 'reprompt',
        pending,
        spokenReply: `Say fat again for ${pending.farmer.name}`,
        screenHint: `Waiting for valid fat reading (2.5–11.0) for ${pending.farmer.name} (${pending.liters} L).`,
        normalizedText,
      };
    }

    if (!isFatInValidRange(candidateFat)) {
      const suggestedFat = suggestDecimalFat(candidateFat);
      return {
        kind: 'reprompt',
        pending: {
          ...pending,
          reason: 'fat_out_of_range',
          badFat: candidateFat,
          suggestedFat,
        },
        spokenReply: `Say fat again for ${pending.farmer.name}`,
        screenHint: suggestedFat
          ? `Fat ${candidateFat}% is out of range (2.5–11.0). Did you mean ${suggestedFat}%?`
          : `Fat ${candidateFat}% is out of range (2.5–11.0). Say fat again.`,
        normalizedText,
      };
    }

    const { ratePerLiter, payoutInr } = computePayout(pending.liters, candidateFat);
    return {
      kind: 'logged',
      farmer: pending.farmer,
      liters: pending.liters,
      fat: candidateFat,
      ratePerLiter,
      payoutInr,
      spokenReply: formatEntrySpeech(pending.farmer.name, pending.liters, payoutInr),
      normalizedText,
    };
  }

  // If user spoke new numbers (e.g. "Subbarao 14 litres"), treat as a fresh entry instead of reusing stale pending liters/fat
  if (allNumbers.length > 0) {
    return evaluateNewEntry(normalizedText, context);
  }

  // If waiting on ambiguous or missing farmer (name-only reply with no numbers)
  const rosterPool =
    pending.reason === 'ambiguous_farmer' && pending.candidateFarmers?.length
      ? pending.candidateFarmers
      : context.roster;

  const farmerMatch = matchFarmerFromRoster(normalizedText, rosterPool);
  if (farmerMatch.status === 'matched' && pending.liters !== undefined) {
    const fatVal = extractedFat ?? (pending.badFat && isFatInValidRange(pending.badFat) ? pending.badFat : undefined);
    if (fatVal === undefined) {
      return {
        kind: 'reprompt',
        pending: {
          reason: 'missing_fat',
          farmer: farmerMatch.farmer,
          liters: pending.liters,
          rawTranscript: normalizedText,
        },
        spokenReply: `Say fat again for ${farmerMatch.farmer.name}`,
        screenHint: `Confirmed ${farmerMatch.farmer.name} (${pending.liters} L). Now say fat reading.`,
        normalizedText,
      };
    }
    const { ratePerLiter, payoutInr } = computePayout(pending.liters, fatVal);
    return {
      kind: 'logged',
      farmer: farmerMatch.farmer,
      liters: pending.liters,
      fat: fatVal,
      ratePerLiter,
      payoutInr,
      spokenReply: formatEntrySpeech(farmerMatch.farmer.name, pending.liters, payoutInr),
      normalizedText,
    };
  }

  return evaluateNewEntry(normalizedText, context);
}

function evaluateNewEntry(normalizedText: string, context: ParserContext): ParseOutcome {
  const { liters, fat } = extractQuantities(normalizedText);
  const farmerMatch = matchFarmerFromRoster(normalizedText, context.roster);

  const hasDairyUnit = /\b(liters|fat)\b/i.test(normalizedText);

  // Noise guard: ignore short background chatter lacking both a roster match and dairy unit
  if (farmerMatch.status === 'unmatched' && !hasDairyUnit) {
    return {
      kind: 'ignored_noise',
      reason: 'Ignored background speech (no farmer name or dairy unit detected).',
      normalizedText,
    };
  }

  if (farmerMatch.status === 'ambiguous') {
    const names = farmerMatch.candidates.map((c) => c.name).join(' or ');
    return {
      kind: 'reprompt',
      pending: {
        reason: 'ambiguous_farmer',
        candidateFarmers: farmerMatch.candidates,
        liters,
        badFat: fat,
        rawTranscript: normalizedText,
      },
      spokenReply: `Which farmer? ${names}`,
      screenHint: `Name unclear between ${names}. Say full name to confirm.`,
      normalizedText,
    };
  }

  if (farmerMatch.status === 'unmatched') {
    if (liters === undefined) {
      return {
        kind: 'ignored_noise',
        reason: 'Ignored incomplete utterance (missing farmer name and liters).',
        normalizedText,
      };
    }
    return {
      kind: 'reprompt',
      pending: {
        reason: 'missing_farmer',
        liters,
        badFat: fat,
        rawTranscript: normalizedText,
      },
      spokenReply: 'Say farmer name',
      screenHint: `Heard ${liters} liters${fat !== undefined ? `, ${fat} fat` : ''}, but farmer name was not in roster.`,
      normalizedText,
    };
  }

  // Matched a farmer
  const farmer = farmerMatch.farmer;

  if (liters === undefined || liters < MIN_VALID_LITERS || liters > MAX_VALID_LITERS) {
    return {
      kind: 'ignored_noise',
      reason: `Heard ${farmer.name}, waiting for valid liters.`,
      normalizedText,
    };
  }

  if (fat === undefined) {
    return {
      kind: 'reprompt',
      pending: {
        reason: 'missing_fat',
        farmer,
        liters,
        rawTranscript: normalizedText,
      },
      spokenReply: `Say fat again for ${farmer.name}`,
      screenHint: `Holding ${farmer.name}, ${liters} L — fat reading missing.`,
      normalizedText,
    };
  }

  if (!isFatInValidRange(fat)) {
    const suggestedFat = suggestDecimalFat(fat);
    return {
      kind: 'reprompt',
      pending: {
        reason: 'fat_out_of_range',
        farmer,
        liters,
        badFat: fat,
        suggestedFat,
        rawTranscript: normalizedText,
      },
      spokenReply: `Say fat again for ${farmer.name}`,
      screenHint: suggestedFat
        ? `Fat ${fat}% out of range (2.5–11.0). Did you mean ${suggestedFat}%?`
        : `Fat ${fat}% out of range (2.5–11.0). Say fat again for ${farmer.name}.`,
      normalizedText,
    };
  }

  const { ratePerLiter, payoutInr } = computePayout(liters, fat);
  return {
    kind: 'logged',
    farmer,
    liters,
    fat,
    ratePerLiter,
    payoutInr,
    spokenReply: formatEntrySpeech(farmer.name, liters, payoutInr),
    normalizedText,
  };
}

/**
 * Pure utterance parser for hands-free dairy collection shifts.
 */
export function parseUtterance(rawText: string, context: ParserContext): ParseOutcome {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      kind: 'ignored_noise',
      reason: 'Empty transcript.',
      normalizedText: '',
    };
  }

  const normalizedText = normalizeTranscript(trimmed);

  if (!context.shiftOpen) {
    return {
      kind: 'ignored_noise',
      reason: 'Shift is closed.',
      normalizedText,
    };
  }

  if (matchesAny(normalizedText, CLOSE_SHIFT_PATTERNS)) {
    const totalLiters = Math.round(context.entries.reduce((sum, e) => sum + e.liters, 0) * 100) / 100;
    const totalCash = Math.round(context.entries.reduce((sum, e) => sum + e.payoutInr, 0) * 100) / 100;
    return {
      kind: 'close_shift',
      spokenReply: `Shift closed. ${context.entries.length} entries, ${totalLiters} liters, total payable ${formatInrForSpeech(totalCash)}`,
      normalizedText,
    };
  }

  if (matchesAny(normalizedText, CANCEL_LAST_PATTERNS)) {
    const lastEntry = context.entries[0];
    if (!lastEntry) {
      return {
        kind: 'ignored_noise',
        reason: 'No entry to cancel.',
        normalizedText,
      };
    }
    return {
      kind: 'cancelled',
      targetEntryId: lastEntry.id,
      farmerName: lastEntry.farmerName,
      spokenReply: `Cancelled last entry for ${lastEntry.farmerName}`,
      normalizedText,
    };
  }

  if (matchesAny(normalizedText, EDIT_LAST_PATTERNS)) {
    return resolveEditLast(normalizedText, context);
  }

  if (context.pendingEntry) {
    return resolvePendingUtterance(normalizedText, context);
  }

  return evaluateNewEntry(normalizedText, context);
}
