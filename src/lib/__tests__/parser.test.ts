import { describe, expect, it } from 'vitest';
import { buildShiftCsv, csvEscape } from '../csvExport';
import { normalizeTranscript } from '../numberNormalizer';
import { parseUtterance, parseUtterances } from '../parser';
import { computePayout, detectFatAnomaly, getRatePerLiter } from '../rateCard';
import { SAMPLE_ROSTER } from '../roster';
import type { LedgerEntry, ParserContext } from '../types';

function makeContext(overrides: Partial<ParserContext> = {}): ParserContext {
  return {
    shiftOpen: true,
    language: 'en-IN',
    roster: SAMPLE_ROSTER,
    entries: [],
    pendingEntry: null,
    ...overrides,
  };
}

describe('rateCard math consistency', () => {
  it('computes exact fat-only rate and payouts', () => {
    expect(getRatePerLiter(6.2)).toBe(46);
    expect(computePayout(14, 6.2)).toEqual({ ratePerLiter: 46, payoutInr: 644 });
    expect(computePayout(12, 6.2)).toEqual({ ratePerLiter: 46, payoutInr: 552 });
    expect(computePayout(8.5, 5.4)).toEqual({ ratePerLiter: 42, payoutInr: 357 });
    expect(detectFatAnomaly(3.4, [6.2, 6.0])).toEqual({ baselineAvgFat: 6.1, delta: -2.7, direction: 'drop' });
    expect(detectFatAnomaly(6.0, [6.2, 6.0])).toBeNull();
  });
});

describe('normalizeTranscript (English, Telugu script, Hindi Devanagari)', () => {
  it('normalizes Telugu script numbers, decimals, and units', () => {
    const out = normalizeTranscript('సుబ్బారావు పద్నాలుగు లీటర్లు ఆరు పాయింట్ రెండు ఫ్యాట్');
    expect(out).toBe('సుబ్బారావు 14 liters 6.2 fat');
  });

  it('normalizes Telugu half-measures like ఆరున్నర', () => {
    const out = normalizeTranscript('లక్ష్మీదేవి ఎనిమిది లీటర్లు ఆరున్నర ఫ్యాట్');
    expect(out).toBe('లక్ష్మీదేవి 8 liters 6.5 fat');
  });

  it('normalizes Telugu native digits', () => {
    const out = normalizeTranscript('వెంకటేష్ ౧౦ లీటర్లు ౬.౦ ఫ్యాట్');
    expect(out).toBe('వెంకటేష్ 10 liters 6.0 fat');
  });

  it('normalizes Hindi Devanagari compound decimals', () => {
    const out = normalizeTranscript('सुब्बाराव पच्चीस पॉइंट तीन लीटर छह दशमलव दो फैट');
    expect(out).toBe('सुब्बाराव 25.3 liters 6.2 fat');
  });

  it('normalizes Hindi साढ़े and English decimals', () => {
    const out = normalizeTranscript('Lakshmi साढ़े आठ liter five point four fat');
    expect(out).toBe('Lakshmi 8.5 liters 5.4 fat');
  });
});

