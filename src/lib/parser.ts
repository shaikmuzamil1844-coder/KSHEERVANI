import { extractAutoFarmerName, matchFarmerFromRoster } from './fuzzyMatch';
import { normalizeTranscript } from './numberNormalizer';
import {
  computePayout,
  isFatInValidRange,
  MAX_VALID_LITERS,
  MIN_VALID_LITERS,
  suggestDecimalFat,
} from './rateCard';
import type { Farmer, LedgerEntry, ParseOutcome, ParserContext } from './types';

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

const QUERY_SUMMARY_PATTERNS = [
  /\btotal\s+(?:for|of)\b/i,
  /\bhow\s+much\b/i,
  /\bcheck\s+(?:total|shift|[a-z]+)/i,
  /\b(?:shift|today)\s+total\b/i,
  /\b[a-z]+\s+total\b/i,
  /టోటల్|మొత్తం|ఎంత/i,
  /टोटल|कुल|कितना/i,
];

const TTS_ECHO_PATTERNS = [
  /\b(?:noted|notice)\s+fat\s+pending\b/i,
  /\bfat\s+pending\b/i,
  /\bsay\s+fat\s+again\b/i,
  /\b(?:balance|advance|paid)\s+noted\b/i,
  /\bupdated\s+to\s+\d+(?:\.\d+)?\s+liters\b/i,
  /\bshift\s+closed\b/i,
  /\bcancelled\s+last\s+entry\b/i,
  /\bwhich\s+farmer\b/i,
  /ఫ్యాట్\s*పెండింగ్|బ్యాలెన్స్\s*నమోదు|షిఫ్ట్\s*ముగిసింది|మళ్ళీ\s*ఫ్యాట్\s*చెప్పండి|రద్దు\s*చేయబడింది/i,
  /फैट\s*बाकी|बैलेंस\s*दर्ज|शिफ्ट\s*बंद\s*हुई|फिर\s*से\s*फैट\s*बोलें|रद्द\s*की\s*गई/i,
];

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((p) => p.test(text));
}

function resolveReplyLanguage(rawText: string, shiftLang: ParserContext['language']): ParserContext['language'] {
  if (/[\u0C00-\u0C7F]/.test(rawText)) return 'te-IN';
  if (/[\u0900-\u097F]/.test(rawText)) return 'hi-IN';
  return shiftLang;
}

function localizedFarmerName(farmer: Farmer, lang: ParserContext['language']): string {
  if (lang === 'te-IN') return farmer.teluguName || farmer.name;
  if (lang === 'hi-IN') return farmer.hindiName || farmer.name;
  return farmer.name;
}

function formatInrForSpeech(amount: number, lang: ParserContext['language'] = 'en-IN'): string {
  const numStr = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  if (lang === 'te-IN') return `${numStr} రూపాయలు`;
  if (lang === 'hi-IN') return `${numStr} रुपये`;
  return `${numStr} rupees`;
}

function formatEntrySpeech(farmer: Farmer, liters: number, payoutInr: number, lang: ParserContext['language']): string {
  const name = localizedFarmerName(farmer, lang);
  if (lang === 'te-IN') return `${name}, ${liters} లీటర్లు, ${formatInrForSpeech(payoutInr, lang)}`;
  if (lang === 'hi-IN') return `${name}, ${liters} लीटर, ${formatInrForSpeech(payoutInr, lang)}`;
  return `${name}, ${liters} liters, ${formatInrForSpeech(payoutInr, lang)}`;
}

function formatSayFatAgain(farmer: Farmer, lang: ParserContext['language']): string {
  const name = localizedFarmerName(farmer, lang);
  if (lang === 'te-IN') return `${name} కోసం మళ్ళీ ఫ్యాట్ చెప్పండి`;
  if (lang === 'hi-IN') return `${name} के लिए फिर से फैट बोलें`;
  return `Say fat again for ${name}`;
}

