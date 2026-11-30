
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  Download,
  History,
  Lock,
  MessageSquareShare,
  Mic,
  MicOff,
  Play,
  Plus,
  Radio,
  Receipt,
  RotateCcw,
  Send,
  ShieldCheck,
  Table2,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MicVisualizer } from './components/MicVisualizer';
import { buildShiftCsv, downloadCsv, downloadTextFile } from './lib/csvExport';
import {
  playDoubleBeep,
  playEditChime,
  playShiftLockChime,
  playSuccessChime,
  speakReply,
} from './lib/earcons';
import { matchFarmerFromRoster } from './lib/fuzzyMatch';
import { normalizeTranscript } from './lib/numberNormalizer';
import { parseUtterance, parseUtterances } from './lib/parser';
import {
  computePayout,
  detectFatAnomaly,
  isFatInValidRange,
  MAX_VALID_LITERS,
  MIN_VALID_LITERS,
  SAMPLE_RATE_TABLE,
} from './lib/rateCard';
import {
  buildJsonBackup,
  loadCurrentShift,
  loadRoster,
  loadShiftHistory,
  saveCurrentShift,
  saveRoster,
  saveShiftHistory,
} from './lib/storage';
import type { Farmer, LedgerEntry, ParseOutcome, PendingEntry, ShiftLanguage, ShiftRecord } from './lib/types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface ProbeLog {
  id: string;
  time: string;
  language: ShiftLanguage;
  raw: string;
  confidence: number | null;
  normalized: string;
  farmerMatch: string;
  outcomeKind: string;
  latencyMs: number;
}

interface HealthInfo {
  ok: boolean;
  proxySecretEnabled?: boolean;
  optionalCloudAsr: {
    sarvam: string;
    openai: string;
  };
}

type StatusCard =
  | {
      tone: 'green' | 'blue' | 'amber' | 'slate';
      title: string;
      subtitle: string;
      payout?: number;
      detail?: string;
    }
  | null;

const LANGUAGE_OPTIONS: Array<{ code: ShiftLanguage; label: string; sampleHint: string }> = [
  {
    code: 'te-IN',
    label: 'Telugu (te-IN)',
    sampleHint: 'e.g. "వెంకటేష్ పది లీటర్లు ఆరు పాయింట్ సున్నా ఫ్యాట్"',
  },
  {
    code: 'en-IN',
    label: 'English India (en-IN)',
    sampleHint: 'e.g. "Subba Rao, 14 liters, 6.2 fat" or "Lakshmi Devi, 8.5 liters, 5.4 fat"',
  },
  {
    code: 'hi-IN',
    label: 'Hindi (hi-IN)',
    sampleHint: 'e.g. "वेंकटेश दस लीटर छह दशमलव शून्य फैट"',
  },
];

const DEMO_PHRASES = [
  { label: '1. Subba Rao (EN)', text: 'Subba Rao, 14 liters, 6.2 fat' },
  { label: '2. Venkatesh (TE)', text: 'వెంకటేష్ పది లీటర్లు ఆరు పాయింట్ సున్నా ఫ్యాట్' },
  { label: '3. Note + Balance', text: 'Venkatesh 15 liters and Suresh 200 balance' },
  { label: '4. Bad Fat (62)', text: 'Lakshmi Devi, 8.5 liters, 62 fat' },
  { label: '5. Fix Fat (5.4)', text: '5.4' },
  { label: '6. Edit Last', text: 'wrong entry, make it 12 liters' },
  { label: '7. Noise', text: 'bring the steel can over here' },
  { label: '8. Close Shift', text: 'close shift' },
];

