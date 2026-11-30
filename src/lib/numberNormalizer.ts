/**
 * Converts Telugu script digits/number words, Hindi Devanagari digits/number words,
 * and English number words into normalized ASCII numbers.
 *
 * Designed around real Web Speech API outputs:
 * - `te-IN` returns Telugu script (`పద్నాలుగు`, `ఆరు పాయింట్ రెండు`) or digits.
 * - `hi-IN` returns Devanagari (`चौदह`, `छह दशमलव दो`, `पच्चीस पॉइंट तीन`) or digits.
 * - `en-IN` returns English words or digits.
 */

const TELUGU_DIGITS: Record<string, string> = {
  '౦': '0',
  '౧': '1',
  '౨': '2',
  '౩': '3',
  '౪': '4',
  '౫': '5',
  '౬': '6',
  '౭': '7',
  '౮': '8',
  '౯': '9',
};

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

// Verified standard Telugu number words
const TELUGU_UNITS: Record<string, number> = {
  'సున్నా': 0,
  'ఒకటి': 1,
  'ఒక': 1,
  'ఒక్క': 1,
  'రెండు': 2,
  'మూడు': 3,
  'నాలుగు': 4,
  'ఐదు': 5,
  'ఆరు': 6,
  'ఏడు': 7,
  'ఎనిమిది': 8,
  'తొమ్మిది': 9,
  'పది': 10,
  'పదకొండు': 11,
  'పన్నెండు': 12,
  'పదమూడు': 13,
  'పద్నాలుగు': 14,
  'పదిహేను': 15,
  'పదహారు': 16,
  'పదిహేడు': 17,
  'పద్దెనిమిది': 18,
  'పందొమ్మిది': 19,
};

const TELUGU_TENS: Record<string, number> = {
  'ఇరవై': 20,
  'ముప్పై': 30,
  'నలభై': 40,
  'యాభై': 50,
  'అరవై': 60,
  'డెబ్బై': 70,
  'ఎనభై': 80,
  'తొంభై': 90,
};

// Verified standard Telugu "+0.5" (nnara / ara) forms commonly used for liters & fat
const TELUGU_HALVES: Record<string, number> = {
  'అర': 0.5,
  'ఒకటిన్నర': 1.5,
  'రెండున్నర': 2.5,
  'మూడున్నర': 3.5,
  'నాలుగున్నర': 4.5,
  'ఐదున్నర': 5.5,
  'ఆరున్నర': 6.5,
  'ఏడున్నర': 7.5,
  'ఎనిమిదిన్నర': 8.5,
  'తొమ్మిదిన్నర': 9.5,
  'పదిన్నర': 10.5,
  'పన్నెండున్నర': 12.5,
  'పద్నాలుగున్నర': 14.5,
  'పదిహేనున్నర': 15.5,
};

// Verified standard Hindi Devanagari number words (0-99)
const HINDI_WORDS: Record<string, number> = {
  'शून्य': 0,
  'सिफर': 0,
  'एक': 1,
  'दो': 2,
  'तीन': 3,
  'चार': 4,
  'पांच': 5,
  'पाँच': 5,
  'छह': 6,
  'छः': 6,
  'छे': 6,
  'सात': 7,
  'आठ': 8,
  'नौ': 9,
  'दस': 10,
  'ग्यारह': 11,
  'बारह': 12,
  'तेरह': 13,
  'चौदह': 14,
  'पंद्रह': 15,
  'पन्द्रह': 15,
  'सोलह': 16,
  'सत्रह': 17,
  'अठारह': 18,
  'उन्नीस': 19,
  'बीस': 20,
  'इक्कीस': 21,
  'बाईस': 22,
  'तेईस': 23,
  'चौबीस': 24,
  'पच्चीस': 25,
  'छब्बीस': 26,
  'सत्ताईस': 27,
  'अट्ठाईस': 28,
  'उनतीस': 29,
  'तीस': 30,
  'इकतीस': 31,
  'बत्तीस': 32,
  'तैंतीस': 33,
  'चौंतीस': 34,
  'पैंतीस': 35,
  'छत्तीस': 36,
  'सैंतीस': 37,
  'अड़तीस': 38,
  'उनतालीस': 39,
  'चालीस': 40,
  'पैंतालीस': 45,
  'पचास': 50,
  'साठ': 60,
  'सत्तर': 70,
  'अस्सी': 80,
  'नब्बे': 90,
  'सौ': 100,
  // Common half/quarter Hindi words
  'आधा': 0.5,
  'डेढ़': 1.5,
  'ढाई': 2.5,
};