describe('parseUtterance core voice flows', () => {
  it('logs a valid English entry with exact payout', () => {
    const res = parseUtterance('Subba Rao, 14 liters, 6.2 fat', makeContext());
    expect(res.kind).toBe('logged');
    if (res.kind === 'logged') {
      expect(res.farmer.id).toBe('F01');
      expect(res.liters).toBe(14);
      expect(res.fat).toBe(6.2);
      expect(res.payoutInr).toBe(644);
      expect(res.spokenReply).toBe('Subba Rao, 14 liters, 644 rupees');
    }
  });

  it('logs a valid Telugu script utterance', () => {
    const res = parseUtterance(
      'సుబ్బారావు పద్నాలుగు లీటర్లు ఆరు పాయింట్ రెండు ఫ్యాట్',
      makeContext({ language: 'te-IN' }),
    );
    expect(res.kind).toBe('logged');
    if (res.kind === 'logged') {
      expect(res.farmer.name).toBe('Subba Rao');
      expect(res.liters).toBe(14);
      expect(res.fat).toBe(6.2);
      expect(res.payoutInr).toBe(644);
      expect(res.spokenReply).toBe('సుబ్బారావు, 14 లీటర్లు, 644 రూపాయలు');
    }
  });

  it('logs a valid Hindi Devanagari utterance', () => {
    const res = parseUtterance(
      'वेंकटेश दस लीटर छह दशमलव शून्य फैट',
      makeContext({ language: 'hi-IN' }),
    );
    expect(res.kind).toBe('logged');
    if (res.kind === 'logged') {
      expect(res.farmer.name).toBe('Venkatesh');
      expect(res.liters).toBe(10);
      expect(res.fat).toBe(6);
      expect(res.payoutInr).toBe(450);
      expect(res.spokenReply).toBe('वेंकटेश, 10 लीटर, 450 रुपये');
    }
  });

  it('triggers fat-range guard on 62 instead of 6.2 and completes on follow-up', () => {
    const step1 = parseUtterance('Subba Rao, 14 liters, 62 fat', makeContext());
    expect(step1.kind).toBe('reprompt');
    if (step1.kind === 'reprompt') {
      expect(step1.pending.reason).toBe('fat_out_of_range');
      expect(step1.pending.suggestedFat).toBe(6.2);
      expect(step1.spokenReply).toBe('Say fat again for Subba Rao');

      const step2 = parseUtterance('6.2', makeContext({ pendingEntry: step1.pending }));
      expect(step2.kind).toBe('logged');
      if (step2.kind === 'logged') {
        expect(step2.farmer.name).toBe('Subba Rao');
        expect(step2.liters).toBe(14);
        expect(step2.fat).toBe(6.2);
        expect(step2.payoutInr).toBe(644);
      }
    }
  });

  it('overwrites last entry cleanly on "wrong entry, make it 12 liters"', () => {
    const existing: LedgerEntry = {
      id: 'E1',
      timestamp: '06:30:00',
      farmerId: 'F01',
      farmerName: 'Subba Rao',
      liters: 14,
      fat: 6.2,
      ratePerLiter: 46,
      payoutInr: 644,
      rawTranscript: 'Subba Rao, 14 liters, 6.2 fat',
    };
    const res = parseUtterance('wrong entry, make it 12 liters', makeContext({ entries: [existing] }));
    expect(res.kind).toBe('updated');
    if (res.kind === 'updated') {
      expect(res.targetEntryId).toBe('E1');
      expect(res.liters).toBe(12);
      expect(res.fat).toBe(6.2);
      expect(res.payoutInr).toBe(552);
      expect(res.spokenReply).toBe('Updated to 12 liters, 552 rupees');
    }
  });

  it('disambiguates close farmer names (Ramaiah vs Rama Rao)', () => {
    const res = parseUtterance('Rama 10 liters 6.0 fat', makeContext());
    expect(res.kind).toBe('reprompt');
    if (res.kind === 'reprompt') {
      expect(res.pending.reason).toBe('ambiguous_farmer');
      expect(res.pending.candidateFarmers?.map((f) => f.name)).toContain('Ramaiah');
      expect(res.pending.candidateFarmers?.map((f) => f.name)).toContain('Rama Rao');

      const step2 = parseUtterance('Ramaiah', makeContext({ pendingEntry: res.pending }));
      expect(step2.kind).toBe('logged');
      if (step2.kind === 'logged') {
        expect(step2.farmer.name).toBe('Ramaiah');
        expect(step2.payoutInr).toBe(450);
      }
    }
  });

  it('ignores background noise without farmer name or dairy unit', () => {
    const res = parseUtterance('move the steel can aside please', makeContext());
    expect(res.kind).toBe('ignored_noise');
  });

  it('handles identical numeric values for liters and fat (e.g. 6 liters 6)', () => {
    const res = parseUtterance('Venkatesh 6 liters 6', makeContext());
    expect(res.kind).toBe('logged');
    if (res.kind === 'logged') {
      expect(res.liters).toBe(6);
      expect(res.fat).toBe(6);
      expect(res.payoutInr).toBe(270);
    }
  });

  it('rejoins spaced decimal points and avoids false Telugu లీ matches inside words', () => {
    expect(normalizeTranscript('Subba Rao 10 liters 6. 2 fat')).toBe('Subba Rao 10 liters 6.2 fat');
    expect(normalizeTranscript('మురళీ 10 లీ 6.0 ఫ్యాట్')).toBe('మురళీ 10 liters 6.0 fat');
  });

  it('strips currency echoes like ₹644 and normalizes "lighters" / "fact" homophones', () => {
    const missingFat = parseUtterance('Subbarao 14. Lighters ₹644.', makeContext());
    expect(missingFat.kind).toBe('reprompt');
    if (missingFat.kind === 'reprompt') {
      expect(missingFat.pending.reason).toBe('missing_fat');
      expect(missingFat.pending.liters).toBe(14);
    }

    const homophoneOk = parseUtterance('Subba Rao 14 lighters 6.2 fact', makeContext());
    expect(homophoneOk.kind).toBe('logged');
    if (homophoneOk.kind === 'logged') {
      expect(homophoneOk.liters).toBe(14);
      expect(homophoneOk.fat).toBe(6.2);
      expect(homophoneOk.payoutInr).toBe(644);
    }
  });

  it('ignores stale pendingEntry when speaker gives a new utterance with numbers', () => {
    const stale = parseUtterance('unknown 2 liters 6.2 fat', makeContext());
    expect(stale.kind).toBe('reprompt');
    if (stale.kind === 'reprompt') {
      const next = parseUtterance('Subbarao 14 litres.', makeContext({ pendingEntry: stale.pending }));
      expect(next.kind).toBe('reprompt');
      if (next.kind === 'reprompt') {
        expect(next.pending.reason).toBe('missing_fat');
        expect(next.pending.liters).toBe(14);
        expect(next.pending.farmer?.name).toBe('Subba Rao');
      }
    }
  });

  it('locks ledger and summarizes totals on close shift', () => {
    const entries: LedgerEntry[] = [
      {
        id: 'E1',
        timestamp: '06:30:00',
        farmerId: 'F01',
        farmerName: 'Subba Rao',
        liters: 12,
        fat: 6.2,
        ratePerLiter: 46,
        payoutInr: 552,
        rawTranscript: 'Subba Rao 12 liters 6.2 fat',
      },
      {
        id: 'E2',
        timestamp: '06:32:00',
        farmerId: 'F03',
        farmerName: 'Venkatesh',
        liters: 10,
        fat: 6.0,
        ratePerLiter: 45,
        payoutInr: 450,
        rawTranscript: 'Venkatesh 10 liters 6.0 fat',
      },
    ];
    const res = parseUtterance('close shift', makeContext({ entries }));
    expect(res.kind).toBe('close_shift');
    if (res.kind === 'close_shift') {
      expect(res.spokenReply).toContain('2 entries');
      expect(res.spokenReply).toContain('22 liters');
      expect(res.spokenReply).toContain('1002 rupees');
    }
  });
});