function nowTimeStr(): string {
  return new Date().toLocaleTimeString('en-IN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatInr(val: number): string {
  return `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(val) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function App() {
  const initialShift = useMemo(() => loadCurrentShift(), []);
  const [activeTab, setActiveTab] = useState<'ledger' | 'probe'>('ledger');
  const [language, setLanguage] = useState<ShiftLanguage>('te-IN');
  const [shiftOpen, setShiftOpen] = useState<boolean>(false);
  const [shiftLocked, setShiftLocked] = useState<boolean>(initialShift.shiftLocked);
  const [shiftStartedAt, setShiftStartedAt] = useState<string | null>(initialShift.startedAt);
  const [ttsEnabled, setTtsEnabled] = useState<boolean>(true);
  const [entries, setEntries] = useState<LedgerEntry[]>(initialShift.entries);
  const [shiftHistory, setShiftHistory] = useState<ShiftRecord[]>(() => loadShiftHistory());
  const [pendingEntry, setPendingEntry] = useState<PendingEntry | null>(null);
  const [statusCard, setStatusCard] = useState<StatusCard>(null);
  const [interimText, setInterimText] = useState<string>('');
  const [manualInput, setManualInput] = useState<string>('');
  const [showManualForm, setShowManualForm] = useState<boolean>(false);
  const [manualFarmerId, setManualFarmerId] = useState<string>('F01');
  const [manualLiters, setManualLiters] = useState<string>('');
  const [manualFat, setManualFat] = useState<string>('');
  const [quickFarmerInput, setQuickFarmerInput] = useState<string>('');
  const [receiptFarmerId, setReceiptFarmerId] = useState<string | null>(null);
  const [slipCopied, setSlipCopied] = useState<boolean>(false);
  const [micActive, setMicActive] = useState<boolean>(false);
  const [cloudRecording, setCloudRecording] = useState<boolean>(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [probeLogs, setProbeLogs] = useState<ProbeLog[]>([]);
  const [probeListening, setProbeListening] = useState<boolean>(false);
  const [showDrawer, setShowDrawer] = useState<'none' | 'roster' | 'rates' | 'history' | 'storage'>('none');
  const [roster, setRoster] = useState<Farmer[]>(() => loadRoster());
  const [newFarmerName, setNewFarmerName] = useState<string>('');
  const [asrProvider, setAsrProvider] = useState<'browser' | 'sarvam' | 'openai'>('browser');
  const [health, setHealth] = useState<HealthInfo | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const shouldKeepListeningRef = useRef<boolean>(false);
  const isPausedForTtsRef = useRef<boolean>(false);
  const ttsEchoGuardUntilRef = useRef<number>(0);
  const stateRef = useRef({ shiftOpen, language, entries, pendingEntry, ttsEnabled, activeTab, roster, shiftStartedAt });
  stateRef.current = { shiftOpen, language, entries, pendingEntry, ttsEnabled, activeTab, roster, shiftStartedAt };

  const speakWithEchoGuard = useCallback((reply: string, enabled: boolean, lang?: ShiftLanguage) => {
    if (!enabled) return;
    const replyLang = lang ?? stateRef.current.language;
    isPausedForTtsRef.current = true;
    ttsEchoGuardUntilRef.current = Date.now() + 5000;
    if (recognitionRef.current && shouldKeepListeningRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
    }
    speakReply(reply, replyLang, enabled, (speaking) => {
      if (speaking) {
        isPausedForTtsRef.current = true;
        ttsEchoGuardUntilRef.current = Date.now() + 5000;
      } else {
        ttsEchoGuardUntilRef.current = Date.now() + 650;
        setTimeout(() => {
          isPausedForTtsRef.current = false;
          if (shouldKeepListeningRef.current && recognitionRef.current && stateRef.current.shiftOpen) {
            try {
              recognitionRef.current.lang = stateRef.current.language;
              recognitionRef.current.start();
            } catch {
              // already running or unavailable
            }
          }
        }, 650);
      }
    });
  }, []);

  useEffect(() => {
    saveRoster(roster);
  }, [roster]);

  useEffect(() => {
    saveCurrentShift({ entries, shiftLocked, startedAt: shiftStartedAt });
  }, [entries, shiftLocked, shiftStartedAt]);

  useEffect(() => {
    saveShiftHistory(shiftHistory);
  }, [shiftHistory]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data: HealthInfo) => setHealth(data))
      .catch(() => setHealth(null));
  }, []);

  const totals = useMemo(() => {
    const totalLiters = Math.round(entries.reduce((s, e) => s + e.liters, 0) * 100) / 100;
    const totalCash = Math.round(entries.reduce((s, e) => s + e.payoutInr, 0) * 100) / 100;
    const totalBalance = Math.round(entries.reduce((s, e) => s + (e.balanceInr ?? 0), 0) * 100) / 100;
    return { count: entries.length, totalLiters, totalCash, totalBalance };
  }, [entries]);

  const stopRecognition = useCallback(() => {
    shouldKeepListeningRef.current = false;
    isPausedForTtsRef.current = false;
    setMicActive(false);
    setProbeListening(false);
    setInterimText('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore stop errors
      }
      setCloudRecording(false);
    }
  }, []);

  const handleUtterance = useCallback(
    (rawText: string, confidence: number | null = null, rosterOverride?: Farmer[]) => {
      const cur = stateRef.current;
      if (!rawText.trim()) return;
      const activeRoster = rosterOverride ?? cur.roster;
      const normalized = normalizeTranscript(rawText);
      const matchPreview = matchFarmerFromRoster(normalized, activeRoster);
      const farmerMatchLabel =
        matchPreview.status === 'matched'
          ? `${matchPreview.farmer.name} (${Math.round(matchPreview.score * 100)}%)`
          : matchPreview.status === 'ambiguous'
            ? `Ambiguous: ${matchPreview.candidates.map((c) => c.name).join(' / ')}`
            : 'Unmatched';

      if (cur.activeTab === 'probe') {
        const t0 = performance.now();
        const previewOutcome = parseUtterance(rawText, {
          shiftOpen: true,
          language: cur.language,
          roster: activeRoster,
          entries: cur.entries,
          pendingEntry: cur.pendingEntry,
          allowVolumeOnly: true,
          autoRegisterNames: true,
        });
        const latencyMs = Math.round((performance.now() - t0) * 100) / 100;
        setProbeLogs((prev) => [
          {
            id: `P-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            time: nowTimeStr(),
            language: cur.language,
            raw: rawText,
            confidence,
            normalized,
            farmerMatch: farmerMatchLabel,
            outcomeKind: previewOutcome.kind,
            latencyMs,
          },
          ...prev.slice(0, 29),
        ]);
        return;
      }

      const outcomes: ParseOutcome[] = parseUtterances(rawText, {
        shiftOpen: cur.shiftOpen,
        language: cur.language,
        roster: activeRoster,
        entries: cur.entries,
        pendingEntry: cur.pendingEntry,
        allowVolumeOnly: true,
        autoRegisterNames: true,
      });

      const spokenParts: string[] = [];
      let nextEntries = [...cur.entries];
      let nextRoster = [...activeRoster];
      let nextPending = cur.pendingEntry;
      let playedChime: 'success' | 'edit' | 'beep' | 'lock' | null = null;
      let latestCard: StatusCard = null;

      for (const outcome of outcomes) {
        if (outcome.kind === 'logged') {
          if (outcome.newFarmerAdded && !nextRoster.some((f) => f.id === outcome.farmer.id)) {
            nextRoster = [...nextRoster, outcome.farmer];
          }
          const newEntry: LedgerEntry = {
            id: `E-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: nowTimeStr(),
            entryKind: outcome.entryKind,
            farmerId: outcome.farmer.id,
            farmerName: outcome.farmer.name,
            liters: outcome.liters,
            fat: outcome.fat,
            ratePerLiter: outcome.ratePerLiter,
            payoutInr: outcome.payoutInr,
            balanceInr: outcome.balanceInr,
            noteLabel: outcome.noteLabel,
            rawTranscript: rawText,
          };
          nextEntries = [newEntry, ...nextEntries];
          nextPending = null;
          playedChime = 'success';
          spokenParts.push(outcome.spokenReply);

          if (outcome.entryKind === 'balance') {
            latestCard = {
              tone: 'blue',
              title:
                outcomes.length > 1
                  ? `${outcomes.length} Notes Logged (${outcome.farmer.name} ${outcome.noteLabel || 'Balance'})`
                  : `${outcome.farmer.name} — ${outcome.noteLabel || 'Balance'} Note`,
              subtitle: `Spoken: "${spokenParts.join('. ')}"${outcome.newFarmerAdded ? ' • Auto-added to roster' : ''}`,
              payout: outcome.balanceInr,
            };
          } else if (outcome.entryKind === 'milk_pending_fat') {
            latestCard = {
              tone: 'green',
              title: `${outcome.farmer.name} — ${outcome.liters} L (Fat Pending)`,
              subtitle: `Say "${outcome.farmer.name} <fat> fat" later to compute payout • Spoken: "${outcome.spokenReply}"`,
            };
          } else {
            const priorFats = [
              ...cur.entries,
              ...shiftHistory.flatMap((sh) => sh.entries),
            ]
              .filter((e) => e.farmerId === outcome.farmer.id && e.fat !== null)
              .map((e) => e.fat as number);
            const anomaly = detectFatAnomaly(outcome.fat, priorFats);
            latestCard = {
              tone: 'green',
              title: `${outcome.farmer.name} — ${outcome.liters} L @ ${outcome.fat}% fat`,
              subtitle: `Rate ${formatInr(outcome.ratePerLiter)}/L • Spoken: "${outcome.spokenReply}"`,
              detail: anomaly
                ? `Fat ${anomaly.direction} alert: ${outcome.farmer.name} averaged ${anomaly.baselineAvgFat}% fat previously (today ${outcome.fat}%).`
                : undefined,
              payout: outcome.payoutInr,
            };
          }
          continue;
        }

        if (outcome.kind === 'updated') {
          nextEntries = nextEntries.map((item) =>
            item.id === outcome.targetEntryId
              ? {
                  ...item,
                  entryKind:
                    item.entryKind === 'balance'
                      ? 'balance'
                      : outcome.fat === null
                        ? 'milk_pending_fat'
                        : 'milk',
                  liters: outcome.liters,
                  fat: outcome.fat,
                  ratePerLiter: outcome.ratePerLiter,
                  payoutInr: item.entryKind === 'balance' ? 0 : outcome.payoutInr,
                  balanceInr: item.entryKind === 'balance' ? outcome.payoutInr : item.balanceInr,
                  edited: true,
                  editHistory: [
                    ...(item.editHistory ?? []),
                    item.entryKind === 'balance'
                      ? `₹${item.balanceInr ?? 0} -> ₹${outcome.payoutInr}`
                      : `${item.liters}L/${item.fat ?? 'pending'}% -> ${outcome.liters}L/${outcome.fat ?? 'pending'}%`,
                  ],
                }
              : item,
          );
          nextPending = null;
          playedChime = 'edit';
          spokenParts.push(outcome.spokenReply);
          latestCard = {
            tone: 'blue',
            title:
              outcome.fat === null
                ? `Updated ${outcome.farmer.name} — ${outcome.liters} L (Fat Pending)`
                : `Updated ${outcome.farmer.name} — ${outcome.liters} L @ ${outcome.fat}% fat`,
            subtitle: `Spoken: "${outcome.spokenReply}"`,
            payout: outcome.payoutInr,
          };
          continue;
        }

        if (outcome.kind === 'cancelled') {
          nextEntries = nextEntries.filter((item) => item.id !== outcome.targetEntryId);
          nextPending = null;
          playedChime = 'edit';
          spokenParts.push(outcome.spokenReply);
          latestCard = {
            tone: 'slate',
            title: `Cancelled last entry (${outcome.farmerName})`,
            subtitle: outcome.spokenReply,
          };
          continue;
        }

        if (outcome.kind === 'reprompt') {
          nextPending = outcome.pending;
          playedChime = 'beep';
          spokenParts.push(outcome.spokenReply);
          latestCard = {
            tone: 'amber',
            title: outcome.spokenReply,
            subtitle: outcome.screenHint,
            detail: `Heard: "${rawText}"`,
          };
          continue;
        }

        if (outcome.kind === 'close_shift') {
          if (nextEntries.length > 0) {
            const totalLiters = Math.round(nextEntries.reduce((s, e) => s + e.liters, 0) * 100) / 100;
            const totalCashInr = Math.round(nextEntries.reduce((s, e) => s + e.payoutInr, 0) * 100) / 100;
            const record: ShiftRecord = {
              id: `SH-${Date.now()}`,
              startedAt: cur.shiftStartedAt || nowTimeStr(),
              closedAt: nowTimeStr(),
              language: cur.language,
              totalEntries: nextEntries.length,
              totalLiters,
              totalCashInr,
              entries: nextEntries,
            };
            setShiftHistory((prev) => [record, ...prev]);
          }
          setShiftOpen(false);
          setShiftLocked(true);
          nextPending = null;
          stopRecognition();
          playedChime = 'lock';
          spokenParts.push(outcome.spokenReply);
          latestCard = {
            tone: 'blue',
            title: 'Shift Locked & Archived',
            subtitle: outcome.spokenReply,
          };
          continue;
        }

        if (outcome.kind === 'query_summary') {
          if (outcome.farmer) {
            setReceiptFarmerId(outcome.farmer.id);
          }
          playedChime = 'edit';
          spokenParts.push(outcome.spokenReply);
          latestCard = {
            tone: 'blue',
            title: outcome.farmer ? `${outcome.farmer.name} — Shift Summary` : 'Shift Summary',
            subtitle: outcome.spokenReply,
            payout: outcome.totalPayoutInr,
          };
          continue;
        }

        if (outcomes.length === 1 && outcome.reason !== 'Ignored speaker TTS echo.') {
          latestCard = {
            tone: 'slate',
            title: 'Ignored Non-Entry Speech',
            subtitle: outcome.reason,
            detail: `Raw: "${rawText}"`,
          };
        }
      }

      if (nextRoster !== activeRoster) {
        setRoster(nextRoster);
        stateRef.current.roster = nextRoster;
      }
      setEntries(nextEntries);
      setPendingEntry(nextPending);
      if (latestCard) setStatusCard(latestCard);

      if (playedChime === 'success') playSuccessChime();
      else if (playedChime === 'edit') playEditChime();
      else if (playedChime === 'beep') playDoubleBeep();
      else if (playedChime === 'lock') playShiftLockChime();

      if (spokenParts.length > 0) {
        const replyText = spokenParts.join('. ');
        const ttsLang: ShiftLanguage = /[\u0C00-\u0C7F]/.test(replyText)
          ? 'te-IN'
          : /[\u0900-\u097F]/.test(replyText)
            ? 'hi-IN'
            : cur.language;
        speakWithEchoGuard(replyText, cur.ttsEnabled, ttsLang);
      }
    },
    [speakWithEchoGuard, stopRecognition],
  );

  const startRecognition = useCallback(
    (forProbe: boolean) => {
      setMicError(null);
      const SpeechRec =
        (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

      if (!SpeechRec) {
        setMicError(
          'Browser Web Speech API is unavailable here (use Chrome/Edge desktop or Android, or use the Voice Input Simulator below).',
        );
        return;
      }

      stopRecognition();

      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = stateRef.current.language;

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        setMicError(null);
        if (Date.now() < ttsEchoGuardUntilRef.current) {
          setInterimText('');
          return;
        }
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? '';
          const conf = result[0]?.confidence ?? null;
          if (result.isFinal) {
            setInterimText('');
            if (text.trim()) {
              handleUtterance(text, conf);
            }
          } else {
            interim += text;
          }
        }
        if (interim) setInterimText(interim);
      };

      rec.onerror = (ev: SpeechRecognitionErrorEventLike) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setMicError('Microphone permission denied. Allow mic access or use the simulator bar.');
          shouldKeepListeningRef.current = false;
          setMicActive(false);
          setProbeListening(false);
        } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setMicError(`Speech recognition notice: ${ev.error}`);
        }
      };

      rec.onend = () => {
        if (isPausedForTtsRef.current) {
          return;
        }
        if (shouldKeepListeningRef.current) {
          try {
            rec.lang = stateRef.current.language;
            rec.start();
          } catch {
            setMicActive(false);
            setProbeListening(false);
          }
        } else {
          setMicActive(false);
          setProbeListening(false);
        }
      };

      shouldKeepListeningRef.current = true;
      recognitionRef.current = rec;
      try {
        rec.start();
        if (forProbe) {
          setProbeListening(true);
        } else {
          setMicActive(true);
        }
      } catch (err) {
        setMicError(err instanceof Error ? err.message : 'Unable to start microphone.');
      }
    },
    [handleUtterance, stopRecognition],
  );

  useEffect(() => () => stopRecognition(), [stopRecognition]);

  const handleStartShift = () => {
    if (shiftLocked) {
      setEntries([]);
    }
    setShiftLocked(false);
    setShiftOpen(true);
    setShiftStartedAt(nowTimeStr());
    setPendingEntry(null);
    setStatusCard({
      tone: 'blue',
      title: `Shift Active (${language})`,
      subtitle: 'Listening continuously. Speak farmer name, liters, and fat.',
    });
    if (asrProvider === 'browser') {
      startRecognition(false);
    }
  };

  const handleCloseShift = () => {
    if (!shiftOpen) return;
    handleUtterance('close shift');
  };

  const handleResetShift = () => {
    stopRecognition();
    setEntries([]);
    setPendingEntry(null);
    setShiftOpen(false);
    setShiftLocked(false);
    setShiftStartedAt(null);
    setStatusCard(null);
  };

  const handleManualEntrySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftOpen) return;
    const farmer = roster.find((f) => f.id === manualFarmerId) ?? roster[0];
    const liters = Number(manualLiters);
    const fat = Number(manualFat);
    if (!farmer) return;
    if (!Number.isFinite(liters) || liters < MIN_VALID_LITERS || liters > MAX_VALID_LITERS) {
      setStatusCard({
        tone: 'amber',
        title: 'Invalid Liters',
        subtitle: `Enter liters between ${MIN_VALID_LITERS} and ${MAX_VALID_LITERS}.`,
      });
      playDoubleBeep();
      return;
    }
    if (!isFatInValidRange(fat)) {
      setStatusCard({
        tone: 'amber',
        title: 'Fat Out of Range',
        subtitle: 'Valid fat range is 2.5% to 11.0%.',
      });
      playDoubleBeep();
      return;
    }
    const { ratePerLiter, payoutInr } = computePayout(liters, fat);
    const entry: LedgerEntry = {
      id: `E-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: nowTimeStr(),
      farmerId: farmer.id,
      farmerName: farmer.name,
      liters,
      fat,
      ratePerLiter,
      payoutInr,
      rawTranscript: `[Manual] ${farmer.name}, ${liters} L, ${fat}% fat`,
    };
    setEntries((prev) => [entry, ...prev]);
    setPendingEntry(null);
    setManualLiters('');
    setManualFat('');
    setStatusCard({
      tone: 'green',
      title: `${farmer.name} — ${liters} L @ ${fat}% fat`,
      subtitle: `Manual entry logged • Rate ${formatInr(ratePerLiter)}/L`,
      payout: payoutInr,
    });
    playSuccessChime();
  };

  const handleDeleteEntry = (entryId: string) => {
    if (!shiftOpen) return;
    setEntries((prev) => prev.filter((item) => item.id !== entryId));
    setStatusCard({
      tone: 'slate',
      title: 'Entry Removed',
      subtitle: 'Row deleted from current shift ledger.',
    });
    playEditChime();
  };

  const handleToggleCloudClip = async () => {
    if (asrProvider === 'browser') return;
    if (cloudKeyStatus !== 'configured') {
      setMicError(`Cloud ASR (${asrProvider}) shows: key not set. Add key in .env or switch to Browser Web Speech.`);
      return;
    }
    if (cloudRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setCloudRecording(false);
      return;
    }
    try {
      setMicError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) mediaChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        try {
          const blob = new Blob(mediaChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          const arrayBuf = await blob.arrayBuffer();
          const bytes = new Uint8Array(arrayBuf);
          let binary = '';
          for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
          const audioBase64 = btoa(binary);
          const resp = await fetch('/api/asr/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              provider: asrProvider,
              language: stateRef.current.language,
              audioBase64,
              mimeType: blob.type || 'audio/webm',
            }),
          });
          const data = (await resp.json()) as { transcript?: string; error?: string };
          if (!resp.ok) {
            setMicError(data.error || 'Cloud ASR failed');
            return;
          }
          if (data.transcript?.trim()) {
            handleUtterance(data.transcript);
          }
        } catch (err) {
          setMicError(err instanceof Error ? err.message : 'Cloud ASR request failed');
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setCloudRecording(true);
    } catch (err) {
      setMicError(err instanceof Error ? err.message : 'Unable to access microphone');
    }
  };

  const handleLanguageChange = (nextLang: ShiftLanguage) => {
    setLanguage(nextLang);
    if (micActive || probeListening) {
      const wasProbe = probeListening;
      stopRecognition();
      setTimeout(() => startRecognition(wasProbe), 120);
    }
  };

  const selectedLangMeta = LANGUAGE_OPTIONS.find((l) => l.code === language) ?? LANGUAGE_OPTIONS[0];
  const cloudKeyStatus =
    asrProvider === 'sarvam'
      ? health?.optionalCloudAsr.sarvam ?? 'key not set'
      : asrProvider === 'openai'
        ? health?.optionalCloudAsr.openai ?? 'key not set'
        : 'ready';

  return (
    <div className="min-h-screen bg-stone-950 text-stone-100">
      {/* Top Bar */}
      <header className="border-b border-stone-800 bg-stone-900/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-white">KsheerVani</h1>
                <span className="rounded-full bg-stone-800 px-2 py-0.5 text-[11px] font-medium text-stone-300">
                  Informal Dairy Collector Prototype
                </span>
              </div>
              <p className="text-xs text-stone-400">
                Hands-free voice milk ledger • Fat-only pricing (by design) • Sample roster
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopRecognition();
                setActiveTab('ledger');
              }}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                activeTab === 'ledger'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
              }`}
            >
              Shift Ledger
            </button>
            <button
              type="button"
              onClick={() => {
                stopRecognition();
                setActiveTab('probe');
              }}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                activeTab === 'probe'
                  ? 'bg-amber-600 text-white'
                  : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
              }`}
            >
              ASR Probe
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-4 py-5">
        {/* Per-shift Configuration Row */}
        <section className="grid gap-3 rounded-2xl border border-stone-800 bg-stone-900 p-4 md:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-400">
              Shift Recognition Language (1 per session)
            </label>
            <select
              value={language}
              onChange={(e) => handleLanguageChange(e.target.value as ShiftLanguage)}
              className="mt-1.5 w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-400">
              ASR Engine
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <select
                value={asrProvider}
                onChange={(e) => {
                  stopRecognition();
                  setAsrProvider(e.target.value as 'browser' | 'sarvam' | 'openai');
                }}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
              >
                <option value="browser">Browser Web Speech (Online, Zero Key)</option>
                <option value="sarvam">Sarvam Saaras (Optional Cloud)</option>
                <option value="openai">OpenAI Whisper (Optional Cloud)</option>
              </select>
            </div>
            {asrProvider !== 'browser' && (
              <p className="mt-1 text-xs font-medium text-amber-400">
                Status: {cloudKeyStatus === 'configured' ? 'API key configured' : 'key not set'}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-2">
            <button
              type="button"
              onClick={() => setTtsEnabled((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs font-medium text-stone-200 hover:bg-stone-800"
            >
              {ttsEnabled ? <Volume2 className="h-4 w-4 text-emerald-400" /> : <VolumeX className="h-4 w-4 text-stone-500" />}
              {ttsEnabled ? 'Earpiece TTS On' : 'Earpiece Muted'}
            </button>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setShowDrawer((d) => (d === 'roster' ? 'none' : 'roster'))}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-2 text-xs text-stone-300 hover:bg-stone-800"
              >
                <Users className="h-3.5 w-3.5" /> Roster ({roster.length})
              </button>
              <button
                type="button"
                onClick={() => setShowDrawer((d) => (d === 'rates' ? 'none' : 'rates'))}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-2 text-xs text-stone-300 hover:bg-stone-800"
              >
                <Table2 className="h-3.5 w-3.5" /> Rate Card
              </button>
              <button
                type="button"
                onClick={() => setShowDrawer((d) => (d === 'history' ? 'none' : 'history'))}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-2 text-xs text-stone-300 hover:bg-stone-800"
              >
                <History className="h-3.5 w-3.5" /> Past Shifts ({shiftHistory.length})
              </button>
              <button
                type="button"
                onClick={() => setShowDrawer((d) => (d === 'storage' ? 'none' : 'storage'))}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-2 text-xs text-stone-300 hover:bg-stone-800"
              >
                <Database className="h-3.5 w-3.5" /> Data & Security
              </button>
            </div>
          </div>
        </section>

        {/* Optional Drawers: Sample Roster or Fat-Only Rate Card */}
        {showDrawer === 'roster' && (
          <section className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                Pre-Loaded Village Roster ({roster.length} Farmers — Sample Data + Custom)
              </h2>
              <span className="text-xs text-stone-400">Fuzzy-matched across English, Telugu & Hindi scripts</span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = newFarmerName.trim().slice(0, 60);
                if (!trimmed) return;
                if (roster.some((f) => f.name.toLowerCase() === trimmed.toLowerCase())) {
                  setNewFarmerName('');
                  return;
                }
                const nextId = `F${String(roster.length + 1).padStart(2, '0')}`;
                setRoster((prev) => [
                  ...prev,
                  {
                    id: nextId,
                    name: trimmed,
                    teluguName: trimmed,
                    hindiName: trimmed,
                    village: 'Custom Added',
                    aliases: [trimmed.toLowerCase()],
                  },
                ]);
                setNewFarmerName('');
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={newFarmerName}
                onChange={(e) => setNewFarmerName(e.target.value)}
                placeholder="Add another farmer name to test (e.g. Ramesh)..."
                className="min-w-[220px] flex-1 rounded-lg border border-stone-700 bg-stone-950 px-3 py-1.5 text-xs text-white placeholder:text-stone-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                + Add Farmer
              </button>
            </form>
            <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-5">
              {roster.map((f) => (
                <div key={f.id} className="rounded-lg border border-stone-800 bg-stone-950 p-2 text-xs">
                  <div className="font-semibold text-emerald-400">
                    {f.id} • {f.name}
                  </div>
                  <div className="text-stone-300">{f.teluguName}</div>
                  <div className="text-stone-400">{f.hindiName}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {showDrawer === 'rates' && (
          <section className="rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                Sample Fat-Only Rate Card (By Design: ₹15 + 5 × Fat%)
              </h2>
              <span className="text-xs text-stone-400">
                Valid range: 2.5%–11.0% (outliers like 62% trigger re-prompt). SNF excluded for informal collectors.
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {SAMPLE_RATE_TABLE.map((row) => (
                <div key={row.fat} className="rounded-lg border border-stone-800 bg-stone-950 px-2.5 py-1.5 text-xs">
                  <span className="text-stone-400">{row.fat.toFixed(1)}%</span>{' '}
                  <span className="font-semibold text-emerald-400">{formatInr(row.ratePerLiter)}/L</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {showDrawer === 'history' && (
          <section className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">
                Archived Closed Shifts ({shiftHistory.length})
              </h2>
              <span className="text-xs text-stone-400">Saved locally each time you close a shift</span>
            </div>
            {shiftHistory.length === 0 ? (
              <p className="text-xs text-stone-500">
                No closed shifts yet. Close a shift with at least 1 entry to archive it here.
              </p>
            ) : (
              <div className="space-y-2">
                {shiftHistory.map((sh) => (
                  <div
                    key={sh.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-800 bg-stone-950 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-white">
                        {sh.startedAt} – {sh.closedAt}
                      </span>{' '}
                      <span className="text-stone-400">({sh.language})</span>
                      <div className="text-stone-400">
                        {sh.totalEntries} entries • {sh.totalLiters} L • {formatInr(sh.totalCashInr)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const csv = buildShiftCsv(sh.entries, `Closed Shift ${sh.startedAt}-${sh.closedAt}`);
                        downloadCsv(`ksheervani-${sh.id}.csv`, csv);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-700 px-2.5 py-1 text-stone-200 hover:bg-stone-800"
                    >
                      <Download className="h-3.5 w-3.5" /> CSV
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {showDrawer === 'storage' && (
          <section className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <ShieldCheck className="h-4 w-4 text-emerald-400" /> Data Storage, Privacy & Security Model
              </h2>
              <button
                type="button"
                onClick={() => {
                  const json = buildJsonBackup(
                    { entries, shiftLocked, startedAt: shiftStartedAt, language },
                    shiftHistory,
                    roster,
                  );
                  downloadTextFile(`ksheervani-backup-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
              >
                <Download className="h-3.5 w-3.5" /> Download JSON Backup
              </button>
            </div>
            <ul className="list-disc space-y-1 pl-4 text-stone-300">
              <li>
                <strong>Single Source of Truth:</strong> Active shift entries, closed shift archives, and custom farmer names are stored locally in your browser (<code>localStorage</code>). Zero server database or login wall.
              </li>
              <li>
                <strong>Voice & Audio Privacy:</strong> Default Browser Web Speech API streams directly from your browser to the browser vendor&apos;s speech service. The Node server never stores audio or farmer ledgers.
              </li>
              <li>
                <strong>Server Hardening:</strong> CSP, X-Frame-Options, rate-limited optional cloud ASR proxy (20 req/min/IP, 1.5 MB audio cap), optional <code>ASR_PROXY_SECRET</code>, and CSV formula-injection neutralization.
              </li>
            </ul>
          </section>
        )}

        {activeTab === 'probe' ? (
          /* ===================== ASR PROBE TAB ===================== */
          <section className="space-y-4 rounded-2xl border border-amber-500/30 bg-stone-900 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-amber-300">
                  Web Speech API Raw Transcript Probe ({language})
                </h2>
                <p className="text-xs text-stone-400">
                  Inspect exact raw strings returned by your browser mic before normalization & roster matching.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <MicVisualizer active={probeListening} />
                {!probeListening ? (
                  <button
                    type="button"
                    onClick={() => startRecognition(true)}
                    className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500"
                  >
                    <Mic className="h-4 w-4" /> Start Probe Mic
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopRecognition}
                    className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500"
                  >
                    <MicOff className="h-4 w-4" /> Stop Probe
                  </button>
                )}
              </div>
            </div>

            {micError && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-950/50 px-3 py-2 text-xs text-amber-200">
                {micError}
              </div>
            )}

            {interimText && (
              <div className="rounded-xl border border-stone-700 bg-stone-950 px-3 py-2 text-sm text-stone-300">
                <span className="text-xs font-semibold uppercase text-amber-400">Interim: </span>
                {interimText}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-stone-800 text-stone-400">
                  <tr>
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Lang</th>
                    <th className="py-2 pr-3">Raw Transcript</th>
                    <th className="py-2 pr-3">Normalized</th>
                    <th className="py-2 pr-3">Roster Match</th>
                    <th className="py-2 pr-3">Outcome</th>
                    <th className="py-2 text-right">Parse Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-800/70">
                  {probeLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-stone-500">
                        Speak in {language} after tapping "Start Probe Mic" to capture raw transcripts.
                      </td>
                    </tr>
                  ) : (
                    probeLogs.map((log) => (
                      <tr key={log.id} className="align-top">
                        <td className="py-2 pr-3 font-mono text-stone-400">{log.time}</td>
                        <td className="py-2 pr-3 text-stone-300">{log.language}</td>
                        <td className="py-2 pr-3 font-medium text-white">{log.raw}</td>
                        <td className="py-2 pr-3 font-mono text-emerald-300">{log.normalized}</td>
                        <td className="py-2 pr-3 text-stone-300">{log.farmerMatch}</td>
                        <td className="py-2 pr-3 font-semibold text-amber-300">{log.outcomeKind}</td>
                        <td className="py-2 text-right font-mono text-stone-400">{log.latencyMs.toFixed(2)} ms</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          /* ===================== MAIN SHIFT LEDGER TAB ===================== */
          <>
            {/* Primary Hands-Free Shift Controls */}
            <section className="rounded-2xl border border-stone-800 bg-stone-900 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  {!shiftOpen ? (
                    <button
                      type="button"
                      onClick={handleStartShift}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-base font-bold text-white shadow-lg shadow-emerald-950/60 hover:bg-emerald-500"
                    >
                      <Play className="h-5 w-5" />
                      {shiftLocked ? 'Start New Shift' : 'Start Shift'}
                    </button>
                  ) : (
                    <>
                      {asrProvider === 'browser' ? (
                        <button
                          type="button"
                          onClick={() => (micActive ? stopRecognition() : startRecognition(false))}
                          className={`inline-flex items-center gap-2 rounded-xl px-5 py-3 text-base font-bold text-white transition ${
                            micActive
                              ? 'bg-emerald-600 ring-4 ring-emerald-500/30'
                              : 'bg-stone-700 hover:bg-stone-600'
                          }`}
                        >
                          {micActive ? <Mic className="h-5 w-5 animate-pulse" /> : <MicOff className="h-5 w-5" />}
                          {micActive ? 'Listening Continuously…' : 'Resume Mic'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleToggleCloudClip}
                          className={`inline-flex items-center gap-2 rounded-xl px-5 py-3 text-base font-bold text-white transition ${
                            cloudRecording
                              ? 'bg-rose-600 ring-4 ring-rose-500/30'
                              : 'bg-emerald-600 hover:bg-emerald-500'
                          }`}
                        >
                          <Mic className="h-5 w-5" />
                          {cloudRecording ? 'Stop & Transcribe Clip' : `Record Clip (${asrProvider})`}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleCloseShift}
                        className="inline-flex items-center gap-2 rounded-xl border border-stone-700 bg-stone-950 px-4 py-3 text-sm font-semibold text-stone-200 hover:bg-stone-800"
                      >
                        <Lock className="h-4 w-4 text-amber-400" />
                        Close Shift
                      </button>

                      <MicVisualizer active={micActive} />
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const csv = buildShiftCsv(entries, `Morning Shift (${language})`);
                      downloadCsv(`ksheervani-shift-${new Date().toISOString().slice(0, 10)}.csv`, csv);
                    }}
                    disabled={entries.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs font-medium text-stone-200 hover:bg-stone-800 disabled:opacity-40"
                  >
                    <Download className="h-4 w-4" /> Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleResetShift}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs font-medium text-stone-400 hover:bg-stone-800 hover:text-stone-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reset
                  </button>
                </div>
              </div>

              {asrProvider !== 'browser' && cloudKeyStatus !== 'configured' && (
                <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
                  Selected cloud ASR ({asrProvider}) shows: <strong>key not set</strong>. Switch back to Browser Web Speech or add your key in <code>.env</code>.
                </div>
              )}

              {micError && (
                <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
                  {micError}
                </div>
              )}

              {/* Live Interim Speech Feed */}
              <div className="mt-3 rounded-xl border border-stone-800 bg-stone-950 px-3 py-2 text-sm">
                <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                  {micActive ? 'Live Mic: ' : 'Voice Prompt: '}
                </span>
                <span className={interimText ? 'font-medium text-emerald-300' : 'text-stone-400'}>
                  {interimText || selectedLangMeta.sampleHint}
                </span>
              </div>
            </section>

            {/* High-Contrast Outcome Card (Green / Amber / Blue) */}
            {statusCard && (
              <section
                className={`rounded-2xl border-2 p-4 transition ${
                  statusCard.tone === 'green'
                    ? 'border-emerald-400 bg-emerald-950/70 text-emerald-50'
                    : statusCard.tone === 'amber'
                      ? 'border-amber-400 bg-amber-950/70 text-amber-50'
                      : statusCard.tone === 'blue'
                        ? 'border-sky-400 bg-sky-950/60 text-sky-50'
                        : 'border-stone-700 bg-stone-900 text-stone-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {statusCard.tone === 'green' ? (
                      <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0 text-emerald-400" />
                    ) : statusCard.tone === 'amber' ? (
                      <AlertTriangle className="mt-0.5 h-7 w-7 shrink-0 text-amber-400" />
                    ) : (
                      <Volume2 className="mt-0.5 h-6 w-6 shrink-0 text-sky-400" />
                    )}
                    <div>
                      <h2 className="text-xl font-extrabold tracking-tight">{statusCard.title}</h2>
                      <p className="mt-0.5 text-sm opacity-90">{statusCard.subtitle}</p>
                      {statusCard.detail && <p className="mt-1 text-xs opacity-75">{statusCard.detail}</p>}
                    </div>
                  </div>
                  {statusCard.payout !== undefined && (
                    <div className="rounded-xl bg-black/30 px-4 py-2 text-right">
                      <div className="text-[11px] font-semibold uppercase tracking-wider opacity-75">
                        Payout
                      </div>
                      <div className="text-2xl font-black">{formatInr(statusCard.payout)}</div>
                    </div>
                  )}
                </div>

                {/* Quick resolution chip when fat was misheard or farmer was unknown */}
                {pendingEntry && shiftOpen && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {pendingEntry.suggestedFat !== undefined && (
                      <>
                        <span className="text-xs text-amber-200">
                          Say "{pendingEntry.suggestedFat}" or tap to confirm:
                        </span>
                        <button
                          type="button"
                          onClick={() => handleUtterance(String(pendingEntry.suggestedFat))}
                          className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-bold text-stone-950 hover:bg-amber-400"
                        >
                          Confirm {pendingEntry.suggestedFat}% fat
                        </button>
                      </>
                    )}
                    {pendingEntry.reason === 'missing_farmer' && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const name = quickFarmerInput.trim().slice(0, 60);
                          if (!name) return;
                          const existing = roster.find((f) => f.name.toLowerCase() === name.toLowerCase());
                          let nextRoster = roster;
                          if (!existing) {
                            const nextId = `F${String(roster.length + 1).padStart(2, '0')}`;
                            const newFarmer: Farmer = {
                              id: nextId,
                              name,
                              teluguName: name,
                              hindiName: name,
                              village: 'Custom Added',
                              aliases: [name.toLowerCase()],
                            };
                            nextRoster = [...roster, newFarmer];
                            setRoster(nextRoster);
                            stateRef.current.roster = nextRoster;
                          }
                          setQuickFarmerInput('');
                          handleUtterance(name, null, nextRoster);
                        }}
                        className="flex flex-wrap items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={quickFarmerInput}
                          onChange={(e) => setQuickFarmerInput(e.target.value)}
                          placeholder="New farmer name to add & log"
                          className="rounded-lg border border-amber-500/40 bg-stone-950 px-2.5 py-1 text-xs text-white placeholder:text-stone-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-bold text-stone-950 hover:bg-amber-400"
                        >
                          + Add &amp; Log
                        </button>
                      </form>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingEntry(null);
                        setStatusCard(null);
                      }}
                      className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-900/40"
                    >
                      Clear Prompt
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Demo / Evaluation Transcript Simulator + Manual Fallback */}
            <section className="rounded-2xl border border-stone-800 bg-stone-900/70 p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                  Utterance Simulator &amp; Manual Fallback
                </span>
                <div className="flex items-center gap-2">
                  {!shiftOpen && (
                    <span className="text-xs text-amber-400">Tap &quot;Start Shift&quot; first to enable logging</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowManualForm((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1 text-xs font-medium text-stone-200 hover:bg-stone-800"
                  >
                    <Plus className="h-3.5 w-3.5" /> {showManualForm ? 'Hide Manual Form' : 'Manual Entry Form'}
                  </button>
                </div>
              </div>

              {showManualForm && (
                <form
                  onSubmit={handleManualEntrySubmit}
                  className="mb-3 grid gap-2 rounded-xl border border-stone-800 bg-stone-950 p-3 sm:grid-cols-4"
                >
                  <select
                    value={manualFarmerId}
                    onChange={(e) => setManualFarmerId(e.target.value)}
                    disabled={!shiftOpen}
                    className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs text-white disabled:opacity-40"
                  >
                    {roster.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.id} • {f.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.1"
                    min={MIN_VALID_LITERS}
                    max={MAX_VALID_LITERS}
                    value={manualLiters}
                    onChange={(e) => setManualLiters(e.target.value)}
                    disabled={!shiftOpen}
                    placeholder="Liters (e.g. 14)"
                    className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs text-white placeholder:text-stone-500 disabled:opacity-40"
                    required
                  />
                  <input
                    type="number"
                    step="0.1"
                    min="2.5"
                    max="11.0"
                    value={manualFat}
                    onChange={(e) => setManualFat(e.target.value)}
                    disabled={!shiftOpen}
                    placeholder="Fat % (2.5–11.0)"
                    className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs text-white placeholder:text-stone-500 disabled:opacity-40"
                    required
                  />
                  <button
                    type="submit"
                    disabled={!shiftOpen}
                    className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                  >
                    Add Entry Manually
                  </button>
                </form>
              )}

              <div className="flex flex-wrap gap-1.5">
                {DEMO_PHRASES.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    disabled={!shiftOpen}
                    onClick={() => handleUtterance(p.text)}
                    className="rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-200 hover:border-emerald-500/60 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!manualInput.trim() || !shiftOpen) return;
                  handleUtterance(manualInput.trim());
                  setManualInput('');
                }}
                className="mt-3 flex gap-2"
              >
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  disabled={!shiftOpen}
                  placeholder='Speak or type (e.g. "Venkatesh 15 liters and Suresh 200 balance", "Subba Rao 14 liters 6.2 fat")'
                  className="w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-sm text-white placeholder:text-stone-500 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
                />
                <button
                  type="submit"
                  disabled={!shiftOpen || !manualInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                >
                  <Send className="h-4 w-4" /> Send
                </button>
              </form>
            </section>

            {/* Summary KPIs + Shift Ledger Table */}
            <section className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-stone-800 bg-stone-900 p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                  Entries Logged
                </div>
                <div className="mt-1 text-2xl font-bold text-white">{totals.count}</div>
              </div>
              <div className="rounded-2xl border border-stone-800 bg-stone-900 p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                  Total Milk Collected
                </div>
                <div className="mt-1 text-2xl font-bold text-emerald-400">{totals.totalLiters} L</div>
              </div>
              <div className="rounded-2xl border border-stone-800 bg-stone-900 p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                  Milk Cash Payable
                </div>
                <div className="mt-1 text-2xl font-bold text-white">{formatInr(totals.totalCash)}</div>
              </div>
              <div className="rounded-2xl border border-stone-800 bg-stone-900 p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                  Balance / Advance Notes
                </div>
                <div className="mt-1 text-2xl font-bold text-sky-400">{formatInr(totals.totalBalance)}</div>
              </div>
            </section>

            <section className="overflow-hidden rounded-2xl border border-stone-800 bg-stone-900">
              <div className="flex items-center justify-between border-b border-stone-800 px-4 py-3">
                <h2 className="text-sm font-semibold text-white">
                  Shift Collection Ledger {shiftLocked && '(Locked)'}
                </h2>
                <span className="text-xs text-stone-400">Single source of truth: browser localStorage</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-stone-800 bg-stone-950/60 text-xs uppercase text-stone-400">
                    <tr>
                      <th className="px-4 py-2.5">Time</th>
                      <th className="px-4 py-2.5">Farmer</th>
                      <th className="px-4 py-2.5 text-right">Liters</th>
                      <th className="px-4 py-2.5 text-right">Fat %</th>
                      <th className="px-4 py-2.5 text-right">Rate/L</th>
                      <th className="px-4 py-2.5 text-right">Payout</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-800/70">
                    {entries.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-sm text-stone-500">
                          No entries yet. Tap <strong>Start Shift</strong> and speak an entry.
                        </td>
                      </tr>
                    ) : (
                      entries.map((entry, idx) => {
                        const isBalance = entry.entryKind === 'balance';
                        const isPendingFat = entry.entryKind === 'milk_pending_fat' || entry.fat === null;
                        const priorFats = [
                          ...entries.slice(idx + 1),
                          ...shiftHistory.flatMap((sh) => sh.entries),
                        ]
                          .filter((e) => e.farmerId === entry.farmerId && e.fat !== null)
                          .map((e) => e.fat as number);
                        const fatAnomaly = isBalance ? null : detectFatAnomaly(entry.fat, priorFats);
                        return (
                          <tr key={entry.id} className="hover:bg-stone-800/30">
                            <td className="px-4 py-3 font-mono text-xs text-stone-400">{entry.timestamp}</td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-1.5 font-semibold text-white">
                                <button
                                  type="button"
                                  title="Open Farmer Receipt Slip"
                                  onClick={() => {
                                    setReceiptFarmerId(entry.farmerId);
                                    setSlipCopied(false);
                                  }}
                                  className="underline decoration-stone-700 underline-offset-2 hover:text-emerald-300 hover:decoration-emerald-400"
                                >
                                  {entry.farmerName}
                                </button>
                                {isBalance && (
                                  <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                                    {entry.noteLabel || 'Balance'}
                                  </span>
                                )}
                                {!isBalance && isPendingFat && (
                                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                                    Fat Pending
                                  </span>
                                )}
                                {fatAnomaly && (
                                  <span
                                    title={`Avg ${fatAnomaly.baselineAvgFat}% vs ${entry.fat}%`}
                                    className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-medium text-rose-300"
                                  >
                                    Fat {fatAnomaly.direction === 'drop' ? 'Drop' : 'Spike'} (avg {fatAnomaly.baselineAvgFat}%)
                                  </span>
                                )}
                                {entry.edited && (
                                  <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                                    Edited
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-stone-500">&quot;{entry.rawTranscript}&quot;</div>
                            </td>
                            <td className="px-4 py-3 text-right font-medium text-stone-200">
                              {isBalance ? '—' : `${entry.liters} L`}
                            </td>
                            <td className="px-4 py-3 text-right font-medium text-stone-200">
                              {isBalance ? '—' : entry.fat === null ? 'Pending' : `${entry.fat.toFixed(1)}%`}
                            </td>
                            <td className="px-4 py-3 text-right text-stone-400">
                              {isBalance || entry.fat === null ? '—' : formatInr(entry.ratePerLiter)}
                            </td>
                            <td
                              className={`px-4 py-3 text-right font-bold ${
                                isBalance
                                  ? 'text-sky-400'
                                  : isPendingFat
                                    ? 'text-amber-300'
                                    : 'text-emerald-400'
                              }`}
                            >
                              {isBalance
                                ? formatInr(entry.balanceInr ?? 0)
                                : isPendingFat
                                  ? 'Pending'
                                  : formatInr(entry.payoutInr)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {shiftOpen && (
                                <button
                                  type="button"
                                  title="Delete entry"
                                  onClick={() => handleDeleteEntry(entry.id)}
                                  className="rounded p-1 text-stone-500 hover:bg-stone-800 hover:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Instant Farmer Payout Slip (Voice-Triggered via "Subba Rao total" or Row Click) */}
            {receiptFarmerId &&
              (() => {
                const fEntries = entries.filter((e) => e.farmerId === receiptFarmerId);
                const fName =
                  roster.find((f) => f.id === receiptFarmerId)?.name ??
                  fEntries[0]?.farmerName ??
                  'Farmer';
                const fLiters = Math.round(fEntries.reduce((s, e) => s + e.liters, 0) * 100) / 100;
                const fMilkCash = Math.round(fEntries.reduce((s, e) => s + e.payoutInr, 0) * 100) / 100;
                const fBalance = Math.round(fEntries.reduce((s, e) => s + (e.balanceInr ?? 0), 0) * 100) / 100;
                const fNetPayable = Math.round((fMilkCash - fBalance) * 100) / 100;
                const slipText = [
                  `KsheerVani Milk Slip — ${fName}`,
                  `Shift: ${shiftStartedAt || 'Today'} (${language})`,
                  `Milk: ${fLiters} L | Milk Payout: ₹${fMilkCash}`,
                  fBalance > 0 ? `Balance/Advance Note: ₹${fBalance} | Net Payable: ₹${fNetPayable}` : null,
                  `Entries: ${fEntries.length}`,
                ]
                  .filter(Boolean)
                  .join('\n');

                return (
                  <section className="rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <Receipt className="mt-0.5 h-5 w-5 text-emerald-400" />
                        <div>
                          <h3 className="text-sm font-bold text-white">
                            Farmer Payout Slip — {fName}
                          </h3>
                          <p className="mt-0.5 text-xs text-stone-300">
                            {fEntries.length} {fEntries.length === 1 ? 'entry' : 'entries'} • {fLiters} L milk • Milk Payout{' '}
                            <strong className="text-emerald-300">{formatInr(fMilkCash)}</strong>
                            {fBalance > 0 && (
                              <>
                                {' '}
                                • Balance <strong className="text-sky-300">{formatInr(fBalance)}</strong> • Net{' '}
                                <strong className="text-white">{formatInr(fNetPayable)}</strong>
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(slipText);
                            setSlipCopied(true);
                            setTimeout(() => setSlipCopied(false), 2000);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs font-medium text-stone-200 hover:bg-stone-800"
                        >
                          <Copy className="h-3.5 w-3.5" /> {slipCopied ? 'Copied' : 'Copy Slip'}
                        </button>
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(slipText)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                        >
                          <MessageSquareShare className="h-3.5 w-3.5" /> WhatsApp Slip
                        </a>
                        <button
                          type="button"
                          aria-label="Close slip"
                          onClick={() => setReceiptFarmerId(null)}
                          className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-white"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </section>
                );
              })()}
          </>
        )}
      </main>
    </div>
  );
}