function formatPendingFatSpeech(farmer: Farmer, liters: number, lang: ParserContext['language']): string {
  const name = localizedFarmerName(farmer, lang);
  if (lang === 'te-IN') return `${name}, ${liters} లీటర్లు నమోదు, ఫ్యాట్ పెండింగ్`;
  if (lang === 'hi-IN') return `${name}, ${liters} लीटर दर्ज, फैट बाकी`;
  return `${name}, ${liters} liters noted, fat pending`;
}

function formatBalanceSpeech(farmer: Farmer, amount: number, noteLabel: string, lang: ParserContext['language']): string {
  const name = localizedFarmerName(farmer, lang);
  const inr = formatInrForSpeech(amount, lang);
  if (lang === 'te-IN') {
    const teLabel = noteLabel === 'Advance' ? 'అడ్వాన్స్' : noteLabel === 'Paid' ? 'చెల్లింపు' : 'బ్యాలెన్స్';
    return `${name}, ${inr} ${teLabel} నమోదు`;
  }
  if (lang === 'hi-IN') {
    const hiLabel = noteLabel === 'Advance' ? 'अडवांस' : noteLabel === 'Paid' ? 'जमा' : 'बैलेंस';
    return `${name}, ${inr} ${hiLabel} दर्ज`;
  }
  return `${name}, ${inr} ${noteLabel.toLowerCase()} noted`;
}

function formatWhichFarmerSpeech(candidates: Farmer[], lang: ParserContext['language']): string {
  const names = candidates.map((c) => localizedFarmerName(c, lang));
  if (lang === 'te-IN') return `ఏ రైతు? ${names.join(' లేదా ')}`;
  if (lang === 'hi-IN') return `कौन से किसान? ${names.join(' या ')}`;
  return `Which farmer? ${names.join(' or ')}`;
}

function formatSayFarmerSpeech(lang: ParserContext['language']): string {
  if (lang === 'te-IN') return 'రైతు పేరు చెప్పండి';
  if (lang === 'hi-IN') return 'किसान का नाम बोलें';
  return 'Say farmer name';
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
        ? undefined
        : numberMatches.find((m) => m.index < litIdx || m.index >= litIdx + litersMatch![0].length)?.value;
    if (other !== undefined) fat = other;
  } else if (liters === undefined && fat === undefined && allNumbers.length === 1) {
    liters = allNumbers[0];
  }

  return { liters, fat, allNumbers };
}

function createAutoFarmer(name: string, roster: Farmer[]): Farmer {
  const nextNum = roster.length + 1;
  return {
    id: `F${String(nextNum).padStart(2, '0')}`,
    name,
    teluguName: name,
    hindiName: name,
    village: 'Auto-Added',
    aliases: [name.toLowerCase()],
  };
}

function resolveFarmerOrAuto(
  normalizedText: string,
  context: ParserContext,
):
  | { status: 'matched'; farmer: Farmer; newFarmerAdded: boolean }
  | { status: 'ambiguous'; candidates: Farmer[] }
  | { status: 'unmatched' } {
  const farmerMatch = matchFarmerFromRoster(normalizedText, context.roster);
  if (farmerMatch.status === 'matched') {
    return { status: 'matched', farmer: farmerMatch.farmer, newFarmerAdded: false };
  }
  if (farmerMatch.status === 'ambiguous') {
    return { status: 'ambiguous', candidates: farmerMatch.candidates };
  }
  if (context.autoRegisterNames) {
    const autoName = extractAutoFarmerName(normalizedText);
    if (autoName) {
      return {
        status: 'matched',
        farmer: createAutoFarmer(autoName, context.roster),
        newFarmerAdded: true,
      };
    }
  }
  return { status: 'unmatched' };
}