// Romanized Hindi/English number words
const LATIN_UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  // Romanized Hindi common forms
  ek: 1,
  do: 2,
  teen: 3,
  chaar: 4,
  paanch: 5,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  gyarah: 11,
  barah: 12,
  terah: 13,
  chaudah: 14,
  pandrah: 15,
  bees: 20,
  pachees: 25,
  pachis: 25,
  tees: 30,
  // Romanized Telugu common forms
  okati: 1,
  rendu: 2,
  moodu: 3,
  naalugu: 4,
  aidu: 5,
  aaru: 6,
  edu: 7,
  enimidi: 8,
  tommidi: 9,
  padi: 10,
  pannendu: 12,
  padnalugu: 14,
  padihenu: 15,
  iravai: 20,
};

const LATIN_TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const DECIMAL_MARKERS = new Set([
  'point',
  'dot',
  'పాయింట్',
  'పాయింటు',
  'దశాంశ',
  'पॉइंट',
  'पॉइन्ट',
  'दशमलव',
  'dashamlav',
]);

// Normalize native script and singular/variant dairy & balance keywords to canonical English markers
const UNIT_ALIASES: Array<[RegExp, string]> = [
  [/లీటర్లు|లీటరు|లీటర్|(?<=^|[\s\d])లీ(?=$|[\s.,])|लीटर|लीटर्स|\b(?:ltrs?|litres?|liters?)\b/gi, 'liters'],
  [/ఫ్యాట్|ఫాట్|फैट|फेट/gi, 'fat'],
  [/బ్యాలెన్స్|బాలెన్స్|బాలన్స్|బాకీ|బకాయి|बैलेंस|बाकी|उधार|\bbalance\b|\bdue\b/gi, 'balance'],
  [/అడ్వాన్స్|अडवांस|एडवांस|\badvance\b/gi, 'advance'],
  [/చెల్లించారు|जमा|\bpaid\b/gi, 'paid'],
];

// Common Web Speech API homophones for "liters" and "fat" when adjacent to numbers
const CONTEXTUAL_ASR_HOMOPHONES: Array<[RegExp, string]> = [
  [/(\d+(?:\.\d+)?)\s*\.?\s*\b(?:lighters?|letters?|leaders?)\b/gi, '$1 liters'],
  [/(\d+(?:\.\d+)?)\s*\b(?:fact|flat|phat)\b/gi, '$1 fat'],
  [/\b(?:fact|flat|phat)\s*(\d+(?:\.\d+)?)/gi, 'fat $1'],
];