describe('csvExport formula-injection neutralization', () => {
  it('prefixes spreadsheet formula triggers with a single quote', () => {
    expect(csvEscape('=CMD()')).toBe("'=CMD()");
    expect(csvEscape('+1+1')).toBe("'+1+1");
    expect(csvEscape('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvEscape('Subba Rao')).toBe('Subba Rao');
  });

  it('exports shift entries in chronological order cleanly', () => {
    const csv = buildShiftCsv(
      [
        {
          id: 'E2',
          timestamp: '06:32:00',
          farmerId: 'F03',
          farmerName: 'Venkatesh',
          liters: 10,
          fat: 6.0,
          ratePerLiter: 45,
          payoutInr: 450,
          rawTranscript: '=HYPERLINK("http://bad")',
        },
      ],
      'Morning Shift',
    );
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('450.00');
  });
});

describe('flexible volume-only notes, balance notes, and auto-added names', () => {
  it('parses multi-clause "Venkatesh 15 liters and Suresh 200 balance" in one utterance', () => {
    const outcomes = parseUtterances(
      'Venkatesh 15 liters and Suresh 200 balance',
      makeContext({ allowVolumeOnly: true, autoRegisterNames: true }),
    );
    expect(outcomes).toHaveLength(2);

    const first = outcomes[0];
    expect(first.kind).toBe('logged');
    if (first.kind === 'logged') {
      expect(first.entryKind).toBe('milk_pending_fat');
      expect(first.farmer.name).toBe('Venkatesh');
      expect(first.liters).toBe(15);
      expect(first.fat).toBeNull();
    }

    const second = outcomes[1];
    expect(second.kind).toBe('logged');
    if (second.kind === 'logged') {
      expect(second.entryKind).toBe('balance');
      expect(second.farmer.name).toBe('Suresh');
      expect(second.newFarmerAdded).toBe(true);
      expect(second.balanceInr).toBe(200);
      expect(second.noteLabel).toBe('Balance');
    }
  });

  it('prices a fat-pending pour when fat is spoken later and keeps 62 fat guard active', () => {
    const pendingPour: LedgerEntry = {
      id: 'E9',
      timestamp: '06:40:00',
      entryKind: 'milk_pending_fat',
      farmerId: 'F03',
      farmerName: 'Venkatesh',
      liters: 15,
      fat: null,
      ratePerLiter: 0,
      payoutInr: 0,
      rawTranscript: 'Venkatesh 15 liters',
    };
    const priced = parseUtterance(
      'Venkatesh 6.0 fat',
      makeContext({ entries: [pendingPour], allowVolumeOnly: true, autoRegisterNames: true }),
    );
    expect(priced.kind).toBe('updated');
    if (priced.kind === 'updated') {
      expect(priced.targetEntryId).toBe('E9');
      expect(priced.fat).toBe(6);
      expect(priced.payoutInr).toBe(675);
    }

    const guard = parseUtterance(
      'Subba Rao, 14 liters, 62 fat',
      makeContext({ allowVolumeOnly: true, autoRegisterNames: true }),
    );
    expect(guard.kind).toBe('reprompt');
    if (guard.kind === 'reprompt') {
      expect(guard.pending.suggestedFat).toBe(6.2);
    }
  });

  it('preserves currency numbers in balance notes and still ignores chatter', () => {
    expect(normalizeTranscript('Suresh 200 rupees balance')).toBe('Suresh 200 balance');
    expect(normalizeTranscript('సురేష్ 200 బ్యాలెన్స్')).toBe('సురేష్ 200 balance');

    const noise = parseUtterance(
      'bring the steel can over here',
      makeContext({ allowVolumeOnly: true, autoRegisterNames: true }),
    );
    expect(noise.kind).toBe('ignored_noise');

    const ttsEcho = parseUtterance(
      'Venkatesh 14 lighters noted fat pending.',
      makeContext({ allowVolumeOnly: true, autoRegisterNames: true }),
    );
    expect(ttsEcho.kind).toBe('ignored_noise');
  });

  it('answers voice summary queries for a farmer or the whole shift', () => {
    const entries: LedgerEntry[] = [
      {
        id: 'E1',
        timestamp: '06:30:00',
        entryKind: 'milk',
        farmerId: 'F01',
        farmerName: 'Subba Rao',
        liters: 12,
        fat: 6.2,
        ratePerLiter: 46,
        payoutInr: 552,
        rawTranscript: 'Subba Rao 12 liters 6.2 fat',
      },
      {
        id: 'E2',
        timestamp: '06:31:00',
        entryKind: 'balance',
        farmerId: 'F01',
        farmerName: 'Subba Rao',
        liters: 0,
        fat: null,
        ratePerLiter: 0,
        payoutInr: 0,
        balanceInr: 200,
        noteLabel: 'Balance',
        rawTranscript: 'Subba Rao 200 balance',
      },
    ];

    const qFarmer = parseUtterance('total for Subba Rao', makeContext({ entries }));
    expect(qFarmer.kind).toBe('query_summary');
    if (qFarmer.kind === 'query_summary') {
      expect(qFarmer.farmer?.name).toBe('Subba Rao');
      expect(qFarmer.totalLiters).toBe(12);
      expect(qFarmer.totalPayoutInr).toBe(552);
      expect(qFarmer.totalBalanceInr).toBe(200);
      expect(qFarmer.spokenReply).toBe('Subba Rao: 12 liters, 552 rupees, balance 200 rupees');
    }

    const qTelugu = parseUtterance('సుబ్బారావు టోటల్', makeContext({ entries, language: 'te-IN' }));
    expect(qTelugu.kind).toBe('query_summary');
    if (qTelugu.kind === 'query_summary') {
      expect(qTelugu.farmer?.name).toBe('Subba Rao');
    }

    const qShift = parseUtterance('shift total', makeContext({ entries }));
    expect(qShift.kind).toBe('query_summary');
    if (qShift.kind === 'query_summary') {
      expect(qShift.farmer).toBeUndefined();
      expect(qShift.spokenReply).toBe('Shift total: 2 entries, 12 liters, 552 rupees, balance 200 rupees');
    }
  });
});
