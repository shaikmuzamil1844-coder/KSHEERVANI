import { describe, expect, it } from 'vitest';
import { parseUtterance, parseUtterances } from '../parser';
import { SAMPLE_ROSTER } from '../roster';
import type { LedgerEntry, ParserContext } from '../types';

interface BenchmarkCase {
  id: string;
  category: 'en-IN' | 'te-IN' | 'hi-IN' | 'command' | 'guard' | 'noise';
  input: string;
  contextOverrides?: Partial<ParserContext>;
  expectedKind: 'logged' | 'updated' | 'cancelled' | 'reprompt' | 'query_summary' | 'close_shift' | 'ignored_noise';
  expectedFarmer?: string;
  expectedLiters?: number;
  expectedFat?: number | null;
  expectedPayoutInr?: number;
  expectedBalanceInr?: number;
}

const SAMPLE_ENTRIES: LedgerEntry[] = [
  {
    id: 'E1',
    timestamp: '06:30:00',
    entryKind: 'milk',
    farmerId: 'F01',
    farmerName: 'Subba Rao',
    liters: 14,
    fat: 6.2,
    ratePerLiter: 46,
    payoutInr: 644,
    rawTranscript: 'Subba Rao, 14 liters, 6.2 fat',
  },
];

const BENCHMARK_CASES: BenchmarkCase[] = [
  // --- en-IN (12 cases) ---
  { id: 'EN01', category: 'en-IN', input: 'Subba Rao, 14 liters, 6.2 fat', expectedKind: 'logged', expectedFarmer: 'Subba Rao', expectedLiters: 14, expectedFat: 6.2, expectedPayoutInr: 644 },
  { id: 'EN02', category: 'en-IN', input: 'Lakshmi Devi 8.5 liters 5.4 fat', expectedKind: 'logged', expectedFarmer: 'Lakshmi Devi', expectedLiters: 8.5, expectedFat: 5.4, expectedPayoutInr: 357 },
  { id: 'EN03', category: 'en-IN', input: 'Venkatesh 10 liters 6.0 fat', expectedKind: 'logged', expectedFarmer: 'Venkatesh', expectedLiters: 10, expectedFat: 6, expectedPayoutInr: 450 },
  { id: 'EN04', category: 'en-IN', input: 'Padma six liters five point eight fat', expectedKind: 'logged', expectedFarmer: 'Padma', expectedLiters: 6, expectedFat: 5.8, expectedPayoutInr: 264 },
  { id: 'EN05', category: 'en-IN', input: 'Srinivas twelve liters six point two fat', expectedKind: 'logged', expectedFarmer: 'Srinivas', expectedLiters: 12, expectedFat: 6.2, expectedPayoutInr: 552 },
  { id: 'EN06', category: 'en-IN', input: 'Kavitha 7.5 litres 5.0 fat', expectedKind: 'logged', expectedFarmer: 'Kavitha', expectedLiters: 7.5, expectedFat: 5, expectedPayoutInr: 300 },
  { id: 'EN07', category: 'en-IN', input: 'Narasimha 9 ltr 6.4 fat', expectedKind: 'logged', expectedFarmer: 'Narasimha', expectedLiters: 9, expectedFat: 6.4, expectedPayoutInr: 423 },
  { id: 'EN08', category: 'en-IN', input: 'Anjaneyulu 11 liters 5.6 fat', expectedKind: 'logged', expectedFarmer: 'Anjaneyulu', expectedLiters: 11, expectedFat: 5.6, expectedPayoutInr: 473 },
  { id: 'EN09', category: 'en-IN', input: 'Subba Rao 14 lighters 6.2 fact', expectedKind: 'logged', expectedFarmer: 'Subba Rao', expectedLiters: 14, expectedFat: 6.2, expectedPayoutInr: 644 },
  { id: 'EN10', category: 'en-IN', input: 'Venkatesh 6 liters 6', expectedKind: 'logged', expectedFarmer: 'Venkatesh', expectedLiters: 6, expectedFat: 6, expectedPayoutInr: 270 },
  { id: 'EN11', category: 'en-IN', input: 'Venkatesh 15 liters', contextOverrides: { allowVolumeOnly: true }, expectedKind: 'logged', expectedFarmer: 'Venkatesh', expectedLiters: 15, expectedFat: null, expectedPayoutInr: 0 },
  { id: 'EN12', category: 'en-IN', input: 'Suresh 200 balance', contextOverrides: { autoRegisterNames: true }, expectedKind: 'logged', expectedFarmer: 'Suresh', expectedBalanceInr: 200 },

  // --- te-IN Telugu & code-mixed (12 cases) ---
  { id: 'TE01', category: 'te-IN', input: 'సుబ్బారావు పద్నాలుగు లీటర్లు ఆరు పాయింట్ రెండు ఫ్యాట్', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Subba Rao', expectedLiters: 14, expectedFat: 6.2, expectedPayoutInr: 644 },
  { id: 'TE02', category: 'te-IN', input: 'వెంకటేష్ పది లీటర్లు ఆరు పాయింట్ సున్నా ఫ్యాట్', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Venkatesh', expectedLiters: 10, expectedFat: 6, expectedPayoutInr: 450 },
  { id: 'TE03', category: 'te-IN', input: 'లక్ష్మీదేవి ఎనిమిది లీటర్లు ఆరున్నర ఫ్యాట్', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Lakshmi Devi', expectedLiters: 8, expectedFat: 6.5, expectedPayoutInr: 380 },
  { id: 'TE04', category: 'te-IN', input: 'వెంకటేష్ ౧౦ లీటర్లు ౬.౦ ఫ్యాట్', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Venkatesh', expectedLiters: 10, expectedFat: 6, expectedPayoutInr: 450 },
  { id: 'TE05', category: 'te-IN', input: 'పద్మ ఆరు లీటర్లు ఐదున్నర ఫ్యాట్', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Padma', expectedLiters: 6, expectedFat: 5.5, expectedPayoutInr: 255 },
  { id: 'TE06', category: 'te-IN', input: 'శ్రీనివాస్ పన్నెండు లీటర్లు ఆరు ఫ్యాట్', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Srinivas', expectedLiters: 12, expectedFat: 6, expectedPayoutInr: 540 },
  { id: 'TE07', category: 'te-IN', input: 'కవిత ఏడు లీటర్లు ఐదు పాయింట్ నాలుగు ఫ్యాట్', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Kavitha', expectedLiters: 7, expectedFat: 5.4, expectedPayoutInr: 294 },
  { id: 'TE08', category: 'te-IN', input: 'నరసింహ తొమ్మిది లీటర్లు ఆరు పాయింట్ నాలుగు ఫ్యాట్', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Narasimha', expectedLiters: 9, expectedFat: 6.4, expectedPayoutInr: 423 },
  { id: 'TE09', category: 'te-IN', input: 'ఆంజనేయులు పదిహేను లీటర్లు ఆరు పాయింట్ రెండు ఫ్యాట్', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Anjaneyulu', expectedLiters: 15, expectedFat: 6.2, expectedPayoutInr: 690 },
  { id: 'TE10', category: 'te-IN', input: 'వెంకటేష్ 10 లీటర్లు ఆరు', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Venkatesh', expectedLiters: 10, expectedFat: 6, expectedPayoutInr: 450 },
  { id: 'TE11', category: 'te-IN', input: 'సురేష్ 200 బ్యాలెన్స్', contextOverrides: { language: 'te-IN', autoRegisterNames: true }, expectedKind: 'logged', expectedFarmer: 'Suresh', expectedBalanceInr: 200 },
  { id: 'TE12', category: 'te-IN', input: 'రామయ్య పది లీటర్లు ఆరు ఫ్యాట్', contextOverrides: { language: 'te-IN' }, expectedKind: 'logged', expectedFarmer: 'Ramaiah', expectedLiters: 10, expectedFat: 6, expectedPayoutInr: 450 },

  // --- hi-IN Hindi & Hinglish (8 cases) ---
  { id: 'HI01', category: 'hi-IN', input: 'सुब्बाराव चौदह लीटर छह दशमलव दो फैट', contextOverrides: { language: 'hi-IN' }, expectedKind: 'logged', expectedFarmer: 'Subba Rao', expectedLiters: 14, expectedFat: 6.2, expectedPayoutInr: 644 },
  { id: 'HI02', category: 'hi-IN', input: 'वेंकटेश दस लीटर छह दशमलव शून्य फैट', contextOverrides: { language: 'hi-IN' }, expectedKind: 'logged', expectedFarmer: 'Venkatesh', expectedLiters: 10, expectedFat: 6, expectedPayoutInr: 450 },
  { id: 'HI03', category: 'hi-IN', input: 'लक्ष्मी साढ़े आठ लीटर पांच दशमलव चार फैट', contextOverrides: { language: 'hi-IN' }, expectedKind: 'logged', expectedFarmer: 'Lakshmi Devi', expectedLiters: 8.5, expectedFat: 5.4, expectedPayoutInr: 357 },
  { id: 'HI04', category: 'hi-IN', input: 'पद्मा पच्चीस लीटर छह पॉइंट दो फैट', contextOverrides: { language: 'hi-IN' }, expectedKind: 'logged', expectedFarmer: 'Padma', expectedLiters: 25, expectedFat: 6.2, expectedPayoutInr: 1150 },
  { id: 'HI05', category: 'hi-IN', input: 'कविता बारह लीटर छह फैट', contextOverrides: { language: 'hi-IN' }, expectedKind: 'logged', expectedFarmer: 'Kavitha', expectedLiters: 12, expectedFat: 6, expectedPayoutInr: 540 },
  { id: 'HI06', category: 'hi-IN', input: 'श्रीनिवास १५ लीटर ६.० फैट', contextOverrides: { language: 'hi-IN' }, expectedKind: 'logged', expectedFarmer: 'Srinivas', expectedLiters: 15, expectedFat: 6, expectedPayoutInr: 675 },
  { id: 'HI07', category: 'hi-IN', input: 'नरसिम्हा १० लीटर ५.८ फैट', contextOverrides: { language: 'hi-IN' }, expectedKind: 'logged', expectedFarmer: 'Narasimha', expectedLiters: 10, expectedFat: 5.8, expectedPayoutInr: 440 },
  { id: 'HI08', category: 'hi-IN', input: 'Subba Rao chaudah liters 6.2 fat', expectedKind: 'logged', expectedFarmer: 'Subba Rao', expectedLiters: 14, expectedFat: 6.2, expectedPayoutInr: 644 },

  // --- Commands & Voice Queries (5 cases) ---
  { id: 'CM01', category: 'command', input: 'wrong entry, make it 12 liters', contextOverrides: { entries: SAMPLE_ENTRIES }, expectedKind: 'updated', expectedFarmer: 'Subba Rao', expectedLiters: 12, expectedFat: 6.2, expectedPayoutInr: 552 },
  { id: 'CM02', category: 'command', input: 'undo last', contextOverrides: { entries: SAMPLE_ENTRIES }, expectedKind: 'cancelled', expectedFarmer: 'Subba Rao' },
  { id: 'CM03', category: 'command', input: 'total for Subba Rao', contextOverrides: { entries: SAMPLE_ENTRIES }, expectedKind: 'query_summary', expectedFarmer: 'Subba Rao', expectedLiters: 14, expectedPayoutInr: 644 },
  { id: 'CM04', category: 'command', input: 'సుబ్బారావు టోటల్', contextOverrides: { entries: SAMPLE_ENTRIES, language: 'te-IN' }, expectedKind: 'query_summary', expectedFarmer: 'Subba Rao', expectedLiters: 14, expectedPayoutInr: 644 },
  { id: 'CM05', category: 'command', input: 'close shift', contextOverrides: { entries: SAMPLE_ENTRIES }, expectedKind: 'close_shift' },

  // --- Guards & Disambiguation (4 cases) ---
  { id: 'GD01', category: 'guard', input: 'Subba Rao, 14 liters, 62 fat', expectedKind: 'reprompt' },
  { id: 'GD02', category: 'guard', input: 'Lakshmi Devi, 8.5 liters, 62 fat', expectedKind: 'reprompt' },
  { id: 'GD03', category: 'guard', input: 'Rama 10 liters 6.0 fat', expectedKind: 'reprompt' },
  { id: 'GD04', category: 'guard', input: 'Subbarao 14. Lighters ₹644.', expectedKind: 'reprompt' },

  // --- Noise & Echo Rejection (4 cases) ---
  { id: 'NS01', category: 'noise', input: 'move the steel can aside please', contextOverrides: { allowVolumeOnly: true, autoRegisterNames: true }, expectedKind: 'ignored_noise' },
  { id: 'NS02', category: 'noise', input: 'Venkatesh 14 lighters noted fat pending.', contextOverrides: { allowVolumeOnly: true, autoRegisterNames: true }, expectedKind: 'ignored_noise' },
  { id: 'NS03', category: 'noise', input: 'Updated to 12 liters, 552 rupees', contextOverrides: { allowVolumeOnly: true, autoRegisterNames: true }, expectedKind: 'ignored_noise' },
  { id: 'NS04', category: 'noise', input: 'good morning everyone line up', contextOverrides: { allowVolumeOnly: true, autoRegisterNames: true }, expectedKind: 'ignored_noise' },
];

describe('45-utterance code-mixed evaluation benchmark', () => {
  it('achieves >=95% accuracy on farmer match, slot extraction, and payout across 45 utterances', () => {
    let entityTotal = 0;
    let entityCorrect = 0;
    let slotTotal = 0;
    let slotCorrect = 0;
    let outcomeCorrect = 0;
    const latenciesMs: number[] = [];

    for (const tc of BENCHMARK_CASES) {
      const ctx: ParserContext = {
        shiftOpen: true,
        language: 'en-IN',
        roster: SAMPLE_ROSTER,
        entries: [],
        pendingEntry: null,
        ...tc.contextOverrides,
      };

      const t0 = performance.now();
      const res = parseUtterance(tc.input, ctx);
      const dt = performance.now() - t0;
      latenciesMs.push(dt);

      let kindOk = res.kind === tc.expectedKind;

      if (tc.expectedFarmer) {
        entityTotal += 1;
        const actualFarmer =
          res.kind === 'logged' || res.kind === 'updated'
            ? res.farmer.name
            : res.kind === 'cancelled'
              ? res.farmerName
              : res.kind === 'query_summary'
                ? res.farmer?.name
                : undefined;
        if (actualFarmer === tc.expectedFarmer) {
          entityCorrect += 1;
        }
      }

      if (tc.expectedLiters !== undefined || tc.expectedFat !== undefined || tc.expectedBalanceInr !== undefined) {
        slotTotal += 1;
        let slotsOk = false;
        if (res.kind === 'logged') {
          const litOk = tc.expectedLiters === undefined || res.liters === tc.expectedLiters;
          const fatOk = tc.expectedFat === undefined || res.fat === tc.expectedFat;
          const balOk = tc.expectedBalanceInr === undefined || res.balanceInr === tc.expectedBalanceInr;
          slotsOk = litOk && fatOk && balOk;
        } else if (res.kind === 'updated') {
          const litOk = tc.expectedLiters === undefined || res.liters === tc.expectedLiters;
          const fatOk = tc.expectedFat === undefined || res.fat === tc.expectedFat;
          slotsOk = litOk && fatOk;
        } else if (res.kind === 'query_summary') {
          slotsOk = res.totalLiters === tc.expectedLiters;
        }
        if (slotsOk) slotCorrect += 1;
      }

      let payoutOk = true;
      if (tc.expectedPayoutInr !== undefined) {
        if (res.kind === 'logged' || res.kind === 'updated') {
          payoutOk = res.payoutInr === tc.expectedPayoutInr;
        } else if (res.kind === 'query_summary') {
          payoutOk = res.totalPayoutInr === tc.expectedPayoutInr;
        } else {
          payoutOk = false;
        }
      }

      if (kindOk && payoutOk) {
        outcomeCorrect += 1;
      }
    }

    // Also benchmark multi-clause compound utterance
    const multi = parseUtterances('Venkatesh 15 liters and Suresh 200 balance', {
      shiftOpen: true,
      language: 'en-IN',
      roster: SAMPLE_ROSTER,
      entries: [],
      pendingEntry: null,
      allowVolumeOnly: true,
      autoRegisterNames: true,
    });
    expect(multi).toHaveLength(2);

    const entityAcc = Math.round((entityCorrect / entityTotal) * 1000) / 10;
    const slotAcc = Math.round((slotCorrect / slotTotal) * 1000) / 10;
    const outcomeAcc = Math.round((outcomeCorrect / BENCHMARK_CASES.length) * 1000) / 10;
    const avgLatencyMs = Math.round((latenciesMs.reduce((a, b) => a + b, 0) / latenciesMs.length) * 1000) / 1000;

    console.log(
      `[BENCHMARK_METRICS] cases=${BENCHMARK_CASES.length} entityAcc=${entityAcc}% (${entityCorrect}/${entityTotal}) slotAcc=${slotAcc}% (${slotCorrect}/${slotTotal}) outcomeAcc=${outcomeAcc}% (${outcomeCorrect}/${BENCHMARK_CASES.length}) avgLatencyMs=${avgLatencyMs}`,
    );

    expect(entityAcc).toBeGreaterThanOrEqual(95);
    expect(slotAcc).toBeGreaterThanOrEqual(95);
    expect(outcomeAcc).toBeGreaterThanOrEqual(95);
  });
});