export function replaceNativeDigits(input: string): string {
  let out = '';
  for (const ch of input) {
    if (TELUGU_DIGITS[ch] !== undefined) {
      out += TELUGU_DIGITS[ch];
    } else if (DEVANAGARI_DIGITS[ch] !== undefined) {
      out += DEVANAGARI_DIGITS[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

function trySingleNumberToken(token: string): number | null {
  const lower = token.toLowerCase();
  if (/^\d+(?:\.\d+)?$/.test(lower)) {
    return Number(lower);
  }
  if (TELUGU_HALVES[token] !== undefined) return TELUGU_HALVES[token];
  if (TELUGU_UNITS[token] !== undefined) return TELUGU_UNITS[token];
  if (TELUGU_TENS[token] !== undefined) return TELUGU_TENS[token];
  if (HINDI_WORDS[token] !== undefined) return HINDI_WORDS[token];
  if (LATIN_UNITS[lower] !== undefined) return LATIN_UNITS[lower];
  if (LATIN_TENS[lower] !== undefined) return LATIN_TENS[lower];
  return null;
}

/**
 * Normalizes multilingual voice transcripts into canonical ASCII digits and unit keywords
 * while preserving farmer name tokens intact for roster fuzzy matching.
 */
export function normalizeTranscript(raw: string): string {
  let text = replaceNativeDigits(raw.trim());

  for (const [pattern, replacement] of UNIT_ALIASES) {
    text = text.replace(pattern, ` ${replacement} `);
  }

  // If this is a balance/advance/paid note, keep currency numbers (e.g. "200 rupees balance");
  // otherwise strip formatted currency echoes (e.g. "₹644", "644 rupees") so they aren't misread as fat.
  if (/\b(?:balance|advance|paid)\b/i.test(text)) {
    text = text
      .replace(/₹\s*([\d,]+(?:\.\d+)?)/g, '$1')
      .replace(/\b([\d,]+(?:\.\d+)?)\s*(?:rupees|rs\.?|inr)\b/gi, '$1');
  } else {
    text = text
      .replace(/₹\s*[\d,]+(?:\.\d+)?/g, ' ')
      .replace(/\b[\d,]+(?:\.\d+)?\s*(?:rupees|rs\.?|inr)\b/gi, ' ');
  }

  // Rejoin spaced decimal points like "6. 2" or "6 . 2" produced by some speech recognizers
  text = text.replace(/(\d+)\s*\.\s*(\d+)/g, '$1.$2');

  for (const [pattern, replacement] of CONTEXTUAL_ASR_HOMOPHONES) {
    text = text.replace(pattern, replacement);
  }

  // Pad punctuation except decimal points inside numbers (e.g. 6.2)
  text = text
    .replace(/,/g, ' ')
    .replace(/(?<!\d)\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return '';

  const tokens = text.split(' ');
  const out: string[] = [];

  let i = 0;
  while (i < tokens.length) {
    const cur = tokens[i];
    const curLower = cur.toLowerCase();

    // Hindi "साढ़े <n>" (n + 0.5) or "सवा <n>" (n + 0.25)
    if ((cur === 'साढ़े' || cur === 'साढे') && i + 1 < tokens.length) {
      const nextVal = trySingleNumberToken(tokens[i + 1]);
      if (nextVal !== null) {
        out.push(String(nextVal + 0.5));
        i += 2;
        continue;
      }
    }
    if (cur === 'सवा' && i + 1 < tokens.length) {
      const nextVal = trySingleNumberToken(tokens[i + 1]);
      if (nextVal !== null) {
        out.push(String(nextVal + 0.25));
        i += 2;
        continue;
      }
    }

    // Compound tens + units (e.g. "ఇరవై ఐదు" -> 25, "twenty four" -> 24)
    const tensVal = TELUGU_TENS[cur] ?? LATIN_TENS[curLower];
    if (tensVal !== undefined && i + 1 < tokens.length) {
      const nextUnit = TELUGU_UNITS[tokens[i + 1]] ?? LATIN_UNITS[tokens[i + 1].toLowerCase()];
      if (nextUnit !== undefined && nextUnit >= 1 && nextUnit <= 9) {
        const combined = tensVal + nextUnit;
        // Check if followed by decimal marker + digit
        if (i + 3 < tokens.length && DECIMAL_MARKERS.has(tokens[i + 2].toLowerCase())) {
          const decVal = trySingleNumberToken(tokens[i + 3]);
          if (decVal !== null && Number.isInteger(decVal) && decVal >= 0 && decVal <= 99) {
            out.push(`${combined}.${decVal}`);
            i += 4;
            continue;
          }
        }
        out.push(String(combined));
        i += 2;
        continue;
      }
    }

    const val = trySingleNumberToken(cur);
    if (val !== null) {
      // Check for "<integer> <decimal_marker> <digit>" e.g., "6 point 2", "ఆరు పాయింట్ రెండు", "पच्चीस पॉइंट तीन"
      if (
        Number.isInteger(val) &&
        i + 2 < tokens.length &&
        DECIMAL_MARKERS.has(tokens[i + 1].toLowerCase())
      ) {
        const decVal = trySingleNumberToken(tokens[i + 2]);
        if (decVal !== null && Number.isInteger(decVal) && decVal >= 0 && decVal <= 99) {
          out.push(`${val}.${decVal}`);
          i += 3;
          continue;
        }
      }
      out.push(/^\d+(?:\.\d+)?$/.test(cur) ? cur : String(val));
      i += 1;
      continue;
    }

    out.push(cur);
    i += 1;
  }

  return out.join(' ').replace(/\s+/g, ' ').trim();
}