function resolveEditLast(normalizedText: string, context: ParserContext): ParseOutcome {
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

  if (lastEntry.entryKind === 'balance') {
    const nextAmount = allNumbers[0];
    if (nextAmount === undefined || nextAmount <= 0) {
      return {
        kind: 'ignored_noise',
        reason: 'Edit command did not include a valid amount.',
        normalizedText,
      };
    }
    const farmer = context.roster.find((f) => f.id === lastEntry.farmerId) ?? createAutoFarmer(lastEntry.farmerName, context.roster);
    const lName = localizedFarmerName(farmer, context.language);
    const label = lastEntry.noteLabel || 'balance';
    const updatedBalReply =
      context.language === 'te-IN'
        ? `${lName} బ్యాలెన్స్ ${formatInrForSpeech(nextAmount, context.language)} కు మార్చబడింది`
        : context.language === 'hi-IN'
          ? `${lName} बैलेंस ${formatInrForSpeech(nextAmount, context.language)} अपडेट किया गया`
          : `Updated ${lastEntry.farmerName} ${label} to ${formatInrForSpeech(nextAmount, context.language)}`;
    return {
      kind: 'updated',
      targetEntryId: lastEntry.id,
      farmer,
      liters: 0,
      fat: null,
      ratePerLiter: 0,
      payoutInr: nextAmount,
      spokenReply: updatedBalReply,
      normalizedText,
    };
  }

  let nextLiters = lastEntry.liters;
  let nextFat = lastEntry.fat;

  if (mentionsFat && fat !== undefined) {
    nextFat = fat;
  } else if (mentionsLiters && liters !== undefined) {
    nextLiters = liters;
  } else if (allNumbers.length === 1) {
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

  if (nextFat !== null && !isFatInValidRange(nextFat)) {
    const farmer = context.roster.find((f) => f.id === lastEntry.farmerId) ?? createAutoFarmer(lastEntry.farmerName, context.roster);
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
      spokenReply: formatSayFatAgain(farmer, context.language),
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

  const farmer: Farmer = context.roster.find((f) => f.id === lastEntry.farmerId) ?? {
    id: lastEntry.farmerId,
    name: lastEntry.farmerName,
    teluguName: lastEntry.farmerName,
    hindiName: lastEntry.farmerName,
    village: '',
    aliases: [],
  };

  if (nextFat === null) {
    const pendingEditReply =
      context.language === 'te-IN'
        ? `మార్చబడింది: ${nextLiters} లీటర్లు, ఫ్యాట్ పెండింగ్`
        : context.language === 'hi-IN'
          ? `अपडेट किया गया: ${nextLiters} लीटर, फैट बाकी`
          : `Updated to ${nextLiters} liters, fat pending`;
    return {
      kind: 'updated',
      targetEntryId: lastEntry.id,
      farmer,
      liters: nextLiters,
      fat: null,
      ratePerLiter: 0,
      payoutInr: 0,
      spokenReply: pendingEditReply,
      normalizedText,
    };
  }

  const { ratePerLiter, payoutInr } = computePayout(nextLiters, nextFat);
  const updatedReply =
    context.language === 'te-IN'
      ? `మార్చబడింది: ${nextLiters} లీటర్లు, ${formatInrForSpeech(payoutInr, context.language)}`
      : context.language === 'hi-IN'
        ? `अपडेट किया गया: ${nextLiters} लीटर, ${formatInrForSpeech(payoutInr, context.language)}`
        : `Updated to ${nextLiters} liters, ${formatInrForSpeech(payoutInr, context.language)}`;
  return {
    kind: 'updated',
    targetEntryId: lastEntry.id,
    farmer,
    liters: nextLiters,
    fat: nextFat,
    ratePerLiter,
    payoutInr,
    spokenReply: updatedReply,
    normalizedText,
  };
}

function resolvePendingUtterance(normalizedText: string, context: ParserContext): ParseOutcome {
  const pending = context.pendingEntry!;
  const { fat: extractedFat, allNumbers } = extractQuantities(normalizedText);
  const maybeNewFarmer = matchFarmerFromRoster(normalizedText, context.roster);

  if (
    (pending.reason === 'missing_fat' || pending.reason === 'fat_out_of_range') &&
    pending.farmer &&
    pending.liters !== undefined
  ) {
    if (maybeNewFarmer.status !== 'unmatched' || /\b(?:balance|advance|paid)\b/i.test(normalizedText)) {
      return evaluateNewEntry(normalizedText, context);
    }

    const candidateFat = extractedFat ?? (allNumbers.length === 1 ? allNumbers[0] : undefined);

    if (candidateFat === undefined) {
      return {
        kind: 'reprompt',
        pending,
        spokenReply: formatSayFatAgain(pending.farmer, context.language),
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
        spokenReply: formatSayFatAgain(pending.farmer, context.language),
        screenHint: suggestedFat
          ? `Fat ${candidateFat}% is out of range (2.5–11.0). Did you mean ${suggestedFat}%?`
          : `Fat ${candidateFat}% is out of range (2.5–11.0). Say fat again.`,
        normalizedText,
      };
    }

    const { ratePerLiter, payoutInr } = computePayout(pending.liters, candidateFat);
    return {
      kind: 'logged',
      entryKind: 'milk',
      farmer: pending.farmer,
      liters: pending.liters,
      fat: candidateFat,
      ratePerLiter,
      payoutInr,
      spokenReply: formatEntrySpeech(pending.farmer, pending.liters, payoutInr, context.language),
      normalizedText,
    };
  }

  if (allNumbers.length > 0) {
    return evaluateNewEntry(normalizedText, context);
  }

  const rosterPool =
    pending.reason === 'ambiguous_farmer' && pending.candidateFarmers?.length
      ? pending.candidateFarmers
      : context.roster;

  const farmerMatch = matchFarmerFromRoster(normalizedText, rosterPool);
  if (farmerMatch.status === 'matched' && pending.liters !== undefined) {
    const fatVal = extractedFat ?? (pending.badFat && isFatInValidRange(pending.badFat) ? pending.badFat : undefined);
    if (fatVal === undefined) {
      if (context.allowVolumeOnly) {
        return {
          kind: 'logged',
          entryKind: 'milk_pending_fat',
          farmer: farmerMatch.farmer,
          liters: pending.liters,
          fat: null,
          ratePerLiter: 0,
          payoutInr: 0,
          spokenReply: formatPendingFatSpeech(farmerMatch.farmer, pending.liters, context.language),
          normalizedText,
        };
      }
      return {
        kind: 'reprompt',
        pending: {
          reason: 'missing_fat',
          farmer: farmerMatch.farmer,
          liters: pending.liters,
          rawTranscript: normalizedText,
        },
        spokenReply: formatSayFatAgain(farmerMatch.farmer, context.language),
        screenHint: `Confirmed ${farmerMatch.farmer.name} (${pending.liters} L). Now say fat reading.`,
        normalizedText,
      };
    }
    const { ratePerLiter, payoutInr } = computePayout(pending.liters, fatVal);
    return {
      kind: 'logged',
      entryKind: 'milk',
      farmer: farmerMatch.farmer,
      liters: pending.liters,
      fat: fatVal,
      ratePerLiter,
      payoutInr,
      spokenReply: formatEntrySpeech(farmerMatch.farmer, pending.liters, payoutInr, context.language),
      normalizedText,
    };
  }

  return evaluateNewEntry(normalizedText, context);
}

function evaluateBalanceNote(normalizedText: string, context: ParserContext): ParseOutcome {
  const keywordMatch = normalizedText.match(/\b(balance|advance|paid)\b/i);
  const rawKeyword = keywordMatch ? keywordMatch[1].toLowerCase() : 'balance';
  const noteLabel = rawKeyword === 'advance' ? 'Advance' : rawKeyword === 'paid' ? 'Paid' : 'Balance';
  const { allNumbers } = extractQuantities(normalizedText);
  const amount = allNumbers[0];

  const farmerRes = resolveFarmerOrAuto(normalizedText, context);
  if (farmerRes.status === 'ambiguous') {
    const names = farmerRes.candidates.map((c) => c.name).join(' or ');
    return {
      kind: 'reprompt',
      pending: {
        reason: 'ambiguous_farmer',
        candidateFarmers: farmerRes.candidates,
        rawTranscript: normalizedText,
      },
      spokenReply: formatWhichFarmerSpeech(farmerRes.candidates, context.language),
      screenHint: `Name unclear between ${names}. Say full name to confirm.`,
      normalizedText,
    };
  }

  if (farmerRes.status === 'unmatched' || amount === undefined || amount <= 0) {
    return {
      kind: 'ignored_noise',
      reason: `Heard ${noteLabel.toLowerCase()} keyword, waiting for farmer name and rupee amount.`,
      normalizedText,
    };
  }

  return {
    kind: 'logged',
    entryKind: 'balance',
    farmer: farmerRes.farmer,
    newFarmerAdded: farmerRes.newFarmerAdded,
    liters: 0,
    fat: null,
    ratePerLiter: 0,
    payoutInr: 0,
    balanceInr: amount,
    noteLabel,
    spokenReply: formatBalanceSpeech(farmerRes.farmer, amount, noteLabel, context.language),
    normalizedText,
  };
}

function evaluateNewEntry(normalizedText: string, context: ParserContext): ParseOutcome {
  if (/\b(?:balance|advance|paid)\b/i.test(normalizedText)) {
    return evaluateBalanceNote(normalizedText, context);
  }

  const { liters, fat } = extractQuantities(normalizedText);
  const farmerRes = resolveFarmerOrAuto(normalizedText, context);
  const hasDairyUnit = /\b(liters|fat)\b/i.test(normalizedText);

  if (farmerRes.status === 'unmatched' && !hasDairyUnit) {
    return {
      kind: 'ignored_noise',
      reason: 'Ignored background speech (no farmer name or dairy unit detected).',
      normalizedText,
    };
  }

  if (farmerRes.status === 'ambiguous') {
    const names = farmerRes.candidates.map((c) => c.name).join(' or ');
    return {
      kind: 'reprompt',
      pending: {
        reason: 'ambiguous_farmer',
        candidateFarmers: farmerRes.candidates,
        liters,
        badFat: fat,
        rawTranscript: normalizedText,
      },
      spokenReply: formatWhichFarmerSpeech(farmerRes.candidates, context.language),
      screenHint: `Name unclear between ${names}. Say full name to confirm.`,
      normalizedText,
    };
  }

  if (farmerRes.status === 'unmatched') {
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
      spokenReply: formatSayFarmerSpeech(context.language),
      screenHint: `Heard ${liters} liters${fat !== undefined ? `, ${fat} fat` : ''}, but farmer name was not in roster.`,
      normalizedText,
    };
  }

  const { farmer, newFarmerAdded } = farmerRes;

  // Handle fat-only follow-up for an existing fat-pending pour (e.g. "Venkatesh 6.0 fat")
  if (liters === undefined && fat !== undefined) {
    const pendingPour = context.entries.find(
      (e) => e.farmerId === farmer.id && e.entryKind === 'milk_pending_fat',
    );
    if (pendingPour) {
      if (!isFatInValidRange(fat)) {
        const suggestedFat = suggestDecimalFat(fat);
        return {
          kind: 'reprompt',
          pending: {
            reason: 'fat_out_of_range',
            farmer,
            liters: pendingPour.liters,
            badFat: fat,
            suggestedFat,
            rawTranscript: normalizedText,
          },
          spokenReply: formatSayFatAgain(farmer, context.language),
          screenHint: suggestedFat
            ? `Fat ${fat}% out of range (2.5–11.0). Did you mean ${suggestedFat}%?`
            : `Fat ${fat}% out of range (2.5–11.0). Say fat again for ${farmer.name}.`,
          normalizedText,
        };
      }
      const { ratePerLiter, payoutInr } = computePayout(pendingPour.liters, fat);
      return {
        kind: 'updated',
        targetEntryId: pendingPour.id,
        farmer,
        liters: pendingPour.liters,
        fat,
        ratePerLiter,
        payoutInr,
        spokenReply: formatEntrySpeech(farmer, pendingPour.liters, payoutInr, context.language),
        normalizedText,
      };
    }
  }

  if (liters === undefined || liters < MIN_VALID_LITERS || liters > MAX_VALID_LITERS) {
    return {
      kind: 'ignored_noise',
      reason: `Heard ${farmer.name}, waiting for valid liters.`,
      normalizedText,
    };
  }

  if (fat === undefined) {
    if (context.allowVolumeOnly) {
      return {
        kind: 'logged',
        entryKind: 'milk_pending_fat',
        farmer,
        newFarmerAdded,
        liters,
        fat: null,
        ratePerLiter: 0,
        payoutInr: 0,
        spokenReply: formatPendingFatSpeech(farmer, liters, context.language),
        normalizedText,
      };
    }
    return {
      kind: 'reprompt',
      pending: {
        reason: 'missing_fat',
        farmer,
        liters,
        rawTranscript: normalizedText,
      },
      spokenReply: formatSayFatAgain(farmer, context.language),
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
      spokenReply: formatSayFatAgain(farmer, context.language),
      screenHint: suggestedFat
        ? `Fat ${fat}% out of range (2.5–11.0). Did you mean ${suggestedFat}%?`
        : `Fat ${fat}% out of range (2.5–11.0). Say fat again for ${farmer.name}.`,
      normalizedText,
    };
  }

  const { ratePerLiter, payoutInr } = computePayout(liters, fat);
  return {
    kind: 'logged',
    entryKind: 'milk',
    farmer,
    newFarmerAdded,
    liters,
    fat,
    ratePerLiter,
    payoutInr,
    spokenReply: formatEntrySpeech(farmer, liters, payoutInr, context.language),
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

  if (matchesAny(normalizedText, TTS_ECHO_PATTERNS)) {
    return {
      kind: 'ignored_noise',
      reason: 'Ignored speaker TTS echo.',
      normalizedText,
    };
  }

  if (!context.shiftOpen) {
    return {
      kind: 'ignored_noise',
      reason: 'Shift is closed.',
      normalizedText,
    };
  }

  const effectiveContext: ParserContext = {
    ...context,
    language: resolveReplyLanguage(trimmed, context.language),
  };

  if (matchesAny(normalizedText, CLOSE_SHIFT_PATTERNS)) {
    const totalLiters = Math.round(effectiveContext.entries.reduce((sum, e) => sum + e.liters, 0) * 100) / 100;
    const totalCash = Math.round(effectiveContext.entries.reduce((sum, e) => sum + e.payoutInr, 0) * 100) / 100;
    const totalBalance = Math.round(effectiveContext.entries.reduce((sum, e) => sum + (e.balanceInr ?? 0), 0) * 100) / 100;
    const inrCash = formatInrForSpeech(totalCash, effectiveContext.language);
    const inrBal = formatInrForSpeech(totalBalance, effectiveContext.language);
    let spokenReply: string;
    if (effectiveContext.language === 'te-IN') {
      const balPart = totalBalance > 0 ? `, బ్యాలెన్స్ ${inrBal}` : '';
      spokenReply = `షిఫ్ట్ ముగిసింది. ${effectiveContext.entries.length} ఎంట్రీలు, ${totalLiters} లీటర్లు, మొత్తం ${inrCash}${balPart}`;
    } else if (effectiveContext.language === 'hi-IN') {
      const balPart = totalBalance > 0 ? `, बैलेंस ${inrBal}` : '';
      spokenReply = `शिफ्ट बंद हुई। ${effectiveContext.entries.length} एंट्री, ${totalLiters} लीटर, कुल ${inrCash}${balPart}`;
    } else {
      const balPart = totalBalance > 0 ? `, balance notes ${inrBal}` : '';
      spokenReply = `Shift closed. ${effectiveContext.entries.length} entries, ${totalLiters} liters, total payable ${inrCash}${balPart}`;
    }
    return {
      kind: 'close_shift',
      spokenReply,
      normalizedText,
    };
  }

  if (matchesAny(normalizedText, CANCEL_LAST_PATTERNS)) {
    const lastEntry = effectiveContext.entries[0];
    if (!lastEntry) {
      return {
        kind: 'ignored_noise',
        reason: 'No entry to cancel.',
        normalizedText,
      };
    }
    const farmer = effectiveContext.roster.find((f) => f.id === lastEntry.farmerId);
    const lName = farmer ? localizedFarmerName(farmer, effectiveContext.language) : lastEntry.farmerName;
    const cancelReply =
      effectiveContext.language === 'te-IN'
        ? `${lName} చివరి ఎంట్రీ రద్దు చేయబడింది`
        : effectiveContext.language === 'hi-IN'
          ? `${lName} की पिछली एंट्री रद्द की गई`
          : `Cancelled last entry for ${lastEntry.farmerName}`;
    return {
      kind: 'cancelled',
      targetEntryId: lastEntry.id,
      farmerName: lastEntry.farmerName,
      spokenReply: cancelReply,
      normalizedText,
    };
  }

  if (matchesAny(normalizedText, EDIT_LAST_PATTERNS)) {
    return resolveEditLast(normalizedText, effectiveContext);
  }

  if (matchesAny(normalizedText, QUERY_SUMMARY_PATTERNS) && !/\b(?:liters|fat)\b/i.test(normalizedText)) {
    const farmerMatch = matchFarmerFromRoster(normalizedText, effectiveContext.roster);
    if (farmerMatch.status === 'matched') {
      const f = farmerMatch.farmer;
      const lName = localizedFarmerName(f, effectiveContext.language);
      const rows = effectiveContext.entries.filter((e) => e.farmerId === f.id);
      const totalLiters = Math.round(rows.reduce((s, e) => s + e.liters, 0) * 100) / 100;
      const totalPayoutInr = Math.round(rows.reduce((s, e) => s + e.payoutInr, 0) * 100) / 100;
      const totalBalanceInr = Math.round(rows.reduce((s, e) => s + (e.balanceInr ?? 0), 0) * 100) / 100;
      const inrPay = formatInrForSpeech(totalPayoutInr, effectiveContext.language);
      const inrBal = formatInrForSpeech(totalBalanceInr, effectiveContext.language);
      let spokenReply: string;
      if (effectiveContext.language === 'te-IN') {
        const balPart = totalBalanceInr > 0 ? `, బ్యాలెన్స్ ${inrBal}` : '';
        spokenReply =
          rows.length === 0 ? `${lName} కు ఇంకా ఎంట్రీలు లేవు` : `${lName}: ${totalLiters} లీటర్లు, ${inrPay}${balPart}`;
      } else if (effectiveContext.language === 'hi-IN') {
        const balPart = totalBalanceInr > 0 ? `, बैलेंस ${inrBal}` : '';
        spokenReply =
          rows.length === 0 ? `${lName} के लिए अभी कोई एंट्री नहीं है` : `${lName}: ${totalLiters} लीटर, ${inrPay}${balPart}`;
      } else {
        const balPart = totalBalanceInr > 0 ? `, balance ${inrBal}` : '';
        spokenReply = rows.length === 0 ? `No entries yet for ${f.name}` : `${f.name}: ${totalLiters} liters, ${inrPay}${balPart}`;
      }
      return {
        kind: 'query_summary',
        farmer: f,
        entryCount: rows.length,
        totalLiters,
        totalPayoutInr,
        totalBalanceInr,
        spokenReply,
        normalizedText,
      };
    }

    const totalLiters = Math.round(effectiveContext.entries.reduce((s, e) => s + e.liters, 0) * 100) / 100;
    const totalPayoutInr = Math.round(effectiveContext.entries.reduce((s, e) => s + e.payoutInr, 0) * 100) / 100;
    const totalBalanceInr = Math.round(effectiveContext.entries.reduce((s, e) => s + (e.balanceInr ?? 0), 0) * 100) / 100;
    const inrPay = formatInrForSpeech(totalPayoutInr, effectiveContext.language);
    const inrBal = formatInrForSpeech(totalBalanceInr, effectiveContext.language);
    let spokenReply: string;
    if (effectiveContext.language === 'te-IN') {
      const balPart = totalBalanceInr > 0 ? `, బ్యాలెన్స్ ${inrBal}` : '';
      spokenReply = `షిఫ్ట్ మొత్తం: ${effectiveContext.entries.length} ఎంట్రీలు, ${totalLiters} లీటర్లు, ${inrPay}${balPart}`;
    } else if (effectiveContext.language === 'hi-IN') {
      const balPart = totalBalanceInr > 0 ? `, बैलेंस ${inrBal}` : '';
      spokenReply = `कुल शिफ्ट: ${effectiveContext.entries.length} एंट्री, ${totalLiters} लीटर, ${inrPay}${balPart}`;
    } else {
      const balPart = totalBalanceInr > 0 ? `, balance ${inrBal}` : '';
      spokenReply = `Shift total: ${effectiveContext.entries.length} entries, ${totalLiters} liters, ${inrPay}${balPart}`;
    }
    return {
      kind: 'query_summary',
      entryCount: effectiveContext.entries.length,
      totalLiters,
      totalPayoutInr,
      totalBalanceInr,
      spokenReply,
      normalizedText,
    };
  }

  if (effectiveContext.pendingEntry) {
    return resolvePendingUtterance(normalizedText, effectiveContext);
  }

  return evaluateNewEntry(normalizedText, effectiveContext);
}

/**
 * Splits multi-clause spoken notes (e.g. "Venkatesh 15 liters and Suresh 200 balance")
 * and evaluates each clause sequentially against updated state.
 */
export function parseUtterances(rawText: string, context: ParserContext): ParseOutcome[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [parseUtterance(rawText, context)];

  const clauses = trimmed
    .split(/\s*(?:,|\s)\s*(?:and|మరియు|అండ్|और)\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);

  if (clauses.length <= 1) {
    return [parseUtterance(trimmed, context)];
  }

  const outcomes: ParseOutcome[] = [];
  let workingEntries = [...context.entries];
  let workingRoster = [...context.roster];
  let workingPending = context.pendingEntry;

  for (const clause of clauses) {
    const outcome = parseUtterance(clause, {
      ...context,
      entries: workingEntries,
      roster: workingRoster,
      pendingEntry: workingPending,
    });
    outcomes.push(outcome);

    if (outcome.kind === 'logged') {
      if (outcome.newFarmerAdded && !workingRoster.some((f) => f.id === outcome.farmer.id)) {
        workingRoster = [...workingRoster, outcome.farmer];
      }
      const synthetic: LedgerEntry = {
        id: `TMP-${outcomes.length}`,
        timestamp: '00:00:00',
        entryKind: outcome.entryKind,
        farmerId: outcome.farmer.id,
        farmerName: outcome.farmer.name,
        liters: outcome.liters,
        fat: outcome.fat,
        ratePerLiter: outcome.ratePerLiter,
        payoutInr: outcome.payoutInr,
        balanceInr: outcome.balanceInr,
        noteLabel: outcome.noteLabel,
        rawTranscript: clause,
      };
      workingEntries = [synthetic, ...workingEntries];
      workingPending = null;
    } else if (outcome.kind === 'updated') {
      workingEntries = workingEntries.map((e) =>
        e.id === outcome.targetEntryId
          ? {
              ...e,
              entryKind: outcome.fat === null ? 'milk_pending_fat' : 'milk',
              liters: outcome.liters,
              fat: outcome.fat,
              ratePerLiter: outcome.ratePerLiter,
              payoutInr: outcome.payoutInr,
              balanceInr: outcome.farmer && e.entryKind === 'balance' ? outcome.payoutInr : e.balanceInr,
            }
          : e,
      );
      workingPending = null;
    } else if (outcome.kind === 'cancelled') {
      workingEntries = workingEntries.filter((e) => e.id !== outcome.targetEntryId);
      workingPending = null;
    } else if (outcome.kind === 'reprompt') {
      workingPending = outcome.pending;
    }
  }

  return outcomes;
}
